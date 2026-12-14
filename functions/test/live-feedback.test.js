'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveClassService } = require('../live-class');

const epoch = Date.UTC(2026, 11, 1);
const teacher = { uid: 'teacher', isTeacher: true };
const profilePath = 'studentProfiles/office-group-child';

// Exercise the service actions against a local profile and outbox. No live
// accounts, LiveKit configuration or email transport are involved.
function classroom() {
  const store = new Map([[profilePath, {}]]);
  const writes = [];
  const db = {
    collection: name => ({ doc: id => name + '/' + id }),
    runTransaction: async fn => fn({
      get: async path => ({ exists: store.has(path), data: () => store.get(path) }),
      set(path, data, options) {
        writes.push([path, data]);
        // Firestore merges nested maps, replacing array fields in full.
        function merge(before, patch) {
          const result = { ...before };
          for (const [key, value] of Object.entries(patch)) {
            result[key] = value && typeof value === 'object' && !Array.isArray(value)
              ? merge(before?.[key], value) : value;
          }
          return result;
        }
        store.set(path, options?.merge ? merge(store.get(path), data) : data);
      }
    })
  };
  const { action } = createLiveClassService({ db, now: () => epoch + 100000 });
  return { action, writes, store };
}

test('a live report embeds only inline image data and deduplicates retries', async () => {
  const { action, writes } = classroom();
  const message = { action: 'report', epoch, requestId: 'report-123456789-1', to: ['family@example.com'],
    html: '<img src="cid:work-q1">', text: 'Q1', images: [{ cid: 'work-q1', mime: 'image/png', data: 'iVBORw0KGgo=' }] };
  const first = await action(teacher, message);
  assert.equal(first.sent, true);
  assert.equal((await action(teacher, message)).id, first.id);
  const queued = writes.filter(([path]) => path.startsWith('mail/'));
  assert.equal(queued.length, 1);
  const picture = queued[0][1].message.attachments[0];
  assert.equal(picture.content, message.images[0].data);
  assert.equal(picture.cid, 'work-q1');
  assert.equal(picture.encoding, 'base64');
  assert.equal(picture.contentDisposition, 'inline');
  await assert.rejects(action(teacher, { ...message, images: [{ path: 'https://example.com' }] }), { status: 400 });
  await assert.rejects(action({ isTeacher: false }, message), { status: 403 });
});

test('profiles keep lesson references, the AI explanation and a Firestore-compatible cloze', async () => {
  const { action, store } = classroom();
  for (const ep of [epoch, epoch + 100]) {
    const row = { id: ep + '-q1', ep, qid: 'q1', at: ep + 500, n: 1, k: 'cloze', q: 'Heat', ans: 'melts', mine: 'liquefies',
      m: 'correct', by: 'teacher', confirmed: true, system: 'partial', why: 'Name the process.', comment: 'Reviewed in class',
      kq: { kind: 'cloze', text: 'Heat', parts: ['It ', 0, '.'], keys: [['melts', 'liquefies']] } };
    const result = await action(teacher, { action: 'learn', epoch: ep, people: [{ identity: 'r:group_child', rows: [row] }] });
    assert.equal(result.filed, 1);
  }
  const profile = store.get(profilePath);
  assert.deepEqual(Object.keys(profile.liveLessonRefs), [String(epoch), String(epoch + 100)]);
  const row = profile.liveBook.rows[0];
  assert.deepEqual([row.by, row.system, row.why, row.comment, row.confirmed], ['teacher', 'partial', 'Name the process.', 'Reviewed in class', true]);
  assert.deepEqual(row.kq.keys, [{ words: ['melts', 'liquefies'] }]);
  assert.equal(row.kq.parts[0], 'It ');
});
