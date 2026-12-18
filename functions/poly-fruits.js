'use strict';

const { huntService, dropOnly, summary } = require('./poly-hunt');
const { randomInt } = require('node:crypto');

// Stable indices shared with student/poly-game.js. Append only.
const ids = [
  'spark','foam','briar','cinder','quartz','gale',
  'reef','mango','moth','echo','frost','dune',
  'forge','comet','lotus','tempest','prism','vortex',
  'aurora','kraken','phoenix','nova','nidhogg','imu','gear5','dragon'
];
const prices = ids.map((_, i) => dropOnly.includes(i) ? null : i===25 ? 180 : i ? [30, 50, 80, 120][Math.floor(i / 6)] : 0);
const reward = 10, drawCost = 50;

// Same private, server-only collection as the class state. No lesson content,
// answers, names or email addresses in the wallet or lesson receipts.
function createFruits(db, collection, fail, stale = () => false, clock = Date.now) {
  const play=huntService(db,fail);
  const docs = db.collection(collection);
  const account = uid => docs.doc('poly-wallet-' + uid);
  const seatRef = (uid,epoch) => docs.doc('poly-seat-' + epoch + '-' + uid);
  const roomRef = epoch => docs.doc('poly-room-' + epoch);
  const main = docs.doc('main');
  const read = snap => snap.exists ? snap.data() : { net: 0, owned: [0], equipped: 0, revision: 0 };
  function view(w, seat, room, now=clock()) {
    const raid = seat && room.raid;
    const mastery = ids.map((_,i)=>w.mastery?.[i]||0);
    const revision = seat ? [room.epoch,room.version,w.revision].join('/') : w.revision;
    return { balance: Math.max(0, w.net), adjustment: Math.max(0, -w.net),
      owned: w.owned, equipped: w.equipped, revision, ids, prices, reward, drawCost, dropOnly,
      hunt:seat ? null : summary(w,now),
      live: !!seat, hero: w.hero || 0, mastery,
      raid: raid ? { ...raid, charges: Math.max(0, (seat.earned || 0) - (seat.used || 0)),
        damage: seat.round === room.round ? seat.damage || 0 : 0 } : null };
  }

  // Only called with the result of a successful live-class token request.
  async function join(uid, epoch, identity) {
    if (!Number.isSafeInteger(epoch) || !identity) return;
    const ref = seatRef(uid,epoch);
    await db.runTransaction(async tx => {
      const seat = (await tx.get(ref)).data() || {};
      if (seat.identity !== identity) tx.set(ref,{...seat,identity});
    });
  }

  // Teacher-only learn pipeline. Pin the first paid account to this seat
  // for the lesson, so a reconnect on another device cannot earn it twice.
  async function record(uid, identity, epoch, rows) {
    if (!uid || /^demo-/.test(uid)) return;
    const recordRef = docs.doc('poly-marks-' + epoch + '-' + identity);
    await db.runTransaction(async tx => {
      const previous = (await tx.get(recordRef)).data() || { uid, paid: [] };
      const paid = new Set(previous.paid);
      for (const row of rows) {
        if (row.confirmed && row.m === 'correct' && !row.pred) paid.add(row.qid);
        else paid.delete(row.qid);
      }
      const delta = paid.size - previous.paid.length;
      if (!delta && previous.paid.every(id => paid.has(id))) return;
      if (delta) {
        const ref = account(previous.uid);
        const w = read(await tx.get(ref));
        const participant = seatRef(previous.uid,epoch);
        const seat = (await tx.get(participant)).data() || {};
        tx.set(participant, { ...seat, earned:(seat.earned || 0) + delta });
        // If a corrected award was spent, offset future earnings. Never
        // remove a purchased fruit or allow spending below zero.
        tx.set(ref, { ...w, net: w.net + delta * reward, revision: w.revision + 1 });
      }
      tx.set(recordRef, { uid: previous.uid, paid: [...paid] });
    });
  }


  function mutate(w,body,seat,room) {
    const {op} = body;
    let index = body.index;
    const current = view(w,seat,room);
    if (body.revision !== current.revision) fail(409,'changed','Refresh your balance and try again.');
    w.revision++;
    if (op === 'hero') {
      if (!Number.isInteger(index) || index < 0 || index > 3) fail(400,'invalid_hero','Choose a crew member.');
      w.hero = index;
    } else {
      if (op === 'draw') {
        const pool = ids.map((_, i) => i).filter(i => !dropOnly.includes(i) && !w.owned.includes(i));
        if (!pool.length) fail(409, 'complete', 'You own every market fruit.');
        index = pool[randomInt(pool.length)];
      }
      if (!Number.isInteger(index) || index < 0 || index >= ids.length)
        fail(400, 'invalid_fruit', 'Choose a fruit.');
      const equip = op === 'equip';
      if (!equip && dropOnly.includes(index)) fail(409,'drop_only','Mythicals only drop in battle.');
      if (equip !== w.owned.includes(index)) fail(409, 'ownership', 'Check your collection.');
      const cost = equip ? 0 : op === 'draw' ? drawCost : prices[index];
      if (cost > Math.max(0, w.net)) fail(409, 'balance', 'Earn more Beli in your live lesson.');
      w.net -= cost;
      if (!equip) w.owned = w.owned.concat(index);
      w.equipped = index;
    }
  }

  async function action(actor, body) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(actor.uid || '')) fail(403,'account_required','Sign in first.');
    const {op,epoch} = body;
    const control = ['toggle','assign','student'].includes(op);
    const session = control || op === 'choose' || op === 'session';
    if (control && !actor.isTeacher) fail(403,'teacher_only','Only the teacher can do that.');
    if (!session && !['view','attack','challenge','resolve','buy','draw','equip','hero'].includes(op))
      fail(400,'invalid_op','Choose a fruit action.');
    return db.runTransaction(async tx => {
      // Read focus and permission inside the same transaction as every
      // gameplay change. A concurrent teacher toggle invalidates the read.
      const state = (await tx.get(main)).data();
      const active = state?.open && !stale(state) ? state.epoch : 0;
      if ((session || epoch != null) && (!active || active !== epoch))
        fail(409,'lesson_ended','Rejoin the current live lesson.');
      const member = active && !actor.isTeacher ? seatRef(actor.uid,active) : null;
      const candidate = member && (await tx.get(member)).data();
      const seat = candidate?.identity ? candidate : null;
      if (!seat && !actor.isTeacher && (session || actor.anonymous)) fail(403,'join_required','Join the live lesson first.');
      const channel = active && (seat || session) ? roomRef(active) : null;
      const room = channel && ((await tx.get(channel)).data() ||
        {epoch:active, enabled:true, raid:null, version:0, round:0});
      const removed = seat && !!state.removed?.[seat.identity];

      if (control) {
        if (op === 'toggle') {
          if (typeof body.enabled !== 'boolean') fail(400,'invalid_toggle','Choose on or off.');
          room.enabled = body.enabled;
        } else if (op === 'student') {
          if (typeof body.enabled !== 'boolean' || typeof body.identity !== 'string' ||
              !/^[rg]:[A-Za-z0-9_-]{1,128}$/.test(body.identity) || body.identity.startsWith('g:demo-'))
            fail(400,'invalid_student','Choose a student from this lesson.');
          const paused = new Set(room.paused || []);
          if (body.enabled) paused.delete(body.identity);
          else paused.add(body.identity);
          room.paused = [...paused];
        } else {
          const {index,hp} = body;
          if (!Number.isInteger(index) || index < 0 || index > 7 || !Number.isInteger(hp) || hp < 50 || hp > 20000)
            fail(400,'invalid_boss','Choose a boss and 50 to 20,000 HP.');
          room.raid = {boss:index,hp,max:hp};
          room.round++;
        }
        room.version++;
        tx.set(channel,room);
      }
      if (op === 'choose') {
        if (!seat || removed || !['poly','vanilla'].includes(body.mode)) fail(400,'invalid_mode','Choose a lesson mode.');
        if (seat.mode && seat.mode !== body.mode) fail(409,'mode_set','Your choice lasts for this lesson.');
        seat.mode = body.mode;
      }
      const mode = actor.isTeacher ? 'teacher' : seat?.mode || 'choose';
      const enabled = !!room?.enabled && !removed && !(seat && room.paused?.includes(seat.identity));
      const locked = seat && (!enabled || mode !== 'poly');
      const status = session && {epoch,enabled,mode,raid:actor.isTeacher ? room.raid : null};
      if (session && actor.isTeacher) return {...status, paused:room.paused || []};
      if (locked) {
        if (op === 'choose') tx.set(member,seat);
        return status || {locked:true, reason:enabled ? mode : 'focus'};
      }
      const ref = account(actor.uid);
      const w = read(await tx.get(ref));
      if (op === 'choose') tx.set(member,seat);
      const now=clock();
      let outcome;
      if (!session && op !== 'view') {
        if (op==='challenge' || op==='resolve') {
          const current=view(w,seat,room,now);
          if (body.revision!==current.revision) fail(409,'changed','Your battle changed. Refresh and try again.');
          outcome=await play(tx,actor,w,body,current,room,seat,now);
          w.revision++;
        } else {
          if (op==='attack') fail(409,'question_required','Choose a technique first.');
          mutate(w,body,seat,room);
        }
        tx.set(ref,w);
        if (outcome?.result?.mode==='raid') {
          tx.set(member,seat);
          tx.set(channel,room);
        }
      }
      const wallet = {...view(w,seat,room,now),...outcome};
      return session ? {...status, raid:room.raid, wallet} : wallet;
    });
  }
  return { action, record, join };
}
module.exports = { createFruits };
