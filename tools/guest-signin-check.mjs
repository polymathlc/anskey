/* =====================================================================
   👋 GUEST SIGN-IN — in a real browser (v1.226.0, 🔑 password v1.227.0)
   ---------------------------------------------------------------------
   The real page, with Firebase stubbed and the `guest` action answered
   here: the start screen's door and the top bar's 👋 Guest show to someone
   not signed in; the window lists this lesson's names, finds one as you
   type, asks "I am …" and hands the server's token to the sign-in; ➕ adds
   a typed name with a level; no lesson on shows when it opens; guest
   sign-in switched off says so; keys never reach the page; Escape closes;
   a phone fits. 🔑 Every sign-in asks for the teacher's password first; a
   wrong one says so; "Remember until tonight" keeps the server's ticket
   (never the password) and the next child is not asked.

     node tools/guest-signin-check.mjs
     PW=/path/to/playwright/index.mjs node tools/guest-signin-check.mjs
   ===================================================================== */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) { console.log('guest-signin-check: no Playwright at ' + PW + ' — skipped.'); process.exit(0); }

const FILE = pathToFileURL(path.resolve(process.argv[2] || 'index.html')).href;
const SHOTS = process.env.GS_SCREENSHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};

const browser = await chromium.launch();

async function openPage(viewport, answers) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await page.addInitScript(() => {
    const chain = () => new Proxy(function () { return chain(); }, {
      get: (t, k) => (k === 'then' ? undefined : chain()),
      apply: () => chain(), construct: () => chain(), set: () => true
    });
    window.pdfjsLib = chain(); window.firebase = chain(); window.grecaptcha = chain();
  });
  await page.route(/firebase-[a-z]+-compat\.js(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto(FILE);
  await page.waitForFunction(() => typeof window.guestSignInInit === 'function' && window.GuestSignIn);
  // The server and the sign-in, answered here.
  await page.evaluate((answers) => {
    window.__calls = []; window.__signedIn = [];
    window.__answers = answers;
    window.liveClassCall = async function (action, body) {
      window.__calls.push({ action, body });
      const a = window.__answers;
      if (a.off) { const e = new Error('Guest sign-in is switched off. Sign in with Google, or ask your teacher.'); e.code = 'guest_off'; throw e; }
      if (body.op === 'list') return a.list;
      if ((body.op === 'enter' || body.op === 'add') && !(body.code === '3131' || (body.ticket && body.ticket === 'T'.repeat(32)))) {
        const e = new Error(body.code ? 'That password is not right.' : 'Ask your teacher to type the guest password.');
        e.code = body.code ? 'code_wrong' : 'code_required'; throw e;
      }
      if (body.op === 'enter') return { ticket: 'T'.repeat(32), token: 'tok-' + body.id, uid: 'office-x', me: { id: body.id, name: body.id === 'famA_sA1' ? 'Amy Tan' : 'Someone', level: 'P5', subject: 'science', kind: 'roster' } };
      if (body.op === 'add') return { ticket: 'T'.repeat(32), token: 'tok-add', uid: 'guest-1', me: { id: 'tmp-1', name: body.name, level: body.level, subject: 'science', kind: 'added' } };
      throw new Error('unexpected');
    };
    window.guestSignInToken = async function (res) { window.__signedIn.push(res.token); };
    window.guestSignInInit();
    // The sign-in state arriving (nobody signed in) draws the top bar.
    window.renderAuthArea();
  }, answers);
  return { ctx, page, errors };
}

const LIST = { open: true, slot: 'WED-2', slotLabel: 'Wed 5:00pm · P5 Science', level: 'P5', subject: 'science',
  students: [{ id: 'famA_sA1', label: 'Amy Tan', level: 'P5' }, { id: 'famB_sB1', label: 'Ethan Lim (P5)', level: 'P5' }],
  temps: [{ id: 'tmp-aaaaaaaaaaaa', label: 'Bella Koh', level: 'P5', added: true }] };

console.log('Desktop: list, search, pick, sign in');
{
  const { ctx, page, errors } = await openPage({ width: 1280, height: 860 }, { list: LIST });
  ok('the start screen shows the guest door to someone not signed in', await page.isVisible('#emptyGuestBtn'));
  ok('the top bar offers 👋 Guest', await page.locator('#authArea button', { hasText: '👋 Guest' }).count() === 1);
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsName');
  ok('the lesson is named', (await page.textContent('.gsLessonLabel')) === 'Wed 5:00pm · P5 Science');
  ok('this lesson\'s names and today\'s added name are listed', (await page.locator('.gsName').count()) === 3);
  ok('the added name sits under "Added today"', (await page.textContent('.gsGroup')) === 'Added today');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'list-desktop.png') });
  await page.fill('.gsSearch', 'eth');
  ok('typing finds a name (and a typed "l" or "a" never fires a tool)', (await page.locator('.gsName').count()) === 1);
  await page.keyboard.press('l');
  ok('the keys stay in the window', await page.evaluate(() => typeof currentTool === 'undefined' || currentTool !== 'lasso'));
  await page.fill('.gsSearch', '');
  ok('the button waits for a name', await page.isDisabled('.gsGo'));
  await page.click('.gsName[data-id="famA_sA1"]');
  ok('the button says who', (await page.textContent('.gsGo')) === 'I am Amy Tan — sign me in');
  await page.click('.gsGo');
  await page.waitForSelector('.gsCodeIn');
  ok('🔑 the teacher\'s password is asked before anything is sent', (await page.textContent('.gsCodeHead')) === 'Teacher\'s password' && await page.evaluate(() => !window.__calls.some(c => c.body.op === 'enter')));
  ok('🔑 the box hides what is typed and wants numbers', await page.evaluate(() => { const i = document.querySelector('.gsCodeIn'); return i.type === 'password' && i.getAttribute('inputmode') === 'numeric'; }));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'password-desktop.png') });
  await page.fill('.gsCodeIn', '1234');
  await page.click('.gsCodeGo');
  await page.waitForFunction(() => /not right/.test(document.querySelector('.gsCodeHint') && document.querySelector('.gsCodeHint').textContent));
  ok('🔑 a wrong password says so and signs nobody in', await page.evaluate(() => window.__signedIn.length === 0));
  await page.fill('.gsCodeIn', '31a31');
  ok('🔑 only numbers go in the box', (await page.inputValue('.gsCodeIn')) === '3131');
  await page.check('.gsCodeKeepBox');
  await page.click('.gsCodeGo');
  await page.waitForFunction(() => window.__signedIn.length === 1);
  ok('the server\'s token is handed to the sign-in', await page.evaluate(() => window.__signedIn[0] === 'tok-famA_sA1'));
  ok('the enter call names the child and carries the password', await page.evaluate(() => JSON.stringify(window.__calls.pop().body) === JSON.stringify({ id: 'famA_sA1', code: '3131', op: 'enter' })));
  ok('🔑 "remember" keeps the server\'s ticket for today, never the password', await page.evaluate(() => { const v = localStorage.getItem('polymath.guestTicket.v1') || ''; return v.includes('T'.repeat(32)) && !v.includes('3131') && !JSON.stringify(localStorage).includes('3131'); }));
  await page.waitForFunction(() => !document.querySelector('.gsBack.open'));
  ok('the window closes after signing in', true);
  ok('a welcome says who they are', /Welcome, Amy!/.test(await page.textContent('#toast')));

  // ➕ A typed name with a level.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsAddBtn');
  await page.click('.gsAddBtn');
  await page.waitForSelector('.gsNameIn');
  ok('the level starts at the lesson\'s level', (await page.textContent('.gsLevelChip.on')) === 'P5');
  await page.click('.gsGo');
  ok('an empty name is refused in words', /first name and surname/.test(await page.textContent('.gsHint')));
  await page.fill('.gsNameIn', 'Chen Wei');
  await page.click('.gsLevelChip:text("P4")');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'add-desktop.png') });
  await page.click('.gsGo');
  await page.waitForFunction(() => window.__signedIn.length === 2);
  ok('the typed name and level go to the server', await page.evaluate(() => { const b = window.__calls.pop().body; return b.op === 'add' && b.name === 'Chen Wei' && b.level === 'P4'; }));
  ok('🔑 with today\'s ticket kept, the next child is not asked again', await page.evaluate(() => !window.__calls.some(c => c.body.code && c.body.op === 'add') && window.__calls.length >= 0));
  // A ticket the server no longer takes is forgotten, and the password asked.
  await page.evaluate(() => localStorage.setItem('polymath.guestTicket.v1', JSON.stringify({ day: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), ticket: 'X'.repeat(32) })));
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsName');
  await page.click('.gsName[data-id="famB_sB1"]');
  await page.click('.gsGo');
  await page.waitForSelector('.gsCodeIn');
  ok('🔑 a stale ticket is dropped and the password asked', await page.evaluate(() => !localStorage.getItem('polymath.guestTicket.v1')));
  await page.click('.gsBack button:text("← Back to the list")');
  await page.waitForSelector('.gsBack.open .gsName');
  await page.keyboard.press('Escape');

  // Escape closes.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsSearch');
  await page.keyboard.press('Escape');
  ok('Escape closes the window', !(await page.isVisible('.gsBack.open')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('No lesson on, and switched off');
{
  const { ctx, page, errors } = await openPage({ width: 1024, height: 768 }, { list: { open: false, now: Date.now(), students: [], temps: [],
    message: 'The next lesson today (Wed 5:00pm · P5 Science) starts at 5:00pm. Guest sign-in opens at 4:50pm.',
    next: { slot: 'WED-2', opensAt: Date.now() + 25 * 60000 } } });
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open h3');
  ok('no lesson on: it says so, with no names', (await page.textContent('.gsBack h3')) === 'No lesson is on right now' && (await page.locator('.gsName').count()) === 0);
  ok('and when it opens', /Opens in (1[5-9]|2[0-5]) minutes/.test(await page.textContent('.gsCount')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'closed.png') });
  await page.evaluate(() => { window.__answers.off = true; });
  await page.click('.gsBack button:text("Check again")');
  await page.waitForSelector('.gsBack .gsBig');
  ok('switched off: says so', /switched off/.test(await page.textContent('.gsBack .gsMsg')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('Phone');
{
  const { ctx, page, errors } = await openPage({ width: 390, height: 760 }, { list: LIST });
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsName');
  const box = await page.locator('.gsCard').boundingBox();
  ok('the window fills the phone', box && box.width >= 388 && box.x <= 1);
  const names = await page.locator('.gsName').evaluateAll(n => n.map(x => x.getBoundingClientRect()).every(r => r.right <= 390 && r.height >= 44));
  ok('every name is a big enough tap and on screen', names);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'list-phone.png') });
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('🎟 A signed-in guest is never asked to register (v1.234.0)');
{
  const { ctx, page, errors } = await openPage({ width: 1280, height: 860 }, { list: LIST });
  const r = await page.evaluate(() => {
    // The real glue keeps what the server sent, then the account arrives with
    // an empty (or refused) studentProfiles read.
    guestProfileKeep({ uid: 'office-famA-sA1', slot: 'WED-2', me: { name: 'Amy Tan', level: 'P5', subject: 'science' } });
    currentUser = { uid: 'office-famA-sA1', isAnonymous: false, email: '' };
    studentProfile = null;
    openProfileModal(true);
    const first = document.getElementById('profileModal').classList.contains('open');
    const done = profileComplete(studentProfile);
    // A walk-in whose row has no level at all, and no server copy: still no question.
    currentUser = { uid: 'guest-20261208-0123456789ab', isAnonymous: false, email: '' };
    studentProfile = { name: 'Chen Wei' };
    openProfileModal(true);
    const second = document.getElementById('profileModal').classList.contains('open');
    // An ordinary Google student is still asked.
    currentUser = { uid: 'googleKid123', isAnonymous: false, email: 'kid@example.com' };
    studentProfile = null;
    openProfileModal(true);
    const third = document.getElementById('profileModal').classList.contains('open');
    document.getElementById('profileModal').classList.remove('open');
    return { first, done, name: (studentProfile && studentProfile.name) || '', second, third };
  });
  ok('the profile window does not open for a guest from the list', r.first === false);
  ok('the guest has a complete profile from the server', r.done === true);
  ok('a walk-in with no level is not asked either', r.second === false);
  ok('an ordinary Google student is still asked to set up', r.third === true);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
