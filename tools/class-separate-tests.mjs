// 🔀 Separate classes (v1.235.0): class-separate.js's rules, and the glue's
// promises read off index.html. Run: node --test tools/class-separate-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CS = require('../class-separate.js').pure;
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const glue = html.slice(html.indexOf('/* ================= 🔀 Separate classes — glue'), html.indexOf('/* ================= End separate classes glue'));

// Monday 7 Dec 2026 5:30pm and Wednesday 9 Dec 2026 5:30pm, Singapore.
const MON = Date.UTC(2026, 11, 7, 9, 30);
const WED = Date.UTC(2026, 11, 9, 9, 30);
const SUN = Date.UTC(2026, 11, 6, 4, 0);       // Sunday noon: the teacher's own preparation
const TUE = Date.UTC(2026, 11, 8, 13, 0);      // Tuesday 9pm
let n = 0;
const id = (ms) => 'a' + ms.toString(36) + (n++);
const ink = (ms, extra = {}) => ({ id: id(ms), page: 1, type: 'pen', points: [], ...extra });
const lesson = (ms) => ({ id: id(ms + 7200000), page: 1, type: 'video', url: 'https://x/l.webm', ts: ms + 7200000, lessonRecording: { version: 1, manifestUrl: 'https://x/m.json' } });
const live = (ms) => ({ id: id(ms + 86400000), page: 1, type: 'video', url: 'https://x/v.mp4', ts: ms, liveClassVideo: 'lc:job' + n });

const COURSES = () => ({
  M: { title: 'P5 Science Mon 5pm', day: 'Monday', slot: 1, level: 'P5', subject: 'science', worksheetIds: ['m1', 'w1'], currentIndex: 1, currentDocId: 'w1', doneDocs: { m1: 1 } },
  W: { title: 'P5 Science Wed 5pm', day: 'Wednesday', slot: 1, level: 'P5', subject: 'science', worksheetIds: ['w2'], currentIndex: 0 }
});

test('an annotation id says when it was written', () => {
  assert.equal(CS.idTime('a' + MON.toString(36) + '17'), MON);
  assert.equal(CS.idTime('nope'), 0);
  assert.equal(CS.idTime('a' + (5).toString(36)), 0, 'not newAnnId’s shape');
  // A live class video is filed later: its class time is its ts, never its id.
  const v = { id: 'a' + (MON + 2 * 86400000).toString(36) + '0', type: 'video', liveClassVideo: 'lc:x', ts: MON };
  assert.equal(CS.annTime(v), MON);
  const w = { id: 'a' + MON.toString(36) + '3', ts: WED, type: 'pen' };
  assert.equal(CS.annTime(w), MON, 'writing goes by its id');
  assert.equal(CS.annTime({ ts: WED, type: 'text' }), WED, 'ts when the id says nothing');
});

test('a moment belongs to the class that meets that day, at the nearest lesson', () => {
  const classes = [{ id: 'M', day: 'Monday', slot: 1 }, { id: 'W', day: 'Wednesday', slot: 1 }, { id: 'W7', day: 'Wednesday', slot: 2 }];
  assert.equal(CS.sgWhen(MON).day, 'Monday');
  assert.equal(CS.ownerOfTime(MON, classes), 'M');
  assert.equal(CS.ownerOfTime(WED, classes), 'W', '5:30pm is the 5pm lesson, not the 7pm one');
  assert.equal(CS.ownerOfTime(Date.UTC(2026, 11, 9, 11, 30), classes), 'W7', '7:30pm is the 7pm lesson');
  assert.equal(CS.ownerOfTime(SUN, classes), '', 'no class on Sunday');
  assert.equal(CS.ownerOfTime(Date.UTC(2026, 11, 8, 23, 0), classes), '', 'Wednesday 7am is too far from either Wednesday lesson');
  assert.equal(CS.ownerOfDay('2026-12-09', [{ id: 'M', day: 'Monday' }, { id: 'W', day: 'Wednesday' }]), 'W');
  assert.equal(CS.ownerOfDay('2026-12-09', classes), '', 'two Wednesday classes: a day alone cannot tell them apart');
  assert.equal(CS.weekdayOfKey('2026-02-30'), '');
});

test('families: a document two classes list, and an original with its copies', () => {
  const courses = COURSES();
  courses.W.worksheetIds = ['w2', 'm1'];        // m1 is listed by both classes
  const docs = { m1: { name: 'A', onlineCourseId: 'M' }, w1: { name: 'B', onlineCourseId: 'M' }, w2: { name: 'B', onlineCopiedFrom: 'w1', onlineCourseId: 'W' } };
  const { families } = CS.familiesOf(courses, docs);
  const shared = families.find((f) => f.key === 'm1');
  assert.deepEqual(shared.homes, { M: 'm1', W: 'new:W' }, 'the class it is filed under keeps it; the other gets a new copy');
  assert.deepEqual(shared.extra, [{ cid: 'W', from: 'm1' }]);
  const copy = families.find((f) => f.key === 'w1');
  assert.deepEqual(copy.homes, { M: 'w1', W: 'w2' });
  assert.deepEqual(CS.idsToRead(courses, docs).sort(), ['m1', 'w1', 'w2']);
});

test('an original in no class is still a class when Ans Key files it under a day', () => {
  const courses = { W: { day: 'Wednesday', slot: 1, worksheetIds: ['w2'] } };
  const docs = { o: { name: 'O', wsDay: 'Monday', wsSlot: 1 }, w2: { name: 'O', onlineCopiedFrom: 'o', onlineCourseId: 'W' } };
  const fam = CS.familiesOf(courses, docs).families[0];
  assert.deepEqual(fam.homes, { 'ws:o': 'o', W: 'w2' });
  assert.equal(fam.classes['ws:o'].pseudo, true);
});

test('a class listing two copies of one worksheet is left alone', () => {
  const courses = { M: { day: 'Monday', slot: 1, worksheetIds: ['a', 'b'] }, W: { day: 'Wednesday', slot: 1, worksheetIds: ['c'] } };
  const docs = { a: {}, b: { onlineCopiedFrom: 'a' }, c: { onlineCopiedFrom: 'a' } };
  const res = CS.familiesOf(courses, docs);
  assert.equal(res.families.length, 0);
  assert.equal(res.skipped[0].why, 'twice');
});

test('Duplicate class: Monday’s copied writing comes off Wednesday, Wednesday’s own stays, misfiled recordings move', () => {
  const courses = COURSES();
  const prep = ink(SUN), mon = ink(MON), wed = ink(WED), tue = ink(TUE);
  const monRec = lesson(MON), wedRec = lesson(WED), wedLive = live(WED);
  const docs = {
    m1: { name: 'Other' },
    w1: { name: 'Heat', onlineCourseId: 'M', answerKeys: { '2026-12-07': { url: 'https://k/m', path: 'pdf-annotator/lesson-key-w1-2026-12-07.pdf' }, '2026-12-09': { url: 'https://k/x', path: 'pdf-annotator/lesson-key-w1-2026-12-09.pdf' } } },
    w2: { name: 'Heat', onlineCopiedFrom: 'w1', onlineCourseId: 'W', answerKeys: { '2026-12-09': { url: 'https://k/w', path: 'pdf-annotator/lesson-key-w2-2026-12-09.pdf' }, '2026-12-01': { url: 'https://k/hand', manual: true } } }
  };
  // Monday's worksheet also got Wednesday's recording (opened by mistake);
  // Wednesday's copy came with Monday's writing, then got its own.
  const anns = { w1: [prep, mon, monRec, wedRec, wedLive], w2: [prep, mon, wed, tue] };
  const before = JSON.stringify(anns);
  const fam = CS.familiesOf(courses, docs).families[0];
  const plan = CS.planFamily(fam, docs, anns);
  assert.equal(JSON.stringify(anns), before, 'the inputs are never changed');
  assert.equal(plan.changes, true);
  const M = plan.docs.w1, W = plan.docs.w2;
  assert.deepEqual(M.anns.map((a) => a.id), [prep.id, mon.id, monRec.id], 'Monday keeps its preparation, its writing and its recording');
  assert.deepEqual(W.anns.map((a) => a.id), [wed.id, tue.id, wedRec.id, wedLive.id], 'Wednesday: its own writing, its prep (not copied), its recordings');
  assert.equal(W.inkOut, 2, 'Monday’s two copied pieces come off');
  assert.equal(W.recordingsIn, 2);
  assert.equal(M.recordingsOut, 2);
  const moved = W.anns.find((a) => a.id === wedRec.id);
  assert.equal(moved.lessonRecording.fromDoc, 'w1', 'a moved recording names the worksheet its manifest was made on');
  assert.equal(wedRec.lessonRecording.fromDoc, undefined, 'the input is untouched');
  // Keys: Wednesday's day on Monday's worksheet moves to Wednesday (whose
  // writing changed, so it is made again); a key put up by hand is never remade.
  assert.deepEqual(M.rebuild, ['2026-12-07']);
  assert.ok(W.rebuild.includes('2026-12-09'));
  assert.ok(!W.rebuild.includes('2026-12-01'), 'a key put up by hand is never made again');
  assert.deepEqual(M.keysOut, ['2026-12-07', '2026-12-09'], 'Wednesday’s day moves off; Monday’s own day is made again (its video QR code changed)');
});

test('a class whose writing did not change keeps its key PDFs as they are', () => {
  const courses = COURSES();
  const mon = ink(MON), wed = ink(WED);
  const docs = {
    w1: { name: 'Heat', onlineCourseId: 'M', answerKeys: { '2026-12-07': { url: 'https://k/m' } } },
    w2: { name: 'Heat', onlineCopiedFrom: 'w1', onlineCourseId: 'W', answerKeys: { '2026-12-09': { url: 'https://k/w' }, '2026-12-02': { url: 'https://k/hand', manual: true } } }
  };
  const plan = CS.planFamily(CS.familiesOf(courses, docs).families[0], docs, { w1: [mon], w2: [mon, wed] });
  assert.equal(plan.docs.w1.inkChanged, false);
  assert.deepEqual(plan.docs.w1.keysOut, []);
  assert.deepEqual(plan.docs.w1.rebuild, []);
  assert.deepEqual(plan.docs.w2.rebuild, ['2026-12-09'], 'Wednesday’s automatic key was made with Monday’s writing on it');
  assert.ok(plan.docs.w2.backupKeys['2026-12-09'], 'and the old one is kept');
  assert.ok(!plan.docs.w2.keysOut.includes('2026-12-02'), 'a key put up by hand stays');
  assert.equal(plan.docs.w2.keys, 1);
});

test('one document listed by Monday and Wednesday: Wednesday gets its own, with only its own', () => {
  const courses = { M: { day: 'Monday', slot: 1, worksheetIds: ['s'] }, W: { day: 'Wednesday', slot: 1, worksheetIds: ['x', 's'], currentDocId: 's', doneDocs: { s: 5 }, archivedDays: ['s|2026-12-09'], sharedKeys: { s: { own: true } } } };
  const prep = ink(SUN), mon = ink(MON), wed = ink(WED), wedLive = live(WED);
  const docs = { s: { name: 'S', onlineCourseId: 'M', answerKeys: { '2026-12-07': { url: 'https://k/a' }, '2026-12-09': { url: 'https://k/b' } } } };
  const fam = CS.familiesOf(courses, docs).families[0];
  const plan = CS.planFamily(fam, docs, { s: [prep, mon, wed, wedLive] });
  assert.deepEqual(plan.docs.s.anns.map((a) => a.id), [prep.id, mon.id], 'Monday keeps its writing and the preparation');
  const nw = plan.docs['new:W'];
  assert.equal(nw.isNew, true);
  assert.equal(nw.from, 's');
  assert.deepEqual(nw.anns.map((a) => a.id), [wed.id, wedLive.id]);
  assert.ok(plan.docs.s.keysOut.includes('2026-12-09'), 'Wednesday’s key PDF leaves Monday’s worksheet');
  assert.deepEqual(nw.rebuild, ['2026-12-09'], '…and is made again on Wednesday’s own');
  assert.ok(plan.lines.find((l) => l.cid === 'W').text.includes('gets its own copy'));
  const swap = CS.courseSwap(courses.W, 's', 'NEW');
  assert.deepEqual(swap.worksheetIds, ['x', 'NEW']);
  assert.equal(swap.set.currentDocId, 'NEW');
  assert.equal(swap.set['doneDocs.NEW'], 5);
  assert.deepEqual(swap.del, ['doneDocs.s', 'sharedKeys.s']);
  assert.deepEqual(swap.set.archivedDays, ['NEW|2026-12-09']);
  assert.equal(CS.courseSwap(courses.W, 'nope', 'NEW'), null);
});

test('nothing to do when each class already has only its own', () => {
  const courses = COURSES();
  const mon = ink(MON), wed = ink(WED);
  const docs = { w1: { name: 'Heat', onlineCourseId: 'M' }, w2: { name: 'Heat', onlineCopiedFrom: 'w1', onlineCourseId: 'W' } };
  const plan = CS.planFamily(CS.familiesOf(courses, docs).families[0], docs, { w1: [mon], w2: [wed] });
  assert.equal(plan.changes, false);
});

test('a new copy is filed under its class, and remembers where it came from', () => {
  const f = CS.newDocFields({ name: 'Heat', level: 'P5', subject: 'science', ownerUid: 'u', pageCount: 4, starPages: [2], wsDate: '2026-12-07' },
    { id: 'W', day: 'Wednesday', slot: 1 }, { storagePath: 'pdf-annotator/N.pdf', seq: 3, fromId: 's' });
  assert.equal(f.onlineCourseId, 'W');
  assert.equal(f.wsDay, 'Wednesday');
  assert.equal(f.wsSlot, 1);
  assert.equal(f.onlineSeq, 3);
  assert.equal(f.onlineCopiedFrom, 's');
  assert.equal(f.separatedFrom, 's');
  assert.equal(f.wsDate, undefined, 'Monday’s date is not Wednesday’s');
  assert.deepEqual(f.starPages, [2]);
});

test('the backup holds every document and every piece of writing', () => {
  const fam = { key: 'w1', docIds: ['w1', 'w2'], classes: { M: {}, W: {} } };
  const ts = { toMillis: () => 123 };
  const b = CS.backupPayload(fam, { w1: { name: 'A', updatedAt: ts }, w2: { name: 'B' } }, { w1: '[1]', w2: '[2]' }, { M: { day: 'Monday' } }, 9);
  assert.equal(b.docs.w1.annotations, '[1]');
  assert.deepEqual(b.docs.w1.data.updatedAt, { _ms: 123 });
  assert.equal(b.classes.M.day, 'Monday');
  assert.match(CS.backupPath('pdf-annotator', 'w1', 9), /^pdf-annotator\/lesson-separate-w1-9\.json$/, 'the teacher-only lesson- prefix');
});

test('a family the teacher kept together is not offered again; a changed family is', () => {
  const fam = { docIds: ['a', 'b'], classes: { M: { day: 'Monday' } } };
  assert.equal(CS.keptAsIs(fam, { a: { classSeparateKeep: 1 }, b: { classSeparateKeep: 1 } }), true);
  assert.equal(CS.keptAsIs(fam, { a: { classSeparateKeep: 1 }, b: {} }), false);
  const s1 = CS.familySig(fam, { a: { annotations: '[]' }, b: {} }, {});
  const s2 = CS.familySig(fam, { a: { annotations: '[1,2]' }, b: {} }, {});
  assert.notEqual(s1, s2);
});

test('the glue: teacher only, a backup before any write, the open worksheet reopened, recordings still replay', () => {
  assert.ok(glue.length > 1000, 'the glue section is there');
  for (const fn of ['clsepOpen', 'clsepScan', 'clsepApply', 'clsepKeep']) {
    const body = glue.slice(glue.indexOf('function ' + fn), glue.indexOf('\n}\n', glue.indexOf('function ' + fn)));
    assert.match(body, /clsepTeacher\(\)/, fn + ' asks for the teacher');
  }
  const apply = glue.slice(glue.indexOf('async function clsepApply'), glue.indexOf('async function clsepKeep'));
  const backupAt = apply.indexOf('storage.ref(backupAt).put');
  assert.ok(backupAt > 0);
  for (const write of ['ref.set(fields)', 'writeAnnotations(', 'runTransaction', '.update(']) {
    assert.ok(apply.indexOf(write) > backupAt, write + ' comes after the backup');
  }
  assert.match(apply, /lessonBusy\(\)/, 'never while a lesson is recorded');
  assert.match(apply, /faFlush\(\)/, 'the open worksheet’s last strokes go up first');
  assert.match(apply, /openSavedDoc\(currentDocId/, 'and it is opened again from the saved copy');
  assert.match(apply, /clsepAnnCtx\(/, 'another worksheet’s writing never touches the open one’s overflow state');
  assert.ok(!/innerHTML/.test(fs.readFileSync(new URL('../class-separate.js', import.meta.url), 'utf8')), 'the window is textContent only');
  // A moved recording still replays and exports.
  assert.match(html, /function lessonRecordingDocId\(a, id\)/);
  assert.match(html, /manifest\.worksheetId !== lessonRecordingDocId\(a, id\)/);
  assert.match(html, /manifest\.worksheetId !== lessonRecordingDocId\(a, job\.docId\)/);
  assert.match(html, /'classSummaryBtn', 'classSeparateBtn'/, 'the button is the teacher’s');
  assert.match(html, /clsepRoleChanged\(\)/);
});
