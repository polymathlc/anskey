'use strict';

const { initializeApp, getApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getAppCheck } = require('firebase-admin/app-check');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const WebSocket = require('ws');
const { createLiveService } = require('./live-service');
const { createRepository } = require('./live-repository');
const { createProvider } = require('./live-provider');
const { createJevProvider } = require('./jev-provider');
const { createJevService, createJevRepository } = require('./jev-service');
const { createHeroService } = require('./hero-service');
const { createHeroRepository } = require('./hero-repository');
const { createLessonComposeService } = require('./lesson-compose');
const { createLessonJoinService } = require('./lesson-join');
const { createLessonEditService } = require('./lesson-edit');
const { createAccountEmailService, createFirebaseMailer } = require('./account-email');
const { createLiveClassService } = require('./live-class');

initializeApp();
// A field left undefined in a saved hero, encounter or log entry must never
// cost the whole award: without this, one missing value refuses the commit
// and every points award in that lesson fails as "could not be saved".
getFirestore().settings({ ignoreUndefinedProperties: true });
const heroService = createHeroService({
  auth: getAuth(), appCheck: getAppCheck(), repository: createHeroRepository(getFirestore()),
  report: (code, error) => logger.warn(code, { message: String(error?.message || error || '').slice(0, 500) })
});
// Scale to zero between lessons. Keeping an idle instance would add a fixed
// minimum bill and block non-interactive deployment without a billing override.
exports.ansKeyHeroes = onRequest({
  region: 'us-central1', timeoutSeconds: 60, minInstances: 0, maxInstances: 5,
  concurrency: 20, memory: '256MiB', invoker: 'public'
}, heroService.handler);
const openaiKey = defineSecret('OPENAI_API_KEY');
const jevService = createJevService({
  auth: getAuth(), appCheck: getAppCheck(), repository: createJevRepository(getFirestore()),
  provider: createJevProvider({ apiKey: () => openaiKey.value() }),
  report: code => logger.warn(code)
});

exports.ansKeyJevCommand = onRequest({
  region: 'us-central1', secrets: [openaiKey], timeoutSeconds: 30,
  maxInstances: 3, concurrency: 20, memory: '256MiB', invoker: 'public'
}, jevService.handler);
const service = createLiveService({
  auth: getAuth(), appCheck: getAppCheck(), repository: createRepository(getFirestore()),
  provider: createProvider({ apiKey: () => openaiKey.value(), connect: (url, options) => new WebSocket(url, options) }),
  report: code => logger.warn(code)
});

exports.ansKeyLive = onRequest({
  region: 'us-central1', secrets: [openaiKey], timeoutSeconds: 60,
  maxInstances: 5, concurrency: 20, memory: '256MiB', invoker: 'public'
}, service.handler);

// Browser timers are for the UI only. This separate server sweep also ends
// abandoned calls, with up to a scheduler interval of normal timing slack.
// Both functions must be deployed together. A failed close is retried.
exports.ansKeyLiveCleanup = onSchedule({
  region: 'us-central1', secrets: [openaiKey], schedule: 'every 1 minutes',
  timeZone: 'Asia/Singapore', timeoutSeconds: 180, maxInstances: 1,
  memory: '256MiB', retryCount: 3, minBackoffSeconds: 10, maxBackoffSeconds: 60
}, service.sweep);

// ☁ A lesson uploaded while it was being recorded is joined here into one file
// with Cloud Storage's own compose, so the teacher's tab only has to send the
// last few seconds after Stop. The bytes never pass through this function.
const lessonCompose = createLessonComposeService({
  auth: getAuth(), appCheck: getAppCheck(), bucket: getStorage().bucket('mathgen--app.firebasestorage.app'),
  report: code => logger.warn(code)
});
exports.ansKeyLessonCompose = onRequest({
  region: 'us-central1', timeoutSeconds: 120, maxInstances: 3,
  concurrency: 10, memory: '256MiB', invoker: 'public'
}, lessonCompose.handler);

// 🧩 A live class whose recording split in two (the connection dropped and the
// recorder started again) is joined here into ONE video: ffmpeg remuxes the
// parts in order without re-encoding (see lesson-join.js). The parts are
// downloaded to /tmp, which is memory, so the instance is large; it runs a
// few times a month for a minute or two and scales to zero.
const lessonJoin = createLessonJoinService({
  identify: req => lessonCompose.identify(req),
  bucket: getStorage().bucket('mathgen--app.firebasestorage.app'),
  report: (code, error) => logger.warn(code, { message: String(error?.message || error || '').slice(0, 300), detail: String(error?.stderr || '').slice(-1200) })
});
exports.ansKeyLessonJoin = onRequest({
  region: 'us-central1', timeoutSeconds: 1800, maxInstances: 1,
  concurrency: 1, memory: '16GiB', cpu: 4, invoker: 'public'
}, lessonJoin.handler);

// ✂️ The lesson video editor in Polymath Online (v1.34.0): Save renders the
// teacher's edit with ffmpeg from the untouched original (kept once under
// pdf-annotator/lesson-edits/) and writes it over the lesson's own file with
// the same download token, so every link students already have plays the
// edited lesson. Restore original copies the original back. See
// lesson-edit.js. Re-encoding an hour of class takes minutes, so the instance
// is large and may run up to an hour; it scales to zero.
const lessonEdit = createLessonEditService({
  identify: req => lessonCompose.identify(req),
  bucket: getStorage().bucket('mathgen--app.firebasestorage.app'),
  db: getFirestore(), FieldValue,
  report: (code, error) => logger.warn(code, { message: String(error?.message || error || '').slice(0, 300), detail: String(error?.stderr || '').slice(-1200) })
});
exports.ansKeyLessonEdit = onRequest({
  region: 'us-central1', timeoutSeconds: 3600, maxInstances: 2,
  concurrency: 1, memory: '16GiB', cpu: 4, invoker: 'public'
}, lessonEdit.handler);

// ✉ A student's account email, changed by the teacher and verified by the
// student (v1.194.0). The verification email is sent by Firebase Auth's own
// mailer, reached with this function's service credential; see
// account-email.js. The new address takes over only once its link is opened.
async function projectAccessToken() {
  const credential = getApp().options.credential;
  if (credential && typeof credential.getAccessToken === 'function') {
    const token = await credential.getAccessToken();
    if (token && token.access_token) return token.access_token;
  }
  // The metadata server is what the credential itself asks on Cloud Run.
  const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
  if (!res.ok) throw new Error('No service credential for the mailer.');
  return (await res.json()).access_token;
}
const accountEmail = createAccountEmailService({
  auth: getAuth(), appCheck: getAppCheck(), db: getFirestore(),
  mailer: createFirebaseMailer({ accessToken: projectAccessToken, adminAuth: getAuth() }),
  report: (code, error) => logger.warn(code, { message: String(error?.message || error || '').slice(0, 300) })
});
exports.ansKeyAccountEmail = onRequest({
  region: 'us-central1', timeoutSeconds: 60, maxInstances: 3,
  concurrency: 20, memory: '256MiB', invoker: 'public'
}, accountEmail.handler);

// 🎥 The live class (v1.207.0): LiveKit access tokens, and the switch that
// opens and closes the class. The LiveKit API secret is pasted once by the
// teacher in the app and stored ENCRYPTED in a server-only collection; the
// encryption key is derived from a secret already in Secret Manager, so no
// new secret has to be created before this deploys. See live-class.js.
const liveClass = createLiveClassService({
  auth: getAuth(), appCheck: getAppCheck(), db: getFirestore(),
  master: () => openaiKey.value(),
  report: (code, error) => logger.warn(code, { message: String(error?.message || error || '').slice(0, 300) })
});
exports.ansKeyLiveClass = onRequest({
  // 🛟 v1.266.2: more room at the start of a lesson, when every child joins
  // at once. A refused or killed request reaches the browser as "no wifi".
  region: 'us-central1', secrets: [openaiKey], timeoutSeconds: 60, maxInstances: 20,
  concurrency: 40, memory: '512MiB', invoker: 'public'
}, liveClass.handler);

// Robot Arena shares the Live identity check, without access to class actions,
// model providers or secrets. A single instance advances one hosted battle.
const { createService: createArena } = require('./arena/service');
exports.robotArena = onRequest({
  region: 'asia-southeast1', invoker: 'public', minInstances: 0, maxInstances: 1,
  cpu: 1, memory: '512MiB', concurrency: 160, timeoutSeconds: 60
}, createArena({ identify: liveClass.identify, db: getFirestore() }));
