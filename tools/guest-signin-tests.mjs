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
  assert.match(html, /<script src="guest-signin\.js\?v=1\.227\.0"><\/script>\s*<script>guestSignInInit\(\);<\/script>/);
  assert.match(html, /guestSignInRoleChanged\(user\)/);
  assert.match(html, /Sign out \(next student\)/);
  assert.match(html, /var APP_VERSION = 'v1\.2(2[6-9]|[3-9]\d)\.\d+'/);
  // Never offered on a share link, nor to someone already signed in.
  assert.match(glue, /if \(sharedLink \|\| SHARE_OPEN_ID \|\| shareOpenInProgress\) return false;/);
  assert.match(glue, /return !currentUser \|\| !!currentUser\.isAnonymous;/);
});

test('🔑 the password step: refusals go to it, digits only, and the glue keeps a ticket — never the password', () => {
  assert.equal(P.errorPlan({ code: 'code_required' }), 'code');
  assert.equal(P.errorPlan({ code: 'code_wrong' }), 'code');
  assert.equal(P.errorPlan({ code: 'code_wait' }), 'say');
  assert.equal(P.cleanCode(' 31-31 '), '3131');
  assert.equal(P.cleanCode('123456789'), '12345678');
  assert.equal(P.cleanCode(null), '');
  assert.ok(!/3131/.test(src), 'the window never knows the password');
  assert.ok(!/localStorage/.test(src), 'the window stores nothing itself');
  const glue = html.slice(html.indexOf('👋 Guest sign-in — glue'), html.indexOf('End guest sign-in glue'));
  assert.match(glue, /ticket: guestTicketRead/);
  assert.match(glue, /remember: guestTicketWrite/);
  assert.ok(!/3131/.test(glue), 'no password in the page');
  assert.match(glue, /JSON\.stringify\(\{ day: guestTicketDay\(\), ticket: ticket \}\)/);
});
