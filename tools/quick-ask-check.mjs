// 📸 v1.268.0 — Quick ask: the worksheet's one-press "screenshot a question
// and ask the class", driven through the REAL live-class.js in jsdom with a
// stand-in LiveKit room and SYNTHETIC students (r:fixture-*), never a real
// class. The crop and the AI read are fixtures the test controls, so every
// path — ready, double-click, cancel, empty box, a failed read, "check it
// first", no class, a student — is walked on purpose.
//
// Zhi Kai, 19 Dec 2026: "add a screenshot shortcut on the worksheet screen
// under Hide toolbar. When the teacher clicks it, let them select the
// question area, then use the last-used Ask settings to ask the students
// directly without repeating the setup … Handle cancel, empty selections,
// no active class, failures and double-clicks safely."
//
//   JSDOM=/path/to/node_modules/jsdom node tools/quick-ask-check.mjs
//
// With no jsdom it says so and is skipped.
import fs from 'node:fs';
import path from 'node:path';
let JSDOM;
try { ({ JSDOM } = await import(process.env.JSDOM ? path.resolve(process.env.JSDOM, 'lib/api.js') : 'jsdom')); }
catch (e) { console.log('quick-ask-check: no jsdom (set JSDOM=/path/to/node_modules/jsdom) — skipped.'); process.exit(0); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = fs.readFileSync(path.join(ROOT, 'live-class.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, note) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (note ? '\n      ' + note : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 2000) => { for (let t = 0; t < ms; t += 20) { if (f()) return true; await sleep(20); } return !!f(); };

// A tiny synthetic "screenshot": a valid PNG data URL (1×1 white pixel).
const FIXTURE_IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
// The fixture question the stand-in AI "reads" from it (MCQ, as designed).
const FIXTURE_MCQ = JSON.stringify({
  kind: 'mcq', text: 'Fixture question: which of these is a conductor of electricity?',
  options: ['Plastic ruler', 'Copper wire', 'Rubber band', 'Wooden stick'], answer: 1
});
const FIXTURE_OPEN = JSON.stringify({ kind: 'open', text: 'Fixture question: explain why the ice melted.', model: 'It gained heat from the warmer surroundings.', accepted: '' });
const STUDENTS = [
  { identity: 'r:fixture-1', name: 'Fixture Pupil One' },
  { identity: 'r:fixture-2', name: 'Fixture Pupil Two' }
];

function build(opts) {
  const o = opts || {};
  const dom = new JSDOM('<!DOCTYPE html><html><body><h1>Worksheet</h1></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://polymathlc.github.io/anskey/' });
  const w = dom.window;
  const fakeTrack = (k) => ({ kind: k, readyState: 'live', stop() { this.readyState = 'ended'; }, getSettings() { return {}; } });
  w.navigator.mediaDevices = {
    enumerateDevices: async () => [],
    getUserMedia: async (c) => ({ getTracks: () => [fakeTrack(c.audio ? 'audio' : 'video')] }),
    getDisplayMedia: async () => { throw new Error('no'); },
    addEventListener() {}, removeEventListener() {}
  };
  w.MediaStream = function (t) { this.getTracks = () => t || []; };
  w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  w.HTMLMediaElement.prototype.pause = function () {};
  if (o.prefs) w.localStorage.setItem('polymath.liveClass.prefs.v1', JSON.stringify(o.prefs));

  const sent = [];      // every data packet the teacher's device published
  const noop = () => {};
  const anyFn = (target, name) => (name in target ? target[name] : (typeof name === 'string' && name !== 'then' ? noop : undefined));
  const box = { room: null };
  function makeRoom() {
    const handlers = {};
    const remotes = new Map();
    const lp = new Proxy({
      identity: 't:teacher', name: 'Teacher', sid: 'PA_t',
      isMicrophoneEnabled: false, isCameraEnabled: false, isScreenShareEnabled: false,
      setMicrophoneEnabled: async () => {}, setCameraEnabled: async () => {},
      getTrackPublication: () => undefined,
      trackPublications: new Map(), audioTrackPublications: new Map(), videoTrackPublications: new Map(),
      permissions: { canPublish: true },
      publishData: async (bytes, opt) => { sent.push({ msg: JSON.parse(new TextDecoder().decode(bytes)), to: opt && opt.destinationIdentities || null }); },
      setAttributes: async () => {}, setMetadata: async () => {}
    }, { get: anyFn });
    const r = new Proxy({
      localParticipant: lp, remoteParticipants: remotes, name: 'room', canPlaybackAudio: true,
      on(ev, f) { (handlers[ev] = handlers[ev] || []).push(f); return r; },
      emit(ev, ...a) { (handlers[ev] || []).forEach(f => f(...a)); },
      prepareConnection: async () => {}, connect: async () => {}, disconnect: async () => {},
      getActiveDevice: () => 'default', switchActiveDevice: async () => true
    }, { get: anyFn });
    return r;
  }
  const RoomEvent = new Proxy({}, { get: (t, n) => String(n) });
  w.LivekitClient = {
    Room: function () { box.room = makeRoom(); return box.room; },
    RoomEvent, Track: { Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share', ScreenShareAudio: 'screen_share_audio' }, Kind: { Audio: 'audio', Video: 'video' } },
    DisconnectReason: {}, ConnectionQuality: {}, isBrowserSupported: () => true,
    VideoPresets: new Proxy({}, { get: () => ({ resolution: { width: 320, height: 180 } }) })
  };
  w.eval(src);

  const toasts = [], asks = [], states = [];
  const crop = { calls: 0, next: null };   // next: a function returning the crop's promise
  const read = { calls: 0, next: null };
  const lc = w.LiveClass.create({
    role: () => o.role || 'teacher',
    call: async (action) => {
      if (action === 'status') return { configured: true, open: false, slots: [] };
      if (action === 'open') return { url: 'wss://x.livekit.cloud', token: 't', identity: 't:teacher', name: 'Mr Fixture', room: 'r', epoch: 1, slot: '', perms: {}, classPerms: { mic: false, cam: false } };
      return {};
    },
    toast: (m) => toasts.push(String(m)),
    aiName: () => 'Chung GPT',
    cropQuestion: () => { crop.calls++; return crop.next ? crop.next() : Promise.resolve(FIXTURE_IMG); },
    readQuestion: (ask) => { read.calls++; asks.push(ask); return read.next ? read.next(ask) : Promise.resolve(FIXTURE_MCQ); },
    askChanged: (st) => states.push(JSON.parse(JSON.stringify(st)))
  });
  return { w, d: w.document, lc, box, sent, toasts, asks, states, crop, read };
}

async function startClass(t) {
  t.lc.open();
  await sleep(150);
  const go = t.d.querySelector('.vcGo');
  go && go.click();
  await until(() => t.lc.isLive());
  await sleep(100);
  // The synthetic pupils arrive and say hello, as a real device would.
  for (const s of STUDENTS) {
    const p = { identity: s.identity, name: s.name, sid: 'PA_' + s.identity, metadata: '', attributes: {}, trackPublications: new Map(), audioTrackPublications: new Map(), videoTrackPublications: new Map(), isSpeaking: false, permissions: {} };
    t.box.room.remoteParticipants.set(s.identity, p);
    t.box.room.emit('ParticipantConnected', p);
    t.box.room.emit('DataReceived', new TextEncoder().encode(JSON.stringify({ t: 'hello' })), p, 0, 'plc');
  }
  await sleep(80);
}
const questionsOf = (t) => ((t.lc.state().session || {}).questions || []);
const pushedQs = (t) => t.sent.filter(x => x.msg && x.msg.t === 'q');

console.log('📸 Quick ask — synthetic class');

// ---- 1. no class yet ----
{
  const t = build({ prefs: { aiSendType: 'mcq' } });
  ok('the button view before a class: shown to the teacher, not ready', (() => { const v = t.lc.quickAskState(); return v.show === true && v.ready === false && /Start the live class first/.test(v.title); })());
  ok('a press with no class says so and drags nothing', t.lc.quickAsk() === 'no-class' && t.crop.calls === 0);
}

// ---- 2. the last-used settings, a double-click, a push to the synthetic pupils ----
{
  const prefs = { aiSendType: 'mcq', aiSendNote: 'make it a little harder', aiSendShot: false, aiReview: false };
  const t = build({ prefs });
  await startClass(t);
  ok('class live with the two synthetic pupils', t.lc.isLive() && Object.keys((t.lc.state().session || {}).people || {}).filter(k => k.startsWith('r:fixture-')).length === 2, JSON.stringify(Object.keys((t.lc.state().session || {}).people || {})));
  ok('live: the button is ready and its title names the settings', (() => { const v = t.lc.quickAskState(); return v.ready && /MCQ/.test(v.title) && /screenshot kept from students/.test(v.title) && /your instruction/.test(v.title); })(), t.lc.quickAskState().title);
  let release;
  t.crop.next = () => new Promise(r => { release = r; });
  const first = t.lc.quickAsk();
  const second = t.lc.quickAsk();   // the second click of a double-click
  await until(() => typeof release === 'function');
  ok('first press starts', first === '');
  ok('double-click: second press is busy and starts nothing', second === 'busy' && t.crop.calls === 1);
  ok('the button says pick the question while the box is drawn', t.states.length && t.states[t.states.length - 1].busy === 'crop');
  ok('no "busy" toast from the module on a double-click', !t.toasts.some(m => /Already asking/.test(m)));
  release(FIXTURE_IMG);
  await until(() => pushedQs(t).length === 1);
  ok('the AI was asked once, with the last-used type, instruction and screenshot switch',
    t.read.calls === 1 && t.asks[0].type === 'mcq' && /harder/.test(t.asks[0].note) && t.asks[0].shot === false, JSON.stringify(Object.assign({}, t.asks[0], { img: '…' })));
  const q = questionsOf(t)[0];
  ok('the question went straight out as MCQ, AI-made, to everyone', q && q.kind === 'mcq' && q.ai === true && q.to === 'all' && q.options.length === 4, JSON.stringify(q));
  ok('screenshot kept from students (switch was off)', q && q.imgHidden === true);
  const pkt = pushedQs(t)[0];
  ok('the pupils were sent the question without the answer', pkt && !('answer' in pkt.msg.q) && !('model' in pkt.msg.q) && /conductor/.test(pkt.msg.q.text), JSON.stringify(pkt && pkt.msg));
  ok('no picture was sent to the pupils', !t.sent.some(x => x.msg.t === 'img'));
  ok('the button is back to ready', (() => { const v = t.lc.quickAskState(); return v.ready && !v.busy; })());
  ok('it said what was sent', t.toasts.some(m => /Sent as/.test(m)), t.toasts.slice(-3).join(' | '));
  ok('the settings themselves are untouched', (() => { const p = JSON.parse(t.w.localStorage.getItem('polymath.liveClass.prefs.v1')); return p.aiSendType === 'mcq' && p.aiSendShot === false && /harder/.test(p.aiSendNote); })());

  // ---- 3. cancel (Esc) and an empty box: nothing goes out ----
  t.crop.next = () => Promise.resolve('');
  ok('cancel: the press starts', t.lc.quickAsk() === '');
  await until(() => !t.lc.quickAskState().busy);
  ok('cancel: nothing read, nothing pushed, said so', t.read.calls === 1 && pushedQs(t).length === 1 && t.toasts.some(m => /Nothing picked/.test(m)));
  // A box too big to send is refused in words, not pushed.
  t.crop.next = () => Promise.resolve('data:image/png;base64,' + 'A'.repeat(4000000));
  t.lc.quickAsk();
  await until(() => !t.lc.quickAskState().busy);
  ok('a too-big box: refused in words, nothing pushed', pushedQs(t).length === 1 && t.toasts.some(m => /📸 Ask: .*too big/.test(m)), t.toasts.slice(-2).join(' | '));

  // ---- 4. the AI fails: said, nothing pushed, the next press works ----
  t.crop.next = null;
  t.read.next = () => Promise.reject(new Error('Fixture: the AI is unreachable'));
  t.lc.quickAsk();
  await until(() => !t.lc.quickAskState().busy);
  ok('a failed read: said, nothing pushed, button idle', pushedQs(t).length === 1 && t.toasts.some(m => /📸 Ask: Fixture: the AI is unreachable/.test(m)) && t.lc.quickAskState().ready);
  t.read.next = () => Promise.resolve('{"nothing":true}');
  t.lc.quickAsk();
  await until(() => !t.lc.quickAskState().busy);
  ok('a reply with no question: said, nothing pushed', pushedQs(t).length === 1 && t.toasts.some(m => /could not design a multiple choice question/.test(m)), t.toasts.slice(-2).join(' | '));
  t.read.next = null;
  t.lc.quickAsk();
  await until(() => pushedQs(t).length === 2);
  ok('after the failures the next press asks again', questionsOf(t).length === 2);

  // ---- 5. the class closes mid-crop: nothing goes out ----
  let rel2;
  t.crop.next = () => new Promise(r => { rel2 = r; });
  t.lc.quickAsk();
  t.lc.close();
  await sleep(200);
  rel2(FIXTURE_IMG);
  await sleep(200);
  ok('class closed mid-crop: nothing read or pushed', t.read.calls === 4 && pushedQs(t).length === 2, 'read ' + t.read.calls + ' pushed ' + pushedQs(t).length);
  ok('closed: a press says no class', t.lc.quickAsk() === 'no-class');
}

// ---- 6. "check it first" is respected: it lands in the composer ----
{
  const t = build({ prefs: { aiSendType: 'open', aiReview: true } });
  await startClass(t);
  t.read.next = () => Promise.resolve(FIXTURE_OPEN);
  t.lc.quickAsk();
  await until(() => !t.lc.quickAskState().busy);
  ok('check-first: nothing pushed, the composer holds it', pushedQs(t).length === 0 && t.toasts.some(m => /Check it, then press 📤 Push/.test(m)), t.toasts.slice(-2).join(' | '));
  ok('check-first: the type used was the last-used one', t.asks[0].type === 'open');
}

// ---- 7. a student never asks ----
{
  const t = build({ role: 'student' });
  ok('a student: not-teacher, button hidden', t.lc.quickAsk() === 'not-teacher' && t.lc.quickAskState().show === false && t.crop.calls === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
