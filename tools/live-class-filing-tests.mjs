// 📮 Live class filing and ✅ worksheet done (v1.230.0): the pure rules and the glue's wiring.
//
// Zhi Kai, 7 Dec 2026: "i accidentally started the video on another worksheet the system should
// know the live lesson is for which class and auto upload on the relevant slot in /online … make
// sure the answer key is also synced and answer key should be most updated version in pdf and not
// open answer key app", "why the answer key and video not uploaded yet the lesson is over", and
// "do not move on to the next worksheet until all questions in the previous worksheet has been
// completed or when i manually indicated so".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../live-class-filing.js').pure;
const W = require('../worksheet-done.js').pure;
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sg = (s) => Date.parse(s + '+08:00');
const section = (from, to) => {
  const i = html.indexOf(from);
  const j = html.indexOf(to, i + 1);
  assert.ok(i >= 0 && j > i, 'section ' + from);
  return html.slice(i, j);
};

// The two Monday evening classes of the screenshot.
const COURSES = {
  m5: { id: 'm5', title: 'P6 Mathematics', level: 'P6', subject: 'math', day: 'Monday', slot: 1,
    worksheetIds: ['mathCover', 'mathWs1', 'mathWs2'], currentIndex: 1, clockAt: sg('2026-12-01T12:00:00') },
  s7: { id: 's7', title: 'P6 Science', level: 'P6', subject: 'science', day: 'Monday', slot: 2,
    worksheetIds: ['sciWs1', 'sciWs2', 'sciWs3', 'sciWs4', 'sciWs5'], currentIndex: 3, clockAt: sg('2026-12-01T12:00:00') },
  old: { id: 'old', title: 'P5 Science (last term)', day: 'Monday', slot: 2, archived: true, worksheetIds: ['x1'], currentIndex: 0 }
};

test('a lesson time is read off the slot id', () => {
  assert.deepEqual(L.slotParts('MON-3'), { day: 'Monday', slot: 2 });
  assert.deepEqual(L.slotParts('sat-1'), { day: 'Saturday', slot: 0 });
  assert.equal(L.slotParts('MON-4'), null);
  assert.equal(L.slotParts(''), null);
  assert.deepEqual(L.labelHints('Mon 7:00pm · P6 Science'), { level: 'P6', subject: 'science' });
  assert.deepEqual(L.labelHints('Sat 9am · Sec 2 Maths'), { level: 'S2', subject: 'math' });
  assert.deepEqual(L.labelHints('Mon 5pm'), { level: '', subject: '' });
});

test('the class lists of a lesson time: archived ones never, the label picks when two share it', () => {
  assert.deepEqual(L.coursesFor(COURSES, 'MON-3', '').map((c) => c.id), ['s7']);
  assert.deepEqual(L.coursesFor(COURSES, 'MON-2', '').map((c) => c.id), ['m5']);
  assert.deepEqual(L.coursesFor(COURSES, 'TUE-1', ''), []);
  const shared = { ...COURSES, p5: { id: 'p5', level: 'P5', subject: 'science', day: 'Monday', slot: 2, worksheetIds: ['p5a'], currentIndex: 0 } };
  assert.deepEqual(L.coursesFor(shared, 'MON-3', 'Mon 7pm · P6 Science').map((c) => c.id), ['s7']);
  assert.deepEqual(L.coursesFor(shared, 'MON-3', 'Mon 7pm').map((c) => c.id).sort(), ['p5', 's7'], 'no hint: both');
});

test('📮 the screenshot: the 7pm Science video started on the 5pm Maths worksheet goes to Science', () => {
  const p = L.plan({ courses: COURSES, slotId: 'MON-3', slotLabel: 'Mon 7:00pm · P6 Science', startedAt: sg('2026-12-07T19:02:00'),
    openDocs: ['mathCover'] });
  assert.equal(p.why, 'class-current');
  assert.deepEqual(p.courses, ['s7']);
  assert.deepEqual(p.docs, ['sciWs4'], 'the worksheet the Science class is on');
  assert.deepEqual(p.dropped, ['mathCover'], 'and taken off the Maths worksheet');
});

test('worksheets of the class that were on the screen are what was taught', () => {
  const p = L.plan({ courses: COURSES, slotId: 'MON-3', startedAt: sg('2026-12-07T19:02:00'),
    openDocs: [{ id: 'mathCover' }, { id: 'sciWs4' }, { id: 'sciWs5' }, 'sciWs4'] });
  assert.equal(p.why, 'taught');
  assert.deepEqual(p.docs, ['sciWs4', 'sciWs5']);
  assert.deepEqual(p.dropped, ['mathCover']);
});

test('no class list for the lesson time, or no lesson time: the worksheets on the screen, as before', () => {
  assert.deepEqual(L.plan({ courses: COURSES, slotId: 'TUE-1', openDocs: ['a', 'b'] }), { courses: [], docs: ['a', 'b'], dropped: [], why: 'no-class' });
  assert.deepEqual(L.plan({ courses: COURSES, slotId: '', openDocs: ['a', '../x'] }), { courses: [], docs: ['a'], dropped: [], why: 'no-slot' });
});

test('the class\'s worksheet at the start, through the lesson clock', () => {
  const clock = { courseNow: (c, t) => (t > sg('2026-12-07T19:00:00') ? { ...c, currentIndex: c.currentIndex + 1 } : c) };
  assert.equal(L.courseDocAt(COURSES.s7, sg('2026-12-07T19:02:00'), clock), 'sciWs5');
  assert.equal(L.courseDocAt(COURSES.s7, sg('2026-12-07T19:02:00')), 'sciWs4', 'no clock: the stored place');
  assert.equal(L.courseDocAt({ ...COURSES.s7, currentIndex: -1 }, 0), 'sciWs1', 'not started: worksheet 1');
  assert.equal(L.courseDocAt({ ...COURSES.s7, currentIndex: 99 }, 0), 'sciWs5', 'past the end: the last');
  assert.equal(L.courseDocAt({ worksheetIds: [] }, 0), '');
});

test('the pill on each worksheet: add, update, remove, nothing', () => {
  const pill = { id: 'p', type: 'video', liveClassVideo: 'lc:job1', url: 'https://v/1', durationMs: 5000 };
  assert.equal(L.pillAction([], 'job1', 'https://v/1', true, 5000), 'add');
  assert.equal(L.pillAction([pill], 'job1', 'https://v/1', true, 5000), '');
  assert.equal(L.pillAction([pill], 'job1', 'https://v/2', true, 5000), 'update');
  assert.equal(L.pillAction([pill], 'job1', 'https://v/1', true, 6000), 'update', 'the length came later');
  assert.equal(L.pillAction([pill], 'job1', '', false), 'remove');
  assert.equal(L.pillAction([], 'job1', '', false), '');
  assert.equal(L.pillAction([pill], '../x', '', false), '', 'never on a made-up id');
  assert.deepEqual(L.withoutPill([pill, { id: 'q', type: 'pen' }], 'job1'), [{ id: 'q', type: 'pen' }]);
  assert.equal(L.mark('job1'), 'lc:job1');
});

test('the day of the class and the records the sweep files again', () => {
  assert.equal(L.classDay(new Date(2026, 11, 7, 19).getTime()), '2026-12-07');
  assert.equal(L.classDay(0), '');
  const now = sg('2026-12-07T21:30:00');
  const rec = { slot: 'MON-3', startedAt: sg('2026-12-07T19:00:00'), endedAt: sg('2026-12-07T20:45:00'), videos: { job1: { url: 'https://v/1', docs: ['mathCover'] } } };
  assert.ok(L.needsFiling(rec, now), 'ended and never filed');
  assert.ok(!L.needsFiling({ ...rec, demo: true }, now), 'never a demo');
  assert.ok(!L.needsFiling({ ...rec, slot: '' }, now), 'no lesson time: nothing to decide');
  assert.ok(!L.needsFiling({ ...rec, endedAt: 0 }, sg('2026-12-07T20:00:00')), 'still on');
  assert.ok(L.needsFiling({ ...rec, endedAt: 0 }, sg('2026-12-07T22:30:00')), 'never ended (a closed tab) but long over');
  assert.ok(!L.needsFiling(rec, sg('2026-12-30T12:00:00')), 'too old');
  const filed = { ...rec, filed: L.filedRecord({ why: 'class-current', courses: ['s7'], docs: ['sciWs4'] }, { sciWs4: 'filed:2026-12-07' }, now, ['job1']) };
  assert.ok(!L.needsFiling(filed, now), 'filed');
  assert.ok(L.needsFiling({ ...filed, videos: { ...rec.videos, job2: { url: 'https://v/2' } } }, now), 'a recording that arrived later is filed again');
  assert.deepEqual(L.openDocsOf({ job2: { url: 'u', docs: [{ id: 'b' }, 'a'] }, job1: { url: 'u', docs: ['a', 'c'] }, job3: { docs: ['z'] } }), ['a', 'c', 'b']);
  assert.deepEqual(L.videoIds({ b: { url: 'x' }, a: { url: 'y' }, c: {} }), ['a', 'b']);
});

test('✅ a worksheet is done when the teacher\'s answers cover every page with questions and no page is ★', () => {
  const pen = (page) => ({ id: 'p' + page, type: 'pen', page });
  assert.equal(W.check({ pageCount: 3, anns: [pen(1), pen(2), pen(3)] }).done, true);
  const half = W.check({ pageCount: 3, anns: [pen(1), pen(2)] });
  assert.equal(half.done, false);
  assert.deepEqual(half.missing, [3]);
  assert.equal(W.sayWhy(half), 'page 3 still to be answered');
  assert.equal(W.check({ pageCount: 3, anns: [pen(2), pen(3)], questionPages: [2, 3] }).done, true, 'a cover page with no questions does not count');
  const starred = W.check({ pageCount: 2, anns: [pen(1), pen(2)], starPages: [2] });
  assert.equal(starred.why, 'starred', 'a ★ page holds it back');
  assert.equal(W.check({ pageCount: 2, anns: [] }).why, 'nothing-written');
  assert.equal(W.check({ pageCount: 0, anns: [pen(1)] }).why, 'no-pages');
});

test('✅ what counts as the teacher\'s answer', () => {
  assert.ok(W.isAnswerMark({ type: 'pen', page: 1 }));
  assert.ok(W.isAnswerMark({ type: 'text', page: 1, text: '42' }));
  assert.ok(W.isAnswerMark({ type: 'ainote', page: 2 }));
  assert.ok(!W.isAnswerMark({ type: 'text', page: 1, text: '  ' }), 'an empty box');
  assert.ok(!W.isAnswerMark({ type: 'video', page: 1, url: 'x' }), 'a lesson video');
  assert.ok(!W.isAnswerMark({ type: 'highlight', page: 1 }), 'a highlighted question');
  assert.ok(!W.isAnswerMark({ type: 'image', page: 1, bq: { blocks: [1] } }), 'a bank question put on the page');
  assert.ok(!W.isAnswerMark({ type: 'image', page: 1, lapp: { html: 'x' } }), 'a living app');
  assert.ok(!W.isAnswerMark({ type: 'text', page: 1, text: 'Q', lq: 'q1' }), 'a living question');
  assert.ok(!W.isAnswerMark({ type: 'pen', page: 0 }));
  assert.deepEqual(W.questionPagesOf([{ page: 3 }, { page: 2 }, { page: 3 }, { page: 9 }], 4), [2, 3]);
});

test('✅ which classes are on the worksheet, and what to write', () => {
  const isDone = (c, id) => !!(c.doneDocs && c.doneDocs[id]);
  const on = W.classesOn(COURSES, 'sciWs4', isDone);
  assert.deepEqual(on.map((c) => [c.id, c.at, c.marked]), [['s7', 3, false]]);
  assert.deepEqual(W.classesOn(COURSES, 'sciWs3', isDone), [], 'not the worksheet the class is on');
  assert.deepEqual(W.classesOn({ a: { ...COURSES.s7, currentIndex: -1 } }, 'sciWs1', isDone), [], 'a class not started');
  assert.deepEqual(W.classesOn(COURSES, 'x1', isDone), [], 'an archived class');
  assert.equal(W.classesOn({ s7: { ...COURSES.s7, doneDocs: { sciWs4: 1 } } }, 'sciWs4', isDone)[0].marked, true);
  assert.equal(W.writeFor({ done: true }, false), 'mark');
  assert.equal(W.writeFor({ done: true }, true), '');
  assert.equal(W.writeFor({ done: false }, true), 'unmark');
  assert.equal(W.writeFor({ done: false }, false), '');
});

test('the glue: filing by class, a key for a worksheet not on the screen, the sweep, and the done mark', () => {
  assert.match(html, /<script src="live-class-filing\.js\?v=1\.\d+\.\d+"><\/script>/);
  assert.match(html, /<script src="worksheet-done\.js\?v=1\.\d+\.\d+"><\/script>/);
  const glue = section('📮 Live class filing — glue', 'End live class filing glue');
  for (const must of ['onlineCoursesRaw', 'LessonClock', 'liveClassAttachVideo(', 'liveClassDetachVideo(', "akoPublish('class', { classDay: day })",
    'akoPublishDoc(', 'L.filedRecord(', 'manualDays', 'buildAnnotatedPdf(false', 'src: { bytes:', 'd.ownerUid', 'lessonBusy()', 'faFlush()'])
    assert.ok(glue.includes(must), must);
  assert.ok(!/innerHTML/.test(glue));
  assert.ok(!/printQrUrl\(\)/.test(glue), 'the quiet QR, never the toasting one');
  // The recording is filed by its class before the old rule is used.
  const saved = section('async function liveClassRecSaved(', 'async function liveClassRecordings(');
  assert.ok(saved.indexOf('liveClassFile(job.epoch') > 0 && saved.indexOf('liveClassFile(job.epoch') < saved.indexOf('for (var k = 0; k < job.docs.length'), 'class first');
  assert.match(section('async function liveClassSaveSession(', 'function liveClassPhotoRef('), /endedAt\) > 0 && !session\.demo[\s\S]{0,80}liveClassFileSoon\(epoch\)/);
  assert.match(section('function liveClassRoleChanged(', 'var liveClassAuthKnown'), /liveClassFileSweepSoon\(\)/);
  // buildAnnotatedPdf builds from the given worksheet, not the screen.
  const build = section('async function buildAnnotatedPdf(', 'async function downloadAnnotated(');
  assert.match(build, /PDFDocument\.load\(srcBytes\)/);
  assert.equal((build.match(/srcPages\[a\.page - 1\]/g) || []).length, 2);
  assert.ok(!/[^.\w]pages\[a\.page - 1\]/.test(build), 'never the open worksheet\'s pages');
  // The done mark.
  const done = section('✅ Worksheet done — glue', 'End worksheet done glue');
  for (const must of ['onlineTeacherHere()', 'practiceMode', 'LessonClock.isDone', 'doneDocs', 'FieldValue.serverTimestamp()', 'onlineFieldDelete()', 'starredPages()'])
    assert.ok(done.includes(must), must);
  assert.equal((html.match(/if \(typeof wsDoneAfterSave === 'function'\) wsDoneAfterSave\(\);/g) || []).length, 3, 'both saves and a ★');
});

test('the clock in this page is the one that waits for a finished worksheet', () => {
  assert.match(html, /function doneFrom\(course, id\)/);
  assert.match(html, /isDone: isDone, doneFrom: doneFrom/);
  const m = html.match(/var APP_VERSION = 'v1\.(\d+)\.\d+'/);
  assert.ok(m && +m[1] >= 228, 'APP_VERSION is v1.230.0 or later');
});

// 📄 v1.231.0 — Zhi Kai, 7 Dec 2026: "Why the answer key is not exported as pdf and uploaded at the
// correct place on /online. Every lesson should export a new, more complete pdf until the whole
// paper is completed. Then move on to the next worksheet."
const realClock = (() => {
  const from = html.indexOf('var LessonClock = (function () {');
  const end = '  return self.PolymathLessonClock;\n})();';
  const to = html.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'the inline lesson clock');
  // eslint-disable-next-line no-new-func
  return new Function(html.slice(from, to + end.length) + '\nreturn LessonClock;')();
})();
// Today's two classes: Maths at 5pm on its Fractions worksheet, Science at 7pm on Energy.
const TODAY = {
  m5: { id: 'm5', level: 'P6', subject: 'math', day: 'Monday', slot: 1, worksheetIds: ['fractions', 'ratio'],
    currentIndex: 0, clockAt: sg('2026-12-07T09:00:00') },
  s7: { id: 's7', level: 'P6', subject: 'science', day: 'Monday', slot: 2, worksheetIds: ['energyWs1', 'energyWs2', 'light'],
    currentIndex: 1, clockAt: sg('2026-12-07T09:00:00') },
  sat: { id: 'sat', level: 'P5', subject: 'science', day: 'Saturday', slot: 0, worksheetIds: ['heat'],
    currentIndex: 0, clockAt: sg('2026-11-01T09:00:00') },
  gone: { id: 'gone', day: 'Monday', slot: 1, archived: true, worksheetIds: ['old'], currentIndex: 0 }
};

test('📄 every lesson that is over gets its worksheet\'s answer key on its own day, newest first', () => {
  const now = sg('2026-12-07T22:30:00');
  const all = L.lessonKeyPlan(TODAY, realClock, now, null);
  const tonight = all.filter((x) => x.day === '2026-12-07');
  assert.deepEqual(tonight.map((x) => x.docId), ['energyWs2', 'fractions'], 'both of tonight\'s lessons, 7pm first');
  assert.ok(all.some((x) => x.docId === 'heat' && x.day === '2026-12-05'), 'Saturday\'s lesson too');
  assert.ok(!all.some((x) => x.docId === 'old'), 'never an archived class');
  // A lesson still running gets nothing yet.
  const during = L.lessonKeyPlan(TODAY, realClock, sg('2026-12-07T20:00:00'), null).filter((x) => x.day === '2026-12-07');
  assert.deepEqual(during.map((x) => x.docId), ['fractions'], 'the 7pm lesson is not over at 8pm');
});

test('📄 a worksheet that already has tonight\'s key (or a later one) is left alone; an older key is not enough', () => {
  const now = sg('2026-12-07T22:30:00');
  const plan = L.lessonKeyPlan(TODAY, realClock, now, {
    fractions: ['2026-11-30'],                   // last week's key: tonight needs a newer one
    energyWs2: ['2026-12-07'],                   // the live class filed it already
    heat: ['2026-12-05']
  }).filter((x) => x.day === '2026-12-07');
  assert.deepEqual(plan.map((x) => x.docId), ['fractions']);
  // A key filed on a later day is already more complete: an older lesson never gets one after it.
  const later = L.lessonKeyPlan(TODAY, realClock, now, { fractions: ['2026-12-08'], energyWs2: [], heat: [] });
  assert.ok(!later.some((x) => x.docId === 'fractions'));
  assert.ok(L.lessonKeyPlan(TODAY, realClock, now, { fractions: [], energyWs2: [], heat: [] }).length <= L.LESSON_KEYS_MAX);
  assert.deepEqual(L.lessonKeyPlan(TODAY, null, now, null), [], 'no clock: nothing');
});

test('📄 the worksheet the class was on at the start of each lesson: a finished one moves the class on', () => {
  // Fractions finished during tonight's lesson: tonight's key is still Fractions; next week's is Ratio.
  const done = { ...TODAY, m5: { ...TODAY.m5, doneDocs: { fractions: sg('2026-12-07T18:00:00') } } };
  const tonight = L.lessonKeyPlan(done, realClock, sg('2026-12-07T22:30:00'), null).filter((x) => x.courseId === 'm5');
  assert.equal(tonight[0].docId, 'fractions');
  const nextWeek = L.lessonKeyPlan(done, realClock, sg('2026-12-14T19:00:00'), null).filter((x) => x.courseId === 'm5');
  assert.equal(nextWeek[0].docId, 'ratio');
  assert.equal(nextWeek[0].day, '2026-12-14');
  // Not finished: next week's lesson is Fractions again, on its own day, so the key gets more complete.
  const again = L.lessonKeyPlan(TODAY, realClock, sg('2026-12-14T19:00:00'), { fractions: ['2026-12-07'] }).filter((x) => x.courseId === 'm5');
  assert.deepEqual(again.map((x) => [x.docId, x.day]), [['fractions', '2026-12-14']]);
});

test('📄 writing on a class\'s worksheet on its lesson day files today\'s key, live class or not', () => {
  assert.equal(L.taughtToday(TODAY, 'fractions', realClock, sg('2026-12-07T17:30:00')), '2026-12-07');
  assert.equal(L.taughtToday(TODAY, 'fractions', realClock, sg('2026-12-07T16:10:00')), '2026-12-07', 'an hour before counts');
  assert.equal(L.taughtToday(TODAY, 'fractions', realClock, sg('2026-12-07T15:30:00')), '', 'not that early');
  assert.equal(L.taughtToday(TODAY, 'ratio', realClock, sg('2026-12-07T17:30:00')), '', 'not the worksheet the class is on');
  assert.equal(L.taughtToday(TODAY, 'heat', realClock, sg('2026-12-07T17:30:00')), '', 'not that class\'s day');
  assert.equal(L.taughtToday(TODAY, 'bad id!', realClock, sg('2026-12-07T17:30:00')), '');
});

test('📄 the glue: every lesson\'s key on a visit and every ten minutes, never a blank worksheet, today\'s save files today', () => {
  const g = section('📄 EVERY LESSON LEAVES AN ANSWER KEY', 'End live class filing glue');
  assert.match(g, /lessonKeyPlan\(onlineCoursesRaw, LessonClock, now, null\)/);
  assert.match(g, /lessonKeyPlan\(onlineCoursesRaw, LessonClock, now, keyDays\)/);
  assert.match(g, /lcfKeyFor\(t\.docId, t\.day\)/, 'the same builder as a live class (the open worksheet, or headless)');
  assert.match(g, /lcfChain\.then\(lessonKeysNow\)/, 'one at a time with the live class filing');
  assert.match(g, /setInterval\([\s\S]*10 \* 60 \* 1000\)/);
  assert.match(g, /lessonBusy\(\)/);
  assert.match(html, /return lessonKeysSweep\(\);/, 'after the live classes are filed');
  assert.match(html, /if \(!anns\.length\) return 'skip:blank';/);
  assert.match(html, /classToday: typeof lcfClassToday === 'function' \? lcfClassToday\(currentDocId\) : ''/);
});

// ⏳ v1.256.0 — Zhi Kai, 16 Dec 2026: "If a video recording is less than half an hour, the system
// should not automatically upload it. If it's between half an hour and one hour, upload it but
// don't show it to students. I will need to click approve at the slash online system for it to be sent."
const MIN = 60 * 1000;

test('⏳ a recording\'s length decides: under 30 min kept back, 30 to 60 min waits for approval, longer goes out', () => {
  assert.equal(L.releaseFor(29 * MIN + 59000), 'skip');
  assert.equal(L.releaseFor(30 * MIN), 'approve', 'half an hour exactly waits for approval');
  assert.equal(L.releaseFor(45 * MIN), 'approve');
  assert.equal(L.releaseFor(60 * MIN), 'approve', 'one hour exactly waits for approval');
  assert.equal(L.releaseFor(60 * MIN + 1000), 'auto');
  assert.equal(L.releaseFor(90 * MIN), 'auto');
  for (const unknown of [0, -5, NaN, undefined, null, 'x', Infinity]) {
    assert.equal(L.releaseFor(unknown), 'approve', 'an unknown length never reaches the class unchecked: ' + unknown);
  }
  assert.equal(L.videoRelease({ url: 'u' }), 'auto', 'a video saved before v1.256.0 stays as it was');
  assert.equal(L.videoRelease({ url: 'u', release: 'skip' }), 'skip');
  assert.equal(L.videoRelease({ url: 'u', release: 'nonsense' }), 'auto');
  assert.equal(L.videoRelease(null), 'auto');
});

test('⏳ a short recording is never filed, and never makes the class look unfiled', () => {
  const videos = { a: { url: 'https://v/a', release: 'skip' }, b: { url: 'https://v/b', release: 'approve' }, c: { url: 'https://v/c' } };
  assert.deepEqual(L.fileableIds(videos), ['b', 'c']);
  const now = sg('2026-12-07T21:30:00');
  const rec = { slot: 'MON-3', startedAt: sg('2026-12-07T19:00:00'), endedAt: sg('2026-12-07T20:45:00'), videos: { a: videos.a } };
  const filed = (ids) => ({ v: 1, at: 1, docs: ['ws1'], videos: ids });
  // Only a short one: nothing to file, ever.
  assert.equal(L.needsFiling({ ...rec, filed: filed([]) }, now), false);
  // A 45 minute one not yet filed still is.
  assert.equal(L.needsFiling({ ...rec, videos, filed: filed([]) }, now), true);
  assert.equal(L.needsFiling({ ...rec, videos, filed: filed(['b', 'c']) }, now), false);
});

test('⏳ a held pill stays hidden until its own job is approved on that worksheet', () => {
  const held = { type: 'video', url: 'https://v/b', liveClassVideo: 'lc:job_1', liveClassHold: 'approve' };
  const plain = { type: 'video', url: 'https://v/c', liveClassVideo: 'lc:job_2' };
  const ink = { type: 'pen' };
  assert.equal(L.jobOf(held), 'job_1');
  assert.equal(L.jobOf({ liveClassVideo: 'nope' }), '');
  assert.equal(L.isHeld(held, {}), true);
  assert.equal(L.isHeld(held, null), true);
  assert.equal(L.isHeld(held, { job_2: { at: 1 } }), true, 'another video\'s approval does not count');
  assert.equal(L.isHeld(held, { job_1: { at: 1, by: 'zk' } }), false);
  assert.equal(L.isHeld(plain, {}), false, 'a video without the hold is untouched');
  assert.equal(L.isHeld(ink, {}), false);
  assert.deepEqual(L.withoutHeld([ink, held, plain], {}), [ink, plain]);
  assert.deepEqual(L.withoutHeld([ink, held, plain], { job_1: { at: 1 } }), [ink, held, plain]);
});

test('⏳ the approval request Polymath Online lists is plain, checked data', () => {
  const req = L.approvalRequest('job_1', { url: 'https://v/b', durationMs: 42 * MIN + 0.5, startedAt: 5 },
    ['ws1', 'bad id!', 'ws2'], { slotLabel: 'Sat 10:00am · P6 Math', epoch: 7 }, 99);
  assert.deepEqual(req, { v: 1, job: 'job_1', url: 'https://v/b', durationMs: 42 * MIN, startedAt: 5,
    slotLabel: 'Sat 10:00am · P6 Math', epoch: 7, docs: ['ws1', 'ws2'], parts: 1, at: 99 });
  assert.equal(L.approvalRequest('bad job!', { url: 'u' }, [], {}, 1), null);
  assert.equal(L.approvalRequest('job_1', { url: '' }, [], {}, 1), null);
  assert.match(L.releaseWords({ release: 'skip' }), /not sent to students/);
  assert.match(L.releaseWords({ release: 'approve' }), /Approve in Polymath Online/);
  assert.match(L.releaseWords({ release: 'approve', approvedAt: 5 }), /approved/);
  assert.equal(L.releaseWords({}), '');
});

test('⏳ the glue: decided when saved, held pills hidden from students everywhere they show', () => {
  assert.match(html, /video\.release = window\.LiveClassFiling\.pure\.releaseFor\(job\.durationMs\)/);
  assert.match(html, /if \(video\.release === 'skip'\) return false;/, 'never attached to a worksheet');
  assert.match(html, /liveClassHold = 'approve'/);
  assert.match(html, /var LCA_COLLECTION = 'liveClassApprovals';/);
  assert.match(html, /had\.state === 'approved'/, 'an approved request never goes back to waiting');
  const g = section('/* ⏳ v1.256.0 — live class videos held', 'function lcaShown');
  assert.match(g, /lcaHeld\(a\) && !\(typeof wheelTeacher === 'function' && wheelTeacher\(\)\)/, 'the teacher alone sees a held pill');
  assert.match(html, /if \(lcaHiddenHere\(a\)\) return g;/, 'not drawn on the worksheet');
  assert.match(html, /lcaHiddenHere\(a\)\) return;   \/\/ ⏳ waiting for approval/, 'not in the in-app video list');
  assert.match(html, /if \(lcaHeld\(a, opts\.approved\)\) return;/, 'not printed on the answer key');
  assert.match(html, /anns = lcaShown\(anns, d\.liveClassApproved/, 'not on a headless answer key');
  assert.match(html, /buildPlaylist\(lcaShown\(anns\)/, 'not on the hosted video list');
  assert.match(html, /lcaReadDoc\(d\);/, 'the approvals are read with the worksheet');
  assert.match(html, /if \(lcaApprovedChanged && !kwGuessActive && !editingId\) \{ lcaApprovedChanged = false; renderAllOverlays\(\); \}/,
    'an approval alone redraws the open worksheet');
});

// ---- 🧩 v1.265.0: a lesson whose recording split is joined into ONE video ----
// Zhi Kai, 19 Dec 2026: "today's P5 Science recording split into two because the internet
// connection was bad. The parts are 59:24 and 49:58, and both have been approved for students.
// The system should be smart enough to combine split recordings and post them as one" — "make sure
// this applies automatically to all future split lesson recordings too … Keep the existing
// approval workflow."
const JNOW = sg('2026-12-19T02:00:00');
const part = (epoch, startedAt, mins, extra = {}) => {
  const id = 'e' + epoch + 'p' + startedAt.toString(36);
  return [id, { id, url: 'https://firebasestorage.googleapis.com/v0/b/x/o/' + id, path: 'pdf-annotator/lesson-liveclass-' + id + '.webm',
    durationMs: mins * MIN, startedAt, endedAt: startedAt + mins * MIN, type: 'video/webm;codecs=vp8,opus', docs: ['p5Ws7'],
    release: L.releaseFor(mins * MIN), ...extra }];
};
const record = (epoch, slot, videos, extra = {}) => ({ epoch, slot, slotLabel: 'Fri 7:00pm · P5 Science', startedAt: epoch, videos: Object.fromEntries(videos), ...extra });
const T0 = sg('2026-12-18T19:00:00');
const A = part(T0, T0 + 30000, 59.4);                       // 59:24
const B = part(T0, T0 + 61 * MIN, 49 + 58 / 60);            // 49:58, after the connection came back

test('🧩 today\'s P5 Science: two parts of one lesson are one join, in order', () => {
  const groups = L.joinGroups([record(T0, 'FRI-3', [B, A])], JNOW);
  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.deepEqual(g.parts.map((p) => p.id), [A[0], B[0]], 'the first part first');
  assert.equal(g.id, 'j' + A[0] + 'n2');
  assert.equal(g.host, T0);
  assert.equal(g.ext, 'webm');
  assert.equal(g.contentType, 'video/webm;codecs=vp8,opus');
  assert.equal(Math.round(g.durationMs / 1000), 59 * 60 + 24 + 49 * 60 + 58);
  assert.deepEqual(g.docs, ['p5Ws7']);
  assert.equal(g.done, false);
  // The whole lesson is 1 h 49 min: sent like any lesson over an hour. Both parts were approved anyway.
  assert.deepEqual(L.joinRelease(g, { [A[0]]: { state: 'approved', approvedAt: 5 }, [B[0]]: { state: 'approved', approvedAt: 6 } }), { release: 'auto', approvedAt: 0 });
});

test('🧩 parts in two records of the same lesson time and day (the class was opened again) are one lesson', () => {
  const T1 = T0 + 62 * MIN;
  const B2 = part(T1, T1 + 20000, 45);
  const groups = L.joinGroups([record(T1, 'FRI-3', [B2]), record(T0, 'FRI-3', [A])], JNOW);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].parts.map((p) => [p.id, p.epoch]), [[A[0], T0], [B2[0], T1]]);
  assert.equal(groups[0].host, T0, 'the joined video lives with the first part');
});

test('🧩 what is NOT joined: one recording, another lesson, another day, a blip, far apart, a demo, mixed kinds', () => {
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A])], JNOW), [], 'one recording is just a recording');
  const other = part(T0 + 1, T0 + 70 * MIN, 50);
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A]), record(T0 + 1, 'FRI-2', [other])], JNOW), [], 'another lesson time');
  const nextWeek = part(T0 + 7 * 86400000, T0 + 7 * 86400000 + 1000, 50);
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A]), record(T0 + 7 * 86400000, 'FRI-3', [nextWeek])], JNOW + 7 * 86400000), [], 'another day');
  const blip = part(T0, T0 + 60 * MIN, 1.5);
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, blip])], JNOW), [], 'a reconnect that recorded seconds is left out');
  const three = L.joinGroups([record(T0, 'FRI-3', [A, blip, B])], JNOW);
  assert.deepEqual(three[0].parts.map((p) => p.id), [A[0], B[0]], 'and the real parts still join around it');
  const late = part(T0, T0 + 60 * MIN + L.JOIN.maxGapMs + MIN, 40);
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, late])], JNOW), [], 'hours apart is not one lesson');
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, B], { demo: true })], JNOW), [], 'never a demo');
  assert.deepEqual(L.joinGroups([record(T0, '', [A, B])], JNOW), [], 'never without a lesson time');
  const safari = part(T0, T0 + 61 * MIN, 50);
  safari[1].path = safari[1].path.replace('.webm', '.mp4');
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, safari])], JNOW), [], 'a Chrome part and a Safari part cannot be one file');
  const foreign = part(T0, T0 + 61 * MIN, 50);
  foreign[1].path = 'pdf-annotator/lesson-liveclass-someoneElse.webm';
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, foreign])], JNOW), [], 'only a file named after the recording itself');
  assert.deepEqual(L.joinGroups([record(T0, 'FRI-3', [A, B])], T0 + (L.SWEEP_DAYS + 1) * 86400000), [], 'not looked at after the sweep window');
});

test('🧩 joined once: done; a third part later makes a new join that replaces the first', () => {
  const g = L.joinGroups([record(T0, 'FRI-3', [A, B])], JNOW)[0];
  const v = L.joinedVideo(g, { url: 'https://firebasestorage.googleapis.com/v0/b/x/o/j', path: 'pdf-annotator/lesson-liveclass-' + g.id + '.webm', bytes: 9, durationMs: g.durationMs + 800 }, { release: 'auto', approvedAt: 0 }, 77);
  assert.deepEqual(v.joinOf, [A[0], B[0]]);
  assert.equal(v.release, 'auto');
  assert.equal(v.durationMs, g.durationMs + 800, 'ffmpeg\'s clock when it is close to the parts\' sum');
  assert.equal(L.joinedVideo(g, { url: 'https://x/y', durationMs: 5 }, null, 1).durationMs, g.durationMs, 'the sum when it is not');
  assert.equal(L.joinedVideo(g, { url: 'javascript:alert(1)' }, null, 1), null);
  assert.ok(L.isJoin(v));
  const joinedA = [A[0], { ...A[1], joinedInto: g.id }], joinedB = [B[0], { ...B[1], joinedInto: g.id }];
  const after = L.joinGroups([record(T0, 'FRI-3', [joinedA, joinedB, [g.id, v]])], JNOW);
  assert.equal(after.length, 1);
  assert.equal(after[0].done, true, 'nothing more to do');
  // The connection dropped once more: part 3.
  const C = part(T0, T0 + 112 * MIN, 8);
  const again = L.joinGroups([record(T0, 'FRI-3', [joinedA, joinedB, [g.id, v], C])], JNOW)[0];
  assert.equal(again.id, 'j' + A[0] + 'n3');
  assert.equal(again.done, false);
  assert.deepEqual(again.parts.map((p) => p.id), [A[0], B[0], C[0]], 'always joined from the original recordings');
  assert.deepEqual(again.older, [{ id: g.id, epoch: T0 }], 'the two-part join is replaced');
  // Filing: a part (or an older join) is never on a worksheet on its own.
  const vids = Object.fromEntries([joinedA, joinedB, [g.id, v]]);
  assert.deepEqual(L.fileableIds(vids), [g.id]);
  assert.match(L.releaseWords(joinedA[1]), /joined into one video/);
  assert.match(L.releaseWords(v), /^2 parts joined into one video/);
  assert.equal(L.approvalRequest(g.id, v, ['p5Ws7'], { slotLabel: 'x', epoch: T0 }, 1).parts, 2, 'Polymath Online can say it was joined');
});

test('🧩 the approval workflow is kept: the length rule on the whole lesson, an approval of every part carries over', () => {
  const short1 = part(T0, T0 + 1000, 20), short2 = part(T0, T0 + 22 * MIN, 25);   // 45 min in all
  const g = L.joinGroups([record(T0, 'FRI-3', [short1, short2])], JNOW)[0];
  assert.deepEqual(L.joinRelease(g, {}), { release: 'approve', approvedAt: 0 }, '45 minutes waits for ✓ Approve, though each part alone was never sent');
  const half1 = part(T0, T0 + 1000, 35), half2 = part(T0, T0 + 36 * MIN, 20);       // 55 min: one approved part, one short part
  const h = L.joinGroups([record(T0, 'FRI-3', [half1, half2])], JNOW)[0];
  assert.deepEqual(L.joinRelease(h, { [half1[0]]: { state: 'approved', approvedAt: 9 } }), { release: 'approve', approvedAt: 0 },
    'a part nobody checked: the joined video is asked about');
  const ok1 = part(T0, T0 + 1000, 31), ok2 = part(T0, T0 + 33 * MIN, 32);          // 63 min, both approved → auto anyway
  assert.equal(L.joinRelease(L.joinGroups([record(T0, 'FRI-3', [ok1, ok2])], JNOW)[0], {}).release, 'auto', 'over an hour in all: sent');
  // Two approved parts of a 50-minute lesson: approved, nothing asked twice.
  const fake = { parts: [{ id: 'a', v: { durationMs: 31 * MIN, release: 'approve' } }, { id: 'b', v: { durationMs: 19 * MIN, release: 'skip' } }] };
  assert.deepEqual(L.joinRelease(fake, { a: { state: 'approved', approvedAt: 4 } }), { release: 'approve', approvedAt: 0 }, 'a short unchecked part still asks');
  const both = { parts: [{ id: 'a', v: { durationMs: 31 * MIN, release: 'approve' } }, { id: 'b', v: { durationMs: 25 * MIN, release: 'approve' } }] };
  assert.deepEqual(L.joinRelease(both, { a: { state: 'approved', approvedAt: 4 }, b: { state: 'approved', approvedAt: 8 } }), { release: 'approve', approvedAt: 8 });
  assert.deepEqual(L.joinRelease(both, { a: { state: 'approved', approvedAt: 4 }, b: { state: 'waiting' } }), { release: 'approve', approvedAt: 0 });
});

test('🧩 the join id is the first part\'s, never a recording\'s, always short enough', () => {
  assert.equal(L.joinId(['e1p2', 'e1p3']), 'je1p2n2');
  assert.equal(L.joinId(['e1p2']), '', 'one part is no join');
  assert.equal(L.joinId(['je1p2n2', 'e1p3']), '', 'never a join of a join');
  assert.ok(L.joinId(['e' + '9'.repeat(70), 'e1']).length <= 64);
  assert.equal(L.joinedInto({ joinedInto: 'je1p2n2' }), 'je1p2n2');
  assert.equal(L.joinedInto({ joinedInto: '../x' }), '');
  assert.deepEqual(L.partFile('e1p2', { path: 'pdf-annotator/lesson-liveclass-e1p2.webm' }), { ext: 'webm' });
  assert.equal(L.partFile('e1p2', { path: 'pdf-annotator/lesson-ws1-e1p2.webm' }), null, 'only live class recordings');
});

test('🧩 the glue: joined before filing, parts off every worksheet, their requests closed, one join at a time', () => {
  const g = section('/* 🧩 SPLIT RECORDINGS — glue', '/* 📄 EVERY LESSON LEAVES AN ANSWER KEY');
  assert.match(g, /var LESSON_JOIN_ENDPOINT = 'https:\/\/us-central1-mathgen--app\.cloudfunctions\.net\/ansKeyLessonJoin';/);
  assert.match(g, /type: 'join', id: group\.id, ext: group\.ext, contentType: group\.contentType, parts: ids/);
  assert.match(g, /L\.joinRelease\(group, await ljApprovals\(group\)\)/, 'the approval rules decide the release');
  assert.match(g, /req\.state = 'approved'/, 'an approval of every part carries over');
  assert.match(g, /mark\[moved\[i\]\.id\] = \{ joinedInto: group\.id \}/);
  assert.match(g, /liveClassFile\(epochs\[k\], \{ force: true, why: 'joined', quiet: true \}\)/, 'every record involved is filed again');
  assert.match(g, /state: 'joined', joinedInto: String\(into\)/, 'a part leaves Recordings waiting for approval');
  assert.match(g, /if \(d\.state !== 'waiting'\) return false;/, 'an approved request is never touched');
  assert.match(g, /ljChain = run\.catch/, 'one join at a time');
  assert.match(g, /ljFailedAt\[g\.id\] = Date\.now\(\)/, 'a failure leaves the parts as they are and is tried later');
  const file = section('async function lcfFileNow(', '/* A class has just ended');
  assert.match(file, /var into = L\.joinedInto\(v\);[\s\S]*?liveClassDetachVideo\(anywhere\[j1\], vids\[i\]\)[\s\S]*?continue;/, 'a part is taken off every worksheet');
  assert.ok(file.indexOf('L.joinedInto(v)') < file.indexOf("release === 'skip'"), 'before the length rules');
  const sweep = section('async function liveClassFileSweep(', '/* 🧩 SPLIT RECORDINGS');
  assert.match(sweep, /await liveClassJoinRun\(\{ why: 'sweep' \}\)/, 'every visit: joined first (today\'s video included)');
  const saved = section('async function liveClassRecSaved(', 'async function liveClassRecordings(');
  assert.ok(saved.indexOf("liveClassJoinRun({ why: 'recording' })") > 0 && saved.indexOf("liveClassJoinRun({ why: 'recording' })") < saved.indexOf('liveClassFile(job.epoch'),
    'a new part is joined before it is filed');
});
