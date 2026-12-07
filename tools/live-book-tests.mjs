/* 🎥 The live book (v1.228.0): one child's live lesson questions, answers and
   mistakes, read for the teacher, and made into practice.
   Run: node --test tools/live-book-tests.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LB = require('../live-book.js');
const P = LB.pure;
const SRC = fs.readFileSync(new URL('../live-book.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../live-book.css', import.meta.url), 'utf8');
const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const LC_SRC = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');

const EP1 = 1768294800000, EP2 = 1768899600000;
const row = (ep, qid, m, extra = {}) => ({ id: ep + '-' + qid, ep, qid, at: ep + 1000, n: 1, k: 'mcq', q: 'Q ' + qid, ans: 'B', mine: 'A', m, by: 'key', sub: 'science', ...extra });
const profile = { name: 'Amy Tan', liveBook: { rows: [
  row(EP1, 'q1', 'wrong'), row(EP1, 'q2', 'correct', { n: 2 }), row(EP1, 'q3', 'partial', { n: 3, by: 'teacher' }),
  row(EP2, 'q1', 'wrong', { pred: 1 }), row(EP2, 'q2', 'none', { n: 2 }), { id: 'evil', m: 'wrong' }
], lessons: [{ ep: EP1, slotLabel: 'Wed 5pm · P5 Science' }] } };

test('the version matches the window it belongs to', () => {
  assert.equal(LB.VERSION, /var VERSION = '([\d.]+)'/.exec(LC_SRC)[1]);
  assert.match(HTML, /live-book\.js\?v=1\.228\.0/);
  assert.match(HTML, /live-book\.css\?v=1\.228\.0/);
});

test('rows: one door, newest first, a broken row dropped', () => {
  const rows = P.rowsOf(profile);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].ep, EP2);
  assert.equal(P.cleanRow({ id: '1-q', m: 'evil', by: 'x', k: 'essay' }).m, 'none');
  assert.equal(P.cleanRow({ id: '1-q', by: 'x' }).by, '');
  assert.equal(P.cleanRow({ id: '<b>' }), null);
});

test('mistakes: wrong and part right, never a prediction', () => {
  const rows = P.rowsOf(profile);
  assert.deepEqual(rows.filter(P.isMistake).map(r => r.id).sort(), [EP1 + '-q1', EP1 + '-q3']);
  assert.equal(LB.count(profile), 2);
  assert.equal(LB.asked(profile), 5);
  assert.equal(LB.count({}), 0);
});

test('lessons and the summary', () => {
  const rows = P.rowsOf(profile);
  const lessons = P.lessonsOf(rows, profile.liveBook.lessons);
  assert.deepEqual(lessons.map(l => l.ep), [EP2, EP1]);
  assert.equal(lessons[1].label, 'Wed 5pm · P5 Science');
  assert.deepEqual(lessons[1].rows.map(r => r.n), [1, 2, 3], 'in the order they were asked');
  const s = P.summaryOf(rows);
  assert.deepEqual([s.lessons, s.asked, s.answered, s.right, s.partial, s.wrong, s.mistakes, s.provisional], [2, 5, 4, 1, 1, 2, 2, 1]);
  assert.match(P.summaryLine(s), /^2 live lessons · 5 questions/);
  assert.equal(P.summaryLine(P.summaryOf([])), 'No live lesson questions on this record yet.');
  assert.match(P.markText(rows.find(r => r.id === EP1 + '-q3')), /Part right · marked by the teacher/);
  assert.match(P.markText(rows.find(r => r.pred)), /Predicted otherwise/);
});

test('two records of one child are one book', () => {
  const a = P.rowsOf(profile);
  const b = P.rowsOf({ liveBook: { rows: [row(EP1, 'q1', 'correct', { at: EP1 + 5000 })] } });
  const m = P.mergeRows([a, b]);
  assert.equal(m.length, 5);
  assert.equal(m.find(r => r.id === EP1 + '-q1').m, 'correct', 'the newest copy wins');
});

test('practice: one group per lesson with a mistake, in Study Buddy’s mirror shape', () => {
  const lessons = P.lessonsOf(P.rowsOf(profile), profile.liveBook.lessons);
  const groups = P.practiceGroups(lessons);
  assert.equal(groups.length, 1, 'the lesson with only a prediction is not practice');
  assert.equal(groups[0].rows.length, 2);
  const m = groups[0].rows[0];
  assert.equal(m.id, 'live-' + EP1 + '-q1');
  assert.equal(m.v, 'wrong');
  assert.equal(m.sub, 'science');
  assert.equal(groups[0].rows[1].v, 'partial');
  assert.equal(P.mainSubject(P.rowsOf(profile)), 'science');
  // lo-practice reads these rows as they are.
  const LP = require('../lo-practice.js');
  const norm = LP.norm(groups[0].rows, '', 'mirror');
  assert.equal(norm.length, 2);
  assert.equal(norm[0].q, 'Q q1');
});

test('safety: textContent only, teacher only, keys stop at the window', () => {
  assert.equal(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(SRC), false);
  assert.match(SRC, /opts\.isTeacher === 'function' && !opts\.isTeacher\(\)/);
  assert.match(SRC, /\['keydown', 'keyup', 'keypress'\]\.forEach[\s\S]{0,300}e\.stopPropagation\(\)/);
  assert.match(SRC, /seq !== state\.seq/, 'a late read for a closed or replaced window is dropped');
  assert.match(CSS, /\.lbBack\.open/);
  assert.match(HTML, /LiveBook\.open\(\{ db: db, uid: uid/);
  assert.match(HTML, /isAdmin\(currentUser\) && !actingStudent/);
  assert.ok(fs.readFileSync(new URL('check-syntax.mjs', import.meta.url), 'utf8').includes("'live-book.js'"));
});
