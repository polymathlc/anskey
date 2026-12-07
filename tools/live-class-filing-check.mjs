/* 📮 Live class filing and ✅ worksheet done (v1.230.0), 📄 every lesson's key (v1.231.0), in real Chromium.
 *
 * Runs index.html's own glue against an in-memory Firestore and Storage, with
 * the real pdf.js and pdf-lib:
 *   - Zhi Kai's Monday: the 7pm P6 Science class was recorded with the 5pm
 *     P6 Maths cover worksheet still open. Filing it puts the video on the
 *     Science class's worksheet (with its length), takes it off the Maths one,
 *     and files the Science worksheet's answer key as a real PDF (built from
 *     its SAVED copy: it was never on the screen) under the class's day; the
 *     record is marked filed. A second run does nothing; the sweep finds
 *     nothing left; a recording that arrives later is filed again.
 *   - ✅ The class's current worksheet with every page answered is marked done
 *     on the class list; a ★ page takes the mark off again.
 *
 *     PW=/path/to/playwright/index.mjs [PDFJS_DIR=<pdfjs-dist>/build] [PDF_LIB=<pdf-lib.min.js>] \
 *       node tools/live-class-filing-check.mjs
 * Without PDFJS_DIR / PDF_LIB the page fetches them from cdnjs, as it does live.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) {
  console.log('live-class-filing-check: no Playwright at ' + PW + ' — skipped.');
  process.exit(0);
}

// Served over http: the video page's link is made relative to the page, and a
// file:// page has none (the app then keeps the pills on the paper instead).
const root = path.resolve('.');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  try {
    const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const data = fs.readFileSync(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch (_) { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)); server.unref();
const FILE = 'http://127.0.0.1:' + server.address().port + '/' + (process.argv[2] || 'index.html');
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'Asia/Singapore' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route(/firebase-[a-z]+-compat\.js(?:\?.*)?$/, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
await page.route(/\/sw\.js$/, (route) => route.fulfill({ status: 404, body: '' }));
if (process.env.PDFJS_DIR) {
  const dir = process.env.PDFJS_DIR;
  await page.route('**/pdf.js/3.11.174/pdf.min.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(dir, 'pdf.min.js')) }));
  await page.route('**/pdf.js/3.11.174/pdf.worker.min.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(dir, 'pdf.worker.min.js')) }));
}
if (process.env.PDF_LIB) {
  await page.route('**/pdf-lib.min.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(process.env.PDF_LIB) }));
}
// Firebase is the only thing faked before the page runs (the real pdf.js stays).
await page.addInitScript(() => {
  const chain = () => new Proxy(function () { return chain(); }, {
    get: (t, k) => (k === 'then' ? undefined : chain()),
    apply: () => chain(), construct: () => chain(), set: () => true
  });
  window.firebase = chain(); window.grecaptcha = chain();
});
await page.goto(FILE);
await page.waitForTimeout(1200);

const libs = await page.evaluate(() => ({ pdfjs: !!(window.pdfjsLib && pdfjsLib.getDocument && pdfjsLib.version), pdflib: !!(window.PDFLib && PDFLib.PDFDocument) }));
if (!libs.pdfjs || !libs.pdflib) {
  console.log('live-class-filing-check: pdf.js / pdf-lib not reachable (set PDFJS_DIR and PDF_LIB) — skipped.');
  await browser.close();
  process.exit(0);
}

/* ---- the fakes, inside the page ---- */
await page.evaluate(() => {
  const TOKEN = '0f1e2d3c-4b5a-6978-8a9b-acbdcedf0011';
  const DEL = { __del: true };
  window.__fs = new Map();          // 'a/b/c/d' → data
  window.__puts = [];               // storage paths written
  window.__files = new Map();       // storage path → Uint8Array
  const clone = (v) => JSON.parse(JSON.stringify(v));
  function mergeInto(target, patch) {
    Object.keys(patch).forEach((k) => {
      const v = patch[k];
      if (v && v.__del) { delete target[k]; return; }
      if (v && v.__ts) { target[k] = v.__ts; return; }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) target[k] = {};
        mergeInto(target[k], v);
      }
      else target[k] = v && typeof v === 'object' ? clone(v) : v;
    });
  }
  function docRef(p) {
    return {
      id: p.split('/').pop(), path: p,
      collection: (c) => colRef(p + '/' + c),
      get: async () => { const d = window.__fs.get(p); return { exists: !!d, id: p.split('/').pop(), data: () => (d ? clone(d) : undefined) }; },
      set: async (data, opt) => {
        const cur = opt && opt.merge && window.__fs.get(p) ? window.__fs.get(p) : {};
        mergeInto(cur, data);
        window.__fs.set(p, cur);
      },
      update: async (data) => {
        const cur = window.__fs.get(p);
        if (!cur) throw new Error('no document to update: ' + p);
        Object.keys(data).forEach((k) => {
          const parts = k.split('.'); let t = cur;
          for (let i = 0; i < parts.length - 1; i++) { t[parts[i]] = t[parts[i]] || {}; t = t[parts[i]]; }
          const v = data[k], last = parts[parts.length - 1];
          if (v && v.__del) delete t[last]; else if (v && v.__ts) t[last] = v.__ts; else t[last] = v;
        });
      }
    };
  }
  function colRef(c) {
    let order = null, lim = 1000;
    const q = {
      doc: (id) => docRef(c + '/' + id),
      orderBy: (f, dir) => { order = [f, dir]; return q; },
      limit: (n) => { lim = n; return q; },
      get: async () => {
        let rows = [...window.__fs.entries()].filter(([k]) => k.startsWith(c + '/') && k.slice(c.length + 1).indexOf('/') < 0)
          .map(([k, v]) => ({ id: k.slice(c.length + 1), data: () => clone(v), exists: true }));
        if (order) rows.sort((a, b) => (order[1] === 'desc' ? -1 : 1) * ((a.data()[order[0]] || 0) - (b.data()[order[0]] || 0)));
        rows = rows.slice(0, lim);
        return { forEach: (fn) => rows.forEach(fn), docs: rows, size: rows.length };
      }
    };
    return q;
  }
  db = { collection: (c) => colRef(c), runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o) }) };
  firebase = { firestore: { FieldValue: { serverTimestamp: () => ({ __ts: Date.now() }), delete: () => DEL } } };
  const urlOf = (p) => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' + encodeURIComponent(p) + '?alt=media&token=' + TOKEN;
  storage = {
    ref: (p) => ({
      put: async (blob) => { window.__puts.push(p); window.__files.set(p, new Uint8Array(await blob.arrayBuffer())); },
      putString: async (s) => { window.__puts.push(p); window.__files.set(p, new TextEncoder().encode(s)); },
      getDownloadURL: async () => { if (!window.__files.has(p)) { const e = new Error('object-not-found'); e.code = 'storage/object-not-found'; throw e; } return urlOf(p); }
    })
  };
  window.__urlOf = urlOf;
  // The worksheet PDFs come from "Storage" through the app's own door.
  onlinePdfBytes = async (sp) => { const f = window.__files.get(sp); if (!f) throw new Error('no PDF at ' + sp); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength); };
  toast = (m) => { (window.__toasts = window.__toasts || []).push(String(m)); };
});

/* ---- the Monday: two classes, the 7pm one recorded on the 5pm worksheet ---- */
const seeded = await page.evaluate(async () => {
  const mk = async (label, n) => {
    const doc = await PDFLib.PDFDocument.create();
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    for (let i = 1; i <= n; i++) { const pg = doc.addPage([595, 842]); pg.drawText(label + ' · page ' + i, { x: 60, y: 760, size: 22, font }); }
    return doc.save();
  };
  window.__files.set('pdf-annotator/math-cover.pdf', await mk('P6 Maths cover', 1));
  window.__files.set('pdf-annotator/sci-ws4.pdf', await mk('P6 Dec WS 2 Energy', 2));
  const job = 'job7pm';
  const videoPath = 'pdf-annotator/lesson-liveclass-' + job + '.webm';
  window.__files.set(videoPath, new Uint8Array([26, 69, 223, 163]));
  const videoUrl = window.__urlOf(videoPath);
  const started = new Date(2026, 11, 7, 19, 2).getTime();
  const sci = ['sciWs1', 'sciWs2', 'sciWs3', 'sciWs4', 'sciWs5'];
  const fsd = window.__fs;
  fsd.set('pdfAnnotator/mathCover', { name: 'P6 Math Dec WS 1 - Fractions', storagePath: 'pdf-annotator/math-cover.pdf', ownerUid: 'teacher', onlineCourseId: 'm5',
    annotations: JSON.stringify([{ id: 'pill1', page: 1, type: 'video', x: 8, y: 8, w: 150, h: 32, url: videoUrl, label: '🎥 Live class · Mon 7 Dec 7:02 pm', liveClassVideo: 'lc:' + job, ts: started },
      { id: 'mp', page: 1, type: 'pen', points: [{ x: 10, y: 10 }, { x: 40, y: 40 }], color: '#c00', width: 2 }]) });
  fsd.set('pdfAnnotator/sciWs4', { name: 'P6 Dec WS 2 - Energy Forms and Uses', storagePath: 'pdf-annotator/sci-ws4.pdf', ownerUid: 'teacher', onlineCourseId: 's7',
    annotations: JSON.stringify([{ id: 's1', page: 1, type: 'text', x: 100, y: 200, w: 200, h: 30, text: 'kinetic energy', fontSize: 16, color: '#c00' },
      { id: 's2', page: 2, type: 'pen', points: [{ x: 100, y: 100 }, { x: 200, y: 160 }], color: '#c00', width: 2 }]) });
  const courses = {
    m5: { id: 'm5', title: 'P6 Mathematics', level: 'P6', subject: 'math', day: 'Monday', slot: 1, worksheetIds: ['mathCover', 'mathWs2'], currentIndex: 0, clockAt: started - 864e5 },
    s7: { id: 's7', title: 'P6 Science', level: 'P6', subject: 'science', day: 'Monday', slot: 2, worksheetIds: sci, currentIndex: 3, clockAt: started - 864e5 }
  };
  Object.keys(courses).forEach((k) => fsd.set('onlineCourses/' + k, courses[k]));
  onlineCoursesRaw = JSON.parse(JSON.stringify(courses));
  onlineCoursesLoaded = true;
  onlineCoursesRecompute();
  currentUser = { uid: 'teacher', email: ADMIN_EMAIL, isAnonymous: false };
  actingStudent = null;
  currentDocId = null;
  const epoch = String(started);
  fsd.set('users/teacher/liveClass/' + epoch, { v: 1, epoch: started, slot: 'MON-3', slotLabel: 'Mon 7:00pm · P6 Science', startedAt: started, endedAt: started + 100 * 60000,
    videos: { [job]: { id: job, url: videoUrl, path: videoPath, durationMs: 6000000, startedAt: started, docs: ['mathCover'] } } });
  return { epoch, job, started, teacher: wheelTeacher() };
});
ok('the teacher is signed in on the fake', seeded.teacher);

const first = await page.evaluate(async (s) => {
  const r = await liveClassFile(s.epoch, {});
  const sci = window.__fs.get('pdfAnnotator/sciWs4');
  const math = window.__fs.get('pdfAnnotator/mathCover');
  const rec = window.__fs.get('users/teacher/liveClass/' + s.epoch);
  const keyPath = 'pdf-annotator/lesson-key-sciWs4-2026-12-07.pdf';
  const bytes = window.__files.get(keyPath);
  let pagesInKey = 0, head = '';
  if (bytes) {
    head = String.fromCharCode.apply(null, bytes.slice(0, 5));
    pagesInKey = (await PDFLib.PDFDocument.load(bytes)).getPageCount();
  }
  return {
    r: { done: r.done, why: r.why, docs: r.plan && r.plan.docs, keys: r.keys },
    sciPills: JSON.parse(sci.annotations).filter((a) => a.liveClassVideo === 'lc:' + s.job),
    mathPills: JSON.parse(math.annotations).filter((a) => a.liveClassVideo === 'lc:' + s.job),
    mathPen: JSON.parse(math.annotations).some((a) => a.id === 'mp'),
    key: sci.answerKeys && sci.answerKeys['2026-12-07'],
    mathKeys: math.answerKeys || null,
    head, pagesInKey,
    playlist: sci.videoPlaylist || null,
    filed: rec.filed || null,
    puts: window.__puts.slice()
  };
}, seeded);
ok('📮 filed by its class: the Science worksheet the class was on', first.r.done && first.r.why === 'class-current' && JSON.stringify(first.r.docs) === '["sciWs4"]', JSON.stringify(first.r));
ok('🎥 the video is on the Science worksheet once, with its length', first.sciPills.length === 1 && first.sciPills[0].durationMs === 6000000 && /firebasestorage/.test(first.sciPills[0].url), JSON.stringify(first.sciPills));
ok('🎥 …and taken off the Maths cover worksheet, whose own writing stays', first.mathPills.length === 0 && first.mathPen, JSON.stringify(first.mathPills));
ok('📄 the Science answer key is filed under Mon 7 Dec, a real link', !!first.key && /lesson-key-sciWs4-2026-12-07\.pdf/.test(decodeURIComponent(first.key.url)) && first.key.pages === 2 && first.key.videos === 1, JSON.stringify(first.key));
ok('📄 the file is a real 2-page PDF, built from the saved copy', first.head === '%PDF-' && first.pagesInKey === 2, first.head + ' / ' + first.pagesInKey);
ok('🎬 the video list is hosted and remembered on the worksheet (the QR code on page 1)', !!first.playlist && first.playlist.n === 1 && first.puts.some((p) => /\.json$/.test(p)), JSON.stringify(first.playlist));
ok('no answer key is put on the Maths worksheet for a class it did not have', first.mathKeys === null);
ok('the record says it is filed, with the recording it saw', first.filed && first.filed.v === 1 && first.filed.videos.join() === seeded.job && first.filed.keys.sciWs4 === 'filed:2026-12-07', JSON.stringify(first.filed));

const pillPdf = await page.evaluate(async () => {
  // A copy printed without the one-link box (a student, no network) keeps the
  // pills: the 🎥 in a live class pill's name must not break the PDF.
  try {
    const d = window.__fs.get('pdfAnnotator/sciWs4');
    const buf = await onlinePdfBytes(d.storagePath);
    const src = await lcfPagesOf(buf);
    const bytes = await buildAnnotatedPdf(false, { anns: JSON.parse(d.annotations), src: { bytes: buf.slice(0), pages: src.pages, pdf: src.pdf } });
    return (await PDFLib.PDFDocument.load(bytes)).getPageCount();
  } catch (e) { return String(e && e.message); }
});
ok('a PDF that keeps the live class pill (no one-link box) still builds', pillPdf === 2, String(pillPdf));

const again = await page.evaluate(async (s) => {
  const before = window.__puts.length;
  const r = await liveClassFile(s.epoch, {});
  const swept = await liveClassFileSweep();
  return { r: { done: r.done, why: r.why }, swept, puts: window.__puts.length - before };
}, seeded);
ok('a second run and the sweep do nothing more', again.r.done && again.r.why === 'filed' && again.swept === 0 && again.puts === 0, JSON.stringify(again));

const later = await page.evaluate(async (s) => {
  const ref = 'users/teacher/liveClass/' + s.epoch;
  const rec = window.__fs.get(ref);
  const p2 = 'pdf-annotator/lesson-liveclass-job2.webm';
  window.__files.set(p2, new Uint8Array([1]));
  rec.videos.job2 = { id: 'job2', url: window.__urlOf(p2), durationMs: 60000, startedAt: s.started + 3600000, docs: ['sciWs4'] };
  const swept = await liveClassFileSweep();
  const sci = JSON.parse(window.__fs.get('pdfAnnotator/sciWs4').annotations);
  return { swept, pills: sci.filter((a) => a.type === 'video').length, playlist: window.__fs.get('pdfAnnotator/sciWs4').videoPlaylist };
}, seeded);
ok('a recording that finished uploading later is filed by the sweep', later.swept === 1 && later.pills === 2 && later.playlist.n === 2, JSON.stringify(later));

/* ---- 📄 v1.231.0: every lesson leaves an answer key, live class or not ----
   Zhi Kai: "Every lesson should export a new, more complete pdf until the
   whole paper is completed." The 5pm Maths lesson had no live class: on the
   teacher's visit that evening its worksheet gets tonight's key; the Science
   worksheet (filed by its live class) and a worksheet with nothing written
   on it get none. */
const lessons = await page.evaluate(async () => {
  const realNow = Date.now;
  const fsd = window.__fs;
  fsd.set('pdfAnnotator/blankWs', { name: 'P5 Untouched', storagePath: 'pdf-annotator/sci-ws4.pdf', ownerUid: 'teacher', onlineCourseId: 'b3', annotations: '[]' });
  const b3 = { id: 'b3', title: 'P5 Science', level: 'P5', subject: 'science', day: 'Monday', slot: 0, worksheetIds: ['blankWs'], currentIndex: 0, clockAt: new Date(2026, 11, 6, 12).getTime() };
  fsd.set('onlineCourses/b3', b3);
  onlineCoursesRaw = Object.assign({}, onlineCoursesRaw, { b3 });
  const before = window.__puts.length;
  const toastsBefore = (window.__toasts || []).length;
  try {
    Date.now = () => new Date(2026, 11, 7, 22, 30).getTime();
    const n = await lessonKeysSweep();
    const math = fsd.get('pdfAnnotator/mathCover');
    const bytes = window.__files.get('pdf-annotator/lesson-key-mathCover-2026-12-07.pdf');
    const pages = bytes ? (await PDFLib.PDFDocument.load(bytes)).getPageCount() : 0;
    const sciKeys = Object.keys(fsd.get('pdfAnnotator/sciWs4').answerKeys || {});
    const blank = fsd.get('pdfAnnotator/blankWs').answerKeys || null;
    const putsNow = window.__puts.slice(before);
    const again = await lessonKeysSweep();
    // A save on the Maths worksheet at 5:30pm next Monday files a NEW key for that day.
    Date.now = () => new Date(2026, 11, 14, 17, 30).getTime();
    const nextWeek = lcfClassToday('mathCover');
    const notThat = lcfClassToday('sciWs4');
    return { n, again, pages, key: math.answerKeys && math.answerKeys['2026-12-07'], sciKeys, blank, puts: putsNow,
      toasts: (window.__toasts || []).slice(toastsBefore), nextWeek, notThat };
  } finally { Date.now = realNow; }
});
ok('📄 the 5pm Maths lesson (no live class) gets tonight\'s answer key on its own worksheet', lessons.n === 1 && !!lessons.key && /lesson-key-mathCover-2026-12-07\.pdf/.test(decodeURIComponent(lessons.key.url)) && lessons.pages === 1, JSON.stringify(lessons));
ok('📄 …the Science worksheet keeps the key its live class filed, and a blank worksheet gets none', lessons.sciKeys.join() === '2026-12-07' && lessons.blank === null && lessons.puts.filter((p) => /lesson-key-/.test(p)).length === 1, JSON.stringify(lessons.puts));
ok('📄 …the teacher is told, and a second round does nothing more', lessons.again === 0 && lessons.toasts.some((t) => /1 lesson answer key put on Polymath Online/.test(t)), JSON.stringify(lessons.toasts));
ok('📄 writing on it during next Monday\'s lesson files that day\'s key, not last week\'s', lessons.nextWeek === '2026-12-14' && lessons.notThat === '', lessons.nextWeek + ' / ' + lessons.notThat);

/* ---- ✅ the class stays on a worksheet until it is done ---- */
const done = await page.evaluate(async () => {
  const out = {};
  // The Science worksheet on the screen, both pages answered.
  currentDocId = 'sciWs4';
  pdfDoc = { numPages: 2 };
  pages = [{ num: 1 }, { num: 2 }];
  practiceMode = false;
  annotations = [{ id: 'a', page: 1, type: 'pen' }, { id: 'b', page: 2, type: 'text', text: 'heat' }];
  wsMeta.starPages = [];
  liveKeys.sciWs4 = { status: 'ready', items: [{ page: 1 }, { page: 2 }] };
  // Placed just now, so no lesson has ended since (the real clock decides).
  window.__fs.get('onlineCourses/s7').clockAt = Date.now();
  onlineCoursesRaw.s7 = JSON.parse(JSON.stringify(window.__fs.get('onlineCourses/s7')));
  onlineCoursesRecompute();
  let r = await wsDoneCheckNow();
  out.mark = r.map((x) => x.write);
  out.marked = !!(window.__fs.get('onlineCourses/s7').doneDocs || {}).sciWs4;
  // The clock now lets the 9pm end of the lesson move it on.
  const c = window.__fs.get('onlineCourses/s7');
  out.stays = LessonClock.courseNow(c, Date.now() + 60000).currentIndex;
  out.at9 = LessonClock.courseNow(c, Date.now() + 8 * 864e5).currentIndex;
  // A ★ page takes the mark off while the class is still on it.
  onlineCoursesRaw.s7 = JSON.parse(JSON.stringify(window.__fs.get('onlineCourses/s7')));
  onlineCoursesRecompute();
  wsMeta.starPages = [2];
  r = await wsDoneCheckNow();
  out.unmark = r.map((x) => x.write);
  out.unmarked = !(window.__fs.get('onlineCourses/s7').doneDocs || {}).sciWs4;
  // Half answered: nothing is written.
  onlineCoursesRaw.s7 = JSON.parse(JSON.stringify(window.__fs.get('onlineCourses/s7')));
  onlineCoursesRecompute();
  wsMeta.starPages = [];
  annotations = [{ id: 'a', page: 1, type: 'pen' }];
  r = await wsDoneCheckNow();
  out.half = r.length;
  out.toasts = (window.__toasts || []).filter((t) => /✅|⏸/.test(t));
  return out;
});
ok('✅ every page answered: the worksheet is marked done on the class', done.mark.join() === 'mark' && done.marked, JSON.stringify(done));
ok('✅ …so the class moves on when its next lesson is over, not before', done.stays === 3 && done.at9 === 4, done.stays + ' → ' + done.at9);
ok('★ a page still to be done takes the mark off again', done.unmark.join() === 'unmark' && done.unmarked, JSON.stringify(done));
ok('half answered: nothing written', done.half === 0);
ok('the teacher is told in words', done.toasts.length === 2 && /moves on to worksheet 5/.test(done.toasts[0]), JSON.stringify(done.toasts));

ok('no uncaught error', errors.length === 0, errors.join('\n      '));
await browser.close();
console.log('\nlive-class-filing-check: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
