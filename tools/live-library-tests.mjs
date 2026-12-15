// Saved live questions. Drive the real library and replay code with a small
// in-memory document and a fake LiveKit transport. No Firebase or browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');
const image = 'data:image/png;base64,' + 'a'.repeat(40);
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.className = this.value = this.textContent = '';
  }
  get firstChild() { return this.children[0]; }
  get isConnected() { return this.tagName === 'BODY' || !!this.parentNode?.isConnected; }
  set innerHTML(_) { throw Error('Questions must be text'); }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  appendChild(child) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  emit(name, value) { if (value !== undefined) this.value = value; return this.listeners[name]?.(); }
  focus() { this.focused = true; this.emit('focus'); }
  all(cls) {
    return [this, ...this.children.flatMap(c => c.all())]
      .filter(c => !cls || c.className.split(' ').includes(cls));
  }
  find(cls) { return this.all(cls)[0]; }
}

function records() {
  return [
    { epoch: 1700000000000, label: 'Science class', saved: [
      { id: 'same', n: 1, kind: 'mcq', text: 'Which material?', options: ['Wood', 'Iron'], answer: 1, predict: true, to: ['r:old'] },
      { id: 'diagram', n: 2, kind: 'open', text: 'Draw a plant', img: { ref: 'visible' }, model: 'private model' },
      { id: 'blanks', n: 3, kind: 'cloze', text: 'Fill in', parts: ['Leaves make ', 0, '.'], keys: [['sugar']], model: 'Leaves make sugar.' },
      { id: 'secret', n: 4, kind: 'blank', text: 'Water boils at ___', accepted: ['100 degrees'], img: { ref: 'key' }, imgHidden: true }
    ] },
    { epoch: 1600000000000, label: 'Maths', saved: [
      { id: 'same', n: 1, kind: 'open', text: 'Find the area <b>here</b>' },
      ...Array.from({ length: 16 }, (_, i) => ({ id: 'x' + i, n: i + 2, kind: 'open', text: 'Compute ' + i }))
    ] }
  ];
}

function harness({ lessons = records(), read, photo } = {}) {
  const sandbox = {
    addEventListener() {},
    document: { createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {} },
    Option: class extends Element { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } },
    TextEncoder, TextDecoder, setTimeout: () => 1, clearTimeout() {}
  };
  // Expose the private renderer inside this test VM only.
  vm.runInNewContext(source.replace('reviewLesson: reviewLesson,', 'reviewLesson: reviewLesson, renderLibrary: paintSavedQuestions, data: S,'), sandbox);
  const loads = [], pictures = [], sent = [];
  const view = sandbox.LiveClass.create({
    role: () => view.data.role,
    pastLessons: async (...args) => { loads.push(args); return read ? read() : { lessons }; },
    loadPhoto: async (epoch, ref) => { pictures.push([epoch, ref]); return photo ? photo(ref) : image; }
  });
  const state = view.data;
  const session = sandbox.LiveClass.pure.emptySession(1800000000000);
  session.people = { 'r:a': { name: 'Sam', here: true }, 'r:b': { name: 'Lee', here: true } };
  const room = { localParticipant: { publishData(data, opts) {
    sent.push({ ...JSON.parse(new TextDecoder().decode(data)), to: Array.from(opts.destinationIdentities || []) });
  } } };
  Object.assign(state, { mode: 'live', role: 'teacher', savedRecipients: {}, session, room });
  const body = new Element('body');
  function draw() {
    const card = body.appendChild(new Element('div'));
    view.renderLibrary(card);
    return card.find('vcSavedQuestions');
  }
  async function open() {
    const wrap = draw();
    wrap.open = true;
    wrap.emit('toggle');
    await tick();
    return wrap;
  }
  return { open, draw, state, sent, loads, pictures, lessons };
}

test('the teacher can see every original in order, including the last, with no source edits or automatic sends', async () => {
  const h = harness();
  const original = JSON.stringify(h.lessons);
  h.draw();
  assert.equal(h.loads.length, 0);
  const wrap = await h.open();
  assert.deepEqual(h.loads, [[0, true]]);
  assert.deepEqual(h.pictures, [[1700000000000, 'visible']]);
  assert.equal(wrap.find('vcLibraryTotal').textContent, '21');
  assert.equal(wrap.all('vcQuestionRecord').length, 10);
  const more = wrap.find('vcLibraryMore');
  more.emit('click');
  more.emit('click');
  assert.equal(more.hidden, true);
  assert.equal(wrap.all('vcQuestionRecord').length, 21);
  assert.deepEqual(wrap.all('vcRecordText').map(e => e.textContent.split('\n')[0]), h.lessons.flatMap(g => g.saved.map(q => q.text)));
  const headings = wrap.all('vcLibraryLesson');
  assert.equal(headings.length, 2);
  assert.match(headings[0].textContent, /Science class/);
  assert.match(headings[1].textContent, /Maths/);
  assert.equal(JSON.stringify(h.lessons), original);
  assert.deepEqual(h.sent, []);
});

test('search finds exact question numbers, prompts, options and lesson names without indexing private content', async () => {
  const h = harness();
  const wrap = await h.open();
  const search = wrap.find('vcLibrarySearch');
  const [lesson, kind] = wrap.find('vcLibraryFilters').children;
  assert.ok([search, lesson, kind].every(e => e.attrs['aria-label']));
  assert.ok(wrap.all().some(node => node.attrs.role === 'status'));
  const rows = () => wrap.all('vcQuestionRecord').length;
  search.emit('input', 'Q1');
  assert.equal(rows(), 2, 'Q1 does not also select Q10 to Q19');
  lesson.emit('change', String(h.lessons[0].epoch));
  assert.equal(rows(), 1);
  kind.emit('change', 'open');
  assert.equal(rows(), 0);
  wrap.find('vcLibraryReset').emit('click');
  assert.ok(search.focused);
  search.emit('input', '  IRON    science  ');
  assert.equal(rows(), 1);
  assert.equal(h.draw().find('vcLibrarySearch'), search);
  assert.equal(search.value, '  IRON    science  ');
  for (const text of ['private model', 'sugar', '100 degrees', 'r:old']) {
    search.emit('input', text);
    assert.equal(rows(), 0, text);
  }
  search.emit('input', 'Leaves');
  assert.equal(rows(), 1);
  search.emit('input', '');
  for (const key of ['blank', 'cloze', 'mcq', 'picture', 'prediction']) {
    kind.emit('change', key);
    assert.equal(rows(), 1, key);
  }
  assert.equal(h.loads.length, 1);
  assert.equal(h.pictures.length, 1);
  assert.deepEqual(h.sent, []);
});

test('a chosen child survives filtering and roster changes without switching to a class send', async () => {
  const h = harness();
  const wrap = await h.open();
  const search = wrap.find('vcLibrarySearch');
  const select = wrap.find('vcRecipient');
  select.emit('change', 'r:a');
  search.emit('input', 'Maths Q1');
  assert.equal(wrap.find('vcRecipient').value, '', 'identical question ids from different lessons are separate');
  search.emit('input', 'Science Q1');
  assert.equal(wrap.find('vcRecipient').value, 'r:a');
  const send = wrap.find('vcPrimary');
  h.state.session.people['r:a'].here = false;
  await send.emit('click');
  assert.equal(send.disabled, true);
  h.draw();
  assert.equal(select.value, 'r:a');
  assert.equal(select.children.at(-1).disabled, true);
  assert.equal(h.state.session.questions.length, 0);
  h.state.session.people['r:a'].here = true;
  h.draw();
  await send.emit('click');
  await tick();
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sent[0].to, ['r:a']);
  assert.equal(h.sent[0].q.predict, true);
  assert.notEqual(h.sent[0].q.id, 'same');
  assert.equal('answer' in h.sent[0].q, false);
  assert.equal(h.state.session.questions[0].answer, 1);
});

test('a hidden image is never previewed or broadcast and repeated clicks during replay are ignored', async () => {
  let resolve;
  const h = harness({ photo: ref => ref === 'key' ? new Promise(r => { resolve = r; }) : image });
  const wrap = await h.open();
  wrap.find('vcLibrarySearch').emit('input', 'Water');
  assert.equal(h.pictures.length, 1);
  const request = wrap.find('vcPrimary').emit('click');
  await h.draw().find('vcPrimary').emit('click');
  assert.equal(h.pictures.length, 2);
  resolve(image);
  await request;
  await tick();
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].q.img, undefined);
  assert.equal(h.sent[0].q.accepted, undefined);
  assert.equal(h.state.session.questions[0].imgHidden, true);
});

test('student and demo windows cannot read the archive and a late load cannot enter another class', async () => {
  let resolve;
  const h = harness({ read: () => new Promise(r => { resolve = r; }) });
  h.state.role = 'student';
  assert.equal(h.draw(), undefined);
  h.state.role = 'teacher';
  h.state.demo = true;
  assert.equal(h.draw(), undefined);
  h.state.demo = false;
  const wrap = await h.open();
  h.state.session.epoch++;
  resolve({ lessons: h.lessons });
  await tick();
  assert.equal(h.state.savedList, undefined);
  assert.equal(wrap.all('vcQuestionRecord').length, 0);
  assert.equal(h.pictures.length, 0);
});

test('a failed read can be retried once without refreshing the rest of the Ask panel', async () => {
  let attempts = 0;
  const h = harness({ read: () => {
    if (!attempts++) throw Error('Temporary failure');
    return { lessons: [] };
  } });
  const wrap = await h.open();
  h.draw();
  assert.equal(attempts, 1, 'a roster refresh is not a new read');
  wrap.all().find(node => node.textContent === 'Try again').emit('click');
  await tick();
  assert.equal(h.loads.length, 2);
  assert.equal(wrap.find('vcLibraryTotal').textContent, '0');
  assert.equal(wrap.find('vcLibraryTools').hidden, true);
  assert.match(wrap.find('vcMuted').textContent, /Save question/);
});

test('a bookmark edit invalidates the previous snapshot even while a read is under way', async () => {
  let resolve, calls = 0;
  const h = harness({ read: () => ++calls === 1 ? new Promise(r => { resolve = r; }) : { lessons: records() } });
  const wrap = await h.open();
  h.state.session.savedQuestions = ['same'];
  resolve({ lessons: [] });
  await tick();
  assert.equal(h.loads.length, 2);
  assert.equal(wrap.find('vcLibraryTotal').textContent, '21');
});

test('a student leaving during a picture fetch cannot turn a targeted replay into a class question', async () => {
  let resolve;
  const h = harness({ photo: ref => ref === 'key' ? new Promise(r => { resolve = r; }) : image });
  const wrap = await h.open();
  wrap.find('vcLibrarySearch').emit('input', 'Water');
  wrap.find('vcRecipient').emit('change', 'r:a');
  const request = wrap.find('vcPrimary').emit('click');
  h.state.session.people['r:a'].here = false;
  resolve(image);
  await request;
  await tick();
  assert.equal(h.state.session.questions.length, 0);
  assert.deepEqual(h.sent, []);
  assert.equal(wrap.find('vcPrimary').disabled, true);
});
