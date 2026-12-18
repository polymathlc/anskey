'use strict';
// 🧩 Split live class recordings joined into one video (v1.265.0).
//
// Zhi Kai, 19 Dec 2026: "today's P5 Science recording split into two because
// the internet connection was bad … The system should be smart enough to
// combine split recordings and post them as one" — "make sure this applies
// automatically to all future split lesson recordings too".
//
// A fake bucket backed by real files stands in for Cloud Storage. The joins
// themselves run the REAL ffmpeg shipped with the function on real WebM files
// made here, so what is checked is the video that students will play: one
// file, its clock running on through both parts, seekable, the second part's
// pictures after the first's.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const J = require('../lesson-join');
const { TEACHER_EMAIL } = require('../live-service');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-join-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function ffmpegBin() { return J.resolveFfmpeg(); }
function haveFfmpeg() {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-version'], { encoding: 'utf8' });
  return r.status === 0;
}
// A short class part: a coloured picture and a tone, like the recorder's
// VP8 + Opus at 8 frames a second.
function makePart(file, { color, hz, secs, ext = 'webm' }) {
  const codecs = ext === 'mp4' ? ['-c:v', 'mpeg4', '-c:a', 'aac'] : ['-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', '-b:a', '48k'];
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=' + color + ':s=320x180:r=8',
    '-f', 'lavfi', '-i', 'sine=f=' + hz + ':sample_rate=48000', '-t', String(secs)].concat(codecs, [file]), { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return fs.readFileSync(file);
}
// The picture's colour at `t` seconds: [r, g, b] of a 1×1 scale-down.
function colourAt(file, t) {
  const r = spawnSync(ffmpegBin(), ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1024 });
  assert.equal(r.status, 0, String(r.stderr));
  return Array.from(r.stdout.subarray(0, 3));
}
// The container's own length (seconds), from ffmpeg's header dump.
function lengthOf(file) {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(r.stderr);
  assert.ok(m, 'a length in the head: ' + r.stderr.slice(-400));
  return (Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3]);
}

function fakeBucket(initial = {}) {
  const objects = new Map(Object.entries(initial).map(([name, data]) => [name, { data: Buffer.from(data), meta: {} }]));
  const log = [];
  return {
    name: 'mathgen--app.firebasestorage.app', objects, log,
    file(name) {
      return {
        name,
        async exists() { return [objects.has(name)]; },
        async getMetadata() {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          return [{ size: String(o.data.length), contentType: o.meta.contentType, metadata: o.meta.metadata }];
        },
        async setMetadata(meta) {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          log.push(['setMetadata', name]);
          o.meta.metadata = Object.assign({}, o.meta.metadata || {}, meta.metadata || {});
          return [o.meta];
        },
        async download({ destination }) {
          const o = objects.get(name); if (!o) throw new Error('No such object ' + name);
          log.push(['download', name]);
          fs.writeFileSync(destination, o.data);
          return [];
        }
      };
    },
    async upload(local, opts) {
      log.push(['upload', opts.destination]);
      objects.set(opts.destination, { data: fs.readFileSync(local), meta: { contentType: opts.metadata.contentType, cacheControl: opts.metadata.cacheControl, metadata: opts.metadata.metadata } });
      return [];
    }
  };
}

function harness({ bucket = fakeBucket(), identify, run, ffmpeg } = {}) {
  const calls = [];
  const service = J.createLessonJoinService({
    identify: identify || (async () => { calls.push(['identify']); return { uid: 'teacher' }; }),
    bucket, report: (code) => calls.push(['report', code]), makeToken: () => 'tok-join',
    ffmpeg: ffmpeg || J.resolveFfmpeg, run: run || J.runFfmpeg, tmpRoot: () => tmp
  });
  async function request(body, opts = {}) {
    const headers = { origin: 'https://polymathlc.github.io', authorization: 'Bearer t', 'x-firebase-appcheck': 'a', 'content-type': 'application/json', ...opts.headers };
    const req = { body, method: opts.method || 'POST', rawBody: opts.rawBody, get: n => headers[n.toLowerCase()] };
    const res = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
    await service.handler(req, res); return res;
  }
  return { request, calls, bucket, service };
}

const P1 = 'e1766052000000pmj0abc12', P2 = 'e1766052000000pmj0q9x77';
const JOIN = 'j' + P1 + 'n2';
const name = (id, ext = 'webm') => 'pdf-annotator/lesson-liveclass-' + id + '.' + ext;

test('only joins live class recordings it names itself, two to eight of them', () => {
  const ok = J.validateJoinRequest({ type: 'join', id: JOIN, ext: 'webm', contentType: 'video/webm;codecs=vp8,opus', parts: [P1, P2] });
  assert.deepEqual(ok, { id: JOIN, ext: 'webm', contentType: 'video/webm;codecs=vp8,opus', parts: [P1, P2] });
  assert.deepEqual(J.partNames(ok), [name(P1), name(P2)]);
  assert.equal(J.joinedName(ok), name(JOIN));
  assert.equal(J.validateJoinRequest({ type: 'join', id: JOIN, ext: 'mp4', parts: [P1, P2] }).contentType, 'video/mp4', 'the type follows the extension when none is sent');
  const bad = [
    null, [], { type: 'compose' },
    { type: 'join', id: P1, ext: 'webm', parts: [P1, P2] },                     // the id of a recording, not a join
    { type: 'join', id: JOIN, ext: 'mkv', parts: [P1, P2] },
    { type: 'join', id: JOIN, ext: 'webm', contentType: 'video/mp4', parts: [P1, P2] },
    { type: 'join', id: JOIN, ext: 'webm', contentType: 'text/html', parts: [P1, P2] },
    { type: 'join', id: JOIN, ext: 'webm', parts: [P1] },
    { type: 'join', id: JOIN, ext: 'webm', parts: [P1, P1] },
    { type: 'join', id: JOIN, ext: 'webm', parts: [P1, '../../secret'] },
    { type: 'join', id: JOIN, ext: 'webm', parts: [P1, 'jother'] },               // a join of a join is never asked for
    { type: 'join', id: JOIN, ext: 'webm', parts: Array.from({ length: 9 }, (_, i) => 'e1p' + i) },
    { type: 'join', id: 'j../x', ext: 'webm', parts: [P1, P2] }
  ];
  bad.forEach((b) => assert.throws(() => J.validateJoinRequest(b), (e) => e instanceof J.JoinError && e.status === 400, JSON.stringify(b)));
});

test('the concat list, the ffmpeg command and its reported length', () => {
  assert.equal(J.concatList(['/tmp/a/part0.webm', "/tmp/it's/part1.webm"]), "file '/tmp/a/part0.webm'\nfile '/tmp/it'\\''s/part1.webm'\n");
  const args = J.ffmpegArgs('/t/parts.txt', '/t/joined.webm', 'webm');
  assert.deepEqual(args.slice(-7), ['-map', '0', '-c', 'copy', '-f', 'webm', '/t/joined.webm']);
  assert.ok(args.includes('-c') && args[args.indexOf('-c') + 1] === 'copy', 'never re-encoded');
  assert.ok(args.includes('concat') && args.includes('-safe'));
  assert.equal(args[args.length - 1], '/t/joined.webm');
  assert.ok(J.ffmpegArgs('/t/p', '/t/j.mp4', 'mp4').includes('+faststart'), 'an mp4 can be played before it has all arrived');
  assert.equal(J.parseFfmpegTime('frame=1 time=00:00:01.00 …\rframe=80 time=01:49:22.41 bitrate=…'), (60 + 49) * 60000 + 22410);
  assert.equal(J.parseFfmpegTime('no progress'), 0);
});

test('🧩 two parts become ONE video: the clock runs on, the head has the whole length, part 2 follows part 1', async (t) => {
  if (!haveFfmpeg()) { t.skip('no ffmpeg on this machine'); return; }
  const a = makePart(path.join(tmp, 'a.webm'), { color: 'red', hz: 440, secs: 4 });
  const b = makePart(path.join(tmp, 'b.webm'), { color: 'blue', hz: 880, secs: 3 });
  const h = harness({ bucket: fakeBucket({ [name(P1)]: a, [name(P2)]: b }) });
  const res = await h.request({ type: 'join', id: JOIN, ext: 'webm', contentType: 'video/webm;codecs=vp8,opus', parts: [P1, P2] });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.path, name(JOIN));
  assert.equal(res.body.url, 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' + encodeURIComponent(name(JOIN)) + '?alt=media&token=tok-join');
  assert.ok(Math.abs(res.body.durationMs - 7000) < 400, 'about 7 s: ' + res.body.durationMs);
  const saved = h.bucket.objects.get(name(JOIN));
  assert.ok(saved, 'the joined file is in the bucket');
  assert.equal(res.body.bytes, saved.data.length);
  assert.equal(saved.meta.contentType, 'video/webm;codecs=vp8,opus');
  assert.equal(saved.meta.metadata.joinedFrom, P1 + ',' + P2);
  assert.equal(saved.meta.metadata.firebaseStorageDownloadTokens, 'tok-join');
  // The video itself.
  const out = path.join(tmp, 'joined-check.webm');
  fs.writeFileSync(out, saved.data);
  assert.ok(Math.abs(lengthOf(out) - 7) < 0.4, 'the head says the whole length');
  const red = colourAt(out, 1.5), blue = colourAt(out, 5.5);
  assert.ok(red[0] > 150 && red[2] < 80, 'part 1 first: ' + red);
  assert.ok(blue[2] > 150 && blue[0] < 80, 'then part 2, seekable: ' + blue);
  // The parts are kept (the Recordings list still shows them).
  assert.ok(h.bucket.objects.has(name(P1)) && h.bucket.objects.has(name(P2)));
  // Nothing left in /tmp, which is memory on Cloud Run.
  assert.deepEqual(fs.readdirSync(tmp).filter((f) => /^ansKey-join-/.test(f)), []);

  // Asked again (another device, a closed tab): the same file, not made twice.
  const again = await h.request({ type: 'join', id: JOIN, ext: 'webm', contentType: 'video/webm;codecs=vp8,opus', parts: [P1, P2] });
  assert.equal(again.statusCode, 200);
  assert.equal(again.body.reused, true);
  assert.equal(again.body.url, res.body.url);
  assert.equal(h.bucket.log.filter((l) => l[0] === 'upload').length, 1);
});

test('three parts join in the order they are named', async (t) => {
  if (!haveFfmpeg()) { t.skip('no ffmpeg on this machine'); return; }
  const P3 = 'e1766052000000pmj0zz001';
  const parts = { [name(P1)]: makePart(path.join(tmp, 'c1.webm'), { color: 'red', hz: 440, secs: 2 }),
    [name(P2)]: makePart(path.join(tmp, 'c2.webm'), { color: 'lime', hz: 660, secs: 2 }),
    [name(P3)]: makePart(path.join(tmp, 'c3.webm'), { color: 'blue', hz: 880, secs: 2 }) };
  const h = harness({ bucket: fakeBucket(parts) });
  const id = 'j' + P1 + 'n3';
  const res = await h.request({ type: 'join', id, ext: 'webm', parts: [P1, P2, P3] });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const out = path.join(tmp, 'joined3.webm');
  fs.writeFileSync(out, h.bucket.objects.get(name(id)).data);
  const [r, g, b] = [colourAt(out, 1), colourAt(out, 3), colourAt(out, 5)];
  assert.ok(r[0] > 150 && g[1] > 150 && b[2] > 150, [r, g, b].join(' | '));
});

test('a Safari (mp4) lesson joins too', async (t) => {
  if (!haveFfmpeg()) { t.skip('no ffmpeg on this machine'); return; }
  const a = makePart(path.join(tmp, 'm1.mp4'), { color: 'red', hz: 440, secs: 2, ext: 'mp4' });
  const b = makePart(path.join(tmp, 'm2.mp4'), { color: 'blue', hz: 880, secs: 2, ext: 'mp4' });
  const h = harness({ bucket: fakeBucket({ [name(P1, 'mp4')]: a, [name(P2, 'mp4')]: b }) });
  const res = await h.request({ type: 'join', id: JOIN, ext: 'mp4', parts: [P1, P2] });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const out = path.join(tmp, 'joined.mp4');
  fs.writeFileSync(out, h.bucket.objects.get(name(JOIN, 'mp4')).data);
  assert.ok(Math.abs(lengthOf(out) - 4) < 0.4);
  assert.ok(colourAt(out, 3)[2] > 150);
});

test('a part not in the cloud yet, a lesson too large, a failed remux: nothing is published', async () => {
  let h = harness({ bucket: fakeBucket({ [name(P1)]: 'aaaa' }) });
  let res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'part_missing');
  assert.match(res.body.error.message, /Part 2/);

  // ffmpeg refuses (two recordings that are not the same kind of video).
  h = harness({ bucket: fakeBucket({ [name(P1)]: 'aaaa', [name(P2)]: 'bbbb' }), run: async () => { throw Object.assign(new Error('exit 1'), { stderr: 'bad' }); } });
  res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] });
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error.code, 'join_failed');
  assert.equal(h.bucket.log.filter((l) => l[0] === 'upload').length, 0);
  assert.ok(h.calls.some((c) => c[0] === 'report' && c[1] === 'lesson_join_ffmpeg_failed'));

  // ffmpeg "succeeds" but writes far less than the parts: never published.
  h = harness({ bucket: fakeBucket({ [name(P1)]: 'a'.repeat(1000), [name(P2)]: 'b'.repeat(1000) }),
    run: async (bin, args) => { fs.writeFileSync(args[args.length - 1], 'tiny'); return { stderr: 'time=00:00:01.00' }; } });
  res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] });
  assert.equal(res.statusCode, 422);
  assert.equal(h.bucket.log.filter((l) => l[0] === 'upload').length, 0);
  assert.deepEqual(fs.readdirSync(tmp).filter((f) => /^ansKey-join-/.test(f)), [], 'cleaned up after a failure too');

  // A file at the joined name made from OTHER parts is not taken as this join.
  const other = fakeBucket({ [name(P1)]: 'a'.repeat(1000), [name(P2)]: 'b'.repeat(1000), [name(JOIN)]: 'x' });
  other.objects.get(name(JOIN)).meta.metadata = { joinedFrom: 'someone,else', firebaseStorageDownloadTokens: 't' };
  h = harness({ bucket: other, run: async (bin, args) => { fs.writeFileSync(args[args.length - 1], Buffer.alloc(2000)); return { stderr: 'time=00:00:02.00' }; } });
  res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] });
  assert.equal(res.statusCode, 200);
  assert.notEqual(res.body.reused, true);
  assert.equal(res.body.durationMs, 2000);
});

test('the teacher only, from Ans Key only, by POST only', async () => {
  const denied = Object.assign(new Error('Only the teacher can save a lesson.'), { status: 403, code: 'teacher_required' });
  let h = harness({ identify: async () => { throw denied; } });
  let res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] });
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error.code, 'teacher_required');
  assert.equal(h.bucket.log.length, 0, 'nothing touched before the caller is known');

  h = harness();
  res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] }, { headers: { origin: 'https://evil.example' } });
  assert.equal(res.statusCode, 403);
  res = await h.request(null, { method: 'OPTIONS' });
  assert.equal(res.statusCode, 204);
  res = await h.request(null, { method: 'GET' });
  assert.equal(res.statusCode, 405);
  res = await h.request({ type: 'join' }, { headers: { 'content-type': 'text/plain' } });
  assert.equal(res.statusCode, 415);
  res = await h.request({ type: 'join', id: JOIN, ext: 'webm', parts: [P1, P2] }, { rawBody: Buffer.alloc(5000) });
  assert.equal(res.statusCode, 413);
  assert.equal(TEACHER_EMAIL.length > 3, true);
});

test('the deployment: its own large instance, one join at a time, the shipped ffmpeg', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const block = index.slice(index.indexOf('exports.ansKeyLessonJoin'), index.indexOf('lessonJoin.handler'));
  assert.match(block, /concurrency: 1/);
  assert.match(block, /maxInstances: 1/);
  assert.match(block, /memory: '16GiB'/);
  assert.match(block, /cpu: 4/);
  assert.match(block, /timeoutSeconds: 1800/);
  assert.match(index, /identify: req => lessonCompose\.identify\(req\)/, 'the same teacher check as the lesson save');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['@ffmpeg-installer/ffmpeg']);
});
