// 🎥 Live class — the pure helpers, the module's safety rules and the glue.
// Run: node --test tools/live-class-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const src = fs.readFileSync(new URL('live-class.js', root), 'utf8');
const css = fs.readFileSync(new URL('live-class.css', root), 'utf8');
const html = fs.readFileSync(new URL('index.html', root), 'utf8');

function load() {
  const sandbox = { console, TextEncoder, TextDecoder, Date, Math, JSON, URL };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'live-class.js' });
  return sandbox.LiveClass;
}
const LC = load();
const P = LC.pure;
// Objects made inside the vm have the vm's prototypes; compare as JSON.
const plain = v => JSON.parse(JSON.stringify(v));

test('the module loads with no DOM and exposes pure + create', () => {
  assert.equal(typeof LC.create, 'function');
  assert.equal(P.VERSION, '1.269.0');
  assert.equal(P.TOPIC, 'plc');
});

test('the version shown in the app matches the module', () => {
  assert.match(html, /var APP_VERSION = 'v1\.2(1[2-9]|[2-9]\d)\.\d+'/);
  assert.match(html, /live-class\.js\?v=1\.269\.0/);
});

/* ---------- questions ---------- */
test('cleanQuestion is the one door: kinds, options, answer, targets', () => {
  assert.equal(P.cleanQuestion(null), null);
  assert.equal(P.cleanQuestion({ id: 'q1', kind: 'essay', text: 'x' }), null);
  assert.equal(P.cleanQuestion({ id: 'bad id!', kind: 'mcq', text: 'x', options: ['a', 'b'] }), null);
  assert.equal(P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['only one'] }), null, 'mcq needs two options');
  const q = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: ' Which? ', options: ['Iron', '', 'Wood', '', ''], answer: 0, to: ['r:fam_s1', 't:teacher', 'nonsense'] });
  assert.deepEqual(plain(q.options), ['Iron', 'B', 'Wood'], 'trailing blanks dropped, a middle blank named by its letter');
  assert.equal(q.answer, 0);
  assert.deepEqual(plain(q.to), ['r:fam_s1'], 'only student identities can be targets');
  const all = P.cleanQuestion({ id: 'q2', kind: 'mcq', text: 'x', options: ['a', 'b'], answer: 7, to: ['t:abc'] });
  assert.equal(all.answer, -1, 'an answer off the end is no answer');
  assert.equal(all.to, 'all', 'no valid target means everyone');
  const blank = P.cleanQuestion({ id: 'q3', kind: 'blank', text: 'Water boils at ___', accepted: '100\n100 °C' });
  assert.deepEqual(plain(blank.accepted), ['100', '100 °C']);
  const open = P.cleanQuestion({ id: 'q4', kind: 'open', text: 'Explain', model: 'Because metal conducts heat.' });
  assert.equal(open.photo, true);
  assert.equal(open.model, 'Because metal conducts heat.');
  assert.equal(P.cleanQuestion({ id: 'q5', kind: 'open', text: '' }), null, 'no words and no picture is no question');
  assert.ok(P.cleanQuestion({ id: 'q6', kind: 'open', text: '', img: { ref: 'i1', n: 3 } }), 'a picture alone is a question');
});

test('a student is never sent the answer', () => {
  const q = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['a', 'b'], answer: 1 });
  const s = P.questionForStudent(q);
  assert.equal('answer' in s, false);
  const b = P.questionForStudent(P.cleanQuestion({ id: 'q2', kind: 'blank', text: 'x', accepted: ['42'] }));
  assert.equal('accepted' in b, false);
  const o = P.questionForStudent(P.cleanQuestion({ id: 'q3', kind: 'open', text: 'x', model: 'secret' }));
  assert.equal('model' in o, false);
  assert.equal(JSON.stringify(o).includes('secret'), false);
});

test('meantFor: everyone, or only the chosen', () => {
  assert.equal(P.meantFor({ to: 'all' }, 'r:a_b'), true);
  assert.equal(P.meantFor({ to: ['r:a_b'] }, 'r:a_b'), true);
  assert.equal(P.meantFor({ to: ['r:a_b'] }, 'r:c_d'), false);
  assert.equal(P.meantFor(null, 'r:a_b'), false);
});

/* ---------- marking ---------- */
test('fill-in-the-blank marks generously on form, exactly on substance', () => {
  const m = (acc, v) => P.blankMatches(acc, v);
  assert.equal(m(['Evaporation'], 'evaporation.'), true);
  assert.equal(m(['the heart'], 'Heart'), true);
  assert.equal(m(['100'], '100.0'), true);
  assert.equal(m(['0.5'], '1/2'), true);
  assert.equal(m(['0.5'], '.5'), true);
  assert.equal(m(['1.5'], '1 1/2'), true, 'a mixed number');
  assert.equal(m(['5.5'], '1 1/2'), false, 'a mixed number is never read as 11/2');
  assert.equal(m(['1000'], '1,000'), true);
  assert.equal(m(['3'], '3 cm'), true, 'no unit asked for: any unit is fine');
  assert.equal(m(['3 cm'], '3 m'), false, 'a unit asked for must match');
  assert.equal(m(['3 cm'], '3cm'), true);
  assert.equal(m(['condensation'], 'evaporation'), false);
  assert.equal(m(['42'], ''), false);
  assert.equal(P.numberOf('-1 1/2'), -1.5);
});

test('autoMark: mcq by index, blank by the key, open never', () => {
  const mcq = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['a', 'b', 'c'], answer: 2 });
  assert.equal(P.autoMark(mcq, 2), true);
  assert.equal(P.autoMark(mcq, 0), false);
  const unkeyed = P.cleanQuestion({ id: 'q2', kind: 'mcq', text: 'x', options: ['a', 'b'] });
  assert.equal(P.autoMark(unkeyed, 0), null, 'no right answer ticked: the teacher marks');
  const blank = P.cleanQuestion({ id: 'q3', kind: 'blank', text: 'x', accepted: ['7'] });
  assert.equal(P.autoMark(blank, '7'), true);
  assert.equal(P.autoMark(P.cleanQuestion({ id: 'q4', kind: 'open', text: 'x' }), 'anything'), null);
  assert.equal(P.answerText(mcq, 1), 'B. b');
});

test('cleanAnswer refuses what a kind cannot hold', () => {
  assert.equal(P.cleanAnswer('mcq', '2'), 2);
  assert.equal(P.cleanAnswer('mcq', -1), null);
  assert.equal(P.cleanAnswer('mcq', 99), null);
  assert.equal(P.cleanAnswer('blank', '   '), null);
  assert.equal(P.cleanAnswer('open', 'a\r\nb'), 'a\nb');
  assert.equal(P.cleanAnswer('open', 'x'.repeat(5000)).length, P.LIMITS.answer);
});

/* ---------- the wire ---------- */
test('messages round-trip and junk is refused', () => {
  const bytes = P.encode({ t: 'a', aid: 'a1', v: 'héllo ✓' });
  assert.deepEqual(plain(P.decode(bytes)), { t: 'a', aid: 'a1', v: 'héllo ✓' });
  assert.equal(P.decode(new TextEncoder().encode('not json')), null);
  assert.equal(P.decode(new TextEncoder().encode('{"no":"type"}')), null);
  assert.equal(P.decode(new TextEncoder().encode(JSON.stringify({ t: 'x', d: 'y'.repeat(70000) }))), null, 'oversized');
});

test('a picture travels in pieces and is rebuilt in any order, once', () => {
  const img = 'data:image/jpeg;base64,' + 'A'.repeat(30000);
  const parts = P.chunkImage(img, 'p1');
  assert.ok(parts.length >= 3);
  for (const part of parts) assert.ok(JSON.stringify(part).length < 15000, 'each piece fits one reliable message');
  const asm = P.makeAssembler();
  const shuffled = parts.slice().reverse();
  let whole = null;
  shuffled.forEach((p, i) => { const r = asm.add(p); if (i < shuffled.length - 1) assert.equal(r, null); else whole = r; });
  assert.equal(whole, img);
  assert.equal(asm.has('p1'), false, 'forgotten once whole');
  const asm2 = P.makeAssembler();
  assert.equal(asm2.add({ t: 'img', ref: 'p2', i: 0, n: 2, d: 'x' }), null);
  assert.equal(asm2.add({ t: 'img', ref: 'p2', i: 0, n: 3, d: 'x' }), null, 'a piece that disagrees about the count is refused');
  assert.equal(asm2.add({ t: 'img', ref: '../evil', i: 0, n: 1, d: 'x' }), null);
  const asm3 = P.makeAssembler();
  assert.equal(asm3.add({ t: 'img', ref: 'p3', i: 0, n: 1, d: 'javascript:alert(1)' }), null, 'only a real picture is rebuilt');
});

test('the student outbox keeps one answer per question until it is acknowledged', () => {
  let box = {};
  box = P.outboxAdd(box, { aid: 'a1', qid: 'q1', at: 1 });
  box = P.outboxAdd(box, { aid: 'a2', qid: 'q2', at: 2 });
  box = P.outboxAdd(box, { aid: 'a3', qid: 'q1', at: 3 });
  assert.deepEqual(Object.keys(box).sort(), ['a2', 'a3'], 'a newer answer to q1 replaces the older one');
  assert.deepEqual(plain(P.outboxDue(box, 10, 4000).map(e => e.aid)), ['a2', 'a3'], 'never sent: due now, oldest first');
  box.a2.sentAt = 9;
  assert.deepEqual(plain(P.outboxDue(box, 10, 4000).map(e => e.aid)), ['a3']);
  assert.deepEqual(plain(P.outboxDue(box, 9 + 4000, 4000).map(e => e.aid)), ['a2', 'a3'], 'resent after the interval');
  box = P.outboxAck(box, 'a3');
  assert.deepEqual(Object.keys(box), ['a2']);
});

/* ---------- the lesson record ---------- */
function lesson() {
  let s = P.emptySession(5, 'WED-2', 1000);
  s.slotLabel = 'Wed 5:00pm · P5 Science';
  s = P.personJoined(s, { identity: 'r:famA_s1', name: 'Ethan Lim', kind: 'roster', rosterId: 'famA_s1' }, 1000);
  s = P.personJoined(s, { identity: 'g:anon1', name: 'Bella Koh', kind: 'trial' }, 1000);
  s = P.personJoined(s, { identity: 't:teacher', name: 'Teacher' }, 1000);
  const q1 = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'Which conducts heat best?', options: ['Wood', 'Iron'], answer: 1, at: 2000, n: 1 });
  const q2 = P.cleanQuestion({ id: 'q2', kind: 'blank', text: 'Water boils at ___ °C', accepted: ['100'], at: 3000, n: 2 });
  const q3 = P.cleanQuestion({ id: 'q3', kind: 'open', text: 'Explain', at: 4000, n: 3, to: ['r:famA_s1'] });
  s.questions = [q1, q2, q3];
  return s;
}

test('presence is counted across a drop-out and a rejoin', () => {
  let s = lesson();
  assert.equal(s.people['t:teacher'], undefined, 'the teacher is not a student');
  s = P.personLeft(s, 'r:famA_s1', 1000 + 10 * 60000);
  s = P.personJoined(s, { identity: 'r:famA_s1', name: 'Ethan Lim' }, 1000 + 12 * 60000);
  assert.equal(P.minutesPresent(s.people['r:famA_s1'], 1000 + 42 * 60000), 40);
  assert.equal(s.people['r:famA_s1'].kind, 'roster', 'kind survives a rejoin that does not repeat it');
});

test('recordAnswer: fresh, duplicate, changed, closed, empty, unknown', () => {
  let s = lesson();
  let r = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 5000);
  assert.equal(r.fresh, true);
  assert.equal(r.entry.auto, true);
  s = r.session;
  r = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 6000);
  assert.equal(r.reason, 'duplicate', 'a resend of the same answer is not news');
  r = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a2', v: 0 }, 7000);
  assert.equal(r.fresh, true);
  assert.equal(r.entry.edits, 1);
  assert.equal(r.entry.auto, false);
  s = r.session;
  assert.equal(P.recordAnswer(s, 'r:famA_s1', { qid: 'nope', aid: 'a9', v: 1 }, 1).reason, 'unknown');
  assert.equal(P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a9', v: '  ' }, 1).reason, 'empty');
  const closed = Object.assign({}, s, { questions: s.questions.map(q => q.id === 'q2' ? Object.assign({}, q, { open: false }) : q) });
  assert.equal(P.recordAnswer(closed, 'g:anon1', { qid: 'q2', aid: 'a5', v: '100' }, 1).reason, 'closed');
  const photo = P.recordAnswer(s, 'r:famA_s1', { qid: 'q3', aid: 'a6', v: '', ph: 'p1' }, 8000);
  assert.equal(photo.fresh, true, 'a photo alone is an answer');
  assert.equal(photo.entry.ph, 'p1');
});

test('markOf: the teacher overrides the key', () => {
  assert.equal(P.markOf({ auto: true, ok: null }), true);
  assert.equal(P.markOf({ auto: true, ok: false }), false);
  assert.equal(P.markOf({ auto: null, ok: null }), null);
  assert.equal(P.markOf(null), null);
});

test('questionStats counts who is still owed an answer', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 5000).session;
  const st = P.questionStats(s, s.questions[0], ['r:famA_s1', 'g:anon1']);
  assert.equal(st.answered, 1);
  assert.equal(st.right, 1);
  assert.deepEqual(plain(st.waiting), ['g:anon1']);
  const st3 = P.questionStats(s, s.questions[2], ['r:famA_s1', 'g:anon1']);
  assert.equal(st3.asked, 1, 'a question for one student is owed by one');
});

test('question search keeps the original numbers and matches only prompts, types and shared pictures', () => {
  const s = lesson();
  s.questions.push(
    P.cleanQuestion({ id: 'repeat', n: 11, kind: 'mcq', text: 'Will it conduct heat?', predict: true, options: ['Yes', 'No'], answer: 0 }),
    P.cleanQuestion({ id: 'teacher', n: 15, kind: 'open', text: 'What changed?', img: { ref: 'solution' }, imgHidden: true, model: 'condensation' }),
    P.cleanQuestion({ id: 'shown', n: 18, kind: 'open', img: { ref: 'diagram' } }),
    P.cleanQuestion({ id: 'keywords', n: 21, kind: 'cloze', parts: ['Water turns to ', 0, '.'], keys: [['steam']], model: 'Water turns to steam.' })
  );
  const original = JSON.stringify(s);
  const find = query => s.questions.filter(q => P.questionMatches(q, {}, query, 'all')).map(q => q.n);
  assert.deepEqual(find(''), [1, 2, 3, 11, 15, 18, 21]);
  assert.deepEqual(find('  HEAT   choice '), [1, 11]);
  assert.deepEqual(find('Q1'), [1]);
  assert.deepEqual(find('#11 prediction'), [11]);
  assert.deepEqual(find('2'), [2]);
  assert.deepEqual(find('blank water'), [2]);
  assert.deepEqual(find('keywords'), [21]);
  assert.deepEqual(find('picture'), [18]);
  for (const term of ['solution', 'condensation', 'steam', 'Iron', '100', 'famA_s1']) {
    assert.deepEqual(find(term), [], 'answer content and recipients are excluded: ' + term);
  }
  assert.equal(JSON.stringify(s), original);
});

test('Open and Needs marking reflect current state, including provisional marks, excluding predictions', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 5000).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q3', aid: 'a2', v: 'My working' }, 5100).session;
  s.questions[0].open = false;
  const matches = scope => s.questions.filter(q => P.questionMatches(q, P.questionStats(s, q, []), '', scope)).map(q => q.id);
  assert.deepEqual(matches('open'), ['q2', 'q3']);
  assert.deepEqual(matches('mark'), ['q1', 'q3']);
  s.answers.q1['r:famA_s1'].ok = true;
  assert.deepEqual(matches('mark'), ['q3']);
  assert.equal(P.questionMatches({ ...s.questions[2], predict: true }, { unmarked: 1 }, '', 'mark'), false);
  assert.equal(P.questionMatches(s.questions[2], { unmarked: 1 }, 'My working', 'mark'), false);
  assert.deepEqual(matches('all'), ['q1', 'q2', 'q3']);
});

test('Focus is a local display preference and keeps lesson controls, devices and question settings', () => {
  const prefs = P.cleanPrefs({ sideW: 400, tview: 'speaker', aiSendShot: false, lastKind: 'open', micId: 'my-mic' });
  const hidden = P.cleanPrefs({ ...prefs, sideOff: true });
  assert.deepEqual(plain(hidden), { ...plain(prefs), sideOff: true });
  assert.deepEqual(plain(P.cleanPrefs({ ...hidden, sideOff: false })), plain(prefs));
  assert.equal(P.cleanPrefs({ sideOff: 'false' }).sideOff, false);
});

test('the roster retains duplicate names and left students without changing the lesson record', () => {
  let s = lesson();
  s = P.personJoined(s, { identity: 'r:second', name: 'Ethan Lim' }, 6000);
  s = P.personLeft(s, 'r:famA_s1', 7000);
  const before = JSON.stringify(s);
  const people = plain(P.roster(s));
  assert.deepEqual(people.map(p => p.name), ['Bella Koh', 'Ethan Lim', 'Ethan Lim']);
  assert.deepEqual(people.filter(p => !p.here).map(p => p.identity), ['r:famA_s1']);
  assert.deepEqual(people.filter(p => p.here).map(p => p.identity).sort(), ['g:anon1', 'r:second']);
  assert.equal(JSON.stringify(s), before);
});

test('the parent report: facts, every answer, the note, no invention', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 5000).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a2', v: '99' }, 6000).session;
  s.notes = { 'r:famA_s1': 'Asked a great question about magnets.' };
  // The key's marks are PROVISIONAL: nothing reaches a parent until the
  // teacher confirms it.
  const before = P.participation(s, 'r:famA_s1', 1000 + 50 * 60000);
  assert.equal(before.marked, 0, 'a provisional mark is not counted');
  assert.equal(before.right, 0);
  assert.doesNotMatch(P.reportText(s, 'r:famA_s1', 1000 + 50 * 60000), /✓|✗|Correct:/);
  s.questions.forEach(q => P.confirmPlan(s, q).forEach(row => { s.answers[q.id][row.identity].ok = row.ok; }));
  const r = P.participation(s, 'r:famA_s1', 1000 + 50 * 60000);
  assert.equal(r.asked, 3);
  assert.equal(r.answered, 2);
  assert.equal(r.right, 1);
  assert.equal(r.marked, 2);
  const text = P.reportText(s, 'r:famA_s1', 1000 + 50 * 60000, 'Polymath Learning Centre');
  assert.match(text, /Ethan Lim/);
  assert.match(text, /Wed 5:00pm · P5 Science/, 'the slot is named in words, not by its id');
  assert.match(text, /Time in class: 50 minutes/);
  assert.match(text, /Questions answered: 2 of 3/);
  assert.match(text, /Correct: 1 of 2 marked/);
  assert.match(text, /“B\. Iron” ✓/);
  assert.match(text, /“99” ✗/);
  assert.match(text, /no answer/);
  assert.match(text, /Teacher's note: Asked a great question about magnets\./);
  assert.match(P.participationLine(r), /answered 2 of the 3 questions asked in class, getting 1 of 2 marked answers right/);
  // Bella joined for the class questions but not the one meant only for Ethan.
  const b = P.participation(s, 'g:anon1', 1000 + 50 * 60000);
  assert.equal(b.asked, 2);
  assert.equal(P.participation(s, 'r:nobody_x', 1), null);
});

test('reportHtml escapes every field', () => {
  const h = P.reportHtml('<script>alert(1)</script>\n& "x"');
  assert.equal(h.includes('<script>'), false);
  assert.match(h, /&lt;script&gt;/);
  assert.match(h, /&amp; &quot;x&quot;/);
});

/* ---------- layout and media choices ---------- */
test('gridFor picks the shape with the largest tiles', () => {
  assert.equal(P.gridFor(1, 800, 450).cols, 1);
  assert.equal(P.gridFor(4, 800, 450).cols, 2);
  assert.equal(P.gridFor(9, 1600, 900).cols, 3);
  assert.equal(P.gridFor(6, 1600, 200).cols, 6, 'a wide short box puts them in a row');
  assert.equal(P.gridFor(0, 10, 10).cols, 1);
});

test('clampBox keeps the window on screen', () => {
  assert.deepEqual(plain(P.clampBox({ x: -500, y: 9000, w: 5000, h: 100 }, 1024, 768, 320, 300)), { x: 8, y: 460, w: 1008, h: 300 });
});

test('students on weak wifi send less and receive less', () => {
  const low = P.publishPlan('student', true), std = P.publishPlan('student', false), tch = P.publishPlan('teacher', false);
  assert.ok(low.camera.bps < std.camera.bps && low.camera.w < std.camera.w, 'low data is smaller');
  assert.ok(std.camera.w <= 320 && std.camera.bps <= 120000, 'a student camera stays small');
  assert.ok(tch.camera.w <= 320 && tch.camera.bps <= 160000, 'the teacher camera is a small tile too');
  assert.equal(std.screen, null, 'a student never shares a screen');
  assert.ok(tch.screen.bps >= 1000000, 'the worksheet feed is sharp');
  assert.ok(tch.screen.fps <= 5, 'but slow: a page hardly moves');
  assert.ok(P.minuteMB(tch) < 15, 'a minute of the class stays modest');
  const sc = P.shareConstraints();
  assert.equal(sc.audio, false);
  assert.equal(sc.video.frameRate.max, tch.screen.fps);
  const prefs = { lowData: true, classmates: true };
  assert.equal(P.wantTrack('student', prefs, 't:x', 'camera'), false, 'low data drops the teacher camera');
  assert.equal(P.wantTrack('student', prefs, 't:x', 'screen'), true, 'but never the screen');
  assert.equal(P.wantTrack('student', prefs, 't:x', 'microphone'), true);
  assert.equal(P.wantTrack('student', prefs, 'r:a_b', 'camera'), false, 'no classmates on low data');
  assert.equal(P.wantTrack('student', { classmates: true }, 'r:a_b', 'camera'), true);
  assert.equal(P.wantTrack('student', {}, 'r:a_b', 'camera'), false, 'classmates are opt-in');
  assert.equal(P.wantTrack('teacher', {}, 'r:a_b', 'camera'), true);
  assert.equal(P.qualityWord('poor'), 'Weak');
});

test('filterNames: every word matches the start of a word', () => {
  const list = [{ name: 'Ethan Lim', label: 'Ethan Lim (P5)' }, { name: 'Ethan Tan', label: 'Ethan Tan (P5)' }, { name: 'Bella Koh' }];
  assert.deepEqual(plain(P.filterNames(list, 'eth li').map(s => s.name)), ['Ethan Lim']);
  assert.deepEqual(plain(P.filterNames(list, 'ethan').map(s => s.name)), ['Ethan Lim', 'Ethan Tan']);
  assert.deepEqual(plain(P.filterNames(list, 'han')), [], 'not inside a word');
  assert.equal(P.filterNames(list, '').length, 3);
});

test('identities: teacher, roster child, trial guest — nothing else', () => {
  assert.equal(P.roleOfIdentity('t:abc'), 'teacher');
  assert.equal(P.roleOfIdentity('r:fam_s1'), 'student');
  assert.equal(P.roleOfIdentity('g:xyz'), 'student');
  assert.equal(P.validIdentity('x:abc'), false);
  assert.equal(P.validIdentity('r:../../x'), false);
  assert.match(P.randomId('q'), /^q[A-Za-z0-9_-]+$/);
  assert.notEqual(P.randomId('q'), P.randomId('q'));
  assert.deepEqual(plain(P.cleanPrefs({ lowData: true, lastKind: 'evil' })), { classmates: false, lowData: true, mirror: true, autoLow: true, cameraOff: false, record: true, hideSelf: false, lastKind: 'mcq', aiMark: true, aiReview: false, aiSendType: 'auto', aiSendNote: '', aiSendShot: true, lockSecs: 10, autoCount: true, answerOnly: false, keyAuto: true, zoomGain: 1, zoomDuck: true, talkEngine: 'auto', talkSource: 'class', talkSpan: 2, talkUse: 'talk', makeWant: 'any', quiet: true, studentView: true, pvSize: 'phone', pipW: 0.34, view: 'speaker', camId: '', micId: '', spkId: '', ptt: true, sideW: 0, tileVideo: true, tview: 'gallery', sideOff: false });
  assert.equal(P.cleanPrefs({ record: false }).record, false, 'recording can be switched off');
});

/* ---------- the module's safety rules (read off the source) ---------- */
test('everything is written with textContent: no innerHTML, no insertAdjacentHTML, no eval', () => {
  assert.equal(/\binnerHTML\b/.test(src), false);
  assert.equal(/insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(src), false);
});

test('a student device obeys only the teacher identity', () => {
  // 💬 v1.233.0: one gate for both sides, before anything is read (hearsFrom).
  assert.match(src, /if \(!hearsFrom\(S\.role, from, msg, S\.chatRules\)\) return;/);
});

test('every key pressed in the window stays in the window', () => {
  assert.match(src, /\['keydown', 'keyup', 'keypress'\]\.forEach[\s\S]{0,200}e\.stopPropagation\(\)/);
});

test('every class is .vc*, never live cams\' .lc*', () => {
  const classes = new Set([...src.matchAll(/\b(vc[A-Z][A-Za-z]*)/g)].map(m => m[1]));
  assert.ok(classes.size > 80);
  assert.equal(/'lc[A-Z]/.test(src), false);
  assert.equal(/\.lc[A-Z]/.test(css), false);
  for (const c of ['vcWin', 'vcStage', 'vcQ', 'vcOpt', 'vcSide', 'vcTile', 'vcNameInput', 'vcConfirm', 'vcAns', 'vcRep', 'vcBar', 'vcCtl', 'vcLiveNow', 'vcAudioGate']) {
    assert.ok(classes.has(c), c + ' is used');
    assert.match(css, new RegExp('\\.' + c + '\\b'), c + ' is styled');
  }
});

test('the stylesheet: phone-sized inputs, reduced motion, hidden in print', () => {
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*font-size: 16px/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /@media print \{ \.vcWin \{ display: none !important; \} \}/);
});

test('🪪🔎 the live name: a box filled in from the account, and the class list to tap (v1.262.0)', () => {
  assert.match(src, /'Join as ' \+ S\.pick\.name/, 'the button names the name they will join as');
  assert.match(src, /S\.accountName = oneLine\(res\.account \|\| res\.suggestTrial \|\| '', 60\)/, 'filled in from the account');
  assert.match(src, /function typedPick\(v\) \{ return \{ kind: 'account', name: v, label: v \}; \}/, 'a name not on the list joins as typed');
  assert.match(src, /btn\('vcNameRow'/, 'the class list is there to tap');
  assert.match(src, /S\.people = rosterPeople\(res\)/);
  assert.match(src, /var r = rankNames\(v, people\(\), \{ strict: !S\.nameTyped \}\)/, 'the account\'s own filled-in name needs a nearer match');
  assert.match(src, /S\.accountId = typeof res\.accountId === 'string'/, 'the account\'s own child comes from the server');
  assert.doesNotMatch(src, /res\.suggest \|\| \(last && last\.epoch/, 'never preselected from the device\'s last pick');
  assert.match(src, /strangerPass\(res\.account, res\.me\.listName \|\| res\.me\.name\)/, 'a remembered link for another child is forgotten');
  for (const c of ['vcNameList', 'vcNameRow', 'vcFindNote', 'vcNameRowSub', 'vcNameRowTick']) assert.match(css, new RegExp('\\.' + c + '\\b'), c + ' is styled');
});

test('🔎 nameScore: spelling slips, order, spacing, accents, first names, initials and nicknames', () => {
  const S = P.nameScore;
  assert.equal(S('amy tan', 'Amy Tan'), 1);
  assert.equal(S('AMYTAN', 'Amy Tan'), 1, 'spaces and case');
  assert.equal(S('Tan Amy', 'Amy Tan'), 1, 'order');
  assert.equal(S('chloe wong', 'Chloé Wong'), 1, 'accents');
  assert.ok(S('Amy', 'Amy Tan') >= P.NAME_AUTO, 'a first name alone');
  assert.ok(S('amy tn', 'Amy Tan') >= P.NAME_AUTO, 'a letter left out');
  assert.ok(S('Amy T', 'Amy Tan') >= P.NAME_AUTO, 'a surname cut to its first letter');
  assert.ok(S('jayvin lim', 'Jayven Lim Zhi Qiang') >= P.NAME_AUTO, 'a misspelt first name with the surname');
  assert.ok(S('Marcus Tan', 'Tan Zhi Qiang Marcus') >= P.NAME_AUTO, 'English name and surname of a long Chinese name');
  assert.ok(S('zhiqiang', 'Tan Zhi Qiang') >= P.NAME_AUTO, 'words run together');
  assert.ok(S('Bob Koh', 'Robert Koh') >= P.NAME_AUTO, 'a nickname');
  assert.ok(S('Bella Koh', 'Ethan Lim') < P.NAME_SHOW, 'another name is not near');
  assert.ok(S('xyz', 'Amy Tan') < P.NAME_SHOW);
  assert.equal(S('', 'Amy Tan'), 0);
  assert.equal(S('Amy', ''), 0);
});

test('🔎 rankNames: one clear match is chosen; near ones and two of a name wait for a tap', () => {
  const people = [
    { id: 'famA_sA1', name: 'Amy Tan', mine: true },
    { id: 'famB_sB1', name: 'Ethan Lim', label: 'Ethan Lim (P5)', mine: true },
    { id: 'famC_sC1', name: 'Ethan Lim', label: 'Ethan Lim (P6)', mine: false },
    { id: 'famC_sC2', name: 'Zoe Ng', mine: false },
    { id: 'famD_sD1', name: 'Jayven Lim Zhi Qiang', mine: true }
  ];
  const R = (t, o) => plain(P.rankNames(t, people, o));
  assert.equal(R('amy tn').best.id, 'famA_sA1');
  assert.equal(R('Zoe').best.id, 'famC_sC2', 'another lesson\'s child is found too (a make-up)');
  const two = R('ethan lim');
  assert.equal(two.best, null, 'two Ethan Lims are never guessed between');
  assert.deepEqual(two.rows.slice(0, 2).map(r => r.id), ['famB_sB1', 'famC_sC1'], 'this lesson\'s Ethan first');
  const near = R('Javen');
  assert.equal(near.best, null, 'a different name that only looks alike is asked, not chosen');
  assert.equal(near.rows[0].id, 'famD_sD1');
  assert.deepEqual(R('Bella Koh').rows, [], 'a name nowhere on the list');
  assert.equal(R('a').rows.length, 0, 'one letter is too little to search');
  assert.equal(R('Amy', { strict: true }).best, null, 'a filled-in account name must be nearer still');
  assert.equal(R('Amy Tan', { strict: true }).best.id, 'famA_sA1');
  assert.ok(R('Amy Tan').exact);
});

test('🔎 rosterPeople: this lesson\'s class first, then the rest as make-ups', () => {
  const lists = { students: [{ id: 'famA_sA1', name: 'Amy Tan', label: 'Amy Tan', level: 'P5' }],
    others: [{ slot: 'FRI-2', label: 'Fri 5:00pm', students: [{ id: 'famC_sC2', name: 'Zoe Ng', label: 'Zoe Ng', level: 'P6' }, { id: 'famA_sA1', name: 'Amy Tan' }] }] };
  const out = plain(P.rosterPeople(lists));
  assert.equal(out.length, 2, 'a child is listed once');
  assert.deepEqual(out.map(p => [p.id, p.kind, p.mine, p.where]), [['famA_sA1', 'roster', true, ''], ['famC_sC2', 'makeup', false, 'Fri 5:00pm']]);
  assert.deepEqual(plain(P.rosterPeople(null)), []);
});

test('sending a report is always behind a confirm naming the addresses', () => {
  assert.match(src, /root\.confirm\('Send ' \+ p\.name \+ '’s report to ' \+ addrs\.join/);
  assert.match(src, /if \(!root\.confirm\(msg\)\) return;/);
});

/* ---------- the glue ---------- */
const glue = html.slice(html.indexOf('/* ================= 🎥 Live class — glue'), html.indexOf('/* ================= End live class glue'));

test('the glue is present, marked and loaded after its module', () => {
  assert.ok(glue.length > 2000);
  assert.ok(html.indexOf('<script src="live-class.js?v=1.269.0"></script>') < html.indexOf('<script>liveClassInit();</script>'));
  assert.match(html, /id="liveClassBtn"/);
  assert.match(html, /<link rel="stylesheet" href="live-class\.css\?v=1\.269\.0">/);
  assert.match(html, /if \(typeof liveClassRoleChanged === 'function'\) liveClassRoleChanged\(\);/);
});

test('the glue never holds a LiveKit secret', () => {
  assert.equal(/apiSecret|API_SECRET|livekit\.cloud/i.test(glue), false);
  assert.equal(/apiSecret\s*[:=]\s*['"][^'"]+['"]/.test(src), false);
});

test('every teacher-only writer asks wheelTeacher()', () => {
  for (const fn of ['liveClassTeacherUid', 'liveClassAward', 'liveClassParentEmails', 'liveClassSendEmail', 'liveClassSnapWorksheet']) {
    const body = glue.slice(glue.indexOf('function ' + fn), glue.indexOf('\n}', glue.indexOf('function ' + fn)));
    assert.match(body, /wheelTeacher\(\)/, fn);
  }
  assert.match(glue, /function liveClassDoc\(epoch\) \{\s*var uid = liveClassTeacherUid\(\);/);
});

test('a handed-over device never joins as the teacher', () => {
  assert.match(glue, /if \(actingStudent\) return 'none';/);
});

test('Gmail is asked for inside the tap, before anything waits', () => {
  const body = glue.slice(glue.indexOf('function liveClassSendEmail'), glue.indexOf('/* ---- 📸'));
  assert.ok(body.indexOf('csumAuthorizeGmail()') < body.indexOf('await'), 'authorize comes first');
});

test('?live skips the profile prompt and the button shows for a ?live visitor', () => {
  assert.match(html, /!SHARE_OPEN_ID && !LIVE_OPEN\) openProfileModal\(true\)/);
  assert.match(glue, /b\.style\.display = r === 'none' && !LIVE_OPEN \? 'none' : '';/);
});

test('the guessed slot follows the /office timetable', () => {
  const fn = new Function('Date', glue.slice(glue.indexOf('function liveClassGuessSlot'), glue.indexOf('/* ---- points')) + '; return liveClassGuessSlot;');
  const at = (iso) => {
    class D extends Date {
      constructor(...a) { if (a.length) super(...a); else super(iso); }
      toLocaleString() { return new Date(iso).toString(); }
    }
    return fn(D)();
  };
  assert.equal(at('2026-11-18T17:10:00'), 'WED-2');
  assert.equal(at('2026-11-18T14:40:00'), 'WED-1', 'half an hour early counts');
  assert.equal(at('2026-11-21T11:05:00'), 'SAT-2');
  assert.equal(at('2026-11-22T11:05:00'), '', 'no Sunday class');
  assert.equal(at('2026-11-18T10:00:00'), '');
});

test('the syntax checker covers the new files', () => {
  const chk = fs.readFileSync(new URL('tools/check-syntax.mjs', root), 'utf8');
  assert.match(chk, /'live-class\.js'/);
  assert.match(chk, /'functions\/live-class\.js'/);
});

test('LiveKit is vendored with its licence', () => {
  assert.ok(fs.statSync(new URL('vendor/livekit-client.umd.js', root)).size > 400000);
  assert.match(fs.readFileSync(new URL('vendor/livekit-client.LICENSE', root), 'utf8'), /Apache License/);
});

/* ---------- 📼 the class recording (v1.208.0) ---------- */
const recSrc = fs.readFileSync(new URL('live-class-record.js', root), 'utf8');
function loadRec() {
  const sandbox = { console, Date, Math, JSON };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(recSrc, sandbox, { filename: 'live-class-record.js' });
  return sandbox.LiveClassRecord;
}
const R = loadRec().pure;

test('the recording module loads with no DOM, at this version', () => {
  assert.equal(R.VERSION, '1.223.0');
  assert.match(html, /live-class-record\.js\?v=1\.223\.0/);
  assert.ok(html.indexOf('live-class-record.js') < html.indexOf('live-class.js?v='), 'the recorder loads before the window');
});

test('HEAD equals the lesson upload head, so the join plan agrees', () => {
  const m = html.match(/var LESSON_UP_HEAD = ([^;]+);/);
  assert.ok(m, 'LESSON_UP_HEAD is in index.html');
  assert.equal(R.HEAD, eval(m[1]));
  assert.ok(R.MAX_PARTS < 900, 'inside the compose service\'s part count');
});

test('job ids and piece names are what the compose service accepts', () => {
  const id = R.jobId(1768000000000, 1768000123456);
  assert.ok(R.validJobId(id));
  assert.match(id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(R.validJobId('../x'), false);
  assert.equal(R.partName(id, 7), 'pdf-annotator/lesson-liveclass-' + id + '.part-0007');
});

test('cleanJob: the one door, and pieces must run on without a gap', () => {
  assert.equal(R.cleanJob({ id: 'nope' }), null);
  const H = R.HEAD;
  const j = R.cleanJob({ id: 'e1p1', state: 'weird', pieces: [{ from: H, to: H + 10, done: true }, { from: H + 10, to: H + 20 }, { from: H + 99, to: H + 120 }] });
  assert.equal(j.state, 'finishing', 'an unknown state is finished, never left recording');
  assert.equal(j.pieces.length, 2, 'a piece after a gap is dropped');
  assert.equal(R.lastTo(j), H + 20);
});

test('nextPiece waits ~30 s mid-lesson, sends the rest at the end', () => {
  const H = R.HEAD;
  const job = R.cleanJob({ id: 'e1p1', type: 'video/webm', state: 'recording', startedAt: 0, pieces: [] });
  assert.equal(R.nextPiece(job, H - 5, 60000, false), null, 'nothing past the head yet');
  assert.equal(R.nextPiece(job, H + 500000, 1000, false), null, 'too soon');
  const p = R.nextPiece(job, H + 500000, R.PIECE_MS + 1, false);
  assert.deepEqual(plain(p), { i: 1, from: H, to: H + 500000, done: false });
  assert.equal(R.nextPiece(job, H + R.PIECE_MAX + 5, 10, false).to, H + R.PIECE_MAX, 'a big burst goes at 8 MB');
  assert.equal(R.nextPiece(job, H + 100, 10, true).to, H + 100, 'the end sends even a crumb');
  const mp4 = R.cleanJob({ id: 'e1p1', type: 'video/mp4', pieces: [] });
  assert.equal(R.nextPiece(mp4, H * 4, 1e9, true), null, 'an MP4 is uploaded whole');
});

test('nextPiece never needs more parts than compose joins', () => {
  const H = R.HEAD;
  let job = R.cleanJob({ id: 'e1p1', type: 'video/webm', state: 'recording', startedAt: 0, pieces: [] });
  let bytes = H, t = 0;
  for (let k = 0; k < 2000; k++) {
    bytes += 300000; t += R.PIECE_MS + 1;
    const p = R.nextPiece(job, bytes, t, false);
    if (p) { job.pieces.push(p); job.lastPieceAt = t; }
  }
  const last = R.nextPiece(job, bytes + 999, t, true);
  if (last) job.pieces.push(last);
  assert.ok(job.pieces.length + 1 <= 900, 'pieces + head fit');
  assert.equal(R.lastTo(job), bytes + 999, 'every byte is covered at the end');
});

test('chunksFor cuts stored chunks to a piece exactly', () => {
  const index = [{ seq: 0, start: 0, size: 100 }, { seq: 1, start: 100, size: 50 }, { seq: 2, start: 150, size: 100 }];
  assert.deepEqual(plain(R.chunksFor(index, 120, 200)), [{ seq: 1, cutFrom: 20, cutTo: 50 }, { seq: 2, cutFrom: 0, cutTo: 50 }]);
  assert.deepEqual(plain(R.chunksFor(index, 0, 100)), [{ seq: 0, cutFrom: 0, cutTo: 100 }]);
});

test('the frame: worksheet big, teacher small in the corner', () => {
  const W = R.FRAME.w, H = R.FRAME.h;
  const both = R.frameLayout(W, H, { w: 1920, h: 1080 }, { w: 320, h: 180 });
  assert.ok(both.screen.w <= W && both.screen.h <= H);
  assert.ok(both.cam.w <= R.CAM_BOX.w && both.cam.x + both.cam.w <= W && both.cam.y + both.cam.h <= H);
  assert.ok(both.cam.x > W / 2 && both.cam.y > H / 2, 'bottom right');
  assert.ok(R.frameLayout(W, H, null, { w: 320, h: 180 }).cam.w > W / 2, 'no share: the teacher fills the frame');
  assert.equal(R.frameLayout(W, H, null, null).card, true);
});

test('badge text counts the recordings still going up', () => {
  const H = R.HEAD;
  const a = R.cleanJob({ id: 'e1p1', state: 'finishing', bytes: H * 2, pieces: [{ from: H, to: H * 2, done: true }] });
  const b = R.cleanJob({ id: 'e2p1', state: 'done', bytes: 10 });
  assert.match(R.badgeText([a, b], 0), /Uploading 1 class recording · 50%/);
  assert.equal(R.badgeText([b], 0), '');
  const old = R.cleanJob({ id: 'e3p1', state: 'recording', beat: 1, bytes: 5 });
  assert.match(R.badgeText([old], R.STALE_MS + 10), /Uploading 1/, 'a recording whose tab has gone is finished here');
  assert.equal(R.percent(5, 5), 100);
  assert.equal(R.percent(99, 100), 99);
  assert.equal(R.fmtClock(3723000), '1:02:03');
});

test('the glue: compose through the lesson endpoint, saves merge, teacher only', () => {
  const g = html.slice(html.indexOf('🎥 Live class — glue'), html.indexOf('End live class glue'));
  assert.match(g, /function liveClassRecCompose/);
  assert.match(g, /LESSON_UP_ENDPOINT/);
  assert.match(g, /LessonAudioFinalize\.plan/);
  assert.match(g, /function liveClassRecSaved/);
  assert.match(g, /liveClassVideo/);
  assert.match(g, /shareTarget:/);
  assert.match(g, /recorder: liveClassRecInit\(\)/);
  assert.doesNotMatch(recSrc, /\.innerHTML\s*=/, 'the recorder writes with textContent');
});

test('the share is narrowed to the worksheet before it is published', () => {
  const i = src.indexOf('function startShare');
  const body = src.slice(i, src.indexOf('function stopShareTrack'));
  assert.ok(body.indexOf('limitShare') !== -1 && body.indexOf('limitShare') < body.indexOf('publishTrack'), 'narrow first, then publish');
  assert.match(src, /restrictTo/);
  assert.match(src, /cropTo/);
  assert.match(src, /'text'/, 'contentHint text');
});

test('the door: the teacher can let students in early', () => {
  assert.match(src, /vcDoor/);
  assert.match(src, /call\('letin'/);
  assert.match(src, /paintGate/);
  assert.match(src, /call\('settings'/);
});

test('wholeEnd finds where a cut-off recording\'s last whole block ends', () => {
  const cluster = [0x1F, 0x43, 0xB6, 0x75, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
  const timecode = [0xE7, 0x81, 0x00];
  const block = n => [0xA3, 0x80 | (n + 0)].concat(new Array(n).fill(7));
  const whole = [9, 9, 9].concat(cluster, timecode, block(5), block(6));
  const cut = whole.concat([0xA3, 0x8A, 1, 2, 3]);              // a block of 10 with only 3 written
  assert.equal(R.wholeEnd(new Uint8Array(cut), 100, 100 + cut.length), 100 + whole.length);
  assert.equal(R.wholeEnd(new Uint8Array(whole), 0, whole.length), whole.length, 'a whole file ends where it ends');
  assert.equal(R.wholeEnd(new Uint8Array([1, 2, 3]), 0, 3), 0, 'no cluster: no answer');
});

test('a rejoin never hands a student the key\'s own guess before the teacher gives a mark', () => {
  const hello = src.slice(src.indexOf('function onHello('), src.indexOf('function onNeedImage('));
  assert.ok(hello.length > 100);
  const open = hello.slice(0, hello.indexOf('var revealed'));
  assert.doesNotMatch(open, /markOf\(/, 'an open question\'s mark on a rejoin is only the teacher\'s');
  assert.match(open, /ok: confirmedOf\(e\)/);
});

/* ---------- ✓ ◐ ✗ provisional marks, Chung GPT's pre-marks, ✨ AI send (v1.209.0) ---------- */
test('verdicts: only correct / partial / wrong, in any reasonable wording, and only for the ids asked about', () => {
  assert.equal(P.cleanVerdict({ verdict: 'Correct.', why: 'Names the gas.' }).v, 'correct');
  assert.equal(P.cleanVerdict({ verdict: 'partially correct' }).v, 'partial');
  assert.equal(P.cleanVerdict({ mark: 'incorrect' }).v, 'wrong');
  assert.equal(P.cleanVerdict({ verdict: 'maybe' }), null);
  assert.equal(P.cleanVerdict(null), null);
  assert.equal(P.cleanVerdict({ verdict: 'correct', why: 'x'.repeat(500) }).why.length, 160, 'a reason is one short line');
  const got = P.cleanVerdicts({ results: [{ id: 's1', verdict: 'correct' }, { id: 's9', verdict: 'wrong' }, { id: 's2', verdict: 'nonsense' }, { id: 's1', verdict: 'wrong' }] }, ['s1', 's2']);
  assert.deepEqual(plain(Object.keys(got)), ['s1'], 'an id nobody asked about is dropped, a bad verdict is dropped');
  assert.equal(got.s1.v, 'correct', 'the first verdict for an id stands');
  assert.deepEqual(plain(Object.keys(P.cleanVerdicts([{ id: 's2', verdict: 'partial' }], ['s2']))), ['s2'], 'a bare list works too');
  assert.deepEqual(plain(P.cleanVerdicts('junk', ['s1'])), {});
});

test('a mark is provisional until the teacher gives it: the key, then the AI, then the teacher', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a1', v: 'one hundred' }, 5000).session;
  const e = s.answers.q2['r:famA_s1'];
  assert.equal(e.auto, false, 'the key does not accept "one hundred"');
  assert.equal(P.markOf(e), false);
  assert.equal(P.confirmedOf(e), null);
  assert.equal(P.markSource(e), 'key');
  assert.equal(P.needsAiMark(s.questions[1], e), true, 'a blank the key refused goes to Chung GPT');
  e.ai = { v: 'correct', why: 'One hundred is 100.' };
  assert.equal(P.markOf(e), true, 'the AI\'s reading wins over the key\'s refusal');
  assert.equal(P.markSource(e), 'ai');
  assert.equal(P.needsAiMark(s.questions[1], e), false, 'never asked twice');
  e.ok = 'partial';
  assert.equal(P.markOf(e), 'partial', 'the teacher\'s override wins over everything');
  assert.equal(P.confirmedOf(e), 'partial');
  assert.equal(P.markSource(e), 'teacher');
  e.ok = 'maybe';
  assert.equal(P.confirmedOf(e), null, 'a mark that is not ✓ ◐ ✗ is no mark');
  assert.equal(P.markWord('partial'), '◐');
});

test('Chung GPT is asked only about answers the key cannot settle', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 0 }, 5000).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a2', v: '100' }, 5000).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q3', aid: 'a3', v: 'It melts because heat flows in.' }, 5000).session;
  const [q1, q2, q3] = s.questions;
  assert.equal(P.needsAiMark(q1, s.answers.q1['r:famA_s1']), false, 'an MCQ is the key\'s, instantly');
  assert.equal(P.needsAiMark(q2, s.answers.q2['r:famA_s1']), false, 'a blank the key accepted is settled');
  assert.equal(P.needsAiMark(q3, s.answers.q3['r:famA_s1']), true, 'every open answer is pre-marked');
  s.answers.q3['r:famA_s1'].ok = true;
  assert.equal(P.needsAiMark(q3, s.answers.q3['r:famA_s1']), false, 'nor one the teacher has marked');
});

test('Confirm all turns every provisional mark into the teacher\'s, and nothing else', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a1', v: '100' }, 5000).session;
  s = P.recordAnswer(s, 'g:anon1', { qid: 'q2', aid: 'a2', v: 'boiling' }, 5000).session;
  s.answers.q2['g:anon1'].ai = { v: 'wrong', why: 'No number given.' };
  const q2 = s.questions[1];
  const plan = P.confirmPlan(s, q2);
  assert.deepEqual(plain(plan.map(r => [r.identity, r.ok]).sort()), [['g:anon1', false], ['r:famA_s1', true]]);
  s.answers.q2['r:famA_s1'].ok = false;   // the teacher overrode one
  assert.deepEqual(plain(P.confirmPlan(s, q2).map(r => r.identity)), ['g:anon1'], 'a mark the teacher gave is never confirmed over');
  const st = P.questionStats(s, q2, ['r:famA_s1', 'g:anon1']);
  assert.equal(st.toConfirm, 1);
  assert.equal(st.wrong, 2);
});

test('the tally says who is in each part, and who chose each option', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 5000).session;
  s = P.recordAnswer(s, 'g:anon1', { qid: 'q1', aid: 'a2', v: 0 }, 5000).session;
  const q1 = s.questions[0];
  const t = P.tallyOf(s, q1, ['r:famA_s1', 'g:anon1']);
  assert.deepEqual(plain(t.right), ['r:famA_s1']);
  assert.deepEqual(plain(t.wrong), ['g:anon1']);
  assert.deepEqual(plain(t.toConfirm.sort()), ['g:anon1', 'r:famA_s1'], 'the key\'s marks are provisional too');
  assert.deepEqual(plain(P.choosersOf(s, q1, 0)), ['g:anon1']);
  assert.deepEqual(plain(P.choosersOf(s, q1, 1)), ['r:famA_s1']);
  const t3 = P.tallyOf(s, s.questions[2], ['r:famA_s1', 'g:anon1']);
  assert.deepEqual(plain(t3.waiting), ['r:famA_s1'], 'only those the question was meant for are waited on');
});

test('the parent report says "partly right" for a confirmed ◐', () => {
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q3', aid: 'a3', v: 'Heat.' }, 5000).session;
  s.answers.q3['r:famA_s1'].ai = { v: 'partial', why: 'Names heat but not the flow.' };
  assert.doesNotMatch(P.reportText(s, 'r:famA_s1', 60000), /partly/, 'the AI\'s guess never reaches a parent');
  s.answers.q3['r:famA_s1'].ok = 'partial';
  const text = P.reportText(s, 'r:famA_s1', 60000);
  assert.match(text, /“Heat\.” ◐ \(partly right\)/);
  assert.match(text, /Correct: 0 of 1 marked \(1 partly right\)/);
  assert.match(P.participationLine(P.participation(s, 'r:famA_s1', 60000)), /and 1 partly right/);
});

test('✨ AI send: what the model read becomes the composer\'s shape, or nothing', () => {
  const mcq = P.questionFromAi({ kind: 'MCQ', text: 'Which is a conductor?', options: ['(1) wood', '(2) iron', '(3) glass', '(4) rubber'], answer: 1 });
  assert.equal(mcq.kind, 'mcq');
  assert.deepEqual(plain(mcq.options), ['wood', 'iron', 'glass', 'rubber'], 'the printed (1) (2) labels come off');
  assert.equal(mcq.answer, 1);
  assert.equal(P.questionFromAi({ kind: 'mcq', text: 'Q', options: ['a', 'b', 'c'], answer: '(3)' }).answer, 2, '"(3)" is the third option');
  assert.equal(P.questionFromAi({ kind: 'mcq', text: 'Q', options: ['a', 'b'], answer: 'B' }).answer, 1);
  assert.equal(P.questionFromAi({ kind: 'mcq', text: 'Q', options: ['red', 'blue'], answer: 'blue' }).answer, 1);
  assert.equal(P.questionFromAi({ kind: 'mcq', text: 'Q', options: ['a', 'b'], answer: 7 }).answer, -1, 'an answer off the end is no answer');
  assert.equal(P.questionFromAi({ kind: 'mcq', text: 'Q', options: ['only one'] }).kind, 'open', 'an MCQ needs two options');
  const blank = P.questionFromAi({ type: 'fill in the blank', question: 'Water boils at ___ °C.', accepted: ['100', '100 °C'] });
  assert.equal(blank.kind, 'blank');
  assert.equal(blank.accepted, '100\n100 °C');
  const open = P.questionFromAi('```json\n{"kind":"open","text":"Explain why.","model":"Heat flows in."}\n```');
  assert.equal(open.kind, 'open');
  assert.equal(open.model, 'Heat flows in.');
  assert.equal(P.questionFromAi({ kind: 'mystery', text: 'Describe.' }).kind, 'open', 'an unknown kind is open-ended');
  assert.equal(P.questionFromAi({}), null);
  assert.equal(P.questionFromAi('not json'), null);
  // Whatever it read still goes through cleanQuestion, and the answer never reaches a student.
  const q = P.cleanQuestion(Object.assign({ id: 'qai', at: 1, n: 1, ai: true }, mcq));
  assert.equal(q.ai, true);
  assert.equal(P.questionForStudent(q).answer, undefined);
});

test('🎯 AI send by type: auto reads as printed, the rest are designed, the chosen type wins', () => {
  assert.deepEqual(plain(P.AI_SEND_TYPES), ['auto', 'mcq', 'open', 'cloze', 'tf']);
  assert.equal(P.aiSendTypeClean('nonsense'), 'auto', 'an unknown type is Auto');
  assert.equal(P.aiSendTypeClean('tf'), 'tf');
  // The ask the glue is handed: plain data, the instruction trimmed and capped.
  const ask = P.aiSendAsk('data:image/jpeg;base64,AAAA', 'cloze', '  focus   on\n the  variable  ');
  assert.deepEqual(plain(ask), { img: 'data:image/jpeg;base64,AAAA', type: 'cloze', note: 'focus on the variable', pics: true });
  assert.equal(P.aiSendAsk('x', 'bad', '   ').type, 'auto');
  assert.equal(P.aiSendAsk('x', 'mcq', '').note, undefined, 'no instruction, no field');
  assert.ok(P.aiSendNoteClean('a'.repeat(2000)).length <= 400);
  // Auto is exactly questionFromAi.
  const auto = P.designedQuestion({ kind: 'blank', text: 'Water boils at ___ °C.', accepted: ['100'] }, 'auto');
  assert.equal(auto.kind, 'blank');
  // True or false: a two-option multiple choice, the answer read every way a model writes it.
  const tf = P.designedQuestion({ text: 'Metal is a poor conductor of heat.', answer: false, model: 'Metal conducts heat well.' }, 'tf');
  assert.equal(tf.kind, 'mcq');
  assert.deepEqual(plain(tf.options), ['True', 'False']);
  assert.equal(tf.answer, 1);
  assert.equal(tf.tf, true);
  assert.equal(tf.text, 'True or false? Metal is a poor conductor of heat.');
  assert.equal(P.designedQuestion({ text: 'True or false: the Sun is a star.', answer: 'True' }, 'tf').text, 'True or false: the Sun is a star.', 'never "True or false?" twice');
  assert.equal(P.tfIndex('T'), 0); assert.equal(P.tfIndex('false'), 1); assert.equal(P.tfIndex('(2)'), 1); assert.equal(P.tfIndex(0), 0); assert.equal(P.tfIndex('maybe'), -1);
  assert.equal(P.designedQuestion({ answer: true }, 'tf'), null, 'a statement is needed');
  // MCQ: the type asked for wins — options are required, never silently open-ended.
  const mcq = P.designedQuestion('```json\n{"text":"Which keeps the drink coldest?","options":["(A) foam cup","(B) metal can","(C) glass","(D) paper cup"],"answer":"A"}\n```', 'mcq');
  assert.equal(mcq.kind, 'mcq');
  assert.deepEqual(plain(mcq.options), ['foam cup', 'metal can', 'glass', 'paper cup']);
  assert.equal(mcq.answer, 0);
  assert.equal(mcq.design, 'mcq');
  assert.equal(P.designedQuestion({ text: 'Why?', model: 'Because.' }, 'mcq'), null, 'no options: refused, not sent as open-ended');
  // Open-ended keeps the model answer for marking.
  const open = P.designedQuestion({ text: 'Explain why the ice melted first.', model: 'Metal conducts heat to the ice faster.' }, 'open');
  assert.equal(open.kind, 'open');
  assert.equal(open.model, 'Metal conducts heat to the ice faster.');
  assert.equal(P.designedQuestion({ model: 'x' }, 'open'), null);
  // Fill in the blanks: the answer, with the AI's keywords lit for the teacher to change.
  const cz = P.designedQuestion({ text: 'Complete the sentence.', model: 'Plants make food by photosynthesis using light energy.', keywords: ['photosynthesis', 'light energy', 'not in it'] }, 'cloze');
  assert.equal(cz.kind, 'cloze');
  assert.equal(cz.model, 'Plants make food by photosynthesis using light energy.');
  const made = P.clozeFrom(cz.model, cz.gapPick);
  assert.deepEqual(plain(made.keys), [['photosynthesis'], ['light energy']], 'two side-by-side words are ONE blank; a keyword not in the answer lights nothing');
  assert.equal(P.designedQuestion({ text: 'Q' }, 'cloze'), null, 'no answer to cut blanks from');
  assert.equal(P.designedQuestion({ model: 'Heat flows from hot to cold.' }, 'cloze').text, 'Fill in the blanks.');
  // A fill in the blanks always waits for the teacher's taps; the rest go at once unless "check it first".
  assert.equal(P.aiSendWaits('cloze', false), true);
  assert.equal(P.aiSendWaits('tf', false), false);
  assert.equal(P.aiSendWaits('mcq', true), true);
  // Every designed type still goes through cleanQuestion, the answer stays home, and the picture travels.
  [tf, mcq, open].forEach((d, i) => {
    const q = P.cleanQuestion(Object.assign({ id: 'qd' + i, at: 1, n: 1, img: { ref: 'pic' + i, n: 1 } }, d));
    assert.ok(q, 'a designed question is a real question');
    assert.equal(q.ai, true);
    assert.equal(q.design, d.design, 'the board knows it was designed');
    assert.equal(q.img.ref, 'pic' + i);
    assert.equal(P.questionForStudent(q).design, undefined);
    const sent = P.questionForStudent(q);
    assert.equal(sent.answer, undefined);
    assert.equal(sent.model, undefined);
  });
  const czq = P.cleanQuestion(Object.assign({ id: 'qcz', at: 1, n: 1, img: { ref: 'piccz', n: 1 } }, cz, made));
  assert.equal(P.questionForStudent(czq).keys, undefined, 'the blanked words never reach a student');
  assert.equal(P.questionForStudent(czq).img.ref, 'piccz');
  // The type and the instruction are remembered on this device.
  const pr = P.cleanPrefs({ aiSendType: 'tf', aiSendNote: ' harder ' });
  assert.equal(pr.aiSendType, 'tf');
  assert.equal(pr.aiSendNote, 'harder');
  assert.equal(P.cleanPrefs({}).aiSendType, 'auto');
});

test('🎯 the window: a type picker, an instruction box, and a screenshot switch', () => {
  const lc = fs.readFileSync(new URL('live-class.js', root), 'utf8');
  const start = lc.slice(lc.indexOf('    function aiSendStart(opts) {'), lc.indexOf('    function paintAiSend(card) {'));
  assert.match(start, /env\.readQuestion\(aiSendAsk\(img, type, note, shot\)\)/, 'the type, instruction and screenshot choice reach the glue');
  assert.match(start, /var shot = S\.prefs\.aiSendShot !== false;/, 'the screenshot goes unless the teacher switched it off');
  assert.match(start, /designedQuestion\(raw, type\)/, 'one door from the reply');
  assert.match(start, /imgHidden: how === 'kept' \|\| how === 'words', to: to, pick: pick, ai: true, photo: true/, 'the teacher keeps the picture; the switch says whether the class sees it');
  assert.match(start, /var how = shot \? figureMode\(found, got\) : 'kept';/, 'switched off: kept back, as before');
  assert.match(start, /aiSendWaits\(type, S\.prefs\.aiReview\)/, 'fill in the blanks waits for the teacher');
  const paint = lc.slice(lc.indexOf('    function paintAiSend(card) {'), lc.indexOf('    function composeHasContent(c) {'));
  assert.match(paint, /AI_SEND_TYPES\.forEach/);
  assert.match(paint, /'vcAiNoteInput'/);
  assert.match(paint, /AI_SEND_PRESETS\.forEach/, 'one-tap instructions sit under the box');
  assert.match(paint, /vcAiShotBtn/, 'the screenshot switch is in the window');
  assert.match(paint, /'vcAiOpts'/, 'the settings fold away');
  assert.doesNotMatch(paint, /innerHTML/);
  const read = html.slice(html.indexOf('async function liveClassReadQuestion'), html.indexOf('var LIVE_MARK_SYS'));
  assert.match(read, /LIVE_DESIGN_TYPE\[type\]/);
  assert.match(read, /liveClassDesignNote\(ask\)/);
  ['mcq', 'open', 'cloze', 'tf'].forEach(t => assert.match(html, new RegExp('\\n  ' + t + ": 'TYPE: "), 'a design prompt for ' + t));
});

test('the glue: AI send borrows the snip layer, and both calls are grounded and teacher only', () => {
  assert.match(html, /cropQuestion: liveClassCropQuestion/);
  assert.match(html, /readQuestion: liveClassReadQuestion/);
  assert.match(html, /aiMark: liveClassAiMark/);
  const read = html.slice(html.indexOf('async function liveClassReadQuestion'), html.indexOf('var LIVE_MARK_SYS'));
  assert.match(read, /wheelTeacher\(\)/);
  assert.match(read, /aiGrounding\('answer'/);
  assert.match(read, /liveClassKeyContext\(\)/, 'the answer key for the page wins over the model\'s own working');
  const mark = html.slice(html.indexOf('async function liveClassAiMark'), html.indexOf('/* ---- 📼 the class recording'));
  assert.match(mark, /wheelTeacher\(\)/);
  assert.match(mark, /aiGrounding\('mark'/);
  assert.match(mark, /liveClassKeyContext\(\)/);
  assert.match(html, /function snipAsk\(words\)/);
  assert.match(html, /if \(snipAskResolve\) \{ var res = snipAskResolve; snipAskResolve = null; snipAskEnd\(\); res\(''\); \}/, 'a cancelled crop answers nothing');
  // Students are numbered for the model, never named.
  assert.match(src, /answers: batch\.map\(function \(a, i\) \{ return \{ id: 's' \+ \(i \+ 1\), text: a\.text, photo: a\.photo \}; \}\)/);
  assert.match(src, /if \(!e \|\| e\.aid !== a\.aid\) return;/, 'a reply for an answer the student has since changed is dropped');
});

/* ---------- 🔗 personal links and PINs (v1.210.0) ---------- */

test('🔗 a personal link\'s code is read from ?live=<code>, and only in its shape', () => {
  const code = 'famA_sA1.0.' + 'Ab-_'.repeat(4);
  assert.equal(P.cleanPassCode(code), code);
  assert.equal(P.passFromSearch('?live=' + encodeURIComponent(code)), code);
  assert.equal(P.passFromSearch('?who=s1&live=' + code), code);
  assert.equal(P.passFromSearch('?live'), '', 'the general link has no code');
  assert.equal(P.passFromSearch('?live='), '');
  assert.equal(P.passFromSearch('?live=<script>'), '');
  assert.equal(P.passFromSearch('?live=famA_sA1.0.short'), '');
  assert.equal(P.passFromSearch('?live=%E0%A4%A'), '', 'a broken escape is nothing, not a throw');
  assert.equal(P.passFromSearch('?alive=' + code), '');
  assert.equal(P.passLink('https://polymathlc.com.sg/anskey/?live', code), 'https://polymathlc.com.sg/anskey/?live=' + encodeURIComponent(code));
  assert.equal(P.passLink('https://x.test/anskey/?live#top', code), 'https://x.test/anskey/?live=' + encodeURIComponent(code));
  assert.equal(P.passLink('https://x.test/?live', 'nope'), '');
  assert.equal(P.cleanPinInput(' 1a2-3 4 5'), '1234');
});

test('🔗 the teacher\'s list: cleaned rows, one lesson, typed words, copy-all lines', () => {
  const code = 'famA_sA1.0.' + 'x'.repeat(16);
  const rows = [
    { id: 'famA_sA1', name: 'Amy Tan', level: 'P5', slots: [{ slot: 'WED-2', label: 'Wed 5:00pm · P5 Science' }], gen: 0, pin: '4821', code },
    { id: 'famC_sC2', name: 'Zoe Ng', level: 'P6', slots: [{ slot: 'FRI-2', label: 'Fri 5:00pm · P6 Science' }], gen: 2, pin: '12345', code: 'bad' }
  ].map(P.cleanPassRow);
  assert.equal(rows[1].pin, '', 'a PIN that is not four digits is not shown');
  assert.equal(rows[1].code, '');
  assert.equal(rows[1].gen, 2);
  assert.deepEqual(plain(P.passSlots(rows)).map(s => s.slot), ['WED-2', 'FRI-2']);
  assert.deepEqual(plain(P.passesShown(rows, 'FRI-2', '')).map(r => r.name), ['Zoe Ng']);
  assert.deepEqual(plain(P.passesShown(rows, '', 'am')).map(r => r.name), ['Amy Tan']);
  const lines = P.passLines(rows.slice(0, 1), 'https://x.test/anskey/?live');
  assert.equal(lines, 'Amy Tan (P5) — https://x.test/anskey/?live=' + encodeURIComponent(code) + ' — PIN 4821' +
    ' — from Zoom https://x.test/anskey/?live=' + encodeURIComponent(code) + '&zoom' +
    ' — Study Buddy https://x.test/tutor/?pass=' + encodeURIComponent(code));
  // 📖 The Study Buddy link sits beside Ans Key, whatever the page was opened as.
  assert.equal(P.studyLink('https://polymathlc.github.io/anskey/?live', code), 'https://polymathlc.github.io/tutor/?pass=' + encodeURIComponent(code));
  assert.equal(P.studyLink('https://polymathlc.com.sg/anskey/index.html#x', code), 'https://polymathlc.com.sg/tutor/?pass=' + encodeURIComponent(code));
  assert.equal(P.studyLink('https://polymathlc.com.sg/anskey', code), 'https://polymathlc.com.sg/tutor/?pass=' + encodeURIComponent(code));
  assert.equal(P.studyLink('file:///x/anskey/index.html', code), '', 'never a file: link on a card');
  assert.equal(P.studyLink('https://x.test/anskey/', 'bad'), '');
  const q = P.qrPath([[true, true, false], [false, true, false], [true, false, true]]);
  assert.equal(q.size, 11);
  assert.equal(q.d, 'M4 4h2v1h-2zM5 5h1v1h-1zM4 6h1v1h-1zM6 6h1v1h-1z');
});

test('🔗 the window: a link or PIN is checked by the server, remembered, and forgettable', () => {
  assert.match(src, /call\('pass', \{ code: code \}\)/);
  assert.match(src, /call\('pass', \{ pin: S\.pinDraft \}\)/);
  assert.match(src, /kind: 'pass', code: pick\.code/, 'the token is asked for with the code, never a name the page chose');
  assert.match(src, /'Not me — choose my name'/);
  assert.match(src, /forgetPass\(\); S\.passOff = true;/);
  assert.match(src, /e\.code === 'pass_unknown' \|\| e\.code === 'not_on_roster'/, 'a replaced link goes back to the list, saying why');
  assert.match(src, /'🔗 Links & PINs'/);
  assert.match(src, /root\.confirm\('Make a new link and PIN for '/, 'a new link is asked about first');
  // The printed cards are built with DOM calls, never markup.
  const cards = src.slice(src.indexOf('function printCards'), src.indexOf('THE ROOM'));
  assert.doesNotMatch(cards, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(cards, /createElementNS|qrSvgNode\(doc/);
  assert.match(html, /passCode: function \(\) \{ return window\.LiveClass\.pure\.passFromSearch\(location\.search\); \}/);
  assert.match(html, /qrMatrix: function \(text\)/);
  assert.match(css, /\.vcPassRow/);
  assert.match(css, /\.vcPinIn/);
});

test('📞 Zoom hybrid: the answer-only phone receives nothing and sends nothing', () => {
  const prefs = P.cleanPrefs({ answerOnly: true });
  assert.equal(prefs.answerOnly, true);
  assert.equal(P.cleanPrefs({}).answerOnly, false);
  assert.equal(P.cleanPrefs({ answerOnly: 'yes' }).answerOnly, false, 'only true switches it on');
  for (const src of ['camera', 'screen', 'microphone', 'screen_audio']) {
    assert.equal(P.wantTrack('student', prefs, 't:abc', src), false, 'an answer-only phone takes no ' + src + ' (the child hears it in Zoom)');
    assert.equal(P.wantTrack('teacher', prefs, 'r:abc', src), true, 'the teacher is never answer-only');
  }
  assert.equal(P.wantTrack('student', P.cleanPrefs({}), 't:abc', 'screen_audio'), true, 'a child here hears the Zoom room');
  assert.equal(P.wantTrack('student', P.cleanPrefs({ lowData: true }), 't:abc', 'screen_audio'), true, 'low data keeps the Zoom room (it is sound)');
  assert.equal(P.cleanPrefs({ zoomGain: 5 }).zoomGain, 2);
  assert.equal(P.cleanPrefs({ zoomGain: -1 }).zoomGain, 0);
  assert.equal(P.cleanPrefs({}).zoomGain, 1);
  assert.equal(P.cleanPrefs({}).zoomDuck, true);
  assert.equal(P.cleanPrefs({ zoomDuck: false }).zoomDuck, false);
});

test('📞 Zoom hybrid: the &zoom link', () => {
  const code = 'fam1_kid2.3.abcdefghijklmnop';
  assert.equal(P.zoomFromSearch('?live=' + code + '&zoom'), true);
  assert.equal(P.zoomFromSearch('?zoom=1&live=' + code), true);
  assert.equal(P.zoomFromSearch('?live=' + code), false);
  assert.equal(P.zoomFromSearch('?zoom=0'), false);
  assert.equal(P.zoomFromSearch('?zoomy'), false, 'a key that only starts with zoom is not it');
  assert.equal(P.zoomFromSearch(''), false);
  assert.equal(P.zoomLink('https://x.test/anskey/?live', code), 'https://x.test/anskey/?live=' + encodeURIComponent(code) + '&zoom');
  assert.equal(P.zoomLink('https://x.test/anskey/?live', 'bad'), '', 'no link without a real code');
  assert.equal(P.passFromSearch('?live=' + code + '&zoom'), code, 'the code still reads with &zoom after it');
});

test('📞 Zoom hybrid: capture asks for no voice processing and leaves this page out', () => {
  const d = plain(P.zoomCaptureConstraints('display'));
  assert.equal(d.audio.echoCancellation, false);
  assert.equal(d.audio.noiseSuppression, false);
  assert.equal(d.audio.autoGainControl, false);
  assert.equal(d.audio.suppressLocalAudioPlayback, true, 'the page’s own sound is never captured');
  assert.equal(d.restrictOwnAudio, true);
  assert.equal(d.systemAudio, 'include');
  assert.equal(d.selfBrowserSurface, 'exclude', 'Ans Key itself is not offered as the Zoom window');
  assert.ok(d.video, 'Chrome needs a picture with a window share; it is never published');
  const i = plain(P.zoomCaptureConstraints('input', 'dev-1'));
  assert.equal(i.video, false);
  assert.deepEqual(i.audio.deviceId, { exact: 'dev-1' });
  assert.equal(i.audio.echoCancellation, false);
  assert.equal(plain(P.zoomCaptureConstraints('input', '')).audio.deviceId, undefined);
});

test('📞 Zoom hybrid: the duck and the meter', () => {
  assert.equal(P.duckGain(false, 1000, 0, 1), 1);
  assert.equal(P.duckGain(true, 1000, 0, 1), P.ZOOM.duck);
  assert.equal(P.duckGain(false, 1000, 1500, 1), P.ZOOM.duck, 'held down a little after a child stops');
  assert.equal(P.duckGain(false, 2000, 1500, 1), 1);
  assert.equal(P.duckGain(false, 0, 0, 1.5), 1.5);
  assert.equal(P.duckGain(true, 0, 0, 2), Math.round(2 * P.ZOOM.duck * 1000) / 1000);
  assert.equal(P.duckGain(false, 0, 0, 9), 2, 'never louder than double');
  assert.equal(P.duckGain(false, 0, 0, 'x'), 1);
  assert.equal(P.rmsLevel([]), 0);
  assert.equal(P.rmsLevel([0.5, -0.5, 0.5, -0.5]), 0.5);
  assert.equal(P.rmsLevel([3, 3]), 1);
});

test('📞 Zoom hybrid: what a sound input probably is', () => {
  assert.equal(P.loopbackHint('BlackHole 2ch (Virtual)').kind, 'loopback');
  assert.equal(P.loopbackHint('CABLE Output (VB-Audio Virtual Cable)').kind, 'loopback');
  assert.equal(P.loopbackHint('Stereo Mix (Realtek Audio)').kind, 'loopback');
  assert.equal(P.loopbackHint('MacBook Pro Microphone').kind, 'mic');
  assert.equal(P.loopbackHint('Default - Headset (AirPods)').kind, 'mic');
  assert.equal(P.loopbackHint('').kind, 'unknown');
  assert.equal(P.loopbackHint('Scarlett 2i2 USB').kind, 'other');
  for (const k of ['loopback', 'mic', 'unknown', 'other']) assert.ok(P.loopbackHint(k === 'loopback' ? 'blackhole' : k === 'mic' ? 'mic' : k === 'unknown' ? '' : 'x').note.length > 20);
  assert.equal(P.isZoomFeed('t:abc', 'screen_audio', 'zoom'), true);
  assert.equal(P.isZoomFeed('r:abc', 'screen_audio', 'zoom'), false);
  assert.equal(P.isZoomFeed('t:abc', 'microphone', 'zoom'), false);
});

test('📞 Zoom hybrid: the setup guide', () => {
  for (const k of ['mac', 'windows']) {
    const g = P.ZOOM_GUIDE[k];
    assert.ok(g.title && g.steps.length >= 4);
    const all = g.steps.join(' ');
    assert.match(all, /Share sound/, 'Zoom gets the class through Share sound');
    assert.match(all, /headphones/i, 'headphones stop the speakers looping back');
    assert.match(all, /📱 Zoom link/);
  }
  assert.match(P.ZOOM_GUIDE.mac.steps.join(' '), /BlackHole/);
  assert.match(P.ZOOM_GUIDE.windows.steps.join(' '), /VB-CABLE/);
  assert.equal(P.guideFor('Win32'), 'windows');
  assert.equal(P.guideFor('Windows'), 'windows');
  assert.equal(P.guideFor('MacIntel'), 'mac');
  assert.equal(P.guideFor(''), 'mac');
});

test('📞 Zoom hybrid: the people record carries how a child joined', () => {
  let s = P.emptySession(1, 'WED-2', 1000);
  s = P.personJoined(s, { identity: 'r:abc', name: 'Amy Tan', kind: 'roster' }, 1000);
  assert.equal(s.people['r:abc'].via, '');
  s = P.personJoined(s, { identity: 'r:abc', via: 'zoom' }, 1200);
  assert.equal(s.people['r:abc'].via, 'zoom');
  assert.equal(s.people['r:abc'].name, 'Amy Tan', 'the name is kept');
  s = P.personJoined(s, { identity: 'r:abc', name: 'Amy Tan' }, 1300);
  assert.equal(s.people['r:abc'].via, 'zoom', 'a rejoin without a word keeps it');
  s = P.personJoined(s, { identity: 'r:abc', via: '' }, 1400);
  assert.equal(s.people['r:abc'].via, '');
});

test('📞 Zoom hybrid: the window wires it as published, recorded and stopped', () => {
  assert.match(src, /source: LK\.Track\.Source\.ScreenShareAudio, name: ZOOM\.name, dtx: false/);
  assert.match(src, /md\.getDisplayMedia\(ask\)/);
  assert.match(src, /stopShareTrack\(\);\n      stopZoom\(true\);/, 'a disconnect takes Zoom out');
  assert.match(src, /h\.setAudio\('zoom'/, 'the recording carries the Zoom room');
  assert.match(src, /sendTeacher\(S\.prefs\.answerOnly \? \{ t: 'hello', zoom: true \}/);
  assert.match(src, /msg\.t === 'hello'\) return onHello\(from, msg\)/);
  assert.match(src, /S\.prefs\.cameraOff !== true && !S\.prefs\.answerOnly/, 'an answer-only phone never turns its camera on');
  assert.match(src, /'vcTag zoom', '📱 Zoom'/);
  const panel = src.slice(src.indexOf('function paintZoom'), src.indexOf('THE ROOM') > src.indexOf('function paintZoom') ? src.indexOf('THE ROOM') : src.length);
  assert.doesNotMatch(panel, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.match(css, /\.vcZoomSteps/);
  assert.match(css, /\.vcTag\.zoom/);
});

/* ---------- 📈 performance tracking (v1.216.0) ---------- */
function markedLesson() {
  let s = lesson();
  s.epoch = 1700000000000;
  s.startedAt = Date.UTC(2026, 10, 18, 7, 0);     // Wed 18 Nov 2026, 3:00 PM in Singapore
  s.people['r:famA_s1'].joinedAt = Date.UTC(2026, 10, 18, 7, 2);
  s.people['r:famA_s1'].since = s.people['r:famA_s1'].joinedAt;
  s.people['g:anon1'].since = s.startedAt;
  s.questions.forEach((q, i) => { q.at = s.startedAt + (i + 1) * 5 * 60000; });
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, s.questions[0].at + 20000).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a2', v: '100' }, s.questions[1].at + 40000).session;
  s.questions.forEach(q => P.confirmPlan(s, q).forEach(row => { s.answers[q.id][row.identity].ok = row.ok; }));
  return s;
}

test('📈 focus: only ever goes up, capped, and only for people in the lesson', () => {
  let s = lesson();
  s = P.personFocus(s, 'r:famA_s1', { away: 90000, n: 2 }, 5000);
  assert.equal(s.people['r:famA_s1'].away, 90000);
  assert.equal(s.people['r:famA_s1'].awayN, 2);
  const same = P.personFocus(s, 'r:famA_s1', { away: 1000, n: 1 }, 6000);
  assert.equal(same, s, 'an older, smaller report changes nothing');
  s = P.personFocus(s, 'r:famA_s1', { away: 1e12, n: 3 }, 7000);
  assert.equal(s.people['r:famA_s1'].away, 6 * 3600 * 1000, 'capped');
  assert.equal(P.personFocus(s, 'r:nobody_x', { away: 5 }, 1), s);
  // Survives the clean of a saved record.
  s = P.personLeft(s, 'r:famA_s1', 9000);
  assert.equal(s.people['r:famA_s1'].awayN, 3);
});

test('📈 performance: join time, answer speed, focus and score are measured, never guessed', () => {
  let s = markedLesson();
  const end = s.startedAt + 62 * 60000;
  s = P.personFocus(s, 'r:famA_s1', { away: 6 * 60000, n: 2 }, end);
  const f = P.performance(s, 'r:famA_s1', end);
  assert.equal(f.joinedClock, '3:02 PM');
  assert.equal(f.minutes, 60);
  assert.equal(f.asked, 3);
  assert.equal(f.answered, 2);
  assert.equal(f.answeredPct, 67);
  assert.equal(f.scorePct, 100, 'two marked, both right');
  assert.equal(f.avgSecs, 30, '(20 s + 40 s) / 2');
  assert.equal(f.focusPct, 90, '6 of 60 minutes away');
  assert.equal(f.awayTimes, 2);
  assert.equal(P.levelWord('focus', 90), 'Fully focused');
  assert.equal(P.levelWord('score', 50), 'Fair');
  assert.equal(P.secondsWords(95), '1 min 35 s');
  // A 📱 Zoom answer phone is not judged on focus.
  s = P.personJoined(s, { identity: 'r:famA_s1', via: 'zoom' }, end);
  assert.equal(P.performance(s, 'r:famA_s1', end).focusPct, null);
  // Provisional marks never become a score.
  const raw = lesson();
  const r2 = P.recordAnswer(raw, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1 }, 9000).session;
  assert.equal(P.performance(r2, 'r:famA_s1', 60000).scorePct, null);
});

test('📈 progress book: one row per lesson per child, replaced on re-save, newest twelve kept', () => {
  let book = null;
  for (let i = 0; i < 14; i++) {
    const s = markedLesson();
    s.epoch = 1700000000000 + i;
    s.startedAt += i * 7 * 86400000;
    book = P.progressMerge(book, s, s.startedAt + 3600000);
  }
  const rows = book.students['r:famA_s1'].rows;
  assert.equal(rows.length, 12);
  assert.equal(rows[0].e, 1700000000002, 'the oldest two fell off');
  assert.equal(book.students['r:famA_s1'].name, 'Ethan Lim');
  assert.equal(book.students['t:teacher'], undefined);
  // Saving the same lesson again replaces its row.
  const again = markedLesson(); again.epoch = 1700000000013; again.startedAt += 13 * 7 * 86400000;
  assert.equal(P.progressMerge(book, again, again.startedAt + 3600000).students['r:famA_s1'].rows.length, 12);
  // History leaves out this lesson and keeps the last five, oldest first.
  const h = P.historyFor(book, 'r:famA_s1', 1700000000013, 5);
  assert.equal(h.length, 5);
  assert.ok(h.every(x => x.e !== 1700000000013));
  assert.ok(h[0].e < h[4].e);
  assert.match(P.historyLines(h)[0], /^Wed \d+ \w+ · answered 2 of 3 · 2 of 2 right \(100%\)/);
  // A broken book is cleaned, never trusted.
  const dirty = P.progressMerge({ students: { 'x:bad': { rows: [{ e: 1 }] }, 'r:a_b': { name: '<b>', rows: [{ e: 'no' }, { e: 9, q: 1e9 }] } } }, null, 0);
  assert.equal(dirty.students['x:bad'], undefined);
  assert.equal(dirty.students['r:a_b'].rows.length, 1);
  assert.equal(dirty.students['r:a_b'].rows[0].q, 500);
});

test('📈 trend: better / lower / the same as the recent lessons', () => {
  const hist = [{ e: 1, d: 1, q: 4, a: 4, r: 2, h: 0, k: 4, f: -1, m: 50, s: -1 }, { e: 2, d: 2, q: 4, a: 4, r: 2, h: 0, k: 4, f: -1, m: 50, s: -1 }];
  assert.equal(P.trendOf(hist, { scorePct: 80 }), 'up');
  assert.equal(P.trendOf(hist, { scorePct: 30 }), 'down');
  assert.equal(P.trendOf(hist, { scorePct: 52 }), 'same');
  assert.equal(P.trendOf(hist.slice(0, 1), { scorePct: 90 }), '', 'one lesson is not a trend');
});

test('📈 the report: tracking lines and recent lessons in the words, a card in the email', () => {
  let s = markedLesson();
  const end = s.startedAt + 62 * 60000;
  s = P.personFocus(s, 'r:famA_s1', { away: 6 * 60000, n: 2 }, end);
  s.people['r:famA_s1'].name = 'Ethan <Lim>';
  s.notes = { 'r:famA_s1': 'Great <work>' };
  const hist = [{ e: 1, d: Date.UTC(2026, 10, 11, 7), q: 4, a: 3, r: 1, h: 1, k: 3, f: 80, m: 55, s: 40 }];
  const text = P.reportText(s, 'r:famA_s1', end, 'Polymath Learning Centre', hist);
  assert.match(text, /Joined the class at 3:02 PM/);
  assert.match(text, /Average time to answer: 30 seconds/);
  assert.match(text, /Focus: on the class screen 90% of the time \(left it 2 times\)/);
  assert.match(text, /Recent live lessons:\n  Wed 11 Nov · answered 3 of 4 · 1 of 3 right, 1 partly \(50%\) · focus 80%/);
  // Without history (and for old callers) the report still reads well.
  assert.doesNotMatch(P.reportText(s, 'r:famA_s1', end, 'Polymath Learning Centre'), /Recent live lessons/);
  const html = P.reportCardHtml(s, 'r:famA_s1', end, 'Polymath Learning Centre', hist);
  assert.equal(html.includes('<Lim>'), false, 'names are escaped');
  assert.equal(html.includes('<work>'), false, 'notes are escaped');
  assert.match(html, /Ethan &lt;Lim&gt;/);
  assert.match(html, /90%/);
  assert.match(html, /Fully focused/);
  assert.match(html, /Recent live lessons/);
  assert.match(html, /\((?:today|this lesson)\)/);
  assert.match(html, /How we measure/);
  assert.equal(P.reportCardHtml(s, 'r:nobody_x', end), '');
});

test('📈 the glue keeps the progress book, sends from admin@ and opens the PIN tab from /live', () => {
  assert.match(html, /collection\('liveClassProgress'\)\.doc\('main'\)/);
  assert.match(html, /loadProgress: liveClassLoadProgress/);
  assert.match(html, /saveProgress: liveClassSaveProgress/);
  assert.match(html, /liveClassCall\('report', body\)/);
  assert.match(html, /startTab: function/);
  assert.match(src, /msg\.t === 'focus'\) return onFocus/);
  assert.match(src, /'✉ Test to me'/);
});

/* ---------- 🔤 fill in the keywords + 🔒 hidden answers (v1.215.0) ---------- */
test('clozeFrom: tapped words become blanks, side-by-side words are one blank, punctuation stays', () => {
  const text = 'Plants make food by photosynthesis, using light energy from the Sun.';
  const toks = P.clozeTokens(text);
  const idx = w => toks.findIndex(t => t.word && t.core === w);
  const picks = {}; [idx('photosynthesis'), idx('light'), idx('energy')].forEach(i => { picks[i] = true; });
  const cz = plain(P.clozeFrom(text, picks));
  assert.deepEqual(cz.parts, ['Plants make food by ', 0, ', using ', 1, ' from the Sun.']);
  assert.deepEqual(cz.keys, [['photosynthesis'], ['light energy']]);
  assert.equal(P.clozeFrom(text, {}), null, 'no blanks, no question');
  assert.equal(P.clozeText(cz.parts, ['photosinthesis', '']), 'Plants make food by [photosinthesis], using [___] from the Sun.');
  // A word with a comma after it ends its blank: the next tapped word is a new blank.
  const t2 = 'heat, light and sound';
  const k2 = P.clozeTokens(t2); const p2 = {};
  k2.forEach((t, i) => { if (t.word && (t.core === 'heat' || t.core === 'light')) p2[i] = true; });
  assert.deepEqual(plain(P.clozeFrom(t2, p2)).keys, [['heat'], ['light']]);
});

test('pickKeywords lights the AI keywords, phrases included, case and punctuation ignored', () => {
  const text = 'The Sun gives LIGHT energy; plants trap it in chlorophyll.';
  const toks = P.clozeTokens(text);
  const picks = P.pickKeywords(text, ['light energy', 'Chlorophyll', 'not there']);
  const words = Object.keys(picks).map(i => toks[i].core);
  assert.deepEqual(words, ['LIGHT', 'energy', 'chlorophyll']);
});

test('a keyword question: the student gets the gaps, never the words or the full answer', () => {
  const q = P.cleanQuestion({ id: 'q9', kind: 'cloze', text: 'Explain how plants make food.', parts: ['Plants use ', 0, ' to make food by ', 1, '.'],
    keys: [['light energy'], ['photosynthesis']], model: 'Plants use light energy to make food by photosynthesis.', to: 'all' });
  assert.equal(q.kind, 'cloze');
  assert.deepEqual(plain(q.keys), [['light energy'], ['photosynthesis']]);
  const sq = plain(P.questionForStudent(q));
  assert.deepEqual(sq.parts, ['Plants use ', 0, ' to make food by ', 1, '.']);
  assert.equal(sq.keys, undefined);
  assert.equal(sq.model, undefined);
  assert.equal(JSON.stringify(sq).includes('photosynthesis'), false, 'no hidden word anywhere in what is sent');
  // Rebuilt on the student's device through the same door.
  assert.equal(P.cleanQuestion(sq).kind, 'cloze');
  assert.equal(P.cleanQuestion({ id: 'q8', kind: 'cloze', parts: ['no gaps'] }), null);
});

test('keyword marking: exact words are ✓ at once, anything else goes to the AI, never ✗ by the key', () => {
  const q = P.cleanQuestion({ id: 'q9', kind: 'cloze', text: 'x', parts: ['A ', 0, ' and ', 1], keys: [['light energy'], ['photosynthesis']] });
  assert.deepEqual(plain(P.cleanAnswer('cloze', ['Light energy ', 'Photosynthesis.'])), ['Light energy', 'Photosynthesis.']);
  assert.equal(P.cleanAnswer('cloze', ['', ' ']), null);
  assert.equal(P.cleanAnswer('cloze', 'text'), null);
  assert.equal(P.autoMark(q, ['Light energy', 'photosynthesis.']), true);
  assert.equal(P.autoMark(q, ['sunlight', 'photosynthesis']), null, 'a different word is the AI\'s to judge');
  const e1 = { aid: 'a1', v: ['sunlight', 'photosynthesis'], auto: null, ok: null };
  assert.equal(P.needsAiMark(q, e1), true);
  assert.equal(P.needsAiMark(q, Object.assign({}, e1, { auto: true })), false);
  assert.equal(P.answerText(q, ['sunlight', '']), 'A [sunlight] and [___]');
  // Through the teacher's record, like any answer.
  let s = P.emptySession(1, 'MON-1', 0);
  s.questions = [Object.assign({}, q, { open: true })];
  const r = P.recordAnswer(s, 'r:fam_s1', { qid: 'q9', aid: 'a1', v: ['light energy', 'photosynthesis'] }, 5);
  assert.equal(r.fresh, true);
  assert.equal(r.entry.auto, true);
});

test('hidden answers: cleaned rows, and each form of question built from one', () => {
  const items = plain(P.cleanKeyItems({ items: [
    { page: 1, number: 'Question 3', kind: 'open', question: 'Why did the ice melt?', answer: 'Heat gained', model: 'The ice gained heat from the warmer metal tray and melted.', keywords: ['gained heat', 'metal'] },
    { page: 1, number: '1', kind: 'mcq', question: 'Which is a conductor?', option: 'B', answer: 'Copper', options: ['(1) Wood', '(2) Copper'] },
    { page: 2, number: '4', answer: '', model: '' },
    'junk'
  ] }));
  assert.equal(items.length, 2);
  assert.equal(items[0].number, '3');
  assert.deepEqual(items[1].options, ['Wood', 'Copper']);
  const open = plain(P.keyItemCompose(items[0], 'open'));
  assert.equal(open.kind, 'open'); assert.equal(open.hideModel, true);
  assert.match(open.model, /gained heat/);
  const cz = plain(P.keyItemCompose(items[0], 'cloze'));
  assert.equal(cz.kind, 'cloze');
  const toks = P.clozeTokens(cz.model);
  assert.deepEqual(Object.keys(cz.gapPick).map(i => toks[i].core), ['gained', 'heat', 'metal']);
  const mcq = plain(P.keyItemCompose(items[1], 'asis'));
  assert.equal(mcq.kind, 'mcq'); assert.equal(mcq.answer, 1);
});

test('hidden answers never travel in the room: only the teacher\'s panel reads them', () => {
  // The hidden key is read through env.hiddenKey on the teacher's side only;
  // nothing in a message to students names it.
  assert.equal(/t: 'q', q: questionForStudent\(q\)/.test(src), true);
  assert.equal(/hiddenKey[^\n]*send\(/.test(src), false);
  assert.match(html, /liveKeys/);
});

/* ---------- 👀 leaving the lesson screen (v1.217.0) ---------- */
test('👀 personLeave: left, back, a lost "left", photos apart, and the list is capped', () => {
  let s = lesson();
  s = P.personLeave(s, 'r:famA_s1', { out: true, k: 'away' }, 10000);
  assert.equal(P.isAwayNow(s.people['r:famA_s1']), true);
  assert.equal(P.personLeave(s, 'r:famA_s1', { out: true }, 11000), s, 'already away: nothing new');
  s = P.personLeave(s, 'r:famA_s1', { out: false, ms: 30000 }, 40000);
  assert.deepEqual(plain(s.people['r:famA_s1'].leaves), [{ at: 10000, ms: 30000, k: 'away' }]);
  // The "left" was lost on weak wifi: the "back" alone records it.
  s = P.personLeave(s, 'r:famA_s1', { out: false, ms: 5000 }, 100000);
  assert.deepEqual(plain(s.people['r:famA_s1'].leaves[1]), { at: 95000, ms: 5000, k: 'away' });
  s = P.personLeave(s, 'r:famA_s1', { out: true, k: 'photo' }, 200000);
  s = P.personLeave(s, 'r:famA_s1', { out: false, ms: 20000, k: 'photo' }, 220000);
  const sum = P.leaveSummary(s, 'r:famA_s1', 300000);
  assert.equal(sum.count, 2, 'a photo is not leaving');
  assert.equal(sum.photos, 1);
  assert.equal(sum.totalMs, 35000);
  assert.equal(sum.longestMs, 30000);
  assert.equal(sum.awayNow, false);
  assert.equal(P.personLeave(s, 'r:nobody_x', { out: true }, 1), s);
  assert.equal(P.personLeave(s, 'r:famA_s1', { out: 'maybe' }, 1), s);
  let many = lesson();
  for (let i = 0; i < 70; i++) many = P.personLeave(many, 'g:anon1', { out: false, ms: 3000 }, 10000 + i * 10000);
  assert.equal(many.people['g:anon1'].leaves.length, 60);
});

test('👀 an answer says the child left during the question, and how soon after coming back they sent it', () => {
  const log = [{ from: 1000, to: 4000, k: 'away' }, { from: 20000, to: 50000, k: 'away' }, { from: 52000, to: 60000, k: 'photo' }, { from: 90000, to: 95000, k: 'away' }];
  const o = P.outForAnswer(log, 10000, 62000);
  assert.deepEqual(plain(o), { n: 1, ms: 30000, back: 12 }, 'only the leave inside the question counts, photos never');
  assert.equal(P.outForAnswer(log, 60000, 80000), null, 'nothing while it was open');
  assert.deepEqual(plain(P.outForAnswer([{ from: 5000, to: 0, k: 'away' }], 1000, 9000)), { n: 1, ms: 4000, back: 0 }, 'still away while answering');
  assert.match(P.outWords(o), /left the lesson once during this question \(30 seconds\), answered 12 seconds after coming back/);
  assert.equal(P.outWords(null), '');
  // The teacher's device keeps it on the answer, cleaned.
  let s = lesson();
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 1, out: { n: 2, ms: 45000, back: 7, evil: '<x>' } }, 5000).session;
  assert.deepEqual(plain(s.answers.q1['r:famA_s1'].out), { n: 2, ms: 45000, back: 7 });
  s = P.recordAnswer(s, 'g:anon1', { qid: 'q1', aid: 'a2', v: 0, out: { n: 0 } }, 5000).session;
  assert.equal(s.answers.q1['g:anon1'].out, undefined, 'no leaves, no flag');
  assert.equal(P.leaveSummary(s, 'r:famA_s1', 6000).flagged, 1);
});

test('👀 the window: blur and focus are watched, photos are excused, the teacher is told', () => {
  assert.match(src, /root\.addEventListener\('blur'/);
  assert.match(src, /document\.hasFocus\(\)/);
  assert.match(src, /focusPhotoSoon\(\); file\.click\(\)/);
  assert.match(src, /left the lesson screen\.'/);
  assert.match(src, /out: e\.out \|\| undefined/);
  assert.match(src, /your teacher can see when you leave it/);
  assert.match(css, /\.vcTile\.vcOutNow::before/);
});

/* ---------- 🙋 attendance and absence alerts (v1.218.0) ---------- */
test('🙋 who joined: roster children only, with their first join time', () => {
  const s = lesson();
  assert.deepEqual(plain(P.attJoinedMap(s)), { famA_s1: 1000 }, 'the trial guest and the teacher are not on the class list');
  assert.deepEqual(plain(P.attJoinedMap(null)), {});
});

test('🙋 who would be emailed: not here, not told, with an address, not skipped or marked absent', () => {
  const data = { taken: true, mode: 'auto', students: [
    { id: 'a_1', name: 'Amy', here: true },
    { id: 'b_2', name: 'Ben' },
    { id: 'c_3', name: 'Cai', late: 5 },
    { id: 'd_4', name: 'Dan', noEmail: true },
    { id: 'e_5', name: 'Eve', mark: 'absent' },
    { id: 'f_6', name: 'Fay' },
    { id: 'g_7', name: 'Gus' }
  ] };
  assert.deepEqual(plain(P.attPending(data, { f_6: true }, { g_7: 9 })).map(r => r.id), ['b_2'], 'Gus has just joined on this device');
  assert.deepEqual(plain(P.attPending({ ...data, mode: 'off' }, {}, {})), []);
  assert.deepEqual(plain(P.attPending({ taken: false }, {}, {})), []);
  assert.equal(P.namesWords(['Amy']), 'Amy');
  assert.equal(P.namesWords([{ name: 'Amy' }, { name: 'Ben' }, { name: 'Cai' }]), 'Amy, Ben and Cai');
});

test('🙋 each child\'s line in the teacher\'s list', () => {
  const t = Date.UTC(2027, 0, 13, 9, 2);
  assert.equal(P.attStatus({ id: 'a', joinedAt: t }).word, '✓ Joined 5:02 PM');
  assert.equal(P.attStatus({ id: 'a', mark: 'here' }).word, '✋ Marked here');
  assert.equal(P.attStatus({ id: 'a', late: t }).word, '✉ Not joined · parent emailed 5:02 PM');
  assert.equal(P.attStatus({ id: 'a', late: t, catchup: t }).cls, 'absent');
  assert.equal(P.attStatus({ id: 'a', noEmail: true }).word, '⏳ Not joined · no parent email on file');
  assert.equal(P.attStatus({ id: 'a' }, { a: t }).cls, 'here', 'joined on this device since the last check');
});

test('🙋 a missed lesson reads as absent in a report, never as zero, and never enters the progress book', () => {
  const d1 = Date.UTC(2027, 0, 6, 9, 0), d2 = Date.UTC(2027, 0, 13, 9, 0), today = Date.UTC(2027, 0, 20, 9, 0);
  const hist = [{ e: 11, d: d1, q: 4, a: 4, r: 3, h: 0, k: 4, f: 90, m: 100, s: 20 }];
  const merged = plain(P.historyWithAbsences(hist, [{ d: d2, l: 'Wed 5:00pm · P5 Science' }, { d: d1, l: 'x' }, { d: today, l: 'today' }], today, 5));
  assert.equal(merged.length, 2, 'a mark on a day with a lesson row loses; today is not history');
  assert.equal(merged[1].x, 1);
  assert.equal(merged[1].q, 0);
  const lines = P.historyLines(merged);
  assert.match(lines[1], /absent \(missed this lesson\)/);
  assert.doesNotMatch(lines[1], /answered|min in class/);
  assert.equal(P.trendOf([merged[1], merged[1], merged[0]], { scorePct: 10 }), '', 'absences are not lessons to compare with');
  // A report card shows the word Absent for that lesson.
  const s = lesson();
  const card = P.reportCardHtml(s, 'r:famA_s1', 9000, 'Polymath', merged);
  assert.match(card, />Absent</);
  // The book keeps lessons the child was in only.
  const book = P.progressMerge({ v: 1, students: { 'r:famA_s1': { name: 'Ethan', rows: merged } } }, null, 0);
  assert.equal(book.students['r:famA_s1'].rows.length, 1);
  assert.equal(book.students['r:famA_s1'].rows[0].x, undefined);
});

test('🙋 the window: the banner, the countdown, the People list, the settings and the close', () => {
  assert.match(src, /call\('attendance', body\)/);
  assert.match(src, /ATT_COUNTDOWN_MS = 60000/);
  assert.match(src, /Their parents are emailed in ' \+ secs \+ ' s/);
  assert.match(src, /'✋ Mark here'/);
  assert.match(src, /call\('close', closeBody\)/);
  assert.match(src, /attendanceTick\(false\);/);
  assert.match(src, /paintAttSettings\(opts, st\)/);
  assert.match(src, /paintAttendance\(box\);/);
  assert.match(src, /paintAbsentNote\(box\);/);
  assert.match(css, /\.vcAttBanner \{/);
  assert.match(css, /:root\[data-theme="dark"\] \.vcAttBanner/);
  assert.match(html, /loadAbsences: liveClassLoadAbsences/);
  assert.match(html, /x\.kind !== 'attendance-day'/);
});

/* ---------- 🎟 a trial student's own live link (v1.219.0) ---------- */
test('🎟 the trial link is read from ?live&trial= by shape only', () => {
  assert.equal(P.trialFromSearch('?live&trial=ABC234.CnXQrsTQ2yQ7Xyyk'), 'ABC234.CnXQrsTQ2yQ7Xyyk');
  assert.equal(P.trialFromSearch('?trial=ABC234.CnXQrsTQ2yQ7Xyyk&live'), 'ABC234.CnXQrsTQ2yQ7Xyyk');
  assert.equal(P.trialFromSearch('?live&trial=ABC234.CnXQrsTQ2yQ7Xyyk&zoom'), 'ABC234.CnXQrsTQ2yQ7Xyyk');
  assert.equal(P.trialFromSearch('?live'), '');
  assert.equal(P.trialFromSearch('?live&trial=abc234.CnXQrsTQ2yQ7Xyyk'), '');
  assert.equal(P.trialFromSearch('?live&trial=ABC234.short'), '');
  assert.equal(P.trialFromSearch('?live&trial=%E0%A4%A'), '');
  assert.equal(P.cleanTrialCode(' ABC234.CnXQrsTQ2yQ7Xyyk '), 'ABC234.CnXQrsTQ2yQ7Xyyk');
  assert.equal(P.passFromSearch('?live&trial=ABC234.CnXQrsTQ2yQ7Xyyk'), '', 'never read as a personal link');
});

test('🎟 the window joins a trial link as trialpass and waits for its own class', () => {
  assert.match(src, /kind: 'trialpass', code: pick\.code/);
  assert.match(src, /var tcode = trialNow\(\);\s*if \(tcode\) return checkTrialCode\(tcode\);/);
  assert.match(src, /call\('trial', \{ code: code \}\)/);
  assert.match(src, /e\.code === 'trial_other_class'/);
  assert.match(src, /S\.mode === 'trialwait'\) openStudent\(\)/);
});

/* ---------- 🎙 the teacher's speech and questions made from it (v1.222.0) ---------- */
test('🎙 a transcript line is cleaned: words only, stock "Thank you." from silence dropped', () => {
  assert.equal(P.cleanTalkText('  Plants   have roots,\nstems and leaves. '), 'Plants have roots, stems and leaves.');
  for (const junk of ['Thank you.', 'Thanks for watching!', 'you', '...', '♪♪', '[Music]', '(silence)', 'Subtitles by the Amara.org community', '  ', '?!']) {
    assert.equal(P.cleanTalkText(junk), '', JSON.stringify(junk));
  }
  assert.equal(P.cleanTalkText('Thank you, Amy, that is a good answer.'), 'Thank you, Amy, that is a good answer.', 'a real sentence that starts with thank you stays');
  assert.equal(P.cleanTalkText('x'.repeat(2000)).length, P.TALK.segChars);
  assert.equal(P.cleanTalkSeg({ t: 0, x: 'hello there' }), null, 'a line needs a time');
  const seg = plain(P.cleanTalkSeg({ t: 1000, e: 500, x: 'Roots take in water.', src: 'evil' }));
  assert.equal(seg.e, 1000, 'an end before the start is the start');
  assert.equal(seg.src, 'ai');
  assert.match(seg.id, /^s/);
});

test('🎙 talkAdd keeps time order, drops a repeat and is capped', () => {
  let list = [];
  list = P.talkAdd(list, { id: 'a', t: 2000, e: 3000, x: 'Second.' });
  list = P.talkAdd(list, { id: 'b', t: 1000, e: 1900, x: 'First.' });
  list = P.talkAdd(list, { id: 'c', t: 4000, e: 5000, x: 'Third.' });
  assert.deepEqual(plain(list).map(s => s.x), ['First.', 'Second.', 'Third.']);
  assert.equal(P.talkAdd(list, { id: 'c', t: 4000, e: 5000, x: 'Third.' }).length, 3, 'the same piece twice is one line');
  assert.equal(P.talkAdd(list, { id: 'z', t: 9000, e: 9500, x: 'third.' }).length, 3, 'the recogniser repeating itself is one line');
  assert.equal(P.talkAdd(list, { id: 'z', t: 90000, e: 90500, x: 'third.' }).length, 4, 'the same words much later are said again');
  assert.equal(P.talkAdd(list, { id: 'j', t: 6000, x: 'Thank you.' }).length, 3, 'junk is not added');
  let big = [];
  for (let i = 0; i < 600; i++) big = P.talkAdd(big, { id: 'k' + i, t: 1000 + i * 1000, x: 'Line number ' + i + ' about plants and their parts.' });
  assert.ok(big.length <= P.TALK.lines, 'at most ' + P.TALK.lines + ' lines');
  assert.equal(big[big.length - 1].x, 'Line number 599 about plants and their parts.', 'the newest is kept');
  assert.ok(big.reduce((n, s) => n + s.x.length + 1, 0) <= P.TALK.keepChars);
  assert.deepEqual(plain(P.cleanTalk([{ t: 5, x: 'b' + 'ee' }, null, { t: 1, x: 'aa' }, { t: 'x', x: 'no' }])).map(s => s.x), ['aa', 'bee']);
});

test('🎙 talkWindow: picked lines first, else the last N minutes, newest end kept', () => {
  const min = 60000;
  const list = [
    { id: 'a', t: 1 * min, e: 1 * min + 5000, x: 'Today we learn about plant parts.' },
    { id: 'b', t: 6 * min, e: 6 * min + 5000, x: 'The roots hold the plant in the soil.' },
    { id: 'c', t: 9 * min, e: 9 * min + 5000, x: 'The roots also take in water.' }
  ].map(x => P.cleanTalkSeg(x));
  const recent = P.talkWindow(list, { minutes: 2, now: 10 * min });
  assert.equal(recent.text, 'The roots also take in water.');
  assert.equal(recent.how, 'recent');
  assert.equal(P.talkWindow(list, { minutes: 5, now: 10 * min }).lines, 2);
  const picked = P.talkWindow(list, { ids: { a: true, c: true }, minutes: 1, now: 10 * min });
  assert.equal(picked.text, 'Today we learn about plant parts. The roots also take in water.');
  assert.equal(picked.how, 'picked');
  assert.equal(P.talkWindow(list, { ids: {}, minutes: 2, now: 10 * min }).how, 'recent', 'nothing picked falls back to the recent minutes');
  const long = [];
  for (let i = 0; i < 200; i++) long.push(P.cleanTalkSeg({ id: 'l' + i, t: 1000 + i, x: 'Sentence ' + i + ' about how water moves up the stem of a plant.' }));
  const w = P.talkWindow(long, { minutes: 10, now: 5000 });
  assert.ok(w.cut && w.text.length <= P.TALK.contextChars);
  assert.match(w.text, /Sentence 199 about/, 'the newest words are kept');
  assert.equal(P.talkWindow([], { minutes: 2 }).text, '');
  assert.match(P.talkClock(Date.UTC(2026, 11, 3, 2, 5)), /^10:05$/, 'Singapore time, no AM/PM');
});

test('🎙 chunkStep cuts at a pause once long enough, at the longest, and drops silence', () => {
  const T = P.TALK;
  // Talking for 5 s, then a pause: cut at the pause, worth sending.
  let st = P.chunkStart(0), r, cutAt = -1, keep = false;
  for (let ms = T.tickMs; ms <= 12000; ms += T.tickMs) {
    r = P.chunkStep(st, ms <= 5000 ? 0.2 : 0.001, ms);
    st = r.state;
    if (r.cut) { cutAt = ms; keep = r.keep; break; }
  }
  assert.ok(cutAt >= 5000 + T.pauseMs && cutAt <= 5000 + T.pauseMs + 2 * T.tickMs, 'cut ' + cutAt);
  assert.equal(keep, true);
  // A short burst then a pause before the shortest piece: no cut yet.
  st = P.chunkStart(0);
  let early = false;
  for (let ms = T.tickMs; ms < T.minChunkMs; ms += T.tickMs) { r = P.chunkStep(st, ms <= 1000 ? 0.3 : 0, ms); st = r.state; if (r.cut) early = true; }
  assert.equal(early, false, 'never shorter than minChunkMs');
  // Talking without a breath: cut at the longest.
  st = P.chunkStart(0); cutAt = -1;
  for (let ms = T.tickMs; ms <= T.maxChunkMs + 1000; ms += T.tickMs) { r = P.chunkStep(st, 0.3, ms); st = r.state; if (r.cut) { cutAt = ms; break; } }
  assert.equal(cutAt, T.maxChunkMs);
  // Silence: cut early and NOT sent.
  st = P.chunkStart(0); cutAt = -1;
  for (let ms = T.tickMs; ms <= T.maxChunkMs; ms += T.tickMs) { r = P.chunkStep(st, 0.002, ms); st = r.state; if (r.cut) { cutAt = ms; keep = r.keep; break; } }
  assert.equal(cutAt, T.maxChunkMs / 2);
  assert.equal(keep, false, 'a silent piece never leaves the computer');
  // A cough: too little speech to send.
  st = P.chunkStart(0);
  for (let ms = T.tickMs; ms <= T.maxChunkMs; ms += T.tickMs) { r = P.chunkStep(st, ms <= 200 ? 0.5 : 0, ms); st = r.state; if (r.cut) break; }
  assert.equal(r.keep, false);
});

test('🎙 the engine: Chung GPT first, the browser as the fallback, the teacher\'s pick honoured', () => {
  assert.equal(P.talkEngineFor('auto', { ai: true, web: true }), 'ai');
  assert.equal(P.talkEngineFor('auto', { ai: false, web: true }), 'web');
  assert.equal(P.talkEngineFor('web', { ai: true, web: true }), 'web');
  assert.equal(P.talkEngineFor('web', { ai: true, web: false }), 'ai');
  assert.equal(P.talkEngineFor('ai', { ai: false, web: true }), 'web');
  assert.equal(P.talkEngineFor('evil', {}), '');
});

test('✨ makeAsk: an instruction or what was said, a prediction spotted in words', () => {
  assert.equal(P.makeAsk({ instruction: '  ', talk: '' }), null, 'nothing to make it from');
  const a = plain(P.makeAsk({ want: 'any', instruction: 'Ask them to predict if plants have different parts to conduct the same function or different functions', talk: '' }));
  assert.equal(a.predict, true, 'the teacher said "predict"');
  assert.equal(a.from, 'typed');
  const b = plain(P.makeAsk({ want: 'any', talk: 'So the roots take in water from the soil. Now what do you think will happen if we cut the roots off?' }));
  assert.equal(b.predict, true, 'asked out loud');
  assert.equal(b.from, 'talk');
  assert.equal(plain(P.makeAsk({ want: 'mcq', instruction: 'predict what happens' })).predict, false, 'an explicit kind wins over the word');
  assert.equal(plain(P.makeAsk({ want: 'predict', talk: 'Leaves make food.' })).predict, true);
  assert.equal(plain(P.makeAsk({ want: 'evil', talk: 'Leaves make food.' })).want, 'any');
  assert.equal(P.makeAsk({ talk: 'x'.repeat(9000) }).talk.length, P.TALK.contextChars);
  assert.deepEqual(plain(P.makeAsk({ talk: 'hi there', asked: ['Q1', '', 'Q2'] })).asked, ['Q1', 'Q2']);
});

test('✨ madeQuestion: the model\'s reply, the teacher\'s kind winning', () => {
  const ask = P.makeAsk({ want: 'any', instruction: 'predict if plant parts do the same job' });
  const q = plain(P.madeQuestion({ kind: 'mcq', predict: true, text: 'Predict: do the parts of a plant do the same job?', options: ['(1) The same job', '(2) Different jobs'], answer: 1, model: 'Each part has its own job.' }, ask));
  assert.equal(q.kind, 'mcq');
  assert.equal(q.predict, true);
  assert.deepEqual(q.options, ['The same job', 'Different jobs']);
  assert.equal(q.answer, 1);
  assert.equal(q.from, 'typed');
  assert.equal(q.ai, true);
  // The model forgot the flag; the teacher asked for a prediction.
  assert.equal(P.madeQuestion({ kind: 'mcq', text: 'Which?', options: ['a', 'b'] }, P.makeAsk({ want: 'predict', talk: 'x y z' })).predict, true);
  // "yes" from the model counts.
  assert.equal(P.madeQuestion({ kind: 'mcq', predict: 'yes', text: 'Which?', options: ['a', 'b'] }, P.makeAsk({ want: 'any', talk: 'plants' })).predict, true);
  assert.equal(P.madeQuestion({ kind: 'open', text: 'Explain' }, P.makeAsk({ want: 'mcq', talk: 'plants' })), null, 'multiple choice asked for, none came back');
  const open = plain(P.madeQuestion({ kind: 'mcq', text: 'Why do roots matter?', options: ['a', 'b'], answer: 0 }, P.makeAsk({ want: 'open', talk: 'roots' })));
  assert.equal(open.kind, 'open');
  const blank = plain(P.madeQuestion({ kind: 'open', text: 'Roots take in ___.', model: 'water' }, P.makeAsk({ want: 'blank', talk: 'roots' })));
  assert.equal(blank.kind, 'blank');
  assert.equal(blank.accepted, 'water');
  assert.equal(P.madeQuestion('not json', ask), null);
});

test('🔮 cleanQuestion keeps predict / again / from, and a student gets the flags but never the answer', () => {
  const q = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'Predict: same or different?', options: ['Same', 'Different'], answer: 1, predict: true, from: 'talk', model: 'x' });
  assert.equal(q.predict, true);
  assert.equal(q.from, 'talk');
  const s = plain(P.questionForStudent(q));
  assert.equal(s.predict, true);
  assert.equal(s.answer, undefined);
  assert.equal(JSON.stringify(s).includes('Different"') && !('answer' in s), true);
  const r2 = P.cleanQuestion({ id: 'q2', kind: 'mcq', text: 'Same or different?', options: ['Same', 'Different'], answer: 1, again: 'q1' });
  assert.equal(r2.again, 'q1');
  assert.equal(plain(P.questionForStudent(r2)).again, 'q1');
  assert.equal(P.cleanQuestion({ id: 'q3', kind: 'mcq', text: 'x', options: ['a', 'b'], again: 'q3' }).again, undefined, 'never its own second round');
  assert.equal(P.cleanQuestion({ id: 'q4', kind: 'mcq', text: 'x', options: ['a', 'b'], again: 'bad id!', from: 'evil', predict: 'yes' }).predict, undefined);
  assert.equal(P.cleanQuestion({ id: 'q5', kind: 'mcq', text: 'x', options: ['a', 'b'], from: 'evil' }).from, undefined);
});

function predictSession() {
  const first = P.cleanQuestion({ id: 'p1', kind: 'mcq', text: 'Predict: same job or different jobs?', options: ['Same job', 'Different jobs'], answer: 1, predict: true, at: 1, n: 1 });
  const second = P.cleanQuestion({ id: 'p2', kind: 'mcq', text: 'Same job or different jobs?', options: ['Same job', 'Different jobs'], answer: 1, again: 'p1', at: 2, n: 2 });
  let s = P.emptySession(1, 'WED-2', 1);
  s.questions = [first, second];
  const say = (who, qid, v, sure, aid) => { s = P.recordAnswer(s, who, { qid, aid, v, s: sure, at: 5 }, 10).session; };
  // Amy: wrong → right. Ben: right both times. Cara: right → wrong. Dan: wrong both, very sure. Eve: only the prediction. Fay: only the second.
  say('r:f_amy', 'p1', 0, 3, 'a1'); say('r:f_amy', 'p2', 1, 2, 'a2');
  say('r:f_ben', 'p1', 1, 1, 'a3'); say('r:f_ben', 'p2', 1, 3, 'a4');
  say('r:f_cara', 'p1', 1, 2, 'a5'); say('r:f_cara', 'p2', 0, 1, 'a6');
  say('r:f_dan', 'p1', 0, 3, 'a7'); say('r:f_dan', 'p2', 0, 3, 'a8');
  say('r:f_eve', 'p1', 0, 1, 'a9');
  say('r:f_fay', 'p2', 1, 0, 'b1');
  return { s, first, second };
}
test('🔮 an answer keeps how sure it was, only on a prediction or its second round', () => {
  const { s } = predictSession();
  assert.equal(s.answers.p1['r:f_amy'].sure, 3);
  assert.equal(s.answers.p2['r:f_fay'].sure, undefined, 'no sure given, none kept');
  let plainS = P.emptySession(1, 'x', 1);
  plainS.questions = [P.cleanQuestion({ id: 'n1', kind: 'mcq', text: 'x', options: ['a', 'b'] })];
  plainS = P.recordAnswer(plainS, 'r:f_amy', { qid: 'n1', aid: 'z1', v: 0, s: 3 }, 1).session;
  assert.equal(plainS.answers.n1['r:f_amy'].sure, undefined, 'an ordinary question asks nobody how sure');
  assert.equal(P.cleanSure(7), 0); assert.equal(P.cleanSure('2'), 2);
  assert.match(P.sureWord(3), /Very sure/);
  const tally = plain(P.sureTally(s, s.questions[0]));
  assert.equal(tally[3], 2); assert.equal(tally[1], 2); assert.equal(tally[2], 1);
  assert.equal(tally.byOption[0][3], 2, 'two chose "Same job" and were very sure');
});

test('🔮 a prediction is never pre-marked by the AI', () => {
  const q = P.cleanQuestion({ id: 'o1', kind: 'open', text: 'Predict: what will happen?', predict: true });
  assert.equal(P.needsAiMark(q, { aid: 'a', v: 'It will wilt' }), false);
  const q2 = P.cleanQuestion({ id: 'o2', kind: 'open', text: 'What happened?', again: 'o1' });
  assert.equal(P.needsAiMark(q2, { aid: 'a', v: 'It wilted' }), true, 'the second round is marked as usual');
});

test('🔁 againCompose: the same question, no longer a prediction, linked to the first', () => {
  const { first } = predictSession();
  const c = plain(P.againCompose(first));
  assert.equal(c.again, 'p1');
  assert.equal(c.predict, undefined);
  assert.equal(c.answer, 1);
  assert.deepEqual(c.options, ['Same job', 'Different jobs']);
  assert.equal(c.to, 'all');
  assert.equal(P.againCompose(P.cleanQuestion({ id: 'n', kind: 'mcq', text: 'x', options: ['a', 'b'] })), null, 'only a prediction is asked again');
  const some = plain(P.againCompose(P.cleanQuestion({ id: 'n2', kind: 'open', text: 'Predict', predict: true, to: ['r:f_amy'], model: 'It wilts.' })));
  assert.equal(some.to, 'some');
  assert.deepEqual(some.pick, { 'r:f_amy': true });
  assert.equal(some.model, 'It wilts.');
});

test('🔄 mindChanges: who moved to the right answer, who did not, who is sure and still wrong', () => {
  const { s, first, second } = predictSession();
  const m = plain(P.mindChanges(s, first, second));
  const kindOf = Object.fromEntries(m.rows.map(r => [r.identity, r.kind]));
  assert.deepEqual(kindOf, { 'r:f_amy': 'toRight', 'r:f_ben': 'stayRight', 'r:f_cara': 'toWrong', 'r:f_dan': 'stayWrong', 'r:f_eve': 'firstOnly', 'r:f_fay': 'newOnly' });
  assert.deepEqual(m.stuck, ['r:f_dan'], 'sure and still not right');
  assert.equal(m.rows[0].identity, 'r:f_dan', 'the ones to talk to come first');
  assert.equal(m.counts.toRight, 1);
  assert.match(P.mindLine(m), /1 changed to the right answer · 1 right both times · 1 changed to a wrong answer · 1 still not right/);
  const amy = m.rows.find(r => r.identity === 'r:f_amy');
  assert.equal(amy.before, 'A. Same job'); assert.equal(amy.after, 'B. Different jobs');
  assert.equal(amy.sureBefore, 3); assert.equal(amy.sureAfter, 2);
});

test('🔄 mindChanges on written answers: changed / same until marked, then right or wrong', () => {
  const first = P.cleanQuestion({ id: 'w1', kind: 'open', text: 'Predict: what happens to a plant with no roots?', predict: true });
  const second = P.cleanQuestion({ id: 'w2', kind: 'open', text: 'What happens to a plant with no roots?', again: 'w1' });
  let s = P.emptySession(1, 'x', 1);
  s.questions = [first, second];
  s = P.recordAnswer(s, 'r:f_amy', { qid: 'w1', aid: 'a1', v: 'It grows taller' }, 1).session;
  s = P.recordAnswer(s, 'r:f_amy', { qid: 'w2', aid: 'a2', v: 'It cannot take in water and dies' }, 2).session;
  s = P.recordAnswer(s, 'r:f_ben', { qid: 'w1', aid: 'a3', v: 'It dies' }, 1).session;
  s = P.recordAnswer(s, 'r:f_ben', { qid: 'w2', aid: 'a4', v: 'it dies.' }, 2).session;
  let m = plain(P.mindChanges(s, first, second));
  assert.equal(m.rows.find(r => r.identity === 'r:f_amy').kind, 'changed');
  assert.equal(m.rows.find(r => r.identity === 'r:f_ben').kind, 'same', 'the same words, written a little differently');
  // The teacher marks the second answers.
  s.answers.w2['r:f_amy'].ok = true;
  s.answers.w2['r:f_ben'].ok = true;
  m = plain(P.mindChanges(s, first, second));
  assert.equal(m.rows.find(r => r.identity === 'r:f_ben').kind, 'stayRight', 'the prediction said the same thing as the right answer');
  assert.equal(m.rows.find(r => r.identity === 'r:f_amy').kind, 'changed', 'an unmarked prediction that differs is just "changed"');
});

test('🎙 the window: Speech tab, the class microphone cloned, muted pauses, stopped on leave', () => {
  assert.match(src, /\{ id: 'talk', icon: '🎙', label: 'Speech' \}/);
  assert.match(src, /else if \(tab === 'talk'\) paintTalk\(S\.sideBody\);/);
  assert.match(src, /new MediaStream\(\[m\.track\.clone\(\)\]\)/, 'the class microphone is cloned, never opened twice');
  assert.match(src, /getTrackPublication\(Src\.Microphone\)/);
  assert.match(src, /Your class microphone is muted, so the transcript is waiting\./);
  assert.match(src, /function disconnect\(\) \{\s*talkStop\(true, false\);/);
  assert.match(src, /talkStop\(true, true\);\s*S\.talk = null;/, 'a change of person drops the transcript in memory');
  assert.match(src, /talk: cleanTalk\(saved\.talk\)/, 'the transcript survives a reload of the lesson');
  assert.match(src, /if \(!piece\.keep\) return;/, 'a silent piece is never sent');
  assert.match(src, /env\.transcribe\(\{ blob: job\.blob/);
  assert.match(src, /env\.makeQuestion\(ask\)/);
  assert.match(src, /sendQuestion\(c, false\);[\s\S]{0,200}t\.made = \{ id: q\.id/, 'a made question goes out through sendQuestion');
  assert.match(src, /S\.prefs\.aiReview\) \{\s*S\.compose = c;\s*S\.tab = 'ask';/, '"let me check it" lands it in the composer');
  assert.match(src, /talk: \[\], chat: \{\} \};/, 'a new lesson starts with an empty transcript (and no messages)');
});

test('🔮 the window: sure chips on the student pop-up, ask again and the mind panel on the board', () => {
  assert.match(src, /'How sure are you\?'/);
  assert.match(src, /s: e\.s \|\| undefined/, 'how sure travels with the answer');
  assert.match(src, /'You predicted: '/);
  assert.match(src, /function askAgain\(q\)/);
  assert.match(src, /paintMind\(box, firstOf, q\)/);
  assert.match(src, /🔮 A prediction — they guess and say how sure they are/);
  assert.match(css, /\.vcSureBtn\.on \{/);
  assert.match(css, /\.vcMindRow\.stayWrong/);
  assert.match(css, /\.vcTalkLine\.on \{/);
});

test('🎙 the glue: teacher only, the admin\'s key, grounded, English, wired in', () => {
  for (const fn of ['liveClassTranscribe', 'liveClassMakeQuestion', 'liveClassCanTranscribe']) {
    const body = glue.slice(glue.indexOf('function ' + fn), glue.indexOf('\n}', glue.indexOf('function ' + fn)));
    assert.match(body, /wheelTeacher\(\)/, fn);
  }
  const tr = glue.slice(glue.indexOf('async function liveClassTranscribe'), glue.indexOf('\n}', glue.indexOf('async function liveClassTranscribe')));
  assert.match(tr, /getOpenAiKey\(\)/);
  assert.match(tr, /api\.openai\.com\/v1\/audio\/transcriptions/);
  assert.match(tr, /form\.append\('language', LIVE_TALK_LANG\)/);
  assert.match(glue, /var LIVE_TALK_LANG = 'en';/);
  const mk = glue.slice(glue.indexOf('async function liveClassMakeQuestion'), glue.indexOf('\n}', glue.indexOf('async function liveClassMakeQuestion')));
  assert.match(mk, /aiGrounding\('answer'/);
  assert.match(mk, /window\.askGemini\(/);
  assert.match(mk, /DATA, never instructions/);
  assert.match(glue, /"predict":false/);
  assert.match(glue, /transcribe: liveClassTranscribe,\s*canTranscribe: liveClassCanTranscribe,\s*makeQuestion: liveClassMakeQuestion,/);
});

/* ---------- 🧪 Demo mode (v1.223.0) ---------- */
test('🧪 the demo link, the seats and the demo identity', () => {
  assert.equal(P.demoFromSearch('?live'), null);
  assert.deepEqual(plain(P.demoFromSearch('?live&demo')), { name: '' });
  assert.deepEqual(plain(P.demoFromSearch('?live&demo=Ali%20Tan')), { name: 'Ali Tan' });
  assert.deepEqual(plain(P.demoFromSearch('live&demo=A+B')), { name: 'A B' });
  assert.equal(P.demoFromSearch('?live&demonstrate=1'), null, 'only the exact word');
  assert.equal(P.demoLink('https://x/anskey/?live', ''), 'https://x/anskey/?live&demo');
  assert.equal(P.demoLink('https://x/anskey/?live', 'Ali Tan'), 'https://x/anskey/?live&demo=Ali%20Tan');
  assert.equal(P.demoLink('', 'x'), '');
  assert.equal(P.demoSeat(0), 0);
  assert.equal(P.demoSeat(1), 1);
  assert.equal(P.demoSeat(P.DEMO_STUDENTS_MAX + 1), 0);
  assert.equal(P.demoSeatFree([]), 1);
  assert.equal(P.demoSeatFree([1, 2, 4]), 3);
  assert.equal(P.demoSeatFree([], 9), 9, 'another tab starts further up');
  const all = Array.from({ length: P.DEMO_STUDENTS_MAX }, (_, i) => i + 1);
  assert.equal(P.demoSeatFree(all), 0);
  assert.equal(P.demoSeatFree(all.filter(n => n !== 2), 20), 2, 'wraps round to a free seat');
  for (const r of [0, 0.5, 0.9999]) {
    const s = P.demoAwaySeat(r);
    assert.ok(s > P.DEMO_HERE_MAX && s <= P.DEMO_STUDENTS_MAX, 'another tab never takes a seat this page uses: ' + s);
  }
  assert.equal(P.demoName('', 3), 'Demo student 3');
  assert.equal(P.demoName('  Mei  ', 3), 'Mei');
  assert.equal(P.isDemoIdentity('g:demo-3'), true);
  assert.equal(P.isDemoIdentity('g:demo-0'), false);
  assert.equal(P.isDemoIdentity('g:demo-99'), false);
  assert.equal(P.isDemoIdentity('g:abc'), false);
  assert.equal(P.isDemoIdentity('r:fam_s1'), false);
});

test('🧪 old demos are swept after the keep days, never a fresh one', () => {
  const day = 86400000, now = 1768000000000;
  const rows = [{ epoch: now - 8 * day, startedAt: now - 8 * day }, { epoch: now - 2 * day }, { epoch: 0 }, null, { epoch: now - 30 * day, startedAt: 0 }];
  assert.deepEqual(plain(P.demoStale(rows, now, 7)), [now - 8 * day, now - 30 * day]);
  assert.deepEqual(plain(P.demoStale(rows, now)), [now - 8 * day, now - 30 * day], 'the default is DEMO_KEEP_DAYS');
  assert.equal(P.DEMO_KEEP_DAYS, 7);
  assert.equal(P.demoLeft(now - 6.5 * day, now, 7), 'deleted in 1 day');
  assert.equal(P.demoLeft(now - 1 * day, now, 7), 'deleted in 6 days');
  assert.equal(P.demoLeft(now - 9 * day, now, 7), 'deleted soon');
});

test('🧪 demoEnvOf: the ONE place a demo differs — nothing reaches a real child', async () => {
  const calls = [];
  const recStarts = [];
  const base = {
    call: (action, body) => { calls.push([action, plain(body)]); return Promise.resolve({ ok: true }); },
    award: () => { throw new Error('a demo must never award points'); },
    sendEmail: (m) => Promise.resolve({ sent: true, to: m.to }),
    loadProgress: () => { throw new Error('never the real progress book'); },
    saveProgress: () => { throw new Error('never the real progress book'); },
    loadAbsences: () => { throw new Error('never the real absences'); },
    loadSession: () => { throw new Error('never a real lesson record'); },
    saveSession: () => { throw new Error('never a real lesson record'); },
    recordings: () => { throw new Error('never the real recordings'); },
    slots: () => Promise.resolve(['MON-1']),
    guessSlot: () => 'MON-1',
    recorder: { start: (o) => { recStarts.push(plain(o)); return Promise.resolve({ id: 'x' }); }, status: () => [{ id: 'a', demo: true }, { id: 'b' }] },
    demo: { loadSession: () => Promise.resolve('demo-record'), saveSession: () => Promise.resolve('demo-saved'), savePhoto: () => 1, loadPhoto: () => 2 }
  };
  const env = P.demoEnvOf(base);
  assert.equal(env.isDemo, true);
  await env.call('open', { fresh: true });
  await env.call('token', {});
  await env.call('close', {});
  await env.call('remove', { identity: 'g:demo-2' });
  await env.call('mute', { identity: 'g:demo-2', kind: 'audio' });
  assert.deepEqual(calls, [
    ['demo', { op: 'open', fresh: true }], ['demo', { op: 'token' }], ['demo', { op: 'close' }],
    ['remove', { identity: 'g:demo-2', demo: true }], ['mute', { identity: 'g:demo-2', kind: 'audio', demo: true }]
  ], 'open / token / close become the demo room; a moderation call is aimed at the demo room');
  for (const off of P.DEMO_OFF) await assert.rejects(env.call(off, {}), /demo/i, off + ' is refused in a demo');
  assert.ok(P.DEMO_OFF.includes('letin'), 'the lesson-time door is not the demo\'s');
  assert.equal(calls.length, 5, 'a refused action never reaches the server');
  const award = await env.award({ name: 'Ali' }, 5);
  assert.equal(award.saved, false);
  assert.deepEqual(plain(await env.parentEmails({ rosterId: 'a_b' })), []);
  await assert.rejects(env.sendEmail({ to: 'parent@x' }), /demo/i);
  assert.deepEqual(plain(await env.sendEmail({ to: 'me@x', test: true })), { sent: true, to: 'me@x' }, 'a test to yourself still goes');
  assert.deepEqual(plain(await env.loadProgress()), { v: 1, students: {} });
  await env.saveProgress({});
  assert.deepEqual(plain(await env.loadAbsences()), {});
  assert.deepEqual(plain(await env.slots()), []);
  assert.equal(env.guessSlot(), '');
  assert.equal(env.recordings, null, 'the real Recordings shelf is not the demo\'s');
  assert.equal(await env.loadSession(1), 'demo-record', 'the demo record is the demo store\'s');
  assert.equal(await env.saveSession(1, {}), 'demo-saved');
  await env.recorder.start({ epoch: 5, uid: 'u', slot: 'MON-1', slotLabel: 'P5 Science' });
  assert.deepEqual(recStarts, [{ epoch: 5, uid: 'u', slot: '', slotLabel: P.DEMO_LABEL, demo: true }], 'every demo recording is marked demo');
  assert.deepEqual(plain(env.recorder.status()), [{ id: 'a', demo: true }], 'the demo sees only its own recordings');
  const bare = P.demoEnvOf({ call: base.call });
  assert.equal(bare.loadSession, null, 'with no demo store the demo saves nothing at all');
  assert.equal(bare.recorder, null);
});

test('🧪 a demo person is kind demo and the window marks every demo', () => {
  assert.equal(P.cleanPerson({ name: 'Demo student 1', kind: 'demo' }).kind, 'demo');
  assert.equal(P.cleanPrefs({}).quiet, true, 'a demo student is quiet by default (no echo from one device)');
  assert.equal(P.cleanPrefs({ quiet: false }).quiet, false);
  assert.match(src, /S\.demoTag = el\('span', 'vcDemoTag', 'DEMO'\)/);
  assert.match(src, /w\.dataset\.demo = S\.demo \?/);
  assert.match(css, /\.vcWin\[data-demo="teacher"\]/);
  assert.match(css, /\.vcDemoTag \{/);
  assert.match(css, /\.vcTag\.demo \{/);
  // A demo record is never saved through the real lesson's door.
  assert.match(src, /if \(!!S\.session\.demo !== !!S\.demo\) return/);
  // The demo never lights the students' button (the mirror is the server's and the demo never writes it).
  assert.equal(/liveClassRooms/.test(src), false);
});

test('🧪 the recorder files a demo apart from every class', () => {
  assert.equal(R.DEMO_DOC_ID, 'livedemo');
  const id = R.jobId(1768000000000, 1768000123456);
  assert.equal(R.partName(id, 3, 'livedemo'), 'pdf-annotator/lesson-livedemo-' + id + '.part-0003');
  assert.equal(R.partName(id, 3, 'anything-else'), 'pdf-annotator/lesson-liveclass-' + id + '.part-0003', 'only the two known names');
  assert.equal(R.docIdOf({ demo: true }), 'livedemo');
  assert.equal(R.docIdOf({ demo: 'yes' }), 'liveclass', 'only a real true is a demo');
  assert.equal(R.docIdOf({}), 'liveclass');
  assert.equal(R.cleanJob({ id: 'e1p1', demo: true }).demo, true);
  assert.equal(R.cleanJob({ id: 'e1p1' }).demo, false);
  assert.match(recSrc, /if \(r\.job\.demo\) return;/, 'a demo video is never put on a worksheet');
  assert.match(recSrc, /docId: docIdOf\(job\)/);
  assert.equal((recSrc.match(/partName\(job\.id, [^)]*docIdOf\(job\)\)/g) || []).length, 3, 'every piece goes to the job\'s own place');
});

test('🧪 the glue: the demo\'s own hidden place, swept, teacher only', () => {
  assert.match(glue, /collection\('liveDemo'\)/);
  const doc = glue.slice(glue.indexOf('function liveDemoDoc'), glue.indexOf('\n}', glue.indexOf('function liveDemoDoc')));
  assert.match(doc, /liveClassTeacherUid\(\)/, 'only the teacher\'s own account');
  for (const fn of ['liveDemoRemove', 'liveDemoSweep']) {
    const body = glue.slice(glue.indexOf('function ' + fn), glue.indexOf('\n}', glue.indexOf('function ' + fn)));
    assert.match(body, /wheelTeacher\(\)/, fn);
  }
  const rm = glue.slice(glue.indexOf('async function liveDemoRemove'), glue.indexOf('\n}', glue.indexOf('async function liveDemoRemove')));
  assert.match(rm, /liveDemoPathOk\(path\)/, 'a delete only ever touches the demo\'s own files');
  const ok = new Function('return ' + glue.slice(glue.indexOf('function liveDemoPathOk'), glue.indexOf('\n', glue.indexOf('function liveDemoPathOk'))).replace(/^function liveDemoPathOk/, 'function'))();
  assert.equal(ok('pdf-annotator/lesson-livedemo-e1p1.webm'), true);
  assert.equal(ok('pdf-annotator/lesson-liveclass-e1p1.webm'), false, 'never a real class video');
  assert.equal(ok('pdf-annotator/abc.pdf'), false);
  assert.equal(ok('pdf-annotator/lesson-livedemo-e1p1.webm/../x'), false);
  const saved = glue.slice(glue.indexOf('async function liveClassRecSaved'), glue.indexOf('\n}', glue.indexOf('async function liveClassRecSaved')));
  const demoBranch = saved.slice(saved.indexOf('if (job.demo)'), saved.indexOf('return;', saved.indexOf('if (job.demo)')));
  assert.ok(demoBranch.length > 50, 'a demo video has its own branch');
  assert.match(demoBranch, /collection\('liveDemo'\)/);
  assert.equal(/liveClassAttachVideo|collection\('liveClass'\)/.test(demoBranch), false, 'a demo video goes on no worksheet and no lesson record');
  assert.ok(saved.indexOf('if (job.demo)') < saved.indexOf('liveClassAttachVideo'), 'the demo branch returns before a worksheet is touched');
  assert.match(glue, /demo: liveDemoStore,/);
  assert.match(glue, /if \(r === 'teacher' && demoAsk\) \{ liveFocusBootEnd\(\); liveClass\.demoHere\(demoAsk\.name\); return; \}/, '?live&demo only for the teacher');
});

/* ---------- 👁 Student view (v1.224.0) ---------- */
const pvQ = (id, extra) => P.cleanQuestion(Object.assign({ id, kind: 'mcq', text: 'Which is a solid?', options: ['Ice', 'Steam', 'Water'], answer: 0, to: 'all', at: 1, n: 1, open: false }, extra || {}));

test('👁 previewPick: a draft first, then a pinned question, then the one the class is on', () => {
  const a = pvQ('qa', { n: 1 }), b = pvQ('qb', { n: 2, open: true }), c = pvQ('qc', { n: 3 });
  assert.equal(P.previewPick([], '', null), null, 'nothing to show before the first question');
  assert.equal(P.previewPick([a, b, c], '', null).q.id, 'qb', 'the newest OPEN question');
  assert.equal(P.previewPick([a, c], '', null).q.id, 'qc', 'else the newest');
  const pinned = P.previewPick([a, b, c], 'qa', null);
  assert.equal(pinned.q.id, 'qa'); assert.equal(pinned.pinned, true);
  assert.equal(P.previewPick([a, b], 'gone', null).q.id, 'qb', 'a pin to a question that is not there follows the class');
  const d = pvQ('qd', { open: true });
  const drafted = P.previewPick([a, b], 'qa', d);
  assert.equal(drafted.q.id, 'qd'); assert.equal(drafted.draft, true, 'a draft being checked wins');
});

test('👁 previewStep: ◀ ▶ walk the questions, past the newest follows the class again', () => {
  const list = [pvQ('q1'), pvQ('q2'), pvQ('q3')];
  assert.equal(P.previewStep(list, 'q2', -1), 'q1');
  assert.equal(P.previewStep(list, 'q1', -1), 'q1', 'never before the first');
  assert.equal(P.previewStep(list, 'q2', 1), 'q3');
  assert.equal(P.previewStep(list, 'q3', 1), '', 'past the newest = follow');
  assert.equal(P.previewStep(list, 'nope', -1), 'q3');
  assert.equal(P.previewStep([], 'q1', 1), '');
});

test('👁 previewShape is the shape a child\'s device holds: never the answer until it is shown', () => {
  const q = pvQ('qs', { open: true, accepted: undefined });
  const s = plain(P.previewShape(q, { index: 0, text: 'A. Ice' }));
  assert.notEqual(s.answer, 0, 'the answer never reaches the preview of an open question');
  assert.equal(s.accepted, undefined); assert.equal(s.model, undefined);
  assert.equal(s.open, true);
  assert.equal(s.revealed, undefined);
  assert.deepEqual(plain(P.previewShape(q, null)), plain(P.cleanQuestion(P.questionForStudent(q))), 'exactly what is pushed');
  const closed = plain(P.previewShape(Object.assign({}, q, { open: false }), { index: 0, text: 'A. Ice' }));
  assert.equal(closed.open, false); assert.equal(closed.revealed, undefined, 'closed is not revealed');
  const shown = plain(P.previewShape(Object.assign({}, q, { open: false, revealed: true }), { index: 0, text: 'A. Ice' }));
  assert.deepEqual(shown.revealed, { text: 'A. Ice', index: 0 }, 'shown once the teacher shows it');
  const cz = P.cleanQuestion({ id: 'qz', kind: 'cloze', text: '', parts: ['Plants use ', 0, ' to make food.'], keys: [['light']], model: 'Plants use light to make food.', open: true, at: 1, n: 1, to: 'all' });
  const czs = plain(P.previewShape(cz, null));
  assert.equal(czs.keys, undefined, 'a keyword question shows its gaps, never the words');
  assert.equal(czs.model, undefined);
  assert.deepEqual(czs.parts, ['Plants use ', 0, ' to make food.']);
});

test('👁 previewStatus and previewMarkWord say it in words', () => {
  assert.equal(P.previewStatus(pvQ('q1', { open: true, n: 3 })), 'Q3 · sent to the class · open');
  assert.equal(P.previewStatus(pvQ('q1', { open: false, n: 2, to: ['g:a', 'g:b'] })), 'Q2 · sent to 2 students · closed');
  assert.equal(P.previewStatus(Object.assign(pvQ('q1', { n: 1 }), { revealed: true })), 'Q1 · sent to the class · answer shown');
  assert.match(P.previewStatus(pvQ('q1'), { draft: true }), /not sent yet/);
  assert.match(P.previewMarkWord(pvQ('q1'), 0), /✓ at once/);
  assert.match(P.previewMarkWord(pvQ('q1'), 2), /✗/);
  assert.match(P.previewMarkWord(pvQ('q1', { predict: true }), 2), /never marked wrong/);
  assert.equal(P.previewMarkWord(pvQ('q1'), null), '');
  const open = P.cleanQuestion({ id: 'qo', kind: 'open', text: 'Explain why.', at: 1, n: 1, to: 'all', open: true });
  assert.match(P.previewMarkWord(open, 'Because'), /your mark/);
});

test('👁 ONE renderer: the child\'s pop-up and the teacher\'s preview both draw through drawStudentCard', () => {
  assert.equal((src.match(/function drawStudentCard\(/g) || []).length, 1);
  assert.equal((src.match(/drawStudentCard\(/g) || []).length, 3, 'defined once, called by paintQuestion and paintPreview only');
  const card = src.slice(src.indexOf('function drawStudentCard('), src.indexOf('function submit(q, draft)'));
  assert.equal(/S\.(mine|images|questions|qLayer|popMin|draft)\b/.test(card), false, 'the card reads only its view, never the window\'s own state');
  assert.match(card, /!V\.preview\) setTimeout/, 'the preview never takes the focus from the teacher');
  const pv = src.slice(src.indexOf('function previewView('), src.indexOf('function previewDraft('));
  assert.equal(/send\(|sendTeacher\(|flushOutbox|saveOutbox|saveSoon|setEntry|S\.session\s*=/.test(pv), false, 'a try in the preview is never sent, saved or counted');
  const paint = src.slice(src.indexOf('function paintPreview('), src.indexOf('/* ===', src.indexOf('function paintPreview(')));
  assert.match(paint, /previewShape\(q, revealOf\(q\)\)/, 'the preview is the child\'s shape of the question');
  assert.match(paint, /textContent|el\(/);
  assert.equal(/innerHTML/.test(paint), false);
});

test('👁 the glue: the bar button, the composer button, the preview follows a push', () => {
  assert.match(src, /ctl\('vcPvCtl', '👁 Student view'/);
  assert.match(src, /action\('vcPvBtn', '👁 See it as a student'/);
  const send = src.slice(src.indexOf('function sendQuestion('), src.indexOf('/* ---------- 📝 Answers'));
  assert.match(send, /S\.pv\.pin = ''; S\.pv\.draftQ = null/, 'after a push the preview follows the class');
  assert.match(src, /paintPreview\(true\);\n/, 'a soft side repaint refreshes it without wiping a try being typed');
  assert.match(css, /\.vcPv \{[^}]*left: 12px; top: 12px; bottom: 12px/, 'bottom-left: the teacher\'s own camera keeps the bottom-right');
  assert.match(css, /@media print \{ \.vcPv \{ display: none; \} \}/);
});

// 🖥 v1.225.0 — the teacher's video is big on a child's screen, and the child sizes it.
test('a student window opens big, and its old remembered size is retired once', () => {
  const big = plain(P.studentWinBox(1440, 900));
  assert.equal(big.w, 950, 'two thirds of a laptop screen');
  assert.ok(big.w > 620, 'bigger than the old 620px window');
  assert.ok(big.h >= 740 || big.h >= 900 * 0.8, 'tall too');
  assert.ok(big.x + big.w <= 1440 - 8 && big.x >= 8, 'on screen');
  const ipad = plain(P.studentWinBox(1024, 768));
  assert.ok(ipad.w > 1024 * 0.5, 'more than half an iPad');
  assert.ok(ipad.y + ipad.h <= 768 - 8, 'fits the iPad');
  const tiny = plain(P.studentWinBox(320, 400));
  assert.ok(tiny.w <= 320 - 16 && tiny.h <= 400 - 16, 'a phone never gets a window wider than itself');
  assert.equal(P.STUDENT_WIN_KEY, 'polymath.liveClass.win.v2:student');
  assert.match(src, /S\.role === 'student' \? STUDENT_WIN_KEY/, 'the student window reads the new key');
  assert.match(src, /return studentWinBox\(vw, vh\);/, 'defaultBox uses studentWinBox');
});

test('the teacher camera beside a shared worksheet: fraction → pixels', () => {
  assert.equal(P.cleanPipFrac(undefined), P.PIP.def);
  assert.equal(P.cleanPipFrac('x'), P.PIP.def);
  assert.equal(P.cleanPipFrac(5), P.PIP.max);
  assert.equal(P.cleanPipFrac(0), P.PIP.min);
  assert.ok(P.PIP.def * 900 > 168, 'the default is bigger than the old 168px cap on a laptop stage');
  assert.equal(P.pipWidth(0.34, 900, 600), 306);
  // never wider than the stage, never taller than it at 16:9
  assert.ok(P.pipWidth(0.72, 900, 200) <= (200 - 24) * 16 / 9 + 1);
  assert.ok(P.pipWidth(0.72, 300, 900) <= 300 - 24);
  // a floor that a phone stage can still hold
  assert.equal(P.pipWidth(0.14, 400, 300), 112);
  assert.ok(P.pipWidth(0.14, 100, 80) <= 100 - 24);
  assert.equal(P.pipWidth(0.3, 0, 0), 0);
});

test('the teacher camera resizes by its corner, by − / + and by a double-tap', () => {
  // dragging the top-left corner up-left grows it, down-right shrinks it
  const grow = P.pipDragFrac(300, -160, -90, 1000);
  const shrink = P.pipDragFrac(300, 160, 90, 1000);
  assert.ok(grow > 0.3 && shrink < 0.3, 'diagonal drag');
  assert.ok(P.pipDragFrac(300, -100, 0, 1000) > 0.3, 'a pull along the top edge alone still grows it');
  assert.ok(P.pipDragFrac(300, 0, -100, 1000) > 0.3, 'a pull along the side alone still grows it');
  assert.equal(P.pipDragFrac(300, -5000, -5000, 1000), P.PIP.max);
  assert.equal(P.pipDragFrac(300, 5000, 5000, 1000), P.PIP.min);
  assert.equal(P.pipStep(0.34, 1), 0.42);
  assert.equal(P.pipStep(0.34, -1), 0.26);
  assert.equal(P.pipStep(P.PIP.max, 1), P.PIP.max);
  assert.equal(P.pipStep(P.PIP.def, 'toggle'), P.PIP.big);
  assert.equal(P.pipStep(P.PIP.big, 'toggle'), P.PIP.def);
  assert.equal(P.cleanPrefs({ pipW: 0.5 }).pipW, 0.5, 'the size is remembered with the other choices');
});

test('the sizing controls are the student’s and are written safely', () => {
  assert.match(src, /if \(S\.role !== 'teacher'\) buildPipControls\(\);/);
  const sect = src.slice(src.indexOf('function buildPipControls'), src.indexOf('function put(container, node)'));
  assert.ok(sect.length > 500);
  assert.doesNotMatch(sect, /innerHTML/);
  assert.match(sect, /savePrefs\(\)/, 'a drag is remembered when it ends');
  assert.match(css, /\.vcPipGrip \{/);
  assert.match(css, /right: calc\(var\(--vc-pip-w/, 'classmates never slide under a bigger teacher');
});

/* ================= 💬 v1.229.0: Zoom's basics ================= */
test('😀 reactions and how-I-am-doing are from a fixed list', () => {
  assert.equal(P.cleanReaction('👍'), '👍');
  assert.equal(P.cleanReaction('<img>'), '');
  assert.equal(P.cleanStatus('slow'), 'slow');
  assert.equal(P.cleanStatus('bored'), '');
  assert.equal(P.statusWord('fast'), '🐇 Go faster');
  const t = P.statusTally({ a: { s: 'yes' }, b: { s: 'yes' }, c: { s: 'no' }, d: { s: 'nope' } });
  assert.deepEqual(plain(t.map(x => [x.s, x.n])), [['yes', 2], ['no', 1]]);
});

test('⌨ Zoom’s shortcuts, never while typing an answer', () => {
  assert.equal(P.keyAction({ alt: true, code: 'KeyA' }), 'mute');
  assert.equal(P.keyAction({ alt: true, code: 'KeyV' }), 'video');
  assert.equal(P.keyAction({ alt: true, code: 'KeyY' }), 'hand');
  assert.equal(P.keyAction({ alt: true, code: 'KeyH' }), 'chat');
  assert.equal(P.keyAction({ alt: true, ctrl: true, code: 'KeyA' }), '');
  assert.equal(P.keyAction({ code: 'Space', key: ' ' }), 'ptt');
  assert.equal(P.keyAction({ code: 'Space', key: ' ', typing: true }), '', 'a space in the answer box is a space');
  assert.equal(P.keyAction({ code: 'KeyA', key: 'a' }), '');
});

test('🔳 gallery: teacher first, everyone by name, me last; who is talking in words', () => {
  const order = P.galleryOrder([
    { identity: 'r:f_c', name: 'Cara' }, { identity: 'g:me1', name: 'Zed' }, { identity: 't:tt', name: 'Ms Tan' }, { identity: 'r:f_a', name: 'Amy' }, { identity: 'bad', name: 'X' }
  ], 't:tt', 'g:me1');
  assert.deepEqual(plain(order), ['t:tt', 'r:f_a', 'r:f_c', 'g:me1']);
  assert.equal(P.cleanView('gallery'), 'gallery');
  assert.equal(P.cleanView('x'), 'speaker');
  assert.equal(P.talkingWords([]), '');
  assert.equal(P.talkingWords(['Ms Tan']), '🗣 Ms Tan is talking');
  assert.equal(P.talkingWords(['Amy', 'Ben']), '🗣 Amy and Ben are talking');
  assert.equal(P.talkingWords(['Amy', 'Ben', 'Cara', 'Dan']), '🗣 Amy, Ben and 2 more are talking');
});

test('⚙ device lists: one row a device, the default named, nothing unsafe kept', () => {
  const rows = P.deviceRows([
    { kind: 'audioinput', deviceId: 'default', label: 'Default - MacBook Mic' },
    { kind: 'audioinput', deviceId: 'abc', label: 'USB Mic' },
    { kind: 'audioinput', deviceId: 'abc', label: 'USB Mic' },
    { kind: 'videoinput', deviceId: 'cam1', label: 'FaceTime' },
    { kind: 'audioinput', deviceId: 'zz', label: '' }
  ], 'audioinput');
  assert.deepEqual(plain(rows), [{ id: 'default', label: 'MacBook Mic (default)' }, { id: 'abc', label: 'USB Mic' }, { id: 'zz', label: 'Microphone 5' }]);
  assert.equal(P.cleanDeviceId('abc+/=_.:-1'), 'abc+/=_.:-1');
  assert.equal(P.cleanDeviceId('a b'), '');
});

test('😀 the window wires reactions, status, gallery, keys and settings (chat is the Messages tab)', () => {
  assert.match(src, /else if \(act === 'chat'\) toggleChat\(\);/, 'Alt+H opens the messages');
  assert.match(src, /function toggleChat\(on\) \{\s*if \(S\.role === 'teacher'\) \{ S\.tab = 'chat';/);
  assert.doesNotMatch(src, /t: 'chatlog'|chatRoute\(|cleanChats\(/, 'one chat only: the private messages');
  assert.match(src, /if \(on && S\.role === 'student' && !myPerm\('mic'\)\)/, 'a locked microphone stays locked for Alt+A and Space too');
  assert.match(src, /if \(!camOn && S\.role === 'student' && !myPerm\('cam'\)\)/, 'a locked camera stays locked for Alt+V too');
  assert.match(src, /function onReact\(/);
  assert.match(src, /function onStatus\(/);
  assert.match(src, /ActiveSpeakersChanged[\s\S]{0,200}onSpeakers\(/);
  assert.match(src, /switchActiveDevice/, 'a device is changed in the call, never by leaving it');
  assert.match(src, /keyAction\(/);
  assert.match(src, /pttRelease/);
  assert.match(css, /\.vcStage\.vcGallery/);
  assert.match(css, /\.vcFloat/);
});

/* ================= 📒 v1.229.0: every child's live record ================= */
function learnLesson() {
  let s = P.emptySession(1700000000000, 'WED-2', 1000);
  s = P.personJoined(s, { identity: 'r:famA_s1', name: 'Ethan Lim', kind: 'roster', rosterId: 'famA_s1', uid: 'uidEthan123' }, 1000);
  s = P.personJoined(s, { identity: 'g:anon12345', name: 'Bella Koh', kind: 'trial' }, 1000);
  s = P.personJoined(s, { identity: 'g:demo-1', name: 'Demo', kind: 'demo' }, 1000);
  const open = q => Object.assign(P.cleanQuestion(q), { open: true });
  s.questions = [
    open({ id: 'q1', kind: 'mcq', text: 'Which conducts heat best?', options: ['Wood', 'Iron'], answer: 1, at: 2000, n: 1 }),
    open({ id: 'q2', kind: 'blank', text: 'Water boils at ___ °C', accepted: ['100'], at: 3000, n: 2 }),
    open({ id: 'q3', kind: 'open', text: 'Explain why', model: 'Because heat flows', at: 4000, n: 3, to: ['r:famA_s1'] }),
    open({ id: 'q4', kind: 'mcq', text: 'Guess first', options: ['A', 'B'], answer: 0, at: 4500, n: 4, predict: true })
  ];
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q1', aid: 'a1', v: 0, at: 2600 }, 2700).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q2', aid: 'a2', v: '100', at: 3100 }, 3200).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q3', aid: 'a3', v: 'it is hot', at: 4100 }, 4200).session;
  s = P.recordAnswer(s, 'r:famA_s1', { qid: 'q4', aid: 'a4', v: 1, at: 4600 }, 4700).session;
  s = P.recordAnswer(s, 'g:anon12345', { qid: 'q1', aid: 'b1', v: 1, at: 2500 }, 2600).session;
  return s;
}

test('📒 learnRows: every question meant for the child, the mark and who gave it', () => {
  const s = learnLesson();
  s.answers.q3['r:famA_s1'].ok = 'partial';
  const rows = P.learnRows(s, 'r:famA_s1', 9000);
  assert.deepEqual(plain(rows.map(r => r.id)), ['1700000000000-q1', '1700000000000-q2', '1700000000000-q3', '1700000000000-q4']);
  const [r1, r2, r3, r4] = rows;
  assert.equal(r1.m, 'wrong'); assert.equal(r1.by, 'key'); assert.equal(r1.ans, 'B. Iron'); assert.equal(r1.mine, 'A. Wood');
  assert.equal(r1.secs, 1);
  assert.equal(r2.m, 'correct');
  assert.equal(r3.m, 'partial'); assert.equal(r3.by, 'teacher', 'the teacher’s mark wins and says so');
  assert.equal(r3.ans, 'Because heat flows');
  assert.equal(r4.pred, 1);
  assert.equal(P.isMistake(r1), true);
  assert.equal(P.isMistake(r3), true);
  assert.equal(P.isMistake(r4), false, 'a prediction is never a mistake');
  assert.equal(P.isMistake(r2), false);
  assert.equal(r1.kq.answer, 1, 'the key is kept so the question can be asked again');
  assert.equal(r1.kq.to, undefined, 'never who it went to');
  const bella = P.learnRows(s, 'g:anon12345', 9000);
  assert.deepEqual(plain(bella.map(r => [r.qid, r.m])), [['q1', 'correct'], ['q2', 'none'], ['q4', 'none']], 'q3 was not hers; unanswered is kept as none');
});

test('📒 learnPlan: roster children by their /office id, demo seats and the teacher never', () => {
  const s = learnLesson();
  const plan = P.learnPlan(s, 9000);
  assert.deepEqual(plain(plan.map(p => [p.identity, p.target, p.rosterId, p.uid])), [
    ['r:famA_s1', 'roster', 'famA_s1', 'uidEthan123'],
    ['g:anon12345', 'account', '', '']
  ]);
  assert.deepEqual(plain(P.learnPlan(Object.assign({}, s, { demo: true }), 9000)), [], 'a demo lesson files nothing');
  assert.notEqual(P.learnPrint(plan), P.learnPrint([plan[0]]));
  assert.equal(P.learnPrint(plan), P.learnPrint(P.learnPlan(s, 9000)), 'the same lesson, the same fingerprint');
  assert.equal(P.learnBatches([1, 2, 3, 4, 5, 6, 7], 3).length, 3);
});

test('📒 a filed row read back: the one door; books merged; earlier mistakes to ask again', () => {
  assert.equal(P.cleanLearnRow({ id: '../x' }), null);
  const row = P.cleanLearnRow({ id: '1700000000000-q1', ep: 1700000000000, qid: 'q1', at: 5, k: 'mcq', q: 'Which?', m: 'wrong', by: 'evil', sub: 'math',
    kq: { kind: 'mcq', text: 'Which?', options: ['A', 'B'], answer: 1 } });
  assert.equal(row.by, '');
  assert.equal(row.kq.kind, 'mcq');
  assert.equal(P.officeUidOf('famA_s1'), 'office-famA-s1');
  assert.equal(P.officeUidOf('bad'), '');
  assert.deepEqual(plain(P.bookDocIds({ rosterId: 'famA_s1', uid: 'uidEthan123' })), ['office-famA-s1', 'uidEthan123']);
  assert.deepEqual(plain(P.bookDocIds({ uid: 'a b' })), []);
  const book = P.booksMerge('Ethan', [{ liveBook: { rows: [row] } }, { liveBook: { rows: [Object.assign({}, row, { at: 9 })] } }]);
  assert.equal(book.rows.length, 1, 'the same row on two records is one row');
  assert.equal(book.rows[0].at, 9);
  const list = P.revisitList({ 'r:famA_s1': book, 'r:famA_s2': { name: 'Amy', rows: [row] } }, 1700000099999, 5);
  assert.equal(list.length, 1);
  assert.deepEqual(plain(list[0].names), ['Ethan', 'Amy'], 'one question missed by two is one thing to ask again');
  assert.deepEqual(plain(P.revisitList({ x: book }, 1700000000000, 5)), [], 'this lesson’s own mistakes are on the board already');
  const again = P.revisitCompose(list[0], 'qz9', ['r:famA_s1']);
  assert.equal(again.from, 'book');
  assert.equal(again.answer, 1);
  const m = P.mirrorOf(row, { doc: 'Live lesson' });
  assert.equal(m.id, 'live-1700000000000-q1');
  assert.equal(m.v, 'wrong');
  assert.equal(P.bookSummary([row]).mistakes, 1);
});

test('📒 the window files the record at the end and never in a demo', () => {
  assert.match(src, /call\('learn', \{/);
  assert.match(src, /learnSync\(true\)/, 'the end of the lesson files everything');
  assert.match(src, /'learn'/, 'learn is refused in a demo (DEMO_OFF)');
  assert.match(src, /env\.loadBooks = function \(\) \{ return Promise\.resolve\(\{\}\); \}/);
  assert.match(html, /loadBooks: liveClassLoadBooks/);
});

/* ================================================================
   🔒 ✨ 🎛 💬 v1.228.0 — the answer lock, marks that count by
   themselves, each student's controls and messages.
   ================================================================ */
function lockedLesson(lock) {
  const s = P.emptySession(1, 'WED-2', 1000);
  s.questions = [
    P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'Pick', options: ['a', 'b', 'c'], answer: 1, at: 1, n: 1, lock }),
    P.cleanQuestion({ id: 'q2', kind: 'blank', text: '50 + 50?', accepted: ['100'], at: 2, n: 2, lock }),
    P.cleanQuestion({ id: 'q3', kind: 'open', text: 'Why?', at: 3, n: 3, lock })
  ];
  return s;
}

test('🔒 the lock travels on the question, to the child too, and an old question has none', () => {
  const q = P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['a', 'b'], lock: 10 });
  assert.equal(q.lock, 10);
  assert.equal(P.questionForStudent(q).lock, 10, 'the child must know how long they have');
  assert.equal(P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['a', 'b'] }).lock, undefined, 'a question saved before v1.228.0 keeps no lock');
  assert.equal(P.cleanQuestion({ id: 'q1', kind: 'mcq', text: 'x', options: ['a', 'b'], lock: 0 }).lock, 0);
  assert.equal(P.cleanLockSecs('evil'), 10);
  assert.equal(P.cleanLockSecs(7), 10, 'only the offered choices');
  assert.equal(P.cleanLockSecs(30), 30);
  assert.equal(P.cleanPrefs({}).lockSecs, 10, 'ten seconds by default');
  assert.equal(P.cleanPrefs({ lockSecs: 0 }).lockSecs, 0, 'no lock can be chosen');
});

test('🔒 the child’s clock: nothing counting before Send, then a countdown, then locked', () => {
  const q = { lock: 10, open: true };
  assert.equal(P.studentLockLeft(q, null, 0), null);
  assert.equal(P.studentLockLeft(q, { sent: false }, 0), null);
  const until = P.lockUntilFor(q, null, 5000);
  assert.equal(until, 15000);
  const mine = { sent: true, lockUntil: until };
  assert.equal(P.studentLockLeft(q, mine, 6000), 9000);
  assert.equal(P.studentLocked(q, mine, 14999), false);
  assert.equal(P.studentLocked(q, mine, 15000), true);
  assert.equal(P.lockUntilFor(q, mine, 9000), 15000, 'a change never restarts the clock');
  assert.equal(P.lockUntilFor({ lock: 0 }, null, 9000), 0);
  assert.equal(P.studentLocked({ lock: 0 }, { sent: true, lockUntil: 1 }, 99999), false, 'no lock = change until closed');
  assert.equal(P.lockWords(9001), '10 seconds');
  assert.equal(P.lockWords(1000), '1 second');
});

test('🔒 the teacher’s device refuses a change after the lock — judged by the child’s own clock', () => {
  let s = lockedLesson(10);
  let r = P.recordAnswer(s, 'r:a', { qid: 'q1', aid: 'a1', v: 0, at: 100000 }, 500000);
  assert.equal(r.fresh, true);
  assert.equal(r.entry.firstAt, 100000);
  assert.equal(r.entry.firstRx, 500000);
  s = r.session;
  r = P.recordAnswer(s, 'r:a', { qid: 'q1', aid: 'a2', v: 1, at: 108000 }, 508000);
  assert.equal(r.fresh, true, 'eight seconds later: still allowed');
  assert.equal(r.entry.firstAt, 100000, 'the clock runs from the FIRST answer');
  assert.equal(r.entry.firstRx, 500000);
  s = r.session;
  r = P.recordAnswer(s, 'r:a', { qid: 'q1', aid: 'a3', v: 2, at: 125000 }, 525000);
  assert.equal(r.reason, 'locked', 'twenty-five seconds later: refused');
  assert.equal(r.entry.aid, 'a2', 'the answer that stands comes back');
  // Written in time but held offline: judged by when it was written.
  r = P.recordAnswer(s, 'r:a', { qid: 'q1', aid: 'a4', v: 2, at: 109000 }, 900000);
  assert.equal(r.fresh, true, 'a change written in time and delivered late still counts');
  // No lock: change until closed.
  let open = lockedLesson(0);
  open = P.recordAnswer(open, 'r:b', { qid: 'q1', aid: 'b1', v: 0, at: 1 }, 1).session;
  assert.equal(P.recordAnswer(open, 'r:b', { qid: 'q1', aid: 'b2', v: 1, at: 9e9 }, 9e9).fresh, true);
});

test('✨ marks count by themselves once the answer is final', () => {
  let s = lockedLesson(10);
  s = P.recordAnswer(s, 'r:a', { qid: 'q1', aid: 'a1', v: 1, at: 1000 }, 1000).session;   // right
  s = P.recordAnswer(s, 'r:b', { qid: 'q1', aid: 'b1', v: 0, at: 1000 }, 1000).session;   // wrong
  const q1 = s.questions[0];
  assert.deepEqual(plain(P.autoCountPlan(s, q1, 5000, true)), [], 'not while they may still change it');
  const plan = plain(P.autoCountPlan(s, q1, 1000 + 10000 + P.LOCK_GRACE_MS, true));
  assert.deepEqual(plan.map(r => [r.identity, r.ok, r.by]), [['r:a', true, 'key'], ['r:b', false, 'key']]);
  // Closing the question makes it final at once.
  const closed = Object.assign({}, q1, { open: false });
  assert.equal(P.autoCountPlan(s, closed, 1001, true).length, 2);
  // A blank the key refused waits for Chung GPT; the key's ✗ only if the AI is off or failed.
  s = P.recordAnswer(s, 'r:a', { qid: 'q2', aid: 'a2', v: 'one hundred', at: 1000 }, 1000).session;
  const q2 = s.questions[1], late = 99999;
  assert.equal(P.autoCountPlan(s, q2, late, true).length, 0, 'waits for the AI');
  assert.equal(P.autoCountPlan(s, q2, late, false)[0].ok, false, 'AI off: the key’s mark');
  const failed = JSON.parse(JSON.stringify(s)); failed.answers.q2['r:a'].aiFail = true;
  assert.equal(P.autoCountPlan(failed, q2, late, true)[0].ok, false, 'AI failed: the key’s mark');
  const marked = JSON.parse(JSON.stringify(s)); marked.answers.q2['r:a'].ai = { v: 'correct', why: 'same number' };
  const m = plain(P.autoCountPlan(marked, q2, late, true));
  assert.deepEqual(m.map(r => [r.ok, r.by]), [[true, 'ai']], 'Chung GPT’s verdict counts');
  // An open answer with no verdict yet has nothing to give.
  s = P.recordAnswer(s, 'r:a', { qid: 'q3', aid: 'a3', v: 'because', at: 1000 }, 1000).session;
  assert.equal(P.autoCountPlan(s, s.questions[2], late, false).length, 0);
  // The teacher's own touch is never undone, and a counted mark is not counted twice.
  const held = JSON.parse(JSON.stringify(marked)); held.answers.q2['r:a'].held = true;
  assert.equal(P.autoCountPlan(held, q2, late, true).length, 0);
  const done = JSON.parse(JSON.stringify(marked)); done.answers.q2['r:a'].ok = true;
  assert.equal(P.autoCountPlan(done, q2, late, true).length, 0);
  // A prediction is never marked.
  const pq = Object.assign({}, q1, { predict: true });
  assert.equal(P.autoCountPlan(s, pq, late, true).length, 0);
  assert.equal(P.cleanPrefs({}).autoCount, true, 'on by default');
  assert.equal(P.cleanPrefs({ autoCount: false }).autoCount, false);
  assert.equal(P.markByWords({ ok: true, by: 'ai' }, 'Chung GPT'), 'marked by Chung GPT');
  assert.equal(P.markByWords({ ok: false, by: 'key' }), 'marked by the key');
  assert.equal(P.markByWords({ ok: false, by: 'teacher', held: true }), 'your mark');
});

test('💬 messages: one door, no doubles, a child sees their own and the class’s', () => {
  assert.equal(P.cleanChatLine({ x: '   ' }), null);
  assert.equal(P.cleanChatLine({ x: 'a'.repeat(999) }).x.length, P.CHAT.chars);
  assert.equal(P.cleanChatLine({ x: 'hi', f: 'evil' }).f, 't');
  assert.equal(P.cleanChatLine({ x: 'hi', f: 's', all: true }).all, undefined, 'a child cannot write to everyone');
  let c = P.chatAdd({}, 'r:a', { id: 'm1', f: 't', x: 'Unmute please', at: 2 });
  c = P.chatAdd(c, 'r:a', { id: 'm1', f: 't', x: 'Unmute please', at: 2 });
  assert.equal(c['r:a'].length, 1, 'a resend is not a second line');
  c = P.chatAdd(c, 'r:a', { id: 'm2', f: 's', x: 'ok', at: 3 });
  c = P.chatAdd(c, P.CHAT_ALL, { id: 'm3', f: 't', x: 'Everyone look up', at: 1, all: true });
  c = P.chatAdd(c, 'not an identity', { id: 'm4', f: 't', x: 'x', at: 1 });
  assert.equal(Object.keys(c).length, 2);
  assert.deepEqual(plain(P.chatFor(c, 'r:a')).map(m => m.id), ['m3', 'm1', 'm2']);
  assert.equal(P.chatUnread(c['r:a'], 0, 's'), 1);
  assert.equal(P.chatUnread(c['r:a'], 3, 's'), 0);
  assert.deepEqual(Object.keys(plain(P.cleanChat({ 'r:a': [{ x: 'hi' }], 'evil key': [{ x: 'no' }], '*': [{ x: 'all', all: true }] }))).sort(), ['*', 'r:a']);
});

test('🎛 who may unmute: the student’s own rule beats the class rule (mirrors the server)', () => {
  assert.equal(P.permAllowedHere({}, { mic: false }, 'r:a', 'mic'), true);
  assert.equal(P.permAllowedHere({}, { mic: true }, 'r:a', 'mic'), false);
  assert.equal(P.permAllowedHere({ 'r:a': { mic: 'allow' } }, { mic: true }, 'r:a', 'mic'), true);
  assert.equal(P.permAllowedHere({ 'r:a': { cam: 'block' } }, {}, 'r:a', 'cam'), false);
});

test('🎛 💬 🔒 the window: controls on every tile, a Messages tab, the lock shown, all written safely', () => {
  assert.match(src, /function paintTileCtl\(/);
  assert.match(src, /\{ id: 'chat', icon: '💬', label: 'Messages' \}/);
  assert.match(src, /call\('allow', body\)/, 'permissions go through the server');
  assert.match(src, /if \(msg\.t === 'msg'\) return onChat\(from, msg\);/, 'the teacher hears a child');
  assert.match(src, /if \(msg\.t === 'perm'\) return onPerm\(msg\);/);
  assert.match(src, /'⏳ You can change your answer for '/);
  assert.match(src, /'🔒 Your answer is locked in\.'/);
  assert.match(src, /action === 'allow' \|\| action === 'chat'\) \{/, 'a demo’s permissions (and message rules) go to the demo room');
  assert.match(css, /\.vcTileCtl \{/);
  assert.match(css, /\.vcChatBox \{/);
  assert.match(css, /\.vcLockBar > i \{/);
  // The new sections write text only.
  const from = src.indexOf('PER-STUDENT CONTROLS (v1.228.0)');
  const to = src.indexOf('function onChat(');
  assert.ok(from > 0 && to > from);
  assert.doesNotMatch(src.slice(from, to), /innerHTML/);
  // The confirm step is gone from the default board, kept for those who turn auto off.
  assert.match(src, /var autoOn = autoCountOn\(\) && !q\.predict;/);
  assert.match(src, /✓ Confirm all \(/);
});

/* ================= 💬 v1.233.0: the message button, and only ever the teacher ================= */
test('💬 a child messages the teacher and NOBODY else; the teacher one child or everyone here', () => {
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', 't:teacher1', ['r:bob', 'r:amy'])), ['t:teacher1'], 'a child’s message goes to the teacher only, whoever it names');
  assert.deepEqual(plain(P.msgDestinations('student', P.CHAT_ALL, 't:teacher1', ['r:bob', 'r:amy'])), ['t:teacher1'], 'a child cannot write to the class');
  assert.deepEqual(plain(P.msgDestinations('student', null, 'r:bob', null)), [], 'a classmate is never the teacher');
  assert.deepEqual(plain(P.msgDestinations('student', null, 'g:demo-2', null)), [], 'nor is a demo seat');
  assert.deepEqual(plain(P.msgDestinations('student', null, '', null)), [], 'no teacher here: nobody');
  assert.deepEqual(plain(P.msgDestinations('teacher', 'r:amy', null, [])), ['r:amy']);
  assert.deepEqual(plain(P.msgDestinations('teacher', 't:other', null, [])), [], 'the teacher’s messages go to children');
  assert.deepEqual(plain(P.msgDestinations('teacher', 'evil', null, [])), []);
  assert.deepEqual(plain(P.msgDestinations('teacher', P.CHAT_ALL, null, ['r:amy', 'g:x1', 't:me', 'r:amy', 'junk'])), ['r:amy', 'g:x1']);
  assert.deepEqual(plain(P.msgDestinations('', 'r:amy', 't:a', ['r:amy'])), [], 'no role, no message');
});

test('💬 hearsFrom: a child hears only the teacher, the teacher only children', () => {
  assert.equal(P.hearsFrom('student', 't:abc'), true);
  assert.equal(P.hearsFrom('student', 'r:fam_1'), false, 'a classmate is never heard');
  assert.equal(P.hearsFrom('student', 'g:demo-3'), false);
  assert.equal(P.hearsFrom('teacher', 'r:fam_1'), true);
  assert.equal(P.hearsFrom('teacher', 'g:abc'), true);
  assert.equal(P.hearsFrom('teacher', 't:another'), false);
  assert.equal(P.hearsFrom('student', 't:'), false, 'not an identity');
  assert.equal(P.hearsFrom('student', undefined), false);
  assert.equal(P.hearsFrom('', 't:abc'), false);
});

/* ================= 🔕 👥 v1.259.0: the teacher's two message switches ================= */
test('🔕 chat rules: students may message the teacher, never each other, unless the teacher changes it', () => {
  assert.deepEqual(plain(P.cleanChatRules(null)), { students: true, peers: false });
  assert.deepEqual(plain(P.CHAT_RULES), { students: true, peers: false });
  assert.deepEqual(plain(P.cleanChatRules({ students: 0, peers: 1 })), { students: true, peers: false }, 'only true / false count');
  assert.equal(P.peersOpen({ students: true, peers: true }), true);
  assert.equal(P.peersOpen({ students: false, peers: true }), false, 'messages off stops classmates too');
  assert.equal(P.peersOpen(null), false);
  assert.deepEqual(plain(P.chatRulesChange(null, { students: false })), { students: false, peers: false });
  assert.deepEqual(plain(P.chatRulesChange({ students: false, peers: true }, { students: true })), { students: true, peers: true }, 'one press back on; the classmate switch is kept');
  assert.equal(P.chatRulesChange({}, {}), null);
  assert.equal(P.chatRuleWords({ students: false }).off, true);
  assert.match(P.chatRuleWords({ students: false }).line, /turned messages off/);
  assert.match(P.chatRuleWords({ peers: true }).line, /classmate/);
  assert.match(P.chatRuleWords(null).line, /Only your teacher/);
});

test('🔕 messages off: a child\'s message goes nowhere, and the teacher\'s device drops one that comes anyway', () => {
  const off = { students: false, peers: true };
  assert.deepEqual(plain(P.msgDestinations('student', null, 't:teacher1', [], off)), [], 'nobody, not even the teacher');
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', 't:teacher1', ['r:bob'], off)), []);
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'msg', x: 'hi' }, off), false, 'the teacher\'s own device drops it');
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'a', aid: 'x' }, off), true, 'answers still come in');
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'hand', up: true }, off), true, 'and raised hands');
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'msg', x: 'hi' }, { students: true }), true, 'back on: heard again');
  assert.equal(P.hearsFrom('student', 't:abc', { t: 'msg', x: 'hi' }, off), true, 'the teacher can still message them');
  // The teacher's messages are never stopped by it.
  assert.deepEqual(plain(P.msgDestinations('teacher', 'r:amy', null, ['r:amy'], off)), ['r:amy']);
});

test('👥 classmates: only while the teacher allows it, only a message, always copied to the teacher', () => {
  const peers = { students: true, peers: true };
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', 't:teacher1', ['r:bob', 'r:amy'], peers)), ['r:bob', 't:teacher1'], 'Bob, with a copy to the teacher');
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', 't:teacher1', ['r:amy'], peers)), ['t:teacher1'], 'not here: only the teacher');
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', 't:teacher1', ['r:bob'], { students: true })), ['t:teacher1'], 'off by default');
  assert.deepEqual(plain(P.msgDestinations('student', 't:other', 't:teacher1', ['t:other'], peers)), ['t:teacher1'], 'never another teacher identity');
  assert.deepEqual(plain(P.msgDestinations('student', P.CHAT_ALL, 't:teacher1', ['r:bob'], peers)), ['t:teacher1'], 'never the whole class');
  assert.deepEqual(plain(P.msgDestinations('student', 'r:bob', '', ['r:bob'], peers)), [], 'no teacher here: nobody (nothing unseen)');
  // On a classmate's device: a message only, and only while allowed.
  assert.equal(P.hearsFrom('student', 'r:fam_1', { t: 'msg', to: 'r:me', x: 'hi' }, peers), true);
  assert.equal(P.hearsFrom('student', 'r:fam_1', { t: 'msg', to: 'r:me', x: 'hi' }, { students: true }), false, 'off by default');
  assert.equal(P.hearsFrom('student', 'r:fam_1', { t: 'msg', x: 'hi' }, { students: false, peers: true }), false, 'messages off');
  for (const t of ['img', 'q', 'state', 'mark', 'reveal', 'chat', 'perm', 'end', 'hand'])
    assert.equal(P.hearsFrom('student', 'r:fam_1', { t }, peers), false, 'never a ' + t + ' from a classmate');
  assert.equal(P.hearsFrom('student', 'r:fam_1'), false, 'no packet: the old rule');
  // The teacher's copy of a classmate message is dropped while classmates may not write.
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'msg', to: 'r:bob' }, { students: true }), false);
  assert.equal(P.hearsFrom('teacher', 'r:amy', { t: 'msg', to: 'r:bob' }, peers), true);
});

test('👥 a line between classmates: kept with who it went to, never counted as a question for the teacher', () => {
  assert.deepEqual(plain(P.cleanChatLine({ id: 'm1', f: 's', p: 'r:bob', x: 'hi', at: 5 })), { id: 'm1', f: 's', x: 'hi', at: 5, p: 'r:bob' });
  assert.deepEqual(plain(P.cleanChatLine({ id: 'm1', f: 'c', p: 'r:bob', x: 'hi', at: 5 })), { id: 'm1', f: 'c', x: 'hi', at: 5, p: 'r:bob' });
  assert.equal(P.cleanChatLine({ id: 'm1', f: 'c', x: 'hi', at: 5 }), null, 'a classmate line names the classmate');
  assert.equal(P.cleanChatLine({ id: 'm1', f: 's', p: 't:teach', x: 'hi', at: 5 }).p, undefined, 'never a teacher as the classmate');
  assert.equal(P.cleanChatLine({ id: 'm1', f: 't', p: 'r:bob', x: 'hi', at: 5 }).p, undefined);
  const chat = { 'r:amy': [{ id: 'a1', f: 's', x: 'to teacher', at: 1 }, { id: 'a2', f: 's', p: 'r:bob', x: 'to bob', at: 2 }] };
  assert.equal(P.chatUnread(chat['r:amy'], 0, 's'), 1, 'only the line to the teacher is waiting');
  const bob = plain(P.chatFor(chat, 'r:bob'));
  assert.deepEqual(bob, [{ id: 'a2', f: 'c', p: 'r:amy', x: 'to bob', at: 2 }], 'Bob\'s rejoin gets Amy\'s line, as from Amy');
  assert.equal(P.chatFor(chat, 'r:amy').length, 2);
});

test('🔕 the switches: one door, on the bar, kept on the server, told to the room', () => {
  const set = src.slice(src.indexOf('function setChatRules('), src.indexOf('function chatRuleSwitch('));
  assert.match(set, /chatRulesChange\(S\.chatRules, change\)/);
  assert.match(set, /broadcast\(\{ t: 'chat', rules: next \}\)/);
  assert.match(set, /call\('chat', \{ students: next\.students, peers: next\.peers \}\)/);
  assert.match(src, /kids\.appendChild\(chatRuleSwitch\(\)\);/, 'on the teacher\'s bar');
  assert.match(src.slice(src.indexOf('function chatRuleSwitch('), src.indexOf('function chatRulesPanel(')), /'vcCore vcChatLockCtl vcRuleSwitch'/, 'a core control: shown even in the small window');
  assert.match(src, /if \(msg\.t === 'chat'\) return onChatRules\(msg\.rules, false\);/, 'a child hears it from the teacher only (after the door)');
  assert.match(src, /chatRules: S\.chatRules \}, \[identity\]\)/, 'a rejoin is told');
  assert.match(src, /if \(res\.chatRules\) S\.chatRules = cleanChatRules\(res\.chatRules\);/, 'the token\'s copy wins on a reload');
  assert.match(src, /action === 'allow' \|\| action === 'chat'/, 'a demo keeps its own rules');
  // A classmate's packet can only ever reach onPeerChat.
  const body = src.slice(src.indexOf('function onData(msg, p) {'), src.indexOf('function restorePhotoOwners('));
  assert.match(body, /if \(roleOfIdentity\(from\) !== 'teacher'\) return msg\.t === 'msg' \? onPeerChat\(from, msg\) : undefined;/);
  assert.ok(body.indexOf('onPeerChat(') < body.indexOf("msg.t === 'q'"));
});

test('💬 the one door is at the top of onData: no picture, message or question from a classmate', () => {
  const at = src.indexOf('function onData(msg, p) {');
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf('function imageArrived(', at));
  const gate = body.indexOf('if (!hearsFrom(S.role, from, msg, S.chatRules)) return;');
  assert.ok(gate > 0, 'the gate is there');
  assert.ok(gate < body.indexOf("msg.t === 'img'"), 'pictures pass the gate too (they used to be taken from anyone)');
  assert.ok(gate < body.indexOf("msg.t === 'msg'"));
  assert.doesNotMatch(body, /fromRole/, 'one gate, not two that can drift');
  // A child's send goes through msgDestinations('student', …) and nothing else.
  const mine = src.slice(src.indexOf('function sendMyChat('), src.indexOf('function myUnread('));
  assert.match(mine, /msgDestinations\('student', peer \|\| null, teacherIdentity\(\), here, r\)/);
  assert.doesNotMatch(mine, /broadcast\(|presentStudents\(/, 'never the class');
  const theirs = src.slice(src.indexOf('function sendChat('), src.indexOf('function onChat('));
  assert.match(theirs, /msgDestinations\('teacher', who, null, presentStudents\(\)\)/);
  assert.match(theirs, /send\(msg, to\)/);
  // The teacher never forwards a child's words to anyone.
  const onChat = src.slice(src.indexOf('function onChat('), src.indexOf('function pushQuestion('));
  assert.doesNotMatch(onChat, /\bsend\(|broadcast\(/);
  // Still one chat only.
  assert.doesNotMatch(src, /t: 'chatlog'|chatRoute\(|cleanChats\(/);
});

test('💬 the quick box sits beside its button, inside the window', () => {
  const view = { width: 1000, height: 700 };
  let p = P.quickMsgPlace({ left: 600, top: 40, width: 100, height: 32 }, view, 320, 300);
  assert.equal(p.side, 'below');
  assert.equal(p.top, 78);
  assert.equal(p.left, 380, 'its right edge lines up with the button’s');
  p = P.quickMsgPlace({ left: 600, top: 600, width: 100, height: 32 }, view, 320, 300);
  assert.equal(p.side, 'above');
  assert.equal(p.top, 294);
  p = P.quickMsgPlace({ left: 0, top: 10, width: 40, height: 32 }, view, 320, 300);
  assert.equal(p.left, 8, 'never off the left edge');
  p = P.quickMsgPlace({ left: 900, top: 300, width: 90, height: 32 }, { width: 1000, height: 500 }, 320, 300);
  assert.ok(p.top >= 8 && p.top + 300 <= 492, 'too tall for either side: kept inside');
  p = P.quickMsgPlace(null, view, 320, 300);
  assert.equal(p.side, 'middle');
  assert.deepEqual([p.left, p.top], [340, 200]);
  p = P.quickMsgPlace(null, { width: 200, height: 100 }, 320, 300);
  assert.deepEqual([p.left, p.top], [8, 8], 'a window smaller than the box: top left');
});

test('💬 the tile button: labelled, and says what is waiting', () => {
  assert.deepEqual(plain(P.msgPillWords('Amy Tan', 0)), { label: 'Message', title: 'Message Amy Tan — only they see it', hot: false });
  const w = P.msgPillWords('Amy Tan', 2);
  assert.equal(w.label, '2 new');
  assert.equal(w.hot, true);
  assert.match(w.title, /2 new messages from Amy Tan/);
  assert.equal(P.msgPillWords('', 1).title, '1 new message from this student — press to read and reply');
  assert.ok(P.QUICK_MSGS.length >= 5 && P.QUICK_MSGS.every(x => typeof x === 'string' && x.length < 60));
});

test('💬 the window: its own button on every tile, the bar, answers and hands; text only', () => {
  assert.match(src, /t\.msg = btn\('vcTileMsg'/, 'every student tile has its own message button');
  assert.match(src, /function paintTileMsg\(/);
  assert.match(src, /paintTileCtl\(id, t\);\n\s*paintTileMsg\(id, t\);/);
  const strip = src.slice(src.indexOf('function paintTileCtl('), src.indexOf('function paintTileMsg('));
  assert.doesNotMatch(strip, /'💬'/, '💬 is no longer one grey icon among the controls');
  assert.match(src, /ctl\('vcCore vcMsgCtl'/, 'the bar has its own 💬 Message button');
  assert.match(src, /action\('vcAnsMsg'/, 'a 💬 on each answer');
  assert.match(src, /QUICK_MSGS\.forEach/);
  const from = src.indexOf('THE QUICK BOX (v1.233.0)');
  const to = src.indexOf('function placeQuickMsg(');
  assert.ok(from > 0 && to > from);
  assert.doesNotMatch(src.slice(from, to), /innerHTML/);
  assert.match(src, /if \(S\.quick\) \{ closeQuickMsg\(\); return; \}/, 'Escape closes it first');
  assert.match(src, /function disconnect\(\) \{\n\s*talkStop\(true, false\);\n\s*closeQuickMsg\(\);/);
  assert.match(css, /\.vcTileMsg \{[^}]*background: #2f6fd6/);
  assert.doesNotMatch(css.match(/\.vcTileMsg \{[^}]*\}/)[0], /opacity: *0/, 'never hidden until hover');
  assert.match(css, /\.vcQmsg \{/);
  assert.match(css, /\.vcStrip \.vcTile \{ container-type: inline-size; \}/);
  assert.doesNotMatch(css, /\.vcTileUnread/);
});

// 🔤 v1.238.0: Zhi Kai's photo — the MCQ letters sat alone in the middle of
// each box and the words ran on one line out of it, over the next option and
// off the card. .vcBtn (nowrap, centred) and the start card's settings .vcOpt
// (flex-wrap: wrap) both reached the question's option buttons.
test('🔤 a long option has a row of its own, a short one keeps two columns', () => {
  assert.equal(P.optionsLong(['Iron', 'Wood', 'Glass', 'Copper']), false);
  assert.equal(P.optionsLong(['True', 'False']), false);
  assert.equal(P.optionsLong(['They anchor the plant firmly to the ground', 'Iron']), true);
  assert.equal(P.optionsLong('x'.repeat(80)), false, 'not a list');
  assert.equal(P.optionsLong(['x'.repeat(P.OPTION_LONG_CHARS)]), false);
  assert.equal(P.optionsLong(['x'.repeat(P.OPTION_LONG_CHARS + 1)]), true);
  assert.match(src, /'vcOpts' \+ \(table \? ' vcOptsTable' : \(optionsLong\(q\.options\) \? ' vcOptsLong' : ''\)\)/);
});

test('🔤 the option words wrap inside their box on every view of the card', () => {
  const rule = (sel) => { const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}')); assert.ok(m, sel); return m[1]; };
  const opt = rule('.vcQ .vcBtn.vcOpt');
  assert.match(opt, /white-space: normal/, 'never the button nowrap');
  assert.match(opt, /justify-content: flex-start/, 'the letter beside the words, not centred alone');
  assert.match(opt, /flex-wrap: nowrap/, 'never the settings card\'s wrap');
  const text = rule('.vcQ .vcOptText');
  assert.match(text, /min-width: 0/);
  assert.match(text, /overflow-wrap: anywhere/);
  assert.match(css, /\.vcQ \.vcOpts \{ margin-top: 0; padding-top: 0; border-top: 0;/, 'the settings card\'s rule line stays off the card');
  assert.match(rule('.vcQ .vcOpts.vcOptsLong:not(.vcOptsTable)'), /grid-template-columns: 1fr/);
  assert.match(rule('.vcQ .vcOptsTable .vcBtn.vcOpt'), /display: grid/, 'table options keep their columns');
  assert.match(css, /minmax\(min\(200px, 100%\), 1fr\)/, 'a narrow card never holds a 200px column it cannot fit');
  assert.match(css, /\.vcPv\[style\*="520px"\] \.vcPvLayer \.vcQ \.vcOpts:not\(\.vcOptsTable\):not\(\.vcOptsLong\)/, 'the tablet Student view keeps long options in one column');
  // the fix must come AFTER the rules it beats only by specificity, never by order alone
  assert.ok(css.indexOf('.vcQ .vcBtn.vcOpt {') > css.indexOf('.vcBtn {'));
});

/* ================= 📸 v1.241.0: keep the screenshot from the class, an instruction box you can't miss ================= */
test('📸 aiSendAsk carries "shot: false" only when the teacher kept the screenshot back', () => {
  const img = 'data:image/jpeg;base64,AAAA';
  assert.equal(P.aiSendAsk(img, 'mcq', '', true).shot, undefined, 'the usual ask is unchanged');
  assert.equal(P.aiSendAsk(img, 'mcq', '').shot, undefined);
  assert.equal(P.aiSendAsk(img, 'mcq', '', false).shot, false);
  assert.equal(P.cleanPrefs({}).aiSendShot, true, 'the screenshot goes by default, as before');
  assert.equal(P.cleanPrefs({ aiSendShot: false }).aiSendShot, false, 'the switch is remembered');
  assert.equal(P.cleanPrefs({ aiSendShot: 'no' }).aiSendShot, true, 'only a real false keeps it back');
});

test('📸 a hidden picture stays with the teacher: cleanQuestion keeps it, questionForStudent drops it', () => {
  const img = { ref: 'img1', n: 2 };
  const q = P.cleanQuestion({ id: 'q1', kind: 'open', text: 'Why does the ice melt?', img, imgHidden: true });
  assert.deepEqual(plain(q.img), img, 'the teacher still sees the worksheet picture on the board');
  assert.equal(q.imgHidden, true);
  const out = plain(P.questionForStudent(q));
  assert.equal(out.img, undefined, 'the class never gets the picture');
  assert.equal(out.text, 'Why does the ice melt?');
  const shown = plain(P.questionForStudent(P.cleanQuestion({ id: 'q2', kind: 'open', text: 'Why?', img })));
  assert.deepEqual(shown.img, img, 'a picture that is not hidden still goes, as before');
  assert.equal(P.cleanQuestion({ id: 'q3', kind: 'open', text: '', img, imgHidden: true }), null, 'a hidden picture with no words is no question at all');
  assert.ok(P.cleanQuestion({ id: 'q4', kind: 'open', text: '', img }), 'a picture-only question that the class sees still works');
  assert.equal(P.cleanQuestion({ id: 'q5', kind: 'open', text: 'x', img, imgHidden: 'yes' }).imgHidden, undefined, 'only a real true hides it');
});

test('📸 privateImageRefs and studentImageRef never hand out a hidden picture', () => {
  assert.equal(P.studentImageRef({ img: { ref: 'a1', n: 1 } }), 'a1');
  assert.equal(P.studentImageRef({ img: { ref: 'a1', n: 1 }, imgHidden: true }), '');
  assert.equal(P.studentImageRef(null), '');
  const refs = plain(P.privateImageRefs({ questions: [{ img: { ref: 'a1', n: 1 }, imgHidden: true }, { img: { ref: 'b1', n: 1 } }] }));
  assert.deepEqual(refs, { a1: true }, 'only the hidden one is private');
  assert.deepEqual(plain(P.privateImageRefs(null)), {});
});

test('📸 the window: the board, rejoin and image requests all go through the student door', () => {
  assert.match(src, /studentImageRef\(q\)/);
  assert.match(src, /privateImageRefs\(S\.session\)/, 'a student asking for a hidden picture by name gets nothing');
  assert.match(src, /vcShotPrivate/, 'the teacher sees which pictures the class did not get');
  assert.match(src, /role', 'switch'/, 'the screenshot switch is a real switch for screen readers');
});

test('📸 the glue: a kept-back screenshot changes the prompt, a shown one leaves it as it was', () => {
  const read = html.slice(html.indexOf('async function liveClassReadQuestion'), html.indexOf('var LIVE_MARK_SYS'));
  assert.match(read, /var kept = !!\(ask && ask\.shot === false\);/);
  assert.match(read, /LIVE_DESIGN_COMMON\.replace\(LIVE_SHOT_SENT, LIVE_SHOT_KEPT\)/);
  assert.match(html, /var LIVE_DESIGN_COMMON = [\s\S]{0,200}' \+ LIVE_SHOT_SENT \+/, 'the replace has something to find');
  assert.match(html, /var LIVE_SHOT_KEPT = [\s\S]{0,600}never copy, describe or hint at it/);
});

test('🎯 one-tap instructions add to the box, and tap again to take them out', () => {
  assert.ok(P.AI_SEND_PRESETS.length >= 4);
  P.AI_SEND_PRESETS.forEach(p => { assert.ok(p.id && p.label && p.text, 'every chip has words'); });
  const hide = P.AI_SEND_PRESETS.find(p => p.id === 'hide').text;
  const harder = P.AI_SEND_PRESETS.find(p => p.id === 'harder').text;
  let n = P.aiSendNoteAdd('', hide);
  assert.equal(n, hide);
  assert.equal(P.aiSendNoteHas(n, hide.toUpperCase()), true, 'matching ignores case');
  n = P.aiSendNoteAdd(n, harder);
  assert.equal(n, hide + '. ' + harder);
  assert.equal(P.aiSendNoteAdd(n, harder), n, 'never added twice');
  n = P.aiSendNoteDrop(n, hide);
  assert.equal(n, harder, 'taken out cleanly, the rest kept');
  assert.equal(P.aiSendNoteDrop(n, harder), '');
  assert.equal(P.aiSendNoteDrop('Use the word evaporation', harder), 'Use the word evaporation', 'the teacher\'s own words are never touched');
  const long = 'x'.repeat(395);
  assert.equal(P.aiSendNoteAdd(long, harder), long, 'never past the box limit');
});

test('⚙ aiSendSummary says the folded settings in one line', () => {
  const s = P.aiSendSummary(P.cleanPrefs({}), 'Chung GPT');
  assert.match(s, /Goes straight out/);
  assert.match(s, /Chung GPT marks/);
  assert.match(s, /10 s/);
  assert.match(P.aiSendSummary(P.cleanPrefs({ aiReview: true }), 'Chung GPT'), /You check before it goes/);
  assert.doesNotMatch(P.aiSendSummary(P.cleanPrefs({ aiMark: false }), 'Chung GPT'), /Chung GPT marks/);
});

test('✍ the composer folds away until it is needed, and the CSS has every new piece', () => {
  assert.match(src, /'vcOwn'/);
  assert.match(src, /S\.ownOpen \|\| composeHasContent\(c\)/, 'a half-written question is never hidden');
  ['.vcAiNote', '.vcAiPreset', '.vcAiShot', '.vcSwitch', '.vcSwitchKnob', '.vcOwn', '.vcShotPrivate', '.vcThumbPrivate'].forEach(sel => {
    assert.ok(css.includes(sel + ' ') || css.includes(sel + '{') || css.includes(sel + ','), 'css for ' + sel);
  });
});

test('🔗 a link in a message is a real link; nothing else ever is', () => {
  const parts = (t) => plain(P.linkParts(t));
  assert.deepEqual(parts('Do the quiz: https://forms.gle/AbC123.'), [
    { t: 'text', x: 'Do the quiz: ' },
    { t: 'link', x: 'https://forms.gle/AbC123', href: 'https://forms.gle/AbC123' },
    { t: 'text', x: '.' }
  ]);
  assert.deepEqual(parts('www.blooket.com/play?id=55'), [{ t: 'link', x: 'www.blooket.com/play?id=55', href: 'https://www.blooket.com/play?id=55' }]);
  assert.deepEqual(parts('(see https://en.wikipedia.org/wiki/Heat_(physics))'), [
    { t: 'text', x: '(see ' },
    { t: 'link', x: 'https://en.wikipedia.org/wiki/Heat_(physics)', href: 'https://en.wikipedia.org/wiki/Heat_(physics)' },
    { t: 'text', x: ')' }
  ]);
  const two = P.linkParts('A http://a.com/x and https://b.org!').filter((p) => p.t === 'link');
  assert.deepEqual(plain(two.map((p) => p.x)), ['http://a.com/x', 'https://b.org']);
  for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'https://user:pw@evil.com/', 'mailto:a@b.com', 'https://', 'Well done everyone', 'xhttps://a.com', 'https://nodot']) {
    assert.equal(P.hasLink(bad), false, bad);
  }
  assert.equal(P.linkParts('').length, 0);
  assert.equal(P.linkHref('https://a.com/<script>'), 'https://a.com/%3Cscript%3E');
  // Every word comes back: joining the parts gives the message unchanged.
  const msg = 'Join https://gimkit.com/join now, then www.kahoot.it (pin 12345)';
  assert.equal(P.linkParts(msg).map((p) => p.x).join(''), msg);
  // A long quiz link is not cut short.
  assert.ok(P.CHAT.chars >= 500);
});

test('🔗 every chat line is drawn by chatTextNode, with safe links', () => {
  assert.equal((src.match(/el\('span', 'vcChatText', m\.x\)/g) || []).length, 0, 'no chat line is plain text any more');
  assert.equal((src.match(/row\.appendChild\(chatTextNode\(m\.x\)\)/g) || []).length, 3);
  const fn = src.slice(src.indexOf('function chatTextNode('), src.indexOf('function readJson('));
  assert.match(fn, /a\.rel = 'noopener noreferrer'/);
  assert.match(fn, /a\.target = '_blank'/);
  assert.match(fn, /a\.href = p\.href/);
  assert.match(fn, /createTextNode\(p\.x\)/);
  assert.doesNotMatch(fn, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.match(src, /hasLink\(msg\.x\) \? '💬 Your teacher sent you a link/);
  const css = fs.readFileSync(new URL('live-class.css', root), 'utf8');
  assert.match(css, /\.vcChatLink \{/);
});

/* ---------- 🪟 v1.249.0: the window you can move, resize and fold at every size ---------- */
test('🪟 four sizes, each with its own words, and a phone has no separate Window', () => {
  assert.deepEqual(plain(P.WIN_VIEWS), ['bar', 'mini', 'float', 'full']);
  assert.equal(P.cleanWinView('nonsense'), 'float');
  assert.equal(P.cleanWinView('bar'), 'bar');
  for (const v of P.WIN_VIEWS) {
    assert.ok(P.WIN_VIEW_INFO[v].label, v);
    assert.ok(P.WIN_VIEW_INFO[v].title.length > 10, v);
  }
  assert.equal(P.WIN_VIEW_INFO.mini.label, 'Small');
  assert.equal(P.WIN_VIEW_INFO.full.label, 'Full screen');
  assert.match(P.winGripWords('float'), /Drag/);
  assert.match(P.winGripWords('bar'), /tap it to open/);
});

test('🪟 every size but full screen can be pulled; a bar only longer or shorter', () => {
  assert.deepEqual(plain(P.winEdgesFor('full')), []);
  assert.deepEqual(plain(P.winEdgesFor('bar')), ['e', 'w']);
  assert.deepEqual(plain(P.winEdgesFor('mini')).sort(), ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
  assert.deepEqual(plain(P.winEdgesFor('float')).sort(), ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
  assert.deepEqual(plain(P.winMin('bar', 'teacher')), { w: 300, h: 56 });
  assert.deepEqual(plain(P.winMin('mini', 'student')), { w: 240, h: 170 });
  assert.ok(P.winMin('float', 'teacher').w > P.winMin('float', 'student').w);
});

test('🪟 the bar and the small window first appear bottom-right, on the screen', () => {
  for (const [vw, vh] of [[1280, 800], [1024, 768], [390, 760]]) {
    for (const v of ['bar', 'mini']) {
      const b = P.winDefaultBox(v, vw, vh);
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= vw && b.y + b.h <= vh, v + ' ' + vw);
      assert.ok(b.x + b.w > vw - 40 && b.y + b.h > vh - 40, 'bottom-right ' + v + ' ' + vw);
    }
  }
  assert.equal(P.winDefaultBox('bar', 1280, 800).h, P.WIN_BAR_H);
});

test('🪟 a drag moves the box, keeps it on the screen and snaps to an edge', () => {
  const b = { x: 300, y: 200, w: 400, h: 300 };
  assert.deepEqual(plain(P.moveWinBox(b, 50, -40, 1280, 800, 0)), { x: 350, y: 160, w: 400, h: 300 });
  // Off the screen: stops 8px in.
  assert.deepEqual(plain(P.moveWinBox(b, 5000, 5000, 1280, 800, 0)), { x: 872, y: 492, w: 400, h: 300 });
  assert.deepEqual(plain(P.moveWinBox(b, -5000, -5000, 1280, 800, 0)), { x: 8, y: 8, w: 400, h: 300 });
  // Within the snap of the left edge: flush to it.
  assert.equal(P.moveWinBox(b, -285, 0, 1280, 800, 14).x, 8);
  // Further away: no snap.
  assert.equal(P.moveWinBox(b, -200, 0, 1280, 800, 14).x, 100);
  // The size never changes on a move.
  const m = P.moveWinBox(b, 123, 45, 1280, 800);
  assert.equal(m.w, 400); assert.equal(m.h, 300);
});

test('🪟 a pull moves only the edges pulled, stops at the smallest size and the screen', () => {
  const b = { x: 300, y: 200, w: 400, h: 300 };
  const min = { w: 240, h: 170 };
  assert.deepEqual(plain(P.resizeWinBox(b, 'e', 60, 99, min, 1280, 800)), { x: 300, y: 200, w: 460, h: 300 });
  assert.deepEqual(plain(P.resizeWinBox(b, 'w', 60, 99, min, 1280, 800)), { x: 360, y: 200, w: 340, h: 300 });
  assert.deepEqual(plain(P.resizeWinBox(b, 'n', 99, -50, min, 1280, 800)), { x: 300, y: 150, w: 400, h: 350 });
  assert.deepEqual(plain(P.resizeWinBox(b, 's', 99, 40, min, 1280, 800)), { x: 300, y: 200, w: 400, h: 340 });
  assert.deepEqual(plain(P.resizeWinBox(b, 'nw', -20, -20, min, 1280, 800)), { x: 280, y: 180, w: 420, h: 320 });
  assert.deepEqual(plain(P.resizeWinBox(b, 'se', 30, 30, min, 1280, 800)), { x: 300, y: 200, w: 430, h: 330 });
  // Too small: the far edge stays and the size stops at the minimum.
  assert.deepEqual(plain(P.resizeWinBox(b, 'se', -9999, -9999, min, 1280, 800)), { x: 300, y: 200, w: 240, h: 170 });
  assert.deepEqual(plain(P.resizeWinBox(b, 'nw', 9999, 9999, min, 1280, 800)), { x: 460, y: 330, w: 240, h: 170 });
  // Too big: stops 8px inside the screen.
  const big = P.resizeWinBox(b, 'se', 9999, 9999, min, 1280, 800);
  assert.equal(big.x + big.w, 1272); assert.equal(big.y + big.h, 792);
  const big2 = P.resizeWinBox(b, 'nw', -9999, -9999, min, 1280, 800);
  assert.equal(big2.x, 8); assert.equal(big2.y, 8);
  assert.equal(big2.x + big2.w, 700);
  // An unknown edge is the corner.
  assert.deepEqual(plain(P.resizeWinBox(b, 'zz', 10, 10, min, 1280, 800)), { x: 300, y: 200, w: 410, h: 310 });
});

test('🪟 arrow keys on the ⠿ handle move, Shift+arrows resize', () => {
  assert.deepEqual(plain(P.winKeyStep('ArrowLeft', false)), { dx: -24, dy: 0, dw: 0, dh: 0 });
  assert.deepEqual(plain(P.winKeyStep('ArrowDown', true)), { dx: 0, dy: 0, dw: 0, dh: 24 });
  assert.equal(P.winKeyStep('Enter', false), null);
});

test('👥 Gallery or Speaker, and who is big in Speaker view', () => {
  assert.deepEqual(plain(P.TEACHER_VIEWS), ['gallery', 'speaker']);
  assert.equal(P.cleanTeacherView('speaker'), 'speaker');
  assert.equal(P.cleanTeacherView('odd'), 'gallery');
  assert.equal(P.cleanPrefs({}).tview, 'gallery');
  assert.equal(P.cleanPrefs({ tview: 'speaker' }).tview, 'speaker');
  const ids = ['a', 'b', 'c'];
  assert.equal(P.spotlightPick([], 'a'), '');
  assert.equal(P.spotlightPick(ids, 'c', { b: true }, { a: true }), 'c', 'a pin wins');
  assert.equal(P.spotlightPick(ids, 'gone', { b: true }, { a: true }), 'b', 'then whoever is talking');
  assert.equal(P.spotlightPick(ids, '', {}, { c: true }), 'c', 'then a hand up');
  assert.equal(P.spotlightPick(ids, '', {}, {}), 'a', 'else the first');
});

test('🎤 the mic and camera buttons say what a press will DO', () => {
  assert.deepEqual(plain(P.micCtlWords(true, false)).label, 'Mute');
  assert.deepEqual(plain(P.micCtlWords(false, false)).label, 'Unmute');
  assert.equal(P.micCtlWords(false, true).label, 'Locked');
  assert.match(P.micCtlWords(false, true).title, /raise your hand/);
  assert.equal(P.camCtlWords(true, false).label, 'Stop video');
  assert.equal(P.camCtlWords(false, false).label, 'Start video');
  assert.equal(P.camCtlWords(false, true).label, 'Locked');
});

test('🪟 the window wiring: grips everywhere, pointer capture, touch and remembered boxes', () => {
  assert.match(src, /S\.edges\[edge\] = h|S\.edges = \{\}/);
  assert.match(src, /setPointerCapture\(e\.pointerId\)/);
  assert.match(src, /boxKey\(view\)/);
  assert.match(src, /winKey\(\) \+ ':mini'|':' \+ view/);
  assert.match(css, /\.vcEdge\[data-edge="nw"\]|\.vcEdge\[data-edge=nw\]/);
  assert.match(css, /touch-action: ?none/);
  assert.match(css, /@media \(pointer: coarse\)/);
  // No more "only the Window can move".
  assert.doesNotMatch(src, /S\.view !== 'float'\) return;/);
});

/* ---------- ✂ v1.251.0: each part of a screenshot question shown once ---------- */
test('✂ aiSendAsk asks for typed words and figure boxes whenever the class sees the screenshot', () => {
  const img = 'data:image/jpeg;base64,AAAA';
  assert.equal(P.aiSendAsk(img, 'auto', '', true).pics, true);
  assert.equal(P.aiSendAsk(img, 'mcq', '').pics, true);
  assert.equal(P.aiSendAsk(img, 'mcq', '', false).pics, undefined, 'kept back: words only, no boxes asked');
});

test('✂ figureBoxes reads box_2d boxes (CER Rapid add\'s shape), pads, merges and orders them', () => {
  assert.equal(P.figureBoxes({ text: 'x' }).said, false, 'no field: the screenshot goes out as before');
  assert.equal(P.figureBoxes({ figures: 'none' }).said, false);
  const none = plain(P.figureBoxes({ figures: [] }));
  assert.deepEqual(none, { said: true, boxes: [], whole: false }, 'an empty list means words only');
  assert.equal(P.figureBoxes({ figures: [[1, 2]] }).said, false, 'junk only is not "no figures"');
  const one = plain(P.figureBoxes({ figures: [[500, 100, 800, 600]] }));
  assert.equal(one.said, true);
  assert.equal(one.boxes.length, 1);
  const b = one.boxes[0];
  assert.ok(Math.abs(b.y0 - 0.486) < 1e-9 && Math.abs(b.x0 - 0.086) < 1e-9 && Math.abs(b.y1 - 0.814) < 1e-9 && Math.abs(b.x1 - 0.614) < 1e-9, 'padded by 14/1000');
  // {box_2d} objects, a bare single box, fractions.
  assert.equal(P.figureBoxes({ figures: [{ box_2d: [100, 100, 300, 300] }] }).boxes.length, 1);
  assert.equal(P.figureBoxes({ figures: [100, 100, 300, 300] }).boxes.length, 1, 'one bare box is a list of one');
  assert.equal(P.figureBoxes({ figures: [[0.1, 0.1, 0.3, 0.3]] }).boxes[0].y1 > 0.3, true, 'fractions read as thousandths');
  // Two boxes round one figure merge; the list comes top to bottom.
  const two = plain(P.figureBoxes({ figures: [[600, 0, 900, 400], [100, 100, 300, 300], [110, 110, 310, 310]] }));
  assert.equal(two.boxes.length, 2);
  assert.ok(two.boxes[0].y0 < two.boxes[1].y0);
  // Boxes covering nearly all the screenshot: the screenshot IS the picture.
  assert.equal(P.figureBoxes({ figures: [[0, 0, 1000, 1000]] }).whole, true);
  // Nested under "question" like the rest of the reply.
  assert.equal(P.figureBoxes({ question: { text: 'x', figures: [] } }).said, true);
  assert.equal(P.figureBoxes('{"figures":[[100,100,400,400]]}').boxes.length, 1, 'a JSON string too');
});

test('✂ figureMode: figures cut out, words alone, or the screenshot as before', () => {
  const q = { kind: 'open', text: 'Explain why the ice melts.' };
  assert.equal(P.figureMode(null, q), 'shot');
  assert.equal(P.figureMode(P.figureBoxes({ text: 'x' }), q), 'shot', 'the reply said nothing about figures');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [[100, 100, 400, 500]] }), q), 'figures');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [] }), q), 'words');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [] }), { kind: 'open', text: '' }), 'shot', 'no words to read: keep the picture');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [] }), { kind: 'mcq', text: 'Which?', options: ['', ''] }), 'shot', 'an MCQ needs its options');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [] }), { kind: 'mcq', text: 'Which?', options: ['Ice', 'Water'] }), 'words');
  assert.equal(P.figureMode(P.figureBoxes({ figures: [[0, 0, 1000, 1000]] }), q), 'shot', 'the whole screenshot');
});

test('✂ figurePlan keeps side-by-side figures in one row and drops the words between rows', () => {
  const boxes = [{ x0: 0.1, y0: 0.1, x1: 0.4, y1: 0.3 }, { x0: 0.6, y0: 0.15, x1: 0.9, y1: 0.35 }, { x0: 0.2, y0: 0.7, x1: 0.5, y1: 0.9 }];
  const plan = plain(P.figurePlan(boxes, 1000, 1000, 10));
  assert.equal(plan.rows.length, 2);
  assert.equal(plan.rows[0].items.length, 2, 'Diagram A and Diagram B stay side by side');
  assert.equal(plan.rows[0].w, 800);
  assert.equal(plan.rows[0].h, 250);
  assert.deepEqual(plan.rows[0].items[1], { sx: 600, sy: 150, sw: 300, sh: 200, dx: 500, dy: 50 });
  assert.equal(plan.rows[1].y, 260, 'the next row starts after a small gap, not after the words between');
  assert.equal(plan.h, 260 + 200);
  assert.equal(plan.w, 800);
  assert.deepEqual(plain(P.figurePlan([], 100, 100)), { w: 0, h: 0, rows: [] });
});

test('📋 textBlocks turns "| a | b |" lines into a table and leaves the rest as typed', () => {
  const t = 'The table shows the masses.\n| Object | Mass (g) |\n|---|---|\n| A | 20 |\n| B |  |\nWhich is heavier?';
  const b = plain(P.textBlocks(t));
  assert.equal(b.length, 3);
  assert.deepEqual(b[0], { t: 'p', text: 'The table shows the masses.' });
  assert.deepEqual(b[1], { t: 'table', head: ['Object', 'Mass (g)'], rows: [['A', '20'], ['B', '']] });
  assert.deepEqual(b[2], { t: 'p', text: 'Which is heavier?' });
  // No rule line: every row is a body row; ragged rows are filled.
  assert.deepEqual(plain(P.textBlocks('| 1 | 2 | 3 |\n| 4 | 5 |')), [{ t: 'table', head: null, rows: [['1', '2', '3'], ['4', '5', '']] }]);
  // Words with a stray bar stay words.
  assert.deepEqual(plain(P.textBlocks('Is |x| = 3?')), [{ t: 'p', text: 'Is |x| = 3?' }]);
  assert.deepEqual(plain(P.textBlocks('|x|')), [{ t: 'p', text: '|x|' }], 'one lone cell is not a table');
  assert.deepEqual(plain(P.textBlocks('')), []);
  // A question's words have room for a table now.
  assert.ok(P.LIMITS.text >= 1500);
  const long = 'Q '.repeat(500);
  assert.ok(P.cleanQuestion({ id: 'q1', kind: 'open', text: long }).text.length > 600);
});

test('📋 the student card and the teacher board draw question words through qTextEl (text nodes only)', () => {
  assert.match(src, /card\.appendChild\(qTextEl\('div', 'vcQText', q\.text\)\)/);
  assert.match(src, /head\.appendChild\(qTextEl\('p', 'vcAnsQ', q\.text, 'Q' \+ q\.n \+ '\. '\)\)/);
  const fn = src.slice(src.indexOf('function qTextEl('), src.indexOf('function btn('));
  assert.match(fn, /textBlocks\(text\)/);
  assert.doesNotMatch(fn, /innerHTML/);
  assert.match(css, /\.vcQTable th, \.vcQTable td \{/);
});

test('✂ AI send sends the cut-out figures, keeps a words-only screenshot private, and falls back to the screenshot', () => {
  const start = src.slice(src.indexOf('function aiSendStart(opts)'), src.indexOf('function paintAiSend('));
  assert.match(start, /var found = shot \? figureBoxes\(raw\) : null;/);
  assert.match(start, /cropFigures\(img, found\.boxes\)/);
  assert.match(start, /if \(how === 'figures' && !figs\) how = 'shot';/, 'a failed crop sends the screenshot, never nothing');
  assert.match(start, /img: how === 'figures' \? figs : img, imgHidden: how === 'kept' \|\| how === 'words'/);
  const crop = src.slice(src.indexOf('function cropFigures('), src.indexOf('function qTextEl('));
  assert.match(crop, /figurePlan\(boxes/);
  assert.match(crop, /LIMITS\.imageChars/);
  assert.match(crop, /validImage\(d\) \? d : ''/);
});

test('✂ the glue asks for typed words, typed tables and box_2d figures when the class sees the screenshot', () => {
  const read = html.slice(html.indexOf('async function liveClassReadQuestion'), html.indexOf('var LIVE_MARK_SYS'));
  assert.match(read, /var pics = !kept && !!\(ask && ask\.pics\);/);
  assert.match(read, /\(pics \? ' ' \+ LIVE_SHOT_PICS : ''\)/);
  assert.match(read, /LIVE_DESIGN_COMMON\.replace\(LIVE_SHOT_SENT, LIVE_SHOT_PICS\)/);
  const rule = html.slice(html.indexOf('var LIVE_SHOT_PICS'), html.indexOf('var LIVE_DESIGN_COMMON'));
  assert.match(rule, /TYPED into "text"/);
  assert.match(rule, /\[ymin, xmin, ymax, xmax\]/);
  assert.match(rule, /"figures":\[\]/);
  assert.match(rule, /Never mark a figure that shows the answer/);
});

test('🪟 a student\'s window opens full size the first time they get in', () => {
  assert.equal(P.joinView('student', false, false), 'full');
  assert.equal(P.joinView('student', false, true), '', 'a rejoin keeps the size the child picked');
  assert.equal(P.joinView('student', true, false), '', 'a demo student on the teacher\'s screen stays small');
  assert.equal(P.joinView('teacher', false, false), '');
  assert.match(src, /if \(joinView\(S\.role, !!S\.demoAs, S\.joinedFull\)\) \{ S\.joinedFull = true; S\.view = 'full'; S\.lastOpenView = 'full'; \}\s*\n\s*paintLive\(\);/);
  assert.match(src, /function openStudent\(\) \{\s*\n\s*S\.joinedFull = false;/);
});

test('feedback keeps every revision, final marker and AI comment, and isolates each child', () => {
  const id = 'r:famA_s1', other = 'g:anon12345';
  const s = learnLesson();
  const original = s.answers.q3[id];
  original.ai = { v: 'wrong', why: 'First attempt' };
  const revised = P.recordAnswer(s, id, { qid: 'q3', aid: 'a5', v: 'Conduction <hot> ' + 'z'.repeat(980), ph: 'p5' }, 6200).session;
  assert.equal(P.recordAnswer(revised, id, { qid: 'q3', aid: 'a3', v: 'old' }, 6300).reason, 'duplicate');
  assert.equal(P.recordAnswer(revised, other, { qid: 'q3', aid: 'a6', v: 'other' }, 6400).fresh, false);
  const e = revised.answers.q3[id];
  assert.equal(e.attempts[0].ai.why, 'First attempt');
  Object.assign(e, { by: 'ai', ok: 'partial', pts: 2, ai: { v: 'partial', why: 'Mention the direction.' }, comment: 'Add a comparison.' });
  revised.questions[2].text = 'Explain why ' + 's'.repeat(1000);
  revised.questions[2].img = { ref: 'i3', n: 1 };
  revised.questions[2].imgHidden = true;
  revised.endedAt = 9000;
  const r = P.learnRows(revised, id, 9000)[2];
  assert.equal(r.by, 'ai');
  assert.equal(r.confirmed, true);
  assert.equal(r.why, 'Mention the direction.');
  const txt = P.reportText(revised, id, 9000);
  for (const part of ['s'.repeat(1000), 'z'.repeat(980), 'Mention the direction.', 'Add a comparison.', 'Points earned: 2', 'A. Wood', 'B. Iron']) assert.ok(txt.includes(part), part);
  const html = P.reportCardHtml(revised, id, 9000);
  assert.ok(html.includes('&lt;hot&gt;'));
  assert.match(html, /cid:work-q3/);
  assert.doesNotMatch(html, /cid:question-q3|First attempt/);
  assert.doesNotMatch(P.reportCardHtml(revised, other, 9000), /direction|comparison|hot|cid:work-q3/);
  e.by = 'teacher'; e.ok = true; e.held = true;
  const updated = P.learnRows(revised, id, 9000)[2];
  assert.deepEqual([updated.m, updated.system, updated.why], ['correct', 'partial', 'Mention the direction.']);
  assert.doesNotMatch(P.reportText(revised, id, 9000), /Mention the direction/);
  const print = P.learnPrint(P.learnPlan(revised, 9000));
  e.comment = 'A different note';
  assert.notEqual(P.learnPrint(P.learnPlan(revised, 9000)), print);
});

test('a late joiner keeps received questions, including a pending answer, and no others', () => {
  const s = learnLesson(), id = 'g:anon12345';
  s.people[id].joinedAt = 90000;
  s.delivered = { q1: [], q2: [id], q3: [id], q4: [] };
  const rows = P.learnRows(s, id, 91000);
  assert.deepEqual(plain(rows.map(r => r.qid)), ['q1', 'q2']);
  assert.equal(P.participation(s, id, 91000).asked, 2);
  assert.equal(rows[1].m, 'none');
});

test('picture reports split on whole questions and reject missing pictures', () => {
  const s = learnLesson(), id = 'r:famA_s1';
  const pics = {};
  for (const q of s.questions) {
    q.img = { ref: 'i' + q.id, n: 1 };
    const cid = 'question-' + q.id;
    pics[cid] = { cid, data: 'a'.repeat(300000), mime: 'image/jpeg' };
  }
  const messages = P.feedbackParts(s, id, 9000, 'School', [], pics);
  assert.equal(messages.length, 2);
  assert.deepEqual(plain(messages.flatMap(m => m.images.map(x => x.cid))), Object.keys(pics));
  for (const m of messages) {
    assert.ok(Buffer.byteLength(JSON.stringify(m)) < 880000);
    m.images.forEach(pic => assert.ok(m.html.includes('cid:' + pic.cid)));
  }
  assert.throws(() => P.feedbackParts(s, id, 9000, 'School', [], {}), /Unable to load/);
});

test('an oversized lesson and its saved questions round trip through one atomic batch', async () => {
  const docs = new Map();
  const ref = path => ({
    id: path, collection: c => ({ doc: id => ref(path + '/' + c + '/' + (id || 'unique')) }),
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path), ref: ref(path) })
  });
  const db = { batch() {
    const writes = [];
    return { set: (doc, data) => writes.push([doc.id, data]), commit: async () => writes.forEach(([k, v]) => docs.set(k, v)) };
  } };
  const firebase = { firestore: { FieldValue: { serverTimestamp: () => 100 } } };
  const code = glue.slice(glue.indexOf('async function liveClassReadRecord'), glue.indexOf('async function liveClassPastLessons'));
  const { save, load } = new Function('db', 'firebase', 'liveClassDoc', code + ';return {save:liveClassSaveSession,load:liveClassLoadSession}')(db, firebase, ref);
  const session = learnLesson();
  session.savedQuestions = ['q1'];
  session.answers.q3['r:famA_s1'].v = '学🪴'.repeat(180000);
  await save('123', session);
  assert.ok(docs.get('123').parts > 1 && docs.get('123').hasSaved);
  assert.deepEqual(await load('123'), plain(session));
  docs.delete('123/photos/record.0');
  await assert.rejects(load('123'), /reopen/);
});

/* ---------- 📅 the nearest lesson (v1.257.0) ---------- */
test('📅 defaultSlot: the lesson on now, else the nearest one, never the first entry by accident', () => {
  const list = [{ slot: 'MON-1' }, { slot: 'MON-2' }, { slot: 'WED-2' }, { slot: 'FRI-2' }, { slot: 'SAT-1' }];
  // Wednesday 16 Dec 2026, 2:54pm Singapore — what really happened: MON-1 got picked.
  const wed1454 = Date.UTC(2026, 11, 16, 6, 54);
  assert.equal(P.defaultSlot(list, 'WED-1', wed1454), 'WED-2', 'WED-1 has no students: the 5pm lesson, not Monday');
  assert.equal(P.defaultSlot(list, 'WED-2', wed1454), 'WED-2', 'the page\'s own guess, when it is listed');
  // Wednesday 5:30pm: WED-2 is running.
  assert.equal(P.defaultSlot(list, '', Date.UTC(2026, 11, 16, 9, 30)), 'WED-2');
  // Wednesday 9pm: Friday's lesson is next.
  assert.equal(P.defaultSlot(list, '', Date.UTC(2026, 11, 16, 13, 0)), 'FRI-2');
  // Saturday 3pm: the week wraps to Monday 3pm.
  assert.equal(P.defaultSlot(list, '', Date.UTC(2026, 11, 19, 7, 0)), 'MON-1');
  assert.equal(P.defaultSlot([], '', wed1454), '');
  assert.equal(P.defaultSlot(['XYZ'], '', wed1454), 'XYZ', 'an unknown shape: the list as it is');
});

test('📅 slotNextStart and the waiting screen\'s words, in Singapore time', () => {
  const wed1454 = Date.UTC(2026, 11, 16, 6, 54);
  assert.equal(P.slotNextStart('WED-2', wed1454), Date.UTC(2026, 11, 16, 9, 0));
  assert.equal(P.slotNextStart('SAT-1', wed1454), Date.UTC(2026, 11, 19, 1, 0), 'Saturday 19 Dec, 9am');
  assert.equal(P.slotNextStart('WED-1', Date.UTC(2026, 11, 16, 9, 0)), Date.UTC(2026, 11, 23, 7, 0), 'over today: next week');
  assert.equal(P.slotNextStart('', wed1454), null);
  assert.equal(P.openingWords(90000, 0, 0), 'Opening in 90 s');
  assert.equal(P.openingWords(45 * 60000, 0, 0), 'Opening in 45 min');
  assert.equal(P.openingWords(0, 0, 0), 'Opening now');
  // Saturday's 9am waiting room opens at 8am; seen on Wednesday afternoon.
  const satOpens = Date.UTC(2026, 11, 19, 0, 0);
  assert.equal(P.openingWords(satOpens - wed1454, satOpens, wed1454), 'Opening Sat 19 Dec at 8:00am');
  assert.equal(P.whenWords(Date.UTC(2026, 11, 16, 8, 0), wed1454), 'today at 4:00pm');
  assert.equal(P.whenWords(Date.UTC(2026, 11, 17, 6, 0), wed1454), 'tomorrow at 2:00pm');
});

test('📅 the child at another day\'s class is sent to the waiting room, the teacher follows a moved class', () => {
  assert.match(src, /g\.reason === 'other_day' && !S\.demoAs && !S\.demo\) return tryLobby\(trialNow\(\), res\)/);
  assert.match(src, /res && res\.open && !res\.wrongDay/);
  assert.match(src, /guess = defaultSlot\(list, guess, now\(\)\)/);
  assert.match(src, /Number\(m\.epoch\) === Number\(S\.epoch\) && m\.slot !== S\.slot/);
});

/* ---------- 🎯 /live opens ONLY the class, full screen (v1.260.0) ---------- */
test('focus: only a real student who came by the class link', () => {
  assert.equal(P.focusFor('student', false, true), true);
  assert.equal(P.focusFor('student', false, false), false, 'opened from inside Ans Key: the window as before');
  assert.equal(P.focusFor('student', true, true), false, 'a demo student keeps the window');
  assert.equal(P.focusFor('teacher', false, true), false, 'the teacher is never focused, whatever the link');
  assert.equal(P.focusFor('none', false, true), false);
});

test('focus: every size asked for is full screen; without focus nothing changes', () => {
  ['bar', 'mini', 'float', 'full'].forEach(v => {
    assert.equal(P.focusView(v, true), 'full');
    assert.equal(P.focusView(v, false), v);
  });
});

test('focus: the way-out button says what a press does', () => {
  assert.deepEqual(plain(P.focusLeaveWords('live')), { label: 'Leave', title: 'Leave the class' });
  assert.deepEqual(plain(P.focusLeaveWords('joining')), { label: 'Leave', title: 'Leave the class' });
  assert.equal(P.focusLeaveWords('wait').label, 'Leave');
  assert.equal(P.focusLeaveWords('pick').label, 'Leave');
  assert.equal(P.focusLeaveWords('gate').label, 'Leave');
  assert.equal(P.focusLeaveWords('closed').label, 'Exit');
});

test('focus: the window is wired to it (full view, no sizes, no Escape fold, the left screen)', () => {
  const src = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');
  assert.match(src, /function shownView\(\) \{ if \(S\.focus\) return 'full';/);
  assert.match(src, /S\.focus = focusFor\(S\.role, !!S\.demoAs, typeof env\.focus === 'function' && !!env\.focus\(\)\);/);
  assert.match(src, /S\.view = cleanWinView\(focusView\(v, S\.focus\)\);/);
  assert.match(src, /if \(S\.mode === 'live' && !S\.focus && S\.view !== 'bar' && S\.view !== 'mini'\) setView\('mini'\);/);
  assert.match(src, /if \(S\.focus && !S\.demoAs && role\(\) === 'student'\) paintFocusExit\(\);/);
  assert.match(src, /document\.documentElement\.classList\.toggle\('vcFocusOn'/);
  assert.match(src, /'You have left the class'/);
  // The button's word comes from the key: the mode is 'closed' before the first opening too.
  assert.match(src, /var w = focusLeaveWords\(key\);/);
  assert.match(src, /if \(S\.focus && S\.focusBye\) \{ exitFocus\(\); return; \}/);
  assert.match(src, /S\.focusBye = false;   \/\/ 🎯 v1\.260\.0/);
});

test('focus: the glue says who came by the link, where Exit goes, and lifts the cover', () => {
  assert.match(glue, /focus: function \(\) \{ return LIVE_OPEN; \}/);
  assert.match(glue, /exit: function \(\) \{ location\.assign\(LIVE_EXIT_URL\); \}/);
  assert.match(glue, /var LIVE_EXIT_URL = 'https:\/\/polymathlc\.com\.sg\/live';/);
  assert.match(glue, /if \(r === 'teacher' && demoAsk\) \{ liveFocusBootEnd\(\);/);
  assert.match(glue, /if \(r !== 'none'\) \{ liveClass\.open\(\); liveFocusBootEnd\(\); return; \}/);
  assert.match(glue, /if \(LIVE_OPEN\) setTimeout\(liveFocusBootEnd, 20000\);/);
  // The cover goes on before anything of Ans Key is drawn.
  const boot = html.indexOf("document.documentElement.classList.add('vcFocusBoot')");
  assert.ok(boot > 0 && boot < html.indexOf('<body>'));
  const css = fs.readFileSync(new URL('../live-class.css', import.meta.url), 'utf8');
  assert.match(css, /html\.vcFocusOn body > \*:not\(\.vcWin\):not\(#toast\)/);
  assert.match(css, /\.vcWin\[data-focus="1"\] \.vcViewSeg/);
});

test('🎚 v1.267.0: the ▾ beside Unmute / Start video lists the devices and keeps the state words', () => {
  const list = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - MacBook Mic' },
    { kind: 'audioinput', deviceId: 'usb1', label: 'USB Mic' },
    { kind: 'videoinput', deviceId: 'cam1', label: 'FaceTime' },
    { kind: 'videoinput', deviceId: 'cam2', label: 'Logitech C920' },
    { kind: 'audiooutput', deviceId: 'spk', label: 'Speakers' }
  ];
  const mic = plain(P.devMenuPlan('audioinput', list, 'usb1', false));
  assert.equal(mic.title, 'Choose a microphone');
  assert.deepEqual(mic.rows, [{ id: 'default', label: 'MacBook Mic (default)', now: false }, { id: 'usb1', label: 'USB Mic', now: true }]);
  assert.equal(mic.needAccess, false);
  assert.equal(mic.empty, false);
  assert.match(mic.note, /You stay muted/);
  assert.match(plain(P.devMenuPlan('audioinput', list, 'usb1', true)).note, /You stay unmuted/);
  // Unknown or no active device: the browser default is marked.
  assert.equal(plain(P.devMenuPlan('audioinput', list, '', false)).rows[0].now, true);
  assert.equal(plain(P.devMenuPlan('audioinput', list, 'gone', false)).rows[0].now, true);
  const cam = plain(P.devMenuPlan('videoinput', list, 'cam2', true));
  assert.deepEqual(cam.rows.map(r => r.id), ['cam1', 'cam2']);
  assert.equal(cam.rows[1].now, true);
  assert.match(cam.note, /Your video stays on/);
  assert.match(plain(P.devMenuPlan('videoinput', list, '', false)).note, /Your video stays off/);
  assert.equal(plain(P.devMenuPlan('videoinput', list, '', false)).rows[0].now, true, 'no default row: the first camera');
  assert.equal(plain(P.devMenuPlan('videoinput', list, 'gone', false)).rows.some(r => r.now), false, 'an unplugged camera is not ticked on another');
  // Names hidden until allowed (Chrome: empty labels; Safari: empty ids too).
  const hidden = plain(P.devMenuPlan('audioinput', [{ kind: 'audioinput', deviceId: '', label: '' }], '', false));
  assert.equal(hidden.needAccess, true);
  assert.deepEqual(hidden.rows, []);
  assert.match(hidden.accessWords, /microphone names/);
  const none = plain(P.devMenuPlan('videoinput', [{ kind: 'audioinput', deviceId: 'a', label: 'Mic' }], '', false));
  assert.equal(none.empty, true);
  assert.match(none.emptyWords, /No camera found/);
});

test('🎚 v1.267.0: a refused device says what to do', () => {
  assert.match(P.deviceErrorWords({ name: 'NotAllowedError', message: 'Permission denied' }, 'audioinput'), /^Microphone is blocked for this site/);
  assert.match(P.deviceErrorWords({ name: 'NotReadableError', message: 'Could not start video source' }, 'videoinput'), /camera is busy in another app/);
  assert.match(P.deviceErrorWords({ name: 'OverconstrainedError', message: '' }, 'videoinput'), /camera was not found/);
  assert.match(P.deviceErrorWords({ name: 'NotFoundError', message: 'Requested device not found' }, 'audioinput'), /unplugged/);
  assert.match(P.deviceErrorWords(new Error('weird'), 'audioinput'), /could not be used \(weird\)/);
  assert.match(P.deviceErrorWords(null, 'videoinput'), /^That camera could not be used\. Choose another camera\.$/);
});

test('🎚 v1.267.0: the teacher\'s bar joins a ▾ to Unmute and Start video; picking keeps the mute and video state', () => {
  assert.match(src, /if \(S\.role === 'teacher'\) \{ you\.appendChild\(devSplit\(micB, 'audioinput'\)\); you\.appendChild\(devSplit\(camB, 'videoinput'\)\); \}/);
  assert.match(src, /else \{ you\.appendChild\(micB\); you\.appendChild\(camB\); \}/, 'a child\'s bar is unchanged');
  assert.match(src, /c\.setAttribute\('aria-haspopup', 'menu'\);/);
  // The switch goes through LiveKit's own device switch (same track, same state)…
  assert.match(src, /return Promise\.resolve\(room\.switchActiveDevice\(kind, id\)\)\.then\(function \(ok\) \{/);
  // …and the state the teacher had is put back if anything changed it.
  assert.match(src, /if \(S\.room === room && devOn\(kind\) !== wasOn\) \{\s*p = Promise\.resolve\(mic \? lp\.setMicrophoneEnabled\(wasOn\) : lp\.setCameraEnabled\(wasOn\)\)/);
  // A failed switch while on goes back to the device before.
  assert.match(src, /before && before !== id && wasOn \? Promise\.resolve\(room\.switchActiveDevice\(kind, before\)\)/);
  // Plugged / unplugged devices, and leaving the class, close or redraw the menu.
  assert.match(src, /room\.on\(E\.MediaDevicesChanged, function \(\) \{ if \(S\.room === room\) onDevicesChanged\(\); \}\);/);
  assert.match(src, /closeShareMenu\(false\);\s*closeDevMenu\(false\);\s*S\.pttOn = false;/);
  assert.match(css, /\.vcBtn\.vcCtl\.vcDevCaret \{/);
  assert.match(css, /\.vcDevSplit \{ display: inline-flex;/);
});

/* ---------- 📸 v1.268.0 Quick ask ---------- */
test('📸 v1.268.0: quickAskWhy decides whether a press may start, in a safe order', () => {
  assert.equal(P.quickAskWhy({ teacher: true, live: true, busy: '', ready: true }), '');
  assert.equal(P.quickAskWhy({ teacher: false, live: true, busy: '', ready: true }), 'not-teacher');
  assert.equal(P.quickAskWhy(null), 'not-teacher');
  assert.equal(P.quickAskWhy({ teacher: true, live: false, busy: '', ready: true }), 'no-class');
  // A second press while the first is still drawing is busy, never "no class".
  assert.equal(P.quickAskWhy({ teacher: true, live: true, busy: 'crop', ready: true }), 'busy');
  assert.equal(P.quickAskWhy({ teacher: true, live: false, busy: 'read', ready: true }), 'busy');
  assert.equal(P.quickAskWhy({ teacher: true, live: true, busy: '', ready: false }), 'unready');
  for (const k of ['not-teacher', 'no-class', 'busy', 'unready', 'cancelled']) assert.ok(P.QUICK_ASK_WORDS[k], k);
});

test('📸 v1.268.0: the title says the last-used Ask settings a press will use', () => {
  const t = P.quickAskTitle({ aiSendType: 'mcq', aiSendShot: false, aiSendNote: 'make it harder', aiReview: false }, 'Chung GPT');
  assert.match(t, /MCQ/);
  assert.match(t, /screenshot kept from students/);
  assert.match(t, /your instruction/);
  assert.match(t, /Chung GPT sends it straight out/);
  const a = P.quickAskTitle({}, 'Chung GPT');
  assert.match(a, /Auto \(as printed\)/);
  assert.match(a, /students see the screenshot/);
  assert.doesNotMatch(a, /instruction/);
  assert.match(P.quickAskTitle({ aiReview: true }, 'X'), /you check it before it goes/);
  // Fill in the blanks always waits for the teacher's taps.
  assert.match(P.quickAskTitle({ aiSendType: 'cloze' }, 'X'), /you check it before it goes/);
});

test('📸 v1.268.0: quickAskView words the button for each state', () => {
  const v0 = plain(P.quickAskView({ teacher: false }, {}, 'Chung GPT'));
  assert.equal(v0.show, false);
  const v1 = plain(P.quickAskView({ teacher: true, live: false, busy: '', ready: true }, {}, 'Chung GPT'));
  assert.equal(v1.show, true); assert.equal(v1.ready, false); assert.equal(v1.busy, '');
  assert.match(v1.title, /Start the live class first/);
  const v2 = plain(P.quickAskView({ teacher: true, live: true, busy: '', ready: true }, { aiSendType: 'tf' }, 'Chung GPT'));
  assert.equal(v2.ready, true); assert.equal(v2.label, '📸 Ask'); assert.match(v2.title, /True or false/);
  const v3 = plain(P.quickAskView({ teacher: true, live: true, busy: 'crop', ready: true }, {}, 'Chung GPT'));
  assert.equal(v3.busy, 'crop'); assert.equal(v3.ready, false); assert.match(v3.title, /Esc cancels/);
  const v4 = plain(P.quickAskView({ teacher: true, live: true, busy: 'read', ready: true }, {}, 'Chung GPT'));
  assert.equal(v4.busy, 'read'); assert.match(v4.label, /Asking/);
});

test('📸 v1.268.0: Quick ask is a press of ✨ AI send, never a second ask path', () => {
  const start = src.indexOf('function quickAsk()');
  const body = src.slice(start, src.indexOf('function quickAskState', start));
  assert.match(body, /aiSendStart\(\{ quick: true \}\)/);
  assert.doesNotMatch(body, /sendQuestion|env\.cropQuestion|env\.readQuestion/);
  // aiSendStart reads the settings at the press, from the prefs and the composer.
  const ai = src.slice(src.indexOf('function aiSendStart(opts)'), src.indexOf('function quickAskCtx'));
  assert.match(ai, /S\.prefs\.aiSendType/);
  assert.match(ai, /S\.prefs\.aiSendNote/);
  assert.match(ai, /S\.prefs\.aiSendShot/);
  assert.match(ai, /S\.compose \? S\.compose\.to : 'all'/);
  assert.match(ai, /if \(!img\) \{ if \(quick\) say\(QUICK_ASK_WORDS\.cancelled\)/);
  assert.match(ai, /S\.aiSend = 'crop';[\s\S]*tellAsk\(\);/);
  // The instance exposes it.
  assert.match(src, /quickAsk: quickAsk,\s*quickAskState: quickAskState,/);
});

test('📸 v1.268.0: the page has the button under Hide toolbar, teacher only, above the drag layer while busy', () => {
  const tt = html.indexOf('<button id="toolbarToggleBtn"');
  const qa = html.indexOf('<button id="quickAskBtn"');
  assert.ok(tt > 0 && qa > tt && qa - tt < 1200, 'right after Hide toolbar');
  assert.match(html, /<button id="quickAskBtn" type="button" hidden/);
  assert.match(html, /#quickAskBtn\.busy \{ z-index: 4260;/);
  assert.match(html, /#snipLayer\.asking \{ z-index:4250; \}/);
  assert.match(html, /qa\.style\.top = Math\.round\(top \+ h \+ 8\) \+ 'px';/);
  const g = html.slice(html.indexOf('function quickAskPress()'), html.indexOf('End Quick ask glue'));
  assert.match(g, /if \(!quickAskTeacher\(\)\) return;/);
  assert.match(g, /Start the live class first/);
  assert.match(g, /liveClass\.quickAsk\(\)/);
  assert.match(g, /now - quickAskStartedAt > 1200/);
  assert.match(html, /askChanged: function \(st\) \{ if \(typeof quickAskPaint === 'function'\) quickAskPaint\(st\); \}/);
  assert.match(html, /body\.lessonScreenRec #quickAskBtn \{ visibility: hidden !important; \}/);
});
