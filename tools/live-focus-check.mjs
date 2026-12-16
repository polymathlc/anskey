// 🎯 /live opens ONLY the class, full screen (v1.260.0) — in real Chromium,
// against the REAL functions/live-class.js service (fake Firestore and
// sign-in, a clock the check moves). No LiveKit needed: the lesson itself is
// checked full screen in live-class-check.mjs (2c); this one walks the door.
//
//   PW=/path/to/playwright/index.mjs LF_SHOTS=/dir node tools/live-focus-check.mjs
//
// Zhi Kai, 16 Dec 2026: "When a student joins via polymathlc.com.sg/live, the
// live class opens in a window over the distracting AnsKey interface. Please
// change the student join experience so the live lesson and waiting room open
// full screen by default, without showing the surrounding AnsKey interface …
// Keep the necessary lesson controls and a clear way to exit."
//
// On a phone (390x844), an iPad both ways (768x1024, 1024x768) and a laptop
// (1440x900), with a stand-in Ans Key page (header, worksheet, buttons) behind:
// 1. Before the class is drawn, a white "Opening your live class…" cover hides
//    Ans Key (no flash of the worksheet page).
// 2. 3pm, the 5pm lesson: the waiting room ("You are early") fills the screen,
//    Ans Key cannot be seen or pressed, no window sizes, a red Leave button.
// 3. 4:10pm, Check again: "Who are you?" fills the screen the same way.
// 4. Leave → "You have left the class" (still full screen) → Join again works →
//    Exit leaves the page (to polymathlc.com.sg/live in Ans Key).
// 5. Unchanged: a child who opens 🎥 Live class from inside Ans Key (no class
//    link) gets the window as before, and the teacher, even by the link.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(ROOT, 'functions', 'package.json'));
const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';

const SHOTS = process.env.LF_SHOTS || process.env.SHOTS || '';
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

let chromium, devices;
try { ({ chromium, devices } = await import(PW)); }
catch (e) { console.log('\nlive-focus-check: no Playwright at ' + PW + ' — skipped.'); process.exit(0); }

// A stand-in Ans Key: the header, the worksheet and its buttons, with the same
// first-paint cover script and the same glue (focus = came by ?live; Exit
// leaves the page) as index.html.
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>if (/(?:^|[?&])live(?:[=&]|$)/.test(location.search)) document.documentElement.classList.add('vcFocusBoot');</script>
<title>Ans Key — live focus check</title>
<style>:root{--bg:#fff;--ink:#1a1a1a;--ink-soft:#55554f;--ink-faint:#8a8a84;--accent:#ffe0b2;--accent-strong:#ffcc80;--accent-deep:#e8a54b;--line:#ececea;--danger:#e53935;--ok:#43a047;--radius:14px;--font:-apple-system,'Segoe UI',sans-serif}
body{margin:0;font-family:var(--font);background:#eceae6;min-height:100vh}
#topBar{position:fixed;left:0;right:0;top:0;height:56px;background:#1565c0;color:#fff;display:flex;align-items:center;gap:8px;padding:0 12px;z-index:50}
#viewerArea{position:absolute;inset:56px 0 0 0;background:#fff;padding:24px;font-size:28px}
#liveClassBtn{position:fixed;right:12px;bottom:12px;z-index:60}</style>
<link rel="stylesheet" href="/live-class.css"><link rel="stylesheet" href="/live-lesson.css"><link rel="stylesheet" href="/live-people.css">
</head><body>
<div id="topBar"><b>Ans Key</b><button id="akOpen">📂 Open</button><button id="akPen">✏️ Pen</button><button id="akMore">More</button></div>
<div id="viewerArea"><h1>Worksheet 1</h1><p>1. What is 3/4 of 20?</p></div>
<button id="liveClassBtn">🎥 Live class</button>
<div id="toast"></div>
<script src="/live-class.js"></script>
<script>
var Q = new URLSearchParams(location.search);
var WHO = Q.get('as') || 'kid';
var LIVE_OPEN = /(?:^|[?&])live(?:[=&]|$)/.test(location.search);
function liveFocusBootEnd() { document.documentElement.classList.remove('vcFocusBoot'); }
window.akClicks = 0;
document.getElementById('akPen').addEventListener('click', function () { window.akClicks++; });
function call(action, body) {
  return fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': WHO }, body: JSON.stringify(Object.assign({}, body || {}, { action: action })) })
    .then(function (r) { return r.json().then(function (d) { if (!r.ok) { var e = new Error((d.error && d.error.message) || 'HTTP ' + r.status); e.code = d.error && d.error.code; throw e; } return d; }); });
}
window.lc = LiveClass.create({
  role: function () { return WHO === 'teacher' ? 'teacher' : 'student'; }, call: call, toast: function () {},
  focus: function () { return LIVE_OPEN; }, exit: function () { location.assign('/exited'); },
  button: function () { return document.getElementById('liveClassBtn'); },
  onMirror: function (cb) { var stop = false, last = '#'; (function poll() { if (stop) return; fetch('/mirror').then(function (r) { return r.text(); }).then(function (t) { if (t !== last) { last = t; cb(JSON.parse(t)); } }, function () {}).then(function () { setTimeout(poll, 800); }); })(); return function () { stop = true; }; },
  slots: function () { return Promise.resolve([]); }, classLink: function () { return location.origin + '/?live'; },
  loadSession: function () { return Promise.resolve(null); }, saveSession: function () { return Promise.resolve(); },
  recordings: function () { return Promise.resolve([]); },
  currentDoc: function () { return { id: 'ws1', name: 'Worksheet 1' }; }
});
document.getElementById('liveClassBtn').addEventListener('click', function () { window.lc.open(); });
window.lc.roleChanged();
// As index.html's liveClassRoleChanged: ?live opens the class (here, unless
// the check asks to hold it, to look at the first-paint cover).
if (LIVE_OPEN && !Q.has('hold')) { window.lc.open(); liveFocusBootEnd(); }
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const web = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HARNESS); }
    if (url.pathname === '/exited') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>polymathlc.com.sg/live</title><h1>Back on the live page</h1>'); }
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
  catch (e2) { web.close(); console.log('\nlive-focus-check: Chromium is not installed — skipped.'); process.exit(0); }
}
const IPAD = (devices && devices['iPad (gen 7)']) || {};
const IPHONE = (devices && devices['iPhone 13']) || {};
const SIZES = [
  { name: 'phone 390x844', phone: true, ctx: { userAgent: IPHONE.userAgent, viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  { name: 'iPad portrait 768x1024', ctx: { userAgent: IPAD.userAgent, viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: 'iPad landscape 1024x768', ctx: { userAgent: IPAD.userAgent, viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: 'laptop 1440x900', ctx: { viewport: { width: 1440, height: 900 } } }
];
const errors = [];
async function pageOn(size, query) {
  const ctx = await browser.newContext(Object.assign({ timezoneId: 'Asia/Singapore' }, size.ctx));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(size.name + ': ' + e));
  page.on('dialog', d => d.accept());
  await page.goto(BASE + '/' + (query || ''));
  return page;
}
const press = (page, size, sel) => size.ctx.hasTouch ? page.locator(sel).first().tap() : page.locator(sel).first().click();
const winText = page => page.evaluate(() => (document.getElementById('vcWin') || document.body).innerText);
async function waitFor(page, re, ms = 8000) {
  const end = Date.now() + ms;
  let t = '';
  while (Date.now() < end) { t = await winText(page); if (re.test(t)) return t; await sleep(150); }
  return t;
}
// What the child can see: does the class fill the screen, can any part of
// Ans Key be seen or pressed, are the window sizes gone, is the way out there?
const look = page => page.evaluate(() => {
  const w = document.getElementById('vcWin');
  const hiddenEl = el => !el || getComputedStyle(el).visibility === 'hidden';
  if (!w || w.hidden) return { noWindow: true, on: document.documentElement.classList.contains('vcFocusOn'), ansKeyHidden: ['topBar', 'viewerArea', 'liveClassBtn'].every(id => hiddenEl(document.getElementById(id))) };
  const r = w.getBoundingClientRect();
  const pts = [[3, 3], [innerWidth - 4, 3], [3, innerHeight - 4], [innerWidth - 4, innerHeight - 4], [innerWidth / 2, innerHeight / 2], [innerWidth / 2, 28]];
  const leave = w.querySelector('.vcClose');
  const lr = leave && leave.getBoundingClientRect();
  const visible = el => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
  return {
    on: document.documentElement.classList.contains('vcFocusOn'),
    boot: document.documentElement.classList.contains('vcFocusBoot'),
    fills: r.left <= 1 && r.top <= 1 && r.right >= innerWidth - 1 && r.bottom >= innerHeight - 1,
    covered: pts.every(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && w.contains(e); }),
    ansKeyHidden: ['topBar', 'viewerArea', 'liveClassBtn'].every(id => hiddenEl(document.getElementById(id))),
    sizes: [...w.querySelectorAll('.vcViewSeg, .vcMoveGrip')].some(visible),
    leave: visible(leave) ? leave.innerText.trim() : '',
    leaveIcon: !!leave && leave.classList.contains('vcIcon'),
    leaveFits: !!lr && lr.height >= 36 && lr.width >= 44 && lr.right <= innerWidth + 1 && lr.top >= -1 && lr.bottom <= innerHeight + 1,
    noSideScroll: document.documentElement.scrollWidth <= innerWidth + 1,
    view: w.dataset.view, mode: w.dataset.mode, focus: w.dataset.focus,
    rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), innerWidth, innerHeight]
  };
});
const focused = f => f.on && !f.boot && f.fills && f.covered && f.ansKeyHidden && !f.sizes && f.noSideScroll;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const slug = s => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const closedYesterday = () => store.set('ansKeyLiveClassState/main', { open: false, epoch: 1, startedAt: at(15, 17, 0), closedAt: at(15, 18, 45), slot: 'WED-2' });

for (const size of SIZES) {
  console.log('\n' + size.name);
  const tag = slug(size.name);

  /* 1. The first paint: Ans Key never shows before the class does. */
  reset(); closedYesterday(); clockMs = at(16, 15, 0);
  let page = await pageOn(size, '?live&hold');
  let cover = await page.evaluate(() => ({
    boot: document.documentElement.classList.contains('vcFocusBoot'),
    hidden: ['topBar', 'viewerArea', 'liveClassBtn'].every(id => getComputedStyle(document.getElementById(id)).visibility === 'hidden'),
    words: getComputedStyle(document.body, '::after').content
  }));
  ok('before the class is drawn, a cover says "Opening your live class…" and Ans Key is hidden', cover.boot && cover.hidden && /Opening your live class/.test(cover.words), JSON.stringify(cover));
  await shot(page, tag + '-0-opening-cover');
  await page.context().close();

  /* 2. 3pm: the waiting room, full screen. */
  reset(); closedYesterday(); clockMs = at(16, 15, 0);
  page = await pageOn(size, '?live');
  let t = await waitFor(page, /You are early/);
  ok('the class link opens the waiting room by itself: "You are early", 5pm lesson', /You are early/.test(t) && /5:00pm/.test(t), t.slice(0, 200));
  let f = await look(page);
  ok('🎯 the waiting room fills the screen and Ans Key is hidden (nothing of it shows at any corner)', focused(f), JSON.stringify(f));
  ok('…no window sizes or move handle, and one clear red "Leave" button that fits', f.leave === 'Leave' && !f.leaveIcon && f.leaveFits, JSON.stringify(f));
  const reached = await page.evaluate(() => { const b = document.getElementById('akPen').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e && e.id; });
  ok('…an Ans Key button where it would be cannot be pressed', reached !== 'akPen', String(reached));
  await shot(page, tag + '-1-waiting-room');

  /* 3. 4:10pm: Check again → "Who are you?", full screen. */
  clockMs = at(16, 16, 10);
  try { await page.getByRole('button', { name: 'Check again' }).first()[size.ctx.hasTouch ? 'tap' : 'click']({ timeout: 5000 }); }
  catch (e) { ok('the waiting room has a Check again button', false, String(e).split('\n')[0]); }
  t = await waitFor(page, /Who are you/);
  ok('at 4:10pm the waiting room lets the child in: "Who are you?"', /Who are you/.test(t), t.slice(0, 200));
  f = await look(page);
  ok('🎯 "Who are you?" fills the screen, Ans Key hidden, Leave there', focused(f) && f.leave === 'Leave' && f.leaveFits, JSON.stringify(f));
  ok('…the name box and Join button are on the screen', await page.evaluate(() => {
    const i = document.querySelector('#vcWin .vcPick .vcNameInput'), b = document.querySelector('#vcWin .vcPick .vcConfirm');
    if (!i || !b) return false;
    const a = i.getBoundingClientRect(), c = b.getBoundingClientRect();
    return a.width > 100 && a.bottom <= innerHeight + 1 && c.right <= innerWidth + 1 && c.width > 0;
  }));
  await page.keyboard.press('Escape');
  f = await look(page);
  ok('…Escape changes nothing', focused(f) && f.view === 'full', JSON.stringify(f));
  await shot(page, tag + '-2-who-are-you');

  /* 4. Leave → "You have left the class" → Join again → Leave → Exit. */
  await press(page, size, '#vcWin .vcClose');
  t = await waitFor(page, /You have left the class/);
  ok('🎯 Leave shows "You have left the class", with Join again and Exit', /You have left the class/.test(t) && /Join the class again/.test(t) && /Exit/.test(t), t.slice(0, 200));
  f = await look(page);
  ok('…still full screen with Ans Key hidden, and the corner button now says Exit', focused(f) && f.leave === 'Exit', JSON.stringify(f));
  await shot(page, tag + '-3-left');
  await press(page, size, '.vcFocusRejoin');
  t = await waitFor(page, /Who are you/);
  ok('"Join the class again" goes straight back to "Who are you?"', /Who are you/.test(t), t.slice(0, 200));
  f = await look(page);
  ok('…full screen, the corner button says Leave again', focused(f) && f.leave === 'Leave', JSON.stringify(f));
  await press(page, size, '#vcWin .vcClose');
  await waitFor(page, /You have left the class/);
  await press(page, size, '.vcFocusExit');
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) { gone = /\/exited$/.test(new URL(page.url()).pathname); if (!gone) await sleep(150); }
  ok('🎯 Exit leaves the class page (to polymathlc.com.sg/live in Ans Key)', gone, page.url());
  await page.context().close();

  /* 5a. Unchanged: 🎥 Live class pressed inside Ans Key, no class link. */
  reset(); closedYesterday(); clockMs = at(16, 15, 0);
  page = await pageOn(size, '');
  await press(page, size, '#liveClassBtn');
  t = await waitFor(page, /You are early/);
  f = await look(page);
  ok('unchanged: opened from inside Ans Key, Ans Key is not hidden and the ✕ stays', /You are early/.test(t) && !f.on && !f.ansKeyHidden && f.leaveIcon, JSON.stringify(f));
  if (!size.phone) ok('…and it is the floating window with its sizes, as before', f.view === 'float' && f.sizes && !f.fills, JSON.stringify(f));
  await press(page, size, '#vcWin .vcClose');
  await sleep(300);
  f = await look(page);
  ok('…closing it goes back to Ans Key, as before', !!f.noWindow && !f.on && !f.ansKeyHidden, JSON.stringify(f));
  await page.context().close();

  /* 5b. Unchanged: the teacher, even by the class link. */
  reset(); clockMs = at(16, 16, 40);
  await api('teacher', KEYS);
  page = await pageOn(size, '?live&as=teacher');
  await sleep(1200);
  f = await look(page);
  ok('unchanged: the teacher by the class link gets the usual window, Ans Key not hidden', !f.noWindow && !f.on && !f.boot && !f.ansKeyHidden && f.focus !== '1', JSON.stringify(f));
  if (!size.phone) ok('…with the four window sizes', f.sizes, JSON.stringify(f));
  await shot(page, tag + '-4-teacher-unchanged');
  await page.context().close();
}

ok('no page errors', !errors.length, errors.join('\n'));
await browser.close();
web.close();
console.log('\nlive-focus-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
