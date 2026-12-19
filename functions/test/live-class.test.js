'use strict';
// 🎥 The live class's token and switch service. A fake Firestore and a fake
// LiveKit server API stand in, so every rule can be watched: who may open the
// class, what a student's token lets them do, that the secret is never
// stored or returned in the clear, and that a removed student stays out.
const test = require('node:test'), assert = require('node:assert/strict');
const lc = require('../live-class');
const { APP_ID, TEACHER_EMAIL } = require('../live-service');

const MASTER = 'master-secret-from-secret-manager-0123456789';
const SECRET = 'LiveKitApiSecretValue0123456789abcdef';
const teacherUser = { uid: 'teacher', email: TEACHER_EMAIL, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
const studentUser = { uid: 'kid1', email: 'kid@example.com', name: 'Google Name', email_verified: true, firebase: { sign_in_provider: 'google.com' } };

const ROSTER = {
  'officeFamilies/famA': { status: 'active', email: 'tan@example.com', students: [
    { id: 'sA1', name: 'Amy Tan', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2', mode: 'Online' }] },
    { id: 'sA2', name: 'Ben Tan', level: 'P3', status: 'left', classes: [{ slotId: 'WED-2' }] }
  ] },
  'officeFamilies/famB': { status: 'active', students: [
    { id: 'sB1', name: 'Ethan Lim', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2' }] }
  ] },
  'officeFamilies/famC': { status: 'active', students: [
    { id: 'sC1', name: 'Ethan Lim', level: 'P6', status: 'active', classes: [{ slotId: 'FRI-2' }] },
    { id: 'sC2', name: 'Zoe Ng', level: 'P6', status: 'active', classes: [{ slotId: 'FRI-2' }, { custom: true, label: 'Holiday camp' }] }
  ] },
  'officeFamilies/famD': { status: 'withdrawn', lastMonth: '2020-01', students: [
    { id: 'sD1', name: 'Gone Away', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2' }] }
  ] },
  'officeFamilies/famE': { status: 'paused', pauseFrom: '2020-01', students: [
    { id: 'sE1', name: 'On Pause', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2' }] }
  ] },
  'schedule_config/main': { slots: { 'WED-2': { level: 'P5', subject: 'Science' }, 'FRI-2': { level: 'P6', subject: 'Science' } } }
};
const SLOT = 'WED-2';
// Wednesday 13 January 2027, 4:55pm in Singapore: five minutes before WED-2.
const WED_1655 = Date.UTC(2027, 0, 13, 8, 55);
function fakeDb(initial = ROSTER) {
  const store = new Map(Object.entries(initial));
  const writes = [];
  function ref(path) {
    return {
      path,
      async get() { const d = store.get(path); return { exists: d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))) }; },
      async set(v, opts) {
        writes.push([path, v]);
        const next = JSON.parse(JSON.stringify(v));
        // { merge: true } merges maps the way Firestore does (deeply).
        const merge = (a, b) => { for (const k of Object.keys(b)) { a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? merge(a[k], b[k]) : b[k]; } return a; };
        store.set(path, opts && opts.merge && store.has(path) ? merge(JSON.parse(JSON.stringify(store.get(path))), next) : next);
      },
      collection(name) { return coll(path + '/' + name); }
    };
  }
  function coll(path) {
    return {
      doc: id => ref(path + '/' + id),
      async get() {
        const docs = [...store.entries()].filter(([k]) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/'))
          .map(([k, v]) => ({ id: k.slice(path.length + 1), data: () => JSON.parse(JSON.stringify(v)) }));
        return { forEach: fn => docs.forEach(fn), size: docs.length };
      }
    };
  }
  return { store, writes, collection: coll };
}

function fakeLiveKit() {
  const calls = [];
  let participants = [];
  let refuse = 0;
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    const auth = init.headers.Authorization.replace(/^Bearer /, '');
    const claims = lc.readAccessToken(auth, SECRET);
    calls.push({ url, method, body: JSON.parse(init.body), claims });
    if (refuse) return { ok: false, status: refuse, text: async () => JSON.stringify({ code: 'unauthenticated', msg: 'invalid token' }) };
    if (!claims) return { ok: false, status: 401, text: async () => '{"code":"unauthenticated"}' };
    if (method === 'ListParticipants') return { ok: true, status: 200, text: async () => JSON.stringify({ participants }) };
    return { ok: true, status: 200, text: async () => '{}' };
  };
  return { calls, fetchImpl, setParticipants: p => { participants = p; }, refuse: s => { refuse = s; } };
}

function harness({ db = fakeDb(), user = teacherUser, appId = APP_ID, lk = fakeLiveKit(), clock = { t: WED_1655 } } = {}) {
  const reports = [];
  const minted = [];
  const current = { user };
  const service = lc.createLiveClassService({
    auth: { async verifyIdToken() { if (current.user instanceof Error) throw current.user; return current.user; },
      async getUserByEmail() { return { uid: 'teacher', emailVerified: true }; },
      async createCustomToken(uid, claims) { minted.push({ uid, claims }); return 'custom.' + uid + '.' + JSON.stringify(claims); } },
    appCheck: { async verifyToken() { return { appId }; } },
    db, master: () => MASTER, fetchImpl: lk.fetchImpl, now: () => clock.t, report: c => reports.push(c)
  });
  async function call(body, opts = {}) {
    if (opts.as) current.user = opts.as;
    const headers = { origin: 'https://polymathlc.github.io', authorization: 'Bearer x', 'x-firebase-appcheck': 'ac', 'content-type': 'application/json', ...opts.headers };
    const req = { body, method: opts.method || 'POST', rawBody: Buffer.from(JSON.stringify(body || {})), get: n => headers[n.toLowerCase()] };
    const res = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; return this; }, status(n) { this.statusCode = n; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
    await service.handler(req, res);
    return res;
  }
  return { call, db, lk, clock, reports, current, minted };
}

const KEYS = { action: 'configure', url: 'wss://polymath-abc.livekit.cloud', apiKey: 'APIabc123XYZ', apiSecret: SECRET };

test('URLs: LiveKit Cloud and local servers only, cleaned to one form', () => {
  assert.equal(lc.cleanUrl('wss://polymath-abc.livekit.cloud'), 'wss://polymath-abc.livekit.cloud');
  assert.equal(lc.cleanUrl(' wss://polymath-abc.livekit.cloud/ '), 'wss://polymath-abc.livekit.cloud');
  assert.equal(lc.cleanUrl('https://polymath-abc.livekit.cloud'), 'wss://polymath-abc.livekit.cloud');
  assert.equal(lc.cleanUrl('ws://localhost:7880'), 'ws://localhost:7880');
  assert.equal(lc.cleanUrl('http://127.0.0.1:7880'), 'ws://127.0.0.1:7880');
  assert.equal(lc.cleanUrl('ws://evil.example.com'), '', 'plain ws only on this machine');
  assert.equal(lc.cleanUrl('wss://user:pw@x.livekit.cloud'), '');
  assert.equal(lc.cleanUrl('wss://x.livekit.cloud?token=1'), '');
  assert.equal(lc.cleanUrl('javascript:alert(1)'), '');
  assert.equal(lc.cleanUrl(''), '');
  assert.equal(lc.httpBase('wss://a.livekit.cloud'), 'https://a.livekit.cloud');
  assert.equal(lc.httpBase('ws://localhost:7880'), 'http://localhost:7880');
});

test('keys, secrets, names and identities are cleaned', () => {
  assert.equal(lc.cleanKey('APIabc123'), 'APIabc123');
  assert.equal(lc.cleanKey('API abc'), '');
  assert.equal(lc.cleanSecret('short'), '');
  assert.equal(lc.cleanSecret(SECRET), SECRET);
  assert.equal(lc.cleanSecret('has space in the middle of it'), '');
  assert.equal(lc.maskKey('APIabc123XYZ'), 'API•••XYZ');
  assert.equal(lc.cleanName('  Amy\n\tTan  ', 'x'), 'Amy Tan');
  assert.equal(lc.cleanName('', 'Student'), 'Student');
  assert.equal(lc.cleanName('x'.repeat(200)).length, lc.LIVE_CLASS_LIMITS.nameMax);
  assert.equal(lc.cleanIdentity('r:abc_1-2'), 'r:abc_1-2');
  assert.equal(lc.cleanIdentity('g:x'), 'g:x');
  assert.equal(lc.cleanIdentity('s:abc'), '');
  assert.equal(lc.cleanIdentity('x:abc'), '');
  assert.equal(lc.cleanIdentity('s:a b'), '');
});

test('access tokens are HS256 JWTs LiveKit can read', () => {
  const tok = lc.signAccessToken({ apiKey: 'K', apiSecret: SECRET, identity: 's:u', name: 'Amy', ttlSeconds: 3600, now: 1000_000, video: lc.grantsFor('student', 'r1'), attributes: { role: 'student' } });
  const parts = tok.split('.');
  assert.equal(parts.length, 3);
  assert.deepEqual(JSON.parse(lc.b64urlDecode(parts[0])), { alg: 'HS256', typ: 'JWT' });
  const claims = lc.readAccessToken(tok, SECRET);
  assert.equal(claims.iss, 'K');
  assert.equal(claims.sub, 's:u');
  assert.equal(claims.name, 'Amy');
  assert.equal(claims.exp - claims.nbf, 3600 + 10);
  assert.equal(claims.video.room, 'r1');
  assert.equal(lc.readAccessToken(tok, 'wrong-secret-wrong-secret'), null, 'a wrong secret does not verify');
});

test('grants: a student can never share a screen or administer the room', () => {
  const s = lc.grantsFor('student', 'r');
  assert.deepEqual(s.canPublishSources, ['camera', 'microphone']);
  assert.equal(s.roomAdmin, undefined);
  assert.equal(s.canUpdateOwnMetadata, false);
  assert.equal(s.canPublishData, true);
  const t = lc.grantsFor('teacher', 'r');
  assert.equal(t.roomAdmin, true);
  assert.equal(t.canPublishSources, undefined, 'the teacher may share a screen');
});

test('the secret at rest is sealed, and opens only with the same master', () => {
  const sealed = lc.sealSecret(SECRET, MASTER);
  assert.ok(!JSON.stringify(sealed).includes(SECRET));
  assert.equal(lc.openSecret(sealed, MASTER), SECRET);
  assert.equal(lc.openSecret(sealed, MASTER + 'x'), '', 'a rotated master cannot read it');
  const tampered = { ...sealed, data: Buffer.from('nope').toString('base64') };
  assert.equal(lc.openSecret(tampered, MASTER), '');
  assert.throws(() => lc.sealSecret(SECRET, ''), /not ready/);
});

test('epochs only ever move forward', () => {
  assert.equal(lc.nextEpoch(0, 500), 500);
  assert.equal(lc.nextEpoch(900, 500), 901);
  assert.equal(lc.roomFor(5), 'polymath-class-5');
});

test('requests: origin, method, JSON and known actions only', async () => {
  const h = harness();
  assert.equal((await h.call({ action: 'status' }, { headers: { origin: 'https://evil.example' } })).statusCode, 403);
  assert.equal((await h.call(null, { method: 'OPTIONS' })).statusCode, 204);
  assert.equal((await h.call({ action: 'status' }, { method: 'GET' })).statusCode, 405);
  assert.equal((await h.call({ action: 'status' }, { headers: { 'content-type': 'text/plain' } })).statusCode, 415);
  assert.equal((await h.call({ action: 'hack' })).statusCode, 400);
  assert.equal((await h.call({ action: 'status' }, { headers: { authorization: '' } })).statusCode, 401);
});

const anonUser = { uid: 'anon1', firebase: { sign_in_provider: 'anonymous' } };
test('A failed App Check no longer blocks the class (v1.266.0); a device with no Google account is a student', async () => {
  const h1 = harness({ appId: 'other' });
  assert.equal((await h1.call({ action: 'status' })).statusCode, 200);
  const h2 = harness({ user: anonUser });
  const st = await h2.call({ action: 'status' });
  assert.equal(st.statusCode, 200);
  assert.equal(st.body.role, 'student');
  const h3 = harness({ user: { ...teacherUser, firebase: { sign_in_provider: 'anonymous' } } });
  assert.equal((await h3.call({ action: 'open' })).body.error.code, 'teacher_only');
});

test('roster lists: this slot first in full names, make-up grouped by slot, duplicates told apart', () => {
  const fams = Object.entries(ROSTER).filter(([k]) => k.startsWith('officeFamilies/')).map(([k, v]) => ({ ...v, id: k.split('/')[1] }));
  const students = lc.enrolledStudents(fams, '2026-11');
  assert.deepEqual(students.map(s => s.id).sort(), ['famA_sA1', 'famB_sB1', 'famC_sC1', 'famC_sC2'], 'withdrawn, paused and left are not offered');
  const sched = ROSTER['schedule_config/main'];
  const l = lc.rosterLists(students, SLOT, sched);
  assert.deepEqual(l.students.map(s => s.label), ['Amy Tan', 'Ethan Lim (P5)']);
  assert.equal(l.others.length, 1);
  assert.equal(l.others[0].slot, 'FRI-2');
  assert.equal(l.others[0].label, 'Fri 5:00pm · P6 Science');
  assert.deepEqual(l.others[0].students.map(s => s.label), ['Ethan Lim (P6)', 'Zoe Ng']);
  assert.ok(!JSON.stringify(l).includes('tan@example.com'), 'a parent address never leaves the server');
  assert.deepEqual(lc.slotChoices(students, sched), [{ slot: 'WED-2', label: 'Wed 5:00pm · P5 Science', count: 2 }, { slot: 'FRI-2', label: 'Fri 5:00pm · P6 Science', count: 2 }]);
  assert.equal(lc.familyState({ status: 'withdrawn', lastMonth: '2026-12' }, '2026-11'), 'active', 'withdrawing at the end of next month still attends');
  assert.equal(lc.familyState({ status: 'paused', pauseFrom: '2026-12' }, '2026-11'), 'active');
  assert.equal(lc.rosterKey('fam_1', 's2'), '', 'an id holding the separator is refused');
  assert.deepEqual(lc.splitRosterKey('famA_sA1'), { familyId: 'famA', studentId: 'sA1' });
});

test('only the teacher may set up, open, close, mute or remove', async () => {
  const h = harness({ user: studentUser });
  for (const action of ['config', 'configure', 'forget', 'open', 'close', 'mute', 'remove', 'readmit']) {
    const res = await h.call({ ...KEYS, action });
    assert.equal(res.statusCode, 403, action);
    assert.equal(res.body.error.code, 'teacher_only');
  }
  assert.equal(h.db.writes.length, 0);
});

test('configure: the keys are checked with LiveKit, then stored sealed', async () => {
  const h = harness();
  const res = await h.call(KEYS);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.apiKey, 'API•••XYZ');
  assert.ok(!JSON.stringify(res.body).includes(SECRET), 'the secret never comes back');
  assert.equal(h.lk.calls[0].method, 'ListRooms');
  assert.equal(h.lk.calls[0].url, 'https://polymath-abc.livekit.cloud/twirp/livekit.RoomService/ListRooms');
  const stored = h.db.store.get('ansKeyLiveClassConfig/livekit');
  assert.equal(stored.url, KEYS.url);
  assert.ok(!JSON.stringify(stored).includes(SECRET), 'the secret is never stored in the clear');
  const cfg = await h.call({ action: 'config' });
  assert.equal(cfg.body.configured, true);
  assert.equal(cfg.body.readable, true);
});

test('configure: refused keys never replace working ones', async () => {
  const h = harness();
  await h.call(KEYS);
  const before = JSON.stringify(h.db.store.get('ansKeyLiveClassConfig/livekit'));
  h.lk.refuse(401);
  const res = await h.call({ ...KEYS, apiKey: 'APIother999' });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, 'keys_refused');
  assert.equal(JSON.stringify(h.db.store.get('ansKeyLiveClassConfig/livekit')), before);
});

test('configure: bad fields are refused in words', async () => {
  const h = harness();
  assert.equal((await h.call({ ...KEYS, url: 'http://example.com' })).body.error.code, 'bad_url');
  assert.equal((await h.call({ ...KEYS, apiKey: 'a b' })).body.error.code, 'bad_key');
  assert.equal((await h.call({ ...KEYS, apiSecret: 'x' })).body.error.code, 'bad_secret');
});

test('a student cannot join before the class opens', async () => {
  const h = harness();
  await h.call(KEYS);
  assert.equal((await h.call({ action: 'roster' }, { as: studentUser })).body.error.code, 'class_closed');
  const res = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'class_closed');
});

test('open → student token → close', async () => {
  const db = fakeDb(ROSTER);
  const h = harness({ db });
  await h.call(KEYS);
  const opened = await h.call({ action: 'open', slot: SLOT });
  assert.equal(opened.body.slot, SLOT);
  assert.equal(opened.statusCode, 200);
  assert.equal(opened.body.open, true);
  assert.match(opened.body.room, /^polymath-class-\d+$/);
  const tclaims = lc.readAccessToken(opened.body.token, SECRET);
  assert.equal(tclaims.sub, 't:teacher');
  assert.equal(tclaims.video.roomAdmin, true);
  assert.equal(db.store.get('liveClassRooms/main').open, true, 'the mirror lights the badge');

  const roster = await h.call({ action: 'roster' }, { as: studentUser });
  assert.equal(roster.body.students.length, 2);
  assert.equal(roster.body.slotLabel, 'Wed 5:00pm · P5 Science');
  const slots = await h.call({ action: 'slots' }, { as: teacherUser });
  assert.equal(slots.body.slots[0].slot, 'WED-2');
  h.current.user = studentUser;
  assert.equal((await h.call({ action: 'token' }, { as: studentUser })).body.error.code, 'pick_required', 'no token without a confirmed name');
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.identity, 'r:famA_sA1');
  assert.equal(tok.body.name, 'Amy Tan', 'the roster name, not the Google name');
  assert.equal(tok.body.rosterId, 'famA_sA1');
  const claims = lc.readAccessToken(tok.body.token, SECRET);
  assert.equal(claims.sub, 'r:famA_sA1');
  assert.equal(claims.video.room, opened.body.room);
  assert.equal(claims.video.roomAdmin, undefined);
  assert.deepEqual(claims.attributes, { role: 'student', kind: 'roster', uid: 'kid1', rosterId: 'famA_sA1', level: 'P5', home: 'Wed 5:00pm · P5 Science' });

  const st = await h.call({ action: 'status' }, { as: studentUser });
  assert.equal(st.body.open, true);
  assert.equal(st.body.slot, SLOT);
  assert.equal(st.body.configured, undefined, 'a student is not told about the keys');

  h.clock.t += 60000;
  const closed = await h.call({ action: 'close' }, { as: teacherUser });
  assert.equal(closed.body.open, false);
  assert.ok(h.lk.calls.some(c => c.method === 'DeleteRoom' && c.body.room === opened.body.room));
  assert.equal(db.store.get('liveClassRooms/main').open, false);
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser })).body.error.code, 'class_closed');
});

test('make-up and trial picks', async () => {
  const h = harness({ user: teacherUser });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famC_sC2' } }, { as: anonUser })).body.error.code, 'wrong_list');
  const mk = await h.call({ action: 'token', pick: { kind: 'makeup', id: 'famC_sC2' } }, { as: anonUser });
  assert.equal(mk.statusCode, 200);
  assert.equal(mk.body.kind, 'makeup');
  assert.equal(lc.readAccessToken(mk.body.token, SECRET).attributes.home, 'Fri 5:00pm · P6 Science');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famD_sD1' } }, { as: anonUser })).body.error.code, 'not_on_roster');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trial', name: ' ' } }, { as: anonUser })).body.error.code, 'name_required');
  const tr = await h.call({ action: 'token', pick: { kind: 'trial', name: 'Bella  Koh' } }, { as: anonUser });
  assert.equal(tr.body.identity, 'g:anon1');
  assert.equal(tr.body.name, 'Bella Koh');
  assert.equal(tr.body.rosterId, '');
});

test('🪪 the live name is the account\'s own student name, and the child may type another', async () => {
  const db = fakeDb({ ...ROSTER, 'studentProfiles/kid1': { name: 'Javen Ong', level: 'P5' }, 'studentProfiles/kid2': { name: 'Amy Tan', level: 'P5' } });
  const h = harness({ db });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  // The box starts with the account's own name (the Ans Key profile, not Google's).
  const roster = await h.call({ action: 'roster' }, { as: studentUser });
  assert.equal(roster.body.account, 'Javen Ong');
  // An account with no roster link joins under its own name, as itself.
  const own = await h.call({ action: 'token', pick: { kind: 'account' } }, { as: studentUser });
  assert.equal(own.statusCode, 200);
  assert.equal(own.body.name, 'Javen Ong');
  assert.equal(own.body.identity, 'g:kid1');
  // A name typed in the box wins.
  const typed = await h.call({ action: 'token', pick: { kind: 'account', name: '  Javen  ' } }, { as: studentUser });
  assert.equal(typed.body.name, 'Javen');
  assert.equal(typed.body.identity, 'g:kid1');
  // A roster id sent with an account pick is never used: the account decides.
  const sneaky = await h.call({ action: 'token', pick: { kind: 'account', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(sneaky.body.identity, 'g:kid1');
  // An account whose own name is exactly one enrolled child is that child.
  const amy = { ...studentUser, uid: 'kid2', name: 'Someone Else' };
  const linked = await h.call({ action: 'token', pick: { kind: 'account' } }, { as: amy });
  assert.equal(linked.body.identity, 'r:famA_sA1');
  assert.equal(linked.body.kind, 'roster');
  assert.equal(linked.body.name, 'Amy Tan');
  // 🔎 v1.262.0: the class list starts on the account's own child (its link), never a guess.
  const amyRoster = await h.call({ action: 'roster' }, { as: amy });
  assert.equal(amyRoster.body.accountId, 'famA_sA1');
  assert.ok(Array.isArray(amyRoster.body.students) && amyRoster.body.students.some(x => x.id === 'famA_sA1'), 'the class list is sent to tap');
  assert.equal(roster.body.accountId, '', 'an account with no link has no child chosen for it');
  assert.equal((await h.call({ action: 'roster' }, { as: anonUser })).body.accountId, '');
  const nick = await h.call({ action: 'token', pick: { kind: 'account', name: 'Amy' } }, { as: amy });
  assert.equal(nick.body.identity, 'r:famA_sA1', 'a typed name changes the name, never who it is');
  assert.equal(nick.body.name, 'Amy');
  // No profile: the Google name. No account name at all: a name must be typed.
  const noProfile = { ...studentUser, uid: 'kid3', name: 'Google Kid' };
  assert.equal((await h.call({ action: 'token', pick: { kind: 'account' } }, { as: noProfile })).body.name, 'Google Kid');
  assert.equal((await h.call({ action: 'roster' }, { as: anonUser })).body.account, '');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'account' } }, { as: anonUser })).body.error.code, 'name_required');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'account', name: 'x' } }, { as: anonUser })).body.error.code, 'name_required');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'account', name: 'Bella Koh' } }, { as: anonUser })).body.name, 'Bella Koh');
  // A pick of ANOTHER child (a link or PIN left on a shared device) shows that
  // child's own name, never this account's: the name always matches who it is.
  const viaRoster = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famB_sB1' } }, { as: studentUser });
  assert.equal(viaRoster.body.identity, 'r:famB_sB1');
  assert.notEqual(viaRoster.body.name, 'Javen Ong');
  // The account's own child picked from a link shows the account's name.
  const ownPick = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: { ...amy, officeId: 'famA_sA1' } });
  assert.equal(ownPick.body.name, 'Amy Tan');
});

test('a name already in the class on another device is asked about first', async () => {
  const h = harness({ user: teacherUser });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  h.lk.setParticipants([{ identity: 'r:famA_sA1', attributes: { uid: 'someone-else' }, tracks: [] }]);
  const res = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'already_in');
  assert.match(res.body.error.message, /Amy Tan is already in the class/);
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' }, takeover: true }, { as: anonUser })).statusCode, 200);
  h.lk.setParticipants([{ identity: 'r:famA_sA1', attributes: { uid: 'anon1' }, tracks: [] }]);
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser })).statusCode, 200);
});

test('opening again keeps the same room; fresh starts a new one', async () => {
  const h = harness();
  await h.call(KEYS);
  const a = await h.call({ action: 'open' });
  h.clock.t += 5000;
  const b = await h.call({ action: 'open' });
  assert.equal(b.body.room, a.body.room, 'a reloaded teacher lands in the same lesson');
  const c = await h.call({ action: 'open', fresh: true });
  assert.notEqual(c.body.room, a.body.room);
  assert.ok(c.body.epoch > a.body.epoch);
});

test('a removed student stays out until let back in', async () => {
  const h = harness();
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  const pick = { kind: 'roster', id: 'famA_sA1' };
  const rm = await h.call({ action: 'remove', identity: 'r:famA_sA1' });
  assert.equal(rm.statusCode, 200);
  assert.ok(h.lk.calls.some(c => c.method === 'RemoveParticipant' && c.body.identity === 'r:famA_sA1'));
  assert.equal((await h.call({ action: 'token', pick }, { as: studentUser })).body.error.code, 'removed');
  await h.call({ action: 'readmit', identity: 'r:famA_sA1' }, { as: teacherUser });
  assert.equal((await h.call({ action: 'token', pick }, { as: studentUser })).statusCode, 200);
  await h.call({ action: 'remove', identity: 'r:famA_sA1' }, { as: teacherUser });
  await h.call({ action: 'open', fresh: true, slot: SLOT });
  assert.equal((await h.call({ action: 'token', pick }, { as: studentUser })).statusCode, 200);
});

test('the teacher can never be removed', async () => {
  const h = harness();
  await h.call(KEYS);
  await h.call({ action: 'open' });
  assert.equal((await h.call({ action: 'remove', identity: 't:teacher' })).statusCode, 400);
});

test('mute all: every student microphone, never the teacher', async () => {
  const h = harness();
  await h.call(KEYS);
  await h.call({ action: 'open' });
  h.lk.setParticipants([
    { identity: 't:teacher', tracks: [{ sid: 'TR_t', source: 'MICROPHONE' }] },
    { identity: 'r:a', tracks: [{ sid: 'TR_a', source: 'MICROPHONE' }, { sid: 'TR_ac', source: 'CAMERA' }] },
    { identity: 'g:b', tracks: [{ sid: 'TR_b', source: 2 }] },
    { identity: 'r:c', tracks: [{ sid: 'TR_c', source: 'MICROPHONE', muted: true }] }
  ]);
  const res = await h.call({ action: 'mute', all: true });
  assert.equal(res.body.muted, 2);
  const muted = h.lk.calls.filter(c => c.method === 'MutePublishedTrack').map(c => c.body.track_sid).sort();
  assert.deepEqual(muted, ['TR_a', 'TR_b']);
  const one = await h.call({ action: 'mute', identity: 'r:a', source: 'camera' });
  assert.equal(one.body.muted, 1);
});

test('keys sealed under another master say so instead of failing mutely', async () => {
  const db = fakeDb();
  const h = harness({ db });
  await h.call(KEYS);
  const sealed = db.store.get('ansKeyLiveClassConfig/livekit');
  sealed.secret = lc.sealSecret(SECRET, 'a-different-master-secret-xyz');
  db.store.set('ansKeyLiveClassConfig/livekit', sealed);
  const res = await h.call({ action: 'open' });
  assert.equal(res.body.error.code, 'keys_unreadable');
  assert.equal((await h.call({ action: 'config' })).body.readable, false);
});

test('a failed mirror write never refuses the class', async () => {
  const db = fakeDb();
  const real = db.collection;
  db.collection = name => name === 'liveClassRooms' ? { doc: () => ({ async set() { throw new Error('denied'); }, async get() { return { exists: false }; } }) } : real(name);
  const h = harness({ db });
  await h.call(KEYS);
  const res = await h.call({ action: 'open' });
  assert.equal(res.statusCode, 200);
  assert.ok(h.reports.includes('live_class_mirror_failed'));
});

test('🚪 the lesson-time gate: Singapore time, early minutes, other days', () => {
  const c = lc.sgClock(WED_1655);
  assert.equal(c.code, 'WED');
  assert.equal(c.minutes, 16 * 60 + 55);
  assert.deepEqual(lc.slotTimes('SAT-2'), { code: 'SAT', dayName: 'Saturday', start: 660, end: 765, startLabel: '11:00am', endLabel: '12:45pm' });
  assert.equal(lc.clockLabel(16 * 60 + 50), '4:50pm');
  assert.equal(lc.clockLabel(9 * 60), '9:00am');
  assert.equal(lc.joinGate('WED-2', WED_1655, 10).open, true, 'inside the ten minutes');
  // 🛋 v1.239.0: always at least an hour early, whatever the saved setting.
  assert.equal(lc.joinGate('WED-2', WED_1655, 4).open, true, 'a saved 4 minutes is lifted to an hour');
  assert.equal(lc.earlyOf(4), lc.JOIN_EARLY_MIN);
  assert.equal(lc.earlyOf(90), 90);
  const early = lc.joinGate('WED-2', Date.UTC(2027, 0, 13, 7, 30), 4);
  assert.equal(early.open, false);
  assert.equal(early.reason, 'early');
  assert.equal(early.startsAt, Date.UTC(2027, 0, 13, 9, 0));
  assert.equal(early.opensAt, Date.UTC(2027, 0, 13, 8, 0));
  assert.match(early.message, /starts at 5:00pm\. You can join from 4:00pm/);
  assert.equal(lc.joinGate('WED-2', Date.UTC(2027, 0, 13, 13, 30), 10).open, true, 'a lesson running over is still open');
  const fri = lc.joinGate('FRI-2', WED_1655, 10);
  assert.equal(fri.reason, 'other_day');
  assert.equal(fri.startsAt, Date.UTC(2027, 0, 15, 9, 0));
  assert.match(fri.message, /Friday at 5:00pm/);
  assert.equal(lc.joinGate('FRI-2', WED_1655, 10, true).open, true, 'the teacher let them in');
  assert.equal(lc.joinGate('', WED_1655, 10).open, true, 'no slot, no gate');
  assert.equal(lc.cleanEarly(-5), 0);
  assert.equal(lc.cleanEarly(999), lc.EARLY_MAX);
  assert.equal(lc.cleanEarly('x'), lc.EARLY_DEFAULT);
  assert.deepEqual(lc.cleanSettings(null), { earlyMin: 60, absentMode: 'auto', absentAfter: 10, catchUp: true, guestOn: true });
  const later = lc.laterLessonToday({ slots: ['WED-3', 'SAT-1'] }, 'WED-2', WED_1655, 10, {});
  assert.equal(later.slot, 'WED-3');
  assert.match(later.message, /starts at 7:00pm/);
  assert.equal(lc.laterLessonToday({ slots: ['WED-1', 'SAT-1'] }, 'WED-2', WED_1655, 10, {}), null, 'an earlier lesson today is no reason to wait');
});

test('🚪 a student waits for the lesson time; the teacher can let them in', async () => {
  const clock = { t: Date.UTC(2027, 0, 13, 7, 30) };   // 3:30pm Wednesday
  const db = fakeDb(ROSTER);
  const h = harness({ db, clock });
  await h.call(KEYS);
  const opened = await h.call({ action: 'open', slot: SLOT });
  assert.equal(opened.body.gate.open, false, 'the teacher sees the door is still shut');
  const roster = await h.call({ action: 'roster' }, { as: anonUser });
  assert.equal(roster.statusCode, 200);
  assert.equal(roster.body.gate.open, false);
  assert.equal(roster.body.students.length, 0, 'no names before the lesson time');
  assert.equal(roster.body.gate.opensAt, Date.UTC(2027, 0, 13, 8, 0), 'an hour before the lesson');
  const st = await h.call({ action: 'status' }, { as: anonUser });
  assert.equal(st.body.gate.open, false);
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser });
  assert.equal(tok.statusCode, 403);
  assert.equal(tok.body.error.code, 'not_yet');
  assert.match(tok.body.error.message, /4:00pm/);
  // The teacher changes how early students may come in (never under an hour).
  assert.equal((await h.call({ action: 'settings', earlyMin: 90 }, { as: anonUser })).body.error.code, 'teacher_only');
  const set = await h.call({ action: 'settings', earlyMin: 90 }, { as: teacherUser });
  assert.equal(set.body.settings.earlyMin, 90);
  assert.equal(set.body.gate.open, true);
  assert.equal((await h.call({ action: 'status' }, { as: teacherUser })).body.settings.earlyMin, 90, 'kept for the next class');
  await h.call({ action: 'settings', earlyMin: 10 }, { as: teacherUser });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser })).body.error.code, 'not_yet');
  // Let them in now.
  assert.equal((await h.call({ action: 'letin', on: true }, { as: anonUser })).body.error.code, 'teacher_only');
  const li = await h.call({ action: 'letin', on: true }, { as: teacherUser });
  assert.equal(li.body.letIn, true);
  assert.equal(db.store.get('liveClassRooms/main').letIn, true, 'the mirror tells waiting students to look again');
  const ok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser });
  assert.equal(ok.statusCode, 200);
  // A new class starts with the door shut again.
  await h.call({ action: 'open', slot: SLOT, fresh: true }, { as: teacherUser });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser })).body.error.code, 'not_yet');
});

test('🚪 a make-up pick whose own lesson is later today is told to wait for it', async () => {
  const roster = JSON.parse(JSON.stringify(ROSTER));
  roster['officeFamilies/famC'].students[1].classes = [{ slotId: 'WED-3' }];
  const db = fakeDb(roster);
  const h = harness({ db });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  const mk = await h.call({ action: 'token', pick: { kind: 'makeup', id: 'famC_sC2' } }, { as: anonUser });
  assert.equal(mk.statusCode, 403);
  assert.equal(mk.body.error.code, 'not_yet');
  assert.match(mk.body.error.message, /Your lesson today .* starts at 7:00pm/);
  const other = await h.call({ action: 'token', pick: { kind: 'makeup', id: 'famC_sC1' } }, { as: anonUser });
  assert.equal(other.statusCode, 200, 'a Friday child may make up on Wednesday');
  await h.call({ action: 'letin', on: true }, { as: teacherUser });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'makeup', id: 'famC_sC2' } }, { as: anonUser })).statusCode, 200, 'the teacher can still let them in');
});

/* ---------- 🔗 personal links and PINs (v1.210.0) ---------- */

test('🔗 a link code is checked, not trusted: MAC, generation and shape', () => {
  const code = lc.passCode('famA_sA1', 0, MASTER);
  assert.match(code, /^famA_sA1\.0\.[A-Za-z0-9_-]{16}$/);
  assert.equal(lc.checkPass(code, {}, MASTER), 'famA_sA1', 'generation 0 needs no entry yet');
  assert.equal(lc.checkPass(code, { famA_sA1: { gen: 0 } }, MASTER), 'famA_sA1');
  assert.equal(lc.checkPass(code, { famA_sA1: { gen: 1 } }, MASTER), null, 'a replaced link stops working');
  assert.equal(lc.checkPass(code, {}, 'another-master-secret-0123456789'), null, 'another server cannot make one');
  const forged = code.replace(/\.[^.]+$/, '.' + 'A'.repeat(16));
  assert.equal(lc.checkPass(forged, {}, MASTER), null);
  assert.equal(lc.checkPass('famB_sB1' + code.slice(8), {}, MASTER), null, 'a MAC is for one child only');
  assert.equal(lc.checkPass('', {}, MASTER), null);
  assert.equal(lc.checkPass('famA_sA1.0', {}, MASTER), null);
  assert.equal(lc.checkPass('<script>.0.' + 'a'.repeat(16), {}, MASTER), null);
  assert.equal(lc.passCode('not a key', 0, MASTER), '');
});

test('🔗 PINs: four digits, unique, never weak, the same on any run', () => {
  assert.equal(lc.cleanPin(' 12 34 '), '1234');
  assert.equal(lc.cleanPin('123'), '');
  assert.equal(lc.cleanPin('12a4'), '');
  const students = [];
  for (let i = 0; i < 400; i++) students.push({ id: 'fam' + i + '_s' + i });
  const { passes, changed } = lc.ensurePasses({}, students, MASTER, 1);
  assert.equal(changed, true);
  const pins = Object.values(passes).map(e => e.pin);
  assert.equal(pins.length, 400);
  assert.ok(pins.every(p => /^\d{4}$/.test(p)));
  assert.equal(new Set(pins).size, 400, 'no two children share a PIN');
  assert.ok(!pins.includes('1234') && !pins.includes('0000'));
  const again = lc.ensurePasses({}, students, MASTER, 2).passes;
  assert.deepEqual(Object.values(again).map(e => e.pin), pins, 'deterministic');
  const kept = lc.ensurePasses(passes, students.slice(0, 10), MASTER, 3);
  assert.equal(kept.changed, false, 'nothing new, nothing written');
  assert.equal(Object.keys(kept.passes).length, 400, 'a child who left keeps their link for when they come back');
  // A duplicate that somehow got stored is re-drawn rather than shared.
  const dup = { a_1: { gen: 0, pin: '5555', at: 0 }, b_2: { gen: 0, pin: '5821', at: 0 }, c_3: { gen: 0, pin: '5821', at: 0 } };
  const fixed = lc.ensurePasses(dup, [{ id: 'a_1' }, { id: 'b_2' }, { id: 'c_3' }], MASTER, 4).passes;
  assert.notEqual(fixed.b_2.pin, fixed.c_3.pin);
  assert.equal(lc.pinOwner('5821', fixed) !== '', true);
  assert.equal(lc.pinOwner('99', fixed), '');
});

test('🔗 wrong PINs are counted per account and in all, in ten-minute windows', () => {
  let tries = null;
  for (let i = 0; i < lc.PASS_LIMITS_PIN.perUid; i++) {
    const a = lc.pinTriesAllowed(tries, 'u1', 1000 + i);
    assert.equal(a.ok, true);
    tries = lc.pinTriesAfterMiss(a.window, 'u1');
  }
  assert.equal(lc.pinTriesAllowed(tries, 'u1', 2000).ok, false, 'one account: stopped');
  assert.equal(lc.pinTriesAllowed(tries, 'u2', 2000).ok, true, 'another account is not');
  assert.equal(lc.pinTriesAllowed(tries, 'u1', 1000 + lc.PASS_LIMITS_PIN.windowMs + 1).ok, true, 'a new window');
  const many = { win: 1000, total: lc.PASS_LIMITS_PIN.total, by: {} };
  assert.equal(lc.pinTriesAllowed(many, 'fresh', 2000).ok, false, 'many anonymous accounts cannot walk the PINs');
});

test('🔗 the teacher gets every child\'s link and PIN; students cannot', async () => {
  const h = harness();
  assert.equal((await h.call({ action: 'passes' }, { as: studentUser })).body.error.code, 'teacher_only');
  assert.equal((await h.call({ action: 'repass', id: 'famA_sA1' }, { as: anonUser })).body.error.code, 'teacher_only');
  const res = await h.call({ action: 'passes' }, { as: teacherUser });
  assert.equal(res.statusCode, 200);
  const names = res.body.students.map(s => s.name);
  assert.deepEqual(names, ['Amy Tan', 'Ethan Lim', 'Ethan Lim', 'Zoe Ng'], 'enrolled only, in week order');
  const amy = res.body.students[0];
  assert.equal(amy.id, 'famA_sA1');
  assert.match(amy.pin, /^\d{4}$/);
  assert.equal(lc.checkPass(amy.code, {}, MASTER), 'famA_sA1');
  assert.deepEqual(amy.slots, [{ slot: 'WED-2', label: 'Wed 5:00pm · P5 Science' }]);
  const stored = h.db.store.get('ansKeyLiveClassConfig/passes');
  assert.equal(stored.list.famA_sA1.pin, amy.pin);
  assert.ok(!JSON.stringify(stored).includes(MASTER));
  const writes = h.db.writes.length;
  await h.call({ action: 'passes' }, { as: teacherUser });
  assert.equal(h.db.writes.length, writes, 'nothing changed, nothing written');
  // A new link: the old one stops, the PIN changes.
  const re = await h.call({ action: 'repass', id: 'famA_sA1' }, { as: teacherUser });
  assert.equal(re.body.student.gen, 1);
  assert.notEqual(re.body.student.code, amy.code);
  assert.notEqual(re.body.student.pin, amy.pin);
  assert.equal((await h.call({ action: 'repass', id: 'famD_sD1' }, { as: teacherUser })).body.error.code, 'not_on_roster');
  assert.equal((await h.call({ action: 'repass', id: '../x' }, { as: teacherUser })).body.error.code, 'invalid_request');
});

test('🔗 a personal link: whose it is before the class, one tap in at lesson time', async () => {
  const h = harness();
  await h.call(KEYS);
  const amy = (await h.call({ action: 'passes' })).body.students[0];
  // Class not open yet: the link still says whose it is.
  const early = await h.call({ action: 'pass', code: amy.code }, { as: anonUser });
  assert.equal(early.statusCode, 200);
  assert.equal(early.body.open, false);
  assert.equal(early.body.me.name, 'Amy Tan');
  await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  const me = await h.call({ action: 'pass', code: amy.code }, { as: anonUser });
  assert.equal(me.body.gate.open, true);
  assert.equal(me.body.me.kind, 'roster');
  assert.equal(me.body.code, amy.code);
  const tok = await h.call({ action: 'token', pick: { kind: 'pass', code: amy.code } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.identity, 'r:famA_sA1');
  assert.equal(tok.body.name, 'Amy Tan');
  assert.equal(tok.body.kind, 'roster');
  assert.equal((await h.call({ action: 'pass', code: amy.code }, { as: teacherUser })).body.error.code, 'teacher_pass');
  // Replaced: refused in words.
  await h.call({ action: 'repass', id: 'famA_sA1' }, { as: teacherUser });
  const old = await h.call({ action: 'token', pick: { kind: 'pass', code: amy.code } }, { as: anonUser });
  assert.equal(old.body.error.code, 'pass_unknown');
});

test('🔗 a link from another class joins as a make-up, and the door still applies', async () => {
  const h = harness();
  await h.call(KEYS);
  const zoe = (await h.call({ action: 'passes' })).body.students.find(s => s.name === 'Zoe Ng');
  await h.call({ action: 'open', slot: SLOT });
  const tok = await h.call({ action: 'token', pick: { kind: 'pass', code: zoe.code } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.kind, 'makeup');
  // Too early for the Wednesday lesson: the link is right, the door is shut.
  h.clock.t -= 100 * 60000;
  const shut = await h.call({ action: 'pass', code: zoe.code }, { as: anonUser });
  assert.equal(shut.body.gate.open, false);
  assert.equal((await h.call({ action: 'token', pick: { kind: 'pass', code: zoe.code } }, { as: anonUser })).body.error.code, 'not_yet');
});

test('🔗 a PIN: only while a class is open, and counted', async () => {
  const h = harness();
  await h.call(KEYS);
  const amy = (await h.call({ action: 'passes' })).body.students[0];
  assert.equal((await h.call({ action: 'pass', pin: amy.pin }, { as: anonUser })).body.error.code, 'class_closed', 'never tried against a closed class');
  await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  const ok = await h.call({ action: 'pass', pin: amy.pin }, { as: anonUser });
  assert.equal(ok.body.me.name, 'Amy Tan');
  assert.equal(ok.body.code, amy.code, 'the device is handed its link for next time');
  const tok = await h.call({ action: 'token', pick: { kind: 'pin', pin: amy.pin } }, { as: anonUser });
  assert.equal(tok.body.identity, 'r:famA_sA1');
  assert.equal(tok.body.code, amy.code);
  const wrongPin = amy.pin === '5821' ? '5822' : '5821';
  let last = null;
  for (let i = 0; i < lc.PASS_LIMITS_PIN.perUid; i++) last = await h.call({ action: 'pass', pin: wrongPin }, { as: studentUser });
  assert.equal(last.body.error.code, 'pin_unknown');
  const stopped = await h.call({ action: 'pass', pin: amy.pin }, { as: studentUser });
  assert.equal(stopped.statusCode, 429, 'even the right PIN waits once an account has guessed too often');
  assert.equal(stopped.body.error.code, 'pin_wait');
});


/* ---------- 📖 Study Buddy from the same link (v1.211.0) ---------- */

test('📖 subjects, levels and the profile Study Buddy reads', () => {
  assert.deepEqual(lc.subjectWords('Maths & Science'), ['math', 'science']);
  assert.deepEqual(lc.subjectWords('Mathematics'), ['math']);
  assert.deepEqual(lc.subjectWords('English'), []);
  const sched = { slots: { A: { subject: 'Maths' }, B: { subject: 'Science' }, C: { subject: 'science' } } };
  assert.deepEqual(lc.slotSubjects(['A', 'B', 'X'], sched), ['math', 'science']);
  assert.deepEqual(lc.slotSubjects(['C'], sched), ['science']);
  assert.deepEqual(lc.slotSubjects(null, sched), []);
  assert.equal(lc.studySubject('P3', ['math']), 'science', 'P3 is Science only');
  assert.equal(lc.studySubject('P5', ['math', 'science']), 'both');
  assert.equal(lc.studySubject('P5', ['math']), 'math');
  assert.equal(lc.studySubject('P6', []), 'both', 'no subject named: the widest, never none');
  assert.equal(lc.studyLevel('p5'), 'P5');
  assert.equal(lc.studyLevel('Primary 4'), 'P4');
  assert.equal(lc.studyLevel('Pri 6'), 'P6');
  assert.equal(lc.studyUid('famA_sA1'), 'office-famA-sA1');
  assert.equal(lc.studyUid('../x'), '');
  const doc = lc.studyProfileDoc({ name: 'Amy Tan', level: 'P5', slots: ['A', 'B'] }, sched, 'famA_sA1', 1000, null);
  assert.equal(doc.subject, 'both');
  assert.equal(doc.officeId, 'famA_sA1');
  assert.equal(doc.levelSource, 'office');
  assert.equal(doc.tutorOnboard.v, 2, 'answers Study Buddy\'s first-sign-in questions');
  assert.equal(doc.tutorOnboard.enrolled, true);
  assert.equal(doc.tutorOnboard.payingFee, false, 'the centre\'s own child pays no app fee');
  assert.deepEqual(doc.tutorOnboard.students, [{ name: 'Amy Tan', level: 'P5', subject: 'both' }]);
  assert.equal(doc.createdAt, 1000);
  assert.equal(lc.studyProfileDoc({ name: 'Amy', level: 'P5', slots: [] }, sched, 'famA_sA1', 2000, { name: 'x' }).createdAt, undefined, 'never rewritten');
});

test('📖 origins: Ans Key, Study Buddy on github.io and the centre\'s domain, nothing that only looks like them', () => {
  assert.ok(lc.liveClassOrigin('https://polymathlc.github.io'));
  assert.ok(lc.liveClassOrigin('https://polymathlc.com.sg'));
  assert.ok(lc.liveClassOrigin('https://www.polymathlc.com.sg'));
  assert.ok(!lc.liveClassOrigin('https://polymathlc.com.sg.example'));
  assert.ok(!lc.liveClassOrigin('http://polymathlc.com.sg'));
  assert.ok(!lc.liveClassOrigin('https://evil.example'));
  assert.ok(!lc.liveClassOrigin(''));
});

test('📖 a personal link signs the child into Study Buddy as themselves, at any hour', async () => {
  const h = harness();
  const amy = (await h.call({ action: 'passes' }, { as: teacherUser })).body.students[0];
  // No class open, any time of day.
  h.clock.t = Date.UTC(2027, 0, 16, 2, 0);
  const res = await h.call({ action: 'study', code: amy.code }, { as: anonUser, headers: { origin: 'https://polymathlc.com.sg' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.uid, 'office-famA-sA1');
  assert.equal(res.body.me.name, 'Amy Tan');
  assert.equal(res.body.me.level, 'P5');
  assert.equal(res.body.me.subject, 'science', 'from her own lessons: WED-2 is Science');
  assert.equal(res.body.code, amy.code);
  assert.deepEqual(h.minted, [{ uid: 'office-famA-sA1', claims: { officePass: true, officeId: 'famA_sA1' } }]);
  assert.match(res.body.token, /^custom\.office-famA-sA1\./);
  const row = h.db.store.get('studentProfiles/office-famA-sA1');
  assert.equal(row.name, 'Amy Tan');
  assert.equal(row.subject, 'science');
  assert.equal(row.tutorOnboard.v, 2);
  assert.equal(typeof row.createdAt, 'number');
  // A second sign-in writes no new createdAt (it is a merge onto the row).
  await h.call({ action: 'study', code: amy.code }, { as: anonUser });
  const second = h.db.writes.filter(w => w[0] === 'studentProfiles/office-famA-sA1').pop()[1];
  assert.equal(second.createdAt, undefined);
  assert.equal(h.minted.length, 2);
  // Never the teacher, never a replaced link, never a child who left.
  assert.equal((await h.call({ action: 'study', code: amy.code }, { as: teacherUser })).body.error.code, 'teacher_pass');
  await h.call({ action: 'repass', id: 'famA_sA1' }, { as: teacherUser });
  assert.equal((await h.call({ action: 'study', code: amy.code }, { as: anonUser })).body.error.code, 'pass_unknown');
  assert.equal((await h.call({ action: 'study', code: 'nonsense' }, { as: anonUser })).body.error.code, 'pass_unknown');
  assert.equal(h.minted.length, 2, 'no token for a refusal');
});

test('📖 a Study Buddy PIN works without a class, in its own slower bucket', async () => {
  const h = harness();
  const list = (await h.call({ action: 'passes' }, { as: teacherUser })).body.students;
  const zoe = list.find(s => s.name === 'Zoe Ng');
  const ok = await h.call({ action: 'study', pin: zoe.pin }, { as: anonUser });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.uid, 'office-famC-sC2');
  assert.equal(ok.body.me.level, 'P6');
  const used = new Set(list.map(s => s.pin));
  let wrong = '5821'; while (used.has(wrong)) wrong = String(Number(wrong) + 1);
  let last = null;
  for (let i = 0; i < lc.STUDY_PIN_LIMITS.perUid; i++) last = await h.call({ action: 'study', pin: wrong }, { as: studentUser });
  assert.equal(last.body.error.code, 'pin_unknown');
  const stopped = await h.call({ action: 'study', pin: zoe.pin }, { as: studentUser });
  assert.equal(stopped.statusCode, 429);
  assert.equal(stopped.body.error.code, 'pin_wait');
  // Counted apart from the class door's PINs.
  assert.ok(h.db.store.get('ansKeyLiveClassState/studyPins'));
  assert.equal(h.db.store.get('ansKeyLiveClassState/pins'), undefined);
  // An hour later the account may try again.
  h.clock.t += lc.STUDY_PIN_LIMITS.windowMs + 1;
  assert.equal((await h.call({ action: 'study', pin: zoe.pin }, { as: studentUser })).statusCode, 200);
});

// 📈 ✉ Parent performance reports (v1.214.0): a `mail` document from the
// centre's own address, only ever written by the teacher.
test('report: the teacher emails a parent from admin@ through the mail collection', async () => {
  const h = harness();
  const res = await h.call({ action: 'report', to: ['Tan@Example.com', 'not-an-email', 'tan@example.com'], subject: 'Live lesson report —\n Amy Tan', html: '<p>Hi</p>', text: 'Hi', rosterId: 'famA_sA1', epoch: 123 });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sent, true);
  assert.deepEqual(res.body.to, ['tan@example.com'], 'cleaned, lower case, no repeats, bad ones dropped');
  const [path, doc] = h.db.writes.find(([p]) => p.startsWith('mail/'));
  assert.match(path, /^mail\/live-class-report-123-[0-9a-f]{12}$/);
  assert.equal(doc.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.equal(doc.replyTo, 'admin@polymathlc.com.sg');
  assert.deepEqual(doc.to, ['tan@example.com']);
  assert.equal(doc.message.subject, 'Live lesson report — Amy Tan', 'one line');
  assert.equal(doc.message.html, '<p>Hi</p>');
  assert.equal(doc.liveClassReport.rosterId, 'famA_sA1');
  assert.equal(doc.liveClassReport.test, false);
});

test('report: a test copy goes only to the teacher, whatever the request says', async () => {
  const h = harness();
  const res = await h.call({ action: 'report', test: true, to: ['parent@example.com'], subject: 'x', html: '<p>x</p>', text: 'x', epoch: 5 });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.to, [TEACHER_EMAIL.toLowerCase()]);
  const [path, doc] = h.db.writes.find(([p]) => p.startsWith('mail/'));
  assert.match(path, /^mail\/live-class-report-test-5-/);
  assert.deepEqual(doc.to, [TEACHER_EMAIL.toLowerCase()]);
  assert.equal(doc.liveClassReport.test, true);
});

test('report: students cannot send; empty, address-less and oversized reports are refused', async () => {
  const kid = harness({ user: studentUser });
  const r1 = await kid.call({ action: 'report', to: ['a@example.com'], subject: 's', html: '<p>x</p>' });
  assert.equal(r1.statusCode, 403);
  assert.equal(r1.body.error.code, 'teacher_only');
  assert.equal(kid.db.writes.length, 0);
  const h = harness();
  assert.equal((await h.call({ action: 'report', to: ['a@example.com'], subject: 's', html: ' ', text: '' })).statusCode, 400);
  const noTo = await h.call({ action: 'report', to: ['nope'], subject: 's', html: '<p>x</p>' });
  assert.equal(noTo.body.error.code, 'bad_email');
  const big = await h.call({ action: 'report', to: ['a@example.com'], subject: 's', html: 'x'.repeat(lc.LIVE_CLASS_LIMITS.reportHtmlMax + 1) });
  assert.equal(big.statusCode, 413);
  assert.equal(h.db.writes.filter(([p]) => p.startsWith('mail/')).length, 0);
  // Other actions keep the small body limit.
  const huge = await h.call({ action: 'status', pad: 'x'.repeat(lc.LIVE_CLASS_LIMITS.bodyBytes + 10) });
  assert.equal(huge.statusCode, 413);
});

test('reportEmails keeps at most four clean addresses', () => {
  assert.deepEqual(lc.reportEmails(['a@b.co', 'c@d.co', 'e@f.co', 'g@h.co', 'i@j.co']), ['a@b.co', 'c@d.co', 'e@f.co', 'g@h.co']);
  assert.deepEqual(lc.reportEmails(['<x>@y.com', 'a b@c.com', '']), []);
  assert.deepEqual(lc.reportEmails('a@b.co'), []);
});

// 🙋 Attendance and absence alerts (v1.218.0).
const ATT_ROSTER = {
  ...ROSTER,
  'officeFamilies/famA': { ...ROSTER['officeFamilies/famA'], parentName: 'Mrs Tan', email2: 'Mr.Tan@Example.com' },
  'officeFamilies/famF': { status: 'active', parentName: 'Mr Goh', email: 'goh@example.com', students: [
    { id: 'sF1', name: 'Chloe Goh', level: 'P5', status: 'active', classes: [{ slotId: 'WED-2' }] }
  ] }
};
// Wednesday 13 January 2027 in Singapore; WED-2 is 5:00pm – 6:45pm.
const WED_1700 = Date.UTC(2027, 0, 13, 9, 0);

test('🙋 the lesson window: the slot\'s own times, or from when a moved lesson was opened', () => {
  const w = lc.lessonWindow('WED-2', WED_1655);
  assert.equal(w.start, WED_1700);
  assert.equal(w.end, WED_1700 + 105 * 60000);
  assert.equal(w.release, w.end + 15 * 60000, 'answer keys open 15 minutes after the end');
  assert.equal(w.day, '2027-01-13');
  assert.equal(w.moved, false);
  const moved = lc.lessonWindow('FRI-2', WED_1655);
  assert.equal(moved.moved, true);
  assert.equal(moved.start, WED_1655);
  assert.equal(lc.lessonWindow('nope', WED_1655), null);
  assert.equal(lc.absentDueAt(w, WED_1655, 10), WED_1700 + 10 * 60000, 'ten minutes after the lesson starts');
  assert.equal(lc.absentDueAt(w, WED_1700 + 20 * 60000, 10), WED_1700 + 30 * 60000, 'a class opened late counts from when it opened');
  assert.equal(lc.cleanAbsentAfter(1), 3);
  assert.equal(lc.cleanAbsentAfter(99), 45);
  assert.deepEqual(lc.cleanSettings(null), { earlyMin: 60, absentMode: 'auto', absentAfter: 10, catchUp: true, guestOn: true });
  assert.equal(lc.cleanSettings({ absentMode: 'loud' }).absentMode, 'auto');
});

test('🙋 attendance: who is here, a hand mark wins, and the emails read as plain words', () => {
  const split = lc.attendanceSplit({ a_1: 'A', b_2: 'B', c_3: 'C' }, { a_1: 5 }, { 'WED-2__b_2': { s: 'here' }, 'WED-2__a_1': { s: 'absent' } }, 'WED-2');
  assert.deepEqual(split.present, ['b_2']);
  assert.deepEqual(split.missing.sort(), ['a_1', 'c_3']);
  assert.deepEqual(lc.cleanJoined({ 'famA_sA1': 100, 'bad id': 100, 'famB_sB1': 5, 'famF_sF1': 'x' }, 50, 200), { famA_sA1: 100 });
  const late = lc.absentEmail({ parentName: 'Mrs <Tan>', childName: 'Amy Tan', classLabel: 'P5 Science', startMs: WED_1700, joinUrl: 'https://polymathlc.com.sg/live/?c=x', catchUp: true });
  assert.match(late.subject, /^Amy has not joined today’s P5 Science yet \(5:00pm\)$/);
  assert.match(late.html, /Hi Mrs &lt;Tan&gt;,/, 'escaped');
  assert.match(late.text, /Join the lesson: https:\/\/polymathlc\.com\.sg\/live\/\?c=x/);
  assert.match(late.text, /on Zoom, or is away today, there is nothing you need to do/);
  const w = lc.lessonWindow('WED-2', WED_1655);
  const cu = lc.catchUpEmail({ parentName: '', childName: 'Amy Tan', classLabel: 'P5 Science', win: w });
  assert.match(cu.subject, /^Catch-up for Amy: P5 Science on Wed 13 Jan$/);
  assert.match(cu.text, /^Hello,/);
  assert.match(cu.text, /Amy was absent from today’s P5 Science lesson \(Wed 13 Jan, 5:00pm – 6:45pm\)/);
  assert.match(cu.text, /from 7:00pm/);
  assert.match(cu.text, /polymathlc\.com\.sg\/online\//);
  assert.equal(lc.alertMailId('late', '2027-01-13', 'WED-2', 'famA_sA1'), 'live-class-absent-2027-01-13-WED-2-famA_sA1');
  assert.equal(lc.classWords('WED-2', { slots: { 'WED-2': { level: 'P5', subject: 'Math' } } }), 'P5 Maths');
});

test('🙋 ten minutes in: the parents of children not in the class are emailed once, never a child marked here', async () => {
  const db = fakeDb(ATT_ROSTER);
  const clock = { t: WED_1655 };
  const h = harness({ db, clock });
  await h.call(KEYS);
  const opened = await h.call({ action: 'open', slot: SLOT });
  const epoch = opened.body.epoch;
  // Amy joined at 4:58; LiveKit also has Chloe in the room.
  h.lk.setParticipants([{ identity: 'r:famF_sF1', joined_at: String(Math.floor((WED_1700 + 60000) / 1000)) }, { identity: 't:teacher' }]);
  clock.t = WED_1700 + 5 * 60000;
  const early = await h.call({ action: 'attendance', epoch, joined: { famA_sA1: WED_1655 + 3 * 60000 }, send: true });
  assert.equal(early.statusCode, 200);
  assert.equal(early.body.taken, true);
  assert.equal(early.body.dueAt, WED_1700 + 10 * 60000);
  assert.deepEqual(early.body.missing, ['famB_sB1'], 'only Ethan is missing');
  assert.equal(early.body.sent.length, 0, 'not due yet');
  assert.equal(db.writes.filter(([p]) => p.startsWith('mail/')).length, 0);
  const doc = db.store.get('officeSettings/attend-2027-01-13');
  assert.equal(doc.kind, 'attendance-day');
  assert.equal(doc.live['WED-2'].joined.famF_sF1, WED_1700 + 60000, 'from the room');
  assert.equal(doc.live['WED-2'].expected.famA_sA1, 'Amy Tan');
  assert.equal(doc.live['WED-2'].expected['famD_sD1'], undefined, 'withdrawn families are not expected');

  // Ten minutes in. Ethan's family has no email: nothing is sent, and the teacher is told.
  clock.t = WED_1700 + 11 * 60000;
  h.lk.setParticipants([]);
  const due = await h.call({ action: 'attendance', epoch, joined: {}, send: true });
  assert.deepEqual(due.body.noEmail, ['famB_sB1']);
  assert.equal(db.writes.filter(([p]) => p.startsWith('mail/')).length, 0);
  assert.deepEqual(due.body.present.sort(), ['famA_sA1', 'famF_sF1'], 'a child who joined stays here after leaving');

  // Chloe never really came: the office marks her absent → no "not joined yet" email, but she is missing.
  const st = db.store.get('officeSettings/attend-2027-01-13');
  st.live['WED-2'].joined = { famA_sA1: WED_1655 + 3 * 60000 };
  db.store.set('officeSettings/attend-2027-01-13', st);
  const again = await h.call({ action: 'attendance', epoch, joined: {}, send: true });
  assert.deepEqual(again.body.missing.sort(), ['famB_sB1', 'famF_sF1']);
  const mails = db.writes.filter(([p]) => p.startsWith('mail/'));
  assert.equal(mails.length, 1);
  const [path, mail] = mails[0];
  assert.equal(path, 'mail/live-class-absent-2027-01-13-WED-2-famF_sF1');
  assert.deepEqual(mail.to, ['goh@example.com']);
  assert.equal(mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.match(mail.message.subject, /^Chloe has not joined/);
  assert.match(mail.message.text, /Hi Mr Goh,/);
  assert.equal(mail.liveClassAttendance.kind, 'late');
  assert.ok(db.store.get('officeSettings/attend-2027-01-13').alerts['WED-2__famF_sF1'].late.at > 0);
  // Asked again: never a second email.
  await h.call({ action: 'attendance', epoch, joined: {}, send: true });
  assert.equal(db.writes.filter(([p]) => p.startsWith('mail/')).length, 1);

  // "Here (on Zoom)" from the teacher: a hand mark the office sees.
  const marked = await h.call({ action: 'attendance', epoch, here: ['famB_sB1'] });
  assert.deepEqual(marked.body.missing, ['famF_sF1']);
  assert.equal(db.store.get('officeSettings/attend-2027-01-13').marks['WED-2__famB_sB1'].s, 'here');
  // Students may not ask.
  assert.equal((await h.call({ action: 'attendance', epoch }, { as: studentUser })).statusCode, 403);
});

test('🙋 skipped names, off, and an old class', async () => {
  const db = fakeDb(ATT_ROSTER);
  const clock = { t: WED_1655 };
  const h = harness({ db, clock });
  await h.call(KEYS);
  const { epoch } = (await h.call({ action: 'open', slot: SLOT })).body;
  clock.t = WED_1700 + 12 * 60000;
  const r = await h.call({ action: 'attendance', epoch, joined: { famB_sB1: WED_1700 }, send: true, skip: ['famF_sF1'] });
  assert.deepEqual(r.body.sent, ['famA_sA1'], 'Chloe was skipped by the teacher');
  const [, mail] = db.writes.find(([p]) => p.startsWith('mail/'));
  assert.deepEqual(mail.to, ['tan@example.com', 'mr.tan@example.com'], 'both of the family\'s addresses');
  assert.match(mail.message.text, /\/live\/\?c=famA_sA1\.0\./, 'the child\'s own one-tap link');
  await h.call({ action: 'settings', absentMode: 'off' });
  const off = await h.call({ action: 'attendance', epoch, joined: {}, send: true });
  assert.equal(off.body.mode, 'off');
  assert.equal(off.body.sent.length, 0);
  assert.equal((await h.call({ action: 'settings', absentMode: 'shout' })).statusCode, 400);
  assert.equal((await h.call({ action: 'attendance', epoch: epoch - 1 })).body.error.code, 'class_closed');
});

test('🙋 ending the class sends the catch-up to every child who never came', async () => {
  const db = fakeDb(ATT_ROSTER);
  const clock = { t: WED_1655 };
  const h = harness({ db, clock });
  await h.call(KEYS);
  const { epoch } = (await h.call({ action: 'open', slot: SLOT })).body;
  clock.t = WED_1700 + 100 * 60000;
  const closed = await h.call({ action: 'close', joined: { famA_sA1: WED_1700 + 2 * 60000 }, epoch });
  assert.equal(closed.statusCode, 200);
  assert.equal(closed.body.open, false);
  assert.deepEqual(closed.body.attendance.missing.sort(), ['famB_sB1', 'famF_sF1']);
  const mails = db.writes.filter(([p]) => p.startsWith('mail/'));
  assert.equal(mails.length, 1, 'Ethan\'s family has no email');
  assert.equal(mails[0][0], 'mail/live-class-catchup-2027-01-13-WED-2-famF_sF1');
  assert.match(mails[0][1].message.subject, /^Catch-up for Chloe: P5 Science on Wed 13 Jan$/);
  const rec = db.store.get('officeSettings/attend-2027-01-13').live['WED-2'];
  assert.equal(rec.final, true);
  assert.equal(rec.closedAt, clock.t);
  // A class opened and closed before the check was due sends nothing.
  const db2 = fakeDb(ATT_ROSTER);
  const h2 = harness({ db: db2, clock: { t: WED_1655 } });
  await h2.call(KEYS);
  await h2.call({ action: 'open', slot: SLOT });
  h2.clock.t = WED_1655 + 60000;
  await h2.call({ action: 'close', joined: {} });
  assert.equal(db2.writes.filter(([p]) => p.startsWith('mail/')).length, 0);
});

/* ---------- 🎟 a trial booking's own live link (v1.219.0) ---------- */
// The same fixed example lives in polymathlc/cer tools/trial-live-tests.mjs:
// both servers must make the same mac, or a trial link stops working.
const TRIAL_KEY = 'TrialLinkKeyForTheFixedExample0123';
const TRIAL_MAC = 'CnXQrsTQ2yQ7Xyyk';
const TRIAL_BOOKING = {
  code: 'ABC234', kind: 'booking', viewToken: 'ViewTokenOfTheBooking0001', linkKey: TRIAL_KEY,
  slot: 'WED-2', slotLabel: 'Wednesday 5:00pm', lessonDate: '2027-01-13', sessionLabel: 'Wednesday 13 January 2027, 5:00pm – 6:45pm',
  classLevel: 'P5', classSubject: 'Science', studentName: 'Bella  Koh', parentName: 'Mrs Koh', email: 'koh@example.com', status: 'booked'
};
function trialDb(extra = {}) {
  return fakeDb({ ...ROSTER, 'trialBookings/ABC234': TRIAL_BOOKING, ...extra });
}

test('🎟 the trial live mac is the one cer makes (fixed example), and the code is checked by shape', () => {
  assert.equal(lc.trialLiveMac({ linkKey: TRIAL_KEY }, 'ABC234'), TRIAL_MAC);
  assert.equal(lc.trialLiveMac({ viewToken: 'ViewTokenOfAnOldBooking01' }, 'XYZ789'), 'Hs9xkdP-G0yl3xd2', 'an old booking with no linkKey');
  assert.equal(lc.trialLiveCode(TRIAL_BOOKING), 'ABC234.' + TRIAL_MAC);
  assert.deepEqual(lc.parseTrialLive(' ABC234.' + TRIAL_MAC + ' '), { code: 'ABC234', mac: TRIAL_MAC });
  assert.equal(lc.parseTrialLive('abc234.' + TRIAL_MAC), null, 'booking codes are capitals');
  assert.equal(lc.parseTrialLive('ABC234.short'), null);
  assert.equal(lc.parseTrialLive('ABC234-' + TRIAL_MAC), null);
  assert.equal(lc.parseTrialLive(null), null);
});

test('🎟 a trial link works on its lesson day only, never when cancelled; a class link while it lasts', () => {
  assert.equal(lc.trialLiveRefusal(TRIAL_BOOKING, null, WED_1655), null);
  assert.equal(lc.trialLiveRefusal(TRIAL_BOOKING, null, Date.UTC(2027, 0, 13, 15, 59)), null, '11:59pm the same day');
  assert.equal(lc.trialLiveRefusal(TRIAL_BOOKING, null, WED_1655 - 86400000).code, 'trial_not_today');
  assert.match(lc.trialLiveRefusal(TRIAL_BOOKING, null, WED_1655 - 86400000).message, /Wednesday 13 January 2027/);
  assert.equal(lc.trialLiveRefusal(TRIAL_BOOKING, null, Date.UTC(2027, 0, 13, 16, 1)).code, 'trial_ended', 'past midnight in Singapore');
  assert.equal(lc.trialLiveRefusal({ ...TRIAL_BOOKING, status: 'cancelled' }, null, WED_1655).code, 'trial_cancelled');
  const visit = { code: 'LNK234', kind: 'link', linkToken: 'tok', slot: 'WED-2', slotLabel: 'Wednesday 5:00pm', accessUntilMs: WED_1655 + 86400000 };
  assert.equal(lc.trialLiveRefusal(visit, { expiresAtMs: WED_1655 + 3600000 }, WED_1655), null);
  assert.equal(lc.trialLiveRefusal(visit, { expiresAtMs: WED_1655 - 1 }, WED_1655).code, 'trial_ended');
  assert.equal(lc.trialLiveRefusal(visit, { expiresAtMs: WED_1655 + 3600000, revoked: true }, WED_1655).code, 'trial_ended');
  assert.equal(lc.trialLiveRefusal(visit, null, WED_1655).code, 'trial_ended', 'a class link that is gone');
  // Only its own class, unless the teacher let everyone in.
  assert.equal(lc.trialWrongClass(TRIAL_BOOKING, { open: true, slot: 'WED-2' }), '');
  assert.match(lc.trialWrongClass(TRIAL_BOOKING, { open: true, slot: 'FRI-2' }), /different class/);
  assert.equal(lc.trialWrongClass(TRIAL_BOOKING, { open: true, slot: 'FRI-2', letIn: true }), '');
  assert.equal(lc.trialWrongClass(TRIAL_BOOKING, { open: false, slot: 'FRI-2' }), '');
});

test('🎟 a trial link: who it is for before the class, then in as a Trial student named from the booking', async () => {
  const db = trialDb();
  const h = harness({ db });
  await h.call(KEYS);
  const code = 'ABC234.' + TRIAL_MAC;
  const before = await h.call({ action: 'trial', code }, { as: anonUser });
  assert.equal(before.statusCode, 200);
  assert.equal(before.body.open, false);
  assert.equal(before.body.me.name, 'Bella Koh');
  assert.equal(before.body.me.kind, 'trial');
  assert.match(before.body.me.lesson, /13 January/);
  assert.equal(JSON.stringify(before.body).includes('koh@example.com'), false, 'never the parent\'s email');
  assert.equal(JSON.stringify(before.body).includes(TRIAL_KEY), false, 'never the booking\'s key');
  // A wrong mac, an unknown booking and a teacher are refused.
  assert.equal((await h.call({ action: 'trial', code: 'ABC234.' + 'x'.repeat(16) }, { as: anonUser })).body.error.code, 'trial_unknown');
  assert.equal((await h.call({ action: 'trial', code: 'ZZZ999.' + TRIAL_MAC }, { as: anonUser })).body.error.code, 'trial_unknown');
  assert.equal((await h.call({ action: 'trial', code }, { as: teacherUser })).body.error.code, 'teacher_pass');
  await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  const open = await h.call({ action: 'trial', code }, { as: anonUser });
  assert.equal(open.body.open, true);
  assert.equal(open.body.gate.open, true);
  assert.equal(open.body.wrongClass, '');
  const tok = await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.identity, 'g:trial-ABC234', 'one identity on any device');
  assert.equal(tok.body.kind, 'trial');
  assert.equal(tok.body.name, 'Bella Koh');
  assert.equal(tok.body.rosterId, '');
  const claims = lc.readAccessToken(tok.body.token, SECRET);
  assert.equal(claims.attributes.kind, 'trial');
  assert.equal(claims.attributes.trial, 'ABC234');
  assert.equal(claims.attributes.rosterId, undefined);
  // A second device: the same child, asked about like any name.
  h.lk.setParticipants([{ identity: 'g:trial-ABC234', attributes: { uid: 'anon1' } }]);
  const other = { uid: 'tablet', firebase: { sign_in_provider: 'anonymous' } };
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: other })).body.error.code, 'already_in');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code }, takeover: true }, { as: other })).statusCode, 200);
});

test('🎟 a trial link waits for its own class and refuses another day', async () => {
  const db = trialDb();
  const clock = { t: Date.UTC(2027, 0, 15, 8, 55) };   // Friday 4:55pm: the P6 class, not Bella's
  const h = harness({ db, clock });
  await h.call(KEYS);
  const code = 'ABC234.' + TRIAL_MAC;
  assert.equal((await h.call({ action: 'trial', code }, { as: anonUser })).body.error.code, 'trial_ended', 'Friday is after her Wednesday lesson');
  clock.t = WED_1655;
  await h.call({ action: 'open', slot: 'WED-1' }, { as: teacherUser });   // the 3pm class running over
  const st = await h.call({ action: 'trial', code }, { as: anonUser });
  assert.equal(st.body.gate.open, true);
  assert.match(st.body.wrongClass, /different class/);
  const refused = await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser });
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.body.error.code, 'trial_other_class');
  // The teacher lets everyone in: she may come in.
  await h.call({ action: 'letin', on: true }, { as: teacherUser });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser })).statusCode, 200);
  // A cancelled booking stops at once.
  db.store.set('trialBookings/ABC234', { ...TRIAL_BOOKING, status: 'cancelled' });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser })).body.error.code, 'trial_cancelled');
});

test('🎟 a one-week class link visit opens any lesson of its class while the link lasts', async () => {
  const visit = { kind: 'link', linkToken: 'Tok234abcdefghijkmnopq', linkKey: 'VisitLinkKey0123456789abcdefghij', slot: 'WED-2', slotLabel: 'Wednesday 5:00pm',
    lessonDate: '', sessionLabel: 'Wednesday 5:00pm', studentName: 'Chen Wei', status: 'booked', accessUntilMs: WED_1655 + 3 * 86400000 };
  const db = fakeDb({ ...ROSTER, 'trialBookings/LNK234': visit, 'trialLinks/Tok234abcdefghijkmnopq': { expiresAtMs: WED_1655 + 3 * 86400000 } });
  const h = harness({ db });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  const code = 'LNK234.' + lc.trialLiveMac(visit, 'LNK234');
  const tok = await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.name, 'Chen Wei');
  db.store.set('trialLinks/Tok234abcdefghijkmnopq', { expiresAtMs: WED_1655 + 3 * 86400000, revoked: true });
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser })).body.error.code, 'trial_ended');
});

/* ---------- 🧪 demo mode (v1.223.0) ---------- */
test('🧪 demo helpers: seats 1…30, g:demo-n identities, an unguessable room', () => {
  assert.equal(lc.demoSeat(1), 1);
  assert.equal(lc.demoSeat('7'), 7);
  assert.equal(lc.demoSeat(0), 0);
  assert.equal(lc.demoSeat(lc.DEMO_STUDENTS_MAX + 1), 0);
  assert.equal(lc.demoSeat('x'), 0);
  assert.equal(lc.demoIdentity(3), 'g:demo-3');
  assert.equal(lc.demoIdentity(99), '');
  assert.equal(lc.isDemoIdentity('g:demo-3'), true);
  assert.equal(lc.isDemoIdentity('g:demo-0'), false);
  assert.equal(lc.isDemoIdentity('r:famA_sA1'), false);
  assert.equal(lc.cleanIdentity(lc.demoIdentity(12)), 'g:demo-12', 'a demo student can be muted and removed like any student');
  assert.equal(lc.demoRoomFor(5, 'ab12'), 'polymath-demo-5-ab12');
  assert.ok(!lc.demoRoomFor(5, 'ab12').startsWith(lc.ROOM_PREFIX), 'never a real class room name');
  assert.deepEqual([...lc.DEMO_OPS], ['status', 'open', 'token', 'join', 'close']);
});

test('🧪 only the teacher can open, enter or even hear of the demo', async () => {
  const h = harness();
  await h.call(KEYS);
  for (const op of ['status', 'open', 'token', 'join', 'close']) {
    for (const who of [studentUser, anonUser]) {
      const r = await h.call({ action: 'demo', op, n: 1 }, { as: who });
      assert.equal(r.statusCode, 403, op + ' is refused to a student');
      assert.equal(r.body.error.code, 'teacher_only');
    }
  }
  const open = await h.call({ action: 'demo', op: 'open' }, { as: teacherUser });
  assert.equal(open.statusCode, 200);
  const st = await h.call({ action: 'status' }, { as: studentUser });
  assert.equal(st.body.demo, undefined, 'a student\'s status never says a demo is running');
  assert.equal(st.body.open, false, 'and the real class is still closed for them');
  const tst = await h.call({ action: 'status' }, { as: teacherUser });
  assert.equal(tst.body.demo.open, true, 'the teacher is told, to offer Rejoin');
  assert.equal((await h.call({ action: 'demo', op: 'hack' }, { as: teacherUser })).statusCode, 400);
});

test('🧪 a demo is never mirrored, needs no slot or lesson time, and lets the teacher in as students', async () => {
  const db = fakeDb(ROSTER);
  // Sunday 3am in Singapore: no lesson anywhere near.
  const h = harness({ db, clock: { t: Date.UTC(2027, 0, 16, 19, 0) } });
  await h.call(KEYS);
  const opened = await h.call({ action: 'demo', op: 'open' });
  assert.equal(opened.statusCode, 200);
  assert.equal(opened.body.demo, true);
  assert.match(opened.body.room, /^polymath-demo-\d+-[0-9a-f]{12}$/);
  assert.equal(opened.body.gate.open, true, 'no lesson-time door');
  assert.equal(db.store.get('liveClassRooms/main'), undefined, 'the public mirror is never written');
  assert.ok(!db.writes.some(([p]) => p.startsWith('liveClassRooms/')), 'nothing lights a student\'s button');
  assert.ok(!db.writes.some(([p]) => p.startsWith('mail/') || p.startsWith('officeSettings/')), 'no email, no attendance');
  assert.equal(db.store.get('ansKeyLiveClassState/main'), undefined, 'the real class is untouched');
  const tclaims = lc.readAccessToken(opened.body.token, SECRET);
  assert.equal(tclaims.sub, 't:teacher');
  assert.equal(tclaims.video.room, opened.body.room);
  assert.equal(tclaims.video.roomAdmin, true);
  assert.equal(tclaims.exp - tclaims.nbf, lc.DEMO_TTL_SECONDS + 10);

  const kid = await h.call({ action: 'demo', op: 'join', n: 2, name: '  Pretend   Pupil ' });
  assert.equal(kid.statusCode, 200);
  assert.equal(kid.body.identity, 'g:demo-2');
  assert.equal(kid.body.name, 'Pretend Pupil');
  assert.equal(kid.body.kind, 'demo');
  const kclaims = lc.readAccessToken(kid.body.token, SECRET);
  assert.equal(kclaims.video.room, opened.body.room);
  assert.equal(kclaims.video.roomAdmin, undefined, 'a demo student has a student\'s grants');
  assert.deepEqual(kclaims.video.canPublishSources, ['camera', 'microphone']);
  assert.equal(kclaims.attributes.kind, 'demo');
  assert.equal(kclaims.attributes.role, 'student');
  const plain = await h.call({ action: 'demo', op: 'join', n: 5 });
  assert.equal(plain.body.name, 'Demo student 5');
  assert.equal((await h.call({ action: 'demo', op: 'join', n: 0 })).statusCode, 400);
  assert.equal((await h.call({ action: 'demo', op: 'join', n: 31 })).statusCode, 400);

  // A real student's token never reaches the demo room, whatever they pick.
  const real = await h.call({ action: 'token', pick: { kind: 'trial', name: 'Sneaky Kid' } }, { as: studentUser });
  assert.equal(real.body.error.code, 'class_closed');
});

test('🧪 a demo and a real class run side by side without touching each other', async () => {
  const db = fakeDb(ROSTER);
  const h = harness({ db });
  await h.call(KEYS);
  const real = await h.call({ action: 'open', slot: SLOT });
  const demo = await h.call({ action: 'demo', op: 'open' });
  assert.notEqual(real.body.room, demo.body.room);
  const again = await h.call({ action: 'demo', op: 'open' });
  assert.equal(again.body.room, demo.body.room, 'reopening keeps the demo running');
  const tok = await h.call({ action: 'demo', op: 'token' });
  assert.equal(tok.body.room, demo.body.room);
  const kid = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(lc.readAccessToken(kid.body.token, SECRET).video.room, real.body.room, 'a real student lands in the real class');
  h.current.user = teacherUser;
  // Removing a demo student is the demo's business only.
  const rm = await h.call({ action: 'remove', identity: 'g:demo-1', demo: true });
  assert.equal(rm.statusCode, 200);
  assert.ok(h.lk.calls.some(c => c.method === 'RemoveParticipant' && c.body.room === demo.body.room));
  assert.deepEqual(Object.keys(db.store.get('ansKeyLiveClassState/main').removed), [], 'the real class keeps its own list');
  assert.equal((await h.call({ action: 'demo', op: 'join', n: 1 })).body.error.code, 'removed');
  await h.call({ action: 'readmit', identity: 'g:demo-1', demo: true });
  assert.equal((await h.call({ action: 'demo', op: 'join', n: 1 })).statusCode, 200);
  const mirrorBefore = JSON.stringify(db.store.get('liveClassRooms/main'));
  const fresh = await h.call({ action: 'demo', op: 'open', fresh: true });
  assert.notEqual(fresh.body.room, demo.body.room, 'a fresh demo is a new room');
  assert.ok(h.lk.calls.some(c => c.method === 'DeleteRoom' && c.body.room === demo.body.room), 'the old demo room is ended');
  const closed = await h.call({ action: 'demo', op: 'close' });
  assert.equal(closed.body.open, false);
  assert.ok(h.lk.calls.some(c => c.method === 'DeleteRoom' && c.body.room === fresh.body.room));
  assert.equal(JSON.stringify(db.store.get('liveClassRooms/main')), mirrorBefore, 'the mirror never moved');
  assert.equal(db.store.get('ansKeyLiveClassState/main').open, true, 'the real class is still running');
  assert.equal((await h.call({ action: 'demo', op: 'join', n: 1 })).body.error.code, 'demo_closed');
  assert.equal((await h.call({ action: 'demo', op: 'token' })).body.error.code, 'demo_closed');
});

/* ---------- 👋 guest sign-in (v1.226.0) ---------- */
const anon2 = { uid: 'anon2', firebase: { sign_in_provider: 'anonymous' } };
// Wednesday 13 January 2027, 5:20pm in Singapore: WED-2 is on.
const WED_1720 = Date.UTC(2027, 0, 13, 9, 20);
// 🙋 v1.255.0: a guest asks, the teacher says yes, the same device collects.
// Returns the refusal when the ask itself is refused, else the collect answer.
async function letIn(h, body, as) {
  const ask = await h.call({ action: 'guest', op: 'request', ...body }, { as });
  if (ask.statusCode !== 200) return ask;
  const yes = await h.call({ action: 'guestreq', op: 'approve', id: ask.body.request.id }, { as: teacherUser });
  assert.equal(yes.body.changed, 1, 'the teacher let them in');
  return h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as });
}

test('👋 the lesson a guest signs in to: the clock\'s slot, the later lesson where two meet, children only', () => {
  // 4:55pm: WED-1's last half hour and WED-2's early door meet; WED-2 wins.
  assert.equal(lc.guestSlotNow(WED_1655, 10), 'WED-2');
  // 4:40pm, early 10: only WED-1 (3:00–4:45) is open.
  assert.equal(lc.guestSlotNow(Date.UTC(2027, 0, 13, 8, 40), 10), 'WED-1');
  // …but nobody is taught in WED-1, so with the taught set there is nothing.
  assert.equal(lc.guestSlotNow(Date.UTC(2027, 0, 13, 8, 40), 10, new Set(['WED-2'])), '');
  // 7:20pm: WED-2 ended at 6:45 (+30 = 7:15) — WED-3 is the lesson.
  assert.equal(lc.guestSlotNow(Date.UTC(2027, 0, 13, 11, 20), 10), 'WED-3');
  // 10pm and Sunday: nothing.
  assert.equal(lc.guestSlotNow(Date.UTC(2027, 0, 13, 14, 0), 10), '');
  assert.equal(lc.guestSlotNow(Date.UTC(2027, 0, 17, 3, 0), 10), '');
  // The open class wins while its door is open, even on another day.
  assert.equal(lc.guestLesson({ open: true, slot: 'FRI-2', letIn: true }, WED_1720, 10, new Set(['WED-2'])), 'FRI-2');
  assert.equal(lc.guestLesson({ open: true, slot: 'FRI-2', letIn: false }, WED_1720, 10, new Set(['WED-2'])), 'WED-2');
  // Names: letters, two at least, nothing else.
  assert.equal(lc.cleanGuestName('  bella   KOH '), 'bella KOH');
  assert.equal(lc.cleanGuestName('<b>x</b>'), 'bxb', 'markup characters are dropped, never kept');
  assert.equal(lc.cleanGuestName('1'), '');
  assert.equal(lc.cleanGuestName("Chloé O'Neil-Tan"), "Chloé O'Neil-Tan");
  assert.equal(lc.nameKey('  Amy   TAN '), 'amy tan');
  const st = [{ id: 'a_1', name: 'Amy Tan' }, { id: 'b_1', name: 'Ethan Lim' }, { id: 'c_1', name: 'Ethan Lim' }];
  assert.equal(lc.matchRosterName(st, 'amy tan').student.id, 'a_1');
  assert.deepEqual(lc.matchRosterName(st, 'Ethan Lim'), { student: null, many: true });
  assert.deepEqual(lc.matchRosterName(st, 'Amy'), { student: null, many: false });
  // The day's added names start empty on a new day.
  assert.deepEqual(lc.cleanGuestDoc({ day: '2027-01-12', list: { 'tmp-aaaaaaaaaaaa': { name: 'X Y', slot: 'WED-2', uid: 'guest-1' } } }, '2027-01-13'), { day: '2027-01-13', list: {}, adds: {} });
  const kept = lc.cleanGuestDoc({ day: '2027-01-13', list: { 'tmp-aaaaaaaaaaaa': { name: 'Xi Yu', slot: 'WED-2', uid: 'guest-1', level: 'p5' }, bad: { name: 'No', slot: 'WED-2', uid: 'guest-2' } }, adds: { u: 2 } }, '2027-01-13');
  assert.deepEqual(Object.keys(kept.list), ['tmp-aaaaaaaaaaaa']);
  assert.equal(kept.list['tmp-aaaaaaaaaaaa'].level, 'P5');
  assert.deepEqual(lc.slotLevelSubject('WED-2', ROSTER['schedule_config/main']), { level: 'P5', subject: 'science' });
});

test('👋 the list: this lesson\'s children only, names only, nothing outside a lesson', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  const res = await h.call({ action: 'guest', op: 'list' }, { as: anonUser });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.open, true);
  assert.equal(res.body.slot, 'WED-2');
  assert.match(res.body.slotLabel, /Wed 5:00pm · P5 Science/);
  assert.deepEqual(res.body.students.map(s => s.label), ['Amy Tan', 'Ethan Lim (P5)']);
  assert.ok(res.body.students.every(s => Object.keys(s).sort().join() === 'id,label,level'), 'names only');
  assert.ok(!JSON.stringify(res.body).includes('tan@example.com'));
  assert.deepEqual(res.body.temps, []);
  // 10pm: no lesson, no names, and when the next one is (none today).
  h.clock.t = Date.UTC(2027, 0, 13, 14, 0);
  const late = await h.call({ action: 'guest', op: 'list' }, { as: anonUser });
  assert.equal(late.body.open, false);
  assert.deepEqual(late.body.students, []);
  // 2pm: the next lesson today is said.
  h.clock.t = Date.UTC(2027, 0, 13, 6, 0);
  const early = await h.call({ action: 'guest', op: 'list' }, { as: anonUser });
  assert.equal(early.body.open, false);
  assert.equal(early.body.next.slot, 'WED-2');
  assert.match(early.body.message, /starts at 5:00pm/);
  assert.equal((await letIn(h, { id: 'famA_sA1' }, anonUser)).body.error.code, 'no_lesson');
});

test('👋 picking a name signs in as that child, marks them here, and never overrides a hand mark', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  const res = await letIn(h, { id: 'famA_sA1' }, anonUser);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.uid, 'office-famA-sA1');
  assert.deepEqual(h.minted, [{ uid: 'office-famA-sA1', claims: { officePass: true, officeId: 'famA_sA1', guest: true } }]);
  assert.equal(res.body.me.name, 'Amy Tan');
  assert.equal(res.body.me.kind, 'roster');
  assert.equal(res.body.marked, true);
  const row = h.db.store.get('studentProfiles/office-famA-sA1');
  assert.equal(row.level, 'P5');
  assert.equal(row.subject, 'science');
  const att = h.db.store.get('officeSettings/attend-2027-01-13');
  assert.equal(att.marks['WED-2__famA_sA1'].s, 'here');
  assert.equal(att.marks['WED-2__famA_sA1'].by, 'guest');
  // An absent mark the office made by hand stands.
  h.db.store.set('officeSettings/attend-2027-01-13', { ...att, marks: { 'WED-2__famB_sB1': { s: 'absent', by: 'office', at: 1 } } });
  const ethan = await letIn(h, { id: 'famB_sB1' }, anon2);
  assert.equal(ethan.body.marked, false);
  assert.equal(h.db.store.get('officeSettings/attend-2027-01-13').marks['WED-2__famB_sB1'].s, 'absent');
  // A child of another lesson, a child who left, nonsense, the teacher.
  assert.equal((await letIn(h, { id: 'famC_sC2' }, anonUser)).body.error.code, 'wrong_list');
  assert.equal((await letIn(h, { id: 'famA_sA2' }, anonUser)).body.error.code, 'not_on_roster');
  assert.equal((await letIn(h, { id: '../x' }, anonUser)).body.error.code, 'pick_required');
  assert.equal((await letIn(h, { id: 'famA_sA1' }, teacherUser)).body.error.code, 'teacher_pass');
});

test('👋 a typed name: a make-up child is themselves, anyone else is added for today and listed again', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  // Zoe is in FRI-2: typing her name exactly signs her in as herself (a make-up).
  const zoe = await letIn(h, { name: '  zoe   ng ' }, anonUser);
  assert.equal(zoe.body.uid, 'office-famC-sC2');
  assert.equal(zoe.body.me.kind, 'makeup');
  // Two Ethan Lims: never guessed.
  assert.equal((await letIn(h, { name: 'Ethan Lim' }, anonUser)).body.error.code, 'name_ambiguous');
  // A walk-in.
  const bella = await letIn(h, { name: 'Bella Koh' }, anonUser);
  assert.equal(bella.statusCode, 200);
  assert.match(bella.body.uid, /^guest-20270113-[a-f0-9]{12}$/);
  assert.equal(bella.body.me.kind, 'added');
  assert.equal(bella.body.me.level, 'P5');
  assert.equal(bella.body.me.subject, 'science');
  const claims = h.minted.pop();
  assert.deepEqual(claims.claims, { guestPass: true, guestName: 'Bella Koh', guestDay: '2027-01-13' });
  const prof = h.db.store.get('studentProfiles/' + bella.body.uid);
  assert.equal(prof.guest, true);
  assert.equal(prof.guestSlot, 'WED-2');
  assert.equal(h.db.store.get('officeSettings/attend-2027-01-13').guests['WED-2'][bella.body.me.id].name, 'Bella Koh');
  // Listed for this lesson now; picking it is the same account.
  const list = await h.call({ action: 'guest', op: 'list' }, { as: anon2 });
  assert.deepEqual(list.body.temps.map(t => t.label), ['Bella Koh']);
  const again = await letIn(h, { id: list.body.temps[0].id }, anon2);
  assert.equal(again.body.uid, bella.body.uid);
  // Typing the same name again is the same child, not a second one.
  const typed = await letIn(h, { name: 'bella koh' }, anon2);
  assert.equal(typed.body.uid, bella.body.uid);
  // A chosen level is kept (P3 is Science only).
  const kid = await letIn(h, { name: 'Chen Wei', level: 'P3' }, anon2);
  assert.equal(kid.body.me.level, 'P3');
  assert.equal(kid.body.me.subject, 'science');
  // A device may add only a few names a day.
  for (let i = 0; i < lc.GUEST_ADDS_PER_UID - 1; i++) assert.equal((await letIn(h, { name: 'Walk In ' + 'abcdef'[i] }, anonUser)).statusCode, 200);
  assert.equal((await letIn(h, { name: 'One More' }, anonUser)).body.error.code, 'guest_wait');
  assert.equal((await letIn(h, { name: '1' }, anon2)).body.error.code, 'name_required');
  // Tomorrow the added names are gone.
  h.clock.t += 86400000;
  const fri = await h.call({ action: 'guest', op: 'list' }, { as: anon2 });
  assert.deepEqual(fri.body.temps || [], []);
});

test('👋 the teacher can switch guest sign-in off; the live class preselects a guest\'s name', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  const off = await h.call({ action: 'settings', guestOn: false }, { as: teacherUser });
  assert.equal(off.body.settings.guestOn, false);
  assert.equal((await h.call({ action: 'guest', op: 'list' }, { as: anonUser })).body.error.code, 'guest_off');
  await h.call({ action: 'settings', guestOn: true }, { as: teacherUser });
  assert.equal((await h.call({ action: 'guest', op: 'list' }, { as: anonUser })).statusCode, 200);
  // The live class roster names a guest-signed-in child.
  await h.call(KEYS, { as: teacherUser });
  await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  const amy = { uid: 'office-famA-sA1', officePass: true, officeId: 'famA_sA1', guest: true, firebase: { sign_in_provider: 'custom' } };
  assert.equal((await h.call({ action: 'roster' }, { as: amy })).body.suggest, 'famA_sA1');
  const walkIn = { uid: 'guest-20270113-abcdefabcdef', guestPass: true, guestName: 'Bella Koh', firebase: { sign_in_provider: 'custom' } };
  const r = await h.call({ action: 'roster' }, { as: walkIn });
  assert.equal(r.body.suggest, undefined);
  assert.equal(r.body.suggestTrial, 'Bella Koh');
});

/* ---------- 🙋 a guest waits for the teacher's yes (v1.255.0) ----------
   Zhi Kai, 16 Dec 2026: "Have a pop up to request signing in rather than have
   a password … They enter their name then click request entry then click
   approve." and "Just scrap the password system." */
test('🙋 the request store: a day at a time, malformed rows dropped, expiry on the server\'s clock', () => {
  const day = '2027-01-13';
  const r = { uid: 'anon1', op: 'enter', id: 'famA_sA1', name: 'Amy Tan', level: 'p5', note: 'list', slot: 'WED-2', slotLabel: 'Wed 5pm', at: 1000, status: 'waiting' };
  const doc = { day, list: { 'req-aaaaaaaaaaaa': r, 'req-bbbbbbbbbbbb': { ...r, op: 'enter', id: '../x' }, 'nonsense': r,
    'req-cccccccccccc': { ...r, name: '1' }, 'req-dddddddddddd': { ...r, status: 'maybe' } }, asks: { anon1: 2, anon2: 'x' } };
  const clean = lc.cleanGuestRequests(doc, day);
  assert.deepEqual(Object.keys(clean.list), ['req-aaaaaaaaaaaa']);
  assert.equal(clean.list['req-aaaaaaaaaaaa'].level, 'P5');
  assert.deepEqual(clean.asks, { anon1: 2 });
  assert.deepEqual(lc.cleanGuestRequests(doc, '2027-01-14'), { day: '2027-01-14', list: {}, asks: {} }, 'a new day starts empty');
  const one = clean.list['req-aaaaaaaaaaaa'];
  assert.equal(lc.guestRequestState(one, 1000 + lc.GUEST_REQ_WAIT_MS), 'waiting');
  assert.equal(lc.guestRequestState(one, 1001 + lc.GUEST_REQ_WAIT_MS), 'expired');
  assert.equal(lc.guestRequestState({ ...one, status: 'approved', decidedAt: 5000 }, 5000 + lc.GUEST_REQ_CLAIM_MS + 1), 'expired');
  assert.equal(lc.guestRequestState(null, 0), 'gone');
  const rows = lc.guestRequestRows({ list: { 'req-bbbbbbbbbbbb': { ...one, at: 900, name: 'Bella Koh' }, 'req-aaaaaaaaaaaa': one,
    'req-cccccccccccc': { ...one, status: 'declined' } } }, 2000);
  assert.deepEqual(rows.map(x => x.name), ['Bella Koh', 'Amy Tan'], 'oldest first, waiting only');
  assert.equal(JSON.stringify(rows).includes('anon1'), false, 'the teacher is never sent a device\'s uid');
  assert.equal(lc.guestRequestPoll(rows, false, true), lc.GUEST_REQ_POLL.busy);
  assert.equal(lc.guestRequestPoll([], true, true), lc.GUEST_REQ_POLL.lesson);
  assert.equal(lc.guestRequestPoll([], false, true), lc.GUEST_REQ_POLL.quiet);
  assert.equal(lc.guestRequestPoll(rows, true, false), lc.GUEST_REQ_POLL.off);
  assert.equal('GUEST_CODE_DEFAULT' in lc || 'guestCodeCheck' in lc || 'guestTicket' in lc, false, 'the password is gone');
});

test('🙋 a child asks, the teacher sees the name in the pop-up, says yes, and only that device is let in — once', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  const ask = await h.call({ action: 'guest', op: 'request', id: 'famA_sA1' }, { as: anonUser });
  assert.equal(ask.statusCode, 200);
  assert.match(ask.body.request.id, lc.GUEST_REQ_RE);
  assert.equal(ask.body.request.status, 'waiting');
  assert.equal(ask.body.request.name, 'Amy Tan');
  assert.equal(h.minted.length, 0, 'asking signs nobody in');
  // The teacher's pop-up.
  const pop = await h.call({ action: 'guestreq' }, { as: teacherUser });
  assert.equal(pop.statusCode, 200);
  assert.deepEqual(pop.body.requests.map(r => [r.name, r.note, r.level]), [['Amy Tan', 'list', 'P5']]);
  assert.match(pop.body.requests[0].slotLabel, /Wed/);
  assert.equal(pop.body.pollMs, lc.GUEST_REQ_POLL.busy);
  assert.equal(JSON.stringify(pop.body).includes('anon1'), false);
  // Still waiting; another device cannot collect it; a student cannot answer it.
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as: anonUser })).body.status, 'waiting');
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as: anon2 })).body.error.code, 'request_gone');
  assert.equal((await h.call({ action: 'guestreq', op: 'approve', id: ask.body.request.id }, { as: anon2 })).body.error.code, 'teacher_only');
  assert.equal((await h.call({ action: 'guestreq', op: 'approve', id: 'nonsense' }, { as: teacherUser })).body.error.code, 'invalid_request');
  // Yes.
  const yes = await h.call({ action: 'guestreq', op: 'approve', id: ask.body.request.id }, { as: teacherUser });
  assert.equal(yes.body.changed, 1);
  assert.deepEqual(yes.body.requests, []);
  assert.equal(h.minted.length, 0, 'the yes itself signs nobody in: the device collects it');
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as: anon2 })).body.error.code, 'request_gone');
  const got = await h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as: anonUser });
  assert.equal(got.statusCode, 200);
  assert.equal(got.body.status, 'approved');
  assert.equal(got.body.uid, 'office-famA-sA1');
  assert.equal(got.body.me.name, 'Amy Tan');
  assert.deepEqual(h.minted, [{ uid: 'office-famA-sA1', claims: { officePass: true, officeId: 'famA_sA1', guest: true } }]);
  // Once.
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: ask.body.request.id }, { as: anonUser })).body.error.code, 'request_used');
  assert.equal(h.minted.length, 1);
  // A yes said twice changes nothing.
  assert.equal((await h.call({ action: 'guestreq', op: 'approve', id: ask.body.request.id }, { as: teacherUser })).body.changed, 0);
});

test('🙋 no, cancel, asking again, running out of time, and let all in', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  // Declined: the device is told, nobody is signed in.
  const a = await h.call({ action: 'guest', op: 'request', name: 'Bella Koh' }, { as: anonUser });
  assert.equal(a.body.request.note, 'new');
  const no = await h.call({ action: 'guestreq', op: 'decline', id: a.body.request.id }, { as: teacherUser });
  assert.equal(no.body.changed, 1);
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: a.body.request.id }, { as: anonUser })).body.status, 'declined');
  assert.equal(h.minted.length, 0);
  // Asking again replaces this device's own waiting request.
  const b1 = await h.call({ action: 'guest', op: 'request', name: 'Bella Koh', level: 'P4' }, { as: anonUser });
  const b2 = await h.call({ action: 'guest', op: 'request', name: 'Bella Koh', level: 'P4' }, { as: anonUser });
  let pop = await h.call({ action: 'guestreq' }, { as: teacherUser });
  assert.deepEqual(pop.body.requests.map(r => r.id), [b2.body.request.id]);
  assert.equal(pop.body.requests[0].level, 'P4');
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: b1.body.request.id }, { as: anonUser })).body.status, 'cancelled');
  // The child cancels.
  assert.equal((await h.call({ action: 'guest', op: 'cancel', request: b2.body.request.id }, { as: anonUser })).body.status, 'cancelled');
  pop = await h.call({ action: 'guestreq' }, { as: teacherUser });
  assert.deepEqual(pop.body.requests, []);
  // A make-up child typed in, and a name added earlier, say so.
  const zoe = await h.call({ action: 'guest', op: 'request', name: 'zoe ng' }, { as: anonUser });
  assert.equal(zoe.body.request.note, 'makeup');
  // Nobody answers for ten minutes: it runs out, and a late yes changes nothing.
  h.clock.t += lc.GUEST_REQ_WAIT_MS + 1000;
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: zoe.body.request.id }, { as: anonUser })).body.status, 'expired');
  assert.deepEqual((await h.call({ action: 'guestreq' }, { as: teacherUser })).body.requests, []);
  assert.equal((await h.call({ action: 'guestreq', op: 'approve', id: zoe.body.request.id }, { as: teacherUser })).body.changed, 0);
  // ✓ Let all in.
  h.clock.t = WED_1720 + 60000;
  const x = await h.call({ action: 'guest', op: 'request', id: 'famA_sA1' }, { as: anonUser });
  const y = await h.call({ action: 'guest', op: 'request', id: 'famB_sB1' }, { as: anon2 });
  const all = await h.call({ action: 'guestreq', op: 'approve', all: true }, { as: teacherUser });
  assert.equal(all.body.changed, 2);
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: x.body.request.id }, { as: anonUser })).body.uid, 'office-famA-sA1');
  assert.equal((await h.call({ action: 'guest', op: 'wait', request: y.body.request.id }, { as: anon2 })).body.uid, 'office-famB-sB1');
  // A typed make-up collected after the yes is that child, as before.
  const z = await letIn(h, { name: 'Zoe Ng' }, anonUser);
  assert.equal(z.body.uid, 'office-famC-sC2');
  assert.equal(z.body.me.kind, 'makeup');
});

test('🙋 a device may ask only so often; the pop-up asks slowly outside a lesson; old pages are told to reload', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  for (let i = 0; i < lc.GUEST_REQ_PER_UID; i++) assert.equal((await h.call({ action: 'guest', op: 'request', id: 'famA_sA1' }, { as: anonUser })).statusCode, 200);
  assert.equal((await h.call({ action: 'guest', op: 'request', id: 'famA_sA1' }, { as: anonUser })).body.error.code, 'request_wait');
  // A wrong pick is refused at once and is never counted or shown.
  assert.equal((await h.call({ action: 'guest', op: 'request', id: 'famC_sC2' }, { as: anon2 })).body.error.code, 'wrong_list');
  assert.equal((await h.call({ action: 'guest', op: 'request', name: 'Ethan Lim' }, { as: anon2 })).body.error.code, 'name_ambiguous');
  assert.equal((await h.call({ action: 'guestreq' }, { as: teacherUser })).body.requests.length, 1);
  // A page from before still sends a password: it is told to reload, and nobody is let in.
  const old = await h.call({ action: 'guest', op: 'enter', id: 'famA_sA1', code: '3131' }, { as: anon2 });
  assert.equal(old.statusCode, 410);
  assert.equal(old.body.error.code, 'ask_teacher');
  assert.equal((await h.call({ action: 'guest', op: 'add', name: 'Bella Koh', code: '3131' }, { as: anon2 })).body.error.code, 'ask_teacher');
  assert.equal(h.minted.length, 0);
  // A password sent to settings is ignored and stored nowhere.
  assert.equal((await h.call({ action: 'settings', guestCode: '2468' }, { as: teacherUser })).statusCode, 200);
  assert.equal(h.db.store.get('ansKeyLiveClassConfig/guestCode'), undefined);
  assert.equal((await h.call({ action: 'status' }, { as: teacherUser })).body.guestCode, undefined);
  // Outside a lesson the pop-up asks once a minute; switched off, every five.
  const h2 = harness({ clock: { t: Date.UTC(2027, 0, 13, 1, 0) } });
  const quiet = await h2.call({ action: 'guestreq' }, { as: teacherUser });
  assert.deepEqual(quiet.body.requests, []);
  assert.equal(quiet.body.pollMs, lc.GUEST_REQ_POLL.quiet);
  const h3 = harness({ clock: { t: WED_1720 } });
  assert.equal((await h3.call({ action: 'guestreq' }, { as: teacherUser })).body.pollMs, lc.GUEST_REQ_POLL.lesson);
  await h3.call({ action: 'settings', guestOn: false }, { as: teacherUser });
  const off = await h3.call({ action: 'guestreq' }, { as: teacherUser });
  assert.equal(off.body.guestOn, false);
  assert.equal(off.body.pollMs, lc.GUEST_REQ_POLL.off);
  assert.equal((await h3.call({ action: 'guest', op: 'request', id: 'famA_sA1' }, { as: anonUser })).body.error.code, 'guest_off');
});

/* ---------- 📒 v1.229.0: every child's live questions and mistakes, on their own record ---------- */
const EP = 1768294800000;
function learnRow(qid, m, extra = {}) {
  return { id: EP + '-' + qid, ep: EP, qid, at: EP + 1000, n: 1, k: 'mcq', q: 'Which conducts heat best?', ans: 'B. Iron', mine: 'A. Wood', m, by: 'key',
    kq: { kind: 'mcq', text: 'Which conducts heat best?', options: ['Wood', 'Iron'], answer: 1 }, ...extra };
}
function learnBody(people, extra = {}) {
  return { action: 'learn', epoch: EP, slot: SLOT, slotLabel: 'Wed 5pm · P5 Science', people, ...extra };
}

test('learn: only the teacher files a child\'s live record', async () => {
  const h = harness();
  const res = await h.call(learnBody([{ identity: 'r:famA_sA1', name: 'Amy Tan', rows: [learnRow('q1', 'wrong')] }]), { as: studentUser });
  assert.equal(res.statusCode, 403);
  assert.equal(h.db.store.has('studentProfiles/office-famA-sA1'), false);
});

test('learn: a roster child\'s rows go on their /office record, made from /office when new', async () => {
  const h = harness();
  const res = await h.call(learnBody([{ identity: 'r:famA_sA1', name: 'Amy Tan', rows: [learnRow('q1', 'wrong'), learnRow('q2', 'correct', { q: 'Water boils at?', k: 'blank', kq: { kind: 'blank', text: 'Water boils at ___', accepted: ['100'] } })] }]));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.filed, 1);
  const doc = h.db.store.get('studentProfiles/office-famA-sA1');
  assert.ok(doc, 'the record was made');
  assert.equal(doc.name, 'Amy Tan');
  assert.equal(doc.liveBook.rows.length, 2);
  assert.equal(doc.liveBook.rows[0].sub, 'science', 'the lesson\'s subject is stamped on each row');
  assert.equal(doc.liveBook.rows[0].lvl, 'P5');
  assert.equal(doc.liveBook.lessons.length, 1);
  assert.equal(doc.liveBook.lessons[0].wrong, 1);
  assert.deepEqual(doc.liveMistakes.map(m => m.id), ['live-' + EP + '-q1'], 'only the wrong answer is a mistake');
  assert.equal(doc.liveMistakes[0].v, 'wrong');
  assert.equal(doc.liveMistakes[0].src, 'live');
});

test('learn: sent again, a row is REPLACED — a mark changed to right leaves the mistakes', async () => {
  const h = harness();
  await h.call(learnBody([{ identity: 'r:famA_sA1', name: 'Amy Tan', rows: [learnRow('q1', 'wrong')] }]));
  await h.call(learnBody([{ identity: 'r:famA_sA1', name: 'Amy Tan', rows: [learnRow('q1', 'correct', { by: 'teacher' })] }]));
  const doc = h.db.store.get('studentProfiles/office-famA-sA1');
  assert.equal(doc.liveBook.rows.length, 1, 'never twice');
  assert.equal(doc.liveBook.rows[0].m, 'correct');
  assert.equal(doc.liveBook.rows[0].by, 'teacher');
  assert.deepEqual(doc.liveMistakes, []);
  assert.equal(doc.liveBook.lessons.length, 1);
});

test('learn: a joined Google account with a record gets it too; one without is not made', async () => {
  const db = fakeDb({ ...ROSTER, 'studentProfiles/kid1': { name: 'Amy (Google)', level: 'P5' } });
  const h = harness({ db });
  const res = await h.call(learnBody([
    { identity: 'r:famA_sA1', name: 'Amy Tan', uid: 'kid1', rows: [learnRow('q1', 'partial')] },
    { identity: 'g:anonXYZ123', name: 'Walk In', uid: 'anonXYZ123', rows: [learnRow('q1', 'wrong')] }
  ]));
  assert.equal(res.body.filed, 1);
  assert.deepEqual(res.body.skipped.map(s => s.identity), ['g:anonXYZ123'], 'an anonymous join with no record keeps its answers in the lesson record');
  assert.equal(h.db.store.get('studentProfiles/kid1').liveBook.rows[0].m, 'partial');
  assert.equal(h.db.store.get('studentProfiles/kid1').level, 'P5', 'the rest of the record is untouched');
  assert.equal(h.db.store.has('studentProfiles/anonXYZ123'), false);
});

test('learn: a walk-in\'s day record is filed; demo seats, trials, the teacher and other lessons never', async () => {
  const db = fakeDb({ ...ROSTER, 'studentProfiles/guest-20270113-abc123': { name: 'Zed', guest: true } });
  const h = harness({ db });
  const res = await h.call(learnBody([
    { identity: 'g:guest-20270113-abc123', name: 'Zed', uid: 'guest-20270113-abc123', rows: [learnRow('q1', 'wrong'), { ...learnRow('q2', 'wrong'), id: '123-q2' }] },
    { identity: 'g:demo-1', name: 'Demo', rows: [learnRow('q1', 'wrong')] },
    { identity: 't:teacher', name: 'T', rows: [learnRow('q1', 'wrong')] },
    { identity: 'g:trial-ABCD', name: 'Trial', rows: [learnRow('q1', 'wrong')] }
  ]));
  assert.equal(res.statusCode, 200);
  const z = h.db.store.get('studentProfiles/guest-20270113-abc123');
  assert.deepEqual(z.liveBook.rows.map(r => r.id), [EP + '-q1'], 'a row of another lesson is not this call\'s to file');
  assert.equal(h.db.store.has('studentProfiles/demo-1'), false);
  assert.equal(h.db.store.has('studentProfiles/trial-ABCD'), false);
  assert.deepEqual(res.body.skipped.map(s => s.identity), ['g:trial-ABCD']);
});

test('learn: the pure pieces — rows cleaned, a prediction never a mistake, the book capped', () => {
  assert.equal(lc.cleanLearnRow({ id: 'x' }, { epoch: EP }), null);
  const r = lc.cleanLearnRow({ ...learnRow('q9', 'wrong'), pred: true, q: 'x'.repeat(2000), by: 'evil' }, { epoch: EP, sub: 'math', lvl: 'P4', slot: SLOT });
  assert.equal(r.q.length <= lc.LEARN_LIMITS.q + 1, true);
  assert.equal(r.by, '');
  assert.equal(r.sub, 'math');
  assert.equal(lc.learnIsMistake(r), false, 'a prediction is a guess, not a mistake');
  assert.equal(lc.cleanLearnQuestion({ kind: 'mcq', text: 'x', options: ['only one'] }), null);
  let book = {};
  for (let i = 0; i < lc.LEARN_LIMITS.rows + 20; i++) {
    const rows = [lc.cleanLearnRow({ ...learnRow('q' + i, 'wrong'), at: EP + i }, { epoch: EP })];
    book = { ...book, ...lc.mergeLiveBook(book, rows, { epoch: EP, slot: SLOT, slotLabel: 'x', at: EP }, EP) };
  }
  assert.equal(book.liveBook.rows.length, lc.LEARN_LIMITS.rows);
  assert.ok(book.liveMistakes.length <= lc.LEARN_LIMITS.mistakes);
  assert.equal(book.liveBook.rows[0].qid, 'q' + (lc.LEARN_LIMITS.rows + 19), 'the newest kept');
});

/* ---------- 🎛 v1.228.0: who may unmute / turn a camera on ---------- */
test('perms: pure rules — an exception beats the class rule, all clears exceptions', () => {
  const st = { perms: {}, classPerms: { mic: false, cam: false } };
  assert.deepEqual(lc.sourcesFor(st, 'r:a'), ['camera', 'microphone']);
  let c = lc.applyPermChange(st, { kind: 'mic', identity: 'r:a', allow: false });
  assert.deepEqual(c.perms, { 'r:a': { mic: 'block' } });
  assert.deepEqual(lc.sourcesFor({ ...st, ...c }, 'r:a'), ['camera']);
  c = lc.applyPermChange({ ...st, ...c }, { kind: 'cam', identity: 'r:a', allow: false });
  assert.deepEqual(lc.sourcesFor({ ...st, ...c }, 'r:a'), []);
  const g = lc.grantsFor('student', 'room1', []);
  assert.equal(g.canPublish, false, 'nothing allowed is canPublish false (an empty source list means every source to LiveKit)');
  assert.equal(g.canPublishData, true, 'answers still flow');
  assert.deepEqual(lc.grantsFor('student', 'room1', ['microphone']).canPublishSources, ['microphone']);
  assert.deepEqual(lc.grantsFor('student', 'room1').canPublishSources, ['camera', 'microphone'], 'no list = as before');
  const locked = lc.applyPermChange({ ...st, ...c }, { kind: 'mic', all: true, allow: false });
  assert.deepEqual(locked.classPerms, { mic: true, cam: false });
  assert.deepEqual(locked.perms, { 'r:a': { cam: 'block' } }, 'the class rule drops every mic exception, keeps the camera one');
  const one = lc.applyPermChange({ ...st, ...locked }, { kind: 'mic', identity: 'r:b', allow: true });
  assert.equal(lc.permAllowed({ ...st, ...one }, 'r:b', 'mic'), true, 'allowed one by one while the class is locked');
  assert.equal(lc.permAllowed({ ...st, ...one }, 'r:c', 'mic'), false);
  const back = lc.applyPermChange({ ...st, ...one }, { kind: 'mic', identity: 'r:b', allow: null });
  assert.equal(lc.permAllowed({ ...st, ...back }, 'r:b', 'mic'), false, 'null goes back to the class rule');
  assert.equal(lc.applyPermChange(st, { kind: 'mic', identity: 't:teacher', allow: false }), null, 'never the teacher');
  assert.equal(lc.applyPermChange(st, { kind: 'screen', identity: 'r:a', allow: false }), null);
  assert.deepEqual(lc.cleanPerms({ 'r:a': { mic: 'nope' }, 't:x': { mic: 'block' }, 'r:b': { cam: 'allow' } }), { 'r:b': { cam: 'allow' } });
});

test('allow: blocking a microphone mutes it, updates LiveKit and the next token', async () => {
  const db = fakeDb(ROSTER);
  const h = harness({ db });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: SLOT });
  assert.equal((await h.call({ action: 'allow', identity: 'r:famA_sA1', kind: 'mic', allow: false }, { as: studentUser })).statusCode, 403, 'teacher only');
  h.current.user = teacherUser;
  h.lk.setParticipants([
    { identity: 't:teacher', tracks: [{ sid: 'TR_t', source: 'MICROPHONE' }] },
    { identity: 'r:famA_sA1', tracks: [{ sid: 'TR_a', source: 'MICROPHONE' }, { sid: 'TR_ac', source: 'CAMERA' }] },
    { identity: 'r:famB_sB1', tracks: [{ sid: 'TR_b', source: 'MICROPHONE' }] }
  ]);
  const res = await h.call({ action: 'allow', identity: 'r:famA_sA1', kind: 'mic', allow: false }, { as: teacherUser });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.perms, { 'r:famA_sA1': { mic: 'block' } });
  assert.equal(res.body.muted, 1);
  const upd = h.lk.calls.filter(c => c.method === 'UpdateParticipant');
  assert.equal(upd.length, 1, 'only that student');
  assert.equal(upd[0].body.identity, 'r:famA_sA1');
  assert.deepEqual(upd[0].body.permission.can_publish_sources, ['CAMERA']);
  assert.equal(upd[0].body.permission.can_publish_data, true);
  const muted = h.lk.calls.filter(c => c.method === 'MutePublishedTrack').map(c => c.body.track_sid);
  assert.deepEqual(muted, ['TR_a']);
  // Their next token carries it.
  h.lk.setParticipants([]);
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(tok.statusCode, 200);
  const claims = lc.readAccessToken(tok.body.token, SECRET);
  assert.deepEqual(claims.video.canPublishSources, ['camera']);
  // The class rule: every microphone locked, then one allowed.
  h.current.user = teacherUser;
  h.lk.setParticipants([{ identity: 'r:famB_sB1', tracks: [{ sid: 'TR_b', source: 'MICROPHONE' }] }]);
  const all = await h.call({ action: 'allow', all: true, kind: 'mic', allow: false }, { as: teacherUser });
  assert.deepEqual(all.body.classPerms, { mic: true, cam: false });
  assert.deepEqual(all.body.perms, {});
  const status = await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  assert.deepEqual(status.body.classPerms, { mic: true, cam: false }, 'the teacher is told on a reopen');
  assert.equal((await h.call({ action: 'allow', all: true, kind: 'mic', allow: null }, { as: teacherUser })).statusCode, 400, 'the class has no "default" to go back to');
  assert.equal((await h.call({ action: 'allow', identity: 'r:x', kind: 'nose', allow: true }, { as: teacherUser })).statusCode, 400);
});

/* ---------- 🔕 👥 v1.259.0: student messages on / off, classmates ---------- */
test('🔕 chat rules: defaults, changes, only booleans count', () => {
  assert.deepEqual(lc.cleanChatRules(null), { students: true, peers: false }, 'students may message the teacher, never each other');
  assert.deepEqual(lc.cleanChatRules({ students: 'no', peers: 'yes' }), { students: true, peers: false });
  assert.deepEqual(lc.applyChatChange(null, { students: false }), { students: false, peers: false });
  assert.deepEqual(lc.applyChatChange({ students: false }, { peers: true }), { students: false, peers: true }, 'one switch leaves the other');
  assert.deepEqual(lc.applyChatChange({ students: false, peers: true }, { students: true }), { students: true, peers: true });
  assert.equal(lc.applyChatChange({}, {}), null);
  assert.equal(lc.applyChatChange({}, { students: 'off' }), null);
});

test('🔕 chat: teacher only, kept on the class, in every token, reset by a new class', async () => {
  const db = fakeDb(ROSTER);
  const h = harness({ db });
  await h.call(KEYS);
  assert.equal((await h.call({ action: 'chat', students: false }, { as: teacherUser })).statusCode, 409, 'no class, nothing to switch');
  await h.call({ action: 'open', slot: SLOT });
  assert.equal((await h.call({ action: 'chat', students: false }, { as: studentUser })).statusCode, 403, 'a student can never change it');
  h.current.user = teacherUser;
  const off = await h.call({ action: 'chat', students: false }, { as: teacherUser });
  assert.equal(off.statusCode, 200);
  assert.deepEqual(off.body.chatRules, { students: false, peers: false });
  assert.equal(h.lk.calls.filter(c => c.method === 'UpdateParticipant').length, 0, 'no one\'s microphone or camera is touched');
  const peers = await h.call({ action: 'chat', peers: true }, { as: teacherUser });
  assert.deepEqual(peers.body.chatRules, { students: false, peers: true });
  assert.equal((await h.call({ action: 'chat', peers: 'maybe' }, { as: teacherUser })).statusCode, 400);
  // A student who (re)joins is told by the server, not by their own page.
  h.lk.setParticipants([]);
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: studentUser });
  assert.equal(tok.statusCode, 200);
  assert.deepEqual(tok.body.chatRules, { students: false, peers: true });
  // The teacher's reload gets it back too, and the mic rules are untouched.
  h.current.user = teacherUser;
  const re = await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  assert.deepEqual(re.body.chatRules, { students: false, peers: true });
  assert.deepEqual(re.body.classPerms, { mic: false, cam: false });
  const on = await h.call({ action: 'chat', students: true }, { as: teacherUser });
  assert.deepEqual(on.body.chatRules, { students: true, peers: true }, 'turning messages back on is one press');
  // A mic rule change keeps the message rules.
  await h.call({ action: 'allow', all: true, kind: 'mic', allow: false }, { as: teacherUser });
  const again = await h.call({ action: 'open', slot: SLOT }, { as: teacherUser });
  assert.deepEqual(again.body.chatRules, { students: true, peers: true });
  // A brand-new class starts with the defaults.
  const fresh = await h.call({ action: 'open', slot: SLOT, fresh: true }, { as: teacherUser });
  assert.deepEqual(fresh.body.chatRules, { students: true, peers: false });
});

/* ---------- 🎟 v1.234.0: a guest is never asked to register ---------- */
test('🎟 a child /office has no level for is given the lesson\'s, so the profile is always complete', async () => {
  const h = harness({ clock: { t: WED_1720 } });
  const fam = h.db.store.get('officeFamilies/famA');
  h.db.store.set('officeFamilies/famA', { ...fam, students: fam.students.map(s => s.id === 'sA1' ? { ...s, level: '' } : s) });
  const res = await letIn(h, { id: 'famA_sA1' }, anonUser);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.me.level, 'P5', 'the lesson (WED-2, P5 Science) decides');
  assert.equal(res.body.me.subject, 'science');
  const row = h.db.store.get('studentProfiles/office-famA-sA1');
  assert.equal(row.level, 'P5');
  assert.equal(row.subject, 'science');
  assert.equal(row.tutorOnboard.students[0].level, 'P5');
});

/* ---------- 🛋 the waiting room: children come in before the teacher (v1.239.0) ---------- */
test('🛋 lobbyFor: the lesson an early child waits for, the next one when too early, never one already taught', () => {
  const taught = new Set(['WED-1', 'WED-2']);
  const at1615 = Date.UTC(2027, 0, 13, 8, 15);
  const pick = lc.lobbyFor(at1615, 10, taught, null, '');
  assert.equal(pick.slot, 'WED-2', 'the 5pm lesson opens from 4pm (an hour, whatever the saved 10)');
  assert.equal(pick.opensAt, Date.UTC(2027, 0, 13, 8, 0));
  assert.ok(pick.until > Date.UTC(2027, 0, 13, 10, 45), 'kept until after the lesson ends');
  const noon = lc.lobbyFor(Date.UTC(2027, 0, 13, 4, 0), 10, new Set(['WED-2']), null, '');
  assert.equal(noon.slot, undefined);
  assert.equal(noon.next.slot, 'WED-2');
  assert.equal(noon.next.opensAt, Date.UTC(2027, 0, 13, 8, 0));
  const ended = lc.lobbyFor(at1615, 10, taught, { slot: 'WED-2', startedAt: Date.UTC(2027, 0, 13, 8, 5), closedAt: Date.UTC(2027, 0, 13, 8, 10) }, '');
  assert.equal(ended.slot, undefined, 'the teacher already opened and ended it');
  assert.equal(lc.lobbyFor(Date.UTC(2027, 0, 13, 10, 0), 10, taught, null, '').slot, undefined, 'half an hour after the start the teacher is not coming');
  assert.equal(lc.lobbyFor(at1615, 10, new Set(), null, 'WED-2').slot, 'WED-2', 'a trial booking names its own lesson');
  assert.equal(lc.doorOpen({ lobby: true }), true);
  assert.equal(lc.doorOpen({ waitRoom: true }), true);
  assert.equal(lc.doorOpen({}), false);
});

test('🛋 a child arriving before the teacher opens the waiting room; the teacher walks into the same room', async () => {
  const clock = { t: Date.UTC(2027, 0, 13, 8, 20) };   // 4:20pm, the 5pm class
  const db = fakeDb(ROSTER);
  const h = harness({ db, clock });
  await h.call(KEYS);
  assert.equal((await h.call({ action: 'status' }, { as: anonUser })).body.open, false);
  const lob = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(lob.statusCode, 200);
  assert.equal(lob.body.lobbyOpened, true);
  assert.equal(lob.body.open, true);
  assert.equal(lob.body.lobby, true);
  assert.equal(lob.body.slot, SLOT);
  assert.equal(db.store.get('liveClassRooms/main').lobby, true, 'the mirror brings every waiting child in');
  const again = await h.call({ action: 'lobby' }, { as: studentUser });
  assert.equal(again.body.lobbyOpened, false);
  assert.equal(again.body.epoch, lob.body.epoch, 'the second child finds the same room');
  const st = await h.call({ action: 'status' }, { as: anonUser });
  assert.equal(st.body.gate.open, true, 'no door to wait at: they are early on purpose');
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  assert.equal(tok.body.lobby, true);
  // A make-up child from another day's class still comes in only as a make-up would.
  assert.equal((await h.call({ action: 'roster' }, { as: anonUser })).body.students.length >= 1, true);
  // The teacher starts the class 10 minutes late, even pressing "new class".
  clock.t = Date.UTC(2027, 0, 13, 9, 10);
  const opened = await h.call({ action: 'open', slot: SLOT, fresh: true }, { as: teacherUser });
  assert.equal(opened.body.epoch, lob.body.epoch, 'the same room: nobody waiting is thrown out');
  assert.equal(opened.body.lobby, false);
  assert.equal(opened.body.startedAt, clock.t, 'the lesson counts from when the teacher came');
  assert.equal(opened.body.gate.open, true);
  const state = db.store.get('ansKeyLiveClassState/main');
  assert.equal(state.teacherUid, teacherUser.uid);
  assert.equal(state.waitRoom, true);
  assert.equal(db.store.get('liveClassRooms/main').lobby, false);
  // Late children still come in.
  assert.equal((await h.call({ action: 'token', pick: { kind: 'roster', id: 'famB_sB1' } }, { as: studentUser })).statusCode, 200);
  // Ended: the taught lesson never reopens by itself.
  await h.call({ action: 'close' }, { as: teacherUser });
  const after = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(after.body.open, false);
  assert.equal(after.body.lobbyOpened, false);
});

test('🛋 too early: when the waiting room opens; an untaken one closes by itself without a register', async () => {
  const clock = { t: Date.UTC(2027, 0, 13, 4, 0) };   // noon
  const db = fakeDb(ROSTER);
  const h = harness({ db, clock });
  await h.call(KEYS);
  const early = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(early.body.open, false);
  assert.equal(early.body.next.slot, SLOT);
  assert.equal(early.body.next.opensAt, Date.UTC(2027, 0, 13, 8, 0));
  assert.match(early.body.next.label, /\S/);
  assert.equal((await h.call({ action: 'lobby' }, { as: teacherUser })).body.lobbyOpened, false, 'the teacher never opens a waiting room by visiting');
  clock.t = Date.UTC(2027, 0, 13, 8, 30);
  assert.equal((await h.call({ action: 'lobby' }, { as: anonUser })).body.lobbyOpened, true);
  // Nobody came to teach: long after the lesson it is closed, mirror too.
  clock.t = Date.UTC(2027, 0, 13, 12, 0);
  const st = await h.call({ action: 'status' }, { as: anonUser });
  assert.equal(st.body.open, false);
  assert.equal(db.store.get('liveClassRooms/main').open, false);
  // A teacher closing a waiting room by hand takes no register (no catch-up emails).
  clock.t = Date.UTC(2027, 0, 13, 8, 30);
  db.store.set('ansKeyLiveClassState/main', { ...db.store.get('ansKeyLiveClassState/main'), open: false, closedAt: 0, slot: '' });
  assert.equal((await h.call({ action: 'lobby' }, { as: anonUser })).body.lobbyOpened, true);
  const closed = await h.call({ action: 'close' }, { as: teacherUser });
  assert.equal(closed.statusCode, 200);
  assert.equal(closed.body.attendance, undefined);
});

test('🛋 a trial child arriving early opens the waiting room for their own lesson', async () => {
  const db = trialDb();
  const clock = { t: Date.UTC(2027, 0, 13, 8, 20) };
  const h = harness({ db, clock });
  await h.call(KEYS);
  const code = 'ABC234.' + TRIAL_MAC;
  const lob = await h.call({ action: 'lobby', trial: code }, { as: anonUser });
  assert.equal(lob.body.lobbyOpened, true);
  assert.equal(lob.body.slot, TRIAL_BOOKING.slot);
  const tr = await h.call({ action: 'trial', code }, { as: anonUser });
  assert.equal(tr.body.gate.open, true);
  assert.equal(tr.body.wrongClass, '');
  assert.equal((await h.call({ action: 'token', pick: { kind: 'trialpass', code } }, { as: anonUser })).statusCode, 200);
});

/* ---------- 📅 /live always points at the nearest lesson (v1.257.0) ---------- */
test('📅 lobbyFor: nothing more today gives the next taught lesson on a later day', () => {
  const taught = new Set(['WED-2', 'FRI-2']);
  // Wednesday 10pm: today's lesson is over, Friday 5pm is next.
  const wedNight = lc.lobbyFor(Date.UTC(2027, 0, 13, 14, 0), 10, taught, null, '');
  assert.equal(wedNight.slot, undefined);
  assert.equal(wedNight.next.slot, 'FRI-2');
  assert.equal(wedNight.next.startsAt, Date.UTC(2027, 0, 15, 9, 0), 'Friday 15 Jan, 5pm Singapore');
  assert.equal(wedNight.next.opensAt, Date.UTC(2027, 0, 15, 8, 0), 'the waiting room an hour before');
  // Saturday: the week wraps to next Wednesday.
  const sat = lc.lobbyFor(Date.UTC(2027, 0, 16, 2, 0), 10, taught, null, '');
  assert.equal(sat.next.slot, 'WED-2');
  assert.equal(sat.next.startsAt, Date.UTC(2027, 0, 20, 9, 0));
  // Wednesday after the lesson, with only WED-2 taught: the same weekday next week.
  assert.equal(lc.lobbyFor(Date.UTC(2027, 0, 13, 14, 0), 10, new Set(['WED-2']), null, '').next.startsAt, Date.UTC(2027, 0, 20, 9, 0));
  // Today's later lesson still comes first.
  assert.equal(lc.lobbyFor(Date.UTC(2027, 0, 13, 4, 0), 10, taught, null, '').next.slot, 'WED-2');
  assert.equal(lc.lobbyFor(Date.UTC(2027, 0, 13, 14, 0), 10, new Set(), null, '').next, null, 'no lessons at all: nothing to wait for');
});

test('📅 classStale and wrongDayClass', () => {
  const wed1500 = Date.UTC(2027, 0, 13, 7, 0);
  const open = { open: true, startedAt: wed1500, slot: 'WED-2', letIn: false };
  assert.equal(lc.classStale(open, wed1500 + 3600000), false, 'a lesson running now');
  assert.equal(lc.classStale(open, wed1500 + 9 * 3600000), true, 'open for over eight hours');
  assert.equal(lc.classStale({ ...open, startedAt: Date.UTC(2027, 0, 13, 13, 0) }, Date.UTC(2027, 0, 13, 16, 30)), true, 'started 9pm, now past midnight in Singapore');
  assert.equal(lc.classStale({ ...open, lobby: true }, wed1500 + 9 * 3600000), false, 'a waiting room keeps its own clock (lobbyUntil)');
  assert.equal(lc.classStale({ ...open, open: false }, wed1500 + 9 * 3600000), false);
  const mon = { open: true, startedAt: wed1500, slot: 'MON-1', letIn: false };
  assert.equal(lc.wrongDayClass(mon, wed1500, 60), true, 'Monday\'s lesson on a Wednesday: nobody can come in');
  assert.equal(lc.wrongDayClass({ ...mon, letIn: true }, wed1500, 60), false, 'the teacher let them in');
  assert.equal(lc.wrongDayClass({ ...mon, waitRoom: true }, wed1500, 60), false);
  assert.equal(lc.wrongDayClass({ ...mon, slot: 'WED-2' }, wed1500, 60), false, 'today\'s lesson, only early');
  assert.equal(lc.wrongDayClass({ ...mon, slot: '' }, wed1500, 60), false, 'no slot, no door');
});

test('📅 a class opened for another day\'s lesson follows the lesson that is on when a child comes', async () => {
  // Wednesday 2:54pm: the teacher starts a class and Monday's lesson is picked.
  const clock = { t: Date.UTC(2027, 0, 13, 6, 54) };
  const db = fakeDb(ROSTER);
  const h = harness({ db, clock });
  await h.call(KEYS);
  const opened = await h.call({ action: 'open', slot: 'MON-1' }, { as: teacherUser });
  assert.equal(opened.body.gate.reason, 'other_day');
  // Too early for today's 5pm lesson: the child is told when it is, not "not today".
  clock.t = Date.UTC(2027, 0, 13, 7, 0);
  const early = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(early.body.lobbyOpened, false);
  assert.equal(early.body.wrongDay, true);
  assert.equal(early.body.next.slot, 'WED-2');
  assert.equal(early.body.next.opensAt, Date.UTC(2027, 0, 13, 8, 0));
  assert.equal(db.store.get('ansKeyLiveClassState/main').slot, 'MON-1', 'nothing moved yet');
  // 4:10pm: the waiting window of the 5pm lesson. The open class follows it.
  clock.t = Date.UTC(2027, 0, 13, 8, 10);
  const moved = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(moved.body.lobbyOpened, true);
  assert.equal(moved.body.moved, true);
  assert.equal(moved.body.slot, 'WED-2');
  assert.equal(moved.body.epoch, opened.body.epoch, 'the same room: the teacher in it stays');
  assert.equal(db.store.get('liveClassRooms/main').slot, 'WED-2', 'the mirror says which lesson');
  const st = await h.call({ action: 'status' }, { as: anonUser });
  assert.equal(st.body.gate.open, true, 'children come in');
  const tok = await h.call({ action: 'token', pick: { kind: 'roster', id: 'famA_sA1' } }, { as: anonUser });
  assert.equal(tok.statusCode, 200);
  // A second child finds it already moved.
  const again = await h.call({ action: 'lobby' }, { as: studentUser });
  assert.equal(again.body.lobbyOpened, false);
  assert.equal(again.body.slot, 'WED-2');
});

test('📅 a class the teacher let students into is never moved; one left open from yesterday closes by itself', async () => {
  const clock = { t: Date.UTC(2027, 0, 13, 6, 54) };
  const db = fakeDb(ROSTER);
  const h = harness({ db, clock });
  await h.call(KEYS);
  await h.call({ action: 'open', slot: 'MON-1' }, { as: teacherUser });
  await h.call({ action: 'letin', on: true }, { as: teacherUser });
  clock.t = Date.UTC(2027, 0, 13, 8, 10);
  const kept = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(kept.body.slot, 'MON-1', 'a moved lesson the teacher opened the door for');
  assert.equal(kept.body.lobbyOpened, false);
  // Never ended. The next day at 4:10pm (Thursday): it is closed by the visit.
  clock.t = Date.UTC(2027, 0, 14, 8, 10);
  const st = await h.call({ action: 'status' }, { as: anonUser });
  assert.equal(st.body.open, false, 'left open since yesterday');
  assert.equal(db.store.get('liveClassRooms/main').open, false, 'the mirror too');
  const next = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(next.body.lobbyOpened, false, 'no Thursday lesson on the roster');
  assert.equal(next.body.next.slot, 'FRI-2', 'Friday 5pm is the nearest lesson');
  assert.match(next.body.next.label, /Fri/);
  // Friday 4:10pm: the waiting room opens by itself, as before.
  clock.t = Date.UTC(2027, 0, 15, 8, 10);
  const fri = await h.call({ action: 'lobby' }, { as: anonUser });
  assert.equal(fri.body.lobbyOpened, true);
  assert.equal(fri.body.slot, 'FRI-2');
});
