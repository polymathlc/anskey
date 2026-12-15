// 🙋 Children asking to join (v1.255.0): the teacher's pop-up — pure rules and the glue.
// Zhi Kai, 16 Dec 2026: "Have a pop up to request signing in rather than have
// a password … They enter their name then click request entry then click
// approve." and "Just scrap the password system."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../guest-requests.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../guest-requests.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const G = sandbox.GuestRequests;
const P = G.pure;
const plain = v => JSON.parse(JSON.stringify(v));

test('the server\'s list goes through one door: known shapes, oldest first, never more than ROWS_MAX', () => {
  const rows = P.cleanRows([
    { id: 'req-bbbbbbbbbbbb', name: '  Bella   Koh ', level: 'p4', note: 'new', slotLabel: 'Wed 5pm · P5 Science', at: 2000 },
    { id: 'req-aaaaaaaaaaaa', name: 'Amy Tan', level: 'P5', note: 'list', at: 1000 },
    { id: 'req-aaaaaaaaaaaa', name: 'Amy Tan again', at: 1 },
    { id: 'nonsense', name: 'X Y', at: 1 },
    { id: 'req-cccccccccccc', name: '', at: 1 },
    { id: 'req-dddddddddddd', name: 'Zoe Ng', level: 'Sec 2', note: 'weird', at: 3000 },
    null, 'x'
  ]);
  assert.deepEqual(plain(rows.map(r => [r.id, r.name, r.level, r.note])), [
    ['req-aaaaaaaaaaaa', 'Amy Tan', 'P5', 'list'],
    ['req-bbbbbbbbbbbb', 'Bella Koh', 'P4', 'new'],
    ['req-dddddddddddd', 'Zoe Ng', '', 'new']
  ]);
  assert.deepEqual(plain(P.cleanRows(null)), []);
  const many = Array.from({ length: 60 }, (_, i) => ({ id: 'req-' + String(i).padStart(12, '0'), name: 'Child ' + i, at: i }));
  assert.equal(P.cleanRows(many).length, P.ROWS_MAX);
});

test('what the teacher reads about each child, and the tab title', () => {
  assert.equal(P.rowLine({ note: 'list', level: 'P5', at: 1000 }, 1000 + 5000), 'On this class list · P5 · just now');
  assert.equal(P.rowLine({ note: 'makeup', level: '', at: 0 }, 99), 'Make-up from another class');
  assert.equal(P.rowLine({ note: 'new', level: 'P4', at: 1 }, 1 + 3 * 60000), 'New name, not on any class list · P4 · 3 min ago');
  assert.equal(P.rowLine({ note: 'added', level: 'P6', at: 0 }, 0), 'Added earlier today · P6');
  assert.equal(P.titleFor('Ans Key', 2), '(2) 🙋 Ans Key');
  assert.equal(P.titleFor('(2) 🙋 Ans Key', 3), '(3) 🙋 Ans Key', 'never stacks');
  assert.equal(P.titleFor('(3) 🙋 Ans Key', 0), 'Ans Key', 'and comes off');
  assert.equal(P.WORDS.all(3), '✓ Let all 3 in');
  assert.equal(P.WORDS.pill(1), '🙋 1 child asking to join');
  assert.equal(P.WORDS.pill(2), '🙋 2 children asking to join');
  assert.ok(Object.isFrozen(P.NOTE_WORDS) && Object.isFrozen(P.WORDS));
});

test('asking again: the server\'s pace, kept in bounds, slower hidden and after failures', () => {
  assert.equal(P.nextDelay(4000), 4000);
  assert.equal(P.nextDelay(1), P.POLL.min, 'never faster than every 3 s');
  assert.equal(P.nextDelay(10 * 60000), P.POLL.max);
  assert.equal(P.nextDelay(undefined), P.POLL.fallback);
  assert.equal(P.nextDelay(4000, { hidden: true }), P.POLL.hidden);
  assert.ok(P.nextDelay(4000, { fails: 1 }) >= 8000);
  assert.ok(P.nextDelay(4000, { fails: 99 }) <= P.POLL.max);
  assert.deepEqual(plain(P.newIds([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }])), ['b']);
  assert.deepEqual(plain(P.newIds([], [])), []);
});

test('the pop-up writes with textContent only, keeps its keys, and sits above every other layer', () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src), 'no markup from strings');
  assert.match(src, /\['keydown', 'keyup', 'keypress'\]\.forEach/);
  assert.match(src, /e\.stopPropagation\(\)/);
  // A yes or no is the server's: the pop-up sends the request id and nothing else.
  assert.match(src, /env\.call\(yes \? 'approve' : 'decline', \{ id: row\.id \}\)/);
  assert.match(src, /env\.call\('approve', \{ all: true \}\)/);
  assert.match(src, /env\.call\('list', \{\}\)/);
  assert.ok(!/uid/.test(src.slice(src.indexOf('function cleanRows'), src.indexOf('function agoWords'))), 'never a device account');
  // A page that is not the teacher's asks nothing.
  const tick = src.slice(src.indexOf('function tick() {'), src.indexOf('function decide('));
  assert.ok(tick.indexOf('if (!teacher())') < tick.indexOf("env.call('list'"), 'the teacher check comes first');
  const zs = [...css.matchAll(/z-index:\s*(\d+)/g)].map(m => +m[1]);
  assert.ok(zs.length && zs.every(z => z >= 4500), 'above the live lesson window (4200), its share menu (4360) and the QR layer (4400)');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media print \{ \.grBox, \.grPill \{ display: none !important; \} \}/);
});

test('the glue: teacher only, refused before liveClassCall, started once, told about account changes', () => {
  const start = html.indexOf('🙋 Children asking to join — glue');
  const end = html.indexOf('End children asking to join glue');
  assert.ok(start > 0 && end > start, 'the glue section exists');
  const glue = html.slice(start, end);
  assert.match(glue, /function guestReqTeacher\(\) \{ return typeof wheelTeacher === 'function' && !!wheelTeacher\(\); \}/);
  const refuse = glue.indexOf('if (!guestReqTeacher()) return Promise.reject(');
  const call = glue.indexOf("liveClassCall('guestreq'");
  assert.ok(refuse > 0 && call > refuse, 'a signed-out page is never signed in anonymously to ask');
  assert.match(glue, /teacher: guestReqTeacher/);
  assert.match(glue, /guestRequests\.start\(\)/);
  assert.match(html, /<script src="guest-requests\.js\?v=1\.255\.0"><\/script>\s*<script>guestReqInit\(\);<\/script>/);
  assert.match(html, /<link rel="stylesheet" href="guest-requests\.css\?v=1\.255\.0">/);
  assert.match(html, /if \(typeof guestReqRoleChanged === 'function'\) guestReqRoleChanged\(\);/);
  // The live lesson's options say how it works now, and offer no password.
  const lc = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');
  assert.match(lc, /press Request entry\. A 🙋 pop-up on your screen lets you approve or decline each one\./);
  assert.ok(!/vcGuestCode|guestCode|Guest password/.test(lc), 'no password box in the live lesson options');
});

test('the pop-up in a small fake page: shows the children, lets one in, folds, and asks nothing for anyone else', async () => {
  // A tiny DOM, enough for the pop-up.
  function node(tag) {
    const n = { tagName: tag.toUpperCase(), children: [], attrs: {}, listeners: {}, hidden: false, disabled: false, textContent: '', className: '', title: '', id: '',
      appendChild(c) { this.children.push(c); c.parent = this; return c; },
      removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; },
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      click() { (this.listeners.click || []).forEach(fn => fn({ stopPropagation() {} })); } };
    return n;
  }
  const body = node('body');
  const timers = [];
  const doc = { title: 'Ans Key', hidden: false, body, createElement: node, addEventListener() {} };
  const box = { document: doc, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, Date, Math, Promise, JSON, Object, Array, String, Number, isFinite, localStorage: { getItem: () => '0', setItem() {} } };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(src, box);
  const calls = [];
  let teacher = true;
  let rows = [{ id: 'req-aaaaaaaaaaaa', name: 'Amy Tan', level: 'P5', note: 'list', at: 1 }, { id: 'req-bbbbbbbbbbbb', name: 'Bella Koh', level: 'P4', note: 'new', at: 2 }];
  const toasts = [];
  const pop = box.GuestRequests.create({
    teacher: () => teacher,
    toast: t => toasts.push(t),
    call: async (op, b) => {
      calls.push([op, b]);
      if (op === 'approve' && b.id) rows = rows.filter(r => r.id !== b.id);
      return { requests: rows, now: Date.now(), pollMs: 4000, changed: op === 'list' ? 0 : 1 };
    }
  });
  const flush = () => new Promise(r => setImmediate(r));
  pop.start();
  timers.shift().fn();
  await flush(); await flush();
  const S = pop.state();
  assert.equal(S.box.hidden, false, 'the pop-up shows');
  assert.equal(S.list.children.length, 2);
  assert.equal(S.list.children[0].children[0].children[0].textContent, 'Amy Tan');
  assert.equal(S.all.hidden, false, 'two children: Let all in shows');
  assert.equal(doc.title, '(2) 🙋 Ans Key');
  // ✓ Let in Amy.
  S.list.children[0].children[1].children[0].click();
  await flush(); await flush();
  assert.deepEqual(plain(calls.at(-1)), ['approve', { id: 'req-aaaaaaaaaaaa' }]);
  assert.equal(S.list.children.length, 1);
  assert.equal(S.all.hidden, true);
  assert.equal(toasts.at(-1), 'Amy Tan is let in.');
  assert.equal(doc.title, '(1) 🙋 Ans Key');
  // ▁ folds to the pill.
  const fold = S.box.children[0].children[2].children[1];
  fold.click();
  assert.equal(S.box.hidden, true);
  assert.equal(S.pill.hidden, false);
  assert.equal(S.pill.textContent, '🙋 1 child asking to join');
  // A new child unfolds it.
  rows = rows.concat([{ id: 'req-cccccccccccc', name: 'Chen Wei', level: 'P3', note: 'new', at: 3 }]);
  pop.refresh();
  await flush(); await flush();
  assert.equal(S.box.hidden, false, 'a new child opens it again');
  // Not the teacher any more: hidden at once, and nothing is asked.
  teacher = false;
  const before = calls.length;
  pop.roleChanged();
  assert.equal(S.box.hidden, true);
  assert.equal(doc.title, 'Ans Key');
  pop.refresh();
  await flush();
  assert.equal(calls.length, before, 'someone else\'s page asks nothing');
});
