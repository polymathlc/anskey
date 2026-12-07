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
