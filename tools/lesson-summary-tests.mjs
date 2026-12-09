// 📝 Recording summaries (v1.236.0): the pure rules in lesson-summary.js, the
// glue in index.html run against stubs (ChatGPT refused → Gemini listens →
// the summary is filed on the recording), the playlist's new fields and the
// video page.  node --test tools/lesson-summary-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, root), 'utf8');
const html = read('index.html');
const videos = read('videos.html');
const LS = require('../lesson-summary.js');
const P = LS.pure;
const VP = require('../video-playlist.js');

const BUCKET = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/';
const asset = (name) => BUCKET + encodeURIComponent('pdf-annotator/' + name) + '?alt=media&token=t';

test('times as a model writes them', () => {
  assert.equal(P.parseStamp('3:05'), 185000);
  assert.equal(P.parseStamp('[12:30]'), 750000);
  assert.equal(P.parseStamp('1:02:03'), 3723000);
  assert.equal(P.parseStamp(12.5), 12500);
  assert.equal(P.parseStamp('90'), 90000);
  assert.equal(P.parseStamp('2m10s'), 130000);
  assert.ok(Number.isNaN(P.parseStamp('3:75')), 'a minute has sixty seconds');
  assert.ok(Number.isNaN(P.parseStamp('soon')), 'never a guess');
  assert.ok(Number.isNaN(P.parseStamp(-4)));
  assert.equal(P.fmt(185000), '3:05');
  assert.equal(P.fmt(3723000), '1:02:03');
});

test('the transcript is stamped, merged into blocks and shortened evenly', () => {
  const cues = [];
  for (let i = 0; i < 400; i++) cues.push({ s: i * 9000, e: i * 9000 + 8000, t: 'word '.repeat(40) + i });
  const blocks = P.transcriptBlocks(cues, 20000);
  assert.ok(blocks.length < cues.length && blocks.length > 100);
  const text = P.transcriptText(cues, { maxChars: 20000 });
  assert.ok(text.length <= 20000, 'capped');
  assert.match(text, /^\[0:00\] /);
  assert.match(text, /\[59:51\] word/, 'the END of the lesson is still there');
  assert.equal(P.transcriptText([]), '');
});

test('THE ONE DOOR: a reply becomes moments in order, inside the lesson, deduped', () => {
  const reply = '```json\n' + JSON.stringify({
    title: 'Heat gain and loss  ',
    summary: 'We looked at how heat moves.',
    points: ['Heat flows from hot to cold.', 'Heat flows from hot to cold.', ''],
    moments: [
      { time: '5:00', label: 'Q2 · the beaker', note: 'Why the water cools.' },
      { time: '0:30', label: 'Q1 · ice', note: 'Ice gains heat.' },
      { time: '0:40', label: 'too close', note: 'dropped' },
      { time: '99:00', label: 'past the end' },
      { time: 'later', label: 'no time' },
      { time: '7:10', note: 'A note with no label becomes the label.' }
    ]
  }) + '\n```';
  const s = P.cleanSummary(reply, 8 * 60000, { at: 1765000000000, engine: 'gemini', source: 'gemini-audio' });
  assert.equal(s.title, 'Heat gain and loss');
  assert.deepEqual(s.points, ['Heat flows from hot to cold.']);
  assert.deepEqual(s.moments.map(m => m.t), [30000, 300000, 430000]);
  assert.equal(s.moments[0].l, 'Q1 · ice');
  assert.equal(s.moments[2].l, 'A note with no label becomes the label.');
  assert.equal(s.engine, 'gemini');
  assert.equal(s.source, 'gemini-audio');
  assert.equal(s.dur, 8 * 60000);
  // A stored file reads back the same: idempotent.
  assert.deepEqual(P.cleanSummary(JSON.stringify(s), 8 * 60000), s);
  assert.equal(P.cleanSummary('not json at all', 1000), null);
  assert.equal(P.cleanSummary({ title: 'only a title' }, 1000), null, 'nothing worth showing');
  const many = { summary: 'x', moments: Array.from({ length: 40 }, (_, i) => ({ time: i * 60, label: 'm' + i })) };
  assert.equal(P.cleanSummary(many, 0).moments.length, P.LIMITS.moments);
});

test('the moment playing now, and where a tap starts', () => {
  const m = [{ t: 0, l: 'a' }, { t: 60000, l: 'b' }, { t: 120000, l: 'c' }];
  assert.equal(P.momentIndexAt(m, 59500), 1, 'the slack lights the one just jumped to');
  assert.equal(P.momentIndexAt(m, P.seekSeconds(120000) * 1000), 2, 'and keeps it lit through its lead-in');
  assert.equal(P.momentIndexAt(m, 30000), 0);
  assert.equal(P.momentIndexAt(m, 500000), 2);
  assert.equal(P.momentIndexAt([], 10), -1);
  assert.equal(P.seekSeconds(60000), 58.5);
  assert.equal(P.seekSeconds(500), 0);
});

test('Gemini’s pieces land on the whole lesson’s clock', () => {
  const cues = P.cuesFromGemini({ segments: [
    { start: '0:10', end: '0:14', text: 'Look at question three.' },
    { start: '0:02', text: 'Good afternoon.' },
    { start: '9:00', text: 'past the piece' },
    { start: 'x', text: 'no time' },
    { start: '0:20', end: '0:19', text: 'bad end' }
  ] }, 240000, 240000);
  assert.deepEqual(cues.map(c => [c.s, c.t]), [[242000, 'Good afternoon.'], [250000, 'Look at question three.'], [260000, 'bad end']]);
  assert.equal(cues[0].e, 250000, 'a missing end runs to the next start');
  assert.ok(cues[2].e > cues[2].s);
  const plan = P.piecePlan(16000 * 601, 16000, 240);
  assert.deepEqual(plan.map(p => p.offsetMs), [0, 240000, 480000]);
  assert.equal(plan[2].to, 16000 * 601);
  assert.equal(P.piecePlan(16000 * 481, 16000, 240).length, 2, 'a one-second tail rides on the piece before');
  assert.deepEqual(P.piecePlan(0, 16000, 240), []);
});

test('when it runs by itself', () => {
  const base = { teacher: true, practice: false, auto: true, has: false, running: false, failed: false, ageMs: 3600000, openDays: 3, maxBytes: 100, bytes: 10 };
  assert.equal(P.plan('lesson', base).run, true);
  assert.equal(P.plan('open', base).run, true);
  assert.equal(P.plan('lesson', { ...base, teacher: false }).why, 'not-teacher');
  assert.equal(P.plan('lesson', { ...base, practice: true }).why, 'practice');
  assert.equal(P.plan('lesson', { ...base, auto: false }).why, 'off');
  assert.equal(P.plan('lesson', { ...base, has: true }).why, 'has');
  assert.equal(P.plan('lesson', { ...base, failed: true }).why, 'failed', 'a failure is never retried by itself');
  assert.equal(P.plan('open', { ...base, ageMs: 5 * 86400000 }).why, 'old');
  assert.equal(P.plan('open', { ...base, bytes: 500 }).why, 'big');
  assert.equal(P.plan('manual', { ...base, auto: false, has: true, failed: true }).run, true, 'the button always works');
  assert.equal(P.plan('manual', { ...base, running: true }).run, false);
});

test('the prompts ask for times copied from the transcript, and never invented', () => {
  assert.match(P.SUMMARY_SYS, /never estimate/);
  assert.match(P.SUMMARY_SYS, /Never invent/);
  assert.match(P.TRANSCRIBE_SYS, /ENGLISH/);
  assert.match(P.TRANSCRIBE_SYS, /START OF THIS PIECE/);
  const prompt = P.summaryPrompt({ transcript: '[0:00] hello', durationMs: 600000, steps: [{ t: 30000, label: 'Q1' }], worksheet: 'Heat' });
  assert.match(prompt, /Length: 10:00/);
  assert.match(prompt, /\[0:30\] first writing on Q1/);
});

test('the painter writes text, never markup', () => {
  const src = read('lesson-summary.js');
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML/);
  const glue = html.slice(html.indexOf('📝 Recording summaries — glue'), html.indexOf('End recording summaries glue'));
  assert.ok(glue.length > 5000, 'the glue section was found');
  assert.doesNotMatch(glue, /innerHTML|insertAdjacentHTML/);
});

/* ---- the glue, run ---- */
function glueSection() {
  const a = html.indexOf('/* ================= 📝 Recording summaries — glue');
  const b = html.indexOf('/* ================= End recording summaries glue');
  assert.ok(a > 0 && b > a);
  return html.slice(a, b);
}
function harness({ key = 'sk-test', whisperFails = true, geminiReply, summaryReply } = {}) {
  const writes = [], calls = { whisper: 0, gemini: 0, summary: 0, grounding: 0 }, toasts = [];
  const ann = { id: 'aLESSON1', type: 'video', page: 1, x: 1, y: 1, url: asset('lesson-doc1-aLESSON1.webm'), ts: Date.now() - 1000,
    lessonRecording: { version: 1, duration: 300000, audioPath: 'pdf-annotator/lesson-doc1-aLESSON1.webm' } };
  const files = {};
  const storage = {
    ref(path) {
      return {
        fullPath: path,
        async put(blob) { files[path] = await blob.text(); writes.push(path); },
        async getDownloadURL() { if (!(path in files)) throw new Error('404'); return BUCKET + encodeURIComponent(path) + '?alt=media&token=x'; },
      };
    },
    refFromURL() { return { async getMetadata() { return { size: 1000 }; } }; },
  };
  const ctx = {
    console, Blob, URL, Promise, setTimeout, clearTimeout, Math, JSON, Date, Object, Array, Number, String, Error, isFinite, Float32Array, Uint8Array,
    AbortController, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), decodeURIComponent, confirm: () => true,
    STORAGE_DIR: 'pdf-annotator', storage, docName: 'Heat worksheet', wsMeta: { level: 'P5', subject: 'science' },
    currentDocId: 'doc1', currentUser: { uid: 'admin1' }, practiceMode: false, annotations: [ann],
    lessonPlayback: null, lessonStepsShown: [],
    lessonTeacher: () => true, lessonBusy: () => false, lessonPrefGet: () => null, lessonPrefSet() {},
    setDirty(v) { ctx.dirty = v; }, scheduleAutoSave() { ctx.saved = (ctx.saved || 0) + 1; }, toast(m) { toasts.push(m); },
    $: () => null, LESSON_CAPTION_LANG: 'en', LESSON_CAPTION_FILE_LIMIT: 4 << 20, LESSON_CAPTION_MODEL: 'whisper-1', lessonCaptionCache: {},
    lessonCaptionUsable: (r) => !!(r && r.captionsUrl && r.captionsLang === 'en'),
    lessonCaptionClean: (d) => (d.cues || []).filter(c => c && c.e > c.s),
    lessonCaptionWav: (samples) => new ArrayBuffer(44 + samples.length * 2),
    lessonCaptionAudio: async (blob) => [{ blob, name: 'x.webm', offset: 0 }],
    lessonCaptionTranscribe: async () => { calls.whisper++; if (whisperFails) throw new Error('ChatGPT could not caption it (You exceeded your current quota).'); return [{ s: 0, e: 4000, t: 'hello from whisper' }]; },
    lessonCaptionSyncBtn() {}, lessonMedia: () => ({ currentTime: 0 }),
    lessonAssetUrl(v) { const u = new URL(v); if (!decodeURIComponent(u.pathname).includes('/o/pdf-annotator/lesson-')) throw new Error('Invalid lesson attachment.'); return u.href; },
    getOpenAiKey: () => key,
    aiGrounding: () => { calls.grounding++; return 'GROUNDING'; },
    fetch: async (url) => ({ ok: true, blob: async () => new Blob(['media']), text: async () => files[decodeURIComponent(new URL(url).pathname.split('/o/')[1])] || '' }),
    document: { createElement: () => ({ appendChild() {}, addEventListener() {}, classList: { toggle() {} } }) },
  };
  ctx.window = {
    LessonSummary: LS, AI_GEMINI_MODEL: 'gemini-3.8-flash',
    OfflineAudioContext: function () { return { decodeAudioData: async () => ({ length: 16000 * 300, numberOfChannels: 1, sampleRate: 16000, getChannelData: () => new Float32Array(16000 * 300) }) }; },
    askGeminiMedia: async (prompt, o) => {
      calls.gemini++;
      assert.equal(o.media[0].mimeType, 'audio/wav');
      assert.equal(o.json, true);
      return geminiReply ? geminiReply(prompt) : JSON.stringify({ segments: [{ start: '0:05', end: '0:09', text: 'Today we look at question one on heat.' }, { start: '1:00', end: '1:04', text: 'Now question two, the beaker.' }] });
    },
    askGemini: async (prompt, o) => {
      calls.summary++;
      assert.match(o.system, /GROUNDING/, 'grounded like every AI call');
      assert.match(prompt, /question one on heat/);
      ctx.window.aiLastCall = { engine: 'gemini', fellBack: true };
      return summaryReply || JSON.stringify({ title: 'Heat', summary: 'Heat moves from hot to cold.', points: ['Hot to cold'], moments: [{ time: '0:05', label: 'Q1 · heat', note: 'Ice gains heat.' }, { time: '4:20', label: 'Q2 · beaker' }] });
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  // The panel wiring at the end reaches for the page; the harness has none.
  vm.runInContext(glueSection().replace(/\(function recSumWire\(\) \{[\s\S]*?\}\)\(\);/, ''), ctx);
  return { ctx, ann, writes, calls, files, toasts };
}

test('ChatGPT refused → Gemini listens → the summary is filed on the RECORDING', async () => {
  const h = harness();
  const sum = await h.ctx.recSumRun(h.ann, {});
  assert.equal(h.calls.whisper, 1, 'ChatGPT was asked first');
  assert.ok(h.calls.gemini >= 2, 'then Gemini listened, piece by piece');
  assert.equal(h.calls.summary, 1);
  assert.equal(sum.source, 'gemini-audio');
  assert.equal(sum.moments.length, 2);
  const r = h.ann.lessonRecording;
  assert.match(r.summaryPath, /^pdf-annotator\/lesson-recsum-aLESSON1-[0-9a-z]+\.json$/, 'keyed to the recording, not the worksheet');
  assert.ok(r.summaryUrl && r.summaryAt);
  assert.match(r.captionsPath, /lesson-doc1-aLESSON1\.captions\.json$/, 'what was heard is saved as captions too');
  assert.equal(r.captionsLang, 'en');
  assert.equal(h.ctx.dirty, true);
  assert.equal(h.ctx.recSumJob, null, 'the lock is let go');
  // Read back through the one door.
  h.ctx.recSumCache = {};
  const again = await h.ctx.recSumLoad(h.ann);
  assert.equal(again.moments[1].l, 'Q2 · beaker');
});

test('captions already there: nothing is downloaded or heard again', async () => {
  const h = harness();
  h.ann.lessonRecording.captionsUrl = asset('lesson-doc1-aLESSON1.captions.json');
  h.ann.lessonRecording.captionsLang = 'en';
  h.ctx.lessonCaptionCache[h.ann.lessonRecording.captionsUrl] = [{ s: 5000, e: 9000, t: 'Today we look at question one on heat.' }];
  await h.ctx.recSumRun(h.ann, {});
  assert.equal(h.calls.whisper + h.calls.gemini, 0);
  assert.equal(h.calls.summary, 1);
});

test('ChatGPT working: Gemini is never asked to listen', async () => {
  const h = harness({ whisperFails: false, summaryReply: JSON.stringify({ summary: 'ok', moments: [{ time: '0:00', label: 'start' }] }) });
  // The summary call checks for the Gemini words; whisper's words go in instead.
  h.ctx.window.askGemini = async (prompt, o) => { h.calls.summary++; assert.match(prompt, /hello from whisper/); return JSON.stringify({ summary: 'ok', moments: [{ time: '0:00', label: 'start' }] }); };
  const sum = await h.ctx.recSumRun(h.ann, {});
  assert.equal(h.calls.gemini, 0);
  assert.equal(sum.source, 'whisper');
});

test('a failure is remembered for Try again, and the lock is let go', async () => {
  const h = harness({ geminiReply: () => { throw new Error('RESOURCE_EXHAUSTED'); } });
  await assert.rejects(h.ctx.recSumRun(h.ann, {}), /Gemini could not hear part 1/);
  assert.match(h.ctx.recSumFails.aLESSON1, /RESOURCE_EXHAUSTED/);
  assert.equal(h.ctx.recSumJob, null);
  assert.equal(h.ann.lessonRecording.summaryUrl, undefined, 'nothing half-written');
  assert.equal(h.ctx.recSumPlanFor('lesson', h.ann).run, false, 'never retried by itself');
  // Try again clears it.
  h.ctx.window.askGeminiMedia = async () => JSON.stringify({ segments: [{ start: '0:05', text: 'Today we look at question one on heat.' }] });
  await h.ctx.recSumRun(h.ann, {});
  assert.equal(h.ctx.recSumFails.aLESSON1, undefined);
});

test('only the teacher, never in practice, and the worksheet changing mid-run leaves it for recovery', async () => {
  const h = harness();
  h.ctx.lessonTeacher = () => false;
  await assert.rejects(h.ctx.recSumRun(h.ann, {}), /Only the teacher/);
  h.ctx.lessonTeacher = () => true;
  h.ctx.practiceMode = true;
  await assert.rejects(h.ctx.recSumRun(h.ann, {}), /practising/);
  h.ctx.practiceMode = false;
  // The teacher opens another worksheet while it is being written.
  const real = h.ctx.window.askGemini;
  h.ctx.window.askGemini = async (p, o) => { h.ctx.currentDocId = 'doc2'; h.ctx.annotations = []; return real(p, o); };
  await h.ctx.recSumRun(h.ann, {});
  const path = h.writes.find(w => /lesson-recsum-/.test(w));
  assert.ok(path, 'the summary is in Storage');
  // Back on the worksheet with a fresh copy of the recording (no summary on it).
  h.ctx.currentDocId = 'doc1';
  const fresh = JSON.parse(JSON.stringify(h.ann));
  delete fresh.lessonRecording.summaryUrl; delete fresh.lessonRecording.summaryPath;
  h.ctx.annotations = [fresh];
  const got = await h.ctx.recSumRecover(fresh);
  assert.ok(got && got.moments.length === 2, 'found again by its path');
  assert.ok(fresh.lessonRecording.summaryUrl, 'and attached by the teacher');
});

test('a live class video is a recording too; a YouTube pill is not', () => {
  const h = harness();
  const live = { id: 'aLIVE', type: 'video', url: asset('lesson-liveclass-job1.webm'), liveClassVideo: 'lc:job1', durationMs: 3600000 };
  assert.equal(h.ctx.recSumHost(live), live);
  assert.equal(h.ctx.recSumDuration(live), 3600000);
  assert.equal(h.ctx.recSumHost({ id: 'y', type: 'video', url: 'https://youtu.be/abcdefgh' }), null);
  assert.equal(h.ctx.recSumHost({ id: 'z', type: 'video', url: 'https://example.com/x.mp4', liveClassVideo: 'lc:1' }), null, 'only our own bucket');
});

/* ---- wiring in index.html ---- */
test('the hooks are where the recording lives', () => {
  assert.match(html, /if \(lessonContextOK\(job\) && typeof recSumAfterLesson === 'function'\) recSumAfterLesson\(job\);/, 'after a lesson is saved');
  assert.match(html, /if \(typeof recSumReplayOpen === 'function'\) recSumReplayOpen\(pb\);/, 'when a replay opens');
  assert.match(html, /if \(typeof recSumReplayClose === 'function'\) recSumReplayClose\(\);/, 'when it closes');
  assert.match(html, /if \(typeof recSumSweepSoon === 'function'\) recSumSweepSoon\(id\);/, 'when a worksheet opens');
  assert.match(html, /recSumPopAttach\(pop, a, vid\)/, 'in a live class video’s window');
  assert.match(html, /if \(typeof recSumRoleChanged === 'function'\) recSumRoleChanged\(\);/, 'and it stops with the account');
  assert.match(html, /#playlistBar, #recSumPanel'\)/, 'the panel stays live during a replay');
  assert.match(html, /<script src="lesson-summary\.js\?v=1\.236\.0"><\/script>/);
  assert.match(html, /window\.askGeminiMedia = async function askGeminiMedia\(/, 'Gemini can listen');
  const glue = glueSection();
  assert.match(glue, /aiGrounding\('teach'\)/);
  for (const fn of ['recSumRun', 'recSumSaveCaptions']) assert.ok(glue.includes('function ' + fn), fn);
  assert.match(glue, /if \(!lessonTeacher\(\)\) throw new Error\('Only the teacher can make a summary\.'\);/);
});

/* ---- the video page ---- */
test('the playlist carries the summary; older lists keep their hash', () => {
  const pure = VP.pure || VP;
  const lesson = { id: 'aL', type: 'video', page: 1, x: 1, y: 1, url: asset('lesson-d-aL.webm'), lessonRecording: { duration: 1000, summaryUrl: asset('lesson-recsum-aL-1.json') } };
  const it = pure.cleanItem(pure.itemFromAnnotation(lesson));
  assert.equal(it.summary, asset('lesson-recsum-aL-1.json'));
  const plain = JSON.parse(JSON.stringify(lesson)); delete plain.lessonRecording.summaryUrl;
  assert.equal('summary' in pure.cleanItem(pure.itemFromAnnotation(plain)), false, 'no field when there is none');
  assert.equal(pure.cleanItem({ ...it, summary: 'https://evil.example/x.json' }).summary, undefined, 'only our bucket');
  const live = { id: 'aV', type: 'video', page: 1, x: 1, y: 1, url: asset('lesson-liveclass-j.webm'), liveClassVideo: 'lc:j',
    summaryUrl: asset('lesson-recsum-aV-2.json'), captionsUrl: asset('lesson-d-aV.captions.json'), captionsLang: 'en' };
  const lit = pure.cleanItem(pure.itemFromAnnotation(live));
  assert.equal(lit.kind, 'file');
  assert.equal(lit.summary, asset('lesson-recsum-aV-2.json'));
  assert.equal(lit.captions, asset('lesson-d-aV.captions.json'));
  assert.deepEqual(pure.cleanItem(lit), lit, 'idempotent');
});

test('videos.html shows it under the player and a tap seeks the video', () => {
  assert.match(videos, /<script src="lesson-summary\.js\?v=1\.236\.0"><\/script>/);
  assert.match(videos, /id="vpSum"/);
  assert.match(videos, /showSummary\(it, i, el\);/);
  assert.match(videos, /el\.currentTime = LS\.pure\.seekSeconds\(t\)/);
  assert.match(videos, /function clearStage\(\) \{[\s\S]*?hideSummary\(\);/);
});
