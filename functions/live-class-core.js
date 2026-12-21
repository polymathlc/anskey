'use strict';
// 🎥 The live class (v1.207.0): a video lesson inside Ans Key, on LiveKit.
// 🎟 v1.219.0: a trial booking's own live link (kind 'trialpass', below).
//
// This function is the ONLY place a LiveKit credential exists. The browser
// never sees the API secret: it asks here for a short-lived access token,
// signed with the secret, that lets ONE identity into ONE room with exactly
// the permissions its role is allowed. Everything else — the room, the
// cameras, the questions and the answers — then flows between the browsers
// and LiveKit Cloud directly.
//
// Who may do what is decided here and nowhere else:
//   - The teacher (the one admin account, verified, with App Check) may save
//     the LiveKit keys, open and close the class, mute or remove a
//     participant, and join with `roomAdmin`.
//   - Any other signed-in, non-anonymous account with App Check is a student.
//     A student may join ONLY while the teacher has the class open, and only
//     as the name they picked and confirmed (`r:<family>_<student>` from the
//     /office roster, or `g:<their own uid>` for a trial) — the identity is the
//     server's, so a student can never speak as the teacher. A student removed this
//     lesson is refused until the teacher lets them back in.
//
// Storage, all written with the Admin SDK only:
//   ansKeyLiveClassConfig/livekit  — {url, apiKey, secret:{v,iv,tag,data}, at, by}
//                                    The secret is AES-256-GCM encrypted with a
//                                    key derived (HKDF) from a server secret, so
//                                    the document alone is not a credential.
//   ansKeyLiveClassState/main      — {open, epoch, room, startedAt, closedAt,
//                                    teacherUid, removed:{uid:at}, letIn,
//                                    lobby, lobbyUntil, waitRoom}
//                                    lobby: a waiting room opened by the
//                                    first student before the teacher came
//                                    (v1.239.0); waitRoom: the class began
//                                    as one, so its door stays open.
//   ansKeyLiveClassConfig/settings — {earlyMin} how early students may join
//   liveClassRooms/main            — {open, epoch, room, startedAt, at}
//                                    A public MIRROR the student's app listens
//                                    to so a "Class is live" badge can appear.
//                                    It decides nothing: every token is judged
//                                    against the server-only state above.
// The ansKeyLiveClass* collections are server-only like ansKeyLiveSessions;
// never add client rules for them.

const { createHash, createHmac, createCipheriv, createDecipheriv, hkdfSync, randomBytes } = require('node:crypto');
const { APP_ID, TEACHER_EMAIL, allowedOrigin } = require('./live-service');

const CONFIG_COLLECTION = 'ansKeyLiveClassConfig';
const STATE_COLLECTION = 'ansKeyLiveClassState';
const MIRROR_COLLECTION = 'liveClassRooms';
const LIVE_CLASS_LIMITS = Object.freeze({
  bodyBytes: 20000,
  urlMax: 300,
  keyMax: 120,
  secretMin: 16,
  secretMax: 400,
  nameMax: 60,
  identityMax: 140,
  teacherTtlSeconds: 6 * 3600,
  studentTtlSeconds: 4 * 3600,
  removedMax: 200,
  checkTimeoutMs: 8000,
  // 📈 A parent's performance report (v1.214.0): the HTML card with every
  // question, so it may be far bigger than any other request here.
  reportBytes: 960000,
  // 📒 v1.229.0: one batch of children's rows (live-class.js sends six at a time).
  learnBytes: 4800000,
  reportHtmlMax: 300000,
  reportTextMax: 60000,
  reportSubjectMax: 200,
  reportTo: 4
});
// ✉ Parent reports go out the way every Polymath email does: a document in
// `mail`, sent by the Trigger Email extension as the centre's own address.
const REPORT_MAIL_COLLECTION = 'mail';
const REPORT_MAIL_PREFIX = 'live-class-report-';
const REPORT_FROM = 'Polymath Learning Centre <admin@polymathlc.com.sg>';
const REPORT_REPLY_TO = 'admin@polymathlc.com.sg';
const REPORT_EMAIL_RE = /^[^\s@<>(),;:\\"]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i;
function reportEmails(list, max) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const e = String(raw == null ? '' : raw).trim().toLowerCase();
    if (e.length <= 254 && REPORT_EMAIL_RE.test(e) && !out.includes(e)) out.push(e);
    if (out.length >= (max || LIVE_CLASS_LIMITS.reportTo)) break;
  }
  return out;
}
// Only inline image bytes from the teacher are accepted. The mailer never
// receives a file path, external URL or arbitrary attachment options.
function reportAttachments(images, html) {
  if (images == null) return [];
  if (!Array.isArray(images) || images.length > 240) fail(400, 'invalid_picture', 'Check the pictures in this report.');
  const seen = new Set();
  return images.map(image => {
    const { cid, mime, data } = image || {};
    if (!/^(question|work)-[a-zA-Z0-9_-]{1,64}$/.test(cid) || seen.has(cid) || !html.includes('src="cid:' + cid + '"') ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(mime) || typeof data !== 'string' ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail(400, 'invalid_picture', 'Check the pictures in this report.');
    seen.add(cid);
    return { filename: cid + '.' + mime.slice(6), cid, contentType: mime, content: data, encoding: 'base64', contentDisposition: 'inline' };
  });
}
// The `mail` document for one report. The HTML was built by the teacher's
// own app (every field in it escaped there); the subject is one line.
function reportMail({ to, subject, html, text, epoch, rosterId, test, by, at }) {
  const subj = String(subject == null ? '' : subject).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIVE_CLASS_LIMITS.reportSubjectMax);
  return {
    to: to.slice(), from: REPORT_FROM, replyTo: REPORT_REPLY_TO,
    message: { subject: subj || 'Live lesson report', html: String(html || ''), text: String(text || '') },
    liveClassReport: { epoch: Number(epoch) || 0, rosterId: typeof rosterId === 'string' ? rosterId.slice(0, 130) : '', test: test === true, by: by || '', at: at || 0 }
  };
}
/* ---------- 🙋 Attendance and absence alerts (v1.218.0) ----------
   Zhi Kai, 20 Nov 2026: "Attendance is taken from the live lesson, and a
   parent gets a message if their child has not joined ten minutes in, plus
   a catch-up link afterwards. When a student is absent, any reports sent to
   parents show that."

   Attendance is ONLY what the Ans Key live class saw: a child counts as here
   once they joined it (on a computer, a tablet or a 📱 Zoom answer phone). A
   child who is on Zoom without ever opening the live class is NOT seen, so
   the teacher (here) and the office (polymathlc.com.sg/office/#lessons) can
   mark anyone as here by hand, and a child marked here is never emailed.

   The record of one day, beside the office's other settings (admins only):
     officeSettings/attend-YYYY-MM-DD = {
       kind: 'attendance-day', day,
       live:   { [slotId]: { epoch, slot, label, start, end, release, startedAt,
                             dueAt, checkedAt, closedAt, expected: {rosterId: name},
                             joined: {rosterId: first join ms}, final } },
       alerts: { [slotId__rosterId]: { late: {at, to, id}, catchup: {at, to, id} } },
       marks:  { [slotId__rosterId]: { s: 'here' | 'absent', by, at } }   // by hand
     }
   The live class writes `live` and `alerts`; the office writes `marks` too.
   Every email is a document in `mail` with a fixed id per child per lesson,
   made only when it does not exist yet, so a parent is never told twice. */
const ATTEND_COLLECTION = 'officeSettings';
const ATTEND_KIND = 'attendance-day';
const ATTEND_PREFIX = 'attend-';
const ABSENT_MAIL_PREFIX = 'live-class-absent-';
const CATCHUP_MAIL_PREFIX = 'live-class-catchup-';
const SITE_URL = 'https://polymathlc.com.sg';
const LIVE_URL = SITE_URL + '/live/';
const ONLINE_URL = SITE_URL + '/online/';
const RELEASE_AFTER_MS = 15 * 60000;      // the lesson clock: answer keys open 15 min after the end
const ATTEND_EXPECTED_MAX = 60;
function sgDayKey(ms) { return new Date(Number(ms) + 8 * 3600000).toISOString().slice(0, 10); }
function attendDocId(day) { return ATTEND_PREFIX + (/^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? day : 'invalid'); }
function attendKey(slotId, rosterId) { return String(slotId || '') + '__' + String(rosterId || ''); }
// The lesson a class belongs to: the slot's own times on the day the class
// was opened. A class opened on another day (a moved lesson) runs from when
// it was opened, for as long as the slot's lesson.
function lessonWindow(slotId, startedAt) {
  const times = slotTimes(slotId);
  const at = Number(startedAt) || 0;
  if (!times || !(at > 0)) return null;
  const c = sgClock(at);
  const lengthMs = Math.max(30, times.end - times.start) * 60000;
  if (c.code === times.code) {
    const start = c.midnight + times.start * 60000;
    // Opened more than two hours after its own start: that is a lesson of its own.
    if (at - start <= 2 * 3600000) {
      const end = c.midnight + times.end * 60000;
      return { day: sgDayKey(start), start, end, release: end + RELEASE_AFTER_MS, moved: false, startLabel: times.startLabel, endLabel: times.endLabel };
    }
  }
  return { day: sgDayKey(at), start: at, end: at + lengthMs, release: at + lengthMs + RELEASE_AFTER_MS, moved: true,
    startLabel: clockLabel(c.minutes), endLabel: clockLabel(c.minutes + lengthMs / 60000) };
}
// When the "not joined yet" check is due: N minutes after the lesson started,
// or after the class was opened when the teacher opened it late.
function absentDueAt(win, startedAt, afterMin) {
  if (!win) return 0;
  return Math.max(win.start, Number(startedAt) || 0) + cleanAbsentAfter(afterMin) * 60000;
}
// { rosterId: ms } from the teacher's device, cleaned: roster keys only,
// times that make sense for this lesson.
function cleanJoined(map, from, to) {
  const out = {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
  let n = 0;
  for (const k of Object.keys(map)) {
    if (n >= ATTEND_EXPECTED_MAX * 2) break;
    if (!splitRosterKey(k)) continue;
    const at = Math.floor(Number(map[k]));
    if (!Number.isFinite(at) || at < from || at > to) continue;
    out[k] = at; n++;
  }
  return out;
}
function cleanIdList(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(String).filter(k => splitRosterKey(k)))].slice(0, ATTEND_EXPECTED_MAX);
}
// Who was meant to be in the lesson and who was not: { present, missing }.
// joined and marks come from the day's record; a child marked here by hand
// counts as here, a child marked absent by hand as absent even if joined.
function attendanceSplit(expected, joined, marks, slotId) {
  const present = [], missing = [];
  for (const id of Object.keys(expected || {})) {
    const m = marks && marks[attendKey(slotId, id)];
    const s = m && (m.s === 'here' || m.s === 'absent') ? m.s : '';
    if (s === 'here' || (!s && joined && joined[id])) present.push(id); else missing.push(id);
  }
  return { present, missing };
}
function escHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function firstWord(name) { return String(name || '').trim().split(/\s+/)[0] || 'your child'; }
function greeting(parentName) {
  const p = String(parentName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return p && p.toLowerCase() !== 'parent' ? 'Hi ' + p + ',' : 'Hello,';
}
function dateWords(ms) {
  const d = new Date(Number(ms) + 8 * 3600000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return days[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + months[d.getUTCMonth()];
}
function clockOf(ms) { const c = sgClock(ms); return clockLabel(c.minutes); }
// "P5 Science" from the timetable (or "your lesson").
function classWords(slotId, schedule) {
  const slot = ((schedule && schedule.slots) || {})[slotId] || {};
  const sub = String(slot.subject || '').trim();
  const subject = /^math/i.test(sub) ? 'Maths' : sub;
  return slot.level && subject ? (slot.type === 'master' ? 'Master Class ' : '') + levelLabel(slot.level) + ' ' + subject : 'lesson';
}
function mailCard(title, colour, paragraphs, button) {
  const P = 'font-size:15px;line-height:1.6;margin:0 0 12px;color:#10303a;';
  let h = '<div style="background:#f4f8f9;padding:18px 10px;font-family:Arial,Helvetica,sans-serif;"><div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #d1eaee;overflow:hidden;">';
  h += '<div style="background:' + colour + ';color:#ffffff;padding:16px 20px;font-size:18px;font-weight:700;">' + escHtml(title) + '</div><div style="padding:18px 20px 8px;">';
  paragraphs.forEach(p => { h += '<p style="' + P + '">' + p + '</p>'; });
  if (button) h += '<p style="margin:16px 0 18px;"><a href="' + escHtml(button.href) + '" style="display:inline-block;background:' + colour + ';color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px;font-size:15px;">' + escHtml(button.label) + '</a></p>';
  h += '<p style="font-size:12px;line-height:1.5;color:#6b7f85;margin:14px 0 12px;">Polymath Learning Centre · reply to this email with any question.</p></div></div></div>';
  return h;
}
/* "Not joined yet", N minutes into the lesson. */
function absentEmail({ parentName, childName, classLabel, startMs, joinUrl, catchUp }) {
  const first = firstWord(childName);
  const subject = first + ' has not joined today’s ' + classLabel + ' yet (' + clockOf(startMs) + ')';
  const after = catchUp ? ' After the lesson we will email you a catch-up link with the worksheet, the answer key and the lesson video.' : '';
  const lines = [
    greeting(parentName),
    first + '’s ' + classLabel + ' lesson started at ' + clockOf(startMs) + ' today (' + dateWords(startMs) + '), and ' + first + ' has not joined the live class yet.',
    'If ' + first + ' is on the way, tap the button below to join straight away.',
    'If ' + first + ' is in the lesson on Zoom, or is away today, there is nothing you need to do.' + after
  ];
  const html = mailCard('⏰ ' + first + ' has not joined yet', '#b26a00', lines.map(escHtml), { href: joinUrl, label: 'Join the lesson now' });
  const text = lines.join('\n\n') + '\n\nJoin the lesson: ' + joinUrl + '\n\nPolymath Learning Centre · reply to this email with any question.';
  return { subject, html, text };
}
/* "Missed today's lesson": the catch-up, when the class ends. */
function catchUpEmail({ parentName, childName, classLabel, win }) {
  const first = firstWord(childName);
  const when = dateWords(win.start) + ', ' + win.startLabel + (win.endLabel ? ' – ' + win.endLabel : '');
  const subject = 'Catch-up for ' + first + ': ' + classLabel + ' on ' + dateWords(win.start);
  const lines = [
    greeting(parentName),
    first + ' was absent from today’s ' + classLabel + ' lesson (' + when + '). We missed ' + first + '! Here is how to catch up at home:',
    '1. Open Polymath Online: the worksheet from today’s lesson, its answer key and the lesson video are there from ' + clockOf(win.release) + '.',
    '2. Work through the worksheet first, then check each answer with the answer key.',
    '3. Watch the lesson video for the parts that are new, and bring any question to the next lesson.',
    'If ' + first + ' was actually in the lesson (for example on Zoom), please reply and we will correct our record.'
  ];
  const html = mailCard('📚 Catch-up for ' + first, '#056c76', lines.map(escHtml), { href: ONLINE_URL, label: 'Open Polymath Online' });
  const text = lines.join('\n\n') + '\n\nPolymath Online: ' + ONLINE_URL + '\n\nPolymath Learning Centre · reply to this email with any question.';
  return { subject, html, text };
}
function alertMail({ to, subject, html, text, kind, slot, rosterId, epoch, day, by, at }) {
  return {
    to: to.slice(), from: REPORT_FROM, replyTo: REPORT_REPLY_TO,
    message: { subject: String(subject).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, LIVE_CLASS_LIMITS.reportSubjectMax), html, text },
    liveClassAttendance: { kind, slot, rosterId, epoch: Number(epoch) || 0, day, by: by || '', at: at || 0 }
  };
}
function alertMailId(kind, day, slotId, rosterId) {
  return (kind === 'catchup' ? CATCHUP_MAIL_PREFIX : ABSENT_MAIL_PREFIX) + day + '-' + String(slotId).replace(/[^A-Za-z0-9-]/g, '') + '-' + String(rosterId).replace(/[^A-Za-z0-9_-]/g, '');
}

const ACTIONS = new Set(['status', 'config', 'configure', 'forget', 'open', 'close', 'slots', 'roster', 'token', 'mute', 'remove', 'readmit', 'settings', 'letin', 'passes', 'repass', 'pass', 'study', 'guest', 'guestreq', 'report', 'attendance', 'trial', 'lobby', 'demo', 'allow', 'chat', 'learn', 'probe']);
const TEACHER_ACTIONS = new Set(['probe', 'config', 'configure', 'forget', 'open', 'close', 'slots', 'mute', 'remove', 'readmit', 'allow', 'chat', 'settings', 'letin', 'passes', 'repass', 'report', 'attendance', 'demo', 'learn', 'guestreq']);

/* ---------- 🧪 Demo mode (v1.223.0) ----------
   A practice room only the teacher can see or enter. The teacher opens it,
   and joins it AS STUDENTS too (from this device, another tab or their own
   phone signed in to the same account) to try every part of the class.
   - Its state is `ansKeyLiveClassState/demo`, server-only, beside (never
     instead of) the real class's `main`: a real class and a demo can run at
     the same time and neither ever sees the other.
   - The public mirror `liveClassRooms/main` is NEVER written for a demo, so no
     child's 🎥 button glows, no waiting window opens and nothing says the
     teacher is live.
   - Every demo op is TEACHER_ACTIONS: a student's account (Google or
     anonymous) is refused before anything is read, so no child can get a
     token into it, whatever they type.
   - The room's name carries a random part (`polymath-demo-<epoch>-<hex>`) and
     is handed only to the teacher's own account.
   - No lesson-time door, no roster, no slot, no attendance, no parent email,
     no make-up or PIN rule: none of the real class's limits apply. A demo
     student is `g:demo-<n>` with kind `demo` (n = 1…DEMO_STUDENTS_MAX), named
     whatever the teacher types. */
const DEMO_ROOM_PREFIX = 'polymath-demo-';
const DEMO_OPS = Object.freeze(['status', 'open', 'token', 'join', 'close']);
const DEMO_STUDENTS_MAX = 30;
const DEMO_TTL_SECONDS = 12 * 3600;
function demoRoomFor(epoch, salt) { return DEMO_ROOM_PREFIX + String(epoch) + '-' + String(salt || ''); }
function demoSeat(v) { const n = Math.floor(Number(v)); return n >= 1 && n <= DEMO_STUDENTS_MAX ? n : 0; }
function demoIdentity(n) { const k = demoSeat(n); return k ? 'g:demo-' + k : ''; }
function isDemoIdentity(id) { return /^g:demo-\d{1,2}$/.test(String(id || '')) && !!demoSeat(String(id).slice(7)); }
// 🔗 Personal links and PINs (v1.210.0). A child's own link carries a code
// the server can CHECK but nobody can make: the roster key, a generation
// (bumped when a link is lost) and an HMAC over both, keyed from the same
// server secret as the LiveKit secret's seal but with its own HKDF label. The
// PIN is the short spoken fallback: four digits, unique across the roster,
// tried only while a class is open, and counted so it cannot be walked.
const PASS_INFO = 'personal-link-v1';
const PASS_MAC_CHARS = 16;                 // 96 bits of base64url
const PASS_RE = /^([A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60})\.(\d{1,6})\.([A-Za-z0-9_-]{16})$/;
const PIN_RE = /^\d{4}$/;
const PIN_WEAK = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876', '1212', '6969', '2580', '1004', '2000', '2026', '2027']);
const PIN_LIMITS = Object.freeze({ windowMs: 10 * 60 * 1000, perUid: 6, total: 60 });
// 📖 The same link or PIN signs a child into Study Buddy (v1.211.0). The
// account is the CHILD's on the /office roster, not the device's: a custom
// token for `office-<family>-<child>` carrying `officePass: true`, so the
// child's mistake book and worksheets follow them to any device. A PIN can be
// typed at any hour on Study Buddy (there is no class to be open), so its
// misses are counted in a bucket of their own, tighter and over an hour.
const STUDY_UID_PREFIX = 'office-';
const STUDY_PIN_LIMITS = Object.freeze({ windowMs: 60 * 60 * 1000, perUid: 5, total: 30 });
const PROFILES_COLLECTION = 'studentProfiles';
const STUDY_ONBOARD_VERSION = 2;           // Study Buddy's ONBOARD_VERSION
const LIVE_CLASS_ORIGINS = Object.freeze(['https://polymathlc.github.io', 'https://polymathlc.com.sg', 'https://www.polymathlc.com.sg']);
const ROOM_PREFIX = 'polymath-class-';
const HKDF_SALT = 'ans-key-live-class';
const HKDF_INFO = 'livekit-api-secret-v1';

class LiveClassError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
function fail(status, code, message) { throw new LiveClassError(status, code, message); }

/* ---------- pure helpers (all exported for the tests) ---------- */

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(typeof input === 'string' ? input : JSON.stringify(input));
  return buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(text) {
  const s = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(s + '='.repeat((4 - s.length % 4) % 4), 'base64');
}

// A LiveKit access token is an ordinary HS256 JWT: the API key is the issuer,
// the identity is the subject, and `video` holds the grants.
function signAccessToken({ apiKey, apiSecret, identity, name, ttlSeconds, video, metadata, attributes, now }) {
  if (!apiKey || !apiSecret) throw new Error('LiveKit keys are missing.');
  const t = Math.floor((now == null ? Date.now() : now) / 1000);
  const payload = {
    iss: apiKey,
    nbf: t - 10,
    exp: t + Math.max(60, Math.floor(ttlSeconds || 3600)),
    video: video || {}
  };
  if (identity) { payload.sub = identity; payload.jti = identity; }
  if (name) payload.name = name;
  if (metadata) payload.metadata = typeof metadata === 'string' ? metadata : JSON.stringify(metadata);
  if (attributes && Object.keys(attributes).length) payload.attributes = attributes;
  const head = b64url({ alg: 'HS256', typ: 'JWT' });
  const body = b64url(payload);
  const sig = b64url(createHmac('sha256', apiSecret).update(head + '.' + body).digest());
  return head + '.' + body + '.' + sig;
}
function readAccessToken(token, apiSecret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const sig = b64url(createHmac('sha256', apiSecret).update(parts[0] + '.' + parts[1]).digest());
  if (sig !== parts[2]) return null;
  try { return JSON.parse(b64urlDecode(parts[1]).toString('utf8')); } catch { return null; }
}

// The LiveKit project URL, as LiveKit Cloud shows it: wss://name.livekit.cloud.
// A self-hosted server (or the test server) may be ws:// on localhost only.
function cleanUrl(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text || text.length > LIVE_CLASS_LIMITS.urlMax) return '';
  let u;
  try { u = new URL(text); } catch { return ''; }
  if (u.username || u.password || u.search || u.hash) return '';
  const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  if (u.protocol === 'https:') u.protocol = 'wss:';
  if (u.protocol === 'http:' && local) u.protocol = 'ws:';
  if (u.protocol !== 'wss:' && !(u.protocol === 'ws:' && local)) return '';
  if (!/^[a-z0-9.-]+$/i.test(u.hostname)) return '';
  const path = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
  return u.protocol + '//' + u.host + path;
}
// The server API lives on the same host over HTTP(S).
function httpBase(url) {
  const clean = cleanUrl(url);
  if (!clean) return '';
  return clean.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
}
function cleanKey(value) {
  const text = String(value == null ? '' : value).trim();
  return /^[A-Za-z0-9_-]{4,120}$/.test(text) ? text : '';
}
function cleanSecret(value) {
  const text = String(value == null ? '' : value).trim();
  if (text.length < LIVE_CLASS_LIMITS.secretMin || text.length > LIVE_CLASS_LIMITS.secretMax) return '';
  return /^[\x21-\x7e]+$/.test(text) ? text : '';
}
function maskKey(key) {
  const k = String(key || '');
  if (k.length <= 6) return k ? '••••' : '';
  return k.slice(0, 3) + '•••' + k.slice(-3);
}
function cleanName(value, fallback) {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (text || fallback || '').slice(0, LIVE_CLASS_LIMITS.nameMax);
}
// t: the teacher · r: a roster student (the students/{id} doc, so a mark or a
// point lands on the same record the wheel and the rewards use) · g: a trial
// guest, keyed by the device's own (often anonymous) account.
function cleanIdentity(value) {
  const text = String(value == null ? '' : value);
  return /^[trg]:[A-Za-z0-9_-]{1,128}$/.test(text) ? text : '';
}
function cleanSlot(value) { const text = String(value == null ? '' : value).trim(); return isSlotId(text) ? text : ''; }
/* ---------- the class list: /office's enrolled students ----------
   polymathlc.com.sg/office (polymathlc/cer office/) is where the centre keeps
   every family: `officeFamilies/{id}` = {status, lastMonth, pauseFrom,
   pauseUntil, email, email2, students:[{id, name, level, status,
   classes:[{slotId:'WED-2', mode, custom, label}]}]}, and the timetable is
   `schedule_config/main.slots[slotId]` = {level, subject, type, …}. Those
   collections are admin-only, so only this function reads them, and a
   student's device is only ever sent NAMES — never a parent, a phone number
   or a fee. The timetable constants below are office-core.mjs's (DAYS,
   WEEKDAY_TIMES, SATURDAY_TIMES); keep them equal. */
const OFFICE_FAMILIES = 'officeFamilies';
const SCHEDULE_DOC = ['schedule_config', 'main'];
const WEEKDAY_TIMES = [{ n: 1, label: '3:00pm – 4:45pm' }, { n: 2, label: '5:00pm – 6:45pm' }, { n: 3, label: '7:00pm – 8:45pm' }];
const SATURDAY_TIMES = [{ n: 1, label: '9:00am – 10:45am' }, { n: 2, label: '11:00am – 12:45pm' }, { n: 3, label: '1:00pm – 2:45pm' }];
const DAYS = [
  { code: 'MON', name: 'Monday', short: 'Mon', times: WEEKDAY_TIMES }, { code: 'TUE', name: 'Tuesday', short: 'Tue', times: WEEKDAY_TIMES },
  { code: 'WED', name: 'Wednesday', short: 'Wed', times: WEEKDAY_TIMES }, { code: 'THU', name: 'Thursday', short: 'Thu', times: WEEKDAY_TIMES },
  { code: 'FRI', name: 'Friday', short: 'Fri', times: WEEKDAY_TIMES }, { code: 'SAT', name: 'Saturday', short: 'Sat', times: SATURDAY_TIMES }
];
function slotParts(id) {
  const [code, n] = String(id || '').split('-');
  const day = DAYS.find(d => d.code === code) || null;
  const time = day ? day.times.find(t => String(t.n) === String(n)) || null : null;
  return { day, time };
}
function isSlotId(id) { const p = slotParts(id); return !!(p.day && p.time); }
function levelLabel(level) {
  const v = String(level || '').trim();
  if (/^P[1-6]$/i.test(v)) return 'P' + v.slice(1);
  if (/^S(ec)?\s*\d$/i.test(v)) return 'Sec ' + v.replace(/\D/g, '');
  return v;
}
// "Wed 5:00pm · P5 Science" — the label a teacher and a child both read.
function slotLabel(id, schedule) {
  const { day, time } = slotParts(id);
  if (!day || !time) return String(id || '');
  const slot = ((schedule && schedule.slots) || {})[id] || {};
  const what = slot.level && slot.subject ? (slot.type === 'master' ? 'Master Class · ' : '') + levelLabel(slot.level) + ' ' + slot.subject : '';
  return day.short + ' ' + time.label.split(/\s*[–—-]\s*/)[0] + (what ? ' · ' + what : '');
}
function startMinutes(label) {
  const m = String(label || '').match(/(\d{1,2}):(\d{2})\s*([ap])\.?m/i);
  if (!m) return 24 * 60;
  return (Number(m[1]) % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2]);
}
function slotOrder(id) {
  const { day, time } = slotParts(id);
  return day ? DAYS.indexOf(day) * 2000 + startMinutes(time && time.label) : 99999;
}
// "YYYY-MM" in Singapore.
function sgMonth(nowMs) { return new Date((Number(nowMs) || Date.now()) + 8 * 3600000).toISOString().slice(0, 7); }
function monthOf(v) { const m = /^(\d{4})-(\d{2})/.exec(String(v || '')); return m ? m[1] + '-' + m[2] : ''; }

/* ---- 🚪 The lesson-time gate (v1.208.0) ----------------------------------
   A student may join only once THEIR lesson is about to start: a P6 child who
   opens the class link while the P5 class is still being taught is told when
   their lesson starts instead of walking into somebody else's. The class's own
   slot decides it: from `earlyMin` minutes before its start time (Singapore
   time, the timetable's own clock) the door is open, and it stays open after
   the end time, because a lesson that runs over is still the same lesson. A
   class started on another day (a lesson moved to a Monday) waits for the
   teacher's "Let students in now" (`letIn`), which opens it whatever the
   clock says. All of it is decided HERE: the browser only paints the wait. */
const SG_OFFSET_MS = 8 * 3600000;
const DAY_MS = 86400000;
const EARLY_DEFAULT = 60;
const EARLY_MAX = 120;
// 🚪 v1.239.0 (Zhi Kai, 11 Dec 2026): "always allow students to join early to
// wait for the live lesson, without me starting it". A child may come in up to
// an hour before their lesson whatever the saved setting says (a saved 10 from
// before is lifted to 60), and until the teacher arrives the class is a waiting
// room that the first child's visit opens by itself (lobbyFor below).
const JOIN_EARLY_MIN = 60;
// How long after a lesson's start time a child can still open its waiting
// room when the teacher is late, and how long after its end an untaken
// waiting room closes by itself.
const LOBBY_LATE_MIN = 30;
const LOBBY_KEEP_AFTER_END_MIN = 30;
function earlyOf(earlyMin) { return Math.max(JOIN_EARLY_MIN, cleanEarly(earlyMin)); }
const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
function cleanEarly(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return EARLY_DEFAULT;
  return Math.max(0, Math.min(EARLY_MAX, n));
}
// 🙋 v1.218.0: absence alerts. absentMode: 'auto' (the teacher's window
// counts down a minute, then emails the parents of every child who has not
// joined), 'ask' (the window lists them with one Email button) or 'off'.
// absentAfter: minutes after the lesson starts. catchUp: when the class ends,
// email a catch-up link to the parents of every child who never came.
const ABSENT_MODES = ['auto', 'ask', 'off'];
const ABSENT_AFTER_DEFAULT = 10;
function cleanAbsentAfter(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return ABSENT_AFTER_DEFAULT;
  return Math.max(3, Math.min(45, n));
}
function cleanSettings(d) {
  const o = d && typeof d === 'object' ? d : {};
  return {
    earlyMin: o.earlyMin === undefined ? EARLY_DEFAULT : cleanEarly(o.earlyMin),
    absentMode: ABSENT_MODES.includes(o.absentMode) ? o.absentMode : 'auto',
    absentAfter: o.absentAfter === undefined ? ABSENT_AFTER_DEFAULT : cleanAbsentAfter(o.absentAfter),
    catchUp: o.catchUp !== false,
    // 👋 v1.226.0: guest sign-in on Ans Key's start screen (on unless the
    // teacher switches it off; it only ever opens during a lesson's own time).
    guestOn: o.guestOn !== false
  };
}
// Where `ms` falls in Singapore: the day's code, minutes since midnight and
// the instant that midnight was.
function sgClock(ms) {
  const local = Number(ms) + SG_OFFSET_MS;
  const midnight = local - (((local % DAY_MS) + DAY_MS) % DAY_MS);
  const d = new Date(local);
  return { code: DAY_CODES[d.getUTCDay()], dayIndex: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), midnight: midnight - SG_OFFSET_MS };
}
// A slot's start and end in minutes, from the timetable's own labels.
function slotTimes(id) {
  const { day, time } = slotParts(id);
  if (!day || !time) return null;
  const [a, b] = time.label.split(/\s*[–—-]\s*/);
  return { code: day.code, dayName: day.name, start: startMinutes(a), end: startMinutes(b || a), startLabel: a, endLabel: b || '' };
}
function clockLabel(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return ((h % 12) || 12) + ':' + String(mm).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
}
// { open:true } or { open:false, reason, startsAt, opensAt, message }.
function joinGate(slotId, nowMs, earlyMin, letIn) {
  if (letIn === true) return { open: true, reason: 'let_in' };
  const times = slotTimes(slotId);
  if (!times) return { open: true, reason: 'no_slot' };
  const early = earlyOf(earlyMin);
  const c = sgClock(nowMs);
  const target = DAY_CODES.indexOf(times.code);
  let ahead = (target - c.dayIndex + 7) % 7;
  if (ahead === 0 && c.minutes >= times.start - early) return { open: true, reason: 'on_time' };
  const startsAt = c.midnight + ahead * DAY_MS + times.start * 60000;
  const opensAt = startsAt - early * 60000;
  const from = early ? ' You can join from ' + clockLabel(times.start - early) + '.' : '';
  if (ahead === 0) {
    return { open: false, reason: 'early', startsAt, opensAt, early, now: nowMs,
      message: 'Your lesson starts at ' + times.startLabel + '.' + from };
  }
  return { open: false, reason: 'other_day', startsAt, opensAt, early, now: nowMs,
    message: 'This class is on ' + times.dayName + ' at ' + times.startLabel + '. Your teacher can let you in early.' };
}
// A make-up pick whose OWN lesson is later today: they belong in that lesson,
// not in this one. Null when nothing stands in the way.
function laterLessonToday(student, currentSlot, nowMs, earlyMin, schedule) {
  const c = sgClock(nowMs);
  const early = earlyOf(earlyMin);
  for (const id of (student && student.slots) || []) {
    if (id === currentSlot) continue;
    const t = slotTimes(id);
    if (!t || t.code !== c.code) continue;
    if (c.minutes < t.start - early) {
      return { slot: id, startsAt: c.midnight + t.start * 60000, opensAt: c.midnight + (t.start - early) * 60000,
        message: 'Your lesson today (' + slotLabel(id, schedule) + ') starts at ' + t.startLabel + '.' + (early ? ' You can join it from ' + clockLabel(t.start - early) + '.' : '') };
    }
  }
  return null;
}
// 🛋 The waiting room (v1.239.0). Which lesson a child arriving while no
// class is open is waiting for: a lesson today (with children in it) whose
// window runs from `early` minutes before its start to LOBBY_LATE_MIN after
// it. `prefer` (a trial booking's own slot) wins when it is in its window.
// A lesson the teacher already opened and ended today never reopens by
// itself. Returns { slot, startsAt, opensAt, until } or, when it is too early,
// { next: {slot, startsAt, opensAt} } (null when nothing is on today).
function lobbyFor(nowMs, earlyMin, taught, prev, prefer) {
  const c = sgClock(nowMs);
  const day = DAYS.find(d => d.code === c.code);
  if (!day) return { next: null };
  const early = earlyOf(earlyMin);
  const ids = day.times.map(time => day.code + '-' + time.n).filter(id => (taught && taught.has(id)) || id === prefer);
  let best = null, next = null;
  for (const id of ids) {
    const t = slotTimes(id);
    if (!t) continue;
    const startsAt = c.midnight + t.start * 60000;
    const opensAt = startsAt - early * 60000;
    const lateTo = startsAt + LOBBY_LATE_MIN * 60000;
    const until = c.midnight + Math.max(t.end, t.start + LOBBY_LATE_MIN) * 60000 + LOBBY_KEEP_AFTER_END_MIN * 60000;
    // Already taught (opened, then ended) today: the teacher has been.
    if (prev && prev.slot === id && Number(prev.closedAt) >= opensAt && Number(prev.startedAt) >= opensAt - 6 * 3600000) continue;
    if (nowMs >= opensAt && nowMs <= lateTo) {
      const cand = { slot: id, startsAt, opensAt, until };
      // The trial's own lesson first; otherwise the soonest start still to come
      // (back-to-back lessons: the next one, not the one that began earlier).
      if (id === prefer) { best = cand; break; }
      if (!best || Math.abs(startsAt - nowMs) < Math.abs(best.startsAt - nowMs)) best = cand;
    } else if (nowMs < opensAt && (!next || opensAt < next.opensAt || id === prefer)) {
      if (!next || next.slot !== prefer) next = { slot: id, startsAt, opensAt };
    }
  }
  // 📅 v1.257.0 (Zhi Kai: "/live always updated to the nearest upcoming
  // lesson"): nothing more today, so the next lesson on the timetable, however
  // many days ahead, so a child always sees WHEN, never just "not today".
  return best || { next: next || nextLessonAfter(c, early, taught, prefer) };
}
// 📅 The soonest taught lesson on a later day (1 to 7 days ahead; 7 is the
// same weekday next week). A trial booking's own lesson wins its day.
function nextLessonAfter(c, early, taught, prefer) {
  for (let ahead = 1; ahead <= 7; ahead++) {
    const day = DAYS.find(d => d.code === DAY_CODES[(c.dayIndex + ahead) % 7]);
    if (!day) continue;
    let pick = null;
    for (const time of day.times) {
      const id = day.code + '-' + time.n;
      if (!((taught && taught.has(id)) || id === prefer)) continue;
      const t = slotTimes(id);
      if (!t) continue;
      const startsAt = c.midnight + ahead * DAY_MS + t.start * 60000;
      if (id === prefer) { pick = { slot: id, startsAt, opensAt: startsAt - early * 60000 }; break; }
      if (!pick || startsAt < pick.startsAt) pick = { slot: id, startsAt, opensAt: startsAt - early * 60000 };
    }
    if (pick) return pick;
  }
  return null;
}
/* ---- 📅 A class nobody can come into (v1.257.0) ---------------------------
   Zhi Kai opened /live on his iPad on a Wednesday afternoon and was told "This
   class is not on today": the class open on the server was Monday's (MON-1,
   the first entry of the teacher's lesson list, picked by accident), so the
   lesson-time door turned every child away and, because a class was open, the
   waiting room for the lesson that WAS on could not open either.
   • classStale: a teacher's class left open from an earlier day (Singapore
     time) or for more than STALE_CLASS_MS closes by itself on the next visit,
     like an untaken waiting room (no register: the teacher is long gone).
   • wrongDayClass: a class open for another day's lesson whose door the
     teacher has not opened (no "Let students in now"). Nobody at all can come
     into it, so when a child arrives while today's lesson is in its waiting
     window the class follows that lesson (only the slot changes, exactly as
     when the teacher picks another lesson for the running class). A class the
     teacher let students into is never touched. */
const STALE_CLASS_MS = 8 * 3600000;
function classStale(state, t) {
  if (!state || state.open !== true || state.lobby === true || !Number(state.startedAt)) return false;
  if (Number(t) - Number(state.startedAt) > STALE_CLASS_MS) return true;
  return sgClock(state.startedAt).midnight < sgClock(t).midnight;
}
function wrongDayClass(state, nowMs, earlyMin) {
  if (!state || state.open !== true || state.lobby === true || doorOpen(state) || !isSlotId(state.slot)) return false;
  return joinGate(state.slot, nowMs, earlyMin, false).reason === 'other_day';
}
// The teacher's "Let students in now", or a class that began as a waiting
// room (its children are already inside; nobody else waits at the door).
function doorOpen(state) { return !!state && (state.letIn === true || state.lobby === true || state.waitRoom === true); }
// office-core's familyStateIn: is this family with the centre THIS month?
function familyState(f, period) {
  let status = String(f && f.status || 'active');
  if (status === 'inactive' || f.withdrawn === true || f.withdrawn === 'yes') status = status === 'paused' ? 'paused' : 'withdrawn';
  if (status === 'withdrawn') { const last = monthOf(f.lastMonth); return last && period <= last ? 'active' : 'withdrawn'; }
  if (status === 'paused') {
    const from = monthOf(f.pauseFrom), until = monthOf(f.pauseUntil);
    if (from && period < from) return 'active';
    if (until && period > until) return 'active';
    return 'paused';
  }
  return 'active';
}
const ID_RE = /^[A-Za-z0-9-]{1,60}$/;
// The roster key of one child: family and child ids, joined with "_" (neither
// may hold one), so `r:<key>` names the same child in every lesson.
function rosterKey(familyId, studentId) {
  return ID_RE.test(String(familyId || '')) && ID_RE.test(String(studentId || '')) ? familyId + '_' + studentId : '';
}
function splitRosterKey(key) {
  const m = /^([A-Za-z0-9-]{1,60})_([A-Za-z0-9-]{1,60})$/.exec(String(key || ''));
  return m ? { familyId: m[1], studentId: m[2] } : null;
}
// Every enrolled child, current this month, with the slots they attend.
function enrolledStudents(families, period) {
  const out = [];
  for (const f of families || []) {
    if (!f || familyState(f, period) !== 'active') continue;
    for (const st of Array.isArray(f.students) ? f.students : []) {
      if (!st || (st.status && st.status !== 'active')) continue;
      const id = rosterKey(f.id, st.id);
      const name = cleanName(st.name, '');
      if (!id || !name) continue;
      const slots = (Array.isArray(st.classes) ? st.classes : []).filter(c => c && !c.custom && isSlotId(c.slotId)).map(c => c.slotId);
      if (!slots.length) continue;
      out.push({ id, name, level: cleanName(st.level, '').slice(0, 12), slots: [...new Set(slots)] });
    }
  }
  return out;
}
// The teacher's "Lesson slot" list: every slot with a child in it, in week order.
function slotChoices(students, schedule) {
  const count = new Map();
  for (const s of students) for (const id of s.slots) count.set(id, (count.get(id) || 0) + 1);
  return [...count.keys()].sort((a, b) => slotOrder(a) - slotOrder(b))
    .map(id => ({ slot: id, label: slotLabel(id, schedule), count: count.get(id) }));
}
// The "Who are you?" lists. Names are shown IN FULL, surname included: two
// Ethans in one centre is the commonest way a child takes another child's
// name. A name still shared after that carries its level, then its slot.
function rosterLists(students, slot, schedule) {
  const all = students.filter(s => s && s.name && s.id && Array.isArray(s.slots) && s.slots.length);
  const byName = new Map();
  for (const s of all) { const k = s.name.toLowerCase(); byName.set(k, (byName.get(k) || 0) + 1); }
  const byNameLevel = new Map();
  for (const s of all) { const k = s.name.toLowerCase() + '|' + s.level; byNameLevel.set(k, (byNameLevel.get(k) || 0) + 1); }
  const label = s => {
    if (byName.get(s.name.toLowerCase()) < 2) return s.name;
    if (s.level && byNameLevel.get(s.name.toLowerCase() + '|' + s.level) < 2) return s.name + ' (' + s.level + ')';
    return s.name + ' (' + slotLabel(s.slots[0], schedule) + ')';
  };
  const sortByName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  const mine = all.filter(s => s.slots.includes(slot)).sort(sortByName)
    .map(s => ({ id: s.id, name: s.name, label: label(s), level: s.level }));
  const mineIds = new Set(mine.map(s => s.id));
  const groups = new Map();
  for (const s of all) {
    if (mineIds.has(s.id)) continue;
    const home = [...s.slots].sort((a, b) => slotOrder(a) - slotOrder(b))[0];
    if (!groups.has(home)) groups.set(home, []);
    groups.get(home).push({ id: s.id, name: s.name, label: label(s), level: s.level, slot: home });
  }
  const others = [...groups.entries()].sort((a, b) => slotOrder(a[0]) - slotOrder(b[0]))
    .map(([g, list]) => ({ slot: g, label: slotLabel(g, schedule), students: list.sort(sortByName) }));
  return { students: mine, others };
}
function roomFor(epoch) { return ROOM_PREFIX + String(epoch); }
// A new epoch is always later than the last one, even if the clock stepped back.
function nextEpoch(prev, now) {
  const p = Number(prev) || 0;
  return Math.max(p + 1, Math.floor(Number(now) || Date.now()));
}

// The permissions each role gets. A student may publish a camera and a
// microphone and send data (their answers) but never share a screen, never
// administer the room and never change their own name or metadata.
function grantsFor(role, room, sources) {
  if (role === 'teacher') {
    return { room, roomJoin: true, roomAdmin: true, canPublish: true, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: true };
  }
  // 🎛 v1.228.0: what this student may switch on is the teacher's to decide
  // (sourcesFor). An EMPTY canPublishSources means "every source" to LiveKit,
  // so a student allowed nothing gets canPublish: false instead.
  const list = Array.isArray(sources) ? PERM_SOURCES.filter(s => sources.includes(s)) : PERM_SOURCES.slice();
  if (!list.length) {
    return { room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: false };
  }
  return {
    room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true,
    canPublishSources: list, canUpdateOwnMetadata: false
  };
}

/* ---------- 🎛 Who may unmute and who may turn a camera on (v1.228.0) ----------
   Zoom's "allow participants to unmute themselves", per class AND per
   student, enforced by LiveKit itself rather than by a button the child's
   page could ignore:
     • classPerms = {mic: true, cam: true} — LOCKED for the whole class
       (nobody may switch it on unless allowed one by one);
     • perms[identity] = {mic: 'allow'|'block', cam: 'allow'|'block'} — one
       student's own exception, which beats the class rule.
   A change is written to the class's state (so a rejoin's token carries it)
   AND pushed to everyone in the room now with UpdateParticipant, after
   muting the track that is no longer allowed. A student's device is never
   asked: the permission is the server's. */
const PERM_KINDS = ['mic', 'cam'];
const PERM_SOURCES = ['camera', 'microphone'];
const PERM_SOURCE_OF = { mic: 'microphone', cam: 'camera' };
const PERM_TRACK_SOURCE = { microphone: 'MICROPHONE', camera: 'CAMERA' };
function cleanPermEntry(v) {
  const out = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of PERM_KINDS) if (v[k] === 'allow' || v[k] === 'block') out[k] = v[k];
  return out;
}
function cleanPerms(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const id of Object.keys(raw)) {
    const identity = cleanIdentity(id);
    if (!identity || identity.startsWith('t:')) continue;
    const e = cleanPermEntry(raw[id]);
    if (!Object.keys(e).length) continue;
    out[identity] = e;
    if (++n >= LIVE_CLASS_LIMITS.removedMax) break;
  }
  return out;
}
function cleanClassPerms(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { mic: r.mic === true, cam: r.cam === true };
}
// May this student switch it on? Their own exception first, then the class.
function permAllowed(state, identity, kind) {
  const own = ((state && state.perms) || {})[identity] || {};
  if (own[kind] === 'allow') return true;
  if (own[kind] === 'block') return false;
  return !cleanClassPerms(state && state.classPerms)[kind];
}
function sourcesFor(state, identity) {
  return PERM_KINDS.filter(k => permAllowed(state, identity, k)).map(k => PERM_SOURCE_OF[k]).sort();
}
function permOut(state) {
  return { perms: cleanPerms(state && state.perms), classPerms: cleanClassPerms(state && state.classPerms), chatRules: cleanChatRules(state && state.chatRules) };
}

/* ---------- 🔕 👥 Who may send a message (v1.259.0) ----------
   chatRules = { students, peers }: `students` false = every student's
   messages are OFF; `peers` true = students may also message a classmate
   (OFF by default: a student writes to the teacher only). Teacher only
   (action 'chat'), kept on the class's state, so every token — the
   teacher's and each student's — carries it and a reload cannot undo it.
   LiveKit cannot tell a message packet from an answer, so the rule is
   enforced by the device a message arrives on (live-class.js hearsFrom):
   the teacher's own device for a message to the teacher, a classmate's
   device for a message between students. A new class starts with the
   defaults. */
function cleanChatRules(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { students: r.students !== false, peers: r.peers === true };
}
function applyChatChange(rules, change) {
  const out = cleanChatRules(rules);
  let moved = false;
  if (change && typeof change.students === 'boolean') { out.students = change.students; moved = true; }
  if (change && typeof change.peers === 'boolean') { out.peers = change.peers; moved = true; }
  return moved ? out : null;
}
// The change one press makes. `allow` true / false, or null to go back to
// the class rule. `all` sets the class rule and drops every exception for it.
function applyPermChange(state, change) {
  const kind = PERM_KINDS.includes(change && change.kind) ? change.kind : '';
  if (!kind) return null;
  const perms = cleanPerms(state.perms);
  const classPerms = cleanClassPerms(state.classPerms);
  if (change.all === true) {
    if (typeof change.allow !== 'boolean') return null;
    classPerms[kind] = !change.allow;
    for (const id of Object.keys(perms)) {
      delete perms[id][kind];
      if (!Object.keys(perms[id]).length) delete perms[id];
    }
    return { perms, classPerms, kind, all: true };
  }
  const identity = cleanIdentity(change.identity);
  if (!identity || identity.startsWith('t:')) return null;
  const entry = { ...(perms[identity] || {}) };
  if (change.allow === null) delete entry[kind];
  else if (typeof change.allow === 'boolean') entry[kind] = change.allow ? 'allow' : 'block';
  else return null;
  if (Object.keys(entry).length) perms[identity] = entry; else delete perms[identity];
  return { perms, classPerms, kind, identity };
}

/* ---------- the secret at rest ---------- */

function deriveKey(master) {
  if (!master || String(master).length < 16) throw new LiveClassError(503, 'server_not_ready', 'The live class server is not ready yet. Try again in a minute.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(String(master)), Buffer.from(HKDF_SALT), Buffer.from(HKDF_INFO), 32));
}
function sealSecret(secret, master) {
  const key = deriveKey(master), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'),
    fp: createHash('sha256').update(String(master)).digest('hex').slice(0, 12) };
}
function openSecret(sealed, master) {
  if (!sealed || sealed.v !== 1) return '';
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(master), Buffer.from(sealed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]).toString('utf8');
  } catch (error) {
    if (error instanceof LiveClassError) throw error;
    return '';
  }
}

/* ---------- 🔗 personal links and PINs (v1.210.0) ---------- */

function passKey(master) {
  if (!master || String(master).length < 16) throw new LiveClassError(503, 'server_not_ready', 'The live class server is not ready yet. Try again in a minute.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(String(master)), Buffer.from(HKDF_SALT), Buffer.from(PASS_INFO), 32));
}
function passMac(rosterId, gen, master) {
  return b64url(createHmac('sha256', passKey(master)).update('pass|' + rosterId + '|' + (Number(gen) || 0)).digest()).slice(0, PASS_MAC_CHARS);
}
// The code a child's link carries: `<family>_<child>.<gen>.<mac>`.
function passCode(rosterId, gen, master) {
  if (!splitRosterKey(rosterId)) return '';
  const g = Math.max(0, Math.floor(Number(gen) || 0));
  return rosterId + '.' + g + '.' + passMac(rosterId, g, master);
}
function parsePass(code) {
  const m = PASS_RE.exec(String(code == null ? '' : code).trim());
  if (!m || !splitRosterKey(m[1])) return null;
  return { rosterId: m[1], gen: Number(m[2]), mac: m[3] };
}
function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
// A code is good when its MAC is right AND its generation is the one on file
// (a link the teacher replaced stops working, even though its MAC is real).
function checkPass(code, passes, master) {
  const p = parsePass(code);
  if (!p) return null;
  if (!sameText(p.mac, passMac(p.rosterId, p.gen, master))) return null;
  const entry = passes && passes[p.rosterId];
  const gen = entry ? Number(entry.gen) || 0 : 0;
  if (p.gen !== gen) return null;
  return p.rosterId;
}
function cleanPin(v) {
  const t = String(v == null ? '' : v).replace(/\s+/g, '');
  return PIN_RE.test(t) ? t : '';
}
// One child's PIN: drawn from the HMAC (so the same roster gives the same
// PINs on any server), stepping past weak and taken ones.
function pinFor(rosterId, gen, taken, master) {
  for (let i = 0; i < 400; i++) {
    const h = createHmac('sha256', passKey(master)).update('pin|' + rosterId + '|' + (Number(gen) || 0) + '|' + i).digest();
    const pin = String(h.readUInt32BE(0) % 10000).padStart(4, '0');
    if (PIN_WEAK.has(pin) || taken.has(pin)) continue;
    return pin;
  }
  return '';
}
function cleanPasses(raw) {
  const out = {};
  const list = raw && typeof raw === 'object' && raw.list && typeof raw.list === 'object' ? raw.list : {};
  for (const id of Object.keys(list)) {
    const e = list[id];
    if (!splitRosterKey(id) || !e || typeof e !== 'object') continue;
    out[id] = { gen: Math.max(0, Math.floor(Number(e.gen) || 0)), pin: cleanPin(e.pin), at: Number(e.at) || 0 };
  }
  return out;
}
// Gives every enrolled child an entry (generation 0 and a PIN of its own).
// Entries for children who left are KEPT: a child who comes back keeps their
// link and PIN. Returns the new map and whether anything changed.
function ensurePasses(passes, students, master, t) {
  const next = { ...passes };
  const taken = new Set(Object.values(next).map(e => e.pin).filter(Boolean));
  let changed = false;
  const seen = new Set();
  for (const e of Object.values(next)) {
    if (!e.pin) continue;
    if (seen.has(e.pin)) { e.pin = ''; changed = true; } else seen.add(e.pin);
  }
  const ids = students.map(s => s.id).sort();
  for (const id of ids) {
    const e = next[id] ? { ...next[id] } : { gen: 0, pin: '', at: t };
    if (!next[id]) changed = true;
    if (!e.pin) {
      e.pin = pinFor(id, e.gen, taken, master);
      if (e.pin) taken.add(e.pin);
      changed = true;
    }
    next[id] = e;
  }
  return { passes: next, changed };
}
function pinOwner(pin, passes) {
  const p = cleanPin(pin);
  if (!p) return '';
  const hits = Object.keys(passes).filter(id => passes[id].pin === p);
  return hits.length === 1 ? hits[0] : '';
}
// Wrong PINs are counted in ten-minute windows, per account and in all: a
// child mistyping is fine; a script walking 0000–9999 is not.
function pinTriesAllowed(tries, uid, t, limits) {
  const L = limits || PIN_LIMITS;
  const w = tries && Number(tries.win) && t - Number(tries.win) < L.windowMs ? tries : { win: t, total: 0, by: {} };
  const mine = Number(w.by && w.by[uid]) || 0;
  return { ok: mine < L.perUid && (Number(w.total) || 0) < L.total, window: w };
}
function pinTriesAfterMiss(window, uid) {
  const by = { ...(window.by || {}) };
  by[uid] = (Number(by[uid]) || 0) + 1;
  const keys = Object.keys(by);
  if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(k => delete by[k]);
  return { win: window.win, total: (Number(window.total) || 0) + 1, by };
}

/* ---------- 📖 Study Buddy from the same link (v1.211.0) ---------- */

// Whole origins only: a lookalike such as polymathlc.com.sg.example is not one.
function liveClassOrigin(origin) {
  const o = String(origin || '');
  return LIVE_CLASS_ORIGINS.includes(o) || allowedOrigin(o);
}
// The child's own Study Buddy account. Both ids are already [A-Za-z0-9-], so
// the uid is stable, readable in the console and never collides with a
// Firebase-made uid (those have no dashes).
function studyUid(rosterId) {
  const k = splitRosterKey(rosterId);
  return k ? STUDY_UID_PREFIX + k.familyId + '-' + k.studentId : '';
}
// "Maths", "Math", "Mathematics", "Science", "Maths & Science" → the words
// this app and Study Buddy store ('math' | 'science').
function subjectWords(text) {
  const t = String(text || '').toLowerCase();
  const out = [];
  if (/\bmath/.test(t)) out.push('math');
  if (/\bscience/.test(t)) out.push('science');
  return out;
}
// Every subject the child's own lessons are (their slots in the timetable).
function slotSubjects(slots, schedule) {
  const table = (schedule && schedule.slots) || {};
  const set = new Set();
  for (const id of Array.isArray(slots) ? slots : []) {
    const row = table[id];
    if (!row) continue;
    for (const w of subjectWords(row.subject)) set.add(w);
  }
  return [...set].sort();
}
// The one subject value a profile holds. P3 is Science only (the rule
// levelSubjects carries in both apps); two subjects are 'both'; a child whose
// slots name no subject falls back to the level's widest choice, which only
// ever shows MORE worksheets, never none.
function studySubject(level, subjects) {
  const lv = String(level || '').toUpperCase();
  if (lv === 'P3') return 'science';
  const list = Array.isArray(subjects) ? subjects : [];
  if (list.includes('math') && list.includes('science')) return 'both';
  if (list.length === 1) return list[0];
  return 'both';
}
// A level the two apps can match on: "P5", never "Primary 5" / "p5".
function studyLevel(level) {
  const v = String(level || '').trim();
  const m = /^(?:p|pri|primary)\s*([1-6])$/i.exec(v);
  return m ? 'P' + m[1] : v.slice(0, 12);
}
// What the server writes onto the child's roster row on every sign-in, so
// Study Buddy and Ans Key both follow /office the moment it changes.
// `tutorOnboard` answers Study Buddy's first-sign-in questions for them: the
// centre's own child is enrolled and pays no app fee.
function studyProfileDoc(student, schedule, rosterId, t, existing) {
  const level = studyLevel(student.level);
  const subject = studySubject(level, slotSubjects(student.slots, schedule));
  const doc = {
    name: student.name, level, subject,
    officeId: rosterId, levelSource: 'office', officeSlots: (student.slots || []).slice(0, 8),
    tutorOnboard: { v: STUDY_ONBOARD_VERSION, parent: '', students: [{ name: student.name, level, subject }], enrolled: true,
      payingFee: false, fee: '', via: 'office', at: new Date(Number(t) || Date.now()).toISOString() },
    updatedAt: Number(t) || Date.now()
  };
  if (!existing) doc.createdAt = Number(t) || Date.now();
  return doc;
}

/* ---------- 📒 every child's live questions and mistakes, on their own record (v1.229.0) ----------
   Zhi Kai, 7 Dec 2026: "questions and mistakes are remembered for each
   student and synced with other systems so worksheets and practice can be
   given." The teacher's live-class window sends one row per question per
   child (live-class.js learnPlan); this files them:
     - a /office child (identity r:<family>_<child>) on
       studentProfiles/office-<family>-<child>, the record Study Buddy and
       guest sign-in already keep for that child (made from /office when it
       is not there yet), and on the Google account they joined with too
       when that account already has a record of its own;
     - a trial or walk-in (identity g:…) on the account they joined with,
       only when that account already has a record (a walk-in's day record,
       a trial child's own Google account). Anything else is reported back
       as `skipped` — its answers stay in the lesson record only.
   The record holds `liveBook` { v, at, rows, lessons } — every answer,
   newest first, with the question and its key so it can be asked again —
   and `liveMistakes`, the wrong and partly-right answers in the shape of
   Study Buddy's mistake mirror (`tutorMistakes`), so a practice or worksheet
   generator reads them as it reads that. Rows are keyed `<epoch>-<qid>`:
   filing them again REPLACES them (a mark changed after the class follows).
   Arrays only, never a map that grows: a merge write never deletes a key. */
const LEARN_LIMITS = { people: 8, rowsIn: 150, rows: 160, mistakes: 80, lessons: 40, q: 500, mine: 400, ans: 400, why: 200, text: 600, option: 240 };
const LEARN_KINDS = ['mcq', 'blank', 'open', 'cloze'];
const LEARN_MARKS = ['correct', 'partial', 'wrong', 'none', ''];
function learnText(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
// The question as it may be asked again (its key included: the child's own
// record is read only by the child and the teacher, after the lesson).
function cleanLearnQuestion(kq) {
  if (!kq || typeof kq !== 'object') return null;
  const kind = LEARN_KINDS.includes(kq.kind) ? kq.kind : '';
  if (!kind) return null;
  const out = { kind, text: learnText(kq.text, LEARN_LIMITS.text) };
  if (kind === 'mcq') {
    const opts = (Array.isArray(kq.options) ? kq.options : []).slice(0, 6).map(o => learnText(o, LEARN_LIMITS.option));
    if (opts.length < 2) return null;
    out.options = opts;
    const a = Math.floor(Number(kq.answer));
    out.answer = a >= 0 && a < opts.length ? a : -1;
  } else if (kind === 'blank') {
    out.accepted = (Array.isArray(kq.accepted) ? kq.accepted : []).slice(0, 8).map(a => learnText(a, LEARN_LIMITS.option)).filter(Boolean);
  } else if (kind === 'cloze') {
    const parts = (Array.isArray(kq.parts) ? kq.parts : []).slice(0, 40).map(p => (typeof p === 'number' && p >= 0 && p < 8 ? Math.floor(p) : String(p == null ? '' : p).slice(0, 1200)));
    if (!parts.some(p => typeof p === 'number')) return null;
    out.parts = parts;
    // Firestore cannot store arrays directly inside another array.
    if (Array.isArray(kq.keys)) out.keys = kq.keys.slice(0, 8).map(k => ({
      words: (Array.isArray(k) ? k : [k]).slice(0, 8).map(w => learnText(w, 120))
    }));
  } else {
    out.photo = kq.photo !== false;
  }
  const model = learnText(kq.model, 1200);
  if (model) out.model = model;
  if (!out.text && kind !== 'cloze') return null;
  return out;
}
function cleanLearnRow(r, lesson) {
  if (!r || typeof r !== 'object') return null;
  const id = String(r.id || '');
  const m = /^(\d{1,16})-([A-Za-z0-9_-]{1,64})$/.exec(id);
  if (!m) return null;
  const ep = Number(m[1]);
  if (lesson && lesson.epoch && ep !== lesson.epoch) return null;   // a row of another lesson is not this call's to file
  const out = {
    id, ep, qid: m[2], at: Math.max(0, Math.floor(Number(r.at) || ep)), n: Math.max(0, Math.min(999, Math.floor(Number(r.n) || 0))),
    k: LEARN_KINDS.includes(r.k) ? r.k : 'open',
    q: learnText(r.q, LEARN_LIMITS.q), ans: learnText(r.ans, LEARN_LIMITS.ans), mine: learnText(r.mine, LEARN_LIMITS.mine),
    ph: !!r.ph, m: LEARN_MARKS.includes(r.m) ? r.m : '', by: ['teacher', 'ai', 'key', ''].includes(r.by) ? r.by : '',
    why: learnText(r.why, LEARN_LIMITS.why), comment: learnText(r.comment, 400),
    confirmed: r.confirmed === true || (r.confirmed == null && r.by === 'teacher'),
    system: ['correct', 'partial', 'wrong'].includes(r.system) ? r.system : '',
    keyMark: ['correct', 'wrong'].includes(r.keyMark) ? r.keyMark : '',
    sub: lesson ? lesson.sub : '', lvl: lesson ? lesson.lvl : '', slot: lesson ? lesson.slot : ''
  };
  if (!out.q && !r.img) return null;
  const kq = cleanLearnQuestion(r.kq);
  if (kq) out.kq = kq;
  if (r.img) out.img = 1;
  if (r.pred) out.pred = 1;
  if (/^[A-Za-z0-9_-]{1,64}$/.test(String(r.again || ''))) out.again = String(r.again);
  const sure = Math.floor(Number(r.sure));
  if (sure >= 1 && sure <= 3) out.sure = sure;
  if (Number(r.pts) > 0) out.pts = Math.min(10000, Math.floor(Number(r.pts)));
  if (r.secs != null && r.secs !== '' && Number(r.secs) >= 0) out.secs = Math.min(21600, Math.floor(Number(r.secs)));
  if (Number(r.left) > 0) out.left = Math.min(999, Math.floor(Number(r.left)));
  return out;
}
function learnIsMistake(row) { return !!row && !row.pred && (row.m === 'wrong' || row.m === 'partial'); }
// A row as a row of Study Buddy's mistake mirror (lo-practice.js fromMirror).
function liveMistakeRow(row) {
  return { id: 'live-' + row.id, q: row.q, n: row.n ? String(row.n) : '', doc: 'Live lesson' + (row.slotLabel ? ' · ' + row.slotLabel : ''),
    ans: row.ans, mine: row.mine || (row.ph ? '(a photo of the working)' : ''), v: row.m === 'partial' ? 'partial' : 'wrong',
    mk: '', lo: '', top: '', sub: row.sub || '', at: row.at, done: false, src: 'live', by: row.by, kind: row.k };
}
// Merge one lesson's rows into a record: this lesson's rows replace any held
// under the same ids, the newest kept; the mistakes and lessons follow.
function mergeLiveBook(existing, rows, lesson, t) {
  const had = existing && existing.liveBook && typeof existing.liveBook === 'object' ? existing.liveBook : {};
  const ids = new Set(rows.map(r => r.id));
  const kept = (Array.isArray(had.rows) ? had.rows : []).filter(r => r && typeof r.id === 'string' && !ids.has(r.id));
  const all = kept.concat(rows).sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0) || (a.id < b.id ? 1 : -1)).slice(0, LEARN_LIMITS.rows);
  const sum = { ep: lesson.epoch, at: lesson.at || t, slot: lesson.slot, slotLabel: lesson.slotLabel, sub: lesson.sub, lvl: lesson.lvl, asked: 0, answered: 0, right: 0, partial: 0, wrong: 0 };
  for (const r of rows) {
    sum.asked++;
    if (r.m !== 'none') sum.answered++;
    if (r.m === 'correct') sum.right++;
    if (r.m === 'partial') sum.partial++;
    if (r.m === 'wrong') sum.wrong++;
  }
  const lessons = (Array.isArray(had.lessons) ? had.lessons : []).filter(x => x && Number(x.ep) !== lesson.epoch).concat([sum])
    .sort((a, b) => (Number(b.ep) || 0) - (Number(a.ep) || 0)).slice(0, LEARN_LIMITS.lessons);
  // The mistakes: the live ones rebuilt from the book (so a mark changed to ✓
  // takes the row out), any done flag a practice tool set on a row kept.
  const oldMis = Array.isArray(existing && existing.liveMistakes) ? existing.liveMistakes : [];
  const doneIds = new Set(oldMis.filter(x => x && x.done).map(x => x.id));
  const fromBook = all.filter(learnIsMistake).map(r => {
    const mr = liveMistakeRow(Object.assign({}, r, { slotLabel: r.ep === lesson.epoch ? lesson.slotLabel : '' }));
    if (doneIds.has(mr.id)) mr.done = true;
    return mr;
  });
  const bookIds = new Set(all.map(r => 'live-' + r.id));
  // A mistake older than the rows the book keeps stays until the cap pushes it out.
  const older = oldMis.filter(x => x && typeof x.id === 'string' && x.id.indexOf('live-') === 0 && !bookIds.has(x.id) && !ids.has(x.id.slice(5)));
  const liveMistakes = fromBook.concat(older).slice(0, LEARN_LIMITS.mistakes);
  // Keep a light, permanent link to the complete teacher record for each
  // lesson, even after its rows age out of the Study Buddy practice cache.
  const liveLessonRefs = { [lesson.epoch]: lesson.slotLabel || lesson.slot || '' };
  const liveBook = { v: 2, at: t, rows: all, lessons };
  // Leave space for the rest of the profile when lessons have long answers.
  let size = Buffer.byteLength(JSON.stringify({ liveBook, liveMistakes }));
  while (size > 580000 && all.length > 1) size -= Buffer.byteLength(JSON.stringify(all.pop()));
  while (size > 580000 && liveMistakes.length) size -= Buffer.byteLength(JSON.stringify(liveMistakes.pop()));
  return { liveBook, liveMistakes, liveBookAt: t, liveLessonRefs };
}
function learnLesson(body, schedule, t) {
  const epoch = Math.floor(Number(body.epoch) || 0);
  const slot = cleanSlot(body.slot);
  const row = slot && schedule && schedule.slots ? schedule.slots[slot] : null;
  const subs = subjectWords(row && row.subject);
  return { epoch, slot, slotLabel: learnText(body.slotLabel, 80) || (slot ? slotLabel(slot, schedule) : ''),
    sub: subs.length === 1 ? subs[0] : '', lvl: studyLevel(row && row.level), at: epoch || t };
}

/* ---------- 👋 Guest sign-in for a lesson (v1.226.0) ----------
   Zhi Kai, 7 Dec 2026: "allow login as guest which can click from a list
   synced with /office database so students can attend a lesson without the
   parent's log in especially in physical class" and "the list can also just
   add a name to the list temporarily, all features work on guest students".

   Ans Key's start screen offers 👋 Guest. The device signs in anonymously
   only to ask; the SERVER decides everything:
   - WHICH lesson: the class the teacher has open (when its door is open), or
     else the timetable slot whose time it is now in Singapore, from
     `earlyMin` before its start to GUEST_AFTER_MIN after its end. Outside a
     lesson there is no list at all, so the names are only ever shown to the
     room the lesson is in, exactly like the live class's own "Who are you?".
   - WHO is listed: the children /office has enrolled in THAT slot this month
     (names only, never a parent, a phone or a fee), plus the names added for
     that lesson today.
   - A picked child gets a custom token for their own `office-<family>-<child>`
     account (the same one Study Buddy's link signs into), their roster row
     refreshed from /office, and a `here` mark in the day's attendance unless
     the office or the teacher has already marked them.
   - A typed name that is exactly one enrolled child is that child (a make-up
     who is not on this lesson's list). Any other name is ADDED for today:
     a `guest-<day>-<hex>` account with a profile at the lesson's level and
     subject, listed for this lesson until midnight, so the same child can pick
     it again after the tab closes. Adds are counted per device and per day.
   - The teacher can switch it off (settings.guestOn); it is on by default. */
const GUEST_UID_PREFIX = 'guest-';
const GUEST_TEMP_PREFIX = 'tmp-';
const GUEST_AFTER_MIN = 30;
const GUEST_TEMPS_MAX = 40;                // added names per day, every lesson together
const GUEST_ADDS_PER_UID = 4;              // added names per signing-in device per day
const GUEST_LEVELS = Object.freeze(['P3', 'P4', 'P5', 'P6']);
const GUEST_TEMP_RE = /^tmp-[a-f0-9]{12}$/;
// The slot whose lesson time it is now (Singapore), or ''. The lessons run
// back to back, so one lesson's last half hour can meet the next one's early
// door: the LATER lesson wins (the children arriving are the next class).
// `taught` (a Set of slot ids with children in them) skips empty slots.
function guestSlotNow(nowMs, earlyMin, taught) {
  const c = sgClock(nowMs);
  const day = DAYS.find(d => d.code === c.code);
  if (!day) return '';
  const early = cleanEarly(earlyMin);
  let found = '';
  for (const time of day.times) {
    const id = day.code + '-' + time.n;
    if (taught && !taught.has(id)) continue;
    const t = slotTimes(id);
    if (t && c.minutes >= t.start - early && c.minutes < t.end + GUEST_AFTER_MIN) found = id;
  }
  return found;
}
function taughtSlots(students, temps) {
  const set = new Set();
  for (const s of students || []) for (const id of s.slots || []) set.add(id);
  for (const k of Object.keys(temps || {})) if (temps[k] && temps[k].slot) set.add(temps[k].slot);
  return set;
}
// The next lesson today with children in it, for "no lesson right now".
function guestNextToday(nowMs, earlyMin, students, schedule) {
  const c = sgClock(nowMs);
  const day = DAYS.find(d => d.code === c.code);
  if (!day) return null;
  const early = cleanEarly(earlyMin);
  const taught = new Set();
  for (const s of students || []) for (const id of s.slots || []) taught.add(id);
  for (const time of day.times) {
    const id = day.code + '-' + time.n;
    const t = slotTimes(id);
    if (!t || !taught.has(id) || c.minutes >= t.start - early) continue;
    return { slot: id, label: slotLabel(id, schedule), opensAt: c.midnight + (t.start - early) * 60000, startsAt: c.midnight + t.start * 60000,
      message: 'The next lesson today (' + slotLabel(id, schedule) + ') starts at ' + t.startLabel + '.' + (early ? ' Guest sign-in opens at ' + clockLabel(t.start - early) + '.' : '') };
  }
  return null;
}
// The lesson a guest signs in to: the open class (door open) first, else the clock's.
function guestLesson(state, nowMs, earlyMin, taught) {
  if (state && state.open && state.slot && isSlotId(state.slot) && joinGate(state.slot, nowMs, earlyMin, doorOpen(state)).open) return state.slot;
  return guestSlotNow(nowMs, earlyMin, taught);
}
// The level and subject of a lesson, in the profile's own words.
function slotLevelSubject(slotId, schedule) {
  const row = ((schedule && schedule.slots) || {})[slotId] || {};
  const level = GUEST_LEVELS.includes(studyLevel(row.level)) ? studyLevel(row.level) : '';
  const subjects = subjectWords(row.subject);
  return { level, subject: level ? studySubject(level, subjects) : (subjects.length === 1 ? subjects[0] : 'both') };
}
function guestLevel(v) { const l = studyLevel(v); return GUEST_LEVELS.includes(l) ? l : ''; }
// 🪪 v1.247.0: the name a child typed in the live class's name box (empty
// when they left it as it was). Two letters at least.
const ACCOUNT_NAME_MAX = 60;
function typedName(v) {
  const name = cleanName(v, '').slice(0, ACCOUNT_NAME_MAX).trim();
  return (name.match(/[\p{L}\p{N}]/gu) || []).length >= 2 ? name : '';
}
// A typed name, as a name: two letters at least, nothing but name characters.
function cleanGuestName(v) {
  const name = cleanName(v, '').replace(/[^\p{L}\p{M}\s'.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return (name.match(/\p{L}/gu) || []).length >= 2 ? name : '';
}
function nameKey(v) { return String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim(); }
// The ONE enrolled child with exactly this name (any slot), or null — two
// children with one name are never guessed between.
function matchRosterName(students, name) {
  const k = nameKey(name);
  if (!k) return { student: null, many: false };
  const hits = (students || []).filter(s => nameKey(s.name) === k);
  return { student: hits.length === 1 ? hits[0] : null, many: hits.length > 1 };
}
// The day's added names, cleaned; a new day starts empty.
function cleanGuestDoc(raw, day) {
  const d = raw && typeof raw === 'object' ? raw : {};
  if (d.day !== day) return { day, list: {}, adds: {} };
  const list = {};
  const src = d.list && typeof d.list === 'object' ? d.list : {};
  for (const id of Object.keys(src).slice(0, GUEST_TEMPS_MAX)) {
    const e = src[id] || {};
    if (!GUEST_TEMP_RE.test(id) || !isSlotId(e.slot) || typeof e.uid !== 'string' || e.uid.indexOf(GUEST_UID_PREFIX) !== 0) continue;
    const name = cleanGuestName(e.name);
    if (!name) continue;
    list[id] = { name, slot: e.slot, uid: e.uid.slice(0, 80), level: guestLevel(e.level), subject: ['math', 'science', 'both'].includes(e.subject) ? e.subject : 'both', at: Number(e.at) || 0 };
  }
  const adds = {};
  const a = d.adds && typeof d.adds === 'object' ? d.adds : {};
  for (const uid of Object.keys(a).slice(0, 500)) { const n = Math.floor(Number(a[uid])); if (n > 0) adds[uid] = Math.min(n, 99); }
  return { day, list, adds };
}
// The names a guest may pick for one lesson: the slot's own children, then today's added names.
function guestListRows(students, slot, schedule, temps) {
  const mine = rosterLists(students, slot, schedule).students.map(s => ({ id: s.id, label: s.label, level: s.level }));
  const added = Object.keys(temps || {}).filter(id => temps[id].slot === slot)
    .map(id => ({ id, label: temps[id].name, level: temps[id].level, added: true }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
  return { students: mine, temps: added };
}
// The profile an added name signs in to: this lesson's level and subject.
function guestProfileDoc(temp, day, t, existing) {
  const level = guestLevel(temp.level);
  const subject = level === 'P3' ? 'science' : (['math', 'science', 'both'].includes(temp.subject) ? temp.subject : 'both');
  const doc = { name: temp.name, level, subject, guest: true, guestDay: day, guestSlot: temp.slot, levelSource: 'guest', updatedAt: Number(t) || Date.now() };
  if (!existing) doc.createdAt = Number(t) || Date.now();
  return doc;
}
function guestUid(day, hex) { return GUEST_UID_PREFIX + String(day).replace(/-/g, '') + '-' + hex; }

/* ---------- 🙋 A guest waits for the teacher's yes (v1.255.0) ----------
   Zhi Kai, 16 Dec 2026: "Have a pop up to request signing in rather than
   have a password. When students use live lesson I will have a pop up that
   shows that someone is requesting to join if they never use log in. They
   enter their name then click request entry then click approve." Then:
   "Just scrap the password system."

   - The 🔑 guest password of v1.227.0 is GONE: its hash, its day tickets and
     its miss counter. Nothing a child types lets them in any more. The
     teacher's press does.
   - A child's device (signed in anonymously only to ask) sends `request`
     with the name it tapped (`id`) or typed (`name`, `level`). The server
     checks it as a sign-in would, then files ONE request under THAT device's
     uid in `ansKeyLiveClassState/guestRequests` (reset each Singapore day):
     `{uid, op, id, name, level, note, slot, slotLabel, at, status}`. A device
     asking again replaces its own waiting request.
   - The teacher's page (`guestreq`, teacher only) lists the waiting ones in a
     pop-up and approves or declines them, one or all.
   - The device asks `wait` every few seconds. Only the uid that asked can
     collect, and only once: the first `wait` after the approval marks the
     request `done` and signs the child in exactly as `enter` / `add` did
     (the roster account, the attendance mark, the walk-in), for the lesson
     the request was made in.
   - A request nobody answers in GUEST_REQ_WAIT_MS, or an approval nobody
     collects in GUEST_REQ_CLAIM_MS, is `expired`.
   - Pages from before this still send `enter` / `add` with a password: they
     get `ask_teacher` (reload). */
const GUEST_REQ_PREFIX = 'req-';
const GUEST_REQ_RE = /^req-[a-f0-9]{12}$/;
const GUEST_REQ_WAIT_MS = 10 * 60 * 1000;
const GUEST_REQ_CLAIM_MS = 10 * 60 * 1000;
const GUEST_REQ_MAX = 120;                 // requests kept per day, every lesson together
const GUEST_REQ_PER_UID = 8;               // requests per asking device per day
const GUEST_REQ_STATUS = Object.freeze(['waiting', 'approved', 'declined', 'cancelled', 'done']);
// What the teacher is told about a name: on this lesson's list, a make-up from
// another lesson, a name added earlier today, or a name on no list at all.
const GUEST_REQ_NOTES = Object.freeze(['list', 'makeup', 'added', 'new']);
// How soon the teacher's page asks again (ms): children waiting, a lesson on,
// nothing on, guest sign-in switched off.
const GUEST_REQ_POLL = Object.freeze({ busy: 4000, lesson: 6000, quiet: 60000, off: 300000 });

// The one door into a stored request. Anything malformed is dropped.
function cleanGuestRequest(r) {
  if (!r || typeof r !== 'object') return null;
  const uid = typeof r.uid === 'string' ? r.uid.slice(0, 128) : '';
  const op = r.op === 'add' || r.op === 'enter' ? r.op : '';
  const name = cleanGuestName(r.name);
  const status = GUEST_REQ_STATUS.includes(r.status) ? r.status : '';
  if (!uid || !op || !name || !status) return null;
  const id = op === 'enter' ? String(r.id || '') : '';
  if (op === 'enter' && !(GUEST_TEMP_RE.test(id) || splitRosterKey(id))) return null;
  return {
    uid, op, id, name, status,
    level: guestLevel(r.level),
    note: GUEST_REQ_NOTES.includes(r.note) ? r.note : 'new',
    slot: cleanSlot(r.slot),
    slotLabel: cleanName(r.slotLabel, '').slice(0, 80),
    at: Number(r.at) || 0,
    decidedAt: Number(r.decidedAt) || 0
  };
}
// Today's requests (a new Singapore day starts empty) and how often each
// device has asked today.
function cleanGuestRequests(doc, day) {
  const out = { day, list: {}, asks: {} };
  if (!doc || typeof doc !== 'object' || doc.day !== day) return out;
  const list = doc.list && typeof doc.list === 'object' ? doc.list : {};
  for (const k of Object.keys(list)) {
    if (!GUEST_REQ_RE.test(k)) continue;
    const r = cleanGuestRequest(list[k]);
    if (r) out.list[k] = r;
  }
  const asks = doc.asks && typeof doc.asks === 'object' ? doc.asks : {};
  for (const uid of Object.keys(asks).slice(0, 2000)) {
    const n = Math.floor(Number(asks[uid]) || 0);
    if (n > 0) out.asks[uid.slice(0, 128)] = Math.min(n, 1000);
  }
  return out;
}
// What a request is NOW, on the server's clock.
function guestRequestState(r, t) {
  if (!r) return 'gone';
  if (r.status === 'waiting' && t - r.at > GUEST_REQ_WAIT_MS) return 'expired';
  if (r.status === 'approved' && t - (r.decidedAt || r.at) > GUEST_REQ_CLAIM_MS) return 'expired';
  return r.status;
}
// The teacher's pop-up: every request still waiting, oldest first. Never the uid.
function guestRequestRows(reqs, t) {
  const list = (reqs && reqs.list) || {};
  return Object.keys(list).filter(k => guestRequestState(list[k], t) === 'waiting')
    .map(k => ({ id: k, name: list[k].name, level: list[k].level, note: list[k].note, slot: list[k].slot, slotLabel: list[k].slotLabel, at: list[k].at }))
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
function guestRequestPoll(rows, lessonNow, on) {
  if (!on) return GUEST_REQ_POLL.off;
  if (rows && rows.length) return GUEST_REQ_POLL.busy;
  return lessonNow ? GUEST_REQ_POLL.lesson : GUEST_REQ_POLL.quiet;
}
// What a request asks for, checked exactly as a sign-in would check it, so a
// wrong pick is refused NOW (the child sees why) and never reaches the teacher.
// A tapped name is `enter` with its id; a typed name stays `add` with the
// words typed, and is resolved again when it is collected (roster child,
// make-up, a name added earlier, or a new name for today).
function guestRequestTarget(body, ctx, uid) {
  const { students, guests, slot, lesson } = ctx;
  if (body.id != null && body.id !== '') {
    const id = String(body.id);
    if (GUEST_TEMP_RE.test(id)) {
      const temp = guests.list[id];
      if (!temp || temp.slot !== slot) fail(404, 'guest_gone', 'That name is not on today\'s list any more. Type it again.');
      return { op: 'enter', id, name: temp.name, level: temp.level, note: 'added' };
    }
    if (!splitRosterKey(id)) fail(400, 'pick_required', 'Tap your name on the list, then press the button.');
    const student = students.find(s => s.id === id);
    if (!student) fail(404, 'not_on_roster', 'That name is no longer on the class list. Choose again, or ask your teacher.');
    if (!student.slots.includes(slot)) fail(400, 'wrong_list', 'That name is in another class. Type your full name instead.');
    return { op: 'enter', id, name: cleanGuestName(student.name) || 'Student', level: guestLevel(student.level) || guestLevel(lesson && lesson.level), note: 'list' };
  }
  const name = cleanGuestName(body.name);
  if (!name) fail(400, 'name_required', 'Type your full name (first name and surname).');
  const match = matchRosterName(students, name);
  if (match.student) {
    return { op: 'add', id: '', name, level: guestLevel(match.student.level) || guestLevel(lesson && lesson.level), note: match.student.slots.includes(slot) ? 'list' : 'makeup' };
  }
  if (match.many) fail(409, 'name_ambiguous', 'More than one child is called ' + name + '. Tap your name on the list, or ask your teacher.');
  const again = Object.keys(guests.list).find(k => guests.list[k].slot === slot && nameKey(guests.list[k].name) === nameKey(name));
  if (again) return { op: 'add', id: '', name, level: guests.list[again].level, note: 'added' };
  if (Object.keys(guests.list).length >= GUEST_TEMPS_MAX) fail(429, 'guest_full', 'Too many names have been added today. Ask your teacher.');
  if ((guests.adds[uid] || 0) >= GUEST_ADDS_PER_UID) fail(429, 'guest_wait', 'This device has added enough names today. Tap a name on the list, or ask your teacher.');
  return { op: 'add', id: '', name, level: guestLevel(body.level) || guestLevel(lesson && lesson.level) || 'P5', note: 'new' };
}

/* ---------- requests ---------- */

function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !ACTIONS.has(body.action)) {
    fail(400, 'invalid_request', 'Choose a valid live class action.');
  }
  return body;
}

// 🔎 v1.266.3: LiveKit's own answers, for a teacher whose class will not connect.
async function probeLiveKit(fetchImpl, cfg, now, WS = (typeof WebSocket === 'function' ? WebSocket : null)) {
  const out = { url: String(cfg.url || ''), keys: '', keysSaid: '', validate: 0, validateSaid: '', socket: '', socketSaid: '' };
  try { await roomService(fetchImpl, cfg, 'ListRooms', {}, now); out.keys = 'ok'; }
  catch (e) { out.keys = e && e.code ? e.code : 'error'; out.keysSaid = String((e && e.message) || '').slice(0, 200); }
  const base = httpBase(cfg.url);
  const room = 'probe-' + Number(now || 0).toString(36);
  const token = signAccessToken({ apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, identity: 'probe', name: 'Connection check', ttlSeconds: 120, now, video: { roomJoin: true, room, canPublish: false, canSubscribe: false } });
  if (base) {
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 5000) : null;
      const res = await fetchImpl(base + '/rtc/validate?access_token=' + encodeURIComponent(token), { signal: ctl ? ctl.signal : undefined });
      if (timer) clearTimeout(timer);
      out.validate = res.status;
      out.validateSaid = String(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    } catch (e) { out.validate = 0; out.validateSaid = String((e && e.message) || 'unreachable').slice(0, 200); }
    if (WS) {
      out.socket = await new Promise((resolve) => {
        let done = false; let ws = null;
        const finish = (v, said) => { if (done) return; done = true; out.socketSaid = String(said || '').slice(0, 200); try { ws && ws.close(); } catch {} resolve(v); };
        const timer = setTimeout(() => finish('timeout', 'no answer in 6 s'), 6000);
        try {
          ws = new WS(base.replace(/^http/i, 'ws') + '/rtc?access_token=' + encodeURIComponent(token) + '&auto_subscribe=0&protocol=16&sdk=js');
          ws.onopen = () => { clearTimeout(timer); finish('open', ''); };
          ws.onerror = (ev) => { clearTimeout(timer); finish('error', ev && ev.message ? ev.message : 'refused'); };
          ws.onclose = (ev) => { clearTimeout(timer); finish('closed', 'code ' + (ev && ev.code) + (ev && ev.reason ? ' ' + ev.reason : '')); };
        } catch (e) { clearTimeout(timer); finish('error', e && e.message); }
      });
    }
  }
  out.words = probeWords(out);
  return out;
}
function probeWords(p) {
  const said = (p.validateSaid || p.keysSaid || p.socketSaid || '').trim();
  const tail = said ? ' LiveKit said: "' + said.slice(0, 140) + '".' : '';
  if (/quota|limit|exceed|minutes|billing|plan|suspend|disabled|payment/i.test(said) || p.validate === 402 || p.validate === 429) return 'LiveKit Cloud is refusing new joins: most likely this month\'s free minutes are used up. Open cloud.livekit.io → your project → Billing and upgrade the plan.' + tail;
  if (p.keys === 'keys_refused' || p.validate === 401 || p.validate === 403) return 'LiveKit refused the saved keys. Paste the URL, API key and secret from cloud.livekit.io again in ⚙ Keys.' + tail;
  if (p.keys === 'livekit_unreachable' && !p.validate) return 'LiveKit Cloud cannot be reached from the class server either. Check the project URL in ⚙ Keys, or LiveKit may be down (status.livekit.io).' + tail;
  if (p.validate >= 500) return 'LiveKit Cloud is having trouble right now (status ' + p.validate + '). Check status.livekit.io, or use Zoom for now.' + tail;
  if (p.socket === 'open') return 'LiveKit lets the class server in, so the keys and the account are fine. The network on this device is blocking LiveKit\'s live connection: try a phone hotspot or another wifi.';
  if (p.socket) return 'LiveKit accepts the keys but refuses the live connection for everyone, not just this device. Check cloud.livekit.io → your project for a usage limit or a suspended project.' + tail;
  return 'LiveKit answered status ' + (p.validate || 'none') + '.' + tail;
}

// LiveKit's server API is Twirp: a JSON POST per method.
async function roomService(fetchImpl, cfg, method, body, now) {
  const base = httpBase(cfg.url);
  if (!base) throw new LiveClassError(503, 'not_configured', 'Add the LiveKit keys first.');
  const token = signAccessToken({
    apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, ttlSeconds: 600, now,
    video: { roomAdmin: true, roomList: true, roomCreate: true, room: body && body.room ? body.room : undefined }
  });
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), LIVE_CLASS_LIMITS.checkTimeoutMs) : null;
  try {
    const res = await fetchImpl(base + '/twirp/livekit.RoomService/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body || {}),
      signal: ctl ? ctl.signal : undefined
    });
    const text = await res.text().catch(() => '');
    let data = null;
    try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
    if (!res.ok) {
      const err = new LiveClassError(res.status === 401 || res.status === 403 ? 400 : 502,
        res.status === 401 || res.status === 403 ? 'keys_refused' : 'livekit_error',
        res.status === 401 || res.status === 403 ? 'LiveKit refused those keys. Copy the API key and secret again from the same project.'
          : (data && data.msg ? 'LiveKit said: ' + String(data.msg).slice(0, 200) : 'LiveKit could not be reached. Try again.'));
      err.upstream = res.status; err.twirp = data && data.code;
      throw err;
    }
    return data || {};
  } catch (error) {
    if (error instanceof LiveClassError) throw error;
    throw new LiveClassError(502, 'livekit_unreachable', 'LiveKit could not be reached. Check the project URL and try again.');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ---- 🎟 A trial student's own live-lesson link (v1.219.0) ----------------
   polymathlc.com.sg/trial (polymathlc/cer, shop-function trial.js) gives
   every trial booking ONE link of its own for the live lesson:
       polymathlc.com.sg/live/?trial=<BOOKING>.<mac>
   which, at lesson time, opens Ans Key as  …/anskey/?live&trial=<BOOKING>.<mac>.
   The mac is an HMAC over the booking code, keyed with the booking's own
   secret (`linkKey`, or for the oldest bookings 'legacy:' + viewToken) that
   only the server ever reads, so nobody can make a link for a booking, and
   the link opens nothing but this: not the trial page, not the worksheets.
   cer's trial.js makes the same mac (trialLiveMac there); the tests on both
   sides hold the same fixed example, so the two can never drift apart.

   "One use" (Zhi Kai, 20 Nov 2026) is ONE LESSON, not one click: the link
   works only for its own lesson — the booked date (or, for a one-week class
   link, any lesson of that class while the class link lasts) and only while
   the teacher has THAT class open — on any device, so a child who refreshes
   or swaps to a tablet is not locked out. The same child on two devices is
   one person in the class (identity g:trial-<BOOKING>), asked about as for
   any name. After the lesson day the link says it has ended.
   The child joins as a Trial student, named from the booking, so the teacher
   sees "Trial" beside them in People, Answers and Reports exactly as for a
   typed trial name, and nothing reads them as a roster child. */
const TRIAL_BOOKINGS = 'trialBookings';
const TRIAL_LINKS = 'trialLinks';
const TRIAL_LIVE_RE = /^([A-Z2-9]{6})\.([A-Za-z0-9_-]{16})$/;
const TRIAL_LIVE_INFO = 'live-lesson-v1|';
const TRIAL_HELP = ' Use the Zoom link in your email instead, or WhatsApp us at +65 9645 0588.';
function parseTrialLive(value) {
  const m = TRIAL_LIVE_RE.exec(String(value == null ? '' : value).trim());
  return m ? { code: m[1], mac: m[2] } : null;
}
function trialLiveMac(booking, code) {
  const b = booking && typeof booking === 'object' ? booking : {};
  const key = typeof b.linkKey === 'string' && b.linkKey ? b.linkKey : 'legacy:' + String(b.viewToken || '');
  return createHmac('sha256', key).update(TRIAL_LIVE_INFO + String(code || '')).digest('base64url').slice(0, 16);
}
function trialLiveCode(booking) {
  const code = String(booking && booking.code || '');
  return /^[A-Z2-9]{6}$/.test(code) && (booking.linkKey || booking.viewToken) ? code + '.' + trialLiveMac(booking, code) : '';
}
function sgDayKey(ms) { return new Date(Number(ms) + SG_OFFSET_MS).toISOString().slice(0, 10); }
// Whether a booking's live link works today: null when it does, otherwise a
// refusal { status, code, message } in words a parent can act on.
function trialLiveRefusal(booking, link, nowMs) {
  const b = booking || {};
  const lesson = String(b.sessionLabel || b.slotLabel || '').slice(0, 120);
  if (b.status === 'cancelled') return { status: 410, code: 'trial_cancelled', message: 'This trial lesson was cancelled.' + TRIAL_HELP };
  if (b.kind === 'link') {
    const until = Math.min(Number(link && link.expiresAtMs) || 0, Number(b.accessUntilMs) || Infinity);
    if (!link || link.revoked || !(nowMs < until)) return { status: 410, code: 'trial_ended', message: 'This trial class link has ended.' + TRIAL_HELP };
    return null;
  }
  const today = sgDayKey(nowMs);
  const day = String(b.lessonDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { status: 404, code: 'trial_unknown', message: 'This trial lesson link is not working.' + TRIAL_HELP };
  if (day > today) return { status: 403, code: 'trial_not_today', message: 'Your trial lesson is on ' + (lesson || day) + '. Open this link again on the day — it lets you in a few minutes before the lesson starts.' };
  if (day < today) return { status: 410, code: 'trial_ended', message: 'This link was for your trial lesson on ' + (lesson || day) + ', which has ended.' + ' To book another lesson, WhatsApp us at +65 9645 0588.' };
  return null;
}
// The class that is open now is not this trial's class (the teacher's "Let
// students in now" overrides it, as it does the lesson-time door).
function trialWrongClass(booking, state) {
  if (!state || !state.open || state.letIn === true || !state.slot) return '';
  if (String(booking && booking.slot || '') === state.slot) return '';
  const lesson = String(booking.kind === 'link' ? booking.slotLabel || '' : booking.sessionLabel || booking.slotLabel || '').slice(0, 120);
  return 'The class on now is a different class. Your trial lesson is ' + (lesson || 'at another time') + '. Keep this page open — it lets you in when your lesson starts.';
}

// The teacher's rows: name, level, the slots they attend (labelled), the link
// code and the PIN, in week order of their first slot, then by name.
function passRows(students, passes, schedule, master) {
  return students.map(s => {
    const e = passes[s.id] || { gen: 0, pin: '' };
    const slots = [...s.slots].sort((a, b) => slotOrder(a) - slotOrder(b));
    return { id: s.id, name: s.name, level: s.level, slots: slots.map(id => ({ slot: id, label: slotLabel(id, schedule) })), gen: e.gen, pin: e.pin, code: master ? passCode(s.id, e.gen, master) : '', _first: slots[0] || '' };
  }).sort((a, b) => (slotOrder(a._first) - slotOrder(b._first)) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
    .map(r => { delete r._first; return r; });
}
function createLiveClassService({ auth, appCheck, db, master, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), lessonClock = null, report = () => {}, serverTimestamp = null }) {
  // The clock the lesson-time door reads (Singapore wall time). The same as
  // `now` in production; a check can move the lesson day without moving the
  // clock tokens are signed with.
  const doorNow = typeof lessonClock === 'function' ? lessonClock : now;
  const configRef = db.collection(CONFIG_COLLECTION).doc('livekit');
  const stateRef = db.collection(STATE_COLLECTION).doc('main');
  // 🧪 The demo room's own switch: server-only, never mirrored.
  const demoRef = db.collection(STATE_COLLECTION).doc('demo');
  const mirrorRef = db.collection(MIRROR_COLLECTION).doc('main');
  const settingsRef = db.collection(CONFIG_COLLECTION).doc('settings');
  const passesRef = db.collection(CONFIG_COLLECTION).doc('passes');
  const pinTriesRef = db.collection(STATE_COLLECTION).doc('pins');
  // 📖 Study Buddy PINs are counted apart, in hour-long windows: a Study
  // Buddy PIN works at any hour, so it gets a tighter, slower bucket than the
  // class door's (which is only ever open for a lesson).
  const studyTriesRef = db.collection(STATE_COLLECTION).doc('studyPins');
  async function readPasses() {
    const snap = await passesRef.get();
    return cleanPasses(snap.exists ? snap.data() : null);
  }
  async function writePasses(passes, t, by) {
    await passesRef.set({ v: 1, list: passes, at: t, by: by || '' });
  }
  // 🔗 Who a code or a PIN names, or a refusal in words. A PIN is tried only
  // while a class is open and every miss is counted (pinTriesAllowed).
  async function resolvePass(actor, p, state) {
    const passes = await readPasses();
    if (p.kind === 'pass') {
      const id = checkPass(p.code, passes, master());
      if (!id) fail(404, 'pass_unknown', 'That class link is not working any more. Choose your name from the list, or ask your teacher for a new link.');
      return id;
    }
    if (!state.open) fail(409, 'class_closed', 'The live class has not started yet. Type your PIN again when your teacher starts it.');
    const t = now();
    let tries = null;
    try { const snap = await pinTriesRef.get(); tries = snap.exists ? snap.data() : null; } catch (error) { report('live_class_pin_tries', error); }
    const allowed = pinTriesAllowed(tries, actor.uid, t);
    if (!allowed.ok) fail(429, 'pin_wait', 'Too many wrong PINs. Wait ten minutes, or choose your name from the list.');
    const id = pinOwner(p.pin, passes);
    if (!id) {
      try { await pinTriesRef.set(pinTriesAfterMiss(allowed.window, actor.uid)); } catch (error) { report('live_class_pin_tries', error); }
      fail(404, 'pin_unknown', cleanPin(p.pin) ? 'That PIN is not right. Check the four numbers your teacher gave you.' : 'Type the four numbers of your PIN.');
    }
    return id;
  }
  // 🎟 The trial booking a live link names, checked: its mac, that it is not
  // cancelled, and that today is its lesson (or its class link still lasts).
  async function resolveTrial(code) {
    const parsed = parseTrialLive(code);
    const unknown = () => fail(404, 'trial_unknown', 'This trial lesson link is not working.' + TRIAL_HELP);
    if (!parsed) unknown();
    const snap = await db.collection(TRIAL_BOOKINGS).doc(parsed.code).get();
    const booking = snap.exists ? { ...(snap.data() || {}), code: parsed.code } : null;
    if (!booking || !sameText(trialLiveMac(booking, parsed.code), parsed.mac)) unknown();
    let link = null;
    if (booking.kind === 'link' && typeof booking.linkToken === 'string' && /^[A-Za-z0-9]{1,60}$/.test(booking.linkToken)) {
      const ls = await db.collection(TRIAL_LINKS).doc(booking.linkToken).get();
      link = ls.exists ? ls.data() || {} : null;
    }
    const refusal = trialLiveRefusal(booking, link, doorNow());
    if (refusal) fail(refusal.status, refusal.code, refusal.message);
    return booking;
  }
  function trialMe(booking) {
    return { id: '', name: cleanName(booking.studentName, 'Trial student'), level: cleanName(booking.classLevel, '').slice(0, 12), kind: 'trial',
      lesson: String(booking.kind === 'link' ? booking.slotLabel || '' : booking.sessionLabel || booking.slotLabel || '').slice(0, 120) };
  }
  async function readSettings() {
    try { const snap = await settingsRef.get(); return cleanSettings(snap.exists ? snap.data() : null); }
    catch (error) { report('live_class_settings_read', error); return cleanSettings(null); }
  }

  const TEACHER_TTL_MS = 5 * 60 * 1000;
  let teacherLookup = null;
  function teacherRecord() {
    const t = now();
    if (teacherLookup && t - teacherLookup.at < TEACHER_TTL_MS) return teacherLookup.promise;
    const entry = { at: t, promise: null };
    entry.promise = Promise.resolve().then(() => auth.getUserByEmail(TEACHER_EMAIL)).then(teacher => {
      if (!teacher?.uid || !teacher.emailVerified) { if (teacherLookup === entry) teacherLookup = null; }
      return teacher;
    }, error => { if (teacherLookup === entry) teacherLookup = null; throw error; });
    teacherLookup = entry;
    return entry.promise;
  }

  async function identify(req) {
    const bearer = /^Bearer ([^\s]+)$/.exec(req.get('authorization') || '');
    if (!bearer) fail(401, 'sign_in_required', 'Sign in to join the live class.');
    const appToken = req.get('x-firebase-appcheck');
    const [userResult, appResult, teacherResult] = await Promise.allSettled([
      auth.verifyIdToken(bearer[1], true),
      appToken ? appCheck.verifyToken(appToken) : Promise.reject(new Error('missing')),
      teacherRecord()
    ]);
    if (userResult.status !== 'fulfilled') fail(401, 'sign_in_required', 'Sign in again to join the live class.');
    const user = userResult.value;
    if (!user?.uid) fail(401, 'sign_in_required', 'Sign in again to join the live class.');
    // A student who is not signed in to Google arrives on an anonymous
    // account and says who they are on the "Who are you?" list. That is
    // allowed for a student; the teacher must be the verified admin.
    const provider = user.firebase?.sign_in_provider || '';
    const anonymous = provider === 'anonymous';
    // 🛟 v1.266.0 (19 Dec 2026): App Check (reCAPTCHA) answered 403 and no
    // lesson could launch. A failed check no longer blocks the class: the
    // signed-in account above (and the teacher's verified email below) decide.
    if (appResult.status !== 'fulfilled' || appResult.value?.appId !== APP_ID) report('live_class_app_check_soft', appResult.reason || new Error('app id mismatch'));
    if (teacherResult.status !== 'fulfilled') { report('live_class_teacher_lookup', teacherResult.reason); fail(503, 'teacher_unavailable', 'The class is unavailable right now. Try again shortly.'); }
    const teacher = teacherResult.value;
    if (!teacher?.uid || !teacher.emailVerified) fail(503, 'teacher_unavailable', 'The class is unavailable right now. Try again shortly.');
    const isTeacher = user.uid === teacher.uid && user.email_verified === true && String(user.email || '').toLowerCase() === TEACHER_EMAIL;
    // 👋 A device signed in through guest sign-in (or a Study Buddy link)
    // carries who it is in its token: the live class preselects that name.
    const officeId = user.officePass === true && splitRosterKey(user.officeId) ? String(user.officeId) : '';
    const guestName = user.guestPass === true ? cleanGuestName(user.guestName) : '';
    // Match /student/access-gate.js ACCESS_ADMINS. Only the verified class
    // owner may publish. Other dashboard admins get an isolated test wallet.
    const polyAdmin = !anonymous && user.email_verified === true &&
      (isTeacher || ['admin@polymathlc.com.sg', 'support@polymathlc.com.sg',
        'vanessachan@polymathlc.com.sg'].includes(String(user.email || '').toLowerCase()));
    return { uid: user.uid, name: cleanName(user.name, ''), email: String(user.email || '').slice(0, 254), teacherId: teacher.uid, isTeacher: isTeacher && !anonymous, anonymous, officeId, guestName, ...(polyAdmin ? {polyAdmin:true} : {}) };
  }

  async function readConfig(reveal) {
    const snap = await configRef.get();
    const data = snap.exists ? snap.data() : null;
    if (!data || !cleanUrl(data.url) || !cleanKey(data.apiKey) || !data.secret) return null;
    const cfg = { url: cleanUrl(data.url), apiKey: cleanKey(data.apiKey), at: Number(data.at) || 0 };
    if (reveal) {
      const secret = openSecret(data.secret, master());
      if (!secret) {
        cfg.broken = true;
      } else {
        cfg.apiSecret = secret;
      }
    }
    return cfg;
  }
  async function requireConfig() {
    const cfg = await readConfig(true);
    if (!cfg) fail(409, 'not_configured', 'The teacher has not set up the live class yet.');
    if (cfg.broken) fail(409, 'keys_unreadable', 'The saved LiveKit secret can no longer be read. Paste the keys again in ⚙ Settings.');
    return cfg;
  }
  async function readState(ref) {
    const snap = await (ref || stateRef).get();
    const d = snap.exists ? snap.data() : {};
    return {
      open: d.open === true,
      epoch: Number(d.epoch) || 0,
      room: typeof d.room === 'string' ? d.room : '',
      startedAt: Number(d.startedAt) || 0,
      closedAt: Number(d.closedAt) || 0,
      teacherUid: typeof d.teacherUid === 'string' ? d.teacherUid : '',
      slot: typeof d.slot === 'string' ? d.slot : '',
      letIn: d.letIn === true,
      lobby: d.lobby === true,
      lobbyUntil: Number(d.lobbyUntil) || 0,
      waitRoom: d.waitRoom === true,
      removed: d.removed && typeof d.removed === 'object' ? d.removed : {},
      // 🎛 v1.228.0: who may unmute / turn a camera on (permOut).
      perms: cleanPerms(d.perms),
      classPerms: cleanClassPerms(d.classPerms),
      // 🔕 👥 v1.259.0: who may send a message (cleanChatRules).
      chatRules: cleanChatRules(d.chatRules)
    };
  }
  function publicState(state) {
    return { open: state.open, epoch: state.epoch, room: state.open ? state.room : '', slot: state.open ? state.slot : '', startedAt: state.startedAt, closedAt: state.closedAt, letIn: state.open ? state.letIn === true : false, lobby: state.open ? state.lobby === true : false };
  }
  // 🛋 A waiting room the teacher never came to closes by itself after its
  // lesson (nothing runs on a timer: the next visit settles it).
  function lobbyStale(state, t) { return !!(state && state.open && state.lobby === true && state.lobbyUntil && t > state.lobbyUntil); }
  async function settleLobby(state, t) {
    // 📅 v1.257.0: a teacher's class left open from an earlier day closes too.
    if (classStale(state, t)) {
      const shut = { ...state, open: false, closedAt: t, lobby: false, lobbyUntil: 0, letIn: false, waitRoom: false };
      try { await stateRef.set(shut); await writeMirror(shut); } catch (error) { report('live_class_stale_settle', error); }
      return shut;
    }
    if (!lobbyStale(state, t)) return state;
    const closed = { ...state, open: false, closedAt: state.lobbyUntil, lobby: false, lobbyUntil: 0, letIn: false };
    try { await stateRef.set(closed); await writeMirror(closed); } catch (error) { report('live_class_lobby_settle', error); }
    return closed;
  }
  async function readLiveState(t) { return settleLobby(await readState(), t); }
  async function writeMirror(state) {
    try {
      await mirrorRef.set({ open: state.open, epoch: state.epoch, room: state.open ? state.room : '', slot: state.open ? state.slot : '', startedAt: state.startedAt, letIn: state.open ? state.letIn === true : false, lobby: state.open ? state.lobby === true : false, at: now() });
    } catch (error) {
      // The mirror only lights a badge; a refused write must not refuse the class.
      report('live_class_mirror_failed', error);
    }
  }

  function docsOf(snap) {
    const out = [];
    if (snap && typeof snap.forEach === 'function') snap.forEach(d => out.push({ ...(d.data() || {}), id: d.id }));
    return out;
  }
  function attrOf(p, key) {
    const a = p && p.attributes;
    if (a && typeof a === 'object' && typeof a[key] === 'string') return a[key];
    try { const m = JSON.parse(p.metadata || '{}'); return typeof m[key] === 'string' ? m[key] : ''; } catch { return ''; }
  }
  async function participantsIn(cfg, room, t) {
    try {
      const listed = await roomService(fetchImpl, cfg, 'ListParticipants', { room }, t);
      return Array.isArray(listed.participants) ? listed.participants : [];
    } catch (error) {
      // An empty room that LiveKit has not created yet answers 404: nobody is in it.
      if (error.upstream === 404) return [];
      throw error;
    }
  }
  // 🪪 v1.247.0: the account's own student name — what a child is called in
  // the live class unless they type another. The name they set up in Ans Key
  // (studentProfiles) first, then a guest pass's name, then the Google name.
  // An anonymous account has no name of its own. The roster entry it belongs
  // to comes from the ACCOUNT (a name pass, its profile's office id, or one
  // enrolled child with exactly this name), never from a name typed in a box
  // or remembered by a shared device.
  async function accountOf(actor) {
    let profile = {};
    if (!actor.anonymous) {
      try {
        const snap = await db.collection(PROFILES_COLLECTION).doc(actor.uid).get();
        profile = snap.exists ? snap.data() || {} : {};
      } catch { profile = {}; }
    }
    const officeId = actor.officeId || (splitRosterKey(profile.officeId) ? String(profile.officeId) : '');
    const name = cleanName(profile.name, '') || actor.guestName || (actor.anonymous ? '' : actor.name);
    return { name: name.slice(0, ACCOUNT_NAME_MAX), profileName: cleanName(profile.name, ''), officeId };
  }
  // The roster child this account is, or null.
  async function accountRosterId(actor, account) {
    const students = (await enrolment(now())).students;
    if (account.officeId && students.some(s => s.id === account.officeId)) return account.officeId;
    if (actor.anonymous) return '';
    const hit = matchRosterName(students, account.profileName || account.name);
    return hit.student ? hit.student.id : '';
  }
  // "Who are you?" — the pick a student confirmed, checked against the roster.
  async function whoIs(actor, pick, state, settings) {
    let p = pick && typeof pick === 'object' ? pick : {};
    // 🪪 v1.247.0: a name typed in the box wins; otherwise the account's.
    const typed = typedName(p.name);
    const account = await accountOf(actor);
    // The account's own name stands only for the account's own child: a
    // remembered link or PIN for another child shows that child's name.
    let shown = typed;
    let ownId = account.officeId;
    if (p.kind === 'account') {
      shown = typed || account.name;
      if (shown.length < 2) fail(400, 'name_required', 'Type your name so your teacher knows who you are.');
      const id = await accountRosterId(actor, account);
      if (!id) return { kind: 'trial', identity: 'g:' + actor.uid, name: shown, rosterId: '', level: '', home: '' };
      ownId = id;
      p = { kind: 'auto', id };
    }
    // 🎟 A trial booking's own live link: named from the booking, and only
    // into its own class (or any class the teacher has let everyone into).
    if (p.kind === 'trialpass') {
      const booking = await resolveTrial(p.code);
      const wrong = trialWrongClass(booking, state);
      if (wrong) fail(403, 'trial_other_class', wrong);
      const me = trialMe(booking);
      return { kind: 'trial', identity: 'g:trial-' + booking.code, name: typed || me.name, rosterId: '', level: me.level, home: '', trialCode: booking.code };
    }
    if (p.kind === 'trial') {
      const name = typed || cleanName(p.name, '');
      if (name.length < 2) fail(400, 'name_required', 'Type your full name so your teacher knows who you are.');
      return { kind: 'trial', identity: 'g:' + actor.uid, name: name, rosterId: '', level: '', home: '' };
    }
    // 🔗 A personal link or a PIN names the child; their own lesson or a
    // make-up is then worked out exactly as for a name picked from the list.
    let viaPass = '';
    if (p.kind === 'pass' || p.kind === 'pin') {
      viaPass = p.kind;
      const id = await resolvePass(actor, p, state);
      p = { kind: 'auto', id };
    }
    if (p.kind !== 'roster' && p.kind !== 'makeup' && p.kind !== 'auto') fail(400, 'pick_required', 'Choose your name from the list, then press Confirm.');
    const key = splitRosterKey(p.id);
    if (!key) fail(400, 'pick_required', 'Choose your name from the list, then press Confirm.');
    const [famSnap, schedule] = await Promise.all([db.collection(OFFICE_FAMILIES).doc(key.familyId).get(), readSchedule()]);
    const family = famSnap.exists ? { ...(famSnap.data() || {}), id: key.familyId } : null;
    const student = enrolledStudents(family ? [family] : [], sgMonth(now())).find(s => s.id === p.id) || null;
    if (!student) fail(404, 'not_on_roster', viaPass ? 'Your name is not on the class list this month. Ask your teacher.' : 'That name is no longer on the class list. Choose again, or ask your teacher.');
    if (p.kind === 'auto') p = { kind: !state.slot || student.slots.includes(state.slot) ? 'roster' : 'makeup', id: p.id };
    if (p.kind === 'roster' && state.slot && !student.slots.includes(state.slot)) fail(400, 'wrong_list', 'That name is in another class. Choose Make-up to find it.');
    if (p.kind === 'makeup' && state.letIn !== true) {
      const later = laterLessonToday(student, state.slot, doorNow(), settings ? settings.earlyMin : EARLY_DEFAULT, schedule);
      if (later) fail(403, 'not_yet', later.message);
    }
    const home = p.kind === 'makeup' ? [...student.slots].sort((a, b) => slotOrder(a) - slotOrder(b))[0] : state.slot;
    if (!shown && ownId === student.id) shown = account.name;
    return { kind: p.kind, identity: 'r:' + student.id, name: shown.length >= 2 ? shown : student.name, listName: student.name, rosterId: student.id,
      level: student.level, home: home ? slotLabel(home, schedule) : '', via: viaPass,
      slots: student.slots.slice(), schedule };
  }

  async function readSchedule() {
    try { const snap = await db.collection(SCHEDULE_DOC[0]).doc(SCHEDULE_DOC[1]).get(); return snap.exists ? snap.data() || {} : {}; }
    catch { return {}; }
  }
  async function enrolment(t) {
    const [famSnap, schedule] = await Promise.all([db.collection(OFFICE_FAMILIES).get(), readSchedule()]);
    return { students: enrolledStudents(docsOf(famSnap), sgMonth(t)), schedule };
  }

  /* ---- 🙋 attendance (v1.218.0) ----
     One run: who was meant to be in this lesson, who joined (the teacher's
     device's list, plus whoever LiveKit has in the room now), and — when
     asked — the emails: `late` N minutes in, `catchup` when the class ends.
     Returns the class list for the teacher's window. */
  function attendRef(day) { return db.collection(ATTEND_COLLECTION).doc(attendDocId(day)); }
  async function familyOf(familyId) {
    try { const snap = await db.collection(OFFICE_FAMILIES).doc(familyId).get(); return snap.exists ? snap.data() || {} : null; }
    catch (error) { report('live_class_attend_family', error); return null; }
  }
  async function sendAlert(kind, { day, slot, rosterId, name, epoch, win, schedule, settings, passes, by, t }) {
    const key = splitRosterKey(rosterId);
    const fam = key ? await familyOf(key.familyId) : null;
    const to = reportEmails([fam && fam.email, fam && fam.email2]);
    if (!to.length) return { sent: false, reason: 'no_email' };
    const id = alertMailId(kind, day, slot, rosterId);
    const mailRef = db.collection(REPORT_MAIL_COLLECTION).doc(id);
    const had = await mailRef.get();
    if (had.exists) return { sent: false, reason: 'already', id, to };
    const classLabel = classWords(slot, schedule);
    let msg;
    if (kind === 'late') {
      // The child's own link joins them as themselves in one tap; without one, the class door.
      const entry = passes && passes[rosterId];
      const code = entry ? passCode(rosterId, entry.gen, master()) : '';
      const joinUrl = code ? LIVE_URL + '?c=' + encodeURIComponent(code) : LIVE_URL;
      msg = absentEmail({ parentName: fam.parentName, childName: name, classLabel, startMs: win.start, joinUrl, catchUp: settings.catchUp });
    } else {
      msg = catchUpEmail({ parentName: fam.parentName, childName: name, classLabel, win });
    }
    await mailRef.set(alertMail({ to, subject: msg.subject, html: msg.html, text: msg.text, kind, slot, rosterId, epoch, day, by, at: t }));
    return { sent: true, id, to };
  }
  async function attendanceRun(actor, { state, joinedIn, send, skip, here, final, t }) {
    const slot = state.slot;
    if (!slot || !slotTimes(slot)) return { taken: false, reason: 'no_slot' };
    const win = lessonWindow(slot, state.startedAt);
    if (!win) return { taken: false, reason: 'no_slot' };
    const [{ students, schedule }, settings] = await Promise.all([enrolment(t), readSettings()]);
    const expected = {};
    students.filter(s => s.slots.includes(slot)).slice(0, ATTEND_EXPECTED_MAX).forEach(s => { expected[s.id] = s.name; });
    const ref = attendRef(win.day);
    const snap = await ref.get();
    const doc = snap.exists ? snap.data() || {} : {};
    const prevLive = (doc.live && doc.live[slot]) || {};
    const marks = { ...(doc.marks || {}) };
    const alerts = { ...(doc.alerts || {}) };
    // Joined: what was saved before, what the teacher's device saw, and who is in the room now.
    const joined = { ...cleanJoined(prevLive.joined, win.start - 3 * 3600000, t + 60000) };
    const add = (id, at) => { if (!joined[id] || at < joined[id]) joined[id] = at; };
    const seen = cleanJoined(joinedIn, Math.min(win.start, state.startedAt) - 3 * 3600000, t + 60000);
    Object.keys(seen).forEach(id => add(id, seen[id]));
    if (state.open && state.room) {
      try {
        const cfg = await requireConfig();
        for (const p of await participantsIn(cfg, state.room, t)) {
          const m = /^r:([A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60})$/.exec(String(p.identity || ''));
          if (m) add(m[1], Math.floor(Number(p.joined_at || p.joinedAt) * 1000) || t);
        }
      } catch (error) { report('live_class_attend_room', error); }
    }
    // The teacher's "Here (on Zoom)": a hand mark, which the office sees too.
    const marked = {};
    for (const id of cleanIdList(here)) {
      if (!expected[id]) continue;
      marked[attendKey(slot, id)] = { s: 'here', by: 'teacher', at: t, note: 'Marked here in the live class' };
    }
    Object.assign(marks, marked);
    const dueAt = absentDueAt(win, state.startedAt, settings.absentAfter);
    const split = attendanceSplit(expected, joined, marks, slot);
    const skipSet = new Set(cleanIdList(skip));
    const newAlerts = {};
    const results = {};
    const kind = final ? 'catchup' : 'late';
    const allowed = settings.absentMode !== 'off' && (kind === 'late' ? state.open : settings.catchUp);
    if (send === true && allowed && t >= dueAt) {
      let passes = null;
      if (kind === 'late') {
        // Every child gets their own one-tap link; one made now is kept, as the Links & PINs window would.
        try {
          const made = ensurePasses(await readPasses(), students, master(), t);
          if (made.changed) await writePasses(made.passes, t, actor.uid);
          passes = made.passes;
        } catch (error) { report('live_class_attend_passes', error); }
      }
      for (const id of split.missing) {
        if (skipSet.has(id)) continue;
        const k = attendKey(slot, id);
        if (alerts[k] && alerts[k][kind]) continue;
        // A child marked absent by hand in the office was already dealt with: no "not joined yet".
        if (kind === 'late' && marks[k] && marks[k].s === 'absent') continue;
        let r;
        try { r = await sendAlert(kind, { day: win.day, slot, rosterId: id, name: expected[id], epoch: state.epoch, win, schedule, settings, passes, by: actor.uid, t }); }
        catch (error) { report('live_class_attend_mail', error); r = { sent: false, reason: 'failed' }; }
        results[id] = r;
        if (r.sent || r.reason === 'already') {
          const entry = { at: t, to: (r.to || []).slice(0, 4), id: r.id || '' };
          newAlerts[k] = { ...(alerts[k] || {}), [kind]: entry };
          alerts[k] = newAlerts[k];
        }
      }
    }
    const live = {
      epoch: state.epoch, slot, label: slotLabel(slot, schedule), start: win.start, end: win.end, release: win.release, moved: win.moved,
      startedAt: state.startedAt, dueAt, checkedAt: t, closedAt: final ? t : (Number(prevLive.closedAt) || 0),
      expected, joined, final: final === true || prevLive.final === true
    };
    const write = { kind: ATTEND_KIND, day: win.day, v: 1, at: t, live: { [slot]: live } };
    if (Object.keys(newAlerts).length) write.alerts = newAlerts;
    if (Object.keys(marked).length) write.marks = marked;
    await ref.set(write, { merge: true });
    const rows = Object.keys(expected).map(id => {
      const k = attendKey(slot, id);
      const m = marks[k] && (marks[k].s === 'here' || marks[k].s === 'absent') ? marks[k].s : '';
      return { id, name: expected[id], joinedAt: joined[id] || 0, mark: m, here: split.present.includes(id),
        late: (alerts[k] && alerts[k].late && alerts[k].late.at) || 0, catchup: (alerts[k] && alerts[k].catchup && alerts[k].catchup.at) || 0,
        noEmail: !!(results[id] && results[id].reason === 'no_email') };
    }).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    return {
      taken: true, day: win.day, slot, label: live.label, start: win.start, end: win.end, release: win.release, dueAt, now: t,
      mode: settings.absentMode, after: settings.absentAfter, catchUp: settings.catchUp,
      students: rows, missing: split.missing, present: split.present,
      sent: Object.keys(results).filter(id => results[id].sent), noEmail: Object.keys(results).filter(id => results[id].reason === 'no_email')
    };
  }

  /* ---- 👋 guest sign-in (v1.226.0) ---- */
  const guestsRef = db.collection(STATE_COLLECTION).doc('guests');
  /* 🙋 v1.255.0: the requests waiting for the teacher's yes. One read-change-
     write at a time (Firestore serialises a transaction; several children ask
     at once in a class). `change` may refuse with fail() — nothing is written
     — or return {write: false, value} to read without writing. A store with
     no transactions (the tests' fake) reads and writes. */
  const guestRequestsRef = db.collection(STATE_COLLECTION).doc('guestRequests');
  async function readGuestRequests(day) {
    const snap = await guestRequestsRef.get();
    return cleanGuestRequests(snap.exists ? snap.data() : null, day);
  }
  async function changeGuestRequests(day, change) {
    async function run(tx) {
      const snap = await tx.get(guestRequestsRef);
      const reqs = cleanGuestRequests(snap.exists ? snap.data() : null, day);
      const out = change(reqs) || {};
      if (out.write === false) return out.value;
      await tx.set(guestRequestsRef, { day, v: 1, at: now(), list: reqs.list, asks: reqs.asks });
      return out.value;
    }
    return db.runTransaction ? db.runTransaction(run) :
      run({ get: ref => ref.get(), set: (ref, data) => ref.set(data) });
  }
  async function readGuests(day) {
    try { const snap = await guestsRef.get(); return cleanGuestDoc(snap.exists ? snap.data() : null, day); }
    catch (error) { report('live_class_guest_read', error); return cleanGuestDoc(null, day); }
  }
  // A child who signed in for the lesson is HERE, on their own record — unless
  // the office or the teacher already marked them (a hand mark always wins).
  async function guestMarkHere(day, slot, rosterId, t) {
    try {
      const ref = attendRef(day);
      const snap = await ref.get();
      const doc = snap.exists ? snap.data() || {} : {};
      const k = attendKey(slot, rosterId);
      if (doc.marks && doc.marks[k] && (doc.marks[k].s === 'here' || doc.marks[k].s === 'absent')) return false;
      await ref.set({ kind: ATTEND_KIND, day, v: 1, at: t, marks: { [k]: { s: 'here', by: 'guest', at: t, note: 'Signed in as a guest in class' } } }, { merge: true });
      return true;
    } catch (error) { report('live_class_guest_attend', error); return false; }
  }
  // An added name is noted on the day's attendance too, so the office sees the walk-in.
  async function guestNoteWalkIn(day, slot, id, temp, t) {
    try {
      await attendRef(day).set({ kind: ATTEND_KIND, day, v: 1, at: t, guests: { [slot]: { [id]: { name: temp.name, level: temp.level, at: t } } } }, { merge: true });
    } catch (error) { report('live_class_guest_walkin', error); }
  }
  async function guestEnterRoster(student, slot, schedule, day, t, kind, lesson) {
    const uid = studyUid(student.id);
    if (!uid) fail(404, 'not_on_roster', 'That name is not on the class list this month. Ask your teacher.');
    const profileRef = db.collection(PROFILES_COLLECTION).doc(uid);
    let existing = null;
    try { const snap = await profileRef.get(); existing = snap.exists ? snap.data() || {} : null; } catch (error) { report('live_class_guest_profile_read', error); }
    const doc = studyProfileDoc(student, schedule, student.id, t, existing);
    // 🎟 v1.234.0: a child /office has no level for is given the lesson's
    // (else P5), so Ans Key never asks a guest to set up a profile.
    if (!doc.level) {
      doc.level = guestLevel(lesson && lesson.level) || 'P5';
      doc.subject = studySubject(doc.level, slotSubjects(student.slots, schedule));
      doc.tutorOnboard.students[0].level = doc.level;
      doc.tutorOnboard.students[0].subject = doc.subject;
    }
    await profileRef.set(doc, { merge: true });
    const marked = await guestMarkHere(day, slot, student.id, t);
    const token = await auth.createCustomToken(uid, { officePass: true, officeId: student.id, guest: true });
    return { token, uid, slot, slotLabel: slotLabel(slot, schedule), marked,
      me: { id: student.id, name: doc.name, level: doc.level, subject: doc.subject, kind } };
  }
  async function guestEnterTemp(id, temp, schedule, day, t) {
    const profileRef = db.collection(PROFILES_COLLECTION).doc(temp.uid);
    let existing = null;
    try { const snap = await profileRef.get(); existing = snap.exists ? snap.data() || {} : null; } catch (error) { report('live_class_guest_profile_read', error); }
    const doc = guestProfileDoc(temp, day, t, existing);
    await profileRef.set(doc, { merge: true });
    await guestNoteWalkIn(day, temp.slot, id, temp, t);
    const token = await auth.createCustomToken(temp.uid, { guestPass: true, guestName: temp.name, guestDay: day });
    return { token, uid: temp.uid, slot: temp.slot, slotLabel: slotLabel(temp.slot, schedule), marked: false,
      me: { id, name: doc.name, level: doc.level, subject: doc.subject, kind: 'added' } };
  }
  async function learnAction(body, t) {
    const schedule = await readSchedule();
    const lesson = learnLesson(body, schedule, t);
    if (!lesson.epoch) fail(400, 'invalid_request', 'Which lesson? The class record has no start time.');
    const people = (Array.isArray(body.people) ? body.people : []).slice(0, LEARN_LIMITS.people);
    const families = new Map();
    async function familyOf(id) {
      if (families.has(id)) return families.get(id);
      let f = null;
      try { const snap = await db.collection(OFFICE_FAMILIES).doc(id).get(); f = snap.exists ? { ...(snap.data() || {}), id } : null; } catch (error) { report('live_class_learn_family', error); }
      families.set(id, f);
      return f;
    }
    async function fileOn(uid, rows, make) {
      const ref = db.collection(PROFILES_COLLECTION).doc(uid);
      // Firestore serialises overlapping lesson updates. Simpler document
      // stores can also file a lesson through their get/set interface.
      async function update(tx) {
        const snap = await tx.get(ref);
        const existing = snap.exists ? snap.data() || {} : null;
        const extra = !existing && make ? await make() : null;
        if (!existing && !extra) return false;
        const next = mergeLiveBook(existing || {}, rows, lesson, t);
        await tx.set(ref, { ...extra, ...next }, { merge: true });
        return true;
      }
      return db.runTransaction ? db.runTransaction(update) :
        update({ get: doc => doc.get(), set: (doc, data, opts) => doc.set(data, opts) });
    }
    const out = { filed: 0, skipped: [], records: [] };
    for (const p of people) {
      const identity = cleanIdentity(p && p.identity);
      const name = learnText(p && p.name, 60) || 'Student';
      if (!identity || identity.startsWith('t:') || /^g:demo-\d{1,2}$/.test(identity)) continue;
      const rows = (Array.isArray(p.rows) ? p.rows : []).slice(0, LEARN_LIMITS.rowsIn).map(r => cleanLearnRow(r, lesson)).filter(Boolean);
      if (!rows.length) continue;
      const uid = /^[A-Za-z0-9_-]{1,128}$/.test(String(p.uid || '')) ? String(p.uid) : '';
      const filedOn = [];
      try {
        const roster = /^r:([A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60})$/.exec(identity);
        if (roster) {
          const rosterId = roster[1];
          const key = splitRosterKey(rosterId);
          const office = studyUid(rosterId);
          if (key && office) {
            const ok = await fileOn(office, rows, async () => {
              // Not signed in to Study Buddy yet: the record is made from /office.
              const fam = await familyOf(key.familyId);
              if (!fam) return null;
              const st = enrolledStudents([fam], sgMonth(t)).find(s => s.id === rosterId);
              if (st) return studyProfileDoc(st, schedule, rosterId, t, null);
              const raw = (Array.isArray(fam.students) ? fam.students : []).find(s => s && rosterKey(fam.id, s.id) === rosterId);
              return raw && cleanName(raw.name, '') ? { name: cleanName(raw.name, ''), officeId: rosterId, levelSource: 'office', createdAt: t, updatedAt: t } : null;
            });
            if (ok) filedOn.push(office);
          }
          // Their own Google account's record too, when it has one.
          if (uid && uid !== office && !uid.startsWith(STUDY_UID_PREFIX) && await fileOn(uid, rows, null)) filedOn.push(uid);
        } else {
          const own = uid || (/^g:([A-Za-z0-9_-]{1,128})$/.exec(identity) || [])[1] || '';
          if (own && !own.startsWith('trial-') && await fileOn(own, rows, null)) filedOn.push(own);
        }
      } catch (error) { report('live_class_learn_write', error); }
      if (filedOn.length) { out.filed++; out.records.push({ identity, uids: filedOn, rows: rows.length }); }
      else out.skipped.push({ identity, name });
    }
    return out;
  }

  async function guestAction(actor, body, t) {
    const op = ['list', 'request', 'wait', 'cancel', 'enter', 'add'].includes(body.op) ? body.op : 'list';
    if (op !== 'list' && actor.isTeacher) fail(400, 'teacher_pass', 'Guest sign-in is for a student\'s device. Sign out first, or use "Practise as".');
    // 🙋 v1.255.0: a page from before the teacher's yes (it sends a password).
    if (op === 'enter' || op === 'add') fail(410, 'ask_teacher', 'Guest sign-in now asks your teacher to let you in. Reload this page, tap your name and press Request entry.');
    if ((op === 'request' || op === 'wait') && typeof auth.createCustomToken !== 'function') fail(503, 'guest_unavailable', 'Guest sign-in is unavailable right now. Sign in with Google, or try again shortly.');
    const settings = await readSettings();
    if (!settings.guestOn) fail(403, 'guest_off', 'Guest sign-in is switched off. Sign in with Google, or ask your teacher.');
    const clock = doorNow();
    const day = sgDayKey(clock);
    // Waiting and cancelling belong to the request, not to the lesson on now.
    if (op === 'wait') return guestWait(actor, body, t, day);
    if (op === 'cancel') return guestCancel(actor, body, t, day);
    const [state, { students, schedule }] = await Promise.all([readState(), enrolment(t)]);
    const guests = await readGuests(day);
    const slot = guestLesson(state, clock, settings.earlyMin, taughtSlots(students, guests.list));
    if (!slot) {
      const next = guestNextToday(clock, settings.earlyMin, students, schedule);
      if (op === 'list') return { open: false, now: clock, next, students: [], temps: [],
        message: next ? next.message : 'There is no lesson on right now. Guest sign-in opens when a lesson is about to start.' };
      fail(403, 'no_lesson', next ? next.message : 'There is no lesson on right now. Guest sign-in opens when a lesson is about to start.');
    }
    const lesson = slotLevelSubject(slot, schedule);
    if (op === 'list') {
      return { open: true, now: clock, slot, slotLabel: slotLabel(slot, schedule), level: lesson.level, subject: lesson.subject,
        ...guestListRows(students, slot, schedule, guests.list) };
    }
    return guestRequest(actor, body, t, { students, schedule, guests, slot, lesson, day });
  }
  // 🙋 Ask the teacher: one waiting request per device, checked now.
  async function guestRequest(actor, body, t, ctx) {
    const target = guestRequestTarget(body, ctx, actor.uid);
    const rid = GUEST_REQ_PREFIX + randomBytes(6).toString('hex');
    const label = slotLabel(ctx.slot, ctx.schedule);
    await changeGuestRequests(ctx.day, reqs => {
      const asked = reqs.asks[actor.uid] || 0;
      if (asked >= GUEST_REQ_PER_UID) fail(429, 'request_wait', 'This device has asked enough times today. Ask your teacher, or sign in with Google.');
      // This device's earlier request, if any, is replaced by this one.
      for (const k of Object.keys(reqs.list)) {
        if (reqs.list[k].uid === actor.uid && reqs.list[k].status === 'waiting') { reqs.list[k].status = 'cancelled'; reqs.list[k].decidedAt = t; }
      }
      // A full day makes room from its finished requests, oldest first.
      if (Object.keys(reqs.list).length >= GUEST_REQ_MAX) {
        const spent = Object.keys(reqs.list).filter(k => !['waiting', 'approved'].includes(guestRequestState(reqs.list[k], t)))
          .sort((x, y) => reqs.list[x].at - reqs.list[y].at);
        while (Object.keys(reqs.list).length >= GUEST_REQ_MAX && spent.length) delete reqs.list[spent.shift()];
        if (Object.keys(reqs.list).length >= GUEST_REQ_MAX) fail(429, 'request_full', 'Too many children are asking at once. Ask your teacher.');
      }
      reqs.list[rid] = { uid: actor.uid, op: target.op, id: target.id, name: target.name, level: target.level, note: target.note,
        slot: ctx.slot, slotLabel: label, at: t, status: 'waiting', decidedAt: 0 };
      reqs.asks[actor.uid] = asked + 1;
    });
    return { request: { id: rid, status: 'waiting', name: target.name, level: target.level, note: target.note, at: t },
      now: t, slot: ctx.slot, slotLabel: label, waitMs: GUEST_REQ_WAIT_MS };
  }
  function guestRequestId(body) {
    const rid = String(body.request || '');
    if (!GUEST_REQ_RE.test(rid)) fail(400, 'request_gone', 'That request is no longer there. Tap your name and ask again.');
    return rid;
  }
  // The device asks again: still waiting, said no, run out — or let in, ONCE.
  async function guestWait(actor, body, t, day) {
    const rid = guestRequestId(body);
    const reqs = await readGuestRequests(day);
    const r = reqs.list[rid];
    if (!r || r.uid !== actor.uid) fail(404, 'request_gone', 'That request is no longer there. Tap your name and ask again.');
    const now0 = guestRequestState(r, t);
    if (now0 === 'waiting') return { status: 'waiting', now: t, at: r.at, waitMs: GUEST_REQ_WAIT_MS };
    if (now0 !== 'approved') {
      if (now0 === 'done') fail(409, 'request_used', 'You have already been let in. Tap your name and ask again if you were signed out.');
      return { status: now0, now: t };
    }
    // Collected once: marked done BEFORE the sign-in, so a second tab (or a
    // retried call) can never sign in twice on the same yes.
    const claimed = await changeGuestRequests(day, rq => {
      const x = rq.list[rid];
      if (!x || x.uid !== actor.uid || guestRequestState(x, t) !== 'approved') return { write: false, value: null };
      x.status = 'done';
      return { value: { ...x } };
    });
    if (!claimed) fail(409, 'request_used', 'You have already been let in. Tap your name and ask again if you were signed out.');
    const { students, schedule } = await enrolment(t);
    const guests = await readGuests(day);
    const lesson = slotLevelSubject(claimed.slot, schedule);
    const res = await guestSignIn(claimed.op, { id: claimed.id, name: claimed.name, level: claimed.level }, actor, t,
      { students, schedule, guests, slot: claimed.slot, lesson, day });
    return { ...res, status: 'approved' };
  }
  async function guestCancel(actor, body, t, day) {
    const rid = guestRequestId(body);
    await changeGuestRequests(day, reqs => {
      const r = reqs.list[rid];
      if (!r || r.uid !== actor.uid || r.status !== 'waiting') return { write: false };
      r.status = 'cancelled';
      r.decidedAt = t;
      return {};
    });
    return { status: 'cancelled' };
  }
  // 🙋 The teacher's side: who is asking, and yes or no (one, or all).
  async function guestRequestsAction(actor, body, t) {
    const op = ['list', 'approve', 'decline'].includes(body.op) ? body.op : 'list';
    const settings = await readSettings();
    const clock = doorNow();
    const day = sgDayKey(clock);
    if (op === 'list') {
      const rows = settings.guestOn ? guestRequestRows(await readGuestRequests(day), t) : [];
      let lessonNow = false;
      if (settings.guestOn && !rows.length) {
        lessonNow = !!guestSlotNow(clock, settings.earlyMin);
        if (!lessonNow) { try { const st = await readState(); lessonNow = st.open && doorOpen(st); } catch (error) { report('live_class_guestreq_state', error); } }
      }
      return { requests: rows, now: t, guestOn: settings.guestOn, pollMs: guestRequestPoll(rows, lessonNow, settings.guestOn) };
    }
    const one = body.all === true ? '' : String(body.id || '');
    if (body.all !== true && !GUEST_REQ_RE.test(one)) fail(400, 'invalid_request', 'Choose a child to let in or not.');
    const status = op === 'approve' ? 'approved' : 'declined';
    let changed = 0;
    const rows = await changeGuestRequests(day, reqs => {
      changed = 0;                         // a retried transaction counts again
      for (const k of one ? [one] : Object.keys(reqs.list)) {
        const r = reqs.list[k];
        if (!r || guestRequestState(r, t) !== 'waiting') continue;
        r.status = status;
        r.decidedAt = t;
        changed += 1;
      }
      const left = guestRequestRows(reqs, t);
      return changed ? { value: left } : { write: false, value: left };
    });
    return { changed, requests: rows, now: t, pollMs: guestRequestPoll(rows, true, settings.guestOn) };
  }
  async function guestSignIn(op, body, actor, t, ctx) {
    const { students, schedule, guests, slot, lesson, day } = ctx;
    if (op === 'enter') {
      const id = String(body.id || '');
      if (GUEST_TEMP_RE.test(id)) {
        const temp = guests.list[id];
        if (!temp || temp.slot !== slot) fail(404, 'guest_gone', 'That name is not on today\'s list any more. Type it again.');
        return guestEnterTemp(id, temp, schedule, day, t);
      }
      if (!splitRosterKey(id)) fail(400, 'pick_required', 'Tap your name on the list, then press the button.');
      const student = students.find(s => s.id === id);
      if (!student) fail(404, 'not_on_roster', 'That name is no longer on the class list. Choose again, or ask your teacher.');
      if (!student.slots.includes(slot)) fail(400, 'wrong_list', 'That name is in another class. Type your full name instead.');
      return guestEnterRoster(student, slot, schedule, day, t, 'roster', lesson);
    }
    // op === 'add': a name typed in.
    const name = cleanGuestName(body.name);
    if (!name) fail(400, 'name_required', 'Type your full name (first name and surname).');
    const match = matchRosterName(students, name);
    if (match.student) return guestEnterRoster(match.student, slot, schedule, day, t, match.student.slots.includes(slot) ? 'roster' : 'makeup', lesson);
    if (match.many) fail(409, 'name_ambiguous', 'More than one child is called ' + name + '. Tap your name on the list, or ask your teacher.');
    // The same name already added for this lesson today is that child again.
    const again = Object.keys(guests.list).find(k => guests.list[k].slot === slot && nameKey(guests.list[k].name) === nameKey(name));
    if (again) return guestEnterTemp(again, guests.list[again], schedule, day, t);
    if (Object.keys(guests.list).length >= GUEST_TEMPS_MAX) fail(429, 'guest_full', 'Too many names have been added today. Ask your teacher.');
    if ((guests.adds[actor.uid] || 0) >= GUEST_ADDS_PER_UID) fail(429, 'guest_wait', 'This device has added enough names today. Tap a name on the list, or ask your teacher.');
    const level = guestLevel(body.level) || lesson.level || 'P5';
    const subject = level === 'P3' ? 'science' : lesson.subject || 'both';
    const hex = randomBytes(6).toString('hex');
    const id = GUEST_TEMP_PREFIX + hex;
    const temp = { name, slot, uid: guestUid(day, hex), level, subject, at: t };
    const next = { day, v: 1, at: t, list: { ...guests.list, [id]: temp }, adds: { ...guests.adds, [actor.uid]: (guests.adds[actor.uid] || 0) + 1 } };
    await guestsRef.set(next);
    return guestEnterTemp(id, temp, schedule, day, t);
  }

  async function action(actor, body) {
    if (TEACHER_ACTIONS.has(body.action) && !actor.isTeacher) fail(403, 'teacher_only', 'Only the teacher can do that.');
    const t = now();

    if (body.action === 'status') {
      const state = await readLiveState(t);
      const out = { role: actor.isTeacher ? 'teacher' : 'student', ...publicState(state) };
      const settings = await readSettings();
      if (state.open) out.gate = joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state));
      if (actor.isTeacher) {
        out.settings = settings;
        const cfg = await readConfig(false);
        out.configured = !!cfg;
        if (cfg) { out.url = cfg.url; out.apiKey = maskKey(cfg.apiKey); }
        // 🧪 Only the teacher is ever told a demo exists.
        out.demo = demoPublic(await readState(demoRef));
      }
      return out;
    }

    // 🧪 The demo room (TEACHER_ACTIONS: a student never gets this far).
    if (body.action === 'demo') return demoAction(actor, body, t);

    if (body.action === 'config') {
      const cfg = await readConfig(true);
      if (!cfg) return { configured: false };
      return { configured: true, url: cfg.url, apiKey: maskKey(cfg.apiKey), at: cfg.at, readable: !cfg.broken };
    }

    if (body.action === 'configure') {
      const url = cleanUrl(body.url), apiKey = cleanKey(body.apiKey), apiSecret = cleanSecret(body.apiSecret);
      if (!url) fail(400, 'bad_url', 'Paste the LiveKit project URL — it starts with wss:// and ends with .livekit.cloud.');
      if (!apiKey) fail(400, 'bad_key', 'Paste the API key exactly as LiveKit shows it (letters and numbers).');
      if (!apiSecret) fail(400, 'bad_secret', 'Paste the API secret exactly as LiveKit shows it.');
      // Prove the keys work BEFORE they replace keys that did.
      if (body.check !== false) await roomService(fetchImpl, { url, apiKey, apiSecret }, 'ListRooms', {}, t);
      await configRef.set({ url, apiKey, secret: sealSecret(apiSecret, master()), at: t, by: actor.uid });
      return { configured: true, url, apiKey: maskKey(apiKey), at: t, checked: body.check !== false };
    }

    if (body.action === 'forget') {
      await configRef.set({ url: '', apiKey: '', secret: null, at: t, by: actor.uid });
      return { configured: false };
    }

    if (body.action === 'open') {
      const cfg = await requireConfig();
      const prev = await readLiveState(t);
      // Re-opening a class that is already open keeps its room: a teacher
      // whose tab reloaded must land back in the SAME lesson, with the same
      // students, not start an empty one beside it.
      const slot = cleanSlot(body.slot);
      let state = prev;
      if (prev.open && prev.lobby === true) {
        // 🛋 v1.239.0: children are already waiting in the room. The teacher
        // walks into THAT room (never a new, empty one, even from "Start a new
        // class"), the lesson's clock starts now (so a late teacher's "not
        // joined yet" check still counts from here), and the door stays open.
        state = { ...prev, slot: body.slot != null && slot ? slot : prev.slot, startedAt: t, teacherUid: actor.uid, lobby: false, lobbyUntil: 0, waitRoom: true, letIn: false };
        await stateRef.set(state);
        await writeMirror(state);
      } else if (!prev.open || body.fresh === true) {
        const epoch = nextEpoch(prev.epoch, t);
        state = { open: true, epoch, room: roomFor(epoch), slot, startedAt: t, closedAt: 0, teacherUid: actor.uid, removed: {}, letIn: false };
        await stateRef.set(state);
        await writeMirror(state);
      } else if (body.slot != null && slot !== prev.slot) {
        // The teacher picked another lesson slot for the class that is
        // running: only the "Who are you?" list changes (and a waiting-room
        // door does not carry over to another lesson's children).
        state = { ...prev, slot, letIn: false, waitRoom: false };
        await stateRef.set(state);
        await writeMirror(state);
      }
      const settings = await readSettings();
      return { ...publicState(state), gate: joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state)), settings, url: cfg.url, token: teacherToken(cfg, actor, state, t), identity: 't:' + actor.uid, ...permOut(state) };
    }

    if (body.action === 'settings') {
      const prev = await readSettings();
      const change = {};
      if (body.earlyMin !== undefined) change.earlyMin = body.earlyMin;
      if (body.absentMode !== undefined) {
        if (!ABSENT_MODES.includes(body.absentMode)) fail(400, 'invalid_request', 'Choose automatic, ask me, or off.');
        change.absentMode = body.absentMode;
      }
      if (body.absentAfter !== undefined) change.absentAfter = body.absentAfter;
      if (body.catchUp !== undefined) change.catchUp = body.catchUp === true;
      if (body.guestOn !== undefined) change.guestOn = body.guestOn === true;
      const next = cleanSettings({ ...prev, ...change });
      if (Object.keys(change).length) await settingsRef.set({ ...next, at: t, by: actor.uid });
      const state = await readLiveState(t);
      return { settings: next, gate: state.open ? joinGate(state.slot, doorNow(), next.earlyMin, doorOpen(state)) : null };
    }

    // 🔎 v1.266.3: from Google's network, ask LiveKit whether it lets a
    // participant in at all (keys, project, monthly minutes). The device's
    // own error says only "websocket error".
    if (body.action === 'probe') {
      const cfg = await requireConfig();
      return probeLiveKit(fetchImpl, cfg, t);
    }

    if (body.action === 'letin') {
      const prev = await readLiveState(t);
      if (!prev.open) fail(409, 'class_closed', 'Start the class first.');
      const state = { ...prev, letIn: body.on !== false };
      await stateRef.set(state);
      await writeMirror(state);
      const settings = await readSettings();
      return { ...publicState(state), gate: joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state)) };
    }

    if (body.action === 'close') {
      const prev = await readLiveState(t);
      const state = { ...prev, open: false, closedAt: t, letIn: false, lobby: false, lobbyUntil: 0, waitRoom: false };
      // 🙋 The class's last attendance, with the room still listed, and the
      // catch-up emails for whoever never came. Never a reason not to close.
      // A waiting room the teacher closed without teaching takes no register.
      let attendance = null;
      if (prev.open && prev.slot && prev.lobby !== true) {
        try { attendance = await attendanceRun(actor, { state: prev, joinedIn: body.joined, send: body.catchUp !== false, skip: body.skip, here: body.here, final: true, t }); }
        catch (error) { report('live_class_attend_close', error); }
      }
      await stateRef.set(state);
      await writeMirror(state);
      // Ending the room disconnects everyone at once; a failure here is not
      // a failure to close, because no new token is issued for it anyway.
      if (prev.room) {
        try { const cfg = await requireConfig(); await roomService(fetchImpl, cfg, 'DeleteRoom', { room: prev.room }, t); }
        catch (error) { report('live_class_delete_room', error); }
      }
      return attendance ? { ...publicState(state), attendance } : publicState(state);
    }

    // 🙋 The teacher's device, every minute or so while the class runs: the
    // class list with who is here, and (send: true) the "not joined yet"
    // emails once the check is due. Teacher only (TEACHER_ACTIONS).
    if (body.action === 'attendance') {
      const state = await readLiveState(t);
      const epoch = Math.floor(Number(body.epoch) || 0);
      if (!state.open || (epoch && epoch !== state.epoch)) fail(409, 'class_closed', 'This class is not running any more.');
      return attendanceRun(actor, { state, joinedIn: body.joined, send: body.send === true, skip: body.skip, here: body.here, final: false, t });
    }

    // 📈 ✉ A parent's performance report (v1.214.0), or a test copy to the
    // teacher's own inbox. Teacher only (TEACHER_ACTIONS).
    if (body.action === 'report') {
      const html = typeof body.html === 'string' ? body.html : '';
      const text = typeof body.text === 'string' ? body.text : '';
      if (!html.trim() && !text.trim()) fail(400, 'invalid_request', 'The report is empty.');
      if (html.length > LIVE_CLASS_LIMITS.reportHtmlMax || text.length > LIVE_CLASS_LIMITS.reportTextMax) fail(413, 'too_large', 'This report is too long to email. Shorten it and try again.');
      const test = body.test === true;
      const to = test ? reportEmails([actor.email]) : reportEmails(body.to);
      if (!to.length) fail(400, 'bad_email', test ? 'Your account has no email to send a test to.' : 'Type the parent’s email first.');
      const epoch = Math.max(0, Math.floor(Number(body.epoch) || 0));
      const mail = reportMail({ to, subject: body.subject, html, text, epoch, rosterId: body.rosterId, test, by: actor.uid, at: t });
      const attachments = reportAttachments(body.images, html);
      if (attachments.length) mail.message.attachments = attachments;
      if (Buffer.byteLength(JSON.stringify(mail)) > 950000) fail(413, 'too_large', 'The report needs to be split into smaller parts.');
      // A retry after a dropped response must not send earlier parts twice.
      const key = /^[a-zA-Z0-9_-]{10,80}$/.test(body.requestId || '') ? body.requestId : String(t);
      const digest = createHash('sha256').update(JSON.stringify([actor.uid, to, body.rosterId, key])).digest('hex').slice(0, 12);
      const id = REPORT_MAIL_PREFIX + (test ? 'test-' : '') + (epoch || 'x') + '-' + digest;
      const ref = db.collection(REPORT_MAIL_COLLECTION).doc(id);
      if (body.requestId) {
        await db.runTransaction(async tx => {
          const existing = await tx.get(ref);
          if (!existing.exists) tx.set(ref, mail);
        });
      } else await ref.set(mail);
      return { sent: true, test, to, id };
    }

    // 📒 Every child's questions and mistakes, on their own record (TEACHER_ACTIONS).
    if (body.action === 'learn') return learnAction(body, t);

    if (body.action === 'slots') {
      const { students, schedule } = await enrolment(t);
      return { slots: slotChoices(students, schedule) };
    }

    if (body.action === 'roster') {
      const state = await readLiveState(t);
      if (!state.open) fail(409, 'class_closed', 'The live class has not started yet. It will open here when your teacher starts it.');
      const [{ students, schedule }, settings] = await Promise.all([enrolment(t), readSettings()]);
      const gate = joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state));
      const label = state.slot ? slotLabel(state.slot, schedule) : '';
      // Before the lesson's time a waiting child is told when, and is sent no
      // names: the list is for the people in the lesson.
      if (!gate.open) return { slot: state.slot, slotLabel: label, epoch: state.epoch, gate, students: [], others: [], account: (await accountOf(actor)).name };
      const lists = rosterLists(students, state.slot, schedule);
      const out = { slot: state.slot, slotLabel: label, epoch: state.epoch, gate, ...lists };
      // 🪪 v1.247.0: the name the box starts with — the account's own.
      const account = await accountOf(actor);
      out.account = account.name;
      // 🔎 v1.262.0: the roster child this ACCOUNT is (its own link, never a
      // typed guess), chosen for them on the class list to start with.
      out.accountId = await accountRosterId(actor, account);
      // 👋 A guest-signed-in device: its own name is chosen for it (still Confirm).
      if (actor.officeId && students.some(s => s.id === actor.officeId)) out.suggest = actor.officeId;
      else if (actor.guestName) out.suggestTrial = actor.guestName;
      return out;
    }

    // 🔗 The teacher's list of every child's link code and PIN. Missing
    // entries are made (and saved) on the way.
    if (body.action === 'passes') {
      const [{ students, schedule }, stored] = await Promise.all([enrolment(t), readPasses()]);
      const { passes, changed } = ensurePasses(stored, students, master(), t);
      if (changed) await writePasses(passes, t, actor.uid);
      return { students: passRows(students, passes, schedule, master()) };
    }
    // A lost link or an overheard PIN: a new generation (the old link stops
    // working at once) and a new PIN.
    if (body.action === 'repass') {
      const id = splitRosterKey(body.id) ? String(body.id) : '';
      if (!id) fail(400, 'invalid_request', 'Choose a student.');
      const [{ students, schedule }, stored] = await Promise.all([enrolment(t), readPasses()]);
      const student = students.find(s => s.id === id);
      if (!student) fail(404, 'not_on_roster', 'That student is not on the class list this month.');
      const prev = stored[id] || { gen: 0, pin: '', at: t };
      const others = new Set(Object.keys(stored).filter(k => k !== id).map(k => stored[k].pin).filter(Boolean));
      if (prev.pin) others.add(prev.pin);
      const gen = prev.gen + 1;
      const entry = { gen, pin: pinFor(id, gen, others, master()), at: t };
      const passes = { ...stored, [id]: entry };
      await writePasses(passes, t, actor.uid);
      return { student: passRows([student], passes, schedule, master())[0] };
    }
    // 🔗 A child's own link or PIN: who it is, and whether they may come in
    // now. The page shows "You are …" with one Join button.
    if (body.action === 'pass') {
      if (actor.isTeacher) fail(400, 'teacher_pass', 'This is a student\'s link. Open it on the student\'s device.');
      const kind = body.pin != null && body.code == null ? 'pin' : 'pass';
      const state = await readLiveState(t);
      const passes = kind === 'pass' ? await readPasses() : null;
      // Before the class opens a link still says whose it is (a PIN does not:
      // it is only ever tried against an open class).
      if (!state.open) {
        if (kind === 'pin') fail(409, 'class_closed', 'The live class has not started yet. Type your PIN again when your teacher starts it.');
        const id = checkPass(body.code, passes, master());
        if (!id) fail(404, 'pass_unknown', 'That class link is not working any more. Choose your name from the list, or ask your teacher for a new link.');
        const [famSnap] = await Promise.all([db.collection(OFFICE_FAMILIES).doc(splitRosterKey(id).familyId).get()]);
        const fam = famSnap.exists ? { ...(famSnap.data() || {}), id: splitRosterKey(id).familyId } : null;
        const student = enrolledStudents(fam ? [fam] : [], sgMonth(t)).find(s => s.id === id);
        if (!student) fail(404, 'not_on_roster', 'Your name is not on the class list this month. Ask your teacher.');
        return { ...publicState(state), code: String(body.code), account: (await accountOf(actor)).name,
          me: { id, name: student.name, listName: student.name, level: student.level, kind: '' } };
      }
      const settings = await readSettings();
      const gate = joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state));
      const schedule = await readSchedule();
      const label = state.slot ? slotLabel(state.slot, schedule) : '';
      if (!gate.open) {
        // A PIN is still checked before the door says "not yet", so a child
        // knows the four numbers were right.
        const id = await resolvePass(actor, kind === 'pin' ? { kind, pin: body.pin } : { kind, code: body.code }, state);
        const entry = (await readPasses())[id] || { gen: 0 };
        return { ...publicState(state), slotLabel: label, gate, code: passCode(id, entry.gen, master()), account: (await accountOf(actor)).name,
          me: { id, name: '', level: '', kind: '' } };
      }
      const who = await whoIs(actor, kind === 'pin' ? { kind, pin: body.pin, name: body.name } : { kind, code: body.code, name: body.name }, state, settings);
      const entry = (await readPasses())[who.rosterId] || { gen: 0 };
      return { ...publicState(state), slotLabel: label, gate, code: passCode(who.rosterId, entry.gen, master()), account: (await accountOf(actor)).name,
        me: { id: who.rosterId, name: who.name, listName: who.listName || who.name, level: who.level, kind: who.kind, home: who.home } };
    }

    // 🛋 v1.239.0: a child who arrives before the teacher opens the waiting
    // room for their lesson (any child, any device: the room is only ever the
    // lesson on the timetable now, and every token is still judged as before).
    // Too early: when it opens. Never for the teacher, never a demo.
    if (body.action === 'lobby') {
      if (actor.isTeacher) return { ...publicState(await readLiveState(t)), lobbyOpened: false };
      let prev = await readLiveState(t);
      // 📅 v1.257.0: an open class for another day's lesson (nobody can come
      // in) is looked at; any other open class is answered as before.
      const early = prev.open ? (await readSettings()).earlyMin : 0;
      const wrongDay = prev.open && wrongDayClass(prev, doorNow(), early);
      if (prev.open && !wrongDay) return { ...publicState(prev), lobbyOpened: false };
      let prefer = '';
      if (body.trial != null) {
        try { const booking = await resolveTrial(body.trial); if (isSlotId(String(booking.slot || ''))) prefer = String(booking.slot); }
        catch (error) { if (!error || !/^trial_/.test(error.code || '')) throw error; }
      }
      const [{ students, schedule }, settings] = await Promise.all([enrolment(t), readSettings()]);
      const taught = new Set();
      for (const st of students) for (const id of st.slots) taught.add(id);
      const pick = lobbyFor(doorNow(), settings.earlyMin, taught, wrongDay ? null : prev, prefer);
      if (!pick.slot) {
        const n = pick.next;
        return { ...publicState(prev), lobbyOpened: false, wrongDay: wrongDay || undefined,
          next: n ? { slot: n.slot, label: slotLabel(n.slot, schedule), startsAt: n.startsAt, opensAt: n.opensAt, now: doorNow() } : null };
      }
      if (wrongDay) {
        // 📅 The open class follows the lesson that is on now (the room, the
        // people in it and the teacher stay; the "Who are you?" list and the
        // register become that lesson's). Two children at once: the second
        // finds it already moved.
        const cur = await readLiveState(t);
        if (!cur.open || cur.epoch !== prev.epoch || !wrongDayClass(cur, doorNow(), settings.earlyMin)) return { ...publicState(cur), lobbyOpened: false };
        const moved = { ...cur, slot: pick.slot, letIn: false, waitRoom: false };
        await stateRef.set(moved);
        await writeMirror(moved);
        return { ...publicState(moved), slotLabel: slotLabel(pick.slot, schedule), lobbyOpened: true, moved: true };
      }
      // Two children arriving together write the SAME room: the epoch comes
      // from the lesson, not from whoever was first.
      prev = await readLiveState(t);
      if (prev.open) return { ...publicState(prev), lobbyOpened: false };
      const epoch = nextEpoch(prev.epoch, pick.opensAt);
      const state = { open: true, epoch, room: roomFor(epoch), slot: pick.slot, startedAt: t, closedAt: 0, teacherUid: '', removed: {}, letIn: false,
        lobby: true, lobbyUntil: pick.until, waitRoom: false };
      await stateRef.set(state);
      await writeMirror(state);
      return { ...publicState(state), slotLabel: slotLabel(pick.slot, schedule), lobbyOpened: true };
    }

    // 🎟 A trial student's own live link: who it is for, and whether they may
    // come in now. Ans Key shows "Hi Bella!" and one Join button (or waits).
    if (body.action === 'trial') {
      if (actor.isTeacher) fail(400, 'teacher_pass', 'This is a trial student\'s link. Open it on the student\'s device.');
      const booking = await resolveTrial(body.code);
      const state = await readLiveState(t);
      const me = trialMe(booking);
      if (!state.open) return { ...publicState(state), me };
      const settings = await readSettings();
      const gate = joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state));
      const schedule = await readSchedule();
      return { ...publicState(state), slotLabel: state.slot ? slotLabel(state.slot, schedule) : '', gate, me, wrongClass: trialWrongClass(booking, state) };
    }

    // 👋 Guest sign-in for the lesson on now (see the section above guestSlotNow).
    if (body.action === 'guest') return guestAction(actor, body, t);
    if (body.action === 'guestreq') return guestRequestsAction(actor, body, t);

    // 📖 The same link or PIN signs the child into Study Buddy as THEMSELVES:
    // their roster row is brought up to date from /office (name, level, the
    // subjects of their own lessons) and a custom token for their own uid
    // comes back. It works at any hour (Study Buddy is homework, not a
    // lesson), never for the teacher, and a PIN miss is counted.
    if (body.action === 'study') {
      if (actor.isTeacher) fail(400, 'teacher_pass', 'This is a student\'s link. Open it on the student\'s device.');
      if (typeof auth.createCustomToken !== 'function') fail(503, 'study_unavailable', 'Study Buddy sign-in is unavailable right now. Try again shortly.');
      const kind = body.pin != null && body.code == null ? 'pin' : 'pass';
      const passes = await readPasses();
      let id = '';
      if (kind === 'pass') {
        id = checkPass(body.code, passes, master());
        if (!id) fail(404, 'pass_unknown', 'That link is not working any more. Ask your teacher for a new one.');
      } else {
        let tries = null;
        try { const snap = await studyTriesRef.get(); tries = snap.exists ? snap.data() : null; } catch (error) { report('live_class_study_tries', error); }
        const allowed = pinTriesAllowed(tries, actor.uid, t, STUDY_PIN_LIMITS);
        if (!allowed.ok) fail(429, 'pin_wait', 'Too many wrong PINs. Wait an hour, or open your personal link instead.');
        id = pinOwner(body.pin, passes);
        if (!id) {
          try { await studyTriesRef.set(pinTriesAfterMiss(allowed.window, actor.uid)); } catch (error) { report('live_class_study_tries', error); }
          fail(404, 'pin_unknown', cleanPin(body.pin) ? 'That PIN is not right. Check the four numbers your teacher gave you.' : 'Type the four numbers of your PIN.');
        }
      }
      const key = splitRosterKey(id);
      if (!key) fail(404, 'pass_unknown', 'That link is not working any more. Ask your teacher for a new one.');
      const [famSnap, schedule] = await Promise.all([db.collection(OFFICE_FAMILIES).doc(key.familyId).get(), readSchedule()]);
      const family = famSnap.exists ? { ...(famSnap.data() || {}), id: key.familyId } : null;
      const student = enrolledStudents(family ? [family] : [], sgMonth(t)).find(s => s.id === id) || null;
      if (!student) fail(404, 'not_on_roster', 'Your name is not on the class list this month. Ask your teacher.');
      const uid = studyUid(id);
      if (!uid) fail(404, 'pass_unknown', 'That link is not working any more. Ask your teacher for a new one.');
      const profileRef = db.collection(PROFILES_COLLECTION).doc(uid);
      let existing = null;
      try { const snap = await profileRef.get(); existing = snap.exists ? snap.data() || {} : null; } catch (error) { report('live_class_study_profile_read', error); }
      const doc = studyProfileDoc(student, schedule, id, t, existing);
      await profileRef.set(doc, { merge: true });
      const token = await auth.createCustomToken(uid, { officePass: true, officeId: id });
      const entry = passes[id] || { gen: 0 };
      return { token, uid, code: passCode(id, entry.gen, master()),
        me: { id, name: doc.name, level: doc.level, subject: doc.subject } };
    }

    if (body.action === 'token') {
      const state = await readLiveState(t);
      if (!state.open || !state.room) fail(409, 'class_closed', actor.isTeacher ? 'Start the class first.' : 'The live class has not started yet. It will open here when your teacher starts it.');
      const cfg = await requireConfig();
      if (actor.isTeacher) return { ...publicState(state), url: cfg.url, token: teacherToken(cfg, actor, state, t), identity: 't:' + actor.uid, ...permOut(state) };
      const settings = await readSettings();
      const gate = joinGate(state.slot, doorNow(), settings.earlyMin, doorOpen(state));
      if (!gate.open) fail(403, 'not_yet', gate.message);
      const who = await whoIs(actor, body.pick, state, settings);
      if (state.removed[who.identity]) fail(403, 'removed', 'Your teacher has taken you out of this class. Ask them to let you back in.');
      // The same name already in the class on ANOTHER device is nearly always
      // a child who tapped the wrong name. Ask before letting the second one in
      // (LiveKit would otherwise silently throw the first one out).
      if (body.takeover !== true) {
        const here = await participantsIn(cfg, state.room, t);
        const same = here.find(p => p.identity === who.identity);
        if (same && attrOf(same, 'uid') !== actor.uid) {
          fail(409, 'already_in', who.name + ' is already in the class on another device. If that really is you, press "Yes, it\'s me".');
        }
      }
      const attributes = { role: 'student', kind: who.kind, uid: actor.uid };
      if (who.rosterId) attributes.rosterId = who.rosterId;
      if (who.level) attributes.level = who.level;
      if (who.home) attributes.home = who.home.slice(0, 120);
      if (who.trialCode) attributes.trial = who.trialCode;
      const token = signAccessToken({
        apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, identity: who.identity, name: who.name, now: t,
        ttlSeconds: LIVE_CLASS_LIMITS.studentTtlSeconds, video: grantsFor('student', state.room, sourcesFor(state, who.identity)),
        attributes, metadata: { role: 'student', kind: who.kind, rosterId: who.rosterId || '' }
      });
      const out = { ...publicState(state), url: cfg.url, token, identity: who.identity, name: who.name, kind: who.kind, rosterId: who.rosterId || '', chatRules: cleanChatRules(state.chatRules) };
      // A PIN join hands the device its link code, so next time it is one tap.
      if (who.via && who.rosterId) {
        const entry = (await readPasses())[who.rosterId] || { gen: 0 };
        out.code = passCode(who.rosterId, entry.gen, master());
      }
      return out;
    }

    if (body.action === 'chat') {
      // 🔕 👥 Student messages on / off, and classmates messaging each other.
      const ref = body.demo === true ? demoRef : stateRef;
      const state = await readState(ref);
      if (!state.open || !state.room) fail(409, 'class_closed', 'The class is not running.');
      const rules = applyChatChange(state.chatRules, body);
      if (!rules) fail(400, 'invalid_request', 'Choose whether students may send messages, or message each other.');
      await ref.set({ ...state, chatRules: rules });
      return { chatRules: rules };
    }

    if (body.action === 'allow') {
      // 🎛 Allow or stop unmuting / a camera: one student, or the whole class.
      const ref = body.demo === true ? demoRef : stateRef;
      const state = await readState(ref);
      if (!state.open || !state.room) fail(409, 'class_closed', 'The class is not running.');
      const allow = body.allow === true ? true : body.allow === false ? false : body.allow === null && body.all !== true ? null : undefined;
      const change = allow === undefined ? null : applyPermChange(state, { kind: body.kind, all: body.all === true, identity: body.identity, allow });
      if (!change) fail(400, 'invalid_request', 'Choose a student (or the whole class), microphone or camera, and allow or stop.');
      const next = { ...state, perms: change.perms, classPerms: change.classPerms };
      await ref.set(next);
      const cfg = await requireConfig();
      const source = PERM_SOURCE_OF[change.kind];
      let applied = 0, muted = 0;
      let listed = { participants: [] };
      try { listed = await roomService(fetchImpl, cfg, 'ListParticipants', { room: state.room }, t); }
      catch (error) { report('live_class_perm_list', error); }
      for (const p of Array.isArray(listed.participants) ? listed.participants : []) {
        const identity = String(p.identity || '');
        if (!identity || identity.startsWith('t:')) continue;          // never the teacher
        if (!change.all && identity !== change.identity) continue;
        const sources = sourcesFor(next, identity);
        if (!sources.includes(source)) {
          // Not allowed any more: whatever they have on goes off first.
          for (const track of Array.isArray(p.tracks) ? p.tracks : []) {
            const src = String(track.source == null ? '' : track.source).toUpperCase();
            const isMic = src === 'MICROPHONE' || src === '2' || (src === '' && String(track.type).toUpperCase() === 'AUDIO');
            const isCam = src === 'CAMERA' || src === '1';
            if ((source === 'microphone' && isMic) || (source === 'camera' && isCam)) {
              if (track.muted) continue;
              try { await roomService(fetchImpl, cfg, 'MutePublishedTrack', { room: state.room, identity, track_sid: track.sid, muted: true }, t); muted += 1; }
              catch (error) { if (error.upstream !== 404) report('live_class_perm_mute', error); }
            }
          }
        }
        const permission = { can_subscribe: true, can_publish: sources.length > 0, can_publish_data: true, can_update_metadata: false,
          can_publish_sources: sources.map(x => PERM_TRACK_SOURCE[x]) };
        try { await roomService(fetchImpl, cfg, 'UpdateParticipant', { room: state.room, identity, permission }, t); applied += 1; }
        catch (error) { if (error.upstream !== 404) report('live_class_perm_update', error); }
      }
      return { ...permOut(next), applied, muted };
    }

    if (body.action === 'mute' || body.action === 'remove' || body.action === 'readmit') {
      // 🧪 The same three, aimed at the demo room when the request says so.
      const ref = body.demo === true ? demoRef : stateRef;
      const state = await readState(ref);
      if (body.action === 'readmit') {
        const identity = cleanIdentity(body.identity);
        if (!identity || identity.startsWith('t:')) fail(400, 'invalid_request', 'Choose a student to let back in.');
        const removed = { ...state.removed }; delete removed[identity];
        await ref.set({ ...state, removed });
        return { readmitted: identity };
      }
      if (!state.open || !state.room) fail(409, 'class_closed', 'The class is not running.');
      const cfg = await requireConfig();
      if (body.action === 'remove') {
        const identity = cleanIdentity(body.identity);
        if (!identity || identity.startsWith('t:')) fail(400, 'invalid_request', 'Choose a student to remove.');
        const removed = { ...state.removed, [identity]: t };
        const keys = Object.keys(removed);
        if (keys.length > LIVE_CLASS_LIMITS.removedMax) keys.sort((a, b) => removed[a] - removed[b]).slice(0, keys.length - LIVE_CLASS_LIMITS.removedMax).forEach(k => delete removed[k]);
        await ref.set({ ...state, removed });
        try { await roomService(fetchImpl, cfg, 'RemoveParticipant', { room: state.room, identity }, t); }
        catch (error) { if (error.upstream !== 404) throw error; }
        return { removed: identity };
      }
      // mute: one participant's microphone (or camera), or every student's.
      const source = body.source === 'camera' ? 'CAMERA' : 'MICROPHONE';
      const listed = await roomService(fetchImpl, cfg, 'ListParticipants', { room: state.room }, t);
      const want = body.all === true ? null : cleanIdentity(body.identity);
      if (!body.all && !want) fail(400, 'invalid_request', 'Choose who to mute.');
      let muted = 0;
      for (const p of Array.isArray(listed.participants) ? listed.participants : []) {
        const identity = String(p.identity || '');
        if (!identity || identity.startsWith('t:')) continue;          // never the teacher
        if (want && identity !== want) continue;
        for (const track of Array.isArray(p.tracks) ? p.tracks : []) {
          const src = String(track.source == null ? '' : track.source).toUpperCase();
          const isMic = src === 'MICROPHONE' || src === '2' || (src === '' && String(track.type).toUpperCase() === 'AUDIO');
          const isCam = src === 'CAMERA' || src === '1';
          if ((source === 'MICROPHONE' && isMic) || (source === 'CAMERA' && isCam)) {
            if (track.muted) continue;
            await roomService(fetchImpl, cfg, 'MutePublishedTrack', { room: state.room, identity, track_sid: track.sid, muted: true }, t);
            muted += 1;
          }
        }
      }
      return { muted };
    }
    fail(400, 'invalid_request', 'Choose a valid live class action.');
  }

  function teacherToken(cfg, actor, state, t, demo) {
    return signAccessToken({
      apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, identity: 't:' + actor.uid, name: 'Teacher', now: t,
      ttlSeconds: demo ? DEMO_TTL_SECONDS : LIVE_CLASS_LIMITS.teacherTtlSeconds, video: grantsFor('teacher', state.room),
      attributes: demo ? { role: 'teacher', uid: actor.uid, demo: '1' } : { role: 'teacher', uid: actor.uid },
      metadata: demo ? { role: 'teacher', demo: true } : { role: 'teacher' }
    });
  }

  /* ---- 🧪 demo mode ---- */
  function demoPublic(state) {
    return { open: state.open === true, epoch: state.epoch, startedAt: state.startedAt, closedAt: state.closedAt };
  }
  function demoOut(state, cfg, actor, t) {
    return { demo: true, open: true, epoch: state.epoch, room: state.room, slot: '', slotLabel: '🧪 Demo', startedAt: state.startedAt,
      closedAt: 0, letIn: true, gate: { open: true, reason: 'demo' }, url: cfg.url, token: teacherToken(cfg, actor, state, t, true), identity: 't:' + actor.uid, ...permOut(state) };
  }
  async function demoAction(actor, body, t) {
    const op = DEMO_OPS.includes(body.op) ? body.op : '';
    if (!op) fail(400, 'invalid_request', 'Choose a valid demo action.');
    if (op === 'status') return demoPublic(await readState(demoRef));
    if (op === 'open') {
      const cfg = await requireConfig();
      const prev = await readState(demoRef);
      let state = prev;
      // Reopening keeps the running demo (a reloaded tab lands back in it);
      // `fresh` throws everyone out and starts an empty one.
      if (!prev.open || !prev.room || body.fresh === true) {
        if (prev.open && prev.room) {
          try { await roomService(fetchImpl, cfg, 'DeleteRoom', { room: prev.room }, t); }
          catch (error) { report('live_class_demo_delete', error); }
        }
        const epoch = nextEpoch(prev.epoch, t);
        state = { open: true, epoch, room: demoRoomFor(epoch, randomBytes(6).toString('hex')), slot: '', startedAt: t, closedAt: 0,
          teacherUid: actor.uid, removed: {}, letIn: true, demo: true };
        await demoRef.set(state);
      }
      return demoOut(state, cfg, actor, t);
    }
    if (op === 'close') {
      const prev = await readState(demoRef);
      const state = { ...prev, open: false, closedAt: t, letIn: false, demo: true };
      await demoRef.set(state);
      if (prev.room) {
        try { const cfg = await requireConfig(); await roomService(fetchImpl, cfg, 'DeleteRoom', { room: prev.room }, t); }
        catch (error) { report('live_class_demo_delete', error); }
      }
      return { demo: true, ...demoPublic(state) };
    }
    const state = await readState(demoRef);
    if (!state.open || !state.room) fail(409, 'demo_closed', 'The demo is not running. Start it from 🎥 Live class → 🧪 Demo mode.');
    const cfg = await requireConfig();
    if (op === 'token') return demoOut(state, cfg, actor, t);
    // op === 'join': a demo student's token, for the teacher's own account.
    const n = demoSeat(body.n);
    if (!n) fail(400, 'invalid_request', 'Choose a demo student from 1 to ' + DEMO_STUDENTS_MAX + '.');
    const identity = demoIdentity(n);
    if (state.removed[identity]) fail(403, 'removed', 'You took this demo student out. Press “Let back in” on the teacher’s People list first.');
    const name = cleanName(body.name, 'Demo student ' + n);
    const token = signAccessToken({
      apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, identity, name, now: t,
      ttlSeconds: DEMO_TTL_SECONDS, video: grantsFor('student', state.room, sourcesFor(state, identity)),
      attributes: { role: 'student', kind: 'demo', uid: actor.uid, demo: '1', home: '🧪 Demo' },
      metadata: { role: 'student', kind: 'demo', rosterId: '' }
    });
    return { demo: true, open: true, epoch: state.epoch, room: state.room, slot: '', slotLabel: '🧪 Demo', startedAt: state.startedAt,
      url: cfg.url, token, identity, name, kind: 'demo', rosterId: '', n, chatRules: cleanChatRules(state.chatRules) };
  }

  async function handler(req, res) {
    res.set('Cache-Control', 'no-store'); res.set('Vary', 'Origin');
    const origin = req.get('origin');
    if (!liveClassOrigin(origin)) return res.status(403).json({ error: { code: 'origin_not_allowed', message: 'Open the live class from Ans Key.' } });
    res.set('Access-Control-Allow-Origin', origin); res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
    res.set('Access-Control-Max-Age', '7200');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: { code: 'method_not_allowed', message: 'Use POST.' } });
    try {
      if (!/^application\/json(?:;|$)/i.test(req.get('content-type') || '')) fail(415, 'invalid_request', 'Send JSON.');
      const maxBytes = req.body && req.body.action === 'report' ? LIVE_CLASS_LIMITS.reportBytes
        : req.body && req.body.action === 'learn' ? LIVE_CLASS_LIMITS.learnBytes : LIVE_CLASS_LIMITS.bodyBytes;
      if ((req.rawBody?.length || 0) > maxBytes) fail(413, 'invalid_request', 'That request is too large.');
      const body = validateBody(req.body);
      const actor = await identify(req);
      const result = await action(actor, body);
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof LiveClassError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
      report('live_class_failed', error);
      return res.status(503).json({ error: { code: 'live_class_unavailable', message: 'The live class could not be reached. Try again.' } });
    }
  }

  return { handler, action, identify };
}

module.exports = {
  probeLiveKit, probeWords,
  CONFIG_COLLECTION, STATE_COLLECTION, MIRROR_COLLECTION, LIVE_CLASS_LIMITS, ROOM_PREFIX,
  REPORT_MAIL_COLLECTION, REPORT_MAIL_PREFIX, REPORT_FROM, REPORT_REPLY_TO, reportEmails, reportMail,
  LiveClassError, validateBody, createLiveClassService,
  signAccessToken, readAccessToken, b64url, b64urlDecode, cleanUrl, httpBase, cleanKey, cleanSecret, maskKey,
  EARLY_DEFAULT, EARLY_MAX, JOIN_EARLY_MIN, LOBBY_LATE_MIN, earlyOf, lobbyFor, doorOpen, cleanEarly, cleanSettings, ABSENT_MODES, ABSENT_AFTER_DEFAULT, cleanAbsentAfter,
  ATTEND_COLLECTION, ATTEND_KIND, ABSENT_MAIL_PREFIX, CATCHUP_MAIL_PREFIX, sgDayKey, attendDocId, attendKey, lessonWindow, absentDueAt,
  cleanJoined, attendanceSplit, absentEmail, catchUpEmail, alertMailId, classWords, sgClock, slotTimes, clockLabel, joinGate, laterLessonToday, classStale, wrongDayClass, nextLessonAfter,
  PASS_LIMITS_PIN: PIN_LIMITS, STUDY_PIN_LIMITS, STUDY_UID_PREFIX, PROFILES_COLLECTION, LIVE_CLASS_ORIGINS,
  TRIAL_BOOKINGS, TRIAL_LINKS, parseTrialLive, trialLiveMac, trialLiveCode, trialLiveRefusal, trialWrongClass,
  liveClassOrigin, studyUid, subjectWords, slotSubjects, studySubject, studyLevel, studyProfileDoc, passCode, parsePass, checkPass, cleanPin, pinFor, cleanPasses, ensurePasses, pinOwner, pinTriesAllowed, pinTriesAfterMiss, passRows,
  LEARN_LIMITS, cleanLearnQuestion, cleanLearnRow, learnIsMistake, liveMistakeRow, mergeLiveBook, learnLesson,
  GUEST_UID_PREFIX, GUEST_TEMP_PREFIX, GUEST_AFTER_MIN, GUEST_TEMPS_MAX, GUEST_ADDS_PER_UID, guestSlotNow, taughtSlots, guestNextToday, guestLesson, slotLevelSubject, cleanGuestName, nameKey, matchRosterName, cleanGuestDoc, guestListRows, guestProfileDoc, guestUid,
  GUEST_REQ_PREFIX, GUEST_REQ_RE, GUEST_REQ_WAIT_MS, GUEST_REQ_CLAIM_MS, GUEST_REQ_MAX, GUEST_REQ_PER_UID, GUEST_REQ_POLL, cleanGuestRequest, cleanGuestRequests, guestRequestState, guestRequestRows, guestRequestPoll, guestRequestTarget,
  DEMO_ROOM_PREFIX, DEMO_OPS, DEMO_STUDENTS_MAX, DEMO_TTL_SECONDS, demoRoomFor, demoSeat, demoIdentity, isDemoIdentity,
  cleanName, cleanIdentity, cleanSlot, rosterLists, enrolledStudents, slotChoices, slotLabel, familyState, rosterKey, splitRosterKey, sgMonth, roomFor, nextEpoch, grantsFor, PERM_KINDS, PERM_SOURCES, cleanPerms, cleanClassPerms, permAllowed, sourcesFor, permOut, applyPermChange, cleanChatRules, applyChatChange, sealSecret, openSecret, roomService
};
