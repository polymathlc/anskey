'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFruits, luckyPick, drawOdds, weekOf, leadersOf, cleanBoardName } = require('../poly-fruits');

// Same in-memory Firestore stand-in as poly-fruits.test.js, with a clock.
function makeBoard(start = Date.parse('2026-12-16T02:00:00Z')) {   // Wed 16 Dec, 10 am in Singapore
  const docs = new Map();
  let queue = Promise.resolve();
  let now = start;
  const db = {
    collection: () => ({ doc: path => ({ path, get: async () => ({
      exists: docs.has(path), data: () => structuredClone(docs.get(path))
    }) }) }),
    runTransaction(fn) {
      const result = queue.then(() => fn({
        get: ref => ref.get(), set: (ref, value) => docs.set(ref.path, value)
      }));
      queue = result.catch(() => {});
      return result;
    }
  };
  const fruits = createFruits(db, 'test', (_, code) => { throw Error(code); }, () => false, () => now);
  let lesson = 0;
  return {
    docs, fruits,
    at: iso => { now = Date.parse(iso); },
    later: hours => { now += hours * 3600000; },
    // A lesson that started "now": its epoch is the start time, like the live class.
    lesson: () => { lesson = now + (++lesson % 1000); return lesson; },
    mark: (uid, name, epoch, correct) => fruits.record(uid, 'seat-' + uid, epoch,
      Array.from({ length: correct }, (_, i) => ({ qid: String(i), m: 'correct', confirmed: true })), name),
    run: (uid, op = 'view', args = {}) => fruits.action({ uid }, { op, ...args }),
    teacher: () => fruits.action({ uid: 'teacher', isTeacher: true }, { op: 'board' })
  };
}

test('weeks run Monday to Sunday in Singapore time', () => {
  // Sunday 20 Dec 23:30 in Singapore is still that week.
  assert.deepEqual(weekOf(Date.parse('2026-12-20T15:30:00Z')),
    ['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20']);
  // Monday 21 Dec 00:10 in Singapore (Sunday 16:10 UTC) starts a new week.
  assert.equal(weekOf(Date.parse('2026-12-20T16:10:00Z'))[0], '2026-12-21');
});

test('ties share the day; a zero day has no winner', () => {
  assert.deepEqual(leadersOf({ a: 3, b: 5, c: 5 }), { top: 5, uids: ['b', 'c'] });
  assert.deepEqual(leadersOf({ a: 0 }), { top: 0, uids: [] });
  assert.deepEqual(leadersOf(undefined), { top: 0, uids: [] });
  assert.equal(cleanBoardName('  <b>Ava</b>\n Tan '), 'bAva/b Tan');
  assert.equal(cleanBoardName(''), 'Student');
});

test('confirmed answers count on the lesson day, corrections included', async () => {
  const b = makeBoard();
  const e = b.lesson();
  await b.mark('ava', 'Ava', e, 4);
  await b.mark('ben', 'Ben', e, 2);
  await b.mark('ava', 'Ava', e, 4);                      // a resend counts once
  let day = b.docs.get('poly-day-2026-12-16');
  assert.deepEqual(day.scores, { ava: 4, ben: 2 });
  assert.deepEqual(day.names, { ava: 'Ava', ben: 'Ben' });
  await b.fruits.record('ava', 'seat-ava', e, [{ qid: '0', m: 'wrong', confirmed: true }], 'Ava');
  day = b.docs.get('poly-day-2026-12-16');
  assert.equal(day.scores.ava, 3);
  // A correction made after midnight stays on the lesson's day.
  b.later(20);
  await b.fruits.record('ben', 'seat-ben', e, [0, 1, 2, 3, 4].map(i => ({ qid: String(i), m: 'correct', confirmed: true })), 'Ben');
  assert.equal(b.docs.get('poly-day-2026-12-16').scores.ben, 5);
  assert.equal(b.docs.has('poly-day-2026-12-17'), false);
});

test('the day\'s top scorer gets exactly one lucky draw after midnight', async () => {
  const b = makeBoard();
  const e = b.lesson();
  await b.mark('ava', 'Ava', e, 6);
  await b.mark('ben', 'Ben', e, 6);
  await b.mark('cal', 'Cal', e, 2);
  // Same day: nobody has won yet.
  assert.equal((await b.run('ava')).lucky, 0);
  b.later(15);                                            // Thursday 1 am in Singapore
  const ava = await b.run('ava');
  assert.equal(ava.lucky, 1);
  assert.deepEqual(ava.luckyDays, ['2026-12-16']);
  assert.equal((await b.run('ava')).lucky, 1);            // checking again adds nothing
  assert.equal((await b.run('ben')).lucky, 1);            // a tie: both win
  assert.equal((await b.run('cal')).lucky, 0);
  // Several missed days are all paid out, but never more than once.
  b.at('2026-12-19T02:00:00Z');
  const e2 = b.lesson();
  await b.mark('cal', 'Cal', e2, 9);
  b.at('2026-12-22T02:00:00Z');
  assert.equal((await b.run('cal')).lucky, 1);
  assert.equal((await b.run('ava')).lucky, 1);
});

test('a lucky draw is free, adds a new fruit and is used up', async () => {
  const b = makeBoard();
  await b.mark('ava', 'Ava', b.lesson(), 3);
  b.later(15);
  let w = await b.run('ava');
  assert.equal(w.balance, 30);
  await assert.rejects(b.run('ben', 'lucky', { revision: 0 }), /no_lucky/);
  const after = await b.run('ava', 'lucky', { revision: w.revision });
  assert.equal(after.lucky, 0);
  assert.equal(after.balance, 30);
  assert.equal(after.owned.length, 2);
  assert.equal(after.equipped, after.owned[1]);
  assert.ok(![22, 23, 24].includes(after.equipped));
  await assert.rejects(b.run('ava', 'lucky', { revision: after.revision }), /no_lucky/);
});

test('with every market fruit owned, the lucky draw pays a draw\'s worth of Beli', async () => {
  const b = makeBoard();
  await b.mark('ava', 'Ava', b.lesson(), 1);
  const all = Array.from({ length: 26 }, (_, i) => i).filter(i => ![22, 23, 24].includes(i));
  b.later(15);
  await b.run('ava');
  const wallet = b.docs.get('poly-wallet-ava');
  b.docs.set('poly-wallet-ava', { ...wallet, owned: all });
  const w = await b.run('ava');
  const after = await b.run('ava', 'lucky', { revision: w.revision });
  assert.equal(after.balance, w.balance + 50);
  assert.equal(after.lucky, 0);
});

test('lucky odds of a Rare or better are exactly twice a normal draw', () => {
  // Fresh account: 17 of 22 market fruits left are Rare or better.
  const fresh = drawOdds([0]);
  assert.equal(fresh.normal, 17 / 22);
  assert.equal(fresh.lucky, 1);
  // Only commons and two rares left: 2/7 becomes 4/7.
  const owned = [0, ...Array.from({ length: 26 }, (_, i) => i).filter(i => i >= 6 && ![6, 7].includes(i))];
  const odds = drawOdds(owned);
  assert.equal(odds.normal, 2 / 7);
  assert.equal(odds.lucky, 4 / 7);
  // Count the draws with a fixed sequence of rolls across the whole range.
  const pool = [1, 2, 3, 4, 5, 6, 7];
  let rare = 0, n = 0;
  for (let r = 0; r < 1000000; r += 997) {
    const rolls = [r, 0];
    const pick = luckyPick(pool, () => rolls.shift());
    if (pick >= 6) rare++;
    n++;
  }
  assert.ok(Math.abs(rare / n - 4 / 7) < 0.01, 'lucky rare rate ' + rare / n);
  // Nothing rare left: commons only; nothing common left: rares only.
  assert.ok(luckyPick([1, 2], () => 0) < 6);
  assert.ok(luckyPick([9, 10], n => n - 1) >= 6);
});

test('the leaderboard is teacher-only and shows the week, today and yesterday\'s winners', async () => {
  const b = makeBoard(Date.parse('2026-12-15T10:00:00Z'));   // Tue 15 Dec, 6 pm
  const tue = b.lesson();
  await b.mark('ava', 'Ava', tue, 5);
  await b.mark('ben', 'Ben', tue, 3);
  b.at('2026-12-16T10:00:00Z');                               // Wed 16 Dec
  const wed = b.lesson();
  await b.mark('ben', 'Ben', wed, 7);
  await b.mark('cal', 'Cal', wed, 1);
  await assert.rejects(b.fruits.action({ uid: 'ava' }, { op: 'board' }), /teacher_only/);
  const board = await b.teacher();
  assert.equal(board.today, '2026-12-16');
  assert.deepEqual(board.week, { start: '2026-12-14', end: '2026-12-20' });
  assert.deepEqual(board.todayRanking.map(r => [r.name, r.points]), [['Ben', 7], ['Cal', 1]]);
  assert.deepEqual(board.yesterday, { day: '2026-12-15', top: 5, winners: ['Ava'] });
  assert.deepEqual(board.standings.map(r => [r.name, r.points, r.wins]), [['Ben', 10, 0], ['Ava', 5, 1], ['Cal', 1, 0]]);
  const tuesday = board.days.find(d => d.day === '2026-12-15');
  assert.deepEqual([tuesday.done, tuesday.leaders, tuesday.top], [true, ['Ava'], 5]);
  const today = board.days.find(d => d.today);
  assert.deepEqual([today.done, today.leaders], [false, ['Ben']]);
  assert.ok(board.standings.every(r => r.id.length <= 6), 'no full account ids');
  // Monday shows Sunday's winner from the week before.
  b.at('2026-12-20T10:00:00Z');
  await b.mark('ava', 'Ava', b.lesson(), 2);
  b.at('2026-12-21T02:00:00Z');
  const monday = await b.teacher();
  assert.deepEqual(monday.yesterday.winners, ['Ava']);
  assert.deepEqual(monday.standings, []);
});
