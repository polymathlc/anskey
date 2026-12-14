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
   🏫 v1.250.0: the start screen's two doors (💻 online → Google, 🏫 centre →
   guest); the window asks "Where are you right now?" first and sends an
   online student to Google; the centre-only strip; a device the teacher
   approved today skips the question.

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
    // 🏫 v1.250.0: the ordinary Google sign-in, counted here.
    window.__google = 0;
    window.signIn = function () { window.__google++; };
    window.guestSignInInit();
    // The sign-in state arriving (nobody signed in) draws the top bar.
    window.renderAuthArea();
  }, answers);
  return { ctx, page, errors };
}

// 🏫 v1.250.0: "Where are you right now?" comes first on a device with no ticket.
async function atCentre(page) {
  await page.waitForSelector('.gsBack.open .gsPlaceBtn[data-place="centre"]');
  await page.click('.gsPlaceBtn[data-place="centre"]');
}

const LIST = { open: true, slot: 'WED-2', slotLabel: 'Wed 5:00pm · P5 Science', level: 'P5', subject: 'science',
  students: [{ id: 'famA_sA1', label: 'Amy Tan', level: 'P5' }, { id: 'famB_sB1', label: 'Ethan Lim (P5)', level: 'P5' }],
  temps: [{ id: 'tmp-aaaaaaaaaaaa', label: 'Bella Koh', level: 'P5', added: true }] };

console.log('Desktop: list, search, pick, sign in');
{
  const { ctx, page, errors } = await openPage({ width: 1280, height: 860 }, { list: LIST });
  ok('the start screen shows the guest door to someone not signed in', await page.isVisible('#emptyGuestBtn'));
  ok('🏫 the top bar offers "🏫 Centre guest"', await page.locator('#authArea button', { hasText: '🏫 Centre guest' }).count() === 1);
  ok('🏫 the start screen has two doors, online first, Google the bright one', await page.evaluate(() => {
    const doors = Array.from(document.querySelectorAll('#emptyGuest .emptyDoor'));
    const g = document.getElementById('emptyGoogleBtn'), c = document.getElementById('emptyGuestBtn');
    return doors.length === 2 && doors[0].classList.contains('emptyDoorOnline') && g.classList.contains('btnPrimary') && !c.classList.contains('btnPrimary')
      && /Online or at home/.test(doors[0].textContent) && /In class at the centre/.test(doors[1].textContent);
  }));
  ok('🏫 the two doors sit side by side on a computer', await page.evaluate(() => {
    const d = Array.from(document.querySelectorAll('#emptyGuest .emptyDoor')).map(n => n.getBoundingClientRect());
    return d.length === 2 && Math.abs(d[0].top - d[1].top) < 2 && d[0].right <= d[1].left;
  }));
  if (SHOTS) await page.locator('#emptyState').screenshot({ path: path.join(SHOTS, 'start-doors-desktop.png') });
  // (The page and this check both ran guestSignInInit, so a press may be counted twice: count "went up".)
  let googleBefore = await page.evaluate(() => window.__google);
  await page.click('#emptyGoogleBtn');
  ok('🏫 the 💻 door is the ordinary Google sign-in', await page.evaluate(n => window.__google > n, googleBefore));

  // 🏫 The first question, and the 💻 answer.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsPlaceBtn');
  ok('🏫 the window is called "🏫 Centre guest sign-in"', (await page.textContent('.gsHead h2')) === '🏫 Centre guest sign-in');
  ok('🏫 it asks "Where are you right now?" before anything is sent', (await page.textContent('.gsPlaceHead')) === 'Where are you right now?' && await page.evaluate(() => window.__calls.length === 0));
  ok('🏫 two big answers: the centre and online', await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('.gsPlaceBtn'));
    return b.length === 2 && b[0].dataset.place === 'centre' && b[1].dataset.place === 'online' && b.every(x => x.getBoundingClientRect().height >= 120);
  }));
  ok('🏫 the strip is not repeated under the question', !(await page.isVisible('.gsOnly')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'place-desktop.png') });
  await page.click('.gsPlaceBtn[data-place="online"]');
  await page.waitForSelector('.gsOnlineHead');
  ok('🏫 💻 online: told to sign in with Google, and no names listed', (await page.textContent('.gsOnlineHead')) === 'Online students sign in with Google' && (await page.locator('.gsName').count()) === 0 && await page.evaluate(() => window.__calls.length === 0));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'online-desktop.png') });
  await page.click('.gsOnlineBack');
  await page.waitForSelector('.gsPlaceBtn');
  ok('🏫 "I\'m in class at the centre" goes back to the question', (await page.locator('.gsPlaceBtn').count()) === 2);
  await page.click('.gsPlaceBtn[data-place="online"]');
  googleBefore = await page.evaluate(() => window.__google);
  await page.click('.gsOnlineGoogle');
  ok('🏫 💻 its Sign in with Google closes the window and opens Google', await page.evaluate(n => window.__google > n && !document.querySelector('.gsBack.open'), googleBefore));

  await page.click('#emptyGuestBtn');
  await atCentre(page);
  await page.waitForSelector('.gsBack.open .gsName');
  ok('🏫 every screen after the question says centre only', await page.isVisible('.gsOnly') && /Only for students sitting in class at the Polymath centre\./.test(await page.textContent('.gsOnly')) && /Learning online or at home\? Sign in with Google instead\./.test(await page.textContent('.gsOnly')));
  // The strip's own button is the way out for an online student who got this far.
  googleBefore = await page.evaluate(() => window.__google);
  await page.click('.gsOnlyGoogle');
  ok('🏫 the strip\'s Sign in with Google closes the window and opens Google', await page.evaluate(n => window.__google > n && !document.querySelector('.gsBack.open'), googleBefore));
  await page.click('#emptyGuestBtn');
  await atCentre(page);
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
  ok('🏫 a device the teacher approved today skips the question', (await page.locator('.gsPlaceBtn').count()) === 0);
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

  // Escape closes — the question too.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsPlaceBtn');
  ok('🏫 with the ticket forgotten, the question is asked again', (await page.locator('.gsPlaceBtn').count()) === 2);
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
  await atCentre(page);
  await page.waitForSelector('.gsBack.open .gsCenter h3');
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
  ok('🏫 the two doors stack on a phone', await page.evaluate(() => {
    const d = Array.from(document.querySelectorAll('#emptyGuest .emptyDoor')).map(n => n.getBoundingClientRect());
    return d.length === 2 && d[1].top >= d[0].bottom && d.every(r => r.right <= 390);
  }));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'start-doors-phone.png'), fullPage: true });
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsPlaceBtn');
  ok('🏫 the two answers fit the phone and are big taps', await page.evaluate(() => Array.from(document.querySelectorAll('.gsPlaceBtn')).map(n => n.getBoundingClientRect()).every(r => r.right <= 390 && r.left >= 0 && r.height >= 60)));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'place-phone.png') });
  await atCentre(page);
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
