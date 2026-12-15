/* 👋 Guest sign-in (v1.226.0): the window's pure helpers, and the glue's
   load-bearing lines read off index.html. The server half (who is listed,
   the account, the attendance mark) is functions/test/live-class.test.js;
   the window itself is driven in a real browser by tools/guest-signin-check.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../guest-signin.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sandbox = {};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(src, sandbox);
const G = sandbox.GuestSignIn;
const P = G.pure;
const ids = list => Array.from(list, r => r.id);

test('names are found by the start of each word, accents and case folded', () => {
  const rows = [{ id: 'a', label: 'Amy Tan' }, { id: 'b', label: 'Ethan Lim (P5)' }, { id: 'c', label: 'Chloé Ng' }];
  assert.deepEqual(ids(P.filterNames(rows, '')), ['a', 'b', 'c']);
  assert.deepEqual(ids(P.filterNames(rows, 'am t')), ['a']);
  assert.deepEqual(ids(P.filterNames(rows, 'LIM')), ['b']);
  assert.deepEqual(ids(P.filterNames(rows, 'chloe')), ['c']);
  assert.deepEqual(ids(P.filterNames(rows, 'an')), [], 'inside a word is not a start');
  assert.equal(P.filterNames(null, 'x').length, 0);
});

test('a typed name needs two letters and keeps only name characters', () => {
  assert.equal(P.typedName('  bella   koh '), 'bella koh');
  assert.equal(P.typedName('B'), '');
  assert.equal(P.typedName('123'), '');
  assert.equal(P.typedName("Chloé O'Neil-Tan"), "Chloé O'Neil-Tan");
  assert.equal(P.typedName('<script>'), 'script');
});

test('levels, words and refusals', () => {
  assert.equal(P.startLevel({ level: 'p6' }), 'P6');
  assert.equal(P.startLevel({ level: 'Sec 1' }), 'P5');
  assert.equal(P.startLevel(null), 'P5');
  assert.equal(P.whoLine({ name: 'Amy Tan', level: 'P5', subject: 'science' }), 'Amy Tan · P5 Science');
  assert.equal(P.whoLine({ name: 'Bo', level: 'P4', subject: 'both' }), 'Bo · P4 Maths & Science');
  assert.match(P.welcomeText({ name: 'Amy Tan', level: 'P5', subject: 'math' }), /^Welcome, Amy! .*P5 Maths/);
  assert.equal(P.errorPlan({ code: 'no_lesson' }), 'closed');
  assert.equal(P.errorPlan({ code: 'guest_off' }), 'off');
  assert.equal(P.errorPlan({ code: 'guest_gone' }), 'reload');
  assert.equal(P.errorPlan({ code: 'wrong_list' }), 'reload');
  assert.equal(P.errorPlan({ code: 'name_ambiguous' }), 'say');
  assert.equal(P.countdown(30 * 1000), 'in a minute');
  assert.equal(P.countdown(25 * 60000), 'in 25 minutes');
  assert.equal(P.countdown(125 * 60000), 'in 2 h 5 min');
});

test('the window writes with textContent only and stops its keys', () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src), 'no markup from strings');
  assert.match(src, /\['keydown', 'keyup', 'keypress'\]\.forEach/);
  assert.match(src, /e\.stopPropagation\(\)/);
});

test('the glue: session-only sign-in, the throwaway account removed, the door and the bar wired', () => {
  const start = html.indexOf('👋 Guest sign-in — glue');
  const end = html.indexOf('End guest sign-in glue');
  assert.ok(start > 0 && end > start, 'the glue section exists');
  const glue = html.slice(start, end);
  const sess = glue.indexOf('Persistence.SESSION');
  const signin = glue.indexOf('signInWithCustomToken');
  const del = glue.indexOf('anon.delete()');
  assert.ok(sess > 0 && signin > sess, 'session persistence is set BEFORE the sign-in');
  assert.ok(del > 0 && del < signin, 'the anonymous account is deleted first');
  assert.match(glue, /Persistence\.LOCAL/, 'signing out puts the remembered sign-in back');
  assert.match(glue, /liveClassCall\('guest'/);
  assert.match(glue, /guestPass === true/);
  assert.match(html, /id="emptyGuest"/);
  assert.match(html, /<script src="guest-signin\.js\?v=1\.255\.0"><\/script>\s*<script>guestSignInInit\(\);<\/script>/);
  assert.match(html, /guestSignInRoleChanged\(user\)/);
  assert.match(html, /Sign out \(next student\)/);
  assert.match(html, /var APP_VERSION = 'v1\.2(2[6-9]|[3-9]\d)\.\d+'/);
  // Never offered on a share link, nor to someone already signed in.
  assert.match(glue, /if \(sharedLink \|\| SHARE_OPEN_ID \|\| shareOpenInProgress\) return false;/);
  assert.match(glue, /return !currentUser \|\| !!currentUser\.isAnonymous;/);
});

test('🔑 the password is gone: nothing in the window, the glue or the page asks for or keeps one', () => {
  assert.ok(!/3131/.test(src), 'no password in the window');
  assert.ok(!/paintCode|cleanCode|env\.ticket|env\.remember/.test(src), 'no password step and no day ticket');
  assert.ok(!/localStorage/.test(src), 'the window stores nothing itself');
  const glue = html.slice(html.indexOf('👋 Guest sign-in — glue'), html.indexOf('End guest sign-in glue'));
  assert.ok(!/3131|guestTicket|GUEST_TICKET_KEY|polymath\.guestTicket/.test(glue), 'no password and no ticket in the glue');
  assert.ok(!/types the password|teacher\'s password/i.test(html.slice(html.indexOf('id="emptyGuest"'), html.indexOf('id="dropHint"'))), 'the start screen never mentions a password');
  assert.equal(P.cleanCode, undefined);
});

/* 🎟 v1.234.0 — "After guest sign in they are still asked to register." */
test('🎟 a guest is never asked to register: the uid alone decides, the server profile fills any gap', async () => {
  const vm = await import('node:vm');
  const rules = html.slice(html.indexOf('var STUDENT_SUBJECTS = ['), html.indexOf('async function loadStudentProfile'));
  const glue = html.slice(html.indexOf("var GUEST_PROFILE_KEY = 'polymath.guestProfile.v1';"), html.indexOf('function guestSignOut()'));
  const store = {};
  const ctx = { sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } } };
  vm.createContext(ctx);
  vm.runInContext(rules + '\n' + glue, ctx);
  assert.equal(ctx.guestUidLike('office-fam1-kid2'), true);
  assert.equal(ctx.guestUidLike('guest-20261208-0123456789ab'), true);
  assert.equal(ctx.guestUidLike('Gx7googleUid'), false);
  assert.equal(ctx.guestUidLike(''), false);
  ctx.guestProfileKeep({ uid: 'office-fam1-kid2', slot: 's1', me: { name: 'Amy Tan', level: 'P4', subject: 'math' } });
  const fb = ctx.guestProfileFallback('office-fam1-kid2');
  assert.equal(fb.level, 'P4');
  assert.equal(ctx.guestProfileFallback('office-other-kid'), null, 'never another child\'s');
  // A refused / empty read becomes the server's profile.
  let p = ctx.guestProfileMerge(null, fb);
  assert.equal(p.name, 'Amy Tan'); assert.equal(p.level, 'P4'); assert.equal(p.subject, 'math'); assert.ok(ctx.profileComplete(p));
  // A row with no level takes the server's; a real row is kept.
  p = ctx.guestProfileMerge({ name: 'Amy', level: '', subject: '' }, fb);
  assert.equal(p.level, 'P4'); assert.ok(ctx.profileComplete(p));
  p = ctx.guestProfileMerge({ name: 'Amy', level: 'P6', subject: 'science' }, fb);
  assert.equal(p.level, 'P6'); assert.equal(p.subject, 'science');
  // Nothing at all: still complete, never a question. P3 is Science only.
  assert.ok(ctx.profileComplete(ctx.guestProfileMerge(null, null)));
  assert.equal(ctx.profileSubject(ctx.guestProfileMerge({ level: 'P3', subject: 'math' }, null)), 'science');
  // The window refuses a guest at its one door, and the profile load fills it in.
  const open = html.slice(html.indexOf('function openProfileModal(firstTime) {'), html.indexOf('var p = studentProfile || {};', html.indexOf('function openProfileModal(firstTime) {')));
  assert.match(open, /guestUidLike\(currentUser\.uid\)/);
  assert.match(open, /return;/);
  const load = html.slice(html.indexOf('async function loadStudentProfile'), html.indexOf('var profilePick = '));
  assert.match(load, /guestUidLike\(user\.uid\) && !profileComplete\(studentProfile\)/);
  // The server's profile is kept BEFORE the sign-in fires onAuthStateChanged.
  const tok = html.slice(html.indexOf('async function guestSignInToken'), html.indexOf('var GUEST_PROFILE_KEY'));
  assert.ok(tok.indexOf('guestProfileKeep(res)') > 0 && tok.indexOf('guestProfileKeep(res)') < tok.indexOf('signInWithCustomToken'));
});

/* 🎟 v1.237.0 — tapping your name grants access everywhere, with no sign-up.
   Zhi Kai, 10 Dec 2026: "after logging into ans key app by just using the click
   my name options, it should grant immediate access and there should be no
   asking for sign up." v1.234.0 stopped Ans Key's OWN profile window, but the
   shared student-access pop-up (polymathlc/cer student/access-gate.js, loaded
   at the end of index.html) still treated a name-pass account as a new
   family and asked for the parent's name and email. Gate v1.3.0 lets a centre
   pass straight in; these checks keep every part of that in step. */
test('🎟 the access gate this page loads is 1.3.0 or later (the one that lets a name pass in)', () => {
  const m = /<script[^>]*src="https:\/\/polymathlc\.github\.io\/cer\/student\/access-gate\.js\?v=(\d+)\.(\d+)\.(\d+)"[^>]*data-app="anskey"/.exec(html);
  assert.ok(m, 'the gate is loaded with a version');
  const v = [+m[1], +m[2], +m[3]];
  assert.ok(v[0] > 1 || (v[0] === 1 && v[1] >= 3), 'access-gate ?v=' + v.join('.') + ' predates the centre pass');
});

test('🎟 every uid the server mints for a name sign-in is one guestUidLike (and the gate) recognises', async () => {
  const vmod = await import('node:vm');
  const glue = html.slice(html.indexOf("var GUEST_PROFILE_KEY = 'polymath.guestProfile.v1';"), html.indexOf('function guestProfileKeep('));
  const ctx = {};
  vmod.createContext(ctx);
  vmod.runInContext(glue, ctx);
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  let server = null;
  try { server = req('../functions/live-class.js'); } catch (e) { /* functions deps not installed here */ }
  const minted = server
    ? [server.studyUid('fam1_kid2'), server.studyUid('A-b9_C-3'), server.guestUid('2026-12-10', '0123456789ab')]
    : ['office-fam1-kid2', 'office-A-b9-C-3', 'guest-20261210-0123456789ab'];
  for (const uid of minted) assert.equal(ctx.guestUidLike(uid), true, uid);
  // The shared gate, when polymathlc/cer is checked out beside this repo, agrees on every case.
  let gateSrc = null;
  for (const p of ['../../cer/student/access-gate.js', '../../polymathlc/cer/student/access-gate.js']) {
    try { gateSrc = fs.readFileSync(new URL(p, import.meta.url), 'utf8'); break; } catch (e) { /* not beside */ }
  }
  if (!gateSrc) return;
  const sb = { setTimeout() {}, clearTimeout() {} }; sb.window = sb;
  vmod.runInNewContext(gateSrc, sb);
  const core = sb.PolymathAccess.core;
  assert.equal(typeof core.isCentrePassUid, 'function', 'the gate beside this repo knows centre passes (v1.3.0+)');
  const cases = minted.concat(['Xy7Lq0aBcDeFgHiJkLmNoPqRsTu1', 'office-', 'office-a_b', 'guest-20261210-0123456789AB', 'guest-2026121-0123456789ab', '']);
  for (const uid of cases) assert.equal(core.isCentrePassUid(uid), ctx.guestUidLike(uid), 'gate and Ans Key disagree on ' + JSON.stringify(uid));
  for (const uid of minted) assert.equal(core.needsGate({ uid, isAnonymous: false, providerData: [] }), false, uid + ' is never asked to sign up');
});

test('🎟 an anonymous child (a live class joined by name) is offered their name, never the registration window', () => {
  const start = html.indexOf('function openProfileModal(firstTime) {');
  const open = html.slice(start, html.indexOf('var p = studentProfile || {};', start));
  const anon = open.indexOf('currentUser.isAnonymous');
  assert.ok(anon > 0, 'openProfileModal turns an anonymous account away');
  const branch = open.slice(anon, open.indexOf('return;', anon) + 7);
  assert.match(branch, /guestSignInOpen\(\)/, 'it opens 👋 Guest sign-in instead');
  assert.match(branch, /return;/);
  // Every route to the registration window goes through that one door.
  const direct = html.match(/\$\('profileModal'\)\.classList\.add\('open'\)/g) || [];
  assert.equal(direct.length, 1, 'only openProfileModal opens the window');
  const opener = html.lastIndexOf('function ', html.indexOf("$('profileModal').classList.add('open')"));
  assert.equal(html.slice(opener, opener + 'function openProfileModal'.length), 'function openProfileModal');
});

/* 🏫 v1.250.0 — centre only, and it says so.
   Zhi Kai, 14 Dec 2026: "The guest system many students use they should not
   be using unless they are physical students. Make the option of writing
   guest clearer so students don't use it if they are online students." */
test('🏫 the words: every screen says centre only, and online students are sent to Google', () => {
  const C = P.CENTRE_ONLY;
  assert.ok(C, 'the words are in one place');
  assert.match(C.title, /^🏫 Centre guest sign-in$/);
  assert.match(C.strip, /only/i);
  assert.match(C.strip, /in class at the Polymath centre/);
  assert.match(C.stripOnline, /online/i);
  assert.match(C.stripOnline, /Sign in with Google/);
  assert.ok(Object.isFrozen(C));
  // The line that read as an invitation to online students is gone.
  assert.ok(!/parent does not need to sign in/i.test(src), 'no "your parent does not need to sign in"');
  assert.ok(!/No parent login needed/i.test(html.slice(html.indexOf('id="emptyGuest"'), html.indexOf('id="dropHint"'))), 'the start screen does not offer "no parent login" either');
  // 🙋 v1.255.0: no "Where are you?" question any more — the teacher's yes is the gate.
  assert.ok(!/paintPlace|paintOnline|placeAsked|cleanPlace/.test(src));
});

/* 🙋 v1.255.0 — "They enter their name then click request entry then click
   approve." The window asks the server, waits, and never signs in by itself. */
test('🙋 asking: a tapped id or a typed name and level, and the words a child reads', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(P.requestBody('pick', { id: 'famA_sA1', label: 'Amy Tan' }))), { id: 'famA_sA1' });
  assert.deepEqual(JSON.parse(JSON.stringify(P.requestBody('typed', null, '  bella   koh ', 'P4'))), { name: 'bella koh', level: 'P4' });
  assert.deepEqual(JSON.parse(JSON.stringify(P.requestBody('typed', null, 'Bo Lee', 'Sec 1'))), { name: 'Bo Lee', level: 'P5' });
  assert.equal(P.requestBody('typed', null, '1', 'P4'), null);
  assert.equal(P.requestBody('pick', null), null);
  assert.equal(P.errorPlan({ code: 'request_gone' }), 'again');
  assert.equal(P.errorPlan({ code: 'request_used' }), 'again');
  assert.equal(P.errorPlan({ code: 'ask_teacher' }), 'say');
  assert.equal(P.waitDelay(0), P.WAIT_MS);
  assert.ok(P.waitDelay(1) > P.waitDelay(0) && P.waitDelay(9) <= 15000, 'slower after failures, never more than 15 s');
  assert.equal(P.agoText(5000), 'Asked just now.');
  assert.equal(P.agoText(3 * 60000), 'Asked 3 min ago.');
  const R = P.REQUEST;
  assert.match(R.button, /Request entry/);
  assert.match(R.lead, /Request entry/);
  assert.match(R.lead, /teacher lets you in/);
  assert.match(R.waitHead, /Waiting for your teacher/);
  assert.match(R.noLead, /Google/);
  assert.ok(Object.isFrozen(R));
  // The window: request → wait → the server's token only after a yes; closing takes the request back.
  const askFn = src.slice(src.indexOf('function ask(kind'), src.indexOf('function paintWaiting('));
  assert.match(askFn, /env\.call\('request', body\)/);
  assert.ok(!/env\.signIn/.test(askFn), 'asking never signs in');
  const waitFn = src.slice(src.indexOf('function paintWaiting('), src.indexOf('function paintDeclined('));
  assert.match(waitFn, /env\.call\('wait', \{ request: req\.id \}\)/);
  assert.match(waitFn, /status === 'approved' && res\.token\) \{ S\.req = null; return finish\(/);
  assert.match(waitFn, /status === 'declined'/);
  assert.match(waitFn, /status === 'expired'/);
  const closeFn = src.slice(src.indexOf('function close() {'), src.indexOf('function clear(step)'));
  assert.match(closeFn, /dropRequest\(\)/);
  assert.match(src, /env\.call\('cancel', \{ request: req\.id \}\)/);
});

test('🏫 the start screen: two doors, Google the main one; the top bar and the signed-in label say centre', () => {
  const box = html.slice(html.indexOf('<div class="emptyGuest" id="emptyGuest" hidden>'), html.indexOf('id="dropHint"'));
  assert.match(box, /How are you joining today\?/);
  const online = box.indexOf('emptyDoorOnline'), centre = box.indexOf('emptyDoorCentre');
  assert.ok(online > 0 && centre > online, 'the online door comes first');
  assert.match(box, /<button class="btn btnPrimary" id="emptyGoogleBtn" type="button">Sign in with Google<\/button>/);
  assert.match(box, /<button class="btn" id="emptyGuestBtn" type="button">Centre guest sign-in<\/button>/, 'guest is the plain button, not the bright one');
  assert.match(box, /Only while you are sitting in the classroom\. You ask, and your teacher lets you in\./);
  const glue = html.slice(html.indexOf('👋 Guest sign-in — glue'), html.indexOf('End guest sign-in glue'));
  assert.match(glue, /\$\('emptyGoogleBtn'\)/);
  assert.match(glue, /addEventListener\('click', function \(\) \{ signIn\(\); \}\)/);
  assert.match(html, /gBtn\.textContent = '🏫 Centre guest';/);
  assert.match(html, /gBtn\.title = 'Only for students sitting in class at the centre\. Learning online\? Use Sign in with Google\.';/);
  assert.match(html, /role\.textContent = '🏫 Centre guest · ' \+ role\.textContent;/);
  assert.match(html, /<link rel="stylesheet" href="guest-signin\.css\?v=1\.255\.0">/);
  const m = /var APP_VERSION = 'v1\.(\d+)\.\d+'/.exec(html);
  assert.ok(m && +m[1] >= 255, 'APP_VERSION is v1.255.0 or later');
});
