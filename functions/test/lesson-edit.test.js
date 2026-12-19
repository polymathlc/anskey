'use strict';
// ✂️ The lesson video editor's server (Polymath Online v1.34.0).
//
// Zhi Kai, 19 Dec 2026: "add a built-in editor under Video Recording so I can
// edit recordings … Once I click Save, automatically update the edited
// recording for all students."
//
// A fake bucket backed by real bytes stands in for Cloud Storage and a small
// in-memory Firestore for the database. The edits run the REAL ffmpeg shipped
// with the function on real WebM files made here, so what is checked is the
// video students will play: the right length, the cut part gone, the same
// name and the same download link, the original kept and put back by Restore.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const E = require('../lesson-edit');
const J = require('../lesson-join');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-edit-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const BUCKET = 'mathgen--app.firebasestorage.app';
const NAME = 'pdf-annotator/lesson-liveclass-e1766052000000abc.webm';
const TOKEN = 'tok-lesson';
const URL_OK = 'https://firebasestorage.googleapis.com/v0/b/' + BUCKET + '/o/' + encodeURIComponent(NAME) + '?alt=media&token=' + TOKEN;

function ffmpegBin() { return J.resolveFfmpeg(); }
function haveFfmpeg() { return spawnSync(ffmpegBin(), ['-hide_banner', '-version'], { encoding: 'utf8' }).status === 0; }
// 20 s of class: red for 10 s, then blue for 10 s, with a tone throughout.
function makeLesson(file) {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=red:s=320x180:r=8:d=10', '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=8:d=10',
    '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000:d=20',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a',
    '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', '-b:a', '48k', file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return fs.readFileSync(file);
}
function colourAt(file, t) {
  const r = spawnSync(ffmpegBin(), ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1024 });
  assert.equal(r.status, 0, String(r.stderr));
  return Array.from(r.stdout.subarray(0, 3));
}
function lengthOf(file) {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(r.stderr);
  assert.ok(m, 'a length in the head');
  return (Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3]);
}
function loudness(file, from, secs) {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-ss', String(from), '-t', String(secs), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr);
  return m ? Number(m[1]) : -999;
}
const isRed = c => c[0] > 150 && c[2] < 100;
const isBlue = c => c[2] > 150 && c[0] < 100;

/* ---- A fake Cloud Storage bucket ---- */
function fakeBucket(initial = {}) {
  const objects = new Map();
  let gen = 1;
  const put = (name, data, meta) => objects.set(name, { data: Buffer.from(data), meta: JSON.parse(JSON.stringify(meta || {})), generation: gen++ });
  Object.entries(initial).forEach(([n, o]) => put(n, o.data, o.meta));
  const log = [];
  const precondition = (name, opts) => {
    const want = opts && opts.preconditionOpts && opts.preconditionOpts.ifGenerationMatch;
    if (want === undefined) return;
    const cur = objects.has(name) ? objects.get(name).generation : 0;
    if (cur !== want) { const e = new Error('Precondition failed'); e.code = 412; throw e; }
  };
  const bucket = {
    name: BUCKET, objects, log,
    file(name) {
      return {
        name,
        async exists() { return [objects.has(name)]; },
        async getMetadata() {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          return [{ size: String(o.data.length), generation: o.generation, contentType: o.meta.contentType, cacheControl: o.meta.cacheControl, metadata: o.meta.metadata }];
        },
        async setMetadata(meta) {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          log.push(['setMetadata', name]);
          if (meta.cacheControl) o.meta.cacheControl = meta.cacheControl;
          const m = Object.assign({}, o.meta.metadata || {});
          Object.entries(meta.metadata || {}).forEach(([k, v]) => { if (v === null) delete m[k]; else m[k] = v; });
          o.meta.metadata = m;
          return [o.meta];
        },
        async download({ destination }) {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          log.push(['download', name]);
          fs.writeFileSync(destination, o.data);
          return [];
        },
        async copy(dest, opts) {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          precondition(dest.name, opts);
          log.push(['copy', name, dest.name]);
          put(dest.name, o.data, o.meta);
          return [];
        }
      };
    },
    async upload(local, opts) {
      precondition(opts.destination, opts);
      log.push(['upload', opts.destination]);
      put(opts.destination, fs.readFileSync(local), { contentType: opts.metadata.contentType, cacheControl: opts.metadata.cacheControl, metadata: opts.metadata.metadata });
      return [];
    }
  };
  return bucket;
}

/* ---- A small in-memory Firestore ---- */
const DELETE = { __delete: true };
const FieldValue = { delete: () => DELETE };
function fakeDb(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const clean = v => JSON.parse(JSON.stringify(v));
  function mergeInto(target, src) {
    Object.entries(src).forEach(([k, v]) => {
      if (v === DELETE) delete target[k];
      else if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) mergeInto(target[k], v);
      else target[k] = v && typeof v === 'object' ? clean(v) : v;
    });
  }
  function ref(key) {
    return {
      key,
      async get() { return { exists: docs.has(key), data: () => clean(docs.get(key)) }; },
      async set(data, opts) {
        const cur = opts && opts.merge && docs.has(key) ? docs.get(key) : {};
        mergeInto(cur, data);
        docs.set(key, cur);
      },
      async update(data) {
        if (!docs.has(key)) throw new Error('No document ' + key);
        const cur = docs.get(key);
        Object.entries(data).forEach(([dotted, v]) => {
          const parts = dotted.split('.');
          let at = cur;
          parts.slice(0, -1).forEach(p => { if (!at[p] || typeof at[p] !== 'object') at[p] = {}; at = at[p]; });
          if (v === DELETE) delete at[parts[parts.length - 1]];
          else at[parts[parts.length - 1]] = v && typeof v === 'object' ? clean(v) : v;
        });
      }
    };
  }
  return {
    docs,
    collection(c) { return { doc: id => ref(c + '/' + id) }; },
    async runTransaction(fn) {
      return fn({ get: r => r.get(), set: (r, d, o) => { r.set(d, o); } });
    }
  };
}

function harness({ bucket, db, identify, clock } = {}) {
  const calls = [];
  let t = clock || 1766130000000;
  const service = E.createLessonEditService({
    identify: identify || (async () => ({ uid: 'teacher' })),
    bucket, db, FieldValue, report: (code) => calls.push(code), tmpRoot: () => tmp, now: () => (t += 1000)
  });
  async function request(body, opts = {}) {
    const headers = { origin: 'https://polymathlc.com.sg', authorization: 'Bearer t', 'content-type': 'application/json', ...opts.headers };
    const req = { body, method: opts.method || 'POST', rawBody: opts.rawBody, get: n => headers[n.toLowerCase()] };
    const res = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
    await service.handler(req, res); return res;
  }
  return { request, calls, service };
}

test('only lesson videos in this bucket, by their own download link, can be edited', () => {
  const ok = E.parseLessonUrl(URL_OK, BUCKET);
  assert.deepEqual(ok, { name: NAME, base: 'lesson-liveclass-e1766052000000abc', ext: 'webm', token: TOKEN });
  assert.equal(E.parseLessonUrl(URL_OK.replace('https:', 'http:'), BUCKET), null);
  assert.equal(E.parseLessonUrl(URL_OK.replace(BUCKET, 'other-bucket'), BUCKET), null);
  assert.equal(E.parseLessonUrl(URL_OK.replace('firebasestorage.googleapis.com', 'evil.example'), BUCKET), null);
  const named = n => 'https://firebasestorage.googleapis.com/v0/b/' + BUCKET + '/o/' + encodeURIComponent(n) + '?alt=media&token=x';
  assert.ok(E.parseLessonUrl(named('pdf-annotator/lesson-abcDEF123-k9.mp4'), BUCKET), 'an in-app lesson recording');
  assert.ok(E.parseLessonUrl(named('pdf-annotator/lesson-liveclass-je1n2.webm'), BUCKET), 'a joined live class video');
  ['pdf-annotator/abc.pdf', 'pdf-annotator/lesson-edits/lesson-x-y.original.webm', 'pdf-annotator/lesson-a-b.webm.part-0001',
    'pdf-annotator/../secret.webm', 'other/lesson-a-b.webm', 'pdf-annotator/lesson-a-b.mkv'].forEach(n => {
    assert.equal(E.parseLessonUrl(named(n), BUCKET), null, n);
  });
  assert.equal(E.backupName('lesson-a-b', 'webm'), 'pdf-annotator/lesson-edits/lesson-a-b.original.webm');
  assert.ok(E.allowedEditOrigin('https://polymathlc.com.sg') && E.allowedEditOrigin('https://www.polymathlc.com.sg') && E.allowedEditOrigin('https://polymathlc.github.io'));
  assert.ok(!E.allowedEditOrigin('https://polymathlc.com.sg.evil.example') && !E.allowedEditOrigin('') && !E.allowedEditOrigin('https://example.com'));
});

test('the plan: ranges merged and kept inside the video, what stays, and the clock mapping', () => {
  assert.deepEqual(E.cleanRanges([[5000, 8000], [1000, 2000], [7000, 9000], [-50, 400], [9500, 99999]], 10000), [[0, 400], [1000, 2000], [5000, 9000], [9500, 10000]]);
  assert.deepEqual(E.cleanRanges(null, 1000), []);
  assert.throws(() => E.cleanRanges([[1, 'x']], 1000), e => e.code === 'invalid_plan');
  assert.throws(() => E.cleanRanges(Array.from({ length: 301 }, (_, i) => [i, i + 1]), 1e6), e => e.code === 'invalid_plan');
  const keep = E.keepRanges([[2000, 8000]], 20000);
  assert.deepEqual(keep, [[0, 2000], [8000, 20000]]);
  assert.equal(E.keptMs(keep), 14000);
  assert.deepEqual(E.keepRanges([[100, 1000], [1100, 5000]], 5000), [[0, 100], [1000, 1100]].filter(k => k[1] - k[0] >= 200), 'crumbs too short to see go');
  assert.equal(E.mapTime(1000, keep), 1000);
  assert.equal(E.mapTime(5000, keep), -1, 'a moment that was cut');
  assert.equal(E.mapTime(8000, keep), 2000);
  assert.equal(E.mapTime(15000, keep), 9000);
  const p = E.normalizePlan({ cuts: [[2000, 8000]], mutes: [[0, 1000]], volume: 9, fadeIn: -3, fadeOut: 99999 }, 20000);
  assert.equal(p.volume, 4); assert.equal(p.fadeIn, 0); assert.equal(p.fadeOut, 5000); assert.equal(p.keptMs, 14000);
  assert.throws(() => E.normalizePlan({ cuts: [[0, 19500]] }, 20000), e => e.code === 'nothing_left');
  assert.ok(E.isEmptyPlan(E.normalizePlan({}, 20000)));
  assert.ok(!E.isEmptyPlan(E.normalizePlan({ volume: 1.2 }, 20000)));
  assert.deepEqual(E.planForStore(p).cuts, [{ s: 2000, e: 8000 }], 'Firestore cannot hold arrays of arrays');
});

test('requests are checked before anyone is asked who they are', () => {
  const ok = E.validateEditRequest({ type: 'edit', url: URL_OK, plan: { cuts: [] }, docs: ['ws1', 'ws1'], recs: ['r1'] });
  assert.deepEqual(ok.docs, ['ws1']);
  [null, [], { type: 'delete', url: URL_OK }, { type: 'edit', url: '' }, { type: 'edit', url: URL_OK },
    { type: 'edit', url: URL_OK, plan: {}, docs: ['../x'] }, { type: 'edit', url: URL_OK, plan: {}, recs: ['a.b'] },
    { type: 'restore', url: URL_OK, docs: Array.from({ length: 13 }, (_, i) => 'd' + i) }].forEach(b => {
    assert.throws(() => E.validateEditRequest(b), e => e instanceof E.EditError && e.status === 400, JSON.stringify(b));
  });
});

test('ffmpeg: a sound-only edit copies the picture; a cut re-encodes the kept pieces in order', () => {
  const probe = { video: true, audio: true, durationMs: 20000 };
  const sound = E.buildEditArgs({ input: 'in.webm', output: 'out.webm', ext: 'webm', probe, plan: E.normalizePlan({ mutes: [[0, 1000]], volume: 1.5 }, 20000), sourceBytes: 1e6, sourceMs: 20000 });
  assert.equal(sound[sound.indexOf('-c:v') + 1], 'copy');
  assert.ok(sound.join(' ').includes("volume=0:enable='between(t,0.000,1.000)',volume=1.50"));
  assert.ok(!sound.includes('-filter_complex'));
  const cut = E.buildEditArgs({ input: 'in.webm', output: 'out.webm', ext: 'webm', probe, plan: E.normalizePlan({ cuts: [[2000, 8000]], blanks: [[12000, 13000]], fadeOut: 1000 }, 20000), sourceBytes: 1e6, sourceMs: 20000 });
  const graph = cut[cut.indexOf('-filter_complex') + 1];
  assert.ok(graph.includes('trim=start=0.000:end=2.000') && graph.includes('trim=start=8.000:end=20.000'));
  assert.ok(graph.includes('concat=n=2:v=1:a=1'));
  assert.ok(graph.includes('drawbox') && graph.includes('between(t,12.000,13.000)'), 'blanks are on the original clock');
  assert.ok(graph.includes('fade=t=out:st=13.000:d=1.000'), 'the fade is at the end of the EDITED video');
  assert.equal(cut[cut.indexOf('-c:v') + 1], 'libvpx', 'a webm stays a webm');
  const mp4 = E.buildEditArgs({ input: 'a.mp4', output: 'b.mp4', ext: 'mp4', probe, plan: E.normalizePlan({ cuts: [[0, 1000]] }, 20000), sourceBytes: 1, sourceMs: 20000 });
  assert.ok(mp4.includes('libx264') && mp4.includes('+faststart') && mp4.includes('aac'));
  const audio = E.buildEditArgs({ input: 'a.m4a', output: 'b.m4a', ext: 'm4a', probe: { audio: true, video: false }, plan: E.normalizePlan({ cuts: [[0, 1000]] }, 20000), sourceBytes: 1, sourceMs: 20000 });
  assert.ok(audio.includes('-vn') && audio.join(' ').includes('concat=n=1:v=0:a=1'));
  assert.throws(() => E.buildEditArgs({ input: 'a', output: 'b', ext: 'webm', probe: { video: true, audio: false }, plan: E.normalizePlan({ volume: 2 }, 20000), sourceMs: 20000 }), e => e.code === 'nothing_to_change');
  assert.deepEqual(E.parseProbe('Duration: 00:59:24.12, start\n  Stream #0:0: Video: vp8, yuv420p, 1920x1080\n  Stream #0:1: Audio: opus'), { durationMs: 3564120, video: true, audio: true, width: 1920, height: 1080 });
  assert.equal(E.parseProbe('Duration: N/A\n Stream #0:0: Audio: opus').durationMs, 0);
});

test('the AI question timestamps move with the cuts, and those in a cut go', () => {
  const keep = E.keepRanges([[2000, 8000]], 20000);
  const out = E.remapMarks({ marks: [{ t: 1000, q: 1 }, { t: 5000, q: 2 }, { t: 9000, q: 3 }], summary: { overview: 'o', points: [{ t: 8500, q: 3, text: 'x' }, { t: 3000, text: 'y' }] } }, keep);
  assert.deepEqual(out.marks.map(m => [m.q, m.t]), [[1, 1000], [3, 3000]]);
  assert.deepEqual(out.summary.points.map(p => p.t), [2500]);
  assert.equal(out.summary.overview, 'o');
});

function setup() {
  const src = path.join(tmp, 'lesson-' + Math.random().toString(36).slice(2) + '.webm');
  const bytes = makeLesson(src);
  const bucket = fakeBucket({ [NAME]: { data: bytes, meta: { contentType: 'video/webm', cacheControl: 'private,max-age=3600', metadata: { firebaseStorageDownloadTokens: TOKEN, joinedFrom: 'a,b' } } } });
  const db = fakeDb({
    'pdfAnnotator/ws1': { name: 'Worksheet 1', annotations: '[]' },
    'onlineVideoMarks/rec1': { status: 'done', v: 3, marks: [{ t: 1000, q: 1 }, { t: 5000, q: 2 }, { t: 12000, q: 3 }], summary: { overview: 'o', points: [{ t: 12000, text: 'p' }] } }
  });
  return { bytes, bucket, db };
}
function saved(bucket, name) {
  const file = path.join(tmp, 'saved-' + Math.random().toString(36).slice(2) + path.extname(name));
  fs.writeFileSync(file, bucket.objects.get(name).data);
  return file;
}

test('✂️ Save: the cut part is gone, under the SAME name and link, the original kept, timestamps moved', async (t) => {
  if (!haveFfmpeg()) return t.skip('ffmpeg is not available here');
  const { bytes, bucket, db } = setup();
  const h = harness({ bucket, db });
  const res = await h.request({ type: 'edit', url: URL_OK, docs: ['ws1', 'nope'], recs: ['rec1'], plan: { cuts: [[2000, 8000]], mutes: [[0, 1000]] } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.op, 'edit');
  assert.ok(Math.abs(res.body.durationMs - 14000) < 600, 'about 14 s: ' + res.body.durationMs);
  const bak = E.backupName('lesson-liveclass-e1766052000000abc', 'webm');
  assert.ok(bucket.objects.get(bak).data.equals(bytes), 'the untouched original is kept');
  const lesson = bucket.objects.get(NAME);
  assert.ok(!lesson.data.equals(bytes), 'the lesson file itself now holds the edit');
  assert.equal(lesson.meta.metadata.firebaseStorageDownloadTokens, TOKEN, 'the same download link keeps working for every student');
  assert.equal(lesson.meta.metadata.joinedFrom, 'a,b', 'what Ans Key wrote on the file stays');
  assert.equal(lesson.meta.cacheControl, 'no-cache', 'no browser keeps playing the old lesson');
  const file = saved(bucket, NAME);
  assert.ok(Math.abs(lengthOf(file) - 14) < 0.6, 'the file is 14 s long');
  assert.ok(isRed(colourAt(file, 1)), 'starts as before');
  assert.ok(isRed(colourAt(file, 3)), '2-4 s is the original 8-10 s (still red)');
  assert.ok(isBlue(colourAt(file, 7)), 'then the blue part follows');
  assert.ok(loudness(file, 0, 0.8) < -60, 'the first second is muted');
  assert.ok(loudness(file, 3, 1) > -40, 'the sound is there after the mute');
  const marks = db.docs.get('onlineVideoMarks/rec1');
  assert.deepEqual(marks.marks.map(m => [m.q, m.t]), [[1, 1000], [3, 6000]], 'Q2 was in the cut; Q3 moved 6 s earlier');
  assert.equal(marks.summary.points[0].t, 6000);
  assert.equal(marks.status, 'done', 'the hourly AI run does not read it again');
  const ws = db.docs.get('pdfAnnotator/ws1');
  assert.equal(ws.recordingEdits.rec1.key, 'lesson-liveclass-e1766052000000abc');
  assert.ok(Math.abs(ws.recordingEdits.rec1.durationMs - 14000) < 600);
  assert.equal(ws.annotations, '[]', 'the worksheet annotations are never touched');
  assert.ok(!db.docs.has('pdfAnnotator/nope'), 'a worksheet that is not there is not made');
  const ed = db.docs.get('onlineVideoEdits/lesson-liveclass-e1766052000000abc');
  assert.equal(ed.state, 'done'); assert.equal(ed.pct, 100);
  assert.deepEqual(ed.plan.cuts, [{ s: 2000, e: 8000 }]);
  assert.ok(ed.backupUrl.includes(encodeURIComponent(bak)), 'the editor opens the original next time');
  assert.equal(ed.marksOriginal.rec1.marks.length, 3, 'the AI timestamps of the original are kept');

  // A second edit starts from the ORIGINAL: the cut can be put back.
  const again = await h.request({ type: 'edit', url: URL_OK, docs: ['ws1'], recs: ['rec1'], plan: { cuts: [[15000, 20000]] } });
  assert.equal(again.statusCode, 200, JSON.stringify(again.body));
  const file2 = saved(bucket, NAME);
  assert.ok(Math.abs(lengthOf(file2) - 15) < 0.6, '15 s: the earlier cut is back, the new one taken out');
  assert.ok(isRed(colourAt(file2, 5)), 'the original 5 s is there again');
  assert.ok(bucket.objects.get(bak).data.equals(bytes), 'the original is still untouched');
  assert.deepEqual(db.docs.get('onlineVideoMarks/rec1').marks.map(m => [m.q, m.t]), [[1, 1000], [2, 5000], [3, 12000]], 'from the original timestamps again');

  // Restore original: the very bytes, the same link, the timestamps back.
  const back = await h.request({ type: 'restore', url: URL_OK, docs: ['ws1'], recs: ['rec1'] });
  assert.equal(back.statusCode, 200, JSON.stringify(back.body));
  assert.ok(bucket.objects.get(NAME).data.equals(bytes), 'the lesson is the original again');
  assert.equal(bucket.objects.get(NAME).meta.metadata.firebaseStorageDownloadTokens, TOKEN);
  assert.equal(bucket.objects.get(NAME).meta.metadata.lessonEditedAt, undefined);
  assert.deepEqual(db.docs.get('onlineVideoMarks/rec1').marks.map(m => m.t), [1000, 5000, 12000]);
  assert.equal(db.docs.get('pdfAnnotator/ws1').recordingEdits.rec1, undefined);
  assert.equal(db.docs.get('onlineVideoEdits/lesson-liveclass-e1766052000000abc').state, 'restored');
});

test('a sound-only save is quick and keeps the picture; an empty edit is a restore', async (t) => {
  if (!haveFfmpeg()) return t.skip('ffmpeg is not available here');
  const { bytes, bucket, db } = setup();
  const h = harness({ bucket, db });
  const res = await h.request({ type: 'edit', url: URL_OK, docs: [], recs: [], plan: { volume: 0.25 } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const file = saved(bucket, NAME);
  assert.ok(Math.abs(lengthOf(file) - 20) < 0.6);
  assert.ok(isBlue(colourAt(file, 15)));
  const empty = await h.request({ type: 'edit', url: URL_OK, docs: [], recs: [], plan: {} });
  assert.equal(empty.statusCode, 200, JSON.stringify(empty.body));
  assert.equal(empty.body.op, 'restore');
  assert.ok(bucket.objects.get(NAME).data.equals(bytes));
});

test('a lesson file Ans Key made again (no edit on it) becomes the new original; an edited file with no original is refused', async (t) => {
  if (!haveFfmpeg()) return t.skip('ffmpeg is not available here');
  const { bucket, db } = setup();
  const h = harness({ bucket, db });
  const bak = E.backupName('lesson-liveclass-e1766052000000abc', 'webm');
  bucket.objects.set(bak, { data: Buffer.from('stale original'), meta: {}, generation: 99 });
  const res = await h.request({ type: 'edit', url: URL_OK, plan: { cuts: [[0, 2000]] } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.ok(bucket.objects.get(bak).data.length > 1000, 'the untouched lesson file replaced the stale copy');
  bucket.objects.delete(bak);
  const lost = await h.request({ type: 'edit', url: URL_OK, plan: { cuts: [[0, 3000]] } });
  assert.equal(lost.statusCode, 409); assert.equal(lost.body.error.code, 'original_missing');
  assert.equal(db.docs.get('onlineVideoEdits/lesson-liveclass-e1766052000000abc').state, 'failed', 'the editor is told');
});

test('refusals: another origin, a stale link, a video saved elsewhere, a save already running, no original to restore', async (t) => {
  const { bucket, db } = setup();
  const h = harness({ bucket, db });
  const opt = await h.request({}, { method: 'OPTIONS' });
  assert.equal(opt.statusCode, 204); assert.equal(opt.headers['Access-Control-Allow-Origin'], 'https://polymathlc.com.sg');
  assert.equal((await h.request({ type: 'edit', url: URL_OK, plan: {} }, { headers: { origin: 'https://example.com' } })).statusCode, 403);
  const stale = await h.request({ type: 'edit', url: URL_OK.replace(TOKEN, 'old'), plan: { cuts: [[0, 1000]] } });
  assert.equal(stale.statusCode, 404); assert.equal(stale.body.error.code, 'not_found');
  const elsewhere = await h.request({ type: 'edit', url: 'https://www.dropbox.com/s/x/lesson.mp4', plan: { cuts: [[0, 1000]] } });
  assert.equal(elsewhere.statusCode, 400); assert.equal(elsewhere.body.error.code, 'not_editable');
  const nothing = await h.request({ type: 'restore', url: URL_OK });
  assert.equal(nothing.statusCode, 404); assert.equal(nothing.body.error.code, 'no_original');
  await db.collection('onlineVideoEdits').doc('lesson-liveclass-e1766052000000abc').set({ state: 'working', startedAt: 1766130000000 + 5000 });
  bucket.objects.set(E.backupName('lesson-liveclass-e1766052000000abc', 'webm'), bucket.objects.get(NAME));
  const busy = await h.request({ type: 'restore', url: URL_OK });
  assert.equal(busy.statusCode, 409); assert.equal(busy.body.error.code, 'busy');
  const denied = harness({ bucket, db, identify: async () => { const e = new Error('Only the teacher'); e.status = 403; e.code = 'teacher_required'; throw e; } });
  const who = await denied.request({ type: 'edit', url: URL_OK, plan: { cuts: [[0, 1000]] } });
  assert.equal(who.statusCode, 403); assert.equal(who.body.error.code, 'teacher_required');
});
