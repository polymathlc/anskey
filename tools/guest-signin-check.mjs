/* =====================================================================
   👋 GUEST SIGN-IN — in a real browser (v1.226.0, 🔑 password v1.227.0)
   ---------------------------------------------------------------------
   The real page, with Firebase stubbed and the `guest` action answered
   here: the start screen's door and the top bar's 👋 Guest show to someone
   not signed in; the window lists this lesson's names, finds one as you
   type, asks "I am …" and hands the server's token to the sign-in; ➕ adds
   a typed name with a level; no lesson on shows when it opens; guest
   sign-in switched off says so; keys never reach the page; Escape closes;
   a phone fits.
   🏫 v1.250.0: the start screen's two doors (💻 online → Google, 🏫 centre →
   guest) and the centre-only strip.
   🙋 v1.255.0: no password. A child taps their name and presses Request
   entry; the window waits; the TEACHER's pop-up (guest-requests.js, on the
   same page here with wheelTeacher stubbed, so one fake server serves both)
   lists them; ✓ Let in signs the child in, ✕ Decline says so, Cancel and
   Escape take the request back, a request nobody answered offers Ask again.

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
    // 🙋 One fake server for both sides: the child's requests, the teacher's yes.
    window.__reqs = {}; window.__reqN = 0; window.__teacherNow = false;
    window.wheelTeacher = function () { return !!window.__teacherNow; };
    const NAMES = { famA_sA1: 'Amy Tan', famB_sB1: 'Ethan Lim', 'tmp-aaaaaaaaaaaa': 'Bella Koh' };
    const rows = () => Object.values(window.__reqs).filter(r => r.status === 'waiting')
      .map(r => ({ id: r.id, name: r.name, level: r.level, note: r.note, slotLabel: 'Wed 5:00pm · P5 Science', at: r.at }));
    window.liveClassCall = async function (action, body) {
      window.__calls.push({ action, body });
      const a = window.__answers;
      if (action === 'guestreq') {
        if (!window.__teacherNow) { const e = new Error('Only the teacher can do that.'); e.code = 'teacher_only'; throw e; }
        if (body.op === 'list') return { requests: rows(), now: Date.now(), pollMs: 3000 };
        let changed = 0;
        for (const r of Object.values(window.__reqs)) {
          if (r.status === 'waiting' && (body.all || r.id === body.id)) { r.status = body.op === 'approve' ? 'approved' : 'declined'; changed++; }
        }
        return { changed, requests: rows(), now: Date.now(), pollMs: 3000 };
      }
      if (a.off) { const e = new Error('Guest sign-in is switched off. Sign in with Google, or ask your teacher.'); e.code = 'guest_off'; throw e; }
      if (body.op === 'list') return a.list;
      if (body.op === 'request') {
        const id = 'req-' + String(++window.__reqN).padStart(12, '0');
        const name = body.id ? NAMES[body.id] || 'Someone' : body.name;
        window.__reqs[id] = { id, name, level: body.level || 'P5', note: body.id ? 'list' : 'new', at: Date.now(), status: 'waiting', body };
        return { request: { id, status: 'waiting', name, level: body.level || 'P5', note: body.id ? 'list' : 'new', at: Date.now() }, now: Date.now() };
      }
      if (body.op === 'wait') {
        const r = window.__reqs[body.request];
        if (!r) { const e = new Error('That request is no longer there.'); e.code = 'request_gone'; e.status = 404; throw e; }
        if (r.status === 'approved') {
          r.status = 'done';
          return { status: 'approved', token: 'tok-' + (r.body.id || 'add'), uid: r.body.id ? 'office-x' : 'guest-1',
            me: { id: r.body.id || 'tmp-1', name: r.name, level: r.level, subject: 'science', kind: r.body.id ? 'roster' : 'added' } };
        }
        return { status: r.status === 'done' ? 'waiting' : r.status, now: Date.now() };
      }
      if (body.op === 'cancel') {
        const r = window.__reqs[body.request];
        if (r && r.status === 'waiting') r.status = 'cancelled';
        return { status: 'cancelled' };
      }
      throw new Error('unexpected ' + body.op);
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

// 🙋 The teacher's pop-up, asked now (it otherwise asks on its own clock).
async function teacherLooks(page) {
  await page.evaluate(() => { window.__teacherNow = true; window.guestRequests.refresh(); });
}
async function lastCall(page, op) {
  return page.evaluate(op => { const c = window.__calls.filter(x => x.body && x.body.op === op).pop(); return c ? c.body : null; }, op);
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

  // The window opens straight on the list: no question, no password.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsName');
  ok('🏫 the window is called "🏫 Centre guest sign-in"', (await page.textContent('.gsHead h2')) === '🏫 Centre guest sign-in');
  ok('🙋 no "Where are you?" question and no password box', (await page.locator('.gsPlaceBtn, .gsCodeIn').count()) === 0);
  ok('🏫 the window says centre only', await page.isVisible('.gsOnly') && /Only for students sitting in class at the Polymath centre\./.test(await page.textContent('.gsOnly')) && /Learning online or at home\? Sign in with Google instead\./.test(await page.textContent('.gsOnly')));
  ok('🙋 it says how you get in', (await page.textContent('.gsLead')) === 'Tap your name, then press Request entry. Your teacher lets you in.');
  // The strip's own button is the way out for an online student.
  googleBefore = await page.evaluate(() => window.__google);
  await page.click('.gsOnlyGoogle');
  ok('🏫 the strip\'s Sign in with Google closes the window and opens Google', await page.evaluate(n => window.__google > n && !document.querySelector('.gsBack.open'), googleBefore));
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
  ok('🙋 the button says Request entry, and who', (await page.textContent('.gsGo')) === '🙋 Request entry as Amy Tan');

  // 🙋 Ask, wait, the teacher's pop-up, ✓ Let in.
  await page.click('.gsGo');
  await page.waitForSelector('.gsWaitHead');
  ok('🙋 the child waits for the teacher', (await page.textContent('.gsWaitHead')) === 'Waiting for your teacher…' && /Asked to join as Amy Tan\./.test(await page.textContent('.gsWaitWho')));
  ok('🙋 the request names the child and carries no password', JSON.stringify(await lastCall(page, 'request')) === JSON.stringify({ id: 'famA_sA1', op: 'request' }));
  await page.waitForTimeout(3200);
  ok('🙋 asking signs nobody in, and the window keeps asking', await page.evaluate(() => window.__signedIn.length === 0 && window.__calls.some(c => c.body.op === 'wait')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'waiting-desktop.png') });
  ok('🙋 no pop-up on a page that is not the teacher\'s', !(await page.isVisible('#guestReqBox')) && await page.evaluate(() => !window.__calls.some(c => c.action === 'guestreq')));
  await teacherLooks(page);
  await page.waitForSelector('#guestReqBox:not([hidden]) .grRow');
  ok('🙋 the teacher\'s pop-up shows the child asking', (await page.textContent('.grRow .grName')) === 'Amy Tan' && /On this class list · P5 · just now/.test(await page.textContent('.grRow .grInfo')));
  ok('🙋 the pop-up sits above the guest window and the live lesson', await page.evaluate(() => +getComputedStyle(document.getElementById('guestReqBox')).zIndex > 4400));
  ok('🙋 the tab title counts the child waiting', /^\(1\) 🙋 /.test(await page.title()));
  if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, 'teacher-popup-desktop.png') }); }
  await page.evaluate(() => document.querySelector('.grRow .grYes').click());
  await page.waitForFunction(() => window.__signedIn.length === 1, null, { timeout: 15000 });
  ok('🙋 ✓ Let in: the child\'s device is signed in with the server\'s token', await page.evaluate(() => window.__signedIn[0] === 'tok-famA_sA1'));
  ok('🙋 the yes named that request and nothing else', JSON.stringify(await page.evaluate(() => window.__calls.filter(c => c.action === 'guestreq' && c.body.op === 'approve').pop().body)) === JSON.stringify({ id: 'req-000000000001', op: 'approve' }));
  await page.waitForFunction(() => !document.querySelector('.gsBack.open'));
  ok('the window closes after signing in', true);
  ok('a welcome says who they are', /Welcome, Amy!/.test(await page.textContent('#toast')) || /Amy Tan is let in/.test(await page.textContent('#toast')));
  ok('🙋 the pop-up goes once nobody is waiting, and the title is clean', await page.evaluate(() => document.getElementById('guestReqBox').hidden && !/🙋/.test(document.title)));

  // ✕ Decline.
  await page.click('#emptyGuestBtn');
  await page.waitForSelector('.gsBack.open .gsName');
  await page.click('.gsName[data-id="famB_sB1"]');
  await page.click('.gsGo');
  await page.waitForSelector('.gsWaitHead');
  await page.evaluate(() => window.guestRequests.refresh());
  await page.waitForSelector('#guestReqBox:not([hidden]) .grRow');
  await page.evaluate(() => document.querySelector('.grRow .grNo').click());
  await page.waitForSelector('.gsDeclined', { timeout: 15000 });
  ok('🙋 ✕ Decline: the child is told, and nobody is signed in', /did not let you in/.test(await page.textContent('.gsDeclined h3')) && await page.evaluate(() => window.__signedIn.length === 1));
  ok('🙋 a declined child is pointed to Google', /Google/.test(await page.textContent('.gsDeclined')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'declined-desktop.png') });
  await page.click('.gsBackList');
  await page.waitForSelector('.gsBack.open .gsName');

  // ➕ A typed name with a level, then Cancel.
  await page.click('.gsAddBtn');
  await page.waitForSelector('.gsNameIn');
  ok('the level starts at the lesson\'s level', (await page.textContent('.gsLevelChip.on')) === 'P5');
  await page.click('.gsGo');
  ok('an empty name is refused in words', /first name and surname/.test(await page.textContent('.gsHint')));
  await page.fill('.gsNameIn', 'Chen Wei');
  await page.click('.gsLevelChip:text("P4")');
  ok('🙋 the typed name asks too', (await page.textContent('.gsAdd .gsGo')) === '🙋 Request entry');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'add-desktop.png') });
  await page.click('.gsGo');
  await page.waitForSelector('.gsWaitHead');
  ok('the typed name and level go to the server', JSON.stringify(await lastCall(page, 'request')) === JSON.stringify({ name: 'Chen Wei', level: 'P4', op: 'request' }));
  await page.evaluate(() => window.guestRequests.refresh());
  await page.waitForSelector('#guestReqBox:not([hidden]) .grRow');
  ok('🙋 the pop-up says a typed name is on no list', /New name, not on any class list · P4/.test(await page.textContent('.grRow .grInfo')));
  await page.click('.gsWaitCancel');
  await page.waitForSelector('.gsBack.open .gsName');
  ok('🙋 Cancel takes the request back', await page.evaluate(() => Object.values(window.__reqs).some(r => r.name === 'Chen Wei' && r.status === 'cancelled')));
  await page.evaluate(() => window.guestRequests.refresh());
  await page.waitForFunction(() => document.getElementById('guestReqBox').hidden);
  ok('🙋 and the teacher\'s pop-up lets it go', true);

  // Nobody answers: ⌛ and Ask again.
  await page.click('.gsName[data-id="famA_sA1"]');
  await page.click('.gsGo');
  await page.waitForSelector('.gsWaitHead');
  await page.evaluate(() => { for (const r of Object.values(window.__reqs)) if (r.status === 'waiting') r.status = 'expired'; });
  await page.waitForSelector('.gsExpired', { timeout: 15000 });
  ok('🙋 a request nobody answered says so', /has not answered/.test(await page.textContent('.gsExpired h3')));
  const before = await page.evaluate(() => window.__calls.filter(c => c.body.op === 'request').length);
  await page.click('.gsAskAgain');
  await page.waitForSelector('.gsWaitHead');
  ok('🙋 Ask again sends a new request', await page.evaluate(n => window.__calls.filter(c => c.body.op === 'request').length === n + 1, before));

  // Escape while waiting closes and takes the request back.
  await page.keyboard.press('Escape');
  ok('Escape closes the window', !(await page.isVisible('.gsBack.open')));
  await page.waitForFunction(() => window.__calls.some(c => c.body.op === 'cancel' && c.body.request === 'req-000000000005'));
  ok('🙋 and takes the request back', await page.evaluate(() => window.__reqs['req-000000000005'].status === 'cancelled'));

  // ✓ Let all in.
  await page.evaluate(async () => {
    await window.liveClassCall('guest', { op: 'request', id: 'famA_sA1' });
    await window.liveClassCall('guest', { op: 'request', name: 'Bo Lee', level: 'P6' });
    window.guestRequests.refresh();
  });
  await page.waitForFunction(() => document.querySelectorAll('#guestReqBox:not([hidden]) .grRow').length === 2);
  ok('🙋 two children: ✓ Let all 2 in', (await page.textContent('.grAll')) === '✓ Let all 2 in');
  await page.click('.grFold');
  ok('🙋 ▁ folds it to a pill', await page.isVisible('#guestReqPill') && !(await page.isVisible('#guestReqBox')) && (await page.textContent('#guestReqPill')) === '🙋 2 children asking to join');
  await page.click('#guestReqPill');
  await page.click('.grAll');
  await page.waitForFunction(() => document.getElementById('guestReqBox').hidden);
  ok('🙋 ✓ Let all in lets both in', await page.evaluate(() => Object.values(window.__reqs).filter(r => r.status === 'approved').length === 2));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('No lesson on, and switched off');
{
  const { ctx, page, errors } = await openPage({ width: 1024, height: 768 }, { list: { open: false, now: Date.now(), students: [], temps: [],
    message: 'The next lesson today (Wed 5:00pm · P5 Science) starts at 5:00pm. Guest sign-in opens at 4:50pm.',
    next: { slot: 'WED-2', opensAt: Date.now() + 24.5 * 60000 } } });
  await page.click('#emptyGuestBtn');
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
  await page.waitForSelector('.gsBack.open .gsName');
  const box = await page.locator('.gsCard').boundingBox();
  ok('the window fills the phone', box && box.width >= 388 && box.x <= 1);
  const names = await page.locator('.gsName').evaluateAll(n => n.map(x => x.getBoundingClientRect()).every(r => r.right <= 390 && r.height >= 44));
  ok('every name is a big enough tap and on screen', names);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'list-phone.png') });
  await page.click('.gsName[data-id="famA_sA1"]');
  await page.click('.gsGo');
  await page.waitForSelector('.gsWaitHead');
  ok('🙋 the waiting screen fits the phone', await page.evaluate(() => { const r = document.querySelector('.gsWait').getBoundingClientRect(); const c = document.querySelector('.gsWaitCancel').getBoundingClientRect(); return r.right <= 390 && c.height >= 44 && c.bottom <= 760; }));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'waiting-phone.png') });
  await page.evaluate(() => { window.__teacherNow = true; window.guestRequests.refresh(); });
  await page.waitForSelector('#guestReqBox:not([hidden]) .grRow');
  ok('🙋 the teacher\'s pop-up fits a phone too', await page.evaluate(() => { const r = document.getElementById('guestReqBox').getBoundingClientRect(); const b = document.querySelector('.grYes').getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.bottom <= 760 && b.height >= 40; }));
  if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, 'teacher-popup-phone.png') }); }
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
