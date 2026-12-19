// 🔑 A question written in class is marked against its OWN answer key (v1.258.0).
// Zhi Kai, 16 Dec 2026: a question regenerated from a worksheet screenshot was
// marked against the printed answers. The worksheet asked for the smallest
// whole number that rounds to 91,000 (90,500); Chung GPT's new question asked
// for 74,000, and the right answer 73,500 was marked wrong.
// These tests run the real pure helpers (live-class.js) and the real glue
// prompts (index.html liveClassReadQuestion / liveClassAiMark) with a stand-in
// model that records exactly what it is asked.
// Run: node --test tools/regen-key-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const src = fs.readFileSync(new URL('live-class.js', root), 'utf8');
const html = fs.readFileSync(new URL('index.html', root), 'utf8');

function loadPure() {
  const sandbox = { console, TextEncoder, TextDecoder, Date, Math, JSON, URL };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'live-class.js' });
  return sandbox.LiveClass.pure;
}
const P = loadPure();
const plain = v => JSON.parse(JSON.stringify(v));

// The printed worksheet's key for the page: the printed question's answer.
const PAGE_KEY = 'Answer key for page 3:\nQuestion 7: The smallest whole number that rounds to 91,000 is 90,500.';
const BOOK = '\n\nYOUR ANSWER BOOK: Q7 (round to 91,000): 90,500.\n\nAUTHORITY ORDER: the teacher\'s model answer on the worksheet (when one is attached) always wins — never mark against it.';
const PIC = 'data:image/jpeg;base64,' + 'A'.repeat(64);

/* ---------- the glue, run for real with a stand-in model ---------- */
function loadGlue(reply) {
  const a = html.indexOf('function liveClassImagePart(d)');
  const b = html.indexOf('/* ---- 🎙 The teacher\'s speech');
  assert.ok(a > 0 && b > a, 'the glue block is where it was');
  const calls = [];
  const sandbox = {
    console, JSON, Math, String, Array, Object,
    wheelTeacher: () => true,
    liveClassKeyContext: () => PAGE_KEY,
    aiGrounding: () => BOOK
  };
  sandbox.window = {
    askGemini: async (prompt, opts) => { calls.push({ prompt, system: opts.system, images: opts.images }); return JSON.stringify(typeof reply === 'function' ? reply(prompt, opts) : reply); },
    aiLastCall: { engine: 'stand-in' }
  };
  vm.createContext(sandbox);
  vm.runInContext(html.slice(a, b) + '\nthis.read = liveClassReadQuestion; this.mark = liveClassAiMark;', sandbox, { filename: 'index-glue.js' });
  return { read: sandbox.read, mark: sandbox.mark, calls };
}

test('🔑 which questions count as written in class (regenerated)', () => {
  assert.equal(P.regenOf({ text: 'x' }, 'open', ''), true, 'every designed type is a new question');
  ['mcq', 'cloze', 'tf'].forEach(t => assert.equal(P.regenOf({}, t, ''), true, t));
  assert.equal(P.regenOf({ kind: 'blank', text: 'x' }, 'auto', ''), false, '⚡ Auto as printed keeps the page\'s key');
  assert.equal(P.regenOf({ kind: 'blank', text: 'x', changed: true }, 'auto', ''), true, 'Auto that says it changed the question');
  assert.equal(P.regenOf('{"kind":"blank","changed":"yes"}', 'auto', ''), true, 'a JSON string reply too');
  assert.equal(P.regenOf({ kind: 'blank', changed: false }, 'auto', 'Use different numbers from the printed question'), true, 'the 🔢 instruction changes it, whatever the reply says');
  assert.equal(P.regenOf({}, 'auto', 'Make it harder'), true);
  assert.equal(P.regenOf({}, 'auto', 'Ask the students to explain why'), true);
  assert.equal(P.regenOf({}, 'auto', 'change 91,000 to 74,000'), true, 'the teacher\'s own words');
  assert.equal(P.regenOf({}, 'auto', 'Do not give the answer away in the question or the options'), false, '🙈 alone changes nothing asked');
  assert.equal(P.regenOf({}, 'auto', 'Use the scientific keywords the answer needs'), false);
  assert.equal(P.aiSendChanges(''), false);
  assert.equal(P.aiSendChanges('Do not give the answer away in the question or the options. Use different numbers from the printed question'), true);
});

test('🔑 the designed question keeps its own short final answer', () => {
  const got = P.designedQuestion({ text: 'What is the smallest whole number that rounds to 74,000 to the nearest thousand?', model: 'The smallest whole number is 73,500.', final: ['73,500', '73500', '73,500'] }, 'open');
  assert.equal(got.kind, 'open');
  assert.deepEqual(plain(got.final), ['73,500', '73500'], 'each way of writing it once');
  assert.deepEqual(plain(P.finalOf({ finalAnswer: '73,500 | 73500' })), ['73,500', '73500']);
  assert.deepEqual(plain(P.finalOf('{"question":{"final":["7"]}}')), ['7']);
  assert.deepEqual(plain(P.finalAnswers(null)), []);
  assert.equal(P.finalAnswers(Array.from({ length: 20 }, (_, i) => String(i))).length, 8, 'capped');
});

test('🔑 the question carries its own key on the teacher\'s side only', () => {
  const base = { id: 'q9', kind: 'open', text: 'Smallest whole number that rounds to 74,000?', model: 'It is 73,500.', ai: true, regen: true, final: ['73,500'], img: { ref: 'i1', n: 1 }, imgHidden: true };
  const q = P.cleanQuestion(base);
  assert.equal(q.regen, true);
  assert.deepEqual(plain(q.final), ['73,500']);
  const kid = plain(P.questionForStudent(base));
  assert.equal(kid.regen, undefined, 'never on a student\'s device');
  assert.equal(kid.final, undefined);
  assert.equal(kid.model, undefined);
  assert.equal(JSON.stringify(kid).includes('73'), false);
  assert.equal(P.cleanQuestion(Object.assign({}, base, { ai: false })).regen, undefined, 'only a question Chung GPT wrote');
  assert.equal(P.cleanQuestion(Object.assign({}, base, { kind: 'blank', accepted: ['73,500'] })).final, undefined, 'a blank\'s key is its accepted answers');
  assert.equal(P.cleanQuestion({ id: 'q2', kind: 'open', text: 'Printed question', ai: true }).regen, undefined, 'a printed question is unchanged');
});

test('🔑 what the marker is given: its own key, and no printed screenshot', () => {
  assert.deepEqual(plain(P.markKeyOf({ regen: true, final: ['73,500'], img: { ref: 'i1' }, imgHidden: true })), { own: true, final: ['73,500'], sendImg: false }, 'the kept-back screenshot shows the PRINTED question');
  assert.deepEqual(plain(P.markKeyOf({ regen: true, img: { ref: 'i1' } })), { own: true, final: [], sendImg: true }, 'figures the class saw still help');
  assert.deepEqual(plain(P.markKeyOf({ img: { ref: 'i1' }, imgHidden: true })), { own: false, final: [], sendImg: true }, 'a printed question: as before');
  assert.deepEqual(plain(P.markKeyOf({ kind: 'open' })), { own: false, final: [], sendImg: false });
});

test('🔑 the teacher is told the key in one line', () => {
  assert.equal(P.sentKeyWords({ kind: 'open', regen: true, final: ['73,500'], model: 'It is 73,500.' }), 'Its own key: 73,500.');
  assert.equal(P.sentKeyWords({ kind: 'open', regen: true, final: [], model: 'It is 73,500' }), 'Its own key: It is 73,500.');
  assert.equal(P.sentKeyWords({ kind: 'open', model: 'printed model' }), '', 'a printed open question says nothing new');
  assert.equal(P.sentKeyWords({ kind: 'mcq', answer: 1 }), 'The key says B.');
  assert.equal(P.sentKeyWords({ kind: 'mcq', tf: true, answer: 1 }), 'The key says False.');
  assert.equal(P.sentKeyWords({ kind: 'blank', accepted: '73,500\n73500' }), 'Accepted: 73,500, 73500.');
});

test('🔑 the pieces are wired: send → question → marker', () => {
  const start = src.slice(src.indexOf('    function aiSendStart(opts) {'), src.indexOf('    function paintAiSend(card) {'));
  assert.match(start, /c\.regen = regenOf\(raw, type, note\);/);
  assert.match(start, /var key = sentKeyWords\(c\);/);
  const send = src.slice(src.indexOf('    function sendQuestion(c, fromComposer) {'), src.indexOf('    /* ---------- 📝 Answers: everything every student sent'));
  assert.match(send, /regen: c\.ai === true && c\.regen === true, final: c\.final \|\| \[\]/);
  const flush = src.slice(src.indexOf('    function aiFlush(qid) {'), src.indexOf('    // ↻ Pre-mark again'));
  assert.match(flush, /var mk = markKeyOf\(q\);/);
  assert.match(flush, /own: mk\.own, final: mk\.final/);
  assert.match(flush, /img: mk\.sendImg && validImage/);
  assert.match(src, /again: c\.id, sure: true, ai: !!c\.ai, from: c\.from \|\| '',\n\s+\/\/ 🔑[^\n]*\n\s+regen: c\.regen === true/, '🔁 Ask again keeps the key');
  assert.match(src, /design: q\.design, regen: q\.regen, final: q\.final \|\| \[\]/, 'asked again from the records keeps it too');
});

/* ---------- the example, through the real glue ---------- */
const NEW_Q = 'What is the smallest whole number that rounds off to 74,000 when rounded to the nearest thousand?';

test('🔑 Zhi Kai\'s example: 73,500 is marked against the NEW question\'s key, never 91,000 / 90,500', async () => {
  const g = loadGlue({ results: [{ id: 's1', verdict: 'correct', why: 'Matches 73,500.' }] });
  const res = await g.mark({
    question: { n: 4, kind: 'open', text: NEW_Q, accepted: [], model: 'The smallest whole number is 73,500.', own: true, final: ['73,500', '73500'] },
    img: '',
    answers: [{ id: 's1', text: '73,500', photo: '' }]
  });
  assert.equal(res.results[0].verdict, 'correct');
  const c = g.calls[0];
  assert.match(c.prompt, /74,000/);
  assert.match(c.prompt, /THIS question's own answer key \(it wins\):/);
  assert.match(c.prompt, /Final answer: \["73,500","73500"\]/);
  assert.match(c.prompt, /Model answer: "The smallest whole number is 73,500\."/);
  assert.doesNotMatch(c.prompt, /91,000|90,500/, 'the page\'s printed key is never in front of the marker');
  assert.doesNotMatch(c.prompt, /as printed\./);
  assert.equal(c.images.length, 0, 'no printed screenshot');
  // The answer book's "the worksheet always wins" is overruled, LAST.
  assert.ok(c.system.lastIndexOf('FINAL RULE FOR THIS QUESTION') > c.system.lastIndexOf('AUTHORITY ORDER'));
  assert.match(c.system, /Never mark an answer wrong because it differs from a printed answer/);
});

test('🔑 the figure the class saw is labelled as the source, not as the question', async () => {
  const g = loadGlue({ results: [] });
  await g.mark({ question: { kind: 'open', text: NEW_Q, model: '73,500', own: true, final: [] }, img: PIC, answers: [{ id: 's1', text: '73,500' }] });
  const c = g.calls[0];
  assert.equal(c.images.length, 1);
  assert.match(c.prompt, /Image 1 is the part of the worksheet this NEW question was made from/);
  assert.doesNotMatch(c.prompt, /91,000|90,500/);
});

test('🔑 a regenerated question with no key: the marker works out THIS question\'s answer', async () => {
  const g = loadGlue({ results: [] });
  await g.mark({ question: { kind: 'open', text: NEW_Q, own: true, final: [] }, img: '', answers: [{ id: 's1', text: '73,500' }] });
  assert.match(g.calls[0].prompt, /work out the correct answer to THIS question yourself/);
  assert.doesNotMatch(g.calls[0].prompt, /90,500/);
});

test('regression: a question read AS PRINTED is still marked with the page\'s key and the screenshot', async () => {
  const g = loadGlue({ results: [{ id: 's1', verdict: 'correct', why: 'ok' }] });
  await g.mark({
    question: { n: 2, kind: 'blank', text: 'What is the smallest whole number that rounds to 91,000?', accepted: ['90,500'], model: '', own: false, final: [] },
    img: PIC, answers: [{ id: 's1', text: '90500' }]
  });
  const c = g.calls[0];
  assert.match(c.prompt, /Image 1 is the question as printed\./);
  assert.ok(c.prompt.includes(PAGE_KEY), 'the page\'s key, exactly as before');
  assert.match(c.prompt, /Accepted answers: \["90,500"\]/);
  assert.doesNotMatch(c.prompt + c.system, /FINAL RULE|own answer key/);
  assert.equal(c.images.length, 1);
});

test('regression: a question with no "own" flag (older lessons, the teacher\'s own) is unchanged', async () => {
  const g = loadGlue({ results: [] });
  await g.mark({ question: { kind: 'open', text: 'Why did the ice melt?', model: 'Metal conducts heat.' }, img: '', answers: [{ id: 's1', text: 'heat' }] });
  assert.ok(g.calls[0].prompt.includes(PAGE_KEY));
  assert.doesNotMatch(g.calls[0].system, /FINAL RULE/);
});

/* ---------- making the key: the design and read prompts ---------- */
test('🔑 a designed question is told to work out ITS OWN answer, and the page key is the printed one', async () => {
  const g = loadGlue({ text: NEW_Q, model: 'The smallest whole number is 73,500.', final: ['73,500'] });
  const raw = await g.read({ img: PIC, type: 'open', note: 'Use different numbers from the printed question', pics: true });
  const c = g.calls[0];
  assert.match(c.prompt, /The answers below are for the questions AS PRINTED on this page:\nAnswer key for page 3/);
  assert.match(c.system, /Your question is NEW: the answer you give \("answer", "model", "final"\) is ITS answer key/);
  assert.match(c.system, /never copy or reuse a printed answer/);
  assert.doesNotMatch(c.system, /your answer must agree with it/, 'the old rule that tied a new question to the printed key is gone');
  assert.match(c.system, /"final":\["…"\]/, 'open questions are asked for their short final answer');
  assert.ok(c.system.lastIndexOf('FINAL RULE FOR THIS QUESTION') > c.system.lastIndexOf('AUTHORITY ORDER'), 'said after the grounding');
  // …and the reply becomes a regenerated question with that key.
  const got = P.designedQuestion(raw, 'open');
  assert.equal(P.regenOf(raw, 'open', 'Use different numbers from the printed question'), true);
  assert.deepEqual(plain(got.final), ['73,500']);
  assert.match(got.model, /73,500/);
});

test('🔑 ⚡ Auto with an instruction: a changed question says so and gets its own answer', async () => {
  const g = loadGlue({ kind: 'blank', text: 'What is the smallest whole number that rounds to 74,000?', accepted: ['73,500'], changed: true });
  const raw = await g.read({ img: PIC, type: 'auto', note: 'Use different numbers from the printed question', pics: true });
  const c = g.calls[0];
  assert.match(c.system, /it WINS over your own working, but ONLY for the question exactly as printed/);
  assert.match(c.system, /set "changed": true/);
  assert.match(c.system, /"changed":false/, 'the reply shape names it');
  assert.ok(c.system.lastIndexOf('FINAL RULE FOR THIS QUESTION') > c.system.lastIndexOf('AUTHORITY ORDER'));
  const got = P.designedQuestion(raw, 'auto');
  assert.equal(got.kind, 'blank');
  assert.deepEqual(plain(got.accepted.split('\n')), ['73,500']);
  assert.equal(P.regenOf(raw, 'auto', 'Use different numbers from the printed question'), true);
});

test('regression: ⚡ Auto with no instruction reads as printed, the page key still wins', async () => {
  const g = loadGlue({ kind: 'blank', text: 'What is the smallest whole number that rounds to 91,000?', accepted: ['90,500'], changed: false });
  const raw = await g.read({ img: PIC, type: 'auto', pics: true });
  const c = g.calls[0];
  assert.match(c.system, /^You read ONE question off a cropped picture/);
  assert.match(c.system, /If an answer key for this page is given, it WINS over your own working/);
  assert.doesNotMatch(c.system, /FINAL RULE/);
  assert.ok(c.prompt.includes(PAGE_KEY));
  assert.equal(P.regenOf(raw, 'auto', ''), false);
});

test('regression: the other designed types still get their own prompts, and the key words follow', async () => {
  for (const t of ['mcq', 'tf', 'cloze']) {
    const g = loadGlue({ text: 'x', options: ['a', 'b'], answer: 0, model: 'm', keywords: ['m'] });
    await g.read({ img: PIC, type: t, shot: false });
    assert.match(g.calls[0].system, new RegExp('TYPE: ' + { mcq: 'multiple choice', tf: 'true or false', cloze: 'fill in the blanks' }[t]));
    assert.match(g.calls[0].system, /The students will NOT see the picture/, 'the kept-back screenshot rule still swaps in');
    assert.match(g.calls[0].system, /FINAL RULE FOR THIS QUESTION/);
  }
});

/* ---------- the student's own key check (no AI): a blank's accepted answers ---------- */
test('🔑 a regenerated blank is marked at once by its own accepted answers, commas or not', () => {
  const q = P.cleanQuestion({ id: 'q5', kind: 'blank', text: 'Smallest whole number that rounds to 74,000?', accepted: ['73,500'], ai: true, regen: true });
  assert.equal(P.autoMark(q, '73,500'), true);
  assert.equal(P.autoMark(q, '73500'), true);
  assert.equal(P.autoMark(q, '90,500'), false, 'the printed answer is now the wrong one');
});
