// 🔎 v1.266.3: why LiveKit refused a live class connection, in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ctx = { window: {}, console };
ctx.self = ctx.window; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8'), ctx);
const pure = (ctx.window.LiveClass || ctx.LiveClass).pure;

test('validateUrl turns the wss project URL into the validate door', () => {
  assert.equal(pure.validateUrl('wss://x.livekit.cloud/', 'a b'), 'https://x.livekit.cloud/rtc/validate?access_token=a%20b');
  assert.equal(pure.validateUrl('javascript:x', 't'), '');
  assert.equal(pure.validateUrl('wss://x', ''), '');
});
test('livekitWhy names quota, keys, outage, unreachable and the rest', () => {
  assert.match(pure.livekitWhy(200, 'participant minutes quota exceeded'), /minutes are used up/);
  assert.match(pure.livekitWhy(429, ''), /minutes are used up/);
  assert.match(pure.livekitWhy(401, 'invalid token'), /refused the class keys/);
  assert.match(pure.livekitWhy(503, ''), /having trouble/);
  assert.match(pure.livekitWhy(0, ''), /cannot reach LiveKit/);
  assert.match(pure.livekitWhy(200, 'success'), /phone hotspot/);
});
test('the server probe words', async () => {
  const core = require('../functions/live-class-core.js');
  assert.match(core.probeWords({ validate: 200, socket: 'open' }), /blocking/);
  assert.match(core.probeWords({ validate: 200, validateSaid: 'quota exceeded', socket: 'closed' }), /used up/);
  assert.match(core.probeWords({ keys: 'keys_refused', validate: 401 }), /refused the saved keys/);
  assert.match(core.probeWords({ keys: 'ok', validate: 200, socket: 'closed', socketSaid: 'code 1006' }), /for everyone/);
  const fetchImpl = async (u) => ({ ok: true, status: /validate/.test(u) ? 200 : 200, text: async () => (/validate/.test(u) ? 'success' : '{}') });
  class WS { constructor() { setTimeout(() => this.onopen && this.onopen(), 5); } close() {} }
  const p = await core.probeLiveKit(fetchImpl, { url: 'wss://x.livekit.cloud', apiKey: 'k', apiSecret: 's'.repeat(32) }, Date.now(), WS);
  assert.equal(p.keys, 'ok'); assert.equal(p.validate, 200); assert.equal(p.socket, 'open'); assert.match(p.words, /blocking/);
});
