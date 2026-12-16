// 📅 /live always points at the nearest lesson (v1.257.0) — in real Chromium,
// on iPad-sized screens, against the REAL functions/live-class.js service
// (fake Firestore and sign-in, a clock the check moves). No LiveKit needed:
// it stops at the door ("Who are you?" / the waiting room), which is where
// Zhi Kai's iPad was told "This class is not on today".
//
//   PW=/path/to/playwright/index.mjs SHOTS=/dir node tools/live-next-lesson-check.mjs
//
// 1. Wednesday 2:54pm the teacher opens a class for MONDAY's lesson (what
//    happened on 16 Dec 2026). A child on an iPad is shown today's 5pm lesson
//    and a count down, never "not on today".
// 2. 4:10pm (the 5pm lesson's waiting window): Check again → the class has
//    followed the 5pm lesson and the child gets "Who are you?".
// 3. A class the teacher let students into on another day is left alone.
// 4. Wednesday 9pm, nothing open: the next lesson is Saturday 9am and the page
//    says "Opening Sat 19 Dec at 8:00am".
// 5. A class left open since yesterday closes by itself; the waiting room opens.
// Each at 768x1024, 1024x768, 1024x1366 and 1366x1024: the window fits the screen.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(ROOT, 'functions', 'package.json'));
const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';

const SHOTS = process.env.LN_SHOTS || process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  s.on('error', reject);
});

/* ---------- the server: the real service, a fake Firestore, a moving clock ---------- */
const lcServer = require('./live-class');
const { APP_ID, TEACHER_EMAIL } = require('./live-service');
const ROSTER = {
  'officeFamilies/famA': { status: 'active', email: 'tan@example.com', students: [
    { id: 'sA1', name: 'Amy Tan', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2', mode: 'Online' }] }
  ] },
  'officeFamilies/famB': { status: 'active', email: 'lim@example.com', students: [
    { id: 'sB1', name: 'Ethan Lim', level: 'P6', status: 'active', classes: [{ slotId: 'SAT-1' }] }
  ] },
  'schedule_config/main': { slots: { 'WED-2': { level: 'P5', subject: 'Math' }, 'SAT-1': { level: 'P6', subject: 'Science' }, 'MON-1': { level: 'P4', subject: 'Math' } } }
};
let store = new Map();
function reset() { store = new Map(Object.entries(JSON.parse(JSON.stringify(ROSTER)))); }
reset();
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
  kid: { uid: 'anon-kid', firebase: { sign_in_provider: 'anonymous' } }
};
const SG = h => h * 3600000;
// Wednesday 16 Dec 2026 in Singapore (UTC+8), as Date.UTC wall times.
const at = (day, hh, mm) => Date.UTC(2026, 11, day, hh - 8, mm || 0);
let clockMs = at(16, 14, 54);
const service = lcServer.createLiveClassService({
  auth: { async verifyIdToken(tok) { const u = USERS[tok]; if (!u) throw new Error('bad token'); return u; },
    async getUserByEmail() { return { uid: 'teacher', emailVerified: true }; } },
  appCheck: { async verifyToken() { return { appId: APP_ID }; } },
  db: fakeDb, master: () => 'master-secret-from-secret-manager-0123456789', now: () => clockMs, lessonClock: () => clockMs,
  fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"participants":[]}' }), report: () => {}
});
async function api(who, body) {
  const headers = { origin: 'https://polymathlc.github.io', authorization: 'Bearer ' + who, 'x-firebase-appcheck': 'ac', 'content-type': 'application/json' };
  const raw = JSON.stringify(body);
  const req = { body, method: 'POST', rawBody: Buffer.from(raw), get: n => headers[n.toLowerCase()] };
  const res = { statusCode: 200, set() { return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
  await service.handler(req, res);
  return res;
}

const KEYS = { action: 'configure', url: 'wss://polymath-abc.livekit.cloud', apiKey: 'APIabc123XYZ', apiSecret: 'polymath-check-secret-0123456789abcdefghijklmnop', check: false };
const mirror = () => store.get('liveClassRooms/main') || {};
const state = () => store.get('ansKeyLiveClassState/main') || {};

/* ---------- first, the server alone (runs even without a browser) ---------- */
console.log('server');
{
  reset(); clockMs = at(16, 14, 54);
  await api('teacher', KEYS);
  const o = await api('teacher', { action: 'open', slot: 'MON-1' });
  ok('Wed 2:54pm, a class opened for Monday\'s lesson: its door is shut (what the iPad met)', o.body.gate && o.body.gate.reason === 'other_day', JSON.stringify(o.body.gate));
  clockMs = at(16, 15, 0);
  let r = await api('kid', { action: 'lobby' });
  ok('3pm: a child is told about today\'s 5pm lesson, opening at 4pm', r.body.wrongDay === true && r.body.next && r.body.next.slot === 'WED-2' && r.body.next.opensAt === at(16, 16, 0), JSON.stringify(r.body));
  ok('3pm: the class is not moved yet', state().slot === 'MON-1');
  clockMs = at(16, 16, 10);
  r = await api('kid', { action: 'lobby' });
  ok('4:10pm: the class follows the 5pm lesson, same room', r.body.moved === true && state().slot === 'WED-2' && state().epoch === o.body.epoch && mirror().slot === 'WED-2', JSON.stringify(r.body));
  r = await api('kid', { action: 'roster' });
  ok('4:10pm: the door is open for the 5pm lesson', r.body.gate && r.body.gate.open === true, JSON.stringify(r.body.gate));
}
{
  reset(); clockMs = at(16, 14, 54);
  await api('teacher', KEYS);
  await api('teacher', { action: 'open', slot: 'MON-1' });
  await api('teacher', { action: 'letin', on: true });
  clockMs = at(16, 16, 10);
  const r = await api('kid', { action: 'lobby' });
  ok('a class the teacher let students into is left as it is', !r.body.moved && state().slot === 'MON-1' && state().letIn === true, JSON.stringify(r.body));
}
{
  reset();
  store.set('ansKeyLiveClassState/main', { open: false, epoch: 1, startedAt: at(16, 17, 0), closedAt: at(16, 18, 45), slot: 'WED-2' });
  clockMs = at(16, 21, 0);
  const r = await api('kid', { action: 'lobby' });
  ok('Wed 9pm: the next lesson is Saturday 9am, waiting room from 8am', r.body.next && r.body.next.slot === 'SAT-1' && r.body.next.opensAt === at(19, 8, 0), JSON.stringify(r.body));
}
{
  reset(); await api('teacher', KEYS);
  clockMs = at(16, 17, 0);
  await api('teacher', { action: 'open', slot: 'WED-2' });
  clockMs = at(19, 8, 10);
  const st = await api('kid', { action: 'status' });
  ok('Saturday 8:10am: the class left open since Wednesday has closed by itself', st.body.open === false, JSON.stringify(st.body));
  const r = await api('kid', { action: 'lobby' });
  ok('Saturday 8:10am: Saturday\'s waiting room opens', r.body.lobbyOpened === true && state().slot === 'SAT-1' && state().lobby === true, JSON.stringify(r.body));
}

let chromium, devices;
try { ({ chromium, devices } = await import(PW)); }
catch (e) { console.log('\nlive-next-lesson-check: no Playwright at ' + PW + ' — browser part skipped. ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }

const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Live class — next lesson check</title>
<style>:root{--bg:#fff;--ink:#1a1a1a;--ink-soft:#55554f;--ink-faint:#8a8a84;--accent:#ffe0b2;--accent-strong:#ffcc80;--accent-deep:#e8a54b;--line:#ececea;--danger:#e53935;--ok:#43a047;--radius:14px;--font:-apple-system,'Segoe UI',sans-serif}
body{margin:0;font-family:var(--font);background:#eceae6;height:100vh}#liveClassBtn{position:fixed;left:12px;top:12px}</style>
<link rel="stylesheet" href="/live-class.css"><link rel="stylesheet" href="/live-lesson.css"><link rel="stylesheet" href="/live-people.css">
</head><body><button id="liveClassBtn">🎥 Live class</button>
<script src="/live-class.js"></script>
<script>
function call(action, body) {
  return fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': 'kid' }, body: JSON.stringify(Object.assign({}, body || {}, { action: action })) })
    .then(function (r) { return r.json().then(function (d) { if (!r.ok) { var e = new Error((d.error && d.error.message) || 'HTTP ' + r.status); e.code = d.error && d.error.code; throw e; } return d; }); });
}
window.lc = LiveClass.create({
  role: function () { return 'student'; }, call: call, toast: function () {},
  button: function () { return document.getElementById('liveClassBtn'); },
  onMirror: function (cb) { var stop = false, last = '#'; (function poll() { if (stop) return; fetch('/mirror').then(function (r) { return r.text(); }).then(function (t) { if (t !== last) { last = t; cb(JSON.parse(t)); } }, function () {}).then(function () { setTimeout(poll, 800); }); })(); return function () { stop = true; }; },
  slots: function () { return Promise.resolve([]); }, classLink: function () { return location.origin + '/?live'; },
  loadSession: function () { return Promise.resolve(null); }, saveSession: function () { return Promise.resolve(); },
  currentDoc: function () { return { id: 'ws1', name: 'Worksheet 1' }; }
});
document.getElementById('liveClassBtn').addEventListener('click', function () { window.lc.open(); });
window.lc.roleChanged();
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const web = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HARNESS); }
    if (url.pathname === '/mirror') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(store.get('liveClassRooms/main') || null)); }
    if (url.pathname === '/api') {
      let raw = ''; for await (const c of req) raw += c;
      const out = await api(req.headers['x-who'] || '', JSON.parse(raw || '{}'));
      res.writeHead(out.statusCode, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(out.body || {}));
    }
    const file = path.join(ROOT, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
const port = await freePort();
await new Promise(r => web.listen(port, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + port;

let browser;
try { browser = await chromium.launch({ channel: 'chromium' }); }
catch (e) {
  try { browser = await chromium.launch(); }
  catch (e2) { web.close(); console.log('\nlive-next-lesson-check: Chromium is not installed — browser part skipped. ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
}
const IPAD = (devices && devices['iPad (gen 7)']) || {};
const SIZES = [
  { name: 'iPad portrait 768x1024', viewport: { width: 768, height: 1024 } },
  { name: 'iPad landscape 1024x768', viewport: { width: 1024, height: 768 } },
  { name: 'iPad Pro portrait 1024x1366', viewport: { width: 1024, height: 1366 } },
  { name: 'iPad Pro landscape 1366x1024', viewport: { width: 1366, height: 1024 } }
];
const errors = [];
async function kidOn(size) {
  const ctx = await browser.newContext({ userAgent: IPAD.userAgent, deviceScaleFactor: 2, isMobile: true, hasTouch: true, viewport: size.viewport, timezoneId: 'America/Los_Angeles' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(size.name + ': ' + e));
  await page.goto(BASE + '/');
  await page.tap('#liveClassBtn');
  return page;
}
const winText = page => page.evaluate(() => (document.getElementById('vcWin') || document.body).innerText);
async function waitFor(page, re, ms = 8000) {
  const end = Date.now() + ms;
  let t = '';
  while (Date.now() < end) { t = await winText(page); if (re.test(t)) return t; await sleep(150); }
  return t;
}
async function fits(page) {
  return page.evaluate(() => {
    const w = document.getElementById('vcWin');
    if (!w) return { ok: false, why: 'no window' };
    const r = w.getBoundingClientRect();
    const sw = document.documentElement.scrollWidth;
    return { ok: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && sw <= innerWidth + 1, why: JSON.stringify({ r: [r.left, r.top, r.right, r.bottom], vw: innerWidth, vh: innerHeight, sw }) };
  });
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const slug = s => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase();

for (const size of SIZES) {
  console.log('\n' + size.name);
  /* 1 + 2: Monday's lesson opened on a Wednesday afternoon. */
  reset();
  clockMs = at(16, 14, 54);
  await api('teacher', KEYS);
  const opened = await api('teacher', { action: 'open', slot: 'MON-1' });
  ok('the teacher\'s class is Monday\'s lesson, door shut (the reported state)', opened.body.gate && opened.body.gate.reason === 'other_day', JSON.stringify(opened.body.gate));
  clockMs = at(16, 15, 0);
  let page = await kidOn(size);
  let t = await waitFor(page, /You are early|not on today|Who are you/);
  ok('the child is never told "not on today"', !/not on today/i.test(t), t.slice(0, 200));
  ok('the child sees today\'s 5pm lesson and when the waiting room opens', /You are early/.test(t) && /Wed 5:00pm/.test(t) && /Opening in \d+ min/.test(t), t.slice(0, 300));
  let f = await fits(page);
  ok('the waiting window fits the screen', f.ok, f.why);
  await shot(page, slug(size.name) + '-1-early');
  clockMs = at(16, 16, 10);
  try { await page.getByRole('button', { name: 'Check again' }).tap({ timeout: 5000 }); } catch (e) { ok('the waiting window has a Check again button', false, String(e).split('\n')[0]); }
  t = await waitFor(page, /Who are you/);
  ok('at 4:10pm the class follows the 5pm lesson and the child can join', /Who are you/.test(t), t.slice(0, 300));
  ok('the mirror (what /live reads) names the 5pm lesson', (store.get('liveClassRooms/main') || {}).slot === 'WED-2' && store.get('liveClassRooms/main').open === true);
  ok('the same room: the teacher in it stays', store.get('ansKeyLiveClassState/main').epoch === opened.body.epoch);
  f = await fits(page);
  ok('"Who are you?" fits the screen', f.ok, f.why);
  await shot(page, slug(size.name) + '-2-join');
  await page.context().close();

  /* 3: a moved lesson the teacher let students into stays as it is. */
  reset();
  clockMs = at(16, 14, 54);
  await api('teacher', KEYS);
  await api('teacher', { action: 'open', slot: 'MON-1' });
  await api('teacher', { action: 'letin', on: true });
  clockMs = at(16, 16, 10);
  page = await kidOn(size);
  t = await waitFor(page, /Who are you|You are early|not on today/);
  ok('a class the teacher let students into opens as it is, still Monday\'s list', /Who are you/.test(t) && state().slot === 'MON-1', t.slice(0, 200));
  await page.context().close();

  /* 4: nothing open on Wednesday night: Saturday 9am is next. */
  reset();
  store.set('ansKeyLiveClassState/main', { open: false, epoch: 1, startedAt: at(16, 17, 0), closedAt: at(16, 18, 45), slot: 'WED-2' });
  clockMs = at(16, 21, 0);
  page = await kidOn(size);
  t = await waitFor(page, /You are early|has not started/);
  ok('Wednesday 9pm: the next lesson is Saturday 9am, its waiting room opens Sat 19 Dec at 8:00am (Singapore time on a US-set iPad)',
    /You are early/.test(t) && /Sat 9:00am/.test(t) && /Opening Sat 19 Dec at 8:00am/.test(t), t.slice(0, 300));
  f = await fits(page);
  ok('the next-lesson window fits the screen', f.ok, f.why);
  await shot(page, slug(size.name) + '-3-next-saturday');
  await page.context().close();

  /* 5: Saturday 8:10am, a class left open since Wednesday: it closes, the waiting room opens. */
  reset();
  await api('teacher', KEYS);
  clockMs = at(16, 17, 0);
  await api('teacher', { action: 'open', slot: 'WED-2' });
  clockMs = at(19, 8, 10);
  page = await kidOn(size);
  t = await waitFor(page, /Who are you|You are early|not on today/);
  ok('Saturday: the class left open since Wednesday is closed and Saturday\'s waiting room lets the child in',
    /Who are you/.test(t) && store.get('ansKeyLiveClassState/main').slot === 'SAT-1' && store.get('ansKeyLiveClassState/main').lobby === true, t.slice(0, 200));
  await shot(page, slug(size.name) + '-4-saturday-waiting-room');
  await page.context().close();
}

ok('no page errors', !errors.length, errors.join('\n'));
await browser.close();
web.close();
console.log('\nlive-next-lesson-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
