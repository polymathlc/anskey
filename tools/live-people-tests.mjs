// Render the real People panel without a camera, network or real student data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');

function classroom() {
  let now = 400000;
  const calls = [], packets = [];
  const document = { createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {} };
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = {};
      this.className = this.value = '';
      this.classList = { add: c => { this.className += ' ' + c; } };
      this.scrollTop = 0;
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0]; }
    get lastChild() { return this.children.at(-1); }
    set innerHTML(_) { throw Error('Student names must be plain text'); }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    append(...items) { items.forEach(item => this.appendChild(item)); }
    insertBefore(child) { child.parentNode = this; this.children.unshift(child); }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; }
    addEventListener(event, listener) { this['on' + event] = listener; }
    click() { this.onclick({ currentTarget: this }); }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    getBoundingClientRect() { return { top: 0 }; }
    get all() { return [this, ...this.children.flatMap(c => c.all)]; }
    contains(child) { return this.all.includes(child); }
    querySelectorAll(cls) { return this.all.filter(c => c.className.split(' ').includes(cls.slice(1))); }
    control(key) { return this.all.find(c => c.peopleKey === key); }
  }
  const sandbox = {
    document, Date: class extends Date { static now() { return now; } },
    addEventListener() {}, TextEncoder, TextDecoder, clearTimeout, setTimeout: () => 1
  };
  // Exercise private UI functions in the test VM only.
  vm.runInNewContext(source.replace('reviewLesson: reviewLesson,', `
    data: S, draw: paintPeople, refresh: refreshPeopleSearch, updateClock: updatePeopleWaitTimes,
    reset: resetLessonView, reviewLesson: reviewLesson,`), sandbox);
  const pure = sandbox.LiveClass.pure;
  const app = sandbox.LiveClass.create({
    role: () => 'teacher',
    async call(action, body) { calls.push([action, body]); return {}; }
  });
  const s = app.data;
  const body = new Element('div');
  Object.assign(s, {
    role: 'teacher', mode: 'live', tab: 'people', sideBody: body, session: pure.emptySession(1),
    room: { localParticipant: { publishData(data, options) {
      packets.push([JSON.parse(new TextDecoder().decode(data)), Array.from(options.destinationIdentities || [])]);
    } } }
  });
  function join(identity, name) { s.session = pure.personJoined(s.session, { identity, name }, now - 90000); }
  join('r:a', 'Ámy Tan'); join('r:b', 'Lee'); join('r:c', 'Lee'); join('r:d', '李圆');
  s.session.questions = [pure.cleanQuestion({ id: 'q1', n: 1, at: now - 8000, kind: 'blank', text: '2 × 3 = ___', accepted: ['6'], to: ['r:b'] })];
  s.session = pure.recordAnswer(s.session, 'r:b', { qid: 'q1', aid: 'a1', v: '6' }, now - 3000).session;
  s.session = pure.personLeft(s.session, 'r:d', now - 4000);
  s.hands = { 'r:b': now - 7000, 'r:a': now - 12000 };
  app.draw(body);
  const input = body.control('search');
  const find = query => { input.focus(); input.value = query; input.oninput(); };
  const visible = () => body.querySelectorAll('.vcPerson').filter(row => !row.hidden);
  return { app, s, body, calls, packets, join, find, visible, input, document, advance: ms => { now += ms; } };
}

test('search and Here / Left filters preserve every identity, attendance, question and hand', () => {
  const { body, s, find, visible, calls, packets } = classroom();
  const before = JSON.stringify(s.session);
  find('  tAn    AMY  ');
  assert.equal(visible().length, 1);
  assert.ok(visible()[0].control('message-r:a'));
  assert.equal(body.querySelectorAll('.vcHandRow').length, 2);
  find('李');
  body.control('scope-here').click();
  assert.equal(visible().length, 0);
  assert.equal(body.querySelectorAll('.vcPeopleEmpty')[0].hidden, false);
  body.control('scope-left').click();
  assert.equal(visible().length, 1);
  assert.equal(visible()[0].control('message-r:d'), undefined);
  body.control('reset').click();
  assert.equal(visible().length, 4);
  assert.equal(JSON.stringify(s.session), before);
  assert.deepEqual(calls, []);
  assert.deepEqual(packets, []);
});

test('a live join keeps the same input and updates only matching names, with zero recipients changed', () => {
  const { app, body, s, input, document, join, find, visible, packets } = classroom();
  find('Lee');
  body.control('more-r:c').click();
  join('r:e', 'Lee Ann');
  assert.equal(app.refresh(), true);
  assert.equal(document.activeElement, input);
  assert.equal(visible().length, 3);
  assert.equal(body.control('more-r:c').attrs['aria-expanded'], 'true');
  assert.equal(body.control('more-r:b').attrs['aria-expanded'], 'false');
  body.control('ask-r:c').click();
  assert.equal(s.compose.to, 'some');
  assert.deepEqual(Object.keys(s.compose.pick), ['r:c']);
  assert.deepEqual(packets, []);
  app.reset();
  assert.equal(s.peoplePanel, null);
});

test('the numbered queue follows arrival time, updates elapsed seconds and lowers only the chosen hand', () => {
  const { app, s, body, advance, packets } = classroom();
  const hands = body.querySelectorAll('.vcHandRow');
  assert.ok(hands[0].control('down-r:a'));
  assert.ok(hands[1].control('down-r:b'));
  assert.deepEqual(body.querySelectorAll('.vcHandNumber').map(n => Number(n.textContent)), [1, 2]);
  advance(5000); app.updateClock();
  assert.deepEqual(body.querySelectorAll('.vcHandWait').map(n => n.textContent), ['17 s', '12 s']);
  hands[0].control('down-r:a').click();
  assert.deepEqual(Object.keys(s.hands), ['r:b']);
  assert.equal(packets.length, 1);
  assert.deepEqual(packets[0][1], ['r:a']);
  assert.equal(packets[0][0].up, false);
});

test('Find reaches the roster from a long queue without dropping any raised hands', () => {
  const { app, s, body, find, document, input, advance } = classroom();
  find('Lee');
  s.hands['r:c'] = 398000;
  app.refresh();
  const jump = body.control('jump-search');
  jump.focus(); jump.click();
  assert.equal(document.activeElement, input);
  assert.equal(input.value, 'Lee');
  assert.equal(body.querySelectorAll('.vcHandRow').length, 3);
  advance(50000); app.updateClock();
  assert.equal(body.querySelectorAll('.vcHandWait')[0].textContent, '1 min 2 s');
});

test('filters leave teacher actions scoped to the selected person or explicitly to everyone', async () => {
  const { body, find, s, calls, packets } = classroom();
  find('Lee');
  body.control('more-r:c').click();
  body.control('camera-r:c').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls[0][0], 'allow');
  assert.deepEqual({ ...calls[0][1] }, { identity: 'r:c', kind: 'cam', allow: false });
  assert.deepEqual(packets.map(([, destinations]) => destinations), [['r:c']]);
  body.control('class').click();
  body.control('class-mic').click();
  body.control('class-mic').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  assert.deepEqual({ ...calls[1][1] }, { all: true, kind: 'mic', allow: false });
  assert.deepEqual(packets.slice(1).map(([, destinations]) => destinations), [['r:a'], ['r:b'], ['r:c']]);
  body.control('message-r:c').click();
  assert.equal(s.chatWho, 'r:c');
});
