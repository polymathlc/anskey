// 🪟 Live class window (v1.249.0) — move, resize and the four sizes, in real
// Chromium, with a mouse on a computer and with a FINGER on an iPad.
//
// Zhi Kai: "I still cannot minimise and resize the small rectangle … Revamp."
// The window used to move and resize only at one size (the Window), from one
// faint corner. Every check here drives the real live-class.js through its
// own handles, so a handle that only LOOKS draggable fails here.
//
//   node tools/live-class-window-check.mjs
//   PW=/path/to/playwright/index.mjs SHOTS=/dir node tools/live-class-window-check.mjs
//
// No LiveKit is needed: the window's frame is the same before a class starts.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) { console.log('live-class-window-check: no Playwright at ' + PW + ' — skipped.'); process.exit(0); }

const SHOTS = process.env.LC_SHOTS || process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const near = (a, b, d) => Math.abs(a - b) <= (d == null ? 3 : d);

const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/live-class.css">
<link rel="stylesheet" href="/live-lesson.css">
<link rel="stylesheet" href="/live-library.css">
<link rel="stylesheet" href="/live-people.css">
<style>body{margin:0;font-family:system-ui,sans-serif;background:#f4f3ef}h1{margin:40px}</style>
</head><body><h1>Worksheet page</h1>
<script src="/live-class.js"></script>
<script>
  window.lc = LiveClass.create({
    role: function () { return 'teacher'; },
    call: function (action) { return Promise.resolve(action === 'status' ? { configured: false } : {}); },
    toast: function () {}
  });
  window.lc.open();
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/' || url === '/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); return; }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = 'http://127.0.0.1:' + server.address().port + '/';

const browser = await chromium.launch();
const box = page => page.evaluate(() => {
  const w = document.getElementById('vcWin') || document.querySelector('.vcWin');
  const r = w.getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), view: w.dataset.view || '' };
});
const center = async (page, sel) => {
  const r = await page.locator(sel).first().boundingBox();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
// A head point that is not a button: just right of the title.
const headSpot = async page => {
  const r = await page.locator('.vcWin .vcMoveGrip').first().boundingBox();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
async function mouseDrag(page, from, dx, dy) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + dx * i / 8, from.y + dy * i / 8);
  await page.mouse.up();
  await sleep(60);
}

try {
  /* ---------------- a computer, with a mouse ---------------- */
  console.log('🖱 computer (1280 × 800)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(ORIGIN);
  await page.waitForSelector('.vcWin .vcViewBtn');
  await sleep(200);
  const views = await page.$$eval('.vcWin .vcViewBtn', bs => bs.map(b => b.dataset.winView + ':' + b.textContent.trim()));
  ok('four sizes named in words on the title bar: Bar, Small, Window, Full screen',
    views.join('|') === 'bar:Bar|mini:Small|float:Window|full:Full screen', views.join('|'));
  ok('all four named sizes have scalable icons', await page.locator('.vcViewBtn .vcViewIcon svg[aria-hidden="true"]').count() === 4);
  ok('the move handle ⠿ is on the title bar', await page.locator('.vcWin .vcMoveGrip').isVisible());
  const edges = await page.$$eval('.vcWin .vcEdge', es => es.map(e => e.dataset.edge).sort().join(','));
  ok('eight resize handles: every edge and every corner', edges === 'e,n,ne,nw,s,se,sw,w', edges);
  ok('the corner grip can be seen (not a faint 22px triangle)',
    (await page.locator('.vcWin .vcEdge.vcGrip').boundingBox()).width >= 24);
  await shot(page, 'w01-window');

  let b0 = await box(page);
  ok('it opens as a Window', b0.view === 'float', b0.view);
  await mouseDrag(page, await headSpot(page), -200, 40);
  let b1 = await box(page);
  ok('dragging the title bar moves the Window', near(b1.x, b0.x - 200, 4) && near(b1.y, b0.y + 40, 4) && b1.w === b0.w, JSON.stringify([b0, b1]));

  // Right edge: only the right side moves.
  let e = await center(page, '.vcWin .vcEdge[data-edge="e"]');
  await mouseDrag(page, e, -80, 0);
  let b2 = await box(page);
  ok('the right edge resizes from the right only', b2.x === b1.x && near(b2.w, b1.w - 80, 4) && b2.h === b1.h, JSON.stringify([b1, b2]));
  e = await center(page, '.vcWin .vcEdge[data-edge="w"]');
  await mouseDrag(page, e, 60, 0);
  let b3 = await box(page);
  ok('the left edge moves the left side and keeps the right side', near(b3.x, b2.x + 60, 4) && near(b3.x + b3.w, b2.x + b2.w, 4), JSON.stringify([b2, b3]));
  e = await center(page, '.vcWin .vcEdge[data-edge="n"]');
  await mouseDrag(page, e, 0, 50);
  let b4 = await box(page);
  ok('the top edge shortens it from the top', near(b4.y, b3.y + 50, 4) && near(b4.y + b4.h, b3.y + b3.h, 4), JSON.stringify([b3, b4]));
  // Keyboard: the ⠿ handle moves and resizes it.
  await page.locator('.vcWin .vcMoveGrip').focus();
  const k0 = await box(page);
  await page.keyboard.press('ArrowLeft');
  const k1 = await box(page);
  ok('← on the ⠿ handle moves the window', k1.x < k0.x && k1.w === k0.w, JSON.stringify([k0, k1]));
  await page.keyboard.press('Shift+ArrowLeft');
  const k2 = await box(page);
  ok('Shift+← on the ⠿ handle makes it narrower', k2.w < k1.w, JSON.stringify([k1, k2]));

  e = await center(page, '.vcWin .vcEdge[data-edge="se"]');
  await mouseDrag(page, e, -2000, -2000);
  let b5 = await box(page);
  ok('a corner dragged far stops at the smallest useful size', b5.w >= 500 && b5.h >= 280, JSON.stringify(b5));
  await mouseDrag(page, await headSpot(page), 4000, 4000);
  let b6 = await box(page);
  ok('a Window dragged off the screen stays on it', b6.x + b6.w <= 1280 && b6.y + b6.h <= 800 && b6.x >= 0 && b6.y >= 0, JSON.stringify(b6));

  /* Small */
  await page.click('.vcWin .vcViewBtn[data-win-view="mini"]');
  await sleep(250);
  const m0 = await box(page);
  ok('▭ Small makes it a small window', m0.view === 'mini' && m0.w < 520 && m0.h < 420, JSON.stringify(m0));
  ok('Small is lit on the title bar', await page.locator('.vcWin .vcViewBtn[data-win-view="mini"]').getAttribute('aria-pressed') === 'true');
  ok('the Small window has resize handles', await page.locator('.vcWin .vcEdge[data-edge="nw"]').isVisible());
  await shot(page, 'w02-small');
  await mouseDrag(page, await headSpot(page), -500, -300);
  const m1 = await box(page);
  ok('the Small window MOVES when its title bar is dragged (it was pinned to the corner)',
    near(m1.x, m0.x - 500, 4) && near(m1.y, m0.y - 300, 4), JSON.stringify([m0, m1]));
  e = await center(page, '.vcWin .vcEdge[data-edge="se"]');
  await mouseDrag(page, e, 120, 90);
  const m2 = await box(page);
  ok('the Small window RESIZES from its corner', near(m2.w, m1.w + 120, 4) && near(m2.h, m1.h + 90, 4), JSON.stringify([m1, m2]));
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.indexOf('polymath.liveClass.win.v1:teacher') === 0).sort());
  ok('the Small box is remembered apart from the Window box', keys.includes('polymath.liveClass.win.v1:teacher') && keys.includes('polymath.liveClass.win.v1:teacher:mini'), keys.join(','));

  /* Bar */
  await page.click('.vcWin .vcViewBtn[data-win-view="bar"]');
  await sleep(250);
  const r0 = await box(page);
  ok('▬ Bar folds it to one slim strip', r0.view === 'bar' && r0.h <= 64, JSON.stringify(r0));
  await shot(page, 'w03-bar');
  await mouseDrag(page, await headSpot(page), -300, -400);
  const r1 = await box(page);
  ok('the Bar can be dragged anywhere', near(r1.x, r0.x - 300, 4) && near(r1.y, r0.y - 400, 4), JSON.stringify([r0, r1]));
  e = await center(page, '.vcWin .vcEdge[data-edge="e"]');
  await mouseDrag(page, e, 100, 0);
  const r2 = await box(page);
  ok('the Bar can be made wider from its end', near(r2.w, r1.w + 100, 4) && r2.h === r1.h, JSON.stringify([r1, r2]));
  ok('the Bar has no top or bottom handle (it is one strip high)', !(await page.locator('.vcWin .vcEdge[data-edge="s"]').isVisible()));
  // A tap (no move) on the Bar's title opens it back to what it was.
  const hs = await headSpot(page);
  await page.mouse.click(hs.x, hs.y);
  await sleep(250);
  const r3 = await box(page);
  ok('a tap on the Bar opens it back to the size it was before (Small)', r3.view === 'mini', r3.view);

  /* Full */
  await page.click('.vcWin .vcViewBtn[data-win-view="full"]');
  await sleep(250);
  const f0 = await box(page);
  ok('⤢ Full screen fills the screen', f0.view === 'full' && f0.w >= 1270 && f0.h >= 790, JSON.stringify(f0));
  ok('no resize handles in Full screen', !(await page.locator('.vcWin .vcEdge[data-edge="se"]').isVisible()));
  ok('the full-screen button now says it leaves full screen',
    /Leave full screen/.test(await page.locator('.vcWin .vcViewBtn[data-win-view="full"]').getAttribute('title')));
  await page.click('.vcWin .vcViewBtn[data-win-view="float"]');
  await sleep(250);
  const f1 = await box(page);
  ok('▢ Window comes back to the Window box it had', f1.view === 'float' && near(f1.w, b6.w, 4), JSON.stringify([b6, f1]));
  const dh = await headSpot(page);
  await page.mouse.dblclick(dh.x + 140, dh.y);
  await sleep(250);
  ok('a double-click on the title bar goes full screen', (await box(page)).view === 'full');
  await page.mouse.dblclick(420, 28);
  await sleep(250);
  ok('…and again comes back', (await box(page)).view === 'float');

  // Reload: the sizes come back where they were left.
  const before = await box(page);
  await page.reload();
  await page.waitForSelector('.vcWin .vcViewBtn');
  await sleep(200);
  const after = await box(page);
  ok('after a reload the Window is where it was left', near(after.x, before.x, 4) && near(after.y, before.y, 4) && near(after.w, before.w, 4), JSON.stringify([before, after]));
  await page.click('.vcWin .vcViewBtn[data-win-view="mini"]');
  await sleep(200);
  const mm = await box(page);
  ok('…and so is the Small window', near(mm.x, m2.x, 4) && near(mm.w, m2.w, 4), JSON.stringify([m2, mm]));
  ok('no errors on the page', !errors.length, errors.join(' | '));
  await ctx.close();

  /* ---------------- an iPad, with a finger ---------------- */
  console.log('👆 iPad (1024 × 768, touch)');
  const tctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 });
  const tpage = await tctx.newPage();
  await tpage.goto(ORIGIN);
  await tpage.waitForSelector('.vcWin .vcViewBtn');
  await sleep(200);
  const cdp = await tctx.newCDPSession(tpage);
  async function touchDrag(from, dx, dy) {
    const pt = (x, y) => [{ x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + dx * i / 10, from.y + dy * i / 10) });
      await sleep(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(80);
  }
  // A finger tap on a button, after the last gesture has fully settled
  // (a tap straight after a touch drag can be read as part of it on a slow
  // machine), then wait for the window to show the view it asked for.
  async function fingerTap(sel, view) {
    await sleep(400);
    const c = await center(tpage, sel);
    const pt = [{ x: c.x, y: c.y, id: 2, radiusX: 6, radiusY: 6, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    await sleep(40);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    for (let i = 0; i < 30; i++) { if ((await box(tpage)).view === view) break; await sleep(50); }
    await sleep(100);
  }
  const grip = await tpage.locator('.vcWin .vcEdge.vcGrip').boundingBox();
  ok('on a touch screen the corner grip is finger-sized (≥ 36px)', grip.width >= 36 && grip.height >= 36, JSON.stringify(grip));
  const t0 = await box(tpage);
  await touchDrag(await headSpot(tpage), -150, 30);
  const t1 = await box(tpage);
  ok('a finger on the title bar moves the Window', near(t1.x, t0.x - 150, 6) && near(t1.y, t0.y + 30, 6), JSON.stringify([t0, t1]));
  await touchDrag({ x: grip.x + grip.width / 2 - 150, y: grip.y + grip.height / 2 + 30 }, -100, -60);
  const t2 = await box(tpage);
  ok('a finger on the corner resizes the Window', near(t2.w, t1.w - 100, 6) && near(t2.h, t1.h - 60, 6), JSON.stringify([t1, t2]));
  await fingerTap('.vcWin .vcViewBtn[data-win-view="mini"]', 'mini');
  const tm0 = await box(tpage);
  ok('tapping Small makes it small', tm0.view === 'mini');
  await touchDrag(await headSpot(tpage), -400, -250);
  const tm1 = await box(tpage);
  ok('a finger moves the Small window', near(tm1.x, tm0.x - 400, 6) && near(tm1.y, tm0.y - 250, 6), JSON.stringify([tm0, tm1]));
  const tg = await center(tpage, '.vcWin .vcEdge[data-edge="se"]');
  await touchDrag(tg, 90, 70);
  const tm2 = await box(tpage);
  ok('a finger resizes the Small window', near(tm2.w, tm1.w + 90, 6) && near(tm2.h, tm1.h + 70, 6), JSON.stringify([tm1, tm2]));
  await fingerTap('.vcWin .vcViewBtn[data-win-view="bar"]', 'bar');
  const tb0 = await box(tpage);
  await touchDrag(await headSpot(tpage), -300, -400);
  const tb1 = await box(tpage);
  ok('a finger moves the Bar', tb1.view === 'bar' && near(tb1.x, tb0.x - 300, 6) && near(tb1.y, tb0.y - 400, 6), JSON.stringify([tb0, tb1]));
  await shot(tpage, 'w04-ipad-bar');
  await tctx.close();

  /* ---------------- a phone ---------------- */
  console.log('📱 phone (390 × 760)');
  const pctx = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  const ppage = await pctx.newPage();
  await ppage.goto(ORIGIN);
  await ppage.waitForSelector('.vcWin .vcViewBtn');
  await sleep(200);
  const pv = await ppage.$$eval('.vcWin .vcViewBtn', bs => bs.filter(b => !b.hidden).map(b => b.dataset.winView).join(','));
  ok('a phone offers Bar, Small and Full screen (its Window IS the full screen)', pv === 'bar,mini,full', pv);
  const pb = await box(ppage);
  ok('a phone opens full screen', pb.w >= 385 && pb.h >= 750, JSON.stringify(pb));
  await ppage.tap('.vcWin .vcViewBtn[data-win-view="mini"]');
  await sleep(250);
  const pm = await box(ppage);
  ok('a phone can still make it Small, inside the screen', pm.view === 'mini' && pm.w <= 390 && pm.x >= 0, JSON.stringify(pm));
  await shot(ppage, 'w05-phone-small');
  await pctx.close();
} catch (e) {
  fail++;
  console.log('  ✗ the check stopped: ' + (e && e.message || e));
} finally {
  await browser.close();
  server.close();
}
console.log('live-class-window-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
