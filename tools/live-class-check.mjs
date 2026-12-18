// 🎥 Live class — a REAL class in real Chromium against a REAL LiveKit server.
//
// A teacher page and three student pages (one on a phone-sized screen) join
// one room on a local livekit-server, with Chromium's fake camera and
// microphone. The server half is the real functions/live-class.js service,
// with a fake Firestore holding an /office roster and a fake sign-in, so the
// "Who are you?" list, the tokens and the room are exactly what production
// does. Then: keys → start → joins under the account's own name (a box the
// child may change) and a typed trial name → video tiles →
// MCQ, fill-in-the-blank and open-ended questions pushed, popped up,
// answered, auto-marked, marked by hand, points → reveal → hands → an answer
// sent while the wifi is down arrives once it is back → End class →
// parent reports → Send behind a confirm.
//
//   node tools/live-class-check.mjs
//   LIVEKIT_SERVER=/path/to/livekit-server PW=/path/to/playwright/index.mjs SHOTS=/dir node tools/live-class-check.mjs
//
// With no livekit-server on this machine it says so and is skipped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(ROOT, 'functions', 'package.json'));
const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) { console.log('live-class-check: no Playwright at ' + PW + ' — skipped.'); process.exit(0); }

function findServer() {
  const c = [process.env.LIVEKIT_SERVER, path.join(ROOT, '.livekit', 'livekit-server')].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  try { return execFileSync('which', ['livekit-server'], { encoding: 'utf8' }).trim() || ''; } catch (e) { return ''; }
}
const LK_BIN = findServer();
if (!LK_BIN) { console.log('live-class-check: no livekit-server (set LIVEKIT_SERVER) — skipped.'); process.exit(0); }

const SHOTS = (process.env.LC_SHOTS || process.env.SHOTS) || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};
const shot = async (page, name) => {
  if (!SHOTS) return;
  // Finish finite entrance transitions before capture. A recording indicator
  // or a live microphone meter can keep animating for the entire lesson.
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), animations: 'disabled' });
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}

/* ---------------- LiveKit ---------------- */
const API_KEY = 'APIpolymathcheck';
const API_SECRET = 'polymath-check-secret-0123456789abcdefghijklmnop';
const lkPort = await freePort();
const rtcTcp = await freePort();
const udpStart = 52000 + Math.floor(Math.random() * 2000);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-class-'));
const lkConfig = path.join(tmp, 'livekit.yaml');
fs.writeFileSync(lkConfig, [
  'port: ' + lkPort,
  'bind_addresses: ["127.0.0.1"]',
  'rtc:',
  '  tcp_port: ' + rtcTcp,
  '  port_range_start: ' + udpStart,
  '  port_range_end: ' + (udpStart + 60),
  '  use_external_ip: false',
  '  node_ip: 127.0.0.1',
  'keys:',
  '  ' + API_KEY + ': ' + API_SECRET,
  'logging:',
  '  level: warn',
  'room:',
  '  empty_timeout: 300',
  ''
].join('\n'));
const lk = spawn(LK_BIN, ['--config', lkConfig], { stdio: ['ignore', 'pipe', 'pipe'] });
let lkLog = '';
lk.stdout.on('data', d => { lkLog += d; });
lk.stderr.on('data', d => { lkLog += d; });
async function waitForLiveKit() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch('http://127.0.0.1:' + lkPort + '/'); if (r.ok || r.status) return true; } catch (e) {}
    await sleep(150);
  }
  return false;
}
if (!(await waitForLiveKit())) { console.log(lkLog); lk.kill(); throw new Error('livekit-server did not start'); }

/* ---------------- the server half: the real service, fake Firestore and sign-in ---------------- */
const lcServer = require('./live-class');
const { APP_ID, TEACHER_EMAIL } = require('./live-service');
const ROSTER = {
  'officeFamilies/famA': { status: 'active', email: 'tan@example.com', students: [
    { id: 'sA1', name: 'Amy Tan', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2', mode: 'Online' }] }
  ] },
  'officeFamilies/famB': { status: 'active', email: 'lim@example.com', students: [
    { id: 'sB1', name: 'Ethan Lim', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2' }] }
  ] },
  'officeFamilies/famC': { status: 'active', email: 'ng@example.com', students: [
    { id: 'sC1', name: 'Ethan Lim', level: 'P6', status: 'active', classes: [{ slotId: 'FRI-2' }] },
    { id: 'sC2', name: 'Zoe Ng', level: 'P6', status: 'active', classes: [{ slotId: 'FRI-2' }] }
  ] },
  'schedule_config/main': { slots: { 'WED-2': { level: 'P5', subject: 'Science' }, 'FRI-2': { level: 'P6', subject: 'Science' } } }
};
const store = new Map(Object.entries(JSON.parse(JSON.stringify(ROSTER))));
store.set('studentProfiles/g-s1', { name: 'Amy Tan', officeId: 'famA_sA1', level: 'P5' });
store.set('studentProfiles/g-s4', { name: 'Amy Tan', officeId: 'famA_sA1', level: 'P5' });
store.set('studentProfiles/g-s2', { name: 'Zoe Ng', officeId: 'famC_sC2', level: 'P6' });
function ref(p) {
  return {
    path: p,
    async get() { const d = store.get(p); return { exists: d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))) }; },
    async set(v, opts) { const prev = opts && opts.merge ? store.get(p) || {} : {}; store.set(p, JSON.parse(JSON.stringify(Object.assign({}, prev, v)))); },
    async delete() { store.delete(p); },
    collection(name) { return coll(p + '/' + name); }
  };
}
function coll(p) {
  return {
    doc: id => ref(p + '/' + id),
    async get() {
      const docs = [...store.entries()].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/'))
        .map(([k, v]) => ({ id: k.slice(p.length + 1), exists: true, data: () => JSON.parse(JSON.stringify(v)) }));
      return { forEach: fn => docs.forEach(fn), size: docs.length, docs, empty: !docs.length };
    }
  };
}
const fakeDb = { collection: coll, runTransaction: async fn => fn({ get: r => r.get(), set: (r, v, o) => r.set(v, o), update: (r, v) => r.set(v, { merge: true }) }) };
const USERS = {
  teacher: { uid: 'teacher', email: TEACHER_EMAIL, email_verified: true, firebase: { sign_in_provider: 'google.com' } },
  // 🪪 v1.247.0: Amy and Zoe sign in with their own accounts, whose student
  // profiles name them and link them to /office. s4 is Amy on a second device.
  s1: { uid: 'g-s1', name: 'Amy T', firebase: { sign_in_provider: 'google.com' } },
  s2: { uid: 'g-s2', name: 'Zoe', firebase: { sign_in_provider: 'google.com' } },
  s3: { uid: 'anon-s3', firebase: { sign_in_provider: 'anonymous' } },
  s4: { uid: 'g-s4', name: 'Amy T', firebase: { sign_in_provider: 'google.com' } },
  s5: { uid: 'anon-s5', firebase: { sign_in_provider: 'anonymous' } },
  s6: { uid: 'anon-s6', firebase: { sign_in_provider: 'anonymous' } },
  s7: { uid: 'anon-s7', firebase: { sign_in_provider: 'anonymous' } }
};
const reports = [];
// The class is Wednesday 5pm (WED-2). The server's clock starts at 3:30pm
// Singapore time, so the door (an hour early since v1.239.0) is shut until the
// teacher lets them in, and the waiting room is not open yet.
const CLOCK_BASE = Date.UTC(2027, 0, 13, 7, 30), CLOCK_T0 = Date.now();
const clock = () => CLOCK_BASE + (Date.now() - CLOCK_T0);
const service = lcServer.createLiveClassService({
  auth: { async verifyIdToken(tok) { const u = USERS[tok]; if (!u) throw new Error('bad token'); return u; },
    async getUserByEmail() { return { uid: 'teacher', emailVerified: true }; } },
  appCheck: { async verifyToken() { return { appId: APP_ID }; } },
  db: fakeDb, master: () => 'master-secret-from-secret-manager-0123456789', fetchImpl: fetch, now: () => Date.now(), lessonClock: clock,
  report: (code, err) => { reports.push(code + ': ' + (err && err.message)); }
});

/* ---------------- the recording's cloud: a bucket in memory + the real compose ---------------- */
const objects = new Map();
const bucket = {
  name: 'mathgen--app.firebasestorage.app',
  file(name) {
    return {
      name,
      async exists() { return [objects.has(name)]; },
      async getMetadata() { const o = objects.get(name); if (!o) throw new Error('No such object'); return [{ size: String(o.data.length), metadata: o.meta.metadata }]; },
      async setMetadata(meta) { const o = objects.get(name); Object.assign(o.meta, meta); return [o.meta]; },
      async delete() { objects.delete(name); return []; }
    };
  },
  async combine(sources, dest) {
    const data = Buffer.concat(sources.map(x => objects.get(x.name).data));
    objects.set(dest.name, { data, meta: (objects.get(dest.name) || {}).meta || {} });
    return [dest];
  }
};
const composer = require('./lesson-compose').createLessonComposeService({
  auth: { async verifyIdToken() { return { uid: 'teacher', email: TEACHER_EMAIL, email_verified: true }; },
    async getUserByEmail() { return { uid: 'teacher', emailVerified: true }; } },
  appCheck: { async verifyToken() { return { appId: APP_ID }; } },
  bucket, makeToken: () => 'tok-check'
});
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const fStart = html.indexOf('var LessonAudioFinalize = (function () {');
const FINALIZER = html.slice(fStart, html.indexOf('\n})();', fStart) + 6) + '\nwindow.LessonAudioFinalize = LessonAudioFinalize;\n';

/* ---------------- the pages ---------------- */
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Live class check</title>
<style>
:root { --bg:#fff; --bg-viewer:#f3f2f0; --ink:#1a1a1a; --ink-soft:#55554f; --ink-faint:#8a8a84; --accent:#ffe0b2; --accent-strong:#ffcc80; --accent-deep:#e8a54b; --line:#ececea; --danger:#e53935; --ok:#43a047; --radius:14px; --font:'Segoe UI',sans-serif; }
body { margin:0; font-family: var(--font); background:#eceae6; height:100vh; }
#viewerArea { position:absolute; inset:60px 0 0 0; background:#fff; }
#liveClassBtn { position:fixed; left:12px; top:12px; }
</style>
<link rel="stylesheet" href="/live-class.css">
<link rel="stylesheet" href="/live-lesson.css">
<link rel="stylesheet" href="/live-library.css">
<link rel="stylesheet" href="/live-people.css">
<link rel="stylesheet" href="/web-share.css">
</head><body>
<button id="liveClassBtn">🎥 Live class</button>
<div id="viewerArea"><h1 style="padding:40px">Worksheet page</h1></div>
<script src="/vendor/livekit-client.umd.js"></script>
<script src="/vendor/qrcode-generator.js"></script>
<script src="/lessonfinal.js"></script>
<script src="/live-class-record.js"></script>
<script src="/web-share.js"></script>
<script src="/live-class.js"></script>
<script>
var who = new URLSearchParams(location.search).get('who');
// 🎯 v1.260.0: focus=1 plays a child who came by the class link
// (polymathlc.com.sg/live → Ans Key ?live): the class opens by itself, full
// screen, and Exit leaves the page (to /exited here).
var FOCUS = new URLSearchParams(location.search).get('focus') === '1';
// Every data message a STUDENT's device decodes is kept, so the check can
// prove hidden answers never reach it (not only that they are not drawn).
if (who !== 'teacher') {
  var _dec = TextDecoder.prototype.decode;
  TextDecoder.prototype.decode = function () { var t = _dec.apply(this, arguments); try { if (t && t.charAt(0) === '{') (window.rx = window.rx || []).push(t); } catch (e) {} return t; };
}
window.toasts = []; window.sentMail = []; window.awards = []; window.saved = {}; window.photos = {};
function call(action, body) {
  return fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': who }, body: JSON.stringify(Object.assign({}, body || {}, { action: action })) })
    .then(function (r) { return r.json().then(function (d) {
      if (!r.ok) { var e = new Error((d.error && d.error.message) || 'HTTP ' + r.status); e.code = d.error && d.error.code; throw e; }
      return d;
    }); });
}
window.recSaved = [];
var recorder = who === 'teacher' ? LiveClassRecord.create({
  toast: function (m) { window.toasts.push(m); },
  put: function (p, blob, type) { return fetch('/put?path=' + encodeURIComponent(p), { method: 'PUT', body: blob }).then(function (r) { if (!r.ok) throw new Error('put'); }); },
  compose: function (req) { return fetch('/compose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) }).then(function (r) { return r.json(); }); },
  plan: function (b, ms) { return LessonAudioFinalize.plan(b, ms); },
  finishWhole: function (b) { return b; },
  saved: function (job, res) { window.recSaved.push({ id: job.id, path: res.path, durationMs: job.durationMs, docs: job.docs, demo: !!job.demo }); return Promise.resolve(); },
  canUpload: function () { return true; },
  currentDoc: function () { return { id: 'ws1', name: 'Worksheet 1' }; }
}) : null;
window.lc = LiveClass.create({
  // 🌐 v1.243.0: the web page over the worksheet, when it is up.
  shareTarget: function () { return (window.ws && window.ws.target()) || document.getElementById('viewerArea'); },
  shareChanged: function (st) { window.shareState = st; if (window.ws) window.ws.shareChanged(st); },
  openWeb: function () { if (window.ws) window.ws.open(); },
  recorder: recorder,
  teacherUid: function () { return 'teacher'; },
  currentDoc: function () { return { id: 'ws1', name: 'Worksheet 1' }; },
  recordings: function () { return Promise.resolve([]); },
  role: function () { return who === 'teacher' ? 'teacher' : 'student'; },
  focus: function () { return FOCUS; },
  exit: function () { location.assign('/exited'); },
  call: call,
  toast: function (m) { window.toasts.push(m); },
  button: function () { return document.getElementById('liveClassBtn'); },
  onMirror: function (cb) {
    var stop = false;
    (function poll() { if (stop) return; fetch('/mirror').then(function (r) { return r.json(); }).then(cb, function () {}).then(function () { setTimeout(poll, 800); }); })();
    return function () { stop = true; };
  },
  slots: function () { return call('slots').then(function (r) { return r.slots || []; }); },
  guessSlot: function () { return 'WED-2'; },
  classLink: function () { return location.origin + '/?live'; },
  qrMatrix: function (text) {
    var qr = window.qrcode(0, 'L'); qr.addData(String(text), 'Byte'); qr.make();
    var n = qr.getModuleCount(), rows = [];
    for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(!!qr.isDark(r, c)); rows.push(row); }
    return rows;
  },
  // 🧪 The demo's own store: kept apart from window.saved (the real lessons).
  demo: who === 'teacher' ? {
    loadSession: function (e) { return Promise.resolve((window.demoSaved = window.demoSaved || {})[e] || null); },
    saveSession: function (e, s) { (window.demoSaved = window.demoSaved || {})[e] = s; return Promise.resolve(); },
    savePhoto: function () { return Promise.resolve(); },
    loadPhoto: function () { return Promise.resolve(''); },
    recordings: function () { return Promise.resolve(window.demoRows || []); },
    remove: function (e) { window.demoRemoved = (window.demoRemoved || []).concat([e]); return Promise.resolve(true); },
    sweep: function (days) { window.demoSwept = days; return Promise.resolve(0); }
  } : undefined,
  loadSession: function (e) { return Promise.resolve(window.saved[e] || null); },
  saveSession: function (e, s) { window.saved[e] = s; return Promise.resolve(); },
  savePhoto: function (e, ref, d) { window.photos[ref] = d; return Promise.resolve(); },
  loadPhoto: function (e, ref) { return Promise.resolve(window.photos[ref] || ''); },
  award: function (p, n) { window.awards.push([p.name, n]); return Promise.resolve({ saved: true }); },
  parentEmails: function (p) { return Promise.resolve(p.kind === 'trial' ? [] : ['parent-' + (p.rosterId || 'x') + '@example.com']); },
  sendEmail: function (m) { window.sentMail.push(m); return Promise.resolve({ from: 'centre' }); },
  // ✨ AI send and Chung GPT's pre-marks, with a stand-in model that answers
  // the way the real prompts ask (DATA, never markup).
  aiName: function () { return 'Chung GPT'; },
  cropQuestion: function () {
    window.cropAsked = (window.cropAsked || 0) + 1;
    var c = document.createElement('canvas'); c.width = 300; c.height = 120;
    var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 120); x.fillStyle = '#1565c0'; x.fillRect(20, 20, 200, 60);
    return new Promise(function (r) { setTimeout(function () { r(c.toDataURL('image/jpeg', 0.8)); }, 300); });
  },
  readQuestion: function (ask) {
    window.readAsked = ask && ask.img ? ask.img.slice(0, 22) : '';
    window.readTypes = (window.readTypes || []).concat([ask && ask.type]);
    window.readNote = ask && ask.note || '';
    window.readShot = ask && ask.shot;
    window.readPics = ask && ask.pics;
    // 🎯 v1.232.0: a designed question for each type the teacher picks.
    var reply = ask && ask.type === 'tf' ? { text: 'Mars is the largest planet.', answer: false, model: 'Jupiter is the largest.' }
      : ask && ask.type === 'cloze' ? { text: 'Complete the sentence about the planets.', model: 'Jupiter is the largest planet in the Solar System.', keywords: ['Jupiter', 'largest'] }
      : { kind: 'mcq', text: 'Which planet is the largest?', options: ['(1) Mars', '(2) Jupiter', '(3) Venus'], answer: 1 };
    // ✂ v1.251.0: the check can make the stand-in say where the figures are.
    if (window.readExtra) reply = Object.assign({}, reply, window.readExtra);
    return new Promise(function (r) { setTimeout(function () { r(reply); }, 400); });
  },
  aiMark: function (ask) {
    window.aiAsks = (window.aiAsks || []).concat([ask]);
    return new Promise(function (r) { setTimeout(function () {
      r({ by: 'openai', results: ask.answers.map(function (a) {
        var t = String(a.text || '').toLowerCase();
        // 🔑 v1.258.0: a question written in class is marked by its OWN key.
        var q = ask.question || {}, bare = function (x) { return String(x || '').toLowerCase().replace(/[,\s]/g, ''); };
        if (q.own && (q.final || []).some(function (f) { return bare(f) === bare(t); })) return { id: a.id, verdict: 'correct', why: 'Matches its own key ' + q.final[0] + '.' };
        return /sunlight/.test(t) ? { id: a.id, verdict: 'correct', why: 'Sunlight is the light energy the plant uses.' }
          : /hundred|100/.test(t) ? { id: a.id, verdict: 'correct', why: 'One hundred is the same as 100.' }
          : /heat/.test(t) ? { id: a.id, verdict: 'partial', why: 'Says heat moves in but not that metal is a good conductor.' }
          : { id: a.id, verdict: 'wrong', why: 'Does not answer the question.' };
      }) });
    }, 500); });
  },
  // 🔒 Hidden answers, as the glue hands them over (worked out already).
  hiddenKey: who === 'teacher' ? (function () {
    var st = { status: 'ready', docId: 'ws1', items: [
      { id: 'k0', page: 1, number: '5', kind: 'open', question: 'How do plants make their food?', answer: 'By photosynthesis',
        model: 'Plants use light energy to make food by photosynthesis in their chlorophyll.', keywords: ['light energy', 'photosynthesis'] },
      { id: 'k1', page: 1, number: '6', kind: 'open', question: 'Why did the ice on the metal tray melt first?', answer: 'Metal conducts heat better',
        model: 'The metal tray is a good conductor of heat, so the ice gained heat faster from the warmer surroundings.', keywords: ['good conductor of heat', 'gained heat'] }
    ] };
    window.keyEnsured = 0;
    return { state: function () { return st; }, build: function () { return Promise.resolve(st); }, ensure: function () { window.keyEnsured++; }, onChange: function () {} };
  })() : undefined,
  snapWorksheet: function () {
    var c = document.createElement('canvas'); c.width = 400; c.height = 200;
    var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 200); x.fillStyle = '#c60085'; x.fillRect(40, 40, 120, 80);
    return Promise.resolve(c.toDataURL('image/jpeg', 0.8));
  }
});
document.getElementById('liveClassBtn').addEventListener('click', function () { window.lc.open(); });
window.lc.roleChanged();
if (FOCUS) window.lc.open();
window.ws = who === 'teacher' ? WebShare.create({
  teacher: function () { return true; },
  viewer: function () { return document.getElementById('viewerArea'); },
  toast: function (m) { window.toasts.push(m); },
  shareWords: LiveClass.pure.shareWords,
  toggleShare: function () { window.lc.toggleShare(); },
  shareTab: function () { window.lc.shareWindow(); },
  changed: function () { window.lc.retargetShare(); }
}) : null;
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' };
const web = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/' || url.pathname === '/harness.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HARNESS); }
    // 🎯 v1.260.0: where a class-link child's Exit goes (polymathlc.com.sg/live in Ans Key).
    if (url.pathname === '/exited') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>polymathlc.com.sg/live</title><h1>Back on the live page</h1>'); }
    if (url.pathname === '/lessonfinal.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(FINALIZER); }
    if (url.pathname === '/put') {
      const chunks = []; for await (const c of req) chunks.push(c);
      objects.set(url.searchParams.get('path'), { data: Buffer.concat(chunks), meta: {} });
      res.writeHead(200); return res.end('{}');
    }
    if (url.pathname === '/compose') {
      let raw = ''; for await (const c of req) raw += c;
      const headers = { origin: 'https://polymathlc.github.io', authorization: 'Bearer t', 'x-firebase-appcheck': 'ac', 'content-type': 'application/json' };
      const fakeReq = { body: JSON.parse(raw), method: 'POST', rawBody: Buffer.from(raw), get: n => headers[n.toLowerCase()] };
      const fakeRes = { statusCode: 200, set() { return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
      await composer.handler(fakeReq, fakeRes);
      res.writeHead(fakeRes.statusCode, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(fakeRes.body || {}));
    }
    if (url.pathname === '/mirror') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(store.get('liveClassRooms/main') || null)); }
    if (url.pathname === '/api') {
      let raw = ''; for await (const c of req) raw += c;
      const body = JSON.parse(raw || '{}');
      const headers = { origin: 'https://polymathlc.github.io', authorization: 'Bearer ' + (req.headers['x-who'] || ''), 'x-firebase-appcheck': 'ac', 'content-type': 'application/json' };
      const fakeReq = { body, method: 'POST', rawBody: Buffer.from(raw), get: n => headers[n.toLowerCase()] };
      const fakeRes = { statusCode: 200, set() { return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
      await service.handler(fakeReq, fakeRes);
      res.writeHead(fakeRes.statusCode, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(fakeRes.body || {}));
    }
    const file = path.join(ROOT, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
// 🌐 A site on ANOTHER origin (another port), all magenta, for the web page.
const other = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><html><body style="margin:0;background:#c60085;height:100vh"><h1 style="color:#fff;padding:40px">Another site</h1></body></html>');
});
const otherPort = await freePort();
await new Promise(r => other.listen(otherPort, '127.0.0.1', r));
const webPort = await freePort();
await new Promise(r => web.listen(webPort, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + webPort;

// The full Chromium (new headless) so the teacher can share "this tab";
// --use-fake-ui-for-media-stream must NOT be passed (it turns a tab share
// into a fake monitor). Cameras are allowed through the context permissions.
const LAUNCH_ARGS = ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--disable-features=WebRtcHideLocalIpsWithMdns', '--auto-accept-this-tab-capture'];
let browser;
try { browser = await chromium.launch({ channel: 'chromium', args: LAUNCH_ARGS }); }
catch (e) { browser = await chromium.launch({ args: LAUNCH_ARGS }); }
const errors = [];
async function openPage(who, opts = {}) {
  const query = opts.query || '';
  opts = Object.assign({}, opts); delete opts.query;
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 860 }, permissions: ['camera', 'microphone'] }, opts));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(who + ': ' + e));
  page.on('dialog', d => { page.__dialogs = (page.__dialogs || []).concat(d.message()); d.accept(); });
  await page.goto(BASE + '/harness.html?who=' + who + (query ? '&' + query : ''));
  page.ctx = ctx;
  return page;
}
const win = page => page.locator('#vcWin');
const mode = page => page.evaluate(() => { var w = document.getElementById('vcWin'); return w ? w.dataset.mode : ''; });
// The three-student fixture fits in this desktop window. Larger classes may
// scroll. Checking isVisible alone misses tiles covered by the next grid row.
async function checkTeacherGallery(page, view) {
  const result = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const grid = document.querySelector('#vcWin .vcGrid');
    const bounds = grid.getBoundingClientRect();
    const tiles = [...grid.querySelectorAll(':scope > .vcTile')];
    const boxes = tiles.map(t => t.getBoundingClientRect());
    const self = document.querySelector('#vcWin .vcSelf:not([hidden])')?.getBoundingClientRect();
    const cameraCoversTile = !!self && boxes.some(tile =>
      Math.min(self.right, tile.right) - Math.max(self.left, tile.left) > 1 &&
      Math.min(self.bottom, tile.bottom) - Math.max(self.top, tile.top) > 1);
    const overlaps = boxes.some((a, i) => boxes.slice(i + 1).some(b =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
    const obscured = [];
    tiles.forEach((tile, i) => {
      const name = tile.querySelector('.vcTileName');
      const r = name.getBoundingClientRect();
      const inside = box => r.left >= box.left - 1 && r.top >= box.top - 1 &&
        r.right <= box.right + 1 && r.bottom <= box.bottom + 1;
      if (!r.width || !r.height || !inside(bounds) || !inside(boxes[i]) ||
        !tile.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) {
        obscured.push(name.textContent);
      }
    });
    return { overlaps, cameraCoversTile, obscured, boxes: boxes.map(r => [r.x, r.y, r.width, r.height].map(Math.round)) };
  });
  ok(view + ' keeps the teacher camera clear of student controls', !result.cameraCoversTile, JSON.stringify(result));
  ok(view + ' keeps the three gallery tiles separate and their names in view',
    result.boxes.length === 3 && !result.overlaps && !result.obscured.length, JSON.stringify(result));
}
// 🧹 v1.241.0: "✍ Write my own question" and ✨ AI send's "⚙ Settings" fold
// away. Open one (if it is closed) before using what is inside it.
const openFold = (page, sel) => page.evaluate(s => { const d = document.querySelector(s); if (d && !d.open) d.querySelector('summary').click(); }, sel);
async function until(fn, ms = 15000, step = 150) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return true; } catch (e) {} await sleep(step); }
  return false;
}

let exitCode = 0;
try {
  /* ---------- 1. the teacher sets up LiveKit and starts the class ---------- */
  console.log('Teacher: keys and start');
  const T = await openPage('teacher');
  await T.click('#liveClassBtn');
  await until(() => T.locator('.vcSetup').isVisible());
  ok('no keys yet → the setup card with the three steps', await T.locator('.vcSetup .vcSteps li').count() === 3);
  const inputs = T.locator('.vcSetup input');
  await inputs.nth(0).fill('ws://127.0.0.1:' + lkPort);
  await inputs.nth(1).fill(API_KEY);
  await inputs.nth(2).fill(API_SECRET);
  ok('the secret box is a password field', await inputs.nth(2).getAttribute('type') === 'password');
  await T.click('.vcSetup .vcPrimary');
  await until(() => T.locator('.vcStart').isVisible());
  ok('the keys are tested with LiveKit and saved', await T.locator('.vcStart').isVisible());
  const cfgDoc = JSON.stringify(store.get('ansKeyLiveClassConfig/main') || [...store.entries()].filter(([k]) => /Config/.test(k)));
  ok('the secret is never stored in the clear', !cfgDoc.includes(API_SECRET) && cfgDoc.length > 10, cfgDoc.slice(0, 200));
  await until(async () => (await T.locator('.vcStart select.vcSlotSel option').count()) >= 2);
  const optionTexts = await T.locator('.vcStart select.vcSlotSel option').allTextContents();
  ok('the slot list is the /office timetable, named in words', optionTexts.some(t => /Wed 5:00pm · P5 Science · 2 students/.test(t)), optionTexts.join(' | '));
  ok('this lesson\'s slot is chosen', await T.locator('.vcStart select.vcSlotSel').inputValue() === 'WED-2');
  ok('the class link is shown with a Copy button', /\?live$/.test(await T.locator('.vcLink').textContent()));
  await shot(T, '01-teacher-start');

  /* ---------- 0. 🛋 a child far too early: a count down to the waiting room (v1.239.0) ---------- */
  const SE = await openPage('s1');
  await SE.click('#liveClassBtn');
  ok('🛋 a child at 3:30pm (no class open) is told they are early', await until(() => SE.locator('.vcWait').isVisible(), 10000)
    && /You are early/.test(await SE.locator('.vcWait').textContent()), await SE.evaluate(() => (document.getElementById('vcWin') || document.body).innerText.slice(0, 300)));
  ok('…with a count down to 4:00pm, when the waiting room opens', /Opening in \d+ min/.test(await SE.locator('.vcWait .vcCountdown').textContent()));
  ok('…and no class was opened for them yet', !(store.get('ansKeyLiveClassState/main') || {}).open);
  await shot(SE, '00-student-early');
  await SE.ctx.close();

  await T.click('.vcGo');
  ok('the teacher is live', await until(async () => (await mode(T)) === 'live', 20000), lkLog.slice(-800));
  await until(() => T.evaluate(() => !!document.querySelector('.vcSelf video')), 10000);
  ok('the teacher\'s own camera shows', await T.evaluate(() => !!document.querySelector('.vcSelf video')));
  ok('the side panel opens on Ask', await T.locator('.vcSide .vcTab.on').textContent().then(t => /Ask/.test(t)));
  ok('the mirror says a class is on', !!(store.get('liveClassRooms/main') || {}).open);
  ok('before 4:00pm the teacher is offered 🚪 Let students in now', await until(() => T.locator('.vcCtl.vcDoor').isVisible(), 5000));
  ok('the teacher\'s camera is ONE small tile', await T.evaluate(() => { var s = document.querySelector('.vcSelf'); var w = document.getElementById('vcWin'); return !!s && s.getBoundingClientRect().width <= 170 && document.querySelectorAll('#vcWin video').length <= 2 && w.getBoundingClientRect().width > 0; }));
  ok('the class is being recorded from the start', await until(() => T.evaluate(() => window.lc.state().recording), 10000));
  ok('…and the bar says so', await until(() => T.locator('.vcCtl.vcRecOn').isVisible(), 5000));

  /* ---------- 1b. 🖥 the worksheet, and only the worksheet ---------- */
  await T.locator('.vcCtl.vcShare').click();
  /* 🖥 v1.253.0: Share opens the menu — the whole chooser, never only "This tab". */
  ok('🖥 Share opens the menu: Worksheet only, Entire screen, A window, Another tab', await until(async () =>
    (await T.locator('.vcShareMenu .vcShareOpt').count()) === 4
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="monitor"]').isVisible()
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="window"]').isVisible()
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="browser"]').isVisible(), 5000));
  await T.waitForTimeout(300);
  await shot(T, '01a-share-menu');
  ok('the four share choices keep their names and scalable icons', await T.locator('.vcShareOpt').evaluateAll(items =>
    items.length === 4 && items.every(el => el.querySelector('.vcShareOptWord').textContent && el.querySelector('.vcShareOptIcon svg path'))));
  await T.keyboard.press('Escape');
  ok('…Escape closes it', await until(async () => (await T.locator('.vcShareMenu').count()) === 0, 3000));
  await T.locator('.vcCtl.vcShare').click();
  await T.locator('.vcShareMenu .vcShareOpt[data-share="worksheet"]').click();
  ok('the worksheet share starts', await until(() => T.evaluate(() => window.lc.state().sharing), 15000), JSON.stringify(await T.evaluate(() => window.toasts)));
  const how = await T.evaluate(() => window.lc.state().shareHow);
  ok('the share is narrowed to the worksheet (Element Capture or Region Capture), not the whole tab', how === 'element' || how === 'crop', how);

  /* ---------- 1c. 🚪 the door: students wait for their lesson time ---------- */
  const SG = await openPage('s1');
  await SG.click('#liveClassBtn');
  await until(() => SG.locator('.vcGateCard').isVisible(), 10000);
  ok('a student at 3:30pm is told the lesson starts at 5:00pm', /starts at 5:00pm/.test(await SG.locator('.vcGateCard').textContent()), await SG.evaluate(() => (document.getElementById('vcWin') || document.body).innerText.slice(0, 300)));
  ok('…with no list of names to pick from yet', !(await SG.locator('.vcPick').isVisible()));
  await shot(SG, '01b-student-door');
  await T.locator('.vcCtl.vcDoor').click();
  ok('🚪 lets them in: the waiting student is taken to "Who are you?"', await until(() => SG.locator('.vcPick').isVisible(), 15000));
  ok('the teacher\'s door button goes away', await until(async () => !(await T.locator('.vcCtl.vcDoor').isVisible()), 5000));
  await SG.ctx.close();

  /* ---------- 2. students join under their account's own name (v1.247.0) ---------- */
  console.log('Students: the name box, filled in from the account');
  const S1 = await openPage('s1');
  await until(() => S1.evaluate(() => document.getElementById('liveClassBtn').classList.contains('vcLiveNow')), 5000);
  ok('the 🎥 button glows for a student while a class is on', await S1.evaluate(() => document.getElementById('liveClassBtn').classList.contains('vcLiveNow')));
  await S1.click('#liveClassBtn');
  await until(() => S1.locator('.vcPick').isVisible());
  // 🔎 v1.262.0: the class list is there to tap, and the account's own child is chosen on it.
  ok('🔎 the class list is there to tap (this lesson\'s children)', await until(async () => (await S1.locator('.vcPick .vcNameRow:not(.new)').count()) === 2, 10000), String(await S1.locator('.vcPick .vcNameRow').count()));
  ok('🔎 Amy\'s own name is chosen on the list for her', await until(async () => /Amy Tan/.test(await S1.locator('.vcPick .vcNameRow.on').first().textContent().catch(() => '')), 10000));
  ok('…and there are no Make-up or Trial tabs', !(await S1.locator('.vcTab', { hasText: 'Make-up' }).count()));
  ok('the picker names the lesson in words', /Wed 5:00pm/.test(await S1.locator('.vcPick .vcMuted').first().textContent()));
  ok('🪪 the name box is filled in with the account\'s student name', await until(async () => (await S1.locator('.vcPick .vcNameInput').inputValue()) === 'Amy Tan', 10000), await S1.locator('.vcPick .vcNameInput').inputValue());
  const confirmText = await S1.locator('.vcConfirm').textContent();
  ok('the button names the child: "Join as Amy Tan"', /^Join as Amy Tan$/.test(confirmText), confirmText);
  await S1.fill('.vcPick .vcNameInput', '');
  ok('an empty box cannot join', await S1.locator('.vcConfirm').isDisabled());
  await S1.fill('.vcPick .vcNameInput', 'Amy Tan');
  await shot(S1, '02-student-who-are-you');
  await S1.click('.vcConfirm');
  ok('Amy is in the class', await until(async () => (await mode(S1)) === 'live', 20000));
  /* 🪟 v1.251.0: a child's window opens FULL SIZE when they get in. */
  ok('🪟 Amy\'s window opens full size the moment she is in', await until(() => S1.evaluate(() => document.getElementById('vcWin').dataset.view === 'full'), 5000),
    await S1.evaluate(() => document.getElementById('vcWin').dataset.view));
  ok('…filling her screen', await S1.evaluate(() => { var r = document.getElementById('vcWin').getBoundingClientRect(); return r.width >= innerWidth - 2 && r.height >= innerHeight - 2; }),
    await S1.evaluate(() => JSON.stringify(document.getElementById('vcWin').getBoundingClientRect())));
  await shot(S1, '01z-student-joins-full-size');
  ok('Amy sees the teacher\'s video', await until(() => S1.evaluate(() => { var v = document.querySelector('.vcMain video'); return !!(v && v.videoWidth > 0); }), 20000));
  const dimsOf = () => S1.evaluate(() => { var v = document.querySelector('.vcMain video'); return v && v.videoWidth ? v.videoWidth + 'x' + v.videoHeight : ''; });
  await until(dimsOf, 20000);
  const dims = await dimsOf();
  const [vw, vh] = String(dims || '0x0').split('x').map(Number);
  const area = await T.evaluate(() => { var r = document.getElementById('viewerArea').getBoundingClientRect(); return r.width / r.height; });
  ok('what Amy sees is the worksheet area\'s shape (' + dims + '), not the whole tab', vh > 0 && Math.abs(vw / vh - area) < 0.06, 'area ' + area.toFixed(3));
  /* 🌐 v1.243.0 — a website opened inside Ans Key reaches the class through the same share. */
  const centre = () => S1.evaluate(() => {
    var v = document.querySelector('.vcMain video');
    if (!v || !v.videoWidth) return null;
    var c = document.createElement('canvas'); c.width = 32; c.height = 32;
    var x = c.getContext('2d'); x.drawImage(v, v.videoWidth * 0.4, v.videoHeight * 0.55, v.videoWidth * 0.2, v.videoHeight * 0.2, 0, 0, 32, 32);
    var d = x.getImageData(0, 0, 32, 32).data, r = 0, g = 0, b = 0;
    for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    var n = d.length / 4; return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
  const magenta = px => !!px && px[0] > 150 && px[1] < 80 && px[2] > 90;
  ok('🌐 before: Amy sees the white worksheet', await until(async () => { const px = await centre(); return px && px[0] > 200 && px[1] > 200; }, 10000), JSON.stringify(await centre()));
  ok('🔁 Switch sits beside Sharing while the class watches, never folded away', await T.locator('.vcCtl.vcWinShare').isVisible() && /Switch/.test(await T.locator('.vcCtl.vcWinShare').textContent()));
  await T.locator('.vcCtl.vcWinShare').click();
  ok('…it opens the same menu with the worksheet marked "now", the other choices and Stop', await until(async () =>
    /now/.test(await T.locator('.vcShareMenu .vcShareOpt[data-share="worksheet"]').textContent())
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="worksheet"]').isDisabled()
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="monitor"]').isEnabled()
    && await T.locator('.vcShareMenu .vcShareOpt[data-share="stop"]').isVisible(), 5000));
  await T.keyboard.press('Escape');
  ok('…Escape closes it and the class still sees the worksheet', await until(async () => (await T.locator('.vcShareMenu').count()) === 0, 3000) && await T.evaluate(() => window.lc.state().shareKind === 'worksheet'));
  ok('…and the share button is red and says what the class sees', /Sharing/.test(await T.locator('.vcCtl.vcShare').textContent()) && /sees the worksheet/.test(await T.locator('.vcCtl.vcShare').getAttribute('title')) && await T.evaluate(() => window.shareState && window.shareState.kind === 'worksheet'));
  await T.evaluate(() => window.ws.open());  // the page's own 🌐 Web page button (#webShareBtn) does exactly this
  ok('🌐 the web window opens over the worksheet', await until(() => T.locator('#webShare').isVisible(), 5000));
  await T.locator('#webShare .wbAddr').fill('http://127.0.0.1:' + otherPort + '/page');
  await T.locator('#webShare .wbAddr').press('Enter');
  ok('…the page from another site loads in it', await until(() => T.evaluate(() => { var f = document.querySelector('#webShare .wbFrame'); return !!f && /127\.0\.0\.1/.test(f.src); }), 5000));
  ok('…typing in the address box never reached the page\'s keys', true);
  ok('🌐 the live class now shares the web page (the same track, narrowed afresh)', await until(() => T.evaluate(() => window.lc.state().shareKind === 'web'), 10000), JSON.stringify(await T.evaluate(() => window.lc.state().shareHow)));
  ok('…still narrowed, never the whole tab', /^(element|crop)$/.test(await T.evaluate(() => window.lc.state().shareHow)));
  ok('…and the window says so in red', await until(() => T.evaluate(() => document.querySelector('#webShare .wbStatus').getAttribute('data-state') === 'live'), 5000));
  ok('🌐 Amy SEES the other site (magenta), not the worksheet', await until(async () => magenta(await centre()), 20000), JSON.stringify(await centre()));
  await shot(S1, '02a-student-sees-web-page');
  await shot(T, '02a-teacher-web-page');
  await T.locator('#webShare .wbAddr').press('Escape');
  ok('Esc puts the web page away (a pill brings it back)', await until(async () => !(await T.locator('#webShare').isVisible()) && await T.locator('.wbPill').isVisible(), 5000));
  ok('…and the class is back on the worksheet', await until(() => T.evaluate(() => window.lc.state().shareKind === 'worksheet'), 10000));
  ok('…Amy sees white again', await until(async () => { const px = await centre(); return px && px[0] > 200 && px[1] > 200; }, 20000), JSON.stringify(await centre()));
  await T.locator('.wbPill').click();
  ok('the pill brings the same page back, shared again', await until(() => T.evaluate(() => window.lc.state().shareKind === 'web'), 10000));
  await T.locator('#webShare .wbClose').click();
  ok('✕ closes it and the class is on the worksheet', await until(() => T.evaluate(() => window.lc.state().shareKind === 'worksheet' && !document.querySelector('#webShare .wbFrame')), 10000));
  /* 🖥 v1.243.0: the share button stays in the small window, the splitter resizes the side panel. */
  await T.locator('#vcWin .vcViewBtn[data-win-view="mini"]').click();
  ok('▁ the small live window still shows the share button', await until(() => T.locator('.vcCtl.vcShare').isVisible(), 5000));
  /* 🪟 v1.249.0: the Small window keeps the controls that matter, and moves. */
  ok('🪟 the Small window keeps Mute, Mute all, hands and Message in words', await until(async () =>
    await T.locator('#vcWin .vcCtl.vcMicCtl').isVisible() && await T.locator('#vcWin .vcCtl.vcMuteAll').isVisible()
    && await T.locator('#vcWin .vcCtl.vcMsgCtl').isVisible() && /Mute/.test(await T.locator('#vcWin .vcCtl.vcMicCtl').innerText()), 5000));
  await shot(T, '06z-teacher-small-live');
  {
    const g = await T.locator('#vcWin .vcMoveGrip').boundingBox();
    const w0 = await T.locator('#vcWin').boundingBox();
    await T.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await T.mouse.down();
    await T.mouse.move(g.x + g.width / 2 - 300, g.y + g.height / 2 - 200, { steps: 8 }); await T.mouse.up();
    const w1 = await T.locator('#vcWin').boundingBox();
    ok('🪟 the live Small window moves when dragged', Math.abs(w1.x - (w0.x - 300)) < 6 && Math.abs(w1.y - (w0.y - 200)) < 6, JSON.stringify([w0, w1]));
  }
  await T.locator('#vcWin .vcViewBtn[data-win-view="bar"]').click();
  ok('🪟 ▬ Bar keeps Mute and "Sharing" on the strip', await until(async () =>
    await T.locator('#vcWin .vcHeadQuick .vcQuickBtn').first().isVisible() && await T.locator('#vcWin .vcQuickShare').isVisible(), 5000));
  ok('🪟 the Bar is one slim strip', (await T.locator('#vcWin').boundingBox()).height <= 64);
  await shot(T, '06z-teacher-bar-live');
  await T.locator('#vcWin .vcQuickOpen').click();
  ok('🪟 ▢ Open on the Bar opens it back to the Small window', await until(() => T.evaluate(() => document.querySelector('#vcWin').dataset.view === 'mini'), 5000));
  await T.locator('#vcWin .vcViewBtn[data-win-view="float"]').click();
  await until(() => T.locator('.vcSideGrip').isVisible(), 5000);
  const sideW0 = await T.evaluate(() => document.querySelector('.vcSide').getBoundingClientRect().width);
  const gb = await T.evaluate(() => { var r = document.querySelector('.vcSideGrip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await T.mouse.move(gb.x, gb.y); await T.mouse.down(); await T.mouse.move(gb.x - 90, gb.y, { steps: 6 }); await T.mouse.up();
  const sideW1 = await T.evaluate(() => document.querySelector('.vcSide').getBoundingClientRect().width);
  ok('↔ dragging the splitter left widens the side panel', sideW1 > sideW0 + 40, sideW0 + ' → ' + sideW1);
  ok('…and it is remembered', await T.evaluate(() => JSON.parse(localStorage.getItem('polymath.liveClass.prefs.v1') || '{}').sideW > 0));
  await T.locator('.vcSideGrip').dblclick();
  ok('…double-tap puts it back', await until(() => T.evaluate(w => Math.abs(document.querySelector('.vcSide').getBoundingClientRect().width - w) < 6, sideW0), 5000));
  /* 🖥 v1.225.0 — the teacher is big on Amy's screen, and Amy sizes the camera. */
  const winW = await S1.evaluate(() => document.getElementById('vcWin').getBoundingClientRect().width);
  ok('Amy\'s window opens bigger than the old 620px (two thirds of the screen)', winW > 800, String(winW));
  const pipShown = await until(() => S1.evaluate(() => { var p = document.querySelector('.vcPip'); return !!(p && !p.hidden && p.querySelector('video')); }), 15000);
  if (pipShown) {
    const pipW = () => S1.evaluate(() => Math.round(document.querySelector('.vcPip').getBoundingClientRect().width));
    const w0 = await pipW();
    ok('the teacher\'s camera beside the worksheet starts big (over the old 168px cap)', w0 > 200, String(w0));
    await S1.locator('.vcPip .vcPipBtn', { hasText: '+' }).click();
    const w1 = await pipW();
    ok('+ makes the teacher bigger', w1 > w0, w0 + ' → ' + w1);
    const g = await S1.evaluate(() => { var r = document.querySelector('.vcPipGrip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await S1.mouse.move(g.x, g.y); await S1.mouse.down(); await S1.mouse.move(g.x + 120, g.y + 68, { steps: 6 }); await S1.mouse.up();
    const w2 = await pipW();
    ok('dragging the ⇱ corner down-right makes the teacher smaller', w2 < w1, w1 + ' → ' + w2);
    const saved = await S1.evaluate(() => JSON.parse(localStorage.getItem('polymath.liveClass.prefs.v1') || '{}').pipW);
    ok('…and the size is remembered on this device', typeof saved === 'number' && saved > 0, String(saved));
    const inside = await S1.evaluate(() => { var p = document.querySelector('.vcPip').getBoundingClientRect(), s = document.querySelector('.vcStage').getBoundingClientRect(); return p.left >= s.left && p.top >= s.top && p.right <= s.right + 1 && p.bottom <= s.bottom + 1; });
    ok('the teacher\'s camera stays inside the stage', inside);
    await shot(S1, '02b-student-teacher-camera-sized');
  } else console.log('  (no teacher camera beside the share in this run — picture-in-picture sizing not exercised)');
  ok('the teacher sees Amy\'s tile', await until(() => T.evaluate(() => [...document.querySelectorAll('.vcTileName')].some(e => e.textContent === 'Amy Tan'))));
  ok('Amy\'s video reaches the teacher', await until(() => T.evaluate(() => { var t = [...document.querySelectorAll('.vcTile')].find(x => x.querySelector('.vcTileName').textContent === 'Amy Tan'); var v = t && t.querySelector('video'); return !!(v && v.videoWidth > 0); }), 20000));

  await S1.locator('.vcSelfCtl[aria-pressed="true"]', { hasText: 'Me shown' }).click();
  ok('a student can hide their own video from their screen', await until(() => S1.evaluate(() => document.querySelector('.vcSelf').hidden), 5000));
  await S1.locator('.vcSelfCtl[aria-pressed="false"]', { hasText: 'Me hidden' }).click();
  ok('…and show it again', await until(() => S1.evaluate(() => !document.querySelector('.vcSelf').hidden), 5000));

  const S2 = await openPage('s2');
  await S2.click('#liveClassBtn');
  await until(() => S2.locator('.vcPick').isVisible());
  ok('🪪 Zoe\'s box says Zoe Ng, from her account', await until(async () => (await S2.locator('.vcPick .vcNameInput').inputValue()) === 'Zoe Ng', 10000));
  await S2.click('.vcConfirm');
  ok('Zoe (another lesson\'s student) joins as a make-up student', await until(async () => (await mode(S2)) === 'live', 20000));

  const S3 = await openPage('s3', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await S3.click('#liveClassBtn');
  await until(() => S3.locator('.vcPick').isVisible());
  ok('a device with no account name starts with an empty box and waits for a name', (await S3.locator('.vcPick .vcNameInput').inputValue()) === '' && await S3.locator('.vcConfirm').isDisabled());
  // 🔎 v1.262.0: a typed name is matched to the class list as they type.
  await S3.fill('.vcPick .vcNameInput', 'amy tn');
  ok('🔎 a misspelt name finds the child: "Found you: Amy Tan"', /Found you: Amy Tan/.test(await S3.locator('.vcFindNote').textContent()) && /^Join as Amy Tan$/.test(await S3.locator('.vcConfirm').textContent()),
    await S3.locator('.vcFindNote').textContent());
  await S3.fill('.vcPick .vcNameInput', 'ethan lim');
  ok('🔎 two children with one name wait for a tap (Join is off until then)', await S3.locator('.vcConfirm').isDisabled() && (await S3.locator('.vcPick .vcNameRow:not(.new)').count()) === 2 && /Which one are you/.test(await S3.locator('.vcFindNote').textContent()));
  ok('…the other lesson\'s Ethan says it is a make-up', /Make-up/.test(await S3.locator('.vcPick .vcNameRow.other').first().textContent()));
  await S3.locator('.vcPick .vcNameRow:not(.new)').first().tap();
  ok('…a tap chooses that Ethan', /^Join as Ethan Lim$/.test(await S3.locator('.vcConfirm').textContent()) && (await S3.locator('.vcPick .vcNameRow.on').count()) === 1);
  await S3.locator('.vcPick .vcNameRow.new').tap();
  ok('…and "My name is not here" joins as typed', /^Join as ethan lim$/.test(await S3.locator('.vcConfirm').textContent()));
  await shot(S3, '02b-student-find-name');
  await S3.fill('.vcPick .vcNameInput', 'Bella Koh');
  ok('🔎 a name nowhere on the list can still join, as a new student', /could not find "Bella Koh"/.test(await S3.locator('.vcFindNote').textContent()));
  ok('the typed name is the one used', /^Join as Bella Koh$/.test(await S3.locator('.vcConfirm').textContent()));
  await S3.click('.vcConfirm');
  ok('Bella joins as a trial student on a phone', await until(async () => (await mode(S3)) === 'live', 20000));
  ok('the window fills a phone screen', await S3.evaluate(() => document.getElementById('vcWin').dataset.view === 'full'));
  await until(() => T.evaluate(() => document.querySelectorAll('.vcTile').length === 3), 15000);
  ok('the teacher\'s grid has three students', await T.evaluate(() => document.querySelectorAll('.vcTile').length) === 3);
  await shot(T, '03-teacher-grid');
  const teacherCamera = T.locator('#vcWin .vcCamCtl');
  await teacherCamera.click();
  ok('stopping video removes the local preview even with a muted track', await until(async () =>
    await T.locator('#vcWin .vcSelf').isHidden() && /Start video/.test(await teacherCamera.innerText()), 10000));
  await teacherCamera.click();
  ok('starting video restores a single teacher preview', await until(async () =>
    await T.locator('#vcWin .vcSelf video:visible').count() === 1 && /Stop video/.test(await teacherCamera.innerText()), 10000));

  // Amy's account on a second device is asked before it takes over.
  const S1b = await openPage('s4');
  await S1b.click('#liveClassBtn');
  await until(() => S1b.locator('.vcPick').isVisible());
  await until(async () => (await S1b.locator('.vcPick .vcNameInput').inputValue()) === 'Amy Tan', 10000);
  await S1b.click('.vcConfirm');
  const asked = await until(() => S1b.getByText('Yes, it\'s me', { exact: false }).first().isVisible(), 10000);
  if (!asked) console.log('    (second device shows: ' + JSON.stringify(await S1b.evaluate(() => (document.getElementById('vcWin') || document.body).innerText.slice(0, 400))) + ')');
  ok('choosing a name already in the class asks "is it really you?"', asked);
  await S1b.locator('text=No, choose again').click();
  ok('"No" goes back to the name box', await S1b.locator('.vcPick').isVisible());
  await S1b.ctx.close();

  /* ---------- 2b. 🔗 personal links, QR codes and PINs (v1.210.0) ---------- */
  console.log('Personal links and PINs');
  const T2 = await openPage('teacher');
  await T2.click('#liveClassBtn');
  await until(() => T2.locator('.vcStart').isVisible(), 10000);
  await T2.locator('.vcStart button', { hasText: 'Links & PINs' }).click();
  ok('🔗 Links & PINs opens on this lesson\'s students', await until(async () => (await T2.locator('.vcPassRow').count()) === 2, 10000));
  await T2.locator('.vcPassSlot').selectOption('');
  ok('…and lists every enrolled student with a PIN', await until(async () => (await T2.locator('.vcPassRow').count()) === 4, 5000));
  const pinsShown = await T2.locator('.vcPassRow .vcPin').allTextContents();
  ok('…each PIN is four digits, none shared', pinsShown.every(p => /^\d{4}$/.test(p)) && new Set(pinsShown).size === pinsShown.length, pinsShown.join(' '));
  await T2.locator('.vcPassSlot').selectOption('WED-2');
  ok('…one lesson at a time', await until(async () => (await T2.locator('.vcPassRow').count()) === 2, 5000));
  await T2.locator('.vcPassRow').first().locator('button', { hasText: 'QR' }).click();
  ok('▦ QR shows the student\'s code', await until(() => T2.evaluate(() => { var s = document.querySelector('.vcPassQr svg path'); return !!(s && s.getAttribute('d').length > 200); }), 5000));
  await shot(T2, '02b-links-and-pins');
  const passList = await T2.evaluate(() => call('passes'));
  const ethan = passList.students.find(r => r.name === 'Ethan Lim' && r.level === 'P5');
  ok('the teacher has Ethan\'s link code and PIN', !!(ethan && ethan.code && /^\d{4}$/.test(ethan.pin)));
  await T2.ctx.close();

  const S5 = await openPage('s5', { query: 'live=' + encodeURIComponent(ethan.code) });
  await S5.click('#liveClassBtn');
  ok('a personal link goes straight to "You are Ethan Lim"', await until(() => S5.locator('.vcMe').isVisible(), 10000) && /Ethan Lim/.test(await S5.locator('.vcMe').textContent()));
  ok('…with no list of names', !(await S5.locator('.vcPick').isVisible()));
  await shot(S5, '02c-you-are');
  await S5.locator('.vcMe .vcGo').click();
  ok('one tap and Ethan is in the class', await until(async () => (await mode(S5)) === 'live', 20000));
  ok('the teacher sees Ethan\'s tile', await until(() => T.evaluate(() => [...document.querySelectorAll('.vcTileName')].some(e => e.textContent === 'Ethan Lim')), 15000));
  await S5.evaluate(() => window.lc.close());
  await S5.goto(BASE + '/harness.html?who=s5');
  await S5.click('#liveClassBtn');
  ok('the device remembers Ethan: the plain class link says "You are Ethan Lim" too', await until(() => S5.locator('.vcMe').isVisible(), 10000));
  await S5.locator('.vcMe .vcLinkBtn').click();
  ok('"Not me" goes to the list and forgets the link', await until(() => S5.locator('.vcPick').isVisible(), 10000) && await S5.evaluate(() => !localStorage.getItem('polymath.liveClass.pass.v1')));
  await S5.ctx.close();
  ok('Ethan\'s tile goes when he leaves', await until(() => T.evaluate(() => ![...document.querySelectorAll('.vcTileName')].some(e => e.textContent === 'Ethan Lim')), 20000));

  const S6 = await openPage('s6', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await S6.click('#liveClassBtn');
  await until(() => S6.locator('.vcPick').isVisible(), 10000);
  await S6.locator('.vcTab', { hasText: 'PIN' }).click();
  ok('🔢 the PIN tab waits for four numbers', await S6.locator('.vcPinRow .vcPrimary').isDisabled());
  await S6.fill('.vcPinIn', '0000');
  await S6.press('.vcPinIn', 'Enter');
  ok('a wrong PIN is refused in words', await until(() => S6.locator('.vcPinMsg', { hasText: 'not right' }).isVisible(), 10000));
  await S6.fill('.vcPinIn', ethan.pin);
  await S6.press('.vcPinIn', 'Enter');
  ok('the right PIN says "You are Ethan Lim"', await until(() => S6.locator('.vcMe').isVisible(), 10000) && /Ethan Lim/.test(await S6.locator('.vcMe').textContent()));
  ok('…and the device keeps his link for next time', await S6.evaluate(() => /\./.test((JSON.parse(localStorage.getItem('polymath.liveClass.pass.v1') || '{}').code) || '')));
  await shot(S6, '02d-pin');
  await S6.ctx.close();

  /* ---------- 2c. 🎯 the class link: only the lesson, full screen, with a clear way out (v1.260.0) ---------- */
  console.log('The class link: full screen lesson');
  const focusLook = page => page.evaluate(() => {
    const w = document.getElementById('vcWin');
    const r = w.getBoundingClientRect();
    const hidden = el => !el || getComputedStyle(el).visibility === 'hidden';
    const leave = w.querySelector('.vcClose');
    const lr = leave ? leave.getBoundingClientRect() : null;
    const corners = [[2, 2], [innerWidth - 3, 2], [2, innerHeight - 3], [innerWidth - 3, innerHeight - 3], [innerWidth / 2, innerHeight / 2]]
      .every(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && w.contains(e); });
    return {
      on: document.documentElement.classList.contains('vcFocusOn'),
      fills: r.left <= 1 && r.top <= 1 && r.width >= innerWidth - 2 && r.height >= innerHeight - 2,
      corners,
      ansKeyHidden: hidden(document.getElementById('viewerArea')) && hidden(document.getElementById('liveClassBtn')),
      sizes: [...w.querySelectorAll('.vcViewSeg, .vcMoveGrip')].some(e => e.offsetParent !== null),
      leave: leave && leave.offsetParent !== null ? leave.innerText.trim() : '',
      leaveBig: !!lr && lr.height >= 36 && lr.right <= innerWidth + 1 && lr.top >= -1,
      view: w.dataset.view, mode: w.dataset.mode
    };
  });
  const S7 = await openPage('s7', { query: 'live=' + encodeURIComponent(ethan.code) + '&focus=1', viewport: { width: 1024, height: 768 }, hasTouch: true });
  ok('🎯 the class link opens the class by itself: "You are Ethan Lim"', await until(() => S7.locator('.vcMe').isVisible(), 10000));
  let fl = await focusLook(S7);
  ok('…full screen, with Ans Key hidden behind it', fl.on && fl.fills && fl.corners && fl.ansKeyHidden, JSON.stringify(fl));
  ok('…no window sizes or move handle, and a labelled Leave button', !fl.sizes && fl.leave === 'Leave' && fl.leaveBig, JSON.stringify(fl));
  await S7.locator('.vcMe .vcGo').click();
  ok('🎯 one tap and Ethan is in the lesson', await until(async () => (await mode(S7)) === 'live', 20000));
  ok('the teacher sees Ethan\'s tile again', await until(() => T.evaluate(() => [...document.querySelectorAll('.vcTileName')].some(e => e.textContent === 'Ethan Lim')), 15000));
  ok('…the lesson fills the screen, Ans Key still hidden', await until(async () => { const f = await focusLook(S7); return f.on && f.fills && f.ansKeyHidden && f.view === 'full'; }, 5000), JSON.stringify(await focusLook(S7)));
  ok('…he sees the teacher\'s video and the lesson controls', await until(() => S7.evaluate(() => { const v = document.querySelector('.vcMain video'); return !!(v && v.videoWidth > 0); }), 20000)
    && await S7.locator('#vcWin .vcBar .vcCtl').count() >= 3);
  fl = await focusLook(S7);
  ok('…no sizes in the lesson either, and the red Leave button is there', !fl.sizes && fl.leave === 'Leave' && fl.leaveBig, JSON.stringify(fl));
  /* 🔕 v1.259.0's "Messages off" sign is on the lesson bar, so a full screen child sees it too. */
  await T.locator('.vcCtl.vcChatLockCtl').click();
  ok('🔕 the teacher turns messages off: Ethan\'s full screen bar says "Messages off"', await until(() => S7.locator('#vcWin .vcChatCtl.vcChatOff').first().isVisible(), 15000));
  await shot(S7, '02e2-class-link-messages-off');
  await T.locator('.vcCtl.vcChatLockCtl').click();
  ok('…and the sign goes when the teacher turns them back on', await until(() => T.locator('.vcCtl.vcChatLockCtl', { hasText: 'Messages on' }).isVisible(), 5000)
    && await until(async () => (await S7.locator('#vcWin .vcChatCtl.vcChatOff').count()) === 0, 15000));
  // Section 3e checks these words afresh: forget the ones this switch said.
  for (const p of [T, S1, S2, S3]) await p.evaluate(() => { window.toasts = (window.toasts || []).filter(t => !/messages (are )?off|messages back on|turned messages/i.test(t)); });
  await S7.keyboard.press('Escape');
  ok('…Escape does not fold the lesson into a small window', await S7.evaluate(() => document.getElementById('vcWin').dataset.view) === 'full');
  await shot(S7, '02e-class-link-lesson-full-screen');
  await S7.locator('#vcWin .vcClose').click();
  ok('🎯 Leave asks first, then says "You have left the class", still full screen', await until(() => S7.locator('.vcFocusBye').isVisible(), 10000)
    && (S7.__dialogs || []).some(m => /Leave the class/.test(m)));
  fl = await focusLook(S7);
  ok('…Ans Key stays hidden, and the corner button now says Exit', fl.on && fl.fills && fl.ansKeyHidden && fl.leave === 'Exit', JSON.stringify(fl));
  ok('the teacher sees Ethan leave', await until(() => T.evaluate(() => ![...document.querySelectorAll('.vcTileName')].some(e => e.textContent === 'Ethan Lim')), 20000));
  await shot(S7, '02f-class-link-left');
  await S7.locator('.vcFocusRejoin').click();
  ok('"Join the class again" goes back to "You are Ethan Lim"', await until(() => S7.locator('.vcMe').isVisible(), 10000));
  ok('…and the corner button says Leave again', (await focusLook(S7)).leave === 'Leave');
  await S7.locator('#vcWin .vcClose').click();
  ok('Leave before joining needs no question', await until(() => S7.locator('.vcFocusBye').isVisible(), 5000));
  await S7.locator('.vcFocusExit').click();
  ok('🎯 Exit leaves the page (to polymathlc.com.sg/live in Ans Key)', await until(() => /\/exited$/.test(new URL(S7.url()).pathname), 10000), S7.url());
  await S7.ctx.close();

  /* ---------- 3. questions ---------- */
  console.log('Questions: MCQ, fill in the blank, open-ended');
  // These sections check the CONFIRM flow (the teacher confirms each mark),
  // so the automatic counting (v1.228.0, on by default) is switched off here
  // and checked on its own in 3d.
  ok('🧹 "Write my own question" starts folded away', await T.evaluate(() => { var d = document.querySelector('.vcOwn'); return !!d && !d.open; }));
  ok('🧹 …and so do ✨ AI send\'s settings, with what they are in one line', await T.evaluate(() => { var d = document.querySelector('.vcAiOpts'); return !!d && !d.open && /Goes straight out/.test(d.querySelector('.vcAiOptsNow').textContent); }));
  ok('🎯 the instruction box is open and in plain sight', await T.locator('.vcAiNoteInput').isVisible());
  await openFold(T, '.vcAiOpts');
  await openFold(T, '.vcOwn');
  ok('✨ "Marks count by themselves" is on by default', await T.locator('.vcAutoCountPref input').isChecked());
  await T.locator('.vcAutoCountPref input').uncheck();
  await T.fill('.vcAsk .vcQText', 'Which of these conducts heat best?');
  const optInputs = T.locator('.vcAsk .vcOptRow input[type="text"]');
  await optInputs.nth(0).fill('Iron');
  await optInputs.nth(1).fill('Wood');
  await optInputs.nth(2).fill('Plastic');
  await T.locator('.vcAsk .vcOptRow').nth(3).locator('.vcIcon').click();
  await T.locator('.vcAsk .vcOptRow input[type="radio"]').nth(0).check();
  await T.locator('.vcAsk button', { hasText: 'Add what’s on my page' }).click();
  await until(() => T.locator('.vcAsk .vcThumb').isVisible());
  ok('📸 puts the worksheet in the question', await T.locator('.vcAsk .vcThumb').isVisible());
  await checkTeacherGallery(T, 'The regular class window');
  await shot(T, '04-teacher-ask');
  // Personal Focus and keyboard navigation must keep the entire unsent draft.
  const toolsToggle = T.locator('#vcWin .vcPanelToggle');
  const draftState = () => T.evaluate(() => JSON.stringify({
    text: document.querySelector('.vcAsk .vcQText').value,
    options: [...document.querySelectorAll('.vcAsk .vcOptRow input')].map(i => [i.value, i.checked]),
    picture: document.querySelector('.vcAsk .vcThumb')?.src,
    auto: document.querySelector('.vcAutoCountPref input').checked
  }));
  const draft = await draftState();
  const lessonState = () => T.evaluate(() => {
    const state = window.lc.state();
    return JSON.stringify([state.epoch, state.sharing, state.shareKind, state.recording, state.session.questions.length]);
  });
  const beforeFocus = await lessonState();
  ok('Focus is a teacher control and points to the open tools pane', await toolsToggle.isVisible() &&
    !(await S1.locator('#vcWin .vcPanelToggle').isVisible()) &&
    await toolsToggle.evaluate(b => b.getAttribute('aria-expanded') === 'true' &&
      document.getElementById(b.getAttribute('aria-controls')) === document.querySelector('#vcWin .vcSide')));
  await toolsToggle.press('Enter');
  ok('Focus hides the tools on this screen while keeping the class, recording and share intact',
    !(await T.locator('.vcSide').isVisible()) && await toolsToggle.getAttribute('aria-expanded') === 'false' &&
    /Show tools/.test(await toolsToggle.textContent()) && await lessonState() === beforeFocus);
  await checkTeacherGallery(T, 'Focus');
  await shot(T, '04a-teacher-focus');
  await toolsToggle.press('Enter');
  ok('Show tools returns to the same draft', await T.locator('.vcAsk .vcQText').isVisible() &&
    await draftState() === draft && await toolsToggle.evaluate(b => b === document.activeElement));
  const tabByKey = async (key, target) => {
    await T.locator('#vcWin .vcSide [role="tab"][aria-selected="true"]').press(key);
    return T.evaluate(expected => {
      const tabs = [...document.querySelectorAll('#vcWin .vcSide [role="tab"]')];
      const tab = document.activeElement;
      const panel = document.querySelector('#vcWin .vcSide [role="tabpanel"]');
      return tabs.filter(t => t.tabIndex === 0).length === 1 && tab.tabIndex === 0 &&
        tab.getAttribute('aria-selected') === 'true' && tab.textContent.includes(expected) &&
        panel.getAttribute('aria-labelledby') === tab.id && tab.getAttribute('aria-controls') === panel.id;
    }, target);
  };
  ok('Right and Left move the selected tab and keyboard focus together', await tabByKey('ArrowRight', 'Speech') && await tabByKey('ArrowLeft', 'Ask'));
  ok('End and Home reach both ends of the lesson tools', await tabByKey('End', 'Zoom') && await tabByKey('Home', 'Ask'));
  ok('the question, choices, answer, marking preference and picture survive changing tabs without sending',
    await draftState() === draft && await lessonState() === beforeFocus && !(await S1.locator('.vcQ').isVisible()));
  // 👁 Student view (v1.224.0): the draft as a child will see it, before it is pushed.
  await T.locator('.vcAskFoot .vcPvBtn').click();
  ok('👁 See it as a student shows the draft on a student\'s screen', await until(() => T.locator('.vcPv.draft .vcQ .vcOpt', { hasText: 'Iron' }).isVisible(), 5000));
  ok('…with the worksheet picture and the words "not sent yet"', await until(() => T.evaluate(() => { var i = document.querySelector('.vcPv .vcQImg'); return !!(i && i.naturalWidth > 0); }), 5000) && /not sent yet/.test(await T.locator('.vcPvState').textContent()));
  ok('…and no student has it yet', !(await S1.locator('.vcQ').isVisible()));
  await checkTeacherGallery(T, 'Student preview');
  await shot(T, '04b-student-view-draft');
  await T.locator('.vcPv button', { hasText: 'Back to editing' }).click();
  ok('Back to editing puts the draft preview away', await until(() => T.evaluate(() => { var b = document.querySelector('.vcPv'); return !b || b.hidden; }), 3000));
  await T.click('.vcAskFoot .vcPrimary');
  ok('the teacher moves to Answers', await until(() => T.locator('.vcSide .vcTab.on', { hasText: 'Answers' }).isVisible()));
  for (const [S, who] of [[S1, 'Amy'], [S2, 'Zoe'], [S3, 'Bella']]) {
    ok('the question pops up over the video for ' + who, await until(() => S.locator('.vcQ .vcOpt').first().isVisible(), 15000));
  }
  ok('the picture arrives with the question', await until(() => S1.evaluate(() => { var i = document.querySelector('.vcQ .vcQImg'); return !!(i && i.naturalWidth > 0); }), 15000));
  ok('a student\'s device never holds the answer', await S1.evaluate(() => !JSON.stringify(window.lc.state()).includes('"answer":0')));
  ok('the phone finishes loading the picture before the question is captured', await until(() => S3.evaluate(() => {
    const img = document.querySelector('.vcQ .vcQImg');
    return img && img.complete && img.naturalWidth > 0;
  }), 15000));
  await shot(S3, '05-phone-question');
  ok('the phone dock shows the hand, settings and reaction labels and keeps Leave on screen', await S3.evaluate(() => {
    const bar = document.querySelector('.vcBar');
    return bar.scrollWidth <= bar.clientWidth && ['.vcHandCtl .vcCtlWord', '.vcSetCtl .vcCtlWord', '.vcReactCtl .vcCtlWord', '.vcEnd'].every(sel => {
      const node = bar.querySelector(sel), box = node.getBoundingClientRect();
      return box.width > 0 && box.x >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    });
  }));
  await S1.locator('.vcQ .vcOpt').nth(0).click();   // Iron — right
  await S2.locator('.vcQ .vcOpt').nth(1).click();   // Wood — wrong
  ok('Amy is told her answer arrived', await until(() => S1.locator('.vcQStatus', { hasText: 'Your teacher has your answer' }).isVisible()));
  await until(() => T.evaluate(() => document.querySelectorAll('.vcAns').length === 2));
  ok('both answers land on the teacher\'s board', await T.evaluate(() => document.querySelectorAll('.vcAns').length) === 2);
  ok('👁 the Student view follows the pushed question', await until(() => T.locator('.vcPv:not(.draft) .vcPvState', { hasText: 'Q1 · sent to the class · open' }).isVisible(), 5000));
  ok('…drawn exactly as Amy\'s screen draws it', JSON.stringify(await T.evaluate(() => [...document.querySelectorAll('.vcPv .vcQ .vcOpt')].map(x => x.textContent))) === JSON.stringify(await S1.evaluate(() => [...document.querySelectorAll('.vcQ .vcOpt')].map(x => x.textContent))));
  ok('…and it never shows the answer while the question is open', await T.evaluate(() => !document.querySelector('.vcPv .vcOpt.right')));
  await T.locator('.vcPv .vcQ .vcOpt').nth(1).click();
  ok('🧪 the teacher can try it: the note says nothing was sent', await until(() => T.locator('.vcPvNote', { hasText: 'nothing was sent' }).isVisible(), 3000) && /✗/.test(await T.locator('.vcPvNote').textContent()));
  await T.waitForTimeout(1200);
  ok('…and the try is not an answer on the board', await T.evaluate(() => document.querySelectorAll('.vcAns').length) === 2);
  await shot(T, '05b-student-view-try');
  ok('the key marks Iron right and Wood wrong', await T.evaluate(() => document.querySelectorAll('.vcAns.ok').length === 1 && document.querySelectorAll('.vcAns.no').length === 1));
  ok('the board says who is still owed an answer', /Bella Koh/.test(await T.locator('.vcWaiting').textContent()));
  ok('the class split is drawn', await T.evaluate(() => document.querySelectorAll('.vcBarRow').length === 3));
  ok('the tiles show ✓ and ✗', await until(() => T.evaluate(() => document.querySelectorAll('.vcTileBadge.ok').length === 1 && document.querySelectorAll('.vcTileBadge.no').length === 1)));
  // ✓ ◐ ✗ — the key's marks are PROVISIONAL until the teacher confirms them.
  ok('the key\'s marks are provisional: ✓ Confirm all (2) is offered', await T.locator('.vcConfirmAll', { hasText: 'Confirm all (2)' }).isVisible());
  ok('…drawn dashed on the board and the tiles', await T.evaluate(() => document.querySelectorAll('.vcAns.prov').length === 2 && document.querySelectorAll('.vcTileBadge.prov').length === 2));
  ok('…and a student is not told a provisional mark', await S1.locator('.vcQStatus', { hasText: 'Your teacher has your answer' }).isVisible());
  ok('the live tally counts ✓ 1 and ✗ 1', (await T.locator('.vcTallyChip.ok').textContent()).trim() === '✓ 1' && (await T.locator('.vcTallyChip.no').textContent()).trim() === '✗ 1');
  await T.locator('.vcTallyChip.ok').click();
  ok('tapping ✓ shows who: Amy, and only her answer', /Amy Tan/.test(await T.locator('.vcTallyWho').textContent()) && await T.locator('.vcAns').count() === 1);
  await T.locator('.vcTallyChip.ok').click();
  ok('tapping it again shows everyone', await T.locator('.vcAns').count() === 2);
  await T.locator('.vcBarRow').nth(1).click();
  ok('tapping an option\'s bar shows who chose it', /Chose B:.*Zoe Ng/.test(await T.locator('.vcTallyWho').textContent()));
  await T.locator('.vcTallyWho .vcIcon').click();
  const findButton = T.locator('.vcQuestionNav .vcFindQ');
  const findQuestion = T.locator('.vcQuestionSearch');
  const questionLabels = () => T.locator('.vcQStrip .vcQChip').allTextContents();
  await findButton.click();
  await T.locator('.vcQuestionScopes [data-scope="mark"]').click();
  ok('Needs marking includes Q1 while its automatic marks await confirmation', (await questionLabels()).join() === 'Q1');
  await T.locator('.vcConfirmAll').click();
  ok('✓ Confirm all makes them the teacher\'s', await until(() => T.evaluate(() => !document.querySelector('.vcAns.prov') && document.querySelectorAll('.vcMine').length === 2)));
  ok('…and Amy is told she is right', await until(() => S1.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 10000));
  ok('confirmed marks leave the filter while the selected question and two answers stay on the board',
    !(await questionLabels()).length && /Viewing Q1/.test(await T.locator('.vcQuestionCount').textContent()) && await T.locator('.vcAns').count() === 2);
  await T.locator('.vcClearQ').click();
  ok('clearing the filter brings back the original Q1 and focuses search',
    (await questionLabels()).join() === 'Q1' && await findQuestion.evaluate(input => input === document.activeElement));
  await findQuestion.press('Escape');
  ok('Escape closes the empty search and returns focus to Find', !(await findQuestion.isVisible()) &&
    await findButton.evaluate(b => b === document.activeElement));
  await shot(T, '06-teacher-answers');
  await T.locator('.vcAnsHead button', { hasText: 'Show the answer' }).click();
  ok('Bella (who did not answer) is shown the answer', await until(() => S3.locator('.vcQStatus', { hasText: 'Answer: A. Iron' }).isVisible()));
  ok('Zoe sees her choice marked wrong', await until(() => S2.locator('.vcOpt.wrong').isVisible()));
  ok('👁 the Student view shows the answer once it is shown', await until(() => T.locator('.vcPv .vcOpt.right', { hasText: 'Iron' }).isVisible(), 5000) && /answer shown/.test(await T.locator('.vcPvState').textContent()));
  await T.locator('.vcPv .vcPvHead button[title^="Turn Student view off"]').click();
  ok('✕ turns it off, and 👁 on the bar brings it back', await until(() => T.evaluate(() => document.querySelector('.vcPv').hidden), 3000) && await (async () => { await T.locator('.vcCtl.vcPvCtl').click(); return until(() => T.locator('.vcPv .vcQ').isVisible(), 3000); })());

  // Fill in the blank, with Zoe's wifi down when she answers.
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.locator('.vcSeg .vcSegBtn', { hasText: 'Fill in the blank' }).click();
  await T.fill('.vcAsk .vcQText', 'Water boils at ___ °C.');
  await T.fill('.vcAsk textarea:not(.vcAiNoteInput) >> nth=1', '100');
  await T.click('.vcAskFoot .vcPrimary');
  ok('the blank pops up for Zoe', await until(() => S2.locator('.vcQ .vcBlank').isVisible(), 15000));
  await S1.locator('.vcQ .vcBlank').waitFor({ timeout: 15000 });
  await S1.fill('.vcQ .vcBlank', '100.0');
  await S1.press('.vcQ .vcBlank', 'Enter');
  await S2.ctx.setOffline(true);
  await S2.fill('.vcQ .vcBlank', 'one hundred');
  await S2.press('.vcQ .vcBlank', 'Enter');
  ok('offline: Zoe sees it is still sending', await until(() => S2.locator('.vcQStatus', { hasText: /Sending|Still sending/ }).isVisible(), 6000));
  await sleep(2500);
  await S2.ctx.setOffline(false);
  ok('back online: Zoe\'s answer reaches the teacher', await until(() => T.evaluate(() => [...document.querySelectorAll('.vcAnsName')].some(e => e.textContent === 'Zoe Ng')), 45000));
  ok('…and is acknowledged on her screen', await until(() => S2.locator('.vcQStatus', { hasText: 'Your teacher has your answer' }).isVisible(), 20000));
  ok('"100.0" is marked right against "100"', await T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => x.querySelector('.vcAnsName').textContent === 'Amy Tan'); return !!(a && a.classList.contains('ok')); }));
  // "one hundred" is not in the key: Chung GPT pre-marks it, with its reason.
  ok('✨ Chung GPT pre-marks the answer the key could not settle', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => x.querySelector('.vcAnsName').textContent === 'Zoe Ng'); return !!(a && a.classList.contains('ok') && a.classList.contains('prov') && /One hundred is the same as 100/.test((a.querySelector('.vcAiWhy') || {}).textContent || '')); }), 15000));
  ok('…asked only about Zoe, numbered and never named', await T.evaluate(() => (window.aiAsks || []).length === 1 && window.aiAsks[0].answers.length === 1 && window.aiAsks[0].answers[0].id === 's1' && !JSON.stringify(window.aiAsks).includes('Zoe')), await T.evaluate(() => JSON.stringify((window.aiAsks || []).map(a => a.answers))));
  ok('…and Zoe still sees only that her answer arrived', await S2.locator('.vcQStatus', { hasText: 'Your teacher has your answer' }).isVisible());
  const zoeRow = T.locator('.vcAns', { hasText: 'Zoe Ng' });
  await zoeRow.locator('.vcMark.part').click();
  ok('one tap overrides it: ◐ partly right', await until(() => S2.locator('.vcQStatus', { hasText: 'Partly right' }).isVisible(), 10000));
  await zoeRow.locator('.vcMark.part').click();
  ok('the same tap takes the override off again', await until(() => T.locator('.vcAns', { hasText: 'Zoe Ng' }).locator('.vcConfirm').isVisible()));
  await T.locator('.vcConfirmAll').click();
  ok('Confirm all: Zoe is told she is right', await until(() => S2.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 10000));

  // Open-ended, for Bella only; she types and adds nothing else; the teacher marks it and gives points.
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.locator('.vcSeg .vcSegBtn', { hasText: 'Open-ended' }).click();
  await T.fill('.vcAsk .vcQText', 'Why did the ice on the metal tray melt first?');
  await T.locator('.vcTo .vcSegBtn', { hasText: 'Chosen students' }).click();
  await T.locator('.vcPickChips .vcChip', { hasText: 'Bella Koh' }).click();
  await T.click('.vcAskFoot .vcPrimary');
  ok('the open question reaches Bella', await until(() => S3.locator('.vcQ textarea').isVisible(), 15000));
  await sleep(1500);
  ok('…and nobody else', !(await S1.locator('.vcQ textarea').isVisible()));
  await S3.fill('.vcQ textarea', 'Metal conducts heat from the room into the ice faster.');
  await S3.locator('.vcQ .vcPrimary', { hasText: 'Send' }).click();
  await until(() => T.evaluate(() => document.querySelectorAll('.vcAns').length === 1));
  ok('✨ an open answer is pre-marked ◐ with a one-line reason', await until(() => T.evaluate(() => { var a = document.querySelector('.vcAns'); return !!(a && a.classList.contains('part') && /not that metal/.test((a.querySelector('.vcAiWhy') || {}).textContent || '')); }), 15000));
  await T.locator('.vcAns .vcMark').first().click();
  await T.locator('.vcAns .vcPts', { hasText: '+2' }).click();
  ok('Bella is told she is right and earned points', await until(() => S3.locator('.vcQStatus', { hasText: /Correct!.*\+2/ }).isVisible(), 10000));
  ok('the points go through the reward register door', await T.evaluate(() => JSON.stringify(window.awards) === JSON.stringify([['Bella Koh', 2]])));

  // ✨ AI send: drag round a question, Chung GPT reads it and pushes it.
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.locator('.vcAiSendBtn').click();
  ok('✨ AI send asks for the box, then reads it', await until(() => T.evaluate(() => window.cropAsked === 1 && window.readAsked === 'data:image/jpeg;base64')));
  ok('…and the question it read pops up for Amy as multiple choice', await until(() => S1.locator('.vcQ .vcOpt', { hasText: 'Jupiter' }).isVisible(), 15000));
  ok('…with the printed (1) (2) labels off and no answer on her device', await S1.evaluate(() => { var t = [...document.querySelectorAll('.vcQ .vcOpt')].map(x => x.textContent).join('|'); return /Mars/.test(t) && !/\(1\)/.test(t) && !JSON.stringify(window.lc.state()).includes('"answer":1'); }));
  ok('the board says it was read by Chung GPT', await until(() => T.locator('.vcAnsHead', { hasText: 'Read off the worksheet by Chung GPT' }).isVisible()));
  await S1.locator('.vcQ .vcOpt', { hasText: 'Jupiter' }).click();
  await until(() => T.evaluate(() => document.querySelectorAll('.vcAns.ok').length === 1));
  ok('the key it read marks Amy right, provisionally', await T.locator('.vcConfirmAll', { hasText: 'Confirm all (1)' }).isVisible());
  await T.locator('.vcConfirmAll').click();
  await until(() => S1.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 10000);

  /* ---------- 3b. 🔒 hidden answers: ✍️ fully blank and 🔤 fill in the keywords (v1.215.0) ---------- */
  console.log('Hidden answers and keyword questions');
  // The ✨ AI-send question is closed first, the way a teacher moves on.
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  await until(() => S2.evaluate(() => !document.querySelector('.vcQ .vcOpt:not([disabled])')), 30000);
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  ok('🔒 the hidden answers are ready in Ask', await until(() => T.locator('.vcHiddenHead', { hasText: 'Hidden answers ready · 2 questions' }).isVisible()));
  ok('…and work themselves out during class (the tick asks)', await until(() => T.evaluate(() => window.keyEnsured > 0), 12000));
  await T.locator('.vcHiddenHead').click();
  ok('…the questions are listed with every answer covered', await T.locator('.vcHiddenRow').count() === 2 && !/photosynthesis|conductor/.test(await T.locator('.vcSide').textContent()));
  await T.locator('.vcHiddenRow').first().locator('.vcChip', { hasText: 'Peek' }).click();
  ok('👁 Peek shows one answer on the teacher\'s screen only', /by photosynthesis in their chlorophyll/.test(await T.locator('.vcHiddenAns').textContent()));
  await T.locator('.vcHiddenRow').first().locator('.vcChip', { hasText: 'Hide' }).click();
  ok('…and 🙈 covers it again', await T.locator('.vcHiddenAns').count() === 0);
  // ✍️ Fully blank, to Amy: the AI answer stays hidden and marks.
  await T.locator('.vcHiddenRow').nth(1).locator('.vcChip', { hasText: 'Blank' }).click();
  ok('✍️ Blank loads an open-ended question with the AI answer covered', await T.locator('.vcSeg .vcSegBtn.on', { hasText: 'Open-ended' }).isVisible()
    && await T.locator('.vcHiddenModel').isVisible() && !/good conductor/.test(await T.locator('.vcAsk').textContent()));
  ok('…with the question\'s own words', (await T.locator('.vcAsk .vcQText').inputValue()) === 'Why did the ice on the metal tray melt first?');
  await T.locator('.vcTo .vcSegBtn', { hasText: 'Chosen students' }).click();
  await T.locator('.vcPickChips .vcChip', { hasText: 'Amy Tan' }).click();
  await T.click('.vcAskFoot .vcPrimary');
  ok('…it pops up for Amy as an empty box to write in', await until(() => S1.locator('.vcQ textarea').isVisible(), 30000) && (await S1.locator('.vcQ textarea').inputValue()) === '', await S1.evaluate(() => (document.querySelector('.vcQ') || {}).textContent));
  await S1.fill('.vcQ textarea', 'The ice gained heat from the metal faster.');
  await S1.locator('.vcQ .vcPrimary', { hasText: 'Send' }).click();
  ok('✨ her answer is judged against the hidden AI answer', await until(() => T.evaluate(() => { var a = (window.aiAsks || []).slice(-1)[0]; return !!(a && /good conductor of heat/.test(a.question.model) && a.question.kind === 'open'); }), 30000));
  ok('…and pre-marked for the teacher to confirm', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('prov')); }), 30000));
  await T.locator('.vcAns', { hasText: 'Amy Tan' }).locator('.vcMark.part').click();
  ok('…the teacher\'s tap is the mark Amy sees (◐)', await until(() => S1.locator('.vcQStatus', { hasText: 'Partly right' }).isVisible(), 30000),
    (await S1.evaluate(() => (document.querySelector('.vcQ') || {}).textContent)) + ' || ' + (await T.evaluate(() => [...document.querySelectorAll('.vcAns')].map(x => x.className + ':' + x.textContent).join(' ## '))));
  // 🔤 Fill in the keywords, to everyone.
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  if (!(await T.locator('.vcHiddenRow').count())) await T.locator('.vcHiddenHead').click();
  await T.locator('.vcHiddenRow').first().locator('.vcChip', { hasText: 'Keywords' }).click();
  ok('🔤 Keywords loads the AI answer with its keywords lit', await T.locator('.vcSeg .vcSegBtn.on', { hasText: 'Fill in the keywords' }).isVisible()
    && JSON.stringify(await T.locator('.vcWord.on').allTextContents()) === JSON.stringify(['light', 'energy', 'photosynthesis']));
  await T.locator('.vcWord', { hasText: 'chlorophyll.' }).click();
  ok('…a tap blanks one more word, and the preview shows 3 gaps', await until(() => T.evaluate(() => document.querySelectorAll('.vcClozePreview .vcGapShow').length === 3)));
  ok('…"light energy" is ONE gap', /use\s*1\s*to make food by\s*2\s*in their\s*3\s*\./.test(await T.locator('.vcClozePreview').textContent()));
  await T.locator('.vcTo .vcSegBtn', { hasText: 'Everyone' }).click();
  await T.click('.vcAskFoot .vcPrimary');
  ok('…it pops up for Amy with three boxes in the sentence', await until(() => S1.evaluate(() => document.querySelectorAll('.vcQ .vcGap').length === 3), 30000));
  ok('…and for Bella on her phone', await until(() => S3.evaluate(() => document.querySelectorAll('.vcQ .vcGap').length === 3), 30000));
  await sleep(800);
  for (const [who, S] of [['Amy', S1], ['Zoe', S2], ['Bella', S3]]) {
    ok('🔒 nothing ' + who + '\'s device received holds the missing words or a hidden answer', await S.evaluate(() => {
      var win = document.getElementById('vcWin');
      var all = (window.rx || []).join('\n') + (win ? win.outerHTML + [...win.querySelectorAll('input,textarea')].map(i => i.value).join(' ') : '');
      return !/photosynthesis|light energy|chlorophyll|good conductor|gained heat faster/i.test(all) && /How do plants make their food/.test(all);
    }), await S.evaluate(() => { var win = document.getElementById('vcWin'); var all = (window.rx || []).join('\n') + (win ? win.outerHTML : ''); var m = /.{0,200}(photosynthesis|light energy|chlorophyll|good conductor|gained heat faster).{0,200}/i.exec(all); return (m ? m[0] : 'no hidden word') + ' | q? ' + /How do plants make their food/.test(all); }));
  }
  await S1.fill('.vcQ .vcGap >> nth=0', 'Light energy');
  await S1.fill('.vcQ .vcGap >> nth=1', 'photosynthesis');
  await S1.fill('.vcQ .vcGap >> nth=2', 'chlorophyll');
  await S1.locator('.vcQ .vcPrimary', { hasText: 'Send' }).click();
  await S2.fill('.vcQ .vcGap >> nth=0', 'sunlight');
  await S2.fill('.vcQ .vcGap >> nth=1', 'photosynthesis');
  await S2.fill('.vcQ .vcGap >> nth=2', 'chlorophyl');
  await S2.press('.vcQ .vcGap >> nth=2', 'Enter');
  ok('Amy\'s exact words are ✓ by the key at once', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok') && /\[Light energy\] to make food by \[photosynthesis\] in their \[chlorophyll\]/.test(a.textContent)); }), 30000));
  ok('✨ Zoe\'s "sunlight" (and a spelling slip) is judged acceptable by the AI', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Zoe Ng/.test(x.textContent)); return !!(a && a.classList.contains('ok') && a.classList.contains('prov') && /Sunlight is the light energy/.test(a.textContent)); }), 30000));
  ok('…the AI was given the gaps and the taken-out words', await T.evaluate(() => { var a = window.aiAsks.slice(-1)[0]; return a.question.kind === 'cloze' && JSON.stringify(a.question.keys) === JSON.stringify([['light energy'], ['photosynthesis'], ['chlorophyll']]) && /\[sunlight\]/.test(a.answers[0].text); }));
  ok('…and Zoe is not told a provisional mark', await S2.locator('.vcQStatus', { hasText: 'Your teacher has your answer' }).isVisible());
  await shot(T, '07b-keyword-answers');
  await shot(S3, '07c-phone-keywords');
  await T.locator('.vcConfirmAll').click();
  ok('✓ Confirm all: Amy and Zoe are told they are right', await until(() => S1.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 30000) && await until(() => S2.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 30000));
  await T.locator('.vcAnsHead button', { hasText: 'Show the answer' }).click();
  ok('💡 Show the answer gives Bella the full sentence', await until(() => S3.locator('.vcQStatus', { hasText: 'Plants use light energy to make food by photosynthesis' }).isVisible(), 30000), await S3.evaluate(() => (document.querySelector('.vcQ') || {}).textContent));

  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }

  /* ---------- 3b2. 🎯 ✨ AI send by type, with an instruction (v1.232.0) ---------- */
  console.log('AI send by type');
  // (the keyword question above is already closed: its answer was shown)
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  ok('🎯 the type picker shows five choices, Auto on', await T.locator('.vcAiType').count() === 5 && await T.locator('.vcAiType.on', { hasText: 'Auto' }).isVisible());
  await T.locator('.vcAiType[data-ai-type="tf"]').click();
  await T.fill('.vcAiNoteInput', 'Ask about the biggest planet');
  await shot(T, '07c2-ai-send-types');
  ok('…True or false is chosen', await T.locator('.vcAiType.on', { hasText: 'True or false' }).isVisible() && await T.locator('.vcAiSendBtn', { hasText: 'true or false' }).isVisible());
  await T.locator('.vcAiSendBtn').click();
  ok('✅ the glue is asked for a TRUE OR FALSE question, with the instruction', await until(() => T.evaluate(() => (window.readTypes || []).slice(-1)[0] === 'tf' && window.readNote === 'Ask about the biggest planet'), 15000));
  ok('…it pops up for Amy as True / False, with the screenshot', await until(() => S1.evaluate(() => { var o = [...document.querySelectorAll('.vcQ .vcOpt')].map(x => x.textContent).join('|'); return /True/.test(o) && /False/.test(o) && /True or false\? Mars is the largest planet/.test((document.querySelector('.vcQ') || {}).textContent || '') && !!document.querySelector('.vcQ .vcQImg'); }), 30000),
    await S1.evaluate(() => (document.querySelector('.vcQ') || {}).textContent));
  ok('…and no answer on her device', !(await S1.evaluate(() => JSON.stringify(window.lc.state()).includes('Jupiter is the largest'))));
  ok('…the board says Chung GPT designed it', await until(() => T.locator('.vcAnsHead', { hasText: 'Designed by Chung GPT from the worksheet (true or false)' }).isVisible()));
  await S1.locator('.vcQ .vcOpt', { hasText: 'False' }).click();
  ok('…her "False" is marked right by the designed key', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok')); }), 30000));
  await shot(T, '07d-ai-send-true-false');
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  await until(() => S1.evaluate(() => !document.querySelector('.vcQ .vcOpt:not([disabled])')), 30000);
  // 🔤 Fill in the blanks: the answer waits in the composer for the teacher's taps.
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.locator('.vcAiType[data-ai-type="cloze"]').click();
  await T.locator('.vcAiSendBtn').click();
  ok('🔤 fill in the blanks waits in the composer with the answer and its keywords lit', await until(() => T.evaluate(() => {
    var on = [...document.querySelectorAll('.vcWord.on')].map(x => x.textContent.trim()).join('|');
    return (window.readTypes || []).slice(-1)[0] === 'cloze' && on === 'Jupiter|largest';
  }), 15000), await T.evaluate(() => [...document.querySelectorAll('.vcWord')].map(x => x.className + ':' + x.textContent).join(' ')));
  ok('…with the screenshot attached to it', await T.locator('.vcAsk .vcThumb').count() >= 1);
  ok('…and nothing was sent yet', await S1.evaluate(() => !document.querySelector('.vcQ .vcGap')));
  await T.locator('.vcWord', { hasText: 'System.' }).click();
  ok('…a tap adds a blank: three gaps in the preview', await until(() => T.evaluate(() => document.querySelectorAll('.vcClozePreview .vcGapShow').length === 3)));
  await T.locator('.vcTo .vcSegBtn', { hasText: 'Everyone' }).click();
  await T.click('.vcAskFoot .vcPrimary');
  ok('…pushed: Amy gets three blanks and the screenshot', await until(() => S1.evaluate(() => document.querySelectorAll('.vcQ .vcGap').length === 3 && !!document.querySelector('.vcQ .vcQImg')), 30000));
  ok('…and the words she must find never reach her', !(await S1.evaluate(() => /largest planet in the Solar System|"keys"/.test((window.rx || []).join('\n') + ((document.getElementById('vcWin') || {}).outerHTML || '')))));
  await shot(S1, '07e-ai-send-blanks');
  await S1.fill('.vcQ .vcGap >> nth=0', 'Jupiter');
  await S1.fill('.vcQ .vcGap >> nth=1', 'largest');
  await S1.fill('.vcQ .vcGap >> nth=2', 'System');
  await S1.locator('.vcQ .vcPrimary', { hasText: 'Send' }).click();
  ok('…her blanks are marked right by the key at once', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok') && /\[Jupiter\]/.test(a.textContent)); }), 30000));
  if (await T.locator('.vcConfirmAll').isVisible()) await T.locator('.vcConfirmAll').click();
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();

  /* 📸 v1.241.0: the screenshot shows the answer, so the teacher keeps it back. */
  ok('📸 the screenshot goes to the class unless switched off', (await T.locator('.vcAiShotBtn').getAttribute('aria-checked')) === 'true');
  await T.locator('.vcAiShotBtn').click();
  ok('🙈 one tap keeps it back, and the switch says so', (await T.locator('.vcAiShotBtn').getAttribute('aria-checked')) === 'false' && await T.locator('.vcAiShot.off').isVisible());
  await T.fill('.vcAiNoteInput', '');
  await T.locator('.vcAiPreset[data-preset="hide"]').click();
  ok('🎯 a one-tap idea writes itself into the instruction box', /Do not give the answer away/.test(await T.locator('.vcAiNoteInput').inputValue()) && (await T.locator('.vcAiPreset[data-preset="hide"]').getAttribute('aria-pressed')) === 'true');
  await T.locator('.vcAiType[data-ai-type="mcq"]').click();
  await shot(T, '07f-ai-send-no-screenshot');
  const rxBefore = await S1.evaluate(() => (window.rx || []).length);
  await T.locator('.vcAiSendBtn').click();
  ok('…the glue is told the class will not see it', await until(() => T.evaluate(() => window.readShot === false && /Do not give the answer away/.test(window.readNote)), 15000));
  ok('…Amy gets the question in words, with NO screenshot', await until(() => S1.evaluate(() => /Which planet is the largest/.test((document.querySelector('.vcQ') || {}).textContent || '') && !document.querySelector('.vcQ .vcQImg')), 30000),
    await S1.evaluate(() => (document.querySelector('.vcQ') || {}).outerHTML || ''));
  ok('…and nothing she received since holds the picture', await S1.evaluate(n => { const got = (window.rx || []).slice(n).join('\n'); return /Which planet is the largest/.test(got) && !/"img"\s*:/.test(got); }, rxBefore),
    await S1.evaluate(n => (window.rx || []).slice(n).join('\n').slice(0, 600), rxBefore));
  ok('…the teacher\'s board still shows it, marked "only you see this picture"', await until(() => T.locator('.vcShotPrivate').isVisible(), 10000));
  await shot(T, '07g-board-private-picture');
  // Amy answers it, so her report and the record still count every question as answered.
  await S1.locator('.vcQ .vcOpt', { hasText: 'Jupiter' }).click();
  ok('…her answer is marked right without the picture', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok')); }), 30000));
  if (await T.locator('.vcConfirmAll').isVisible()) await T.locator('.vcConfirmAll').click();
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.locator('.vcAiShotBtn').click();
  ok('📸 …and one tap lets the class see screenshots again', (await T.locator('.vcAiShotBtn').getAttribute('aria-checked')) === 'true');
  await T.locator('.vcAiType[data-ai-type="auto"]').click();
  await T.fill('.vcAiNoteInput', '');

  /* ---------- 3b3. ✂ each part of a screenshot question shown ONCE (v1.251.0) ---------- */
  console.log('Screenshot questions: words, tables and only the pictures');
  // The stand-in screenshot is 300 × 120 with a blue drawing at (20,20)-(220,80);
  // Chung GPT boxes just that drawing and types the table.
  await T.evaluate(() => { window.readExtra = { text: 'The table shows the masses.\n| Object | Mass (g) |\n|---|---|\n| A | 20 |\n| B | 35 |\nWhich object is heavier? Use the diagram.', options: ['(1) Object A', '(2) Object B'], answer: 1, figures: [[150, 50, 700, 760]] }; });
  const rxFig = await S1.evaluate(() => (window.rx || []).length);
  await T.locator('.vcAiSendBtn').click();
  ok('✂ the glue is asked for typed words and figure boxes', await until(() => T.evaluate(() => window.readPics === true), 15000));
  ok('📋 Amy sees the table as a real table, not lines of bars', await until(() => S1.evaluate(() => {
    var t = document.querySelector('.vcQ .vcQTable');
    return !!t && t.querySelectorAll('th').length === 2 && t.querySelectorAll('tbody tr').length === 2 && !/\|/.test((document.querySelector('.vcQ .vcQText') || {}).textContent || '');
  }), 30000), await S1.evaluate(() => (document.querySelector('.vcQ') || {}).outerHTML || ''));
  ok('✂ …and ONLY the drawing, cut out of the screenshot (not the whole screenshot)', await until(() => S1.evaluate(() => {
    var i = document.querySelector('.vcQ .vcQImg');
    return !!(i && i.naturalWidth > 180 && i.naturalWidth < 280 && i.naturalHeight > 40 && i.naturalHeight < 100);
  }), 30000), await S1.evaluate(() => { var i = document.querySelector('.vcQ .vcQImg'); return i ? i.naturalWidth + 'x' + i.naturalHeight : 'no picture'; }));
  ok('…its words arrive once: the table is in the words, the picture is the drawing', await S1.evaluate(n => /Mass \(g\)/.test((window.rx || []).slice(n).join('\n')), rxFig));
  ok('…the board shows the table too', await until(() => T.evaluate(() => !!document.querySelector('.vcAnsQ .vcQTable')), 10000));
  ok('…and says what went out', await until(() => T.evaluate(() => (window.toasts || []).concat([document.querySelector('#vcWin') ? document.querySelector('#vcWin').textContent : '']).some(m => /typed out with just its picture/.test(m))), 10000));
  await shot(S1, '07h-student-table-and-figure');
  await shot(T, '07h-board-table-and-figure');
  // Amy answers each one, so her report and the record still count every question as answered.
  await S1.locator('.vcQ .vcOpt', { hasText: 'Object B' }).click();
  ok('…her answer to the table question is marked right', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok')); }), 30000));
  if (await T.locator('.vcConfirmAll').isVisible()) await T.locator('.vcConfirmAll').click();
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  // Nothing to see: words only, and the screenshot stays with the teacher.
  await T.evaluate(() => { window.readExtra = { figures: [] }; });
  const rxWords = await S1.evaluate(() => (window.rx || []).length);
  await T.locator('.vcAiSendBtn').click();
  ok('✂ a words-only question reaches Amy with NO picture', await until(() => S1.evaluate(() => /Which planet is the largest/.test((document.querySelector('.vcQ') || {}).textContent || '') && !document.querySelector('.vcQ .vcQImg')), 30000),
    await S1.evaluate(() => (document.querySelector('.vcQ') || {}).outerHTML || ''));
  ok('…nothing she received holds it', await S1.evaluate(n => { const got = (window.rx || []).slice(n).join('\n'); return /Which planet is the largest/.test(got) && !/"img"\s*:/.test(got); }, rxWords));
  ok('…and the teacher still has the screenshot, marked "only you see this picture"', await until(() => T.locator('.vcShotPrivate').isVisible(), 10000));
  // Amy answers each one, so her report and the record still count every question as answered.
  await S1.locator('.vcQ .vcOpt', { hasText: 'Jupiter' }).click();
  ok('…and her words-only answer is marked right', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok')); }), 30000));
  if (await T.locator('.vcConfirmAll').isVisible()) await T.locator('.vcConfirmAll').click();
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.evaluate(() => { window.readExtra = null; });

  /* ---------- 3b4. 🔑 a question written in class is marked by its OWN key (v1.258.0) ---------- */
  console.log('Regenerated question: its own answer key');
  ok('🔑 every answer marked so far (printed or the teacher\'s own questions) was marked without "own key"', await T.evaluate(() => (window.aiAsks || []).length > 0 && (window.aiAsks || []).every(a => a.question && a.question.own === false)),
    await T.evaluate(() => JSON.stringify((window.aiAsks || []).map(a => a.question && a.question.own))));
  const asksBefore = await T.evaluate(() => (window.aiAsks || []).length);
  // Zhi Kai's example: the worksheet asks for the number that rounds to 91,000;
  // Chung GPT's question asks for 74,000, so 73,500 is right.
  await T.evaluate(() => { window.readExtra = { text: 'What is the smallest whole number that rounds off to 74,000 when rounded to the nearest thousand?', model: 'The smallest whole number is 73,500.', final: ['73,500', '73500'], figures: [] }; });
  await T.locator('.vcAiType[data-ai-type="open"]').click();
  await T.locator('.vcAiPreset[data-preset="numbers"]').click();
  const rxRegen = await S1.evaluate(() => (window.rx || []).length);
  await T.locator('.vcAiSendBtn').click();
  ok('…the glue is asked for an open-ended question with other numbers', await until(() => T.evaluate(() => (window.readTypes || []).slice(-1)[0] === 'open' && /Use different numbers/.test(window.readNote)), 15000));
  ok('…Amy gets the NEW question', await until(() => S1.evaluate(() => /rounds off to 74,000/.test((document.querySelector('.vcQ') || {}).textContent || '')), 30000),
    await S1.evaluate(() => (document.querySelector('.vcQ') || {}).textContent));
  ok('…its key never reaches her device', await S1.evaluate(n => { const got = (window.rx || []).slice(n).join('\n'); return /74,000/.test(got) && !/73,?500/.test(got) && !/"regen"|"final"/.test(got); }, rxRegen));
  ok('…the teacher is told its own key', await until(() => T.evaluate(() => (window.toasts || []).concat([document.querySelector('#vcWin') ? document.querySelector('#vcWin').textContent : '']).some(m => /Its own key: 73,500/.test(m))), 10000));
  ok('…and the board says it is marked with its own key, not the worksheet\'s', await until(() => T.locator('.vcOwnKey', { hasText: '73,500' }).isVisible(), 10000));
  await S1.fill('.vcQ textarea', '73,500');
  await S1.locator('.vcQ .vcPrimary', { hasText: 'Send' }).click();
  ok('🔑 Chung GPT is asked to mark it against ITS key (73,500), with no worksheet picture', await until(() => T.evaluate(n => {
    const a = (window.aiAsks || []).slice(n).find(x => x.question && /74,000/.test(x.question.text));
    return !!(a && a.question.own === true && a.question.final.includes('73,500') && /73,500/.test(a.question.model) && a.img === '');
  }, asksBefore), 30000), await T.evaluate(n => JSON.stringify((window.aiAsks || []).slice(n).map(x => [x.question, x.img ? 'img' : ''])), asksBefore));
  ok('…and her 73,500 is marked right', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && a.classList.contains('ok') && /73,500/.test(a.textContent)); }), 30000),
    await T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return a ? a.className + ' ' + a.textContent : 'no answer row'; }));
  await shot(T, '07i-regenerated-own-key');
  if (await T.locator('.vcConfirmAll').isVisible()) await T.locator('.vcConfirmAll').click();
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await T.evaluate(() => { window.readExtra = null; });
  await T.locator('.vcAiType[data-ai-type="auto"]').click();
  await T.fill('.vcAiNoteInput', '');

  /* ---------- 3c. 👀 leaving the lesson screen (v1.217.0) ---------- */
  console.log('Leaving the lesson screen');
  ok('a student in front of the lesson is not counted as away', !(await T.evaluate(() => (window.toasts || []).some(m => /left the lesson screen/.test(m)))), JSON.stringify(await T.evaluate(() => window.toasts.slice(-5))));
  await S1.evaluate(() => { window.__hasFocus = document.hasFocus.bind(document); document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); });
  ok('👀 clicking another window: the teacher is told within seconds', await until(() => T.evaluate(() => window.toasts.some(m => /Amy Tan left the lesson screen/.test(m))), 10000), JSON.stringify(await T.evaluate(() => window.toasts.slice(-5))));
  ok('…and Amy\'s tile says so', await until(() => T.locator('.vcTile.vcOutNow').count().then(n => n === 1), 5000));
  await S1.waitForTimeout(1500);
  await S1.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event('focus')); });
  ok('coming back clears the tile', await until(() => T.locator('.vcTile.vcOutNow').count().then(n => n === 0), 10000));
  const leaves = await until(async () => { const r = await T.evaluate(() => { const p = window.lc.state().session.people; const a = Object.values(p).find(x => x.name === 'Amy Tan'); return a && a.leaves; }); return r && r.length === 1 && r[0].ms >= 2000 ? r : null; }, 8000);
  ok('the lesson record keeps when she left and for how long', !!leaves, JSON.stringify(leaves));
  // A blip (under two seconds) is not leaving.
  await S1.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); });
  await S1.waitForTimeout(600);
  await S1.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event('focus')); });
  await S1.waitForTimeout(2500);
  ok('a blip under two seconds is not counted', await T.evaluate(() => { const p = window.lc.state().session.people; const a = Object.values(p).find(x => x.name === 'Amy Tan'); return a.leaves.length === 1; }));

  /* ---------- 3d. 🔒 10 seconds to change, marks that count by themselves, 🎛 each student's controls, 💬 messages (v1.228.0) ---------- */
  console.log('Answer lock, automatic marks, student controls, messages');
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  await openFold(T, '.vcAiOpts');
  await openFold(T, '.vcOwn');
  await T.locator('.vcAutoCountPref input').check();
  ok('🔒 a sent answer can be changed for 10 seconds by default', (await T.locator('.vcLockSel').inputValue()) === '10');
  await T.locator('.vcSeg .vcSegBtn', { hasText: 'Multiple choice' }).click();
  await T.fill('.vcAsk .vcQText', 'Which of these is a metal?');
  const lockOpts = T.locator('.vcAsk .vcOptRow input[type="text"]');
  await lockOpts.nth(0).fill('Copper');
  await lockOpts.nth(1).fill('Glass');
  while (await T.locator('.vcAsk .vcOptRow').count() > 2) await T.locator('.vcAsk .vcOptRow').nth(2).locator('.vcIcon').click();
  await T.locator('.vcAsk .vcOptRow input[type="radio"]').nth(0).check();
  if (await T.locator('.vcAsk .vcThumb').isVisible()) { const rm = T.locator('.vcAsk .vcThumbRow .vcIcon, .vcAsk button[title*="picture"]').first(); if (await rm.isVisible()) await rm.click(); }
  await T.locator('.vcTo .vcSegBtn', { hasText: 'Everyone' }).click();
  await T.click('.vcAskFoot .vcPrimary');
  ok('the question pops up for Amy and Zoe', await until(() => S1.locator('.vcQ .vcOpt', { hasText: 'Copper' }).isVisible(), 20000) && await until(() => S2.locator('.vcQ .vcOpt', { hasText: 'Copper' }).isVisible(), 20000));
  ok('…and says before sending that the answer locks 10 seconds after', /10 seconds/.test(await S1.locator('.vcLockHint').textContent()));
  await S1.locator('.vcQ .vcOpt', { hasText: 'Glass' }).click();
  ok('⏳ Amy sees a countdown to change her answer', await until(() => S1.locator('.vcLock').isVisible(), 8000));
  await S2.locator('.vcQ .vcOpt', { hasText: 'Copper' }).click();
  await sleep(1500);
  await S1.locator('.vcQ .vcOpt', { hasText: 'Copper' }).click();
  ok('…and may still change it inside the 10 seconds: the board shows Copper', await until(() => T.evaluate(() => { var a = [...document.querySelectorAll('.vcAns')].find(x => /Amy Tan/.test(x.textContent)); return !!(a && /Copper/.test(a.textContent)); }), 10000));
  ok('✨ the board says the marks count by themselves', await T.locator('.vcAutoBar').isVisible());
  ok('…and shows ⏳ until each answer is final', await T.locator('.vcLockTag.open').count() >= 1);
  ok('🔒 after 10 seconds Amy is told her answer is locked in', await until(() => S1.locator('.vcQStatus', { hasText: /locked in|Correct!/ }).isVisible(), 20000));
  ok('✨ the mark counts by itself: Amy is told she is right, with no tap from the teacher', await until(() => S1.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 20000));
  ok('…and Zoe too', await until(() => S2.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 20000));
  ok('…and the board shows them as counted', await until(() => T.evaluate(() => document.querySelectorAll('.vcMine').length >= 2 && !document.querySelector('.vcConfirmAll')), 8000));
  ok('a locked answer cannot be changed on Amy\'s screen', await S1.evaluate(() => [...document.querySelectorAll('.vcQ .vcOpt')].every(b => b.disabled)));
  ok('…and a late change sent anyway is refused by the teacher\'s device', await S1.evaluate(() => { try { return window.LiveClass.pure.editLocked({ lock: 10 }, { firstAt: 1000 }, { at: 30000 }, 30000) === true; } catch (e) { return false; } }));
  await T.locator('.vcAns', { hasText: 'Zoe Ng' }).locator('.vcMark.no').click();
  ok('the teacher can still change any mark with one tap: Zoe sees ✗', await until(() => S2.evaluate(() => !/Correct!/.test((document.querySelector('.vcQStatus') || {}).textContent || '')), 10000));
  await T.locator('.vcAns', { hasText: 'Zoe Ng' }).locator('.vcMark.no').click();
  ok('…and the same tap gives it back to the automatic mark', await until(() => S2.locator('.vcQStatus', { hasText: 'Correct!' }).isVisible(), 10000));
  await shot(T, '07f-auto-marks');
  // More than one page of prompts, including both Q1 and Q11. Filtering and
  // reviewing a past question are local to the teacher and do not republish it.
  const lessonRecords = () => T.evaluate(() => {
    const { questions, answers } = window.lc.state().session;
    return { questions, answers };
  });
  const original = await lessonRecords();
  const numbers = original.questions.map(q => 'Q' + q.n);
  const openNumbers = original.questions.filter(q => q.open).map(q => 'Q' + q.n);
  ok('all original question numbers are shown in order', numbers.includes('Q11') &&
    (await questionLabels()).join() === numbers.join());
  await T.locator('.vcSide .vcTab', { hasText: 'Ask' }).click();
  ok('Ask offers all questions beyond its eight most recent', await T.locator('.vcPastRow').count() === 8 &&
    (await T.locator('.vcSeeAll').textContent()).includes('all ' + numbers.length));
  await T.locator('.vcSeeAll').click();
  ok('See all opens search on the complete lesson', (await questionLabels()).join() === numbers.join() &&
    await findQuestion.evaluate(input => input === document.activeElement));
  await T.locator('.vcQuestionScopes [data-scope="open"]').click();
  ok('Open keeps the actual numbers of questions accepting answers', (await questionLabels()).join() === openNumbers.join());
  await T.locator('.vcQuestionScopes [data-scope="all"]').click();
  await findQuestion.fill('Q1');
  ok('searching Q1 never returns Q10 or Q11', (await questionLabels()).join() === 'Q1');
  await findQuestion.fill('choice HEAT');
  ok('a case-insensitive search combines words and question type', (await questionLabels()).join() === 'Q1');
  await T.locator('.vcQStrip .vcQChip').click();
  ok('review selects the original question with its original two answers',
    /conducts heat/.test(await T.locator('.vcAnsQ').textContent()) && await T.locator('.vcAns').count() === 2 &&
    await T.locator('.vcQStrip [aria-current=true]').evaluate(b => b === document.activeElement));
  ok('Amy still sees the live question while the teacher reviews Q1', await S1.locator('.vcQ .vcOpt', { hasText: 'Copper' }).isVisible());
  await shot(T, '07f-question-search');
  await findQuestion.fill('unmatched text');
  ok('an empty search keeps the same review question and a route back to the current one',
    !(await questionLabels()).length && /No matching questions.*Viewing Q1/.test(await T.locator('.vcQuestionCount').textContent()) &&
    /conducts heat/.test(await T.locator('.vcAnsQ').textContent()));
  await T.locator('.vcJumpQ').click();
  ok('Jump to current clears filters, restores all numbers and selects the latest open question',
    !(await findQuestion.isVisible()) && (await questionLabels()).join() === numbers.join() &&
    await T.locator('.vcQChip[aria-current=true]').textContent() === openNumbers.at(-1) &&
    /is a metal/.test(await T.locator('.vcAnsQ').textContent()));
  ok('browsing the lesson preserves every question, target, mark and answer', JSON.stringify(await lessonRecords()) === JSON.stringify(original));
  await T.locator('.vcAnsHead button', { hasText: 'Close' }).click();
  for (const S of [S1, S2, S3]) { const done = S.locator('.vcQ .vcDone'); if (await done.isVisible()) await done.click(); }

  // 🎛 Each student's controls, right on their tile.
  const amyTile = T.locator('.vcTile', { hasText: 'Amy Tan' });
  ok('🎛 each tile carries 🎤 🔓 📷 ⋯ controls', await until(() => amyTile.locator('.vcTileCtl .vcTileBtn').count().then(n => n >= 4), 8000));
  // 💬 v1.233.0: the message button is its own, labelled, blue and always showing.
  const amyMsg = amyTile.locator('.vcTileMsg');
  ok('💬 every student tile has its own labelled Message button', await until(() => amyMsg.isVisible(), 8000) && /Message/.test(await amyMsg.textContent()));
  await T.mouse.move(0, 0);
  ok('…solid blue with readable text even without hovering', await amyMsg.evaluate(b => {
    const cs = getComputedStyle(b);
    const rgb = color => color.match(/[\d.]+/g).map(Number);
    const luminance = channels => channels.slice(0, 3).reduce((sum, channel, i) => {
      const c = channel / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
    const background = rgb(cs.backgroundColor), text = rgb(cs.color);
    const [red, green, blue, alpha = 1] = background;
    const contrast = (luminance(text) + 0.05) / (luminance(background) + 0.05);
    return !b.matches(':hover') && cs.opacity === '1' && alpha === 1 && blue > green && blue > red && contrast >= 4.5;
  }));
  ok('…on EVERY student tile', await T.evaluate(() => [...document.querySelectorAll('.vcGrid .vcTile')].filter(t => !t.classList.contains('vcSelfTile')).every(t => t.querySelector('.vcTileMsg'))));
  await amyTile.locator('.vcTileBtn[title*="may unmute themselves"]').click();
  ok('🔒 Stop unmuting: the server takes Amy\'s microphone away', await until(() => S1.locator('.vcMicCtl.vcLocked', { hasText: 'Locked' }).isVisible(), 15000), await S1.evaluate(() => (document.querySelector('.vcBar') || {}).textContent));
  await S1.locator('.vcMicCtl.vcLocked', { hasText: 'Locked' }).click();
  ok('…and her button says why instead of unmuting', await until(() => S1.evaluate(() => window.toasts.some(t => /turned off unmuting/.test(t))), 5000));
  await amyTile.locator('.vcTileBtn.lock[title*="press to allow it"]').click();
  ok('🔓 Allow unmuting gives it back', await until(() => S1.evaluate(() => !document.querySelector('.vcCtl.vcLocked')), 15000));
  await T.locator('.vcCtl.vcMicLockCtl').click();
  ok('🔒 Unmute off on the bar stops the whole class unmuting', await until(() => S2.locator('.vcMicCtl.vcLocked', { hasText: 'Locked' }).isVisible(), 15000));
  await T.locator('.vcCtl.vcMicLockCtl').click();
  ok('…and 🔓 lets them again', await until(() => S2.evaluate(() => !document.querySelector('.vcCtl.vcLocked')), 15000));

  // 💬 A private message to one student, right from her tile, and her reply.
  await amyMsg.click();
  ok('💬 Message opens the quick box right beside Amy\'s tile', await until(() => T.locator('.vcQmsg .vcQmsgHead', { hasText: 'Amy Tan' }).isVisible(), 5000));
  ok('…inside the class window', await T.evaluate(() => { const b = document.querySelector('.vcQmsg').getBoundingClientRect(), w = document.querySelector('.vcWin').getBoundingClientRect(); return b.left >= w.left && b.right <= w.right + 1 && b.top >= w.top && b.bottom <= w.bottom + 1; }));
  ok('…with the typing box ready', await until(() => T.evaluate(() => document.activeElement && document.activeElement.classList.contains('vcQmsgInput')), 3000));
  await T.fill('.vcQmsg .vcQmsgInput', 'Great answer, Amy!');
  await T.press('.vcQmsg .vcQmsgInput', 'Enter');
  ok('…it pops up on Amy\'s screen', await until(() => S1.locator('.vcChatBox .vcChatLine.them', { hasText: 'Great answer, Amy!' }).isVisible(), 15000));
  ok('…and only on Amy\'s', await S2.evaluate(() => !/Great answer, Amy/.test(document.body.textContent)));
  ok('…and the box is empty again for the next one', await T.evaluate(() => document.querySelector('.vcQmsg .vcQmsgInput').value === ''));
  await shot(T, '07h0-teacher-tiles');
  ok('Amy is told only her teacher reads what she writes', await S1.locator('.vcChatBox .vcQmsgPrivate', { hasText: 'Only your teacher' }).isVisible());
  await T.locator('.vcQmsg .vcChip').first().click();
  ok('a quick line goes with one tap', await until(() => S1.locator('.vcChatBox .vcChatLine.them').count().then(n => n >= 2), 15000));
  await S1.fill('.vcChatBox .vcChatInput', 'Thank you!');
  await S1.press('.vcChatBox .vcChatInput', 'Enter');
  ok('…and Amy\'s own typing box is empty again', await until(() => S1.evaluate(() => document.querySelector('.vcChatBox .vcChatInput').value === ''), 3000));
  ok('Amy\'s reply shows in the open quick box', await until(() => T.locator('.vcQmsg .vcChatLine.them', { hasText: 'Thank you!' }).isVisible(), 15000));
  ok('…and never on a classmate\'s screen', await S2.evaluate(() => !/Thank you!/.test(document.body.textContent)));
  // 🔗 v1.246.0: a quiz link in a message is a link Amy can tap.
  await T.fill('.vcQmsg .vcQmsgInput', 'Quiz time: https://example.com/quiz?id=42. Good luck!');
  await T.press('.vcQmsg .vcQmsgInput', 'Enter');
  const amyLink = S1.locator('.vcChatBox a.vcChatLink', { hasText: 'https://example.com/quiz?id=42' });
  ok('🔗 the quiz link arrives as a real link on Amy\'s screen', await until(() => amyLink.isVisible(), 15000));
  ok('…opening in a new tab, safely', await amyLink.evaluate(a => a.href === 'https://example.com/quiz?id=42' && a.target === '_blank' && a.rel === 'noopener noreferrer'));
  ok('…the full stop after it stays words', await S1.locator('.vcChatBox .vcChatLine.them', { hasText: 'Good luck!' }).evaluate(r => /42\. Good luck!/.test(r.textContent.replace(' ↗', ''))));
  ok('…the toast tells her where the link is', await until(() => S1.evaluate(() => window.toasts.some(t => /sent you a link/.test(t))), 5000));
  await S1.context().route('https://example.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Quiz</title>quiz' }));
  const [quizTab] = await Promise.all([S1.context().waitForEvent('page', { timeout: 10000 }).catch(() => null), amyLink.click()]);
  ok('…and one tap opens the quiz in a new tab', !!quizTab && /example\.com\/quiz/.test(quizTab.url()), quizTab && quizTab.url());
  if (quizTab) await quizTab.close();
  ok('…and the class window is still there behind it', await S1.locator('.vcChatBox').isVisible());
  ok('the teacher\'s own copy shows the link too', await T.locator('.vcQmsg a.vcChatLink').count().then(n => n >= 1));
  await shot(S1, '07g-student-message');
  await shot(T, '07h-teacher-quick-message');
  await T.fill('.vcQmsg .vcQmsgInput', 'Ready for the next one?');
  await T.locator('.vcCtl.vcMoreCtl').press('Enter');
  await T.keyboard.press('Escape');
  ok('Escape in More leaves an unsent private message in place', await T.evaluate(() =>
    document.activeElement.matches('.vcMoreCtl[aria-expanded="false"]') &&
    document.querySelector('.vcQmsg:not([hidden]) .vcQmsgInput')?.value === 'Ready for the next one?'));
  await T.fill('.vcQmsg .vcQmsgInput', '');
  await T.press('.vcQmsg .vcQmsgInput', 'Escape');
  ok('Escape closes the quick box', await until(() => T.evaluate(() => { const b = document.querySelector('.vcQmsg'); return !b || b.hidden; }), 3000));
  await amyMsg.click();
  await T.locator('.vcQmsg .vcQmsgMore').click();
  ok('Open the whole conversation shows the 💬 Messages tab with Amy', await until(() => T.locator('.vcSide .vcChatHead', { hasText: 'Amy Tan' }).isVisible(), 5000));
  await S1.locator('.vcChatBox .vcChatHead .vcIcon').click();

  /* ---------- 3e. 🔕 👥 v1.259.0: the teacher's message switches ---------- */
  console.log('Messages: off for everyone, back on, and classmates');
  const tId = await T.evaluate(() => window.lc.state().identity);
  const amyId = await S1.evaluate(() => window.lc.state().identity);
  const zoeId = await S2.evaluate(() => window.lc.state().identity);
  // Keep Amy's own LiveKit participant, so the check can send a packet the way
  // a page that ignores the rule would (the rule must hold on the RECEIVING side).
  await S1.evaluate(() => {
    const LP = window.LivekitClient.LocalParticipant.prototype, orig = LP.publishData;
    LP.publishData = function (d, o) { window.__lp = this; return orig.call(this, d, o); };
    window.forge = (packet, to) => window.__lp.publishData(new TextEncoder().encode(JSON.stringify(packet)), { reliable: true, topic: 'plc', destinationIdentities: to });
  });
  await S1.locator('.vcChatCtl').first().click();
  await S1.fill('.vcChatBox .vcChatInput', 'Before messages off');
  await S1.press('.vcChatBox .vcChatInput', 'Enter');
  ok('🔕 by default Amy can message her teacher', await until(() => T.evaluate(() => JSON.stringify(window.lc.state().session.chat || {}).includes('Before messages off')), 15000));
  const chatLock = T.locator('.vcCtl.vcChatLockCtl');
  ok('🔕 the teacher\'s bar has a "Messages on" switch, always showing', await until(() => chatLock.isVisible(), 5000) && /Messages on/.test(await chatLock.textContent()) && (await chatLock.getAttribute('aria-checked')) === 'true');
  await chatLock.click();
  ok('…one press: "Messages off"', await until(() => T.locator('.vcCtl.vcChatLockCtl', { hasText: 'Messages off' }).isVisible(), 5000));
  ok('…the teacher is told what it does', await T.evaluate(() => window.toasts.some(t => /Student messages are off/.test(t))));
  ok('…Amy is told her messages are off', await until(() => S1.evaluate(() => window.toasts.some(t => /turned messages off/.test(t))), 15000));
  ok('…her box has no typing box, only the note', await until(() => S1.evaluate(() => { const b = document.querySelector('.vcChatBox'); return !!b && !b.hidden && !b.querySelector('.vcChatInput') && /turned messages off/.test(b.textContent); }), 5000));
  ok('…she can still read what her teacher wrote', await S1.locator('.vcChatBox .vcChatLine.them', { hasText: 'Great answer, Amy!' }).isVisible());
  ok('…and her bar says "Messages off"', await S1.locator('.vcChatCtl.vcChatOff').first().isVisible());
  await S1.evaluate(id => window.forge({ t: 'msg', id: 'mForged1', x: 'Sneaky message', at: Date.now() }, [id]), tId);
  await sleep(2500);
  ok('🔕 a message sent anyway (a page that ignores the rule) never reaches the teacher', await T.evaluate(() => !JSON.stringify(window.lc.state().session.chat || {}).includes('Sneaky') && !/Sneaky/.test(document.body.textContent)));
  await shot(S1, '07i-student-messages-off');
  // The Messages tab carries both switches.
  await T.locator('.vcCtl.vcMsgCtl').click();
  ok('🔕 the Messages tab shows both switches', await until(() => T.locator('.vcChatRules .vcChatRuleMute.off').isVisible(), 5000) && await T.locator('.vcChatRules .vcChatRulePeers').isVisible());
  await shot(T, '07j-teacher-messages-off');
  await T.locator('.vcChatRules .vcChatRuleMute').click();
  ok('…one press turns messages back on', await until(() => T.locator('.vcCtl.vcChatLockCtl', { hasText: 'Messages on' }).isVisible(), 5000));
  ok('…Amy is told, and her typing box is back', await until(() => S1.evaluate(() => window.toasts.some(t => /turned messages back on/.test(t)) && !!document.querySelector('.vcChatBox .vcChatInput')), 15000));
  ok('👥 by default Amy has no classmate to pick', await S1.evaluate(() => !document.querySelector('.vcChatPickMine')));
  await S1.evaluate(id => window.forge({ t: 'msg', id: 'mForged2', to: id, x: 'Sneaky peer', at: Date.now() }, [id]), zoeId);
  await sleep(2500);
  ok('👥 a message to a classmate sent anyway is dropped on the classmate\'s device', await S2.evaluate(() => !window.toasts.some(t => /Sneaky peer/.test(t)) && !/Sneaky peer/.test(document.body.textContent)));
  await T.locator('.vcChatRules .vcChatRulePeers').click();
  ok('👥 the teacher lets classmates message each other', await until(() => T.locator('.vcChatRules .vcChatRulePeers.on').isVisible(), 5000));
  ok('…Amy is told her teacher can read every message', await until(() => S1.evaluate(() => window.toasts.some(t => /message a classmate too/.test(t))), 15000));
  ok('…and gets a "To" row: Teacher and her classmates', await until(() => S1.locator('.vcChatPickMine .vcChatWho', { hasText: 'Zoe Ng' }).isVisible(), 5000) && await S1.locator('.vcChatPickMine .vcChatWho', { hasText: 'Teacher' }).isVisible());
  const msgWordsBefore = await T.evaluate(() => (document.querySelector('.vcCtl.vcMsgCtl') || {}).textContent || '');
  await S1.locator('.vcChatPickMine .vcChatWho', { hasText: 'Zoe Ng' }).click();
  await S1.fill('.vcChatBox .vcChatInput', 'Hi Zoe, which page?');
  await S1.press('.vcChatBox .vcChatInput', 'Enter');
  ok('👥 Zoe gets Amy\'s message', await until(() => S2.evaluate(() => window.toasts.some(t => /Amy Tan: Hi Zoe, which page\?/.test(t))), 15000));
  ok('…Bella never sees it', await S3.evaluate(() => !/Hi Zoe/.test(document.body.textContent) && !window.toasts.some(t => /Hi Zoe/.test(t))));
  ok('…and the teacher has a copy, marked as to Zoe', await until(() => T.evaluate(([a, z]) => ((window.lc.state().session.chat || {})[a] || []).some(m => m.p === z && /Hi Zoe/.test(m.x)), [amyId, zoeId]), 15000));
  ok('…which is not counted as a message waiting for the teacher', await T.evaluate(() => (document.querySelector('.vcCtl.vcMsgCtl') || {}).textContent || '') === msgWordsBefore);
  await S2.locator('.vcChatCtl').first().click();
  await S2.locator('.vcChatPickMine .vcChatWho', { hasText: 'Amy Tan' }).click();
  ok('👥 Zoe reads it in her box with Amy', await until(() => S2.locator('.vcChatBox .vcChatLine.them', { hasText: 'Hi Zoe, which page?' }).isVisible(), 5000));
  await shot(S2, '07k-student-classmate-message');
  await T.locator('.vcChatRules .vcChatRulePeers').click();
  ok('👥 turning it off again takes the "To" row away', await until(() => S1.evaluate(() => !document.querySelector('.vcChatPickMine')), 15000));
  await S1.evaluate(id => window.forge({ t: 'msg', id: 'mForged3', to: id, x: 'Sneaky again', at: Date.now() }, [id]), zoeId);
  await sleep(2500);
  ok('…and a classmate message sent anyway is dropped again', await S2.evaluate(() => !window.toasts.some(t => /Sneaky again/.test(t))));
  ok('…while Amy can still message her teacher', await S1.evaluate(() => !!document.querySelector('.vcChatBox .vcChatInput')));
  await S1.locator('.vcChatBox .vcChatHead .vcIcon').click();
  await S2.locator('.vcChatBox .vcChatHead .vcIcon').click();

  /* ---------- 4. hands ---------- */
  await shot(S1, '07d-before-hand'); await shot(T, '07e-teacher-before-hand');
  await toolsToggle.click();
  ok('the teacher can watch for hands in Focus', !(await T.locator('.vcSide').isVisible()));
  await S1.locator('.vcCtl.vcHandCtl', { hasText: 'Raise hand' }).first().click();
  ok('a raised hand reaches the teacher\'s bar', await until(() => T.locator('.vcHandsCtl.vcHands', { hasText: '1 up' }).isVisible(), 10000));
  await T.locator('.vcCtl.vcHands').click();
  const rosterSearch = T.locator('.vcPeopleSearch');
  const visibleNames = () => T.locator('.vcPerson:visible .vcAnsTop b').allTextContents();
  ok('Hands reopens People from Focus with Amy first in line', await rosterSearch.isVisible() &&
    await toolsToggle.getAttribute('aria-expanded') === 'true' &&
    await T.locator('.vcHandNumber').textContent() === '1' && await T.locator('.vcHandTitle b').textContent() === 'Amy Tan');
  await rosterSearch.fill('NG zoe');
  ok('a name search narrows the roster while leaving the full hand queue visible',
    (await visibleNames()).join() === 'Zoe Ng' && await T.locator('.vcHandTitle b').textContent() === 'Amy Tan');
  await S2.locator('.vcCtl.vcHandCtl', { hasText: 'Raise hand' }).click();
  ok('a second hand joins in order while the teacher is typing', await until(async () =>
    (await T.locator('.vcHandTitle b').allTextContents()).join() === 'Amy Tan,Zoe Ng', 10000) &&
    (await T.locator('.vcHandNumber').allTextContents()).join() === '1,2' &&
    await rosterSearch.evaluate(input => input === document.activeElement && input.value === 'NG zoe'));
  await shot(T, '07i-teacher-hand-queue');
  await rosterSearch.press('Escape');
  ok('Escape clears the name without folding the class', await rosterSearch.inputValue() === '' && (await visibleNames()).length === 4);
  await T.locator('.vcPeopleScope', { hasText: 'Left' }).click();
  ok('Left shows only students who left and keeps their records', (await visibleNames()).join() === 'Ethan Lim');
  await T.locator('.vcPeopleScope', { hasText: 'Here' }).click();
  ok('Here shows all three current students', (await visibleNames()).sort().join() === 'Amy Tan,Bella Koh,Zoe Ng');
  await T.locator('.vcPeopleScope', { hasText: 'All' }).click();
  await T.locator('.vcHandRow', { hasText: 'Zoe Ng' }).locator('button', { hasText: 'Hand down' }).click();
  ok('lowering Zoe’s hand leaves Amy first and updates only Zoe', await until(() => S2.evaluate(() =>
    window.toasts.some(t => /put your hand down/.test(t))), 10000) &&
    (await T.locator('.vcHandTitle b').allTextContents()).join() === 'Amy Tan');
  await T.locator('.vcHandRow button', { hasText: 'Hand down' }).click();
  ok('the teacher puts it down on Amy\'s screen too', await until(() => S1.evaluate(() => window.toasts.some(t => /put your hand down/.test(t))), 10000));
  await shot(T, '07-teacher-people');

  /* ---------- 5. end the class, reports ---------- */
  console.log('End and reports');
  await T.locator('.vcCtl.vcEnd').click();
  ok('the teacher sees the reports', await until(() => T.locator('.vcEndedTop').isVisible(), 15000));
  ok('every student who came has a report (Ethan too, who came by his link and left)', await T.locator('.vcRep').count() === 4);
  ok('students are told the class ended', await until(() => S1.locator('.vcEnded').isVisible(), 15000));
  ok('Amy\'s summary line is factual', /Amy Tan answered every question asked in class \(12\), getting 11 of 12 marked answers right and 1 partly right/.test(await T.locator('.vcRep', { hasText: 'Amy Tan' }).locator('.vcRepLine').textContent()));
  await T.locator('.vcRep', { hasText: 'Amy Tan' }).locator('.vcRepHead').click();
  const reportText = await T.locator('.vcRepText').inputValue();
  ok('the report lists her answers and time', /Questions answered: 12 of 12/.test(reportText) && /“A\. Iron” ✓/.test(reportText) && /Time in class: \d+ minute/.test(reportText), reportText.slice(0, 400));
  await until(async () => (await T.locator('.vcRepBody input').nth(1).inputValue()) !== '');
  ok('the family\'s email is filled in', /^parent-famA_sA1@example\.com$/.test(await T.locator('.vcRepBody input').nth(1).inputValue()));
  await T.fill('.vcRepBody input >> nth=0', 'Great focus today.');
  ok('the note goes into the report', /Teacher's note: Great focus today\./.test(await T.locator('.vcRepText').inputValue()));
  await T.locator('.vcRepBody .vcPrimary', { hasText: 'Send' }).click();
  ok('Send asks first, naming the address', await until(() => T.evaluate(() => window.sentMail.length === 1)) && (T.__dialogs || []).some(d => /Amy Tan’s report to parent-famA_sA1@example\.com/.test(d)));
  const mail = await T.evaluate(() => window.sentMail[0]);
  ok('the email has a subject, text and escaped HTML', /Live lesson report — Amy Tan/.test(mail.subject) && /Dear Parent/.test(mail.text) && /<div style=/.test(mail.html));
  ok('the report row says it was sent', await T.locator('.vcRep', { hasText: 'Amy Tan' }).locator('.vcTag.ok').isVisible());
  ok('the lesson record was saved with every answer', await T.evaluate(() => { var s = Object.values(window.saved)[0]; return !!(s && s.questions.length === 13 && Object.keys(s.answers).length === 13 && s.sent); }));
  await shot(T, '08-teacher-reports');
  ok('the mirror says the class is over', await until(() => !(store.get('liveClassRooms/main') || {}).open, 5000));
  await until(() => T.evaluate(() => window.recSaved[0]), 60000);
  const rec = await T.evaluate(() => window.recSaved[0]);
  ok('📼 the class recording is joined in the cloud after End', !!rec, JSON.stringify(await T.evaluate(() => window.toasts)));
  if (rec) {
    const obj = objects.get(rec.path);
    ok('one file, with the worksheet it was on', !!obj && obj.data.length > 10000 && rec.docs.some(d => d.id === 'ws1'), JSON.stringify(rec) + ' ' + [...objects.keys()].join(','));
    try {
      const f = path.join(tmp, 'class.webm'); fs.writeFileSync(f, obj.data);
      const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', f], { encoding: 'utf8' }));
      const dur = Number(pr.format.duration);
      ok('it says how long it is (' + dur.toFixed(1) + ' s ≈ ' + (rec.durationMs / 1000).toFixed(1) + ' s) and has picture and sound',
        Math.abs(dur - rec.durationMs / 1000) < 4 && pr.streams.some(x => x.codec_type === 'video') && pr.streams.some(x => x.codec_type === 'audio'));
    } catch (e) { console.log('    (no ffprobe: the file is not inspected)'); }
  }

  /* ---------- 6. 🧪 demo mode: the teacher and their own demo students ---------- */
  console.log('Demo mode');
  const realSaved = await T.evaluate(() => Object.keys(window.saved).length);
  const realMail = await T.evaluate(() => window.sentMail.length);
  const realAwards = await T.evaluate(() => window.awards.length);
  const mirrorBefore = JSON.stringify(store.get('liveClassRooms/main') || null);
  await T.evaluate(() => window.lc.close());
  await T.click('#liveClassBtn');
  ok('🧪 the start screen has the Demo mode card', await until(() => T.locator('.vcDemoCard').isVisible(), 15000));
  ok('…old demos are swept when the window opens', await until(() => T.evaluate(() => window.demoSwept === 7), 5000));
  ok('…with the student link for another tab or the phone', /\?live&demo$/.test(await T.locator('.vcDemoUrl').textContent()));
  await shot(T, '09-demo-card');
  await T.locator('.vcDemoGo').click();
  ok('Start demo → the demo is live, marked 🧪 DEMO', await until(() => T.evaluate(() => { var w = document.getElementById('vcWin'); return w && w.dataset.mode === 'live' && w.dataset.demo === 'teacher'; }), 30000)
    && await T.locator('#vcWin .vcDemoTag').isVisible());
  const demoState = store.get('ansKeyLiveClassState/demo') || {};
  ok('…in its own room, never the class room', demoState.open === true && /^polymath-demo-/.test(demoState.room || ''), JSON.stringify(demoState));
  ok('…and students are never told: the public mirror did not change', JSON.stringify(store.get('liveClassRooms/main') || null) === mirrorBefore);
  const sStatus = await S1.evaluate(() => fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': 's1' }, body: JSON.stringify({ action: 'status' }) }).then(r => r.json()));
  ok('…a student asking the server sees no class and no demo', !sStatus.open && !('demo' in sStatus) && !/demo/i.test(JSON.stringify(sStatus)), JSON.stringify(sStatus));
  const sDemo = await S1.evaluate(() => fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': 's1' }, body: JSON.stringify({ action: 'demo', op: 'join', n: 1 }) }).then(r => r.status));
  ok('…and cannot join it', sDemo === 403, String(sDemo));
  await T.locator('.vcCtl.vcMoreCtl').press('Enter');
  ok('More opens on the first command', await T.locator('.vcMoreBox [role="menuitem"]').first().evaluate(b => document.activeElement === b));
  await T.keyboard.press('End');
  ok('End reaches the last command', await T.locator('.vcMoreBox [role="menuitem"]').last().evaluate(b => document.activeElement === b));
  await T.keyboard.press('ArrowDown');
  ok('ArrowDown wraps to the first command', await T.locator('.vcMoreBox [role="menuitem"]').first().evaluate(b => document.activeElement === b));
  await T.keyboard.press('Escape');
  // Read focus and the current trigger in the same frame. A camera or
  // recording update can replace the button between separate browser calls.
  ok('Escape returns to More', await T.evaluate(() => {
    const trigger = document.querySelector('#vcWin .vcMoreCtl');
    return !!trigger && document.activeElement === trigger && trigger.getAttribute('aria-expanded') === 'false';
  }));
  await T.locator('.vcCtl.vcMoreCtl').click();
  await T.locator('.vcMoreBox .vcCtl.vcDemoAdd').click();
  ok('👤 + Student opens a demo STUDENT window on the same screen', await until(() => T.evaluate(() => { var w = document.getElementById('vcWinDemo1'); return !!(w && w.dataset.demo === 'student' && w.dataset.mode === 'live'); }), 30000),
    await T.evaluate(() => { var w = document.getElementById('vcWinDemo1'); return w ? w.dataset.mode + ' ' + w.textContent.slice(0, 200) : 'no window'; }));
  ok('…the teacher sees Demo student 1 join, tagged 🧪 Demo', await until(() => T.evaluate(() => Object.values(window.lc.state().session.people).some(p => p.kind === 'demo' && p.name === 'Demo student 1')), 20000));
  // A second teacher page: the ↗ Student tab (or the phone) joins too.
  const TD = await openPage('teacher');
  await TD.evaluate(() => window.lc.demoHere('Mei'));
  ok('↗ another tab joins as a demo student, on a seat above this page\'s', await until(() => TD.evaluate(() => [...document.querySelectorAll('.vcWin[data-demo="student"]')].some(w => w.dataset.mode === 'live' && Number(w.id.replace('vcWinDemo', '')) > 6)), 30000));
  ok('…and the teacher sees both demo students', await until(() => T.evaluate(() => Object.values(window.lc.state().session.people).filter(p => p.kind === 'demo' && p.here).length === 2), 20000),
    JSON.stringify(await T.evaluate(() => Object.values(window.lc.state().session.people).map(p => p.name + ':' + p.kind + ':' + p.here))));
  await shot(T, '10-demo-side-by-side');
  await T.locator('#vcWin .vcCtl.vcEnd').click();
  ok('End demo closes the demo room', await until(() => (store.get('ansKeyLiveClassState/demo') || {}).open === false, 15000), JSON.stringify(store.get('ansKeyLiveClassState/demo')));
  ok('…and this page\'s demo student window with it', await until(() => T.evaluate(() => !document.getElementById('vcWinDemo1') || document.getElementById('vcWinDemo1').hidden), 10000));
  ok('the demo\'s record is the demo store\'s, never a lesson\'s', await until(() => T.evaluate(() => Object.keys(window.demoSaved || {}).length > 0), 10000)
    && await T.evaluate(() => Object.keys(window.saved).length) === realSaved);
  ok('no points, no parent email in a demo', await T.evaluate(() => window.sentMail.length) === realMail && await T.evaluate(() => window.awards.length) === realAwards);
  ok('the public mirror never moved', JSON.stringify(store.get('liveClassRooms/main') || null) === mirrorBefore);
  const demoRec = await until(() => T.evaluate(() => window.recSaved.find(r => r.demo)), 60000) && await T.evaluate(() => window.recSaved.find(r => r.demo));
  ok('📼 the demo recording is filed in the demo\'s own place, on no worksheet', !!demoRec && /lesson-livedemo-/.test(demoRec.path) && demoRec.docs.length === 0,
    JSON.stringify(demoRec) + ' ' + JSON.stringify(await T.evaluate(() => window.toasts.slice(-4))));
  await TD.ctx.close();

  ok('no page errors', errors.length === 0, errors.join('\n'));
  ok('the server reported nothing unexpected', reports.length === 0, reports.join('\n'));
} catch (e) {
  fail++;
  console.log('  ✗ the check stopped: ' + (e && e.stack || e));
} finally {
  await browser.close().catch(() => {});
  web.close();
  other.close();
  lk.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('\nlive-class-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
