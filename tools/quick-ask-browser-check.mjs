/* =====================================================================
   📸 Quick ask (v1.268.0) — the worksheet's button, in a real browser
   ---------------------------------------------------------------------
   `tools/quick-ask-check.mjs` walks live-class.js's side with a synthetic
   class. This asks the real page (index.html, Chromium): is 📸 Ask under
   Hide toolbar on the same right edge, the teacher's only, quiet before a
   class and a toast (never a drag box) when pressed with no class; does a
   press during a live class put up the REAL drag layer (snipAsk); does a
   double-click land its second click on the button rather than cancelling
   the box; does a real drag hand back a picture; do Esc and a tap with no
   box hand back nothing. The live class itself is a fixture stand-in
   (no LiveKit, no students).

     node tools/quick-ask-browser-check.mjs
     PW=/path/to/playwright/index.mjs node tools/quick-ask-browser-check.mjs
   ===================================================================== */
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) { console.log('quick-ask-browser-check: no Playwright at ' + PW + ' — skipped.'); process.exit(0); }

const FILE = pathToFileURL(path.resolve(process.argv[2] || 'index.html')).href;
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};
const browser = await chromium.launch();

async function open(viewport, role) {
  const ctx = await browser.newContext({ viewport });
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
  await page.goto(FILE);
  await page.waitForTimeout(900);
  await page.evaluate((role) => {
    try { localStorage.clear(); } catch (e) {}
    currentUser = role === 'student' ? { uid: 'stu-fixture', email: 'fixture-kid@example.com' } : { uid: 'teacher-fixture', email: ADMIN_EMAIL };
    if (role === 'student') studentProfile = { name: 'Fixture Kid', level: 'P5', subject: 'science', days: ['Monday'], slot: 0 };
    applyRoleUI();
    if (typeof applyRewardVisibility === 'function') applyRewardVisibility();
    document.querySelectorAll('.modalBack.open').forEach(m => m.classList.remove('open'));
    const t = document.getElementById('stuTour'); if (t) t.hidden = true;
    // A synthetic worksheet page (no PDF behind it), placed like a real one.
    const W = 600, H = 780;
    const host = document.getElementById('pagesContainer') || document.getElementById('viewerArea');
    const empty = document.getElementById('emptyState'); if (empty) empty.style.display = 'none';
    const wrap = document.createElement('div');
    wrap.className = 'pageWrap';
    wrap.style.cssText = 'position:relative;flex:none;width:' + W + 'px;height:' + H + 'px;background:#fff;margin:24px auto';
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c2 = canvas.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, W, H); c2.fillStyle = '#000'; c2.font = '20px sans-serif'; c2.fillText('1. Fixture question: which is a conductor?', 30, 80);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    wrap.appendChild(canvas); wrap.appendChild(svg); host.appendChild(wrap);
    pages = [{ num: 1, baseW: W, baseH: H, wrap, canvas, svg, page: null }];
    annotations = [];
    // The live class: a stand-in that calls the page's REAL drag box (snipAsk),
    // the same function the live class's env.cropQuestion uses.
    window.__qa = { live: false, calls: 0, busy: '', results: [] };
    liveClass = {
      isLive: () => window.__qa.live,
      isDemo: () => false, isOpen: () => window.__qa.live, roleChanged() {}, shareKind: () => '',
      state: () => ({ mode: window.__qa.live ? 'live' : 'closed', role: 'teacher', session: null }),
      open() { window.__qa.opened = (window.__qa.opened || 0) + 1; },
      quickAskState() {
        const q = window.__qa;
        return { show: true, ready: q.live && !q.busy, busy: q.busy, label: q.busy ? '⬚ Pick the question' : '📸 Ask', title: 'fixture' };
      },
      quickAsk() {
        const q = window.__qa; q.calls++;
        if (q.busy) return 'busy';
        q.busy = 'crop'; quickAskPaint();
        liveClassCropQuestion().then(img => { q.results.push(img); q.busy = ''; quickAskPaint(); });
        return '';
      }
    };
    quickAskPaint();
    window.__toasts = [];
    const t0 = window.toast; window.toast = function (m) { window.__toasts.push(String(m)); return t0.apply(this, arguments); };
  }, role || 'teacher');
  await page.waitForTimeout(150);
  return { ctx, page, errors };
}
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, right: window.innerWidth - r.right, vis: getComputedStyle(e).display !== 'none' && !e.hidden && r.width > 0, z: getComputedStyle(e).zIndex }; }, sel);
const qa = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__qa)));

console.log('📸 Quick ask — the page');
{
  const { ctx, page, errors } = await open({ width: 1280, height: 860 }, 'teacher');
  const tt = await rect(page, '#toolbarToggleBtn');
  const b = await rect(page, '#quickAskBtn');
  ok('teacher: 📸 Ask is shown', b && b.vis, JSON.stringify(b));
  ok('it sits under Hide toolbar on the same right edge', b && tt && b.y >= tt.y + tt.h && b.y - (tt.y + tt.h) < 20 && Math.abs(b.right - tt.right) < 2, JSON.stringify({ tt, b }));
  ok('before a class it reads 📸 Ask and is not "ready"', await page.evaluate(() => /Ask/.test(document.querySelector('#quickAskBtn').textContent) && !document.querySelector('#quickAskBtn').classList.contains('ready')));
  await page.click('#quickAskBtn');
  await page.waitForTimeout(100);
  ok('no class: a toast, no drag box, nothing asked', (await page.evaluate(() => window.__toasts.some(m => /Start the live class first/.test(m)) && document.getElementById('snipLayer').hidden)) && (await qa(page)).calls === 0);

  await page.evaluate(() => { window.__qa.live = true; quickAskPaint(); });
  ok('live: the button turns ready (blue)', await page.evaluate(() => document.querySelector('#quickAskBtn').classList.contains('ready')));

  // A double-click: the first press puts the real drag layer up, the second lands on the button.
  await page.dblclick('#quickAskBtn');
  await page.waitForTimeout(150);
  let s = await qa(page);
  ok('double-click: two presses reached the button, one ask started', s.calls === 2 && s.busy === 'crop', JSON.stringify(s));
  ok('…and the drag box is still up (the second click did not cancel it)', await page.evaluate(() => !document.getElementById('snipLayer').hidden && document.getElementById('snipLayer').classList.contains('asking')));
  const bz = await rect(page, '#quickAskBtn'), lz = await rect(page, '#snipLayer');
  ok('while busy the button sits above the drag layer', Number(bz.z) > Number(lz.z), bz.z + ' vs ' + lz.z);
  ok('no "Already asking" toast from a double-click', !(await page.evaluate(() => window.__toasts.some(m => /Already asking/.test(m)))));

  // A real drag over the question hands back a picture.
  const pr = await rect(page, '.pageWrap');
  await page.mouse.move(pr.x + 20, pr.y + 50);
  await page.mouse.down();
  await page.mouse.move(pr.x + 200, pr.y + 100, { steps: 4 });
  await page.mouse.move(pr.x + 420, pr.y + 120, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__qa.results.length === 1, null, { timeout: 5000 }).catch(() => {});
  s = await qa(page);
  ok('a real drag hands back the painted question', s.results.length === 1 && /^data:image\/jpeg;base64,/.test(s.results[0]), JSON.stringify(s.results).slice(0, 120));
  ok('the layer is gone and the button idle again', await page.evaluate(() => document.getElementById('snipLayer').hidden && !document.querySelector('#quickAskBtn').classList.contains('busy')));

  // Esc cancels.
  await page.click('#quickAskBtn');
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__qa.results.length === 2, null, { timeout: 3000 }).catch(() => {});
  s = await qa(page);
  ok('Esc: nothing handed back', s.results.length === 2 && s.results[1] === '', JSON.stringify(s.results.slice(1)));

  // A tap with no box (an empty selection).
  await page.click('#quickAskBtn');
  await page.waitForTimeout(150);
  await page.mouse.click(pr.x + 300, pr.y + 400);
  await page.waitForFunction(() => window.__qa.results.length === 3, null, { timeout: 3000 }).catch(() => {});
  s = await qa(page);
  ok('a tap with no box: nothing handed back', s.results.length === 3 && s.results[2] === '', JSON.stringify(s.results.slice(2)));

  // A real later second press while busy explains itself.
  await page.click('#quickAskBtn');
  await page.waitForTimeout(1400);
  await page.click('#quickAskBtn');
  await page.waitForTimeout(100);
  ok('a later second press says it is already asking', await page.evaluate(() => window.__toasts.some(m => /Already asking/.test(m))));
  await page.keyboard.press('Escape');

  // Hidden in a screen recording, and on a phone the label folds to the icon.
  await page.evaluate(() => document.body.classList.add('lessonScreenRec'));
  ok('hidden from a screen recording', await page.evaluate(() => getComputedStyle(document.getElementById('quickAskBtn')).visibility === 'hidden'));
  await page.evaluate(() => document.body.classList.remove('lessonScreenRec'));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 390, height: 780 }, 'teacher');
  const b = await rect(page, '#quickAskBtn'), tt = await rect(page, '#toolbarToggleBtn');
  ok('phone: icon only, still under Hide toolbar', b.vis && b.w < 70 && b.y >= tt.y + tt.h, JSON.stringify({ b, tt }));
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 1280, height: 860 }, 'student');
  ok('student: no 📸 Ask', !(await rect(page, '#quickAskBtn')).vis);
  await ctx.close();
}
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
