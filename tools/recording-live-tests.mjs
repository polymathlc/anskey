import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = (process.env.ANSKEY_LIVE_SOURCE ? readFileSync(process.env.ANSKEY_LIVE_SOURCE, 'utf8') : index).replace(/\r\n/g, '\n');
const start = source.indexOf('var AnsKeyLive = (function () {');
const endMarker = 'return { connect: connect };\n})();';
const end = source.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'The shipped page includes the live bridge.');
const bridge = source.slice(start, end + endMarker.length);
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = () => new Promise(resolve => setImmediate(resolve));

test('a spoken correction revokes in-flight action permission before the next delegation', async () => {
  const wait = deferred(), requests = [];
  const h = harness({ delegate: request => { requests.push(request); return wait.promise; } });
  const session = await h.live();
  h.emit({ type: 'session.input_transcript.delta', delta: 'Move the box right.' });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit1' } });
  assert.equal(requests[0].isCurrent(), true);
  h.emit({ type: 'session.input_transcript.delta', delta: 'Actually stop.' });
  assert.equal(requests[0].isCurrent(), false);
  assert.equal(requests[0].signal.aborted, true);
  wait.resolve('Moved.'); await tick();
  assert.equal(h.peers[0].channel.messages.some(row => row.content === 'Moved.'), false);
  await session.close();
});

test('a newer delegation cancels the old action and receives a fresh signal', async () => {
  const wait = deferred(), requests = [];
  const h = harness({ delegate: request => { requests.push(request); return requests.length === 1 ? wait.promise : Promise.resolve('New request.'); } });
  const session = await h.live();
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit1' } });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit2' } });
  assert.equal(requests[0].signal.aborted, true);
  wait.resolve('Old request.'); await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].isCurrent(), true);
  assert.equal(requests[1].signal.aborted, false);
  await session.close();
  assert.equal(requests[1].isCurrent(), false);
});

test('adjacent user turns carry only the new command and a repeated delegation cannot replay an edit', async () => {
  const requests = [], h = harness({ delegate: async request => { requests.push(request); return 'Done.'; } });
  const session = await h.live();
  h.emit({ type: 'session.input_transcript.delta', delta: 'Move the box right.' });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit1' } }); await tick();
  h.emit({ type: 'session.input_transcript.delta', delta: 'Undo that.' });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit2' } }); await tick();
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'edit3' } }); await tick();
  assert.deepEqual(requests.map(row => row.command), ['Move the box right.', 'Undo that.', '']);
  assert.match(requests[1].transcript[0].text, /Move the box right.*Undo that/);
  await session.close();
});

function harness(overrides = {}) {
  const calls = [], peers = [], timers = new Map(), statuses = [], transcripts = [], remote = [];
  let timerId = 0;
  const track = { readyState: 'live', enabled: true, stopped: 0, stop() { this.stopped++; } };
  const stream = { getAudioTracks: () => [track] };
  const answer = { sessionId: 'live-recording-1', sdp: 'v=0\r\nm=audio 9\r\n', expiresAt: Date.now() + 600000 };
  class Peer {
    constructor() { this.iceGatheringState = overrides.pendingIce ? 'gathering' : 'complete'; this.connectionState = 'new'; this.listeners = new Map(); this.senders = []; peers.push(this); }
    addTrack(value, valueStream) { calls.push(['addTrack', value, valueStream]); this.senders.push({ replaceTrack: async value => calls.push(['replaceTrack', value]) }); }
    addTransceiver(kind, options) {
      calls.push(['transceiver', kind, options.direction]);
      const sender = { replaceTrack: async value => calls.push(['videoTrack', value]) };
      this.senders.push(sender);
      return { currentDirection: overrides.direction || 'sendonly', sender };
    }
    getSenders() { return this.senders; }
    createDataChannel(label) {
      this.channel = { label, readyState: 'connecting', messages: [],
        send: raw => this.channel.messages.push(JSON.parse(raw)), close: () => { this.channel.readyState = 'closed'; calls.push(['channel.close']); } };
      return this.channel;
    }
    async createOffer() { calls.push(['offer']); return overrides.offer ? await overrides.offer.promise : { type: 'offer', sdp: answer.sdp }; }
    async setLocalDescription(value) { calls.push(['localDescription']); if (overrides.local) await overrides.local.promise; this.localDescription = value; }
    async setRemoteDescription(value) { calls.push(['remoteDescription', value]); if (overrides.remote) await overrides.remote.promise; this.channel.readyState = 'open'; }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); }
    close() { this.connectionState = 'closed'; calls.push(['peer.close']); }
  }
  const context = vm.createContext({ AbortController, Date, Set, Map, Promise, Error, Number, String, JSON,
    document: { createElement: () => ({ captureStream() {} }) },
    RTCPeerConnection: Peer, MediaStream: class { constructor(tracks) { this.tracks = tracks; } },
    setTimeout(callback, ms) { timers.set(++timerId, { callback, ms }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    fetch: async (url, opts) => {
      const body = JSON.parse(opts.body); calls.push(['fetch', body, opts, url]);
      if (body.action === 'start') { if (overrides.start) await overrides.start.promise; return { ok: !overrides.startStatus, status: overrides.startStatus, json: async () => overrides.answer || answer }; }
      if (overrides.stop) await overrides.stop.promise;
      return { ok: true, json: async () => ({ stopped: true }) };
    }
  });
  vm.runInContext(bridge, context);
  const controller = new AbortController();
  const opts = { stream, worksheetId: 'worksheet1', signal: controller.signal,
    user: { getIdToken: () => overrides.auth ? overrides.auth.promise : Promise.resolve('teacher-id-token') },
    appCheckToken: () => Promise.resolve('app-check-token'),
    onStatus: (message, phase) => statuses.push({ message, phase }),
    onTranscript: row => transcripts.push(row), onRemoteStream: value => remote.push(value),
    delegate: overrides.delegate || (async () => 'Use the grounded worksheet result.') };
  function emit(event) { peers[0].channel.onmessage?.({ data: typeof event === 'string' ? event : JSON.stringify(event) }); }
  function fire(ms) { for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.callback(); } }
  function begin(extra = {}) { const result = context.AnsKeyLive.connect({ ...opts, ...extra }); result.catch(() => {}); return result; }
  async function live(extra = {}) { const result = begin(extra); await tick(); emit({ type: 'session.started' }); const session = await result; return session; }
  return { calls, peers, timers, statuses, transcripts, remote, track, stream, opts, controller, begin, live, emit, fire, answer };
}

test('uses the protected Ans Key endpoint and waits for session.started before becoming ready', async () => {
  const h = harness(); let resolved = false;
  const waiting = h.begin().then(value => { resolved = true; return value; }); await tick();
  assert.equal(h.peers[0].channel.label, 'oai-events'); assert.equal(h.peers[0].channel.readyState, 'open'); assert.equal(resolved, false);
  const call = h.calls.find(row => row[0] === 'fetch');
  assert.equal(call[3], 'https://us-central1-mathgen--app.cloudfunctions.net/ansKeyLive');
  assert.equal(call[2].headers.Authorization, 'Bearer teacher-id-token');
  assert.equal(call[2].headers['X-Firebase-AppCheck'], 'app-check-token');
  assert.deepEqual(call[1], { action: 'start', worksheetId: 'worksheet1', sdp: h.answer.sdp });
  h.emit({ type: 'session.started' }); const session = await waiting;
  assert.equal(session.closed, false); await session.close(); assert.equal(session.closed, true);
  assert.equal(h.track.stopped, 0); assert.equal(h.track.enabled, true);
  assert.ok(h.calls.some(row => row[0] === 'replaceTrack' && row[1] === null));
});

test('remote assistant audio is handed to the recorder without creating an audio player', async () => {
  const h = harness(), session = await h.live(), stream = { remote: true };
  h.peers[0].ontrack({ streams: [stream] }); assert.equal(h.remote[0], stream);
  h.peers[0].ontrack({ streams: [], track: { audio: true } }); assert.equal(h.remote[1].tracks.length, 1);
  await session.close(); assert.equal(h.peers[0].ontrack, null);
});

test('cancellation while authentication is pending rejects immediately and never starts a paid call', async () => {
  const auth = deferred(), h = harness({ auth }), waiting = h.begin();
  h.controller.abort(); await assert.rejects(waiting, error => error.name === 'AbortError');
  auth.resolve('teacher-id-token'); await tick();
  assert.equal(h.peers.length, 0); assert.equal(h.calls.filter(row => row[0] === 'fetch').length, 0); assert.equal(h.track.stopped, 0);
});

test('an already-aborted request cannot acquire a session', async () => {
  const h = harness(); h.controller.abort();
  await assert.rejects(h.begin(), error => error.name === 'AbortError');
  assert.equal(h.peers.length, 0); assert.equal(h.timers.size, 0);
});

for (const phase of ['offer', 'local']) test(`cancellation while ${phase} negotiation is pending prevents creation`, async () => {
  const wait = deferred(), h = harness({ [phase]: wait }), waiting = h.begin(); await tick();
  h.controller.abort(); await assert.rejects(waiting, error => error.name === 'AbortError');
  wait.resolve({ type: 'offer', sdp: h.answer.sdp }); await tick();
  assert.equal(h.calls.filter(row => row[0] === 'fetch').length, 0); assert.equal(h.track.stopped, 0);
});

test('cancellation clears pending ICE listeners and never starts a paid session', async () => {
  const h = harness({ pendingIce: true }), waiting = h.begin(); await tick();
  assert.equal(h.peers[0].listeners.size, 1); h.controller.abort();
  await assert.rejects(waiting, error => error.name === 'AbortError'); await tick();
  assert.equal(h.peers[0].listeners.size, 0); assert.equal(h.timers.size, 0);
  assert.equal(h.calls.filter(row => row[0] === 'fetch').length, 0);
});

test('a paid session created after cancellation is closed by its returned ID', async () => {
  const start = deferred(), h = harness({ start }), waiting = h.begin(); await tick();
  h.controller.abort(); await assert.rejects(waiting, error => error.name === 'AbortError');
  const creating = h.calls.find(row => row[0] === 'fetch'); assert.equal(creating[2].signal.aborted, false);
  start.resolve(); await tick();
  const stops = h.calls.filter(row => row[0] === 'fetch' && row[1].action === 'stop');
  assert.equal(stops.length, 1); assert.equal(stops[0][1].sessionId, 'live-recording-1');
  assert.equal(h.calls.some(row => row[0] === 'remoteDescription'), false); assert.equal(h.track.stopped, 0);
});

test('malformed remote SDP still closes a known paid session', async () => {
  const h = harness({ answer: { sessionId: 'known-call', sdp: 'broken' } });
  await assert.rejects(h.begin(), /incomplete audio connection/); await tick();
  assert.ok(h.calls.some(row => row[0] === 'fetch' && row[1].action === 'stop' && row[1].sessionId === 'known-call'));
});

test('cancellation during remote-description installation closes the paid call without becoming ready', async () => {
  const remote = deferred(), h = harness({ remote }), waiting = h.begin(); await tick();
  assert.ok(h.calls.some(row => row[0] === 'remoteDescription')); h.controller.abort();
  await assert.rejects(waiting, error => error.name === 'AbortError'); remote.resolve(); await tick();
  assert.ok(h.calls.some(row => row[0] === 'fetch' && row[1].action === 'stop'));
  assert.ok(!h.statuses.some(row => row.phase === 'live')); assert.equal(h.track.stopped, 0);
});

test('closing waits for the provider terminal event or the three-second bound without stopping the shared mic', async () => {
  const stop = deferred(), h = harness({ stop }), session = await h.live(); let closed = false;
  const closing = session.close().then(() => { closed = true; }); await tick(); assert.equal(closed, false);
  assert.deepEqual(h.peers[0].channel.messages.at(-1), { type: 'session.close' }); assert.equal(h.track.stopped, 0);
  h.fire(3000); await closing; assert.equal(h.peers[0].connectionState, 'closed');
  stop.resolve(); await tick(); assert.equal(h.timers.size, 0);
});

test('session.closed confirms closure early and public close is idempotent', async () => {
  const stop = deferred(), h = harness({ stop }), session = await h.live();
  const closing = session.close(); assert.equal(session.close(), closing);
  h.emit({ type: 'session.closed' }); await closing; stop.resolve(); await tick();
  assert.equal(h.calls.filter(row => row[0] === 'peer.close').length, 1);
  assert.equal(h.calls.filter(row => row[0] === 'fetch' && row[1].action === 'stop').length, 1);
});

test('only the provider delta is consumed and transcripts are sorted and bounded for delegation', async () => {
  const requests = [], h = harness({ delegate: async request => { requests.push(request); return 'Grounded help.'; } }), session = await h.live();
  h.emit('invalid JSON'); h.emit(null); h.emit({ type: 'session.input_transcript.delta', text: 'wrong field' });
  assert.equal(h.transcripts.length, 0);
  h.emit({ type: 'session.input_transcript.delta', delta: 'second', start_ms: 20 });
  h.emit({ type: 'session.input_transcript.delta', delta: 'first ', start_ms: 10 });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q1' } }); await tick();
  assert.equal(requests[0].transcript[0].text, 'first second');
  for (let i = 0; i < 30; i++) h.emit({ type: 'session.input_transcript.delta', delta: 'x'.repeat(5000), start_ms: i + 100 });
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q2' } }); await tick();
  assert.ok(requests[1].transcript.reduce((n, row) => n + row.text.length, 0) <= 24000);
  assert.equal(h.transcripts.at(-1).delta.length, 4000); await session.close();
});

test('delegations coalesce to the newest question and stale answers are never spoken', async () => {
  const first = deferred(), requests = [];
  const h = harness({ delegate: request => { requests.push(request); return requests.length === 1 ? first.promise : 'Latest grounded answer.'; } }), session = await h.live();
  for (const id of ['q1', 'q1', 'q2', 'q3']) h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id } });
  assert.equal(requests.length, 1); first.resolve('Obsolete answer.'); await tick();
  assert.deepEqual(requests.map(row => row.id), ['q1', 'q3']);
  const speech = h.peers[0].channel.messages.filter(row => row.type === 'session.commentary.append');
  assert.equal(speech.length, 1); assert.equal(speech[0].delegation_id, 'q3'); assert.equal(speech[0].content, 'Latest grounded answer.');
  assert.ok(h.peers[0].channel.messages.some(row => row.type === 'session.thinking.append' && row.delegation_id === 'q2'));
  await session.close();
});

test('aborting a live call cancels delegation and discards a late teaching result', async () => {
  const reply = deferred(), requests = [], h = harness({ delegate: request => { requests.push(request); return reply.promise; } }), session = await h.live();
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q1' } });
  h.controller.abort(); assert.equal(requests[0].signal.aborted, true); await session.close();
  reply.resolve('Late answer'); await tick();
  assert.equal(h.peers[0].channel.messages.filter(row => row.type === 'session.commentary.append').length, 0);
});

test('a delegated question shows Thinking without sending spoken progress while its answer is pending', async () => {
  const reply = deferred(), h = harness({ delegate: () => reply.promise }), session = await h.live();
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q1' } });
  assert.equal(h.statuses.at(-1).message, 'Thinking…');
  assert.equal(h.peers[0].channel.messages.filter(row => row.type === 'session.commentary.append').length, 0);
  reply.resolve('The spring exerts the greatest force.'); await tick();
  const spoken = h.peers[0].channel.messages.filter(row => row.type === 'session.commentary.append');
  assert.equal(spoken.length, 1); assert.equal(spoken[0].content, 'The spring exerts the greatest force.');
  assert.match(h.statuses.at(-1).message, /Listening/);
  await session.close();
});

test('worksheet context is quiet, refreshed before a question, deduplicated and stopped on close', async () => {
  const h = harness(); let context = 'Page 1: current typed answer is Spring X.';
  const session = await h.live({ getContext: () => context });
  const quiet = () => h.peers[0].channel.messages.filter(row => row.type === 'session.thinking.append' && row.delegation_id === null);
  assert.equal(quiet().length, 1); assert.equal(quiet()[0].content, context);
  h.fire(1000); assert.equal(quiet().length, 1);
  context = 'Page 2: the current typed answer is Spring Z.';
  h.fire(1000); assert.equal(quiet().length, 2); assert.equal(quiet()[1].content, context);
  context = 'The answer has just been edited to Spring Y.';
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q1' } });
  assert.equal(quiet().length, 3); assert.equal(quiet()[2].content, context);
  await tick(); await session.close();
  context = 'Closed'; h.fire(1000); assert.equal(quiet().length, 3); assert.equal(h.timers.size, 0);
});

test('initial connection timeout rejects and closes an unstarted session', async () => {
  const h = harness(), waiting = h.begin(); await tick(); h.fire(60000);
  await assert.rejects(waiting, /timed out/); await tick(); assert.equal(h.peers[0].connectionState, 'closed');
});

test('missing App Check fails before making a paid request', async () => {
  const h = harness();
  await assert.rejects(h.begin({ appCheckToken: '' }), /app verification/);
  assert.equal(h.calls.filter(row => row[0] === 'fetch').length, 0);
});

test('server failures stay visible after cleanup and never expose upstream payloads', async () => {
  for (const status of [401, 403, 404, 409, 429, 503]) {
    const h = harness({ startStatus: status, answer: { error: { message: 'sk-private upstream detail' } } });
    await assert.rejects(h.begin(), error => !error.message.includes('private')); await tick();
    assert.equal(h.statuses.at(-1).phase, 'closed');
    assert.notEqual(h.statuses.at(-1).message, 'Live assistance ended.');
    assert.ok(!JSON.stringify(h.statuses).includes('sk-private'));
  }
});

// The harness fires a timer by its exact delay, so firing the idle timer IS the
// five minutes elapsing. What proves a RESET is that the pending timer has been
// replaced by a different one — a clock left running would keep its id.
const idleId = h => [...h.timers].filter(([, timer]) => timer.ms === 300000).map(([id]) => id)[0];

test('a live session has no fixed length and is never ended by a clock', async () => {
  // The ten-minute expiry timer is gone. Nothing may schedule a close from the
  // lease the server hands back: a lesson runs for as long as it is being used.
  const h = harness(), session = await h.live();
  assert.equal([...h.timers.values()].some(timer => timer.ms >= 600000), false);
  let previous = idleId(h);
  for (let round = 0; round < 40; round++) {
    h.emit({ type: 'session.input_transcript.delta', delta: 'Still explaining page two.', start_ms: round * 1000 });
    assert.notEqual(idleId(h), previous);
    previous = idleId(h);
    h.fire(45000); await tick();
  }
  assert.equal(session.closed, false);
  assert.equal(h.statuses.some(row => row.phase === 'ended'), false);
  await session.close();
});

test('five minutes with no meaningful speech stops live mode and says so', async () => {
  const h = harness(), session = await h.live();
  assert.ok(idleId(h), 'the silence clock is armed the moment the session goes live');
  h.fire(300000); await tick();
  assert.equal(session.closed, true);
  assert.match(h.statuses.find(row => row.phase === 'ended').message, /5 minutes without speech/);
  assert.equal(h.track.stopped, 0);   // the recorder keeps the microphone
  assert.ok(h.calls.some(row => row[0] === 'fetch' && row[1].action === 'stop'));
});

test('speech from either side restarts the five minutes, and noise alone does not', async () => {
  for (const type of ['session.input_transcript.delta', 'session.output_transcript.delta']) {
    const h = harness(); await h.live();
    const before = idleId(h);
    h.emit({ type, delta: 'The spring exerts the greatest force.', start_ms: 10 });
    assert.notEqual(idleId(h), before, type + ' must restart the silence clock');
    assert.equal([...h.timers.values()].filter(timer => timer.ms === 300000).length, 1);
  }
  // A transcriber emits nothing through real silence, so punctuation-only noise
  // is the one thing that would otherwise keep a dead room open indefinitely.
  const quiet = harness(), session = await quiet.live();
  const before = idleId(quiet);
  quiet.emit({ type: 'session.input_transcript.delta', delta: '. .. ,', start_ms: 10 });
  assert.equal(idleId(quiet), before);
  quiet.fire(300000); await tick();
  assert.equal(session.closed, true);
});

test('a question still being worked on is use, and never ends mid-answer', async () => {
  const reply = deferred(), h = harness({ delegate: () => reply.promise }), session = await h.live();
  const before = idleId(h);
  h.emit({ type: 'session.delegation.created', delegation: { target: 'client', id: 'q1' } }); await tick();
  assert.notEqual(idleId(h), before, 'a delegation in flight is use, whatever the transcript said');
  assert.equal(session.closed, false);
  reply.resolve('The spring exerts the greatest force.'); await tick();
  assert.equal(h.peers[0].channel.messages.filter(row => row.type === 'session.commentary.append').length, 1);
  h.fire(300000); await tick();
  assert.equal(session.closed, true);
});

test('the server lease is renewed while the tab is open, and renewal stops the moment it closes', async () => {
  const h = harness(), session = await h.live();
  const renewals = () => h.calls.filter(row => row[0] === 'fetch' && row[1].action === 'keepalive');
  assert.equal(renewals().length, 0);
  h.fire(45000); await tick();
  assert.equal(renewals().length, 1);
  assert.equal(renewals()[0][1].sessionId, 'live-recording-1');
  assert.equal(renewals()[0][2].headers.Authorization, 'Bearer teacher-id-token');
  h.fire(45000); await tick();
  assert.equal(renewals().length, 2);
  // A tab that dies stops renewing, which is what lets the sweeper end its paid
  // call. Renewing after close would hold an abandoned session open for ever.
  await session.close();
  h.fire(45000); await tick();
  assert.equal(renewals().length, 2);
  assert.equal(h.timers.size, 0);
});

test('one refused renewal is a blip rather than the end of a lesson', async () => {
  const h = harness(), session = await h.live();
  h.calls.length = 0;
  h.fire(45000); await tick(); await tick();
  assert.equal(session.closed, false);
  h.fire(45000); await tick();
  assert.equal(h.calls.filter(row => row[0] === 'fetch' && row[1].action === 'keepalive').length, 2);
  await session.close();
});

test('shares only after Live starts, then detaches video when stopped', async () => {
  const h = harness(), track = {};
  h.answer.sdp += 'm=video 9 UDP/TLS/RTP/SAVPF 102\r\na=rtpmap:102 H264/90000\r\n';
  const result = h.begin({ worksheetTrack: () => track });
  await tick();
  assert.deepEqual(h.calls.find(c => c[0] === 'transceiver'), ['transceiver','video','sendonly']);
  assert.equal(h.calls.some(c => c[0] === 'videoTrack'), false);
  h.emit({ type: 'session.started' });
  const session = await result;
  assert.equal(h.calls.find(c => c[0] === 'videoTrack')[1], track);
  await session.close();
  assert.equal(h.calls.filter(c => c[0] === 'videoTrack').at(-1)[1], null);
});

test('no H.264 avoids session creation and declined video closes without capture', async () => {
  const missing = harness();
  await assert.rejects(missing.begin({ worksheetTrack: () => assert.fail() }), /H.264/);
  assert.equal(missing.calls.some(c => c[0] === 'fetch'), false);
  const declined = harness({ direction: 'inactive' });
  declined.answer.sdp += 'm=video 9 UDP/TLS/RTP/SAVPF 102\r\na=rtpmap:102 H264/90000\r\n';
  await assert.rejects(declined.live({ worksheetTrack: () => assert.fail() }), /declined/);
  assert.ok(declined.calls.some(c => c[0] === 'fetch' && c[1].action === 'stop'));
});
