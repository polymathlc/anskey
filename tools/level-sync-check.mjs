/* =====================================================================
   🎓 Level from /student (v1.201.0) — in a real browser
   ---------------------------------------------------------------------
   `tools/level-sync-tests.mjs` pins the rules. This asks the page itself:
   a signed-in student whose own profile says "P4 · Maths & Science" but
   whose approval on polymathlc.com.sg/student says P6 Science — does the
   header switch to P6 Science, is the shared roster row written with only
   the level and subject, is the profile window locked to P6 Science, and
   does an admin's later Edit (a sibling added at P4) reach the open app
   live? And for a paused account nothing may change at all.
   Firebase is stubbed: what is checked is what the page shows and writes.

     node tools/level-sync-check.mjs
     PW=/path/to/playwright/index.mjs node tools/level-sync-check.mjs
   ===================================================================== */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) {
  try { ({ chromium } = await import('playwright')); }
  catch (e2) { console.log('level-sync-check: no Playwright — skipped.'); process.exit(0); }
}

const FILE = pathToFileURL(path.resolve(process.argv[2] || 'index.html')).href;
const SHOTS = process.env.LV_SCREENSHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
await page.addInitScript(() => {
  const chain = () => new Proxy(function () { return chain(); }, {
    get: (t, k) => (k === 'then' ? undefined : chain()),
    apply: () => chain(), construct: () => chain(), set: () => true
  });
  window.pdfjsLib = chain(); window.firebase = chain(); window.grecaptcha = chain();
});
await page.route(/firebase-[a-z]+-compat\.js(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('dialog', d => d.dismiss().catch(() => {}));
await page.goto(FILE);
await page.waitForTimeout(900);

// A fake Firestore: studentAccess/{uid} snapshots are pushed by the test,
// studentProfiles writes are recorded.
await page.evaluate(() => {
  window.__lv = { writes: [], listeners: {} };
  const FieldValue = { serverTimestamp: () => '__ts__', delete: () => '__del__' };
  window.firebase = window.firebase || {};
  try { window.firebase.firestore.FieldValue = FieldValue; } catch (e) {}
  window.__lvFieldValue = FieldValue;
  db = {
    collection: (name) => ({
      doc: (id) => ({
        onSnapshot: (cb) => { window.__lv.listeners[name + '/' + id] = cb; return () => { delete window.__lv.listeners[name + '/' + id]; }; },
        set: (data, opts) => { window.__lv.writes.push({ path: name + '/' + id, data, opts }); return Promise.resolve(); },
        get: () => Promise.resolve({ exists: false, data: () => null })
      })
    })
  };
  window.__lvPush = (uid, data) => {
    const cb = window.__lv.listeners['studentAccess/' + uid];
    if (cb) cb({ exists: !!data, data: () => data });
    return !!cb;
  };
});

const state = () => page.evaluate(() => ({
  role: (document.querySelector('.authRole') || {}).textContent || '',
  level: studentProfile && studentProfile.level,
  subject: studentProfile && studentProfile.subject,
  writes: window.__lv.writes.map(w => ({ path: w.path, keys: Object.keys(w.data).sort().join(','), level: w.data.level, subject: w.data.subject })),
  listening: Object.keys(window.__lv.listeners)
}));

// 1. The reported case.
const started = await page.evaluate(() => {
  if (!window.firebase.firestore || !window.firebase.firestore.FieldValue || !window.firebase.firestore.FieldValue.serverTimestamp) {
    window.firebase = { firestore: { FieldValue: window.__lvFieldValue } };
  }
  currentUser = { uid: 'kid1', email: 'kid@example.com', displayName: 'Kid', isAnonymous: false };
  studentProfile = { name: 'Kid', level: 'P4', subject: 'both', lsChangesUsed: 1, days: ['Monday'], slot: 1 };
  studentProfileLoadedFor = 'kid1';
  startLevelSync(currentUser);
  renderAuthArea();
  return Object.keys(window.__lv.listeners);
});
ok('a student sign-in listens to their own studentAccess record', started.indexOf('studentAccess/kid1') !== -1, JSON.stringify(started));
let s = await state();
ok('before the approval arrives the header shows their old P4 profile', /P4/.test(s.role), s.role);

await page.evaluate(() => __lvPush('kid1', { status: 'approved', children: [{ name: 'Kid', level: 'P6', subjects: 'science' }] }));
await page.waitForTimeout(150);
s = await state();
ok('the profile becomes P6 Science', s.level === 'P6' && s.subject === 'science', JSON.stringify(s));
ok('the header reads "P6 · Science"', /P6\s*·\s*Science/.test(s.role), s.role);
ok('the shared roster row is written once, level and subject only',
  s.writes.length === 1 && s.writes[0].path === 'studentProfiles/kid1' && s.writes[0].level === 'P6' && s.writes[0].subject === 'science' &&
  s.writes[0].keys === 'level,levelSource,levelSyncedAt,subject', JSON.stringify(s.writes));
const kept = await page.evaluate(() => studentProfile.name + '|' + studentProfile.days.join() + '|' + studentProfile.slot + '|' + studentProfile.lsChangesUsed);
ok('name, class days, slot and the one change are untouched', kept === 'Kid|Monday|1|1', kept);

// A repeated snapshot changes nothing.
await page.evaluate(() => __lvPush('kid1', { status: 'approved', children: [{ name: 'Kid', level: 'P6', subjects: 'science' }] }));
await page.waitForTimeout(100);
s = await state();
ok('the same approval again writes nothing more', s.writes.length === 1, JSON.stringify(s.writes));

// 2. The profile window obeys the approval.
const modal = await page.evaluate(() => {
  openProfileModal(false);
  return {
    levels: [...document.querySelectorAll('#profileLevelRow .pickChip')].map(b => b.getAttribute('data-level') + (b.classList.contains('active') ? '*' : '')),
    subjects: [...document.querySelectorAll('#profileSubjectRow .pickChip')].map(b => b.getAttribute('data-subject') + (b.classList.contains('active') ? '*' : '')),
    locked: profileLocked,
    hint: document.getElementById('profileLockHint').textContent
  };
});
ok('the profile window offers only P6, picked', JSON.stringify(modal.levels) === '["P6*"]', JSON.stringify(modal));
ok('…and only Science, picked', JSON.stringify(modal.subjects) === '["science*"]', JSON.stringify(modal));
ok('…locked, saying it comes from the enrolment', modal.locked && /Polymath enrolment/.test(modal.hint), JSON.stringify(modal));
if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'profile-locked-p6.png') });

// 3. An admin adds a sibling at P4 Math while the app is open.
await page.evaluate(() => __lvPush('kid1', { status: 'approved', children: [{ name: 'Kid', level: 'P6', subjects: 'science' }, { name: 'Small', level: 'P4', subjects: 'math' }] }));
await page.waitForTimeout(150);
const sib = await page.evaluate(() => ({
  levels: [...document.querySelectorAll('#profileLevelRow .pickChip')].map(b => b.getAttribute('data-level') + (b.classList.contains('active') ? '*' : '')),
  locked: profileLocked, level: studentProfile.level
}));
ok('a sibling added live: the window offers P4 and P6, P6 still picked, unlocked', JSON.stringify(sib.levels) === '["P4","P6*"]' && !sib.locked && sib.level === 'P6', JSON.stringify(sib));
await page.evaluate(() => document.querySelector('#profileLevelRow .pickChip[data-level="P4"]').click());
const sw = await page.evaluate(() => ({
  subjects: [...document.querySelectorAll('#profileSubjectRow .pickChip')].map(b => b.getAttribute('data-subject') + (b.classList.contains('active') ? '*' : ''))
}));
ok('picking P4 offers only that child\'s Math', JSON.stringify(sw.subjects) === '["math*"]', JSON.stringify(sw));
await page.evaluate(() => { document.getElementById('profileModal').classList.remove('open'); });

// 4. The admin moves Kid down to P5: the profile (not one of the levels now) follows.
await page.evaluate(() => __lvPush('kid1', { status: 'approved', children: [{ name: 'Kid', level: 'P5', subjects: 'both' }] }));
await page.waitForTimeout(150);
s = await state();
ok('an admin Edit to P5 Maths & Science reaches the open app', s.level === 'P5' && s.subject === 'both' && /P5/.test(s.role), JSON.stringify(s));
ok('…and is written to the roster', s.writes.length === 2 && s.writes[1].level === 'P5' && s.writes[1].subject === 'both', JSON.stringify(s.writes));

// 5. Paused: nothing changes.
await page.evaluate(() => __lvPush('kid1', { status: 'revoked', children: [{ name: 'Kid', level: 'P3', subjects: 'science' }] }));
await page.waitForTimeout(150);
s = await state();
ok('a paused account changes nothing', s.level === 'P5' && s.writes.length === 2, JSON.stringify(s));
const free = await page.evaluate(() => { openProfileModal(false); const n = document.querySelectorAll('#profileLevelRow .pickChip').length; document.getElementById('profileModal').classList.remove('open'); return n; });
ok('…and the profile window offers every level again', free >= 4, String(free));

// 7. 👨‍👩‍👧 v1.269.0: one parent login, two children (Wen Qi: Louis and Miya).
const fam0 = await page.evaluate(() => {
  stopLevelSync();
  window.__lv.listeners = {};
  window.__lv.writes = [];
  try { localStorage.removeItem('polymath.child.v1.fam1'); } catch (e) {}
  currentUser = { uid: 'fam1', email: 'wenqi@example.com', displayName: 'Wen Qi', isAnonymous: false, photoURL: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' };
  studentProfile = { name: 'Louis Tan Jun Wei', level: 'P5', subject: 'math', lsChangesUsed: 0, days: ['Saturday'], slot: 0 };
  studentProfileLoadedFor = 'fam1';
  startLevelSync(currentUser);
  __lvPush('fam1', { status: 'approved', children: [{ name: 'Louis Tan', level: 'P5', subjects: 'math' }, { name: 'Miya Tan', level: 'P4', subjects: 'science' }] });
  return null;
});
await page.waitForTimeout(150);
const famState = () => page.evaluate(() => ({
  kids: [...document.querySelectorAll('#authArea .authFamily [data-pfc-child]')].map(b => b.getAttribute('data-pfc-child') + (b.getAttribute('aria-checked') === 'true' ? '*' : '')),
  name: studentProfile && studentProfile.name, level: studentProfile && studentProfile.level, subject: studentProfile && studentProfile.subject,
  role: (document.querySelector('.authRole') || {}).textContent || '',
  stored: localStorage.getItem('polymath.child.v1.fam1'),
  writes: window.__lv.writes.map(w => ({ level: w.data.level, subject: w.data.subject, name: typeof w.data.name === 'string' ? w.data.name : null, familyNames: w.data.familyNames ? JSON.parse(JSON.stringify(w.data.familyNames)) : null, hasName: 'name' in w.data }))
}));
let f = await famState();
ok('family: the header shows both children, Louis (the profile\'s own name) ticked', JSON.stringify(f.kids) === '["louis-tan*","miya-tan"]', JSON.stringify(f));
ok('family: before any tap nothing about the child changes (P5 Maths, his full name, no name written)', f.level === 'P5' && f.subject === 'math' && f.name === 'Louis Tan Jun Wei' && f.writes.every(w => !w.hasName), JSON.stringify(f));
if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'family-louis.png') });
await page.evaluate(() => document.querySelector('#authArea .authFamily [data-pfc-child="miya-tan"]').click());
await page.waitForTimeout(150);
f = await famState();
ok('family: tapping Miya makes Ans Key Miya: P4 Science and her name', f.level === 'P4' && f.subject === 'science' && f.name === 'Miya Tan' && /P4\s*·\s*Science/.test(f.role), JSON.stringify(f));
ok('family: the header ticks Miya, and the pick is remembered on this device', JSON.stringify(f.kids) === '["louis-tan","miya-tan*"]' && f.stored === 'miya-tan', JSON.stringify(f));
const last = f.writes[f.writes.length - 1] || {};
ok('family: the roster row gets her level, subject and name, and keeps Louis\'s full name for later',
  last.level === 'P4' && last.subject === 'science' && last.name === 'Miya Tan' && last.familyNames && last.familyNames['louis-tan'] === 'Louis Tan Jun Wei', JSON.stringify(last));
const famLive = await page.evaluate(() => ({ kids: familyChildren().map(c => c.key).join(), shown: familyShownChild() && familyShownChild().key }));
ok('family: the children and who is shown, as the live class asks for them', famLive.kids === 'louis-tan,miya-tan' && famLive.shown === 'miya-tan', JSON.stringify(famLive));
const famModal = await page.evaluate(() => {
  openProfileModal(false);
  const out = { levels: [...document.querySelectorAll('#profileLevelRow .pickChip')].map(b => b.getAttribute('data-level') + (b.classList.contains('active') ? '*' : '')), locked: profileLocked, hint: document.getElementById('profileLockHint').textContent };
  document.getElementById('profileModal').classList.remove('open');
  return out;
});
ok('family: the profile window shows Miya\'s P4, locked, and says to switch with the names', famModal.levels.indexOf('P4*') >= 0 && famModal.locked && /Switch child/.test(famModal.hint), JSON.stringify(famModal));
if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'family-miya.png') });
await page.evaluate(() => document.querySelector('#authArea .authFamily [data-pfc-child="louis-tan"]').click());
await page.waitForTimeout(150);
f = await famState();
ok('family: back to Louis brings back his full name, P5 Maths', f.level === 'P5' && f.subject === 'math' && f.name === 'Louis Tan Jun Wei' && f.stored === 'louis-tan', JSON.stringify(f));
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(100);
const fits = await page.evaluate(() => {
  const box = document.querySelector('#authArea .authFamily');
  const withKids = document.documentElement.scrollWidth;
  const r = box.getBoundingClientRect();
  const shown = [...box.querySelectorAll('.pfc-kid')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.getAttribute('data-pfc-child'));
  const next = box.nextSibling;
  box.remove();
  const without = document.documentElement.scrollWidth;
  document.getElementById('authArea').insertBefore(box, next);
  return { withKids, without, inner: innerWidth, kidsWidth: Math.round(r.width), kidsHeight: Math.round(r.height), shown };
});
ok('family: on a phone only the child in view shows, in one small circle in place of the parent's photo, so the header is no wider',
  JSON.stringify(fits.shown) === '["louis-tan"]' && fits.kidsWidth <= 70 && fits.kidsHeight <= 40 && fits.withKids <= Math.max(fits.inner, fits.without) + 1, JSON.stringify(fits));
await page.evaluate(() => document.querySelector('#authArea .authFamily [data-pfc-child="louis-tan"]').click());
await page.waitForTimeout(150);
f = await famState();
ok('family: on a phone, tapping the circle moves on to Miya', f.name === 'Miya Tan' && f.level === 'P4' && JSON.stringify(f.kids) === '["louis-tan","miya-tan*"]', JSON.stringify(f));
if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'family-phone.png') });
await page.setViewportSize({ width: 1280, height: 860 });

// 6. The teacher is never synced.
const teacher = await page.evaluate(() => {
  stopLevelSync();
  window.__lv.listeners = {};
  currentUser = { uid: 'teach', email: 'chungzhikai@gmail.com', displayName: 'T', isAnonymous: false };
  startLevelSync(currentUser);
  return Object.keys(window.__lv.listeners).length + '|' + (profileLevelSync() === null);
});
ok('the teacher never listens or gets locked', teacher === '0|true', teacher);

const mine = errors.filter(m => /levelSync|LevelSync|level-sync|family|Family/.test(m));
ok('no page errors from the level sync', mine.length === 0, mine.join('\n'));

await browser.close();
console.log('\nlevel-sync-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
