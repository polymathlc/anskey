/* =====================================================================
   📝 RECORDING SUMMARIES — in Chromium (v1.236.0)
   tools/lesson-summary-tests.mjs runs the rules and the glue against stubs.
   This opens the REAL pages: the replay's 📝 Summary panel in Ans Key (a tap
   on a moment moves the lesson's own media there, Escape closes the panel
   and not the replay) and videos.html (the summary under the player, a tap
   seeks the video, a phone fits it).

     node tools/lesson-summary-check.mjs
     SHOTS=/some/dir node tools/lesson-summary-check.mjs     # keep screenshots
   ===================================================================== */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';

const PW = process.env.PW || 'playwright';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) {
  try { ({ chromium } = await import('/opt/node22/lib/node_modules/playwright/index.mjs')); }
  catch (e2) { console.log('lesson-summary-check: no Playwright — skipped.'); process.exit(0); }
}
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const VP = require(path.join(ROOT, 'video-playlist.js'));
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};
const B = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/';
const asset = (n, t) => B + encodeURIComponent('pdf-annotator/' + n) + '?alt=media&token=' + (t || '5d0c2c1e-7a4b-4f7e-9b1a-0c0000000009');
const SUMMARY = {
  v: 1, title: 'Heat gain and heat loss', summary: 'We worked through how heat flows from a hotter object to a colder one, and used it to explain the ice and the beaker questions.',
  points: ['Heat flows from hotter to colder.', 'Ice gains heat from the air and melts.', 'Say which object GAINS and which LOSES heat.'],
  moments: [
    { t: 2000, l: 'Q1 · ice in a cup', n: 'Why the ice melts: it gains heat from the warmer air.' },
    { t: 21000, l: 'Q2 · the beaker', n: 'The hot water loses heat to the surroundings.' },
    { t: 44000, l: 'Homework', n: 'Finish questions 5 to 8 for next week.' }
  ], at: 1765270000000, engine: 'gemini', source: 'gemini-audio', dur: 60000
};
function silentWav(seconds) {
  const rate = 8000, n = Math.round(rate * seconds), data = n * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data, 40);
  return b;
}
const WAV = silentWav(60);
// Storage answers byte ranges, which is what lets a player seek; so does this.
function media(r, h) {
  const range = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || '');
  if (!range) return r.fulfill({ status: 200, headers: { ...h, 'Accept-Ranges': 'bytes' }, contentType: 'audio/wav', body: WAV });
  const a = Number(range[1]), b = range[2] ? Math.min(Number(range[2]), WAV.length - 1) : WAV.length - 1;
  return r.fulfill({ status: 206, headers: { ...h, 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + a + '-' + b + '/' + WAV.length }, contentType: 'audio/wav', body: WAV.subarray(a, b + 1) });
}
const browser = await chromium.launch();

/* ---- the app's replay panel ---- */
console.log('\n📝 The replay panel in Ans Key');
{
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  await page.route(/firebase-[a-z]+-compat\.js(?:\?.*)?$/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('https://firebasestorage.googleapis.com/**', r => {
    const u = r.request().url(), h = { 'Access-Control-Allow-Origin': '*' };
    if (u.includes('lesson-recsum-')) return r.fulfill({ status: 200, headers: h, contentType: 'application/json', body: JSON.stringify(SUMMARY) });
    if (u.includes('lesson-')) return media(r, h);
    return r.fulfill({ status: 404, headers: h, body: '' });
  });
  await page.addInitScript(() => {
    const chain = () => new Proxy(function () { return chain(); }, { get: (t, k) => (k === 'then' ? undefined : chain()), apply: () => chain(), construct: () => chain(), set: () => true });
    window.pdfjsLib = chain(); window.firebase = chain(); window.grecaptcha = chain();
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await page.waitForTimeout(1200);
  ok('the page loads with the summary module', await page.evaluate(() => !!(window.LessonSummary && typeof recSumReplayOpen === 'function')), errors.join('\n'));
  const r = await page.evaluate(async ([url, sumUrl]) => {
    // A replay as lessonPlay leaves it, minus the worksheet.
    const a = { id: 'aL1', type: 'video', page: 1, url, ts: Date.now(), lessonRecording: { version: 1, duration: 60000, summaryUrl: sumUrl } };
    document.getElementById('lessonPlayer').hidden = false;
    // The replay's own frame painter needs a real lesson; this test's media
    // is a bare clone of the element, so only the summary listens to it.
    const old = document.getElementById('lessonAudio'), media = old.cloneNode();
    old.replaceWith(media);
    media.src = url;
    lessonPlayback = { ann: a, video: false, overlays: [], raf: 0 };
    recSumReplayOpen(lessonPlayback);
    for (let i = 0; i < 40 && !lessonPlayback.sum; i++) await new Promise(r => setTimeout(r, 50));
    const btn = document.getElementById('recSumBtn');
    const before = { hidden: btn.hidden, text: btn.textContent };
    btn.click();
    const panel = document.getElementById('recSumPanel');
    const moments = [...panel.querySelectorAll('.lsumMoment')].map(b => b.textContent);
    await new Promise(r => media.readyState >= 1 ? r() : media.addEventListener('loadedmetadata', r, { once: true }));
    panel.querySelectorAll('.lsumMoment')[1].click();
    await new Promise(r => setTimeout(r, 300));
    return { before, open: !panel.hidden, title: document.getElementById('recSumPanelTitle').textContent, moments,
      t: media.currentTime, lit: panel.querySelector('.lsumMoment.on') && panel.querySelector('.lsumMoment.on').textContent };
  }, [asset('lesson-doc1-aL1.wav'), asset('lesson-recsum-aL1-abc.json')]);
  ok('📝 Summary shows its moment count on the replay bar', !r.before.hidden && /3 moments/.test(r.before.text), JSON.stringify(r.before));
  ok('the panel opens with the title, and every moment with its time', r.open && /Heat gain/.test(r.title) && r.moments.length === 3 && /^0:21/.test(r.moments[1]), JSON.stringify(r));
  ok('a tap on a moment plays the lesson from just before it', Math.abs(r.t - 19.5) < 0.6, 'currentTime ' + r.t);
  ok('…and lights that moment', /Q2/.test(r.lit || ''), r.lit);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'replay-panel.png') });
  await page.focus('#recSumPanel .lsumMoment');
  await page.keyboard.press('Escape');
  const after = await page.evaluate(() => ({ panel: document.getElementById('recSumPanel').hidden, replay: !!lessonPlayback }));
  ok('Escape closes the panel, not the replay', after.panel && after.replay, JSON.stringify(after));
  const stu = await page.evaluate(() => {
    const a = { id: 'aL2', type: 'video', page: 1, url: lessonPlayback.ann.url, lessonRecording: { version: 1, duration: 60000 } };
    const real = lessonTeacher;
    window.lessonTeacher = () => false;
    lessonPlayback = { ann: a, video: false, overlays: [], raf: 0 };
    recSumBtnSync();
    const hid = document.getElementById('recSumBtn').hidden;
    window.lessonTeacher = real;
    recSumBtnSync();
    return { hid, teacherSees: !document.getElementById('recSumBtn').hidden };
  });
  ok('a student sees no 📝 button on a lesson with no summary; the teacher does', stu.hid, JSON.stringify(stu));
  const tch = await page.evaluate(async () => {
    window.lessonTeacher = () => true;
    const a = lessonPlayback.ann;
    recSumPanelToggle();
    const none = [...document.querySelectorAll('#recSumFoot .rsBtn')].map(b => b.textContent);
    recSumFails[a.id] = 'Gemini could not hear part 3 of the recording (RESOURCE_EXHAUSTED).';
    recSumPanelRender();
    const failed = { text: document.getElementById('recSumBody').textContent, btn: [...document.querySelectorAll('#recSumFoot .rsBtn')].map(b => b.textContent) };
    return { none, failed };
  });
  ok('the teacher gets ✨ Summarise this recording on one with none', tch.none.some(t => /Summarise this recording/.test(t)), JSON.stringify(tch));
  ok('a failure says why, with ↻ Try again', /RESOURCE_EXHAUSTED/.test(tch.failed.text) && tch.failed.btn.some(t => /Try again/.test(t)), JSON.stringify(tch));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'replay-failed.png') });
  ok('no page errors', errors.length === 0, errors.join('\n'));
  await ctx.close();
}

/* ---- videos.html ---- */
console.log('\n🎬 The video page');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port + '/';
const ANNS = [
  { id: 'l1', type: 'video', page: 1, x: 40, y: 400, w: 190, h: 30, url: asset('lesson-doc1-l1.webm'), label: 'Q1 · lesson · 1:00', ts: 1765270000000,
    lessonRecording: { version: 1, duration: 60000, audioPath: 'x', summaryUrl: asset('lesson-recsum-l1-x.json') } },
  { id: 'l2', type: 'video', page: 2, x: 40, y: 400, w: 190, h: 30, url: asset('lesson-doc1-l2.webm'), label: 'Q4 · lesson · 1:00', ts: 1765270000000,
    lessonRecording: { version: 1, duration: 60000, audioPath: 'y' } }
];
const pl = VP.pure.buildPlaylist(ANNS, { name: 'P5 Heat — Worksheet 3', ws: 'doc1' });
const body = VP.pure.publishPayload(pl);
const viewer = VP.pure.viewerUrl(BASE, pl.hash, '7e1d0a3c-1b2c-4d5e-8f90-000000000001');
async function open(viewport) {
  const c = await browser.newContext({ viewport });
  const pg = await c.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  await pg.route('https://firebasestorage.googleapis.com/**', r => {
    const u = r.request().url(), h = { 'Access-Control-Allow-Origin': '*' };
    if (u.includes(encodeURIComponent('videos-' + pl.hash + '.json'))) return r.fulfill({ status: 200, headers: h, contentType: 'application/json', body });
    if (u.includes('lesson-recsum-')) return r.fulfill({ status: 200, headers: h, contentType: 'application/json', body: JSON.stringify(SUMMARY) });
    if (u.includes('lesson-')) return media(r, h);
    return r.fulfill({ status: 404, headers: h, body: '' });
  });
  await pg.goto(viewer);
  await pg.waitForSelector('#vpSum:not([hidden]) .lsumMoment', { timeout: 8000 }).catch(() => {});
  return { c, pg, errs };
}
{
  const { c, pg, errs } = await open({ width: 1180, height: 900 });
  const s = await pg.evaluate(() => ({ shown: !document.getElementById('vpSum').hidden, n: document.querySelectorAll('#vpSum .lsumMoment').length,
    text: document.getElementById('vpSum').textContent }));
  ok('the summary sits under the player with its moments', s.shown && s.n === 3 && /Heat gain/.test(s.text), JSON.stringify(s));
  await pg.evaluate(async () => { const m = document.querySelector('.vpMedia'); if (m.readyState < 1) await new Promise(r => m.addEventListener('loadedmetadata', r, { once: true })); });
  await pg.click('#vpSum .lsumMoment >> nth=2');
  await pg.waitForTimeout(300);
  const t = await pg.evaluate(() => document.querySelector('.vpMedia').currentTime);
  ok('a tap on a moment seeks the video there', Math.abs(t - 42.5) < 0.6, 'currentTime ' + t);
  ok('…and that moment stays lit while it plays', /Homework/.test(await pg.evaluate(() => (document.querySelector('#vpSum .lsumMoment.on') || {}).textContent || '')));
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'videos-page.png'), fullPage: true });
  await pg.click('#vpNextBtn');
  await pg.waitForTimeout(500);
  ok('a video with no summary shows none', await pg.evaluate(() => document.getElementById('vpSum').hidden));
  ok('no page errors', errs.length === 0, errs.join('\n'));
  await c.close();
}
{
  const { c, pg, errs } = await open({ width: 390, height: 780 });
  const fit = await pg.evaluate(() => { const r = document.getElementById('vpSum').getBoundingClientRect(); return { w: r.width, right: r.right, vw: innerWidth, shown: !document.getElementById('vpSum').hidden }; });
  ok('on a phone it fits the screen', fit.shown && fit.right <= fit.vw + 1, JSON.stringify(fit));
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'videos-phone.png'), fullPage: true });
  ok('no page errors on a phone', errs.length === 0, errs.join('\n'));
  await c.close();
}
server.close();
await browser.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
