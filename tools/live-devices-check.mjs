// 🎚 v1.267.0 — the teacher's ▾ microphone / camera menus, driven through
// the real live-class.js in jsdom with a stand-in LiveKit room that follows
// LiveKit 2.x device rules (switchActiveDevice swaps the device under the
// same track and never changes the mute / video state).
//
// Zhi Kai, 19 Dec 2026: "add dropdown arrows next to the live-class Unmute
// and Start Video controls so the teacher can select the sound source and
// video source … allow selection while muted or video is off, and switch the
// active source when on without changing the mute/video state. Handle
// permissions, device changes and errors gracefully."
//
//   JSDOM=/path/to/node_modules/jsdom node tools/live-devices-check.mjs
//
// With no jsdom it says so and is skipped.
import fs from 'node:fs';
import path from 'node:path';
let JSDOM;
try { ({ JSDOM } = await import(process.env.JSDOM ? path.resolve(process.env.JSDOM, 'lib/api.js') : 'jsdom')); }
catch (e) { console.log('live-devices-check: no jsdom (set JSDOM=/path/to/node_modules/jsdom) — skipped.'); process.exit(0); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = fs.readFileSync(path.join(ROOT, 'live-class.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, note) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (note ? '\n      ' + note : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const dom = new JSDOM('<!DOCTYPE html><html><body><h1>Worksheet</h1></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://polymathlc.github.io/anskey/' });
const w = dom.window;
const log = [];
// ---- devices ----
let devices = [
  { kind: 'audioinput', deviceId: 'default', label: 'Default - Built-in Mic', groupId: 'g1' },
  { kind: 'audioinput', deviceId: 'mic-builtin', label: 'Built-in Mic', groupId: 'g1' },
  { kind: 'audioinput', deviceId: 'mic-usb', label: 'Blue Yeti USB', groupId: 'g2' },
  { kind: 'videoinput', deviceId: 'cam-face', label: 'FaceTime HD Camera', groupId: 'g3' },
  { kind: 'videoinput', deviceId: 'cam-logi', label: 'Logitech C920', groupId: 'g4' },
  { kind: 'videoinput', deviceId: 'cam-busy', label: 'OBS Virtual Camera', groupId: 'g5' },
  { kind: 'audiooutput', deviceId: 'default', label: 'Speakers', groupId: 'g1' }
];
let hideLabels = false, gumDeny = false;
const devListeners = [];
const fakeTrack = (k) => ({ kind: k, readyState: 'live', stop() { this.readyState = 'ended'; }, getSettings() { return {}; } });
w.navigator.mediaDevices = {
  enumerateDevices: async () => devices.map(d => hideLabels ? { kind: d.kind, deviceId: '', label: '', groupId: '' } : Object.assign({}, d)),
  getUserMedia: async (c) => { log.push(['gum', JSON.stringify(c)]); if (gumDeny) { const e = new Error('Permission denied'); e.name = 'NotAllowedError'; throw e; } hideLabels = false; return { getTracks: () => [fakeTrack(c.audio ? 'audio' : 'video')] }; },
  getDisplayMedia: async () => { throw new Error('no'); },
  addEventListener: (t, f) => devListeners.push(f), removeEventListener() {}
};
w.MediaStream = function (t) { this.t = t; this.getTracks = () => t || []; };
w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
w.HTMLMediaElement.prototype.pause = function () {};
w.navigator.wakeLock = undefined;

// ---- stand-in LiveKit ----
const noop = () => {};
const anyFn = (target, name) => (name in target ? target[name] : (typeof name === 'string' && name !== 'then' ? noop : undefined));
let room;
function makeRoom() {
  const handlers = {};
  const state = { mic: false, cam: false, active: { audioinput: 'default', videoinput: 'cam-face' }, pending: {} };
  const pub = (k) => ({ isMuted: !(k === 'mic' ? state.mic : state.cam), track: { mediaStreamTrack: fakeTrack(k === 'mic' ? 'audio' : 'video'), attach: () => w.document.createElement('video'), detach: () => [] }, source: k === 'mic' ? 'microphone' : 'camera' });
  const lp = new Proxy({
    identity: 'teacher', name: 'Teacher', sid: 'PA_t',
    get isMicrophoneEnabled() { return state.mic; },
    get isCameraEnabled() { return state.cam; },
    get isScreenShareEnabled() { return false; },
    setMicrophoneEnabled: async (on) => { log.push(['mic', on]); state.mic = !!on; if (on && state.pending.audioinput) { state.active.audioinput = state.pending.audioinput; delete state.pending.audioinput; } },
    setCameraEnabled: async (on) => { log.push(['cam', on]); state.cam = !!on; if (on && state.pending.videoinput) { state.active.videoinput = state.pending.videoinput; delete state.pending.videoinput; } },
    getTrackPublication: (s) => s === 'microphone' ? pub('mic') : s === 'camera' ? pub('cam') : undefined,
    trackPublications: new Map(), audioTrackPublications: new Map(), videoTrackPublications: new Map(),
    permissions: { canPublish: true },
    publishData: async () => {}, setAttributes: async () => {}, setMetadata: async () => {}
  }, { get: anyFn });
  const r = new Proxy({
    state, localParticipant: lp, remoteParticipants: new Map(), name: 'room', canPlaybackAudio: true,
    on(ev, f) { (handlers[ev] = handlers[ev] || []).push(f); return r; },
    emit(ev, ...a) { (handlers[ev] || []).forEach(f => f(...a)); },
    prepareConnection: async () => {},
    connect: async () => {},
    disconnect: async () => {},
    getActiveDevice: (k) => state.active[k],
    // LiveKit 2.x: a muted / off track keeps the new device for its unmute
    // (pendingDeviceChange); a live one restarts on it. Never toggles state.
    switchActiveDevice: async (k, id) => {
      log.push(['switch', k, id]);
      const on = k === 'audioinput' ? state.mic : state.cam;
      if (on && id === 'cam-busy') { const e = new Error('Could not start video source'); e.name = 'NotReadableError'; throw e; }
      if (on && id === 'mic-flip') { state.mic = false; }   // a misbehaving device turns itself off
      if (!devices.some(d => d.deviceId === id)) { const e = new Error('Requested device not found'); e.name = 'NotFoundError'; if (on) throw e; }
      if (on) state.active[k] = id; else { state.pending[k] = id; state.active[k] = id; }
      return true;
    }
  }, { get: anyFn });
  return r;
}
const RoomEvent = new Proxy({}, { get: (t, n) => String(n) });
w.LivekitClient = {
  Room: function () { room = makeRoom(); return room; },
  RoomEvent, Track: { Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share', ScreenShareAudio: 'screen_share_audio' }, Kind: { Audio: 'audio', Video: 'video' } },
  DisconnectReason: {}, ConnectionQuality: {}, isBrowserSupported: () => true,
  VideoPresets: new Proxy({}, { get: () => ({ resolution: { width: 320, height: 180 } }) })
};

w.eval(src);
const toasts = [];
const lc = w.LiveClass.create({
  role: () => 'teacher',
  call: async (action, body) => {
    if (action === 'status') return { configured: true, open: false, slots: [] };
    if (action === 'open') return { url: 'wss://x.livekit.cloud', token: 't', identity: 'teacher', name: 'Mr Chung', room: 'r', epoch: 1, slot: '', perms: {}, classPerms: { mic: false, cam: false } };
    return {};
  },
  toast: (m) => toasts.push(m)
});
lc.open();
await sleep(150);
const d = w.document;
const go = d.querySelector('.vcGo');
ok('teacher start screen shows ▶ Start class', !!go, d.body.textContent.slice(0, 300));
go && go.click();
for (let i = 0; i < 40 && !d.querySelector('.vcDevCaret'); i++) await sleep(50);
await sleep(100);
const said = () => (d.querySelector('.vcSay, .vcToast, [role="status"]') || {}).textContent || '';
const allSaid = () => toasts.concat(Array.from(d.querySelectorAll('[aria-live]')).map(n => n.textContent)).join(' | ');
const micCaret = () => d.querySelector('.vcDevCaret[data-kind="audioinput"]');
const camCaret = () => d.querySelector('.vcDevCaret[data-kind="videoinput"]');
ok('▾ beside Unmute / Mute', !!micCaret() && micCaret().parentNode.classList.contains('vcDevSplit') && micCaret().previousSibling.classList.contains('vcMicCtl'));
ok('▾ beside Start video / Stop video', !!camCaret() && camCaret().previousSibling.classList.contains('vcCamCtl'));
ok('carets are menu buttons, closed', micCaret().getAttribute('aria-haspopup') === 'menu' && micCaret().getAttribute('aria-expanded') === 'false' && /microphone/.test(micCaret().getAttribute('aria-label')));
ok('class started with mic + camera on', room.state.mic === true && room.state.cam === true);

// ---- 1. switch mic while unmuted ----
micCaret().click(); await sleep(60);
let menu = d.querySelector('.vcDevMenu');
ok('mic menu opens with every microphone', !!menu && menu.querySelectorAll('.vcDevOpt').length === 3, menu && menu.textContent);
ok('caret says expanded', micCaret().getAttribute('aria-expanded') === 'true');
ok('the one in use is ticked', menu.querySelector('.vcDevOpt.now') && /Built-in Mic \(default\)/.test(menu.querySelector('.vcDevOpt.now').textContent));
ok('menu says you stay unmuted', /stay unmuted/.test(menu.textContent));
ok('no speakers or cameras in the mic menu', !/Speakers|FaceTime/.test(menu.textContent));
menu.querySelector('[data-dev="mic-usb"]').click(); await sleep(80);
ok('picked: LiveKit switches the microphone', log.some(l => l[0] === 'switch' && l[1] === 'audioinput' && l[2] === 'mic-usb'));
ok('still unmuted after the switch', room.state.mic === true && !log.some(l => l[0] === 'mic' && l[1] === false));
ok('menu closed, caret back', !d.querySelector('.vcDevMenu') && micCaret().getAttribute('aria-expanded') === 'false');
ok('remembered for next time', /mic-usb/.test(JSON.stringify(Object.assign({}, w.localStorage))) , JSON.stringify(Object.assign({}, w.localStorage)).slice(0, 300));

// ---- 2. mute, then pick while muted ----
d.querySelector('.vcMicCtl').click(); await sleep(60);
ok('muted', room.state.mic === false);
micCaret().click(); await sleep(60);
menu = d.querySelector('.vcDevMenu');
ok('menu now says you stay muted', /stay muted/.test(menu.textContent));
ok('Blue Yeti ticked', /Blue Yeti/.test(menu.querySelector('.vcDevOpt.now').textContent));
const before = log.length;
menu.querySelector('[data-dev="mic-builtin"]').click(); await sleep(80);
ok('picked while muted: switched', log.slice(before).some(l => l[0] === 'switch' && l[2] === 'mic-builtin'));
ok('still muted (no unmute call)', room.state.mic === false && !log.slice(before).some(l => l[0] === 'mic' && l[1] === true));
d.querySelector('.vcMicCtl').click(); await sleep(80);
ok('unmute uses the picked microphone', room.state.mic === true && room.state.active.audioinput === 'mic-builtin');

// ---- 3. camera off, pick, still off ----
d.querySelector('.vcCamCtl').click(); await sleep(60);
ok('video off', room.state.cam === false);
camCaret().click(); await sleep(60);
menu = d.querySelector('.vcDevMenu');
ok('camera menu lists the 3 cameras', menu.querySelectorAll('.vcDevOpt').length === 3 && /stays off/.test(menu.textContent), menu.textContent);
let b2 = log.length;
menu.querySelector('[data-dev="cam-logi"]').click(); await sleep(80);
ok('picked with video off: still off', room.state.cam === false && !log.slice(b2).some(l => l[0] === 'cam'));
d.querySelector('.vcCamCtl').click(); await sleep(80);
ok('Start video uses Logitech', room.state.cam === true && room.state.active.videoinput === 'cam-logi');

// ---- 4. a busy camera while video is on ----
camCaret().click(); await sleep(60);
b2 = log.length;
d.querySelector('.vcDevMenu [data-dev="cam-busy"]').click(); await sleep(120);
ok('busy camera: says so', /busy in another app/.test(allSaid()), allSaid().slice(-300));
ok('busy camera: goes back to Logitech, video stays on', room.state.cam === true && log.slice(b2).some(l => l[0] === 'switch' && l[2] === 'cam-logi'));

// ---- 5. a device that turns itself off: the state is put back ----
devices.push({ kind: 'audioinput', deviceId: 'mic-flip', label: 'Flaky Headset', groupId: 'g9' });
micCaret().click(); await sleep(60);
d.querySelector('.vcDevMenu [data-dev="mic-flip"]').click(); await sleep(120);
ok('mute state put back after a device turned it off', room.state.mic === true, JSON.stringify(log.slice(-4)));

// ---- 6. Escape / outside click / toggle ----
micCaret().click(); await sleep(40);
d.querySelector('.vcDevMenu').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
ok('Escape closes and returns focus to ▾', !d.querySelector('.vcDevMenu') && d.activeElement === micCaret());
micCaret().click(); await sleep(40); micCaret().click(); await sleep(40);
ok('▾ again closes it', !d.querySelector('.vcDevMenu'));
camCaret().click(); await sleep(40);
d.querySelector('h1').dispatchEvent(new w.Event('pointerdown', { bubbles: true }));
ok('a click elsewhere closes it', !d.querySelector('.vcDevMenu'));
camCaret().click(); await sleep(40); micCaret().click(); await sleep(40);
ok('only one menu at a time', d.querySelectorAll('.vcDevMenu').length === 1 && d.querySelector('.vcDevMenu').dataset.kind === 'audioinput');
// keys inside the menu do not reach the page
let leaked = false; d.addEventListener('keydown', () => { leaked = true; });
d.querySelector('.vcDevMenu .vcDevOpt').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'p', bubbles: true }));
ok('keys stay inside the menu (worksheet shortcuts do not fire)', !leaked);
d.querySelector('.vcDevMenu').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

// ---- 7. names hidden until allowed; allowed; denied ----
hideLabels = true;
camCaret().click(); await sleep(60);
menu = d.querySelector('.vcDevMenu');
ok('hidden names: offers 🔓 Show the camera names', !!menu.querySelector('.vcDevAccess') && /Show the camera names/.test(menu.textContent));
menu.querySelector('.vcDevAccess').click(); await sleep(80);
ok('after allowing, the names show', d.querySelectorAll('.vcDevMenu .vcDevOpt').length >= 3 && log.some(l => l[0] === 'gum'));
d.querySelector('.vcDevMenu').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
hideLabels = true; gumDeny = true;
micCaret().click(); await sleep(60);
d.querySelector('.vcDevMenu .vcDevAccess').click(); await sleep(80);
ok('blocked: says how to allow it', /blocked for this site/.test(allSaid()), allSaid().slice(-200));
d.querySelector('.vcDevMenu') && d.querySelector('.vcDevMenu').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
hideLabels = false; gumDeny = false;

// ---- 8. unplug the camera in use, then plug it back ----
const camNow = room.state.active.videoinput;
const kept = devices.find(dv => dv.deviceId === camNow);
devices = devices.filter(dv => dv.deviceId !== camNow);
room.emit('MediaDevicesChanged'); await sleep(120);
ok('unplugged camera: moves to another and says so', room.state.active.videoinput !== camNow && /was unplugged/.test(allSaid()), room.state.active.videoinput + ' | ' + allSaid().slice(-200));
ok('video still on', room.state.cam === true);
devices.push(kept);
room.emit('MediaDevicesChanged'); await sleep(120);
ok('plugged back: uses it again', room.state.active.videoinput === camNow && /is back/.test(allSaid()), room.state.active.videoinput);
// a menu open during a plug-in redraws
micCaret().click(); await sleep(40);
devices.push({ kind: 'audioinput', deviceId: 'mic-new', label: 'AirPods', groupId: 'g7' });
room.emit('MediaDevicesChanged'); await sleep(100);
ok('open menu redraws with the new device', /AirPods/.test(d.querySelector('.vcDevMenu').textContent));
ok('mute / video state never changed by device changes', room.state.mic === true && room.state.cam === true);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
