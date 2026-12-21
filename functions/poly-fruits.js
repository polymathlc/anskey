'use strict';

const { huntService, dropOnly, summary, dayOf } = require('./poly-hunt');
const tide = require('./tidefall');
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
const DAY = 86400000;
// Rare, Epic and Legendary market fruits. Commons are 0 to 5.
const rareFrom = 6;

// One slot in a thousand per unowned mythical. Finishing the market must
// never turn a spin into a guaranteed mythical. Old clients retain their
// advertised market-only draw, and the top scorer's prize stays separate.
const spinRules = { denominator: 1000, refund: 15 };
function spinPick(owned, roll = randomInt) {
  const slot = roll(spinRules.denominator);
  const mythical = dropOnly[slot];
  if (mythical != null && !owned.includes(mythical)) return mythical;
  const pool = marketPool(owned);
  const choices = pool.length ? pool : marketPool([]);
  return choices[roll(choices.length)];
}

// The market fruits a draw can give: not owned and not a mythical.
function marketPool(owned) {
  return ids.map((_, i) => i).filter(i => !dropOnly.includes(i) && !owned.includes(i));
}
// Chance that a draw gives a Rare or better. A normal draw is even across the
// pool; the daily top scorer's lucky draw doubles that chance (capped at 100%).
function drawOdds(owned) {
  const pool = marketPool(owned);
  const normal = pool.length ? pool.filter(i => i >= rareFrom).length / pool.length : 0;
  return { normal, lucky: Math.min(1, normal * 2) };
}
function luckyPick(pool, roll = randomInt) {
  const rares = pool.filter(i => i >= rareFrom), commons = pool.filter(i => i < rareFrom);
  const chance = Math.min(1, 2 * rares.length / pool.length);
  const fromRare = !commons.length || (rares.length > 0 && roll(1000000) < Math.round(chance * 1000000));
  const list = fromRare ? rares : commons;
  return list[roll(list.length)];
}
// A name as the teacher's lesson list gives it, kept short and plain.
function cleanBoardName(name) {
  return String(name || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Student';
}
// Monday to Sunday, Singapore time, as YYYY-MM-DD.
function weekOf(now) {
  const today = dayOf(now);
  const midnight = Date.parse(today + 'T00:00:00Z');
  const monday = midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: 7 }, (_, k) => new Date(monday + k * DAY).toISOString().slice(0, 10));
}
// The top score of a day and everyone who reached it (ties share the win).
function leadersOf(scores) {
  const top = Math.max(0, ...Object.values(scores || {}).map(Number).filter(Number.isFinite));
  return { top, uids: top > 0 ? Object.keys(scores).filter(uid => scores[uid] === top) : [] };
}

// Same private, server-only collection as the class state. No lesson content,
// answers, names or email addresses in the wallet or lesson receipts.
function createFruits(db, collection, fail, stale = () => false, clock = Date.now, spinRoll = randomInt, encounterSeed) {
  const play=huntService(db,fail);
  const voyage=tide.tideService(db,fail,encounterSeed);
  const docs = db.collection(collection);
  const account = uid => docs.doc('poly-wallet-' + uid);
  const seatRef = (uid,epoch) => docs.doc('poly-seat-' + epoch + '-' + uid);
  const roomRef = epoch => docs.doc('poly-room-' + epoch);
  const main = docs.doc('main');
  // One document per Singapore day: { scores:{uid:points}, names:{uid:name} }.
  // A point is one live-lesson answer the teacher confirmed correct.
  const dayRef = day => docs.doc('poly-day-' + day);
  const lessonDay = epoch => dayOf(epoch > 1e12 ? epoch : clock());
  const read = snap => snap.exists ? snap.data() : { net: 0, owned: [0], equipped: 0, revision: 0 };
  function view(w, seat, room, now=clock()) {
    const raid = seat && room.raid;
    const mastery = ids.map((_,i)=>w.mastery?.[i]||0);
    const revision = seat ? [room.epoch,room.version,w.revision].join('/') : w.revision;
    return { balance: Math.max(0, w.net), adjustment: Math.max(0, -w.net),
      owned: w.owned, equipped: w.equipped, revision, ids, prices, reward, drawCost, dropOnly, spinRules,
      lucky: w.lucky || 0, luckyOdds: drawOdds(w.owned), luckyDays: w.luckyDays || [],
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
  async function record(uid, identity, epoch, rows, name) {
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
        // The day's score follows the lesson, corrections included.
        const scoreRef = dayRef(lessonDay(epoch));
        const board = (await tx.get(scoreRef)).data() || {};
        const scores = { ...board.scores }, names = { ...board.names };
        scores[previous.uid] = Math.max(0, (scores[previous.uid] || 0) + delta);
        if (name || !names[previous.uid]) names[previous.uid] = cleanBoardName(name || names[previous.uid]);
        tx.set(scoreRef, { scores, names });
        tx.set(participant, { ...seat, earned:(seat.earned || 0) + delta });
        // If a corrected award was spent, offset future earnings. Never
        // remove a purchased fruit or allow spending below zero.
        tx.set(ref, { ...w, net: w.net + delta * reward, revision: w.revision + 1 });
      }
      tx.set(recordRef, { uid: previous.uid, paid: [...paid] });
    });
  }

  // Grant one lucky draw for each finished day (last 7) this student topped.
  // Runs at most once a day per wallet, on the first game request after
  // midnight. It does not change the revision, so nothing in flight fails.
  async function settle(tx, uid, w, now) {
    const yesterday = dayOf(now - DAY), checked = w.luckyChecked || '';
    if (checked >= yesterday) return false;
    const days = [];
    for (let k = 7; k >= 1; k--) { const d = dayOf(now - k * DAY); if (d > checked) days.push(d); }
    const snaps = await Promise.all(days.map(d => tx.get(dayRef(d))));
    snaps.forEach((snap, k) => {
      if (!snap.exists) return;
      if (leadersOf(snap.data().scores).uids.includes(uid)) {
        w.lucky = (w.lucky || 0) + 1;
        w.luckyDays = [...(w.luckyDays || []), days[k]].slice(-14);
      }
    });
    w.luckyChecked = yesterday;
    return true;
  }

  // Teacher-only: this week's points for the classroom leaderboard.
  async function board(now = clock()) {
    const week = weekOf(now), today = dayOf(now), yesterday = dayOf(now - DAY);
    const wanted = week.includes(yesterday) ? week : [yesterday, ...week];
    const snaps = await Promise.all(wanted.map(d => dayRef(d).get()));
    const byDay = new Map(wanted.map((d, k) => [d, snaps[k].exists ? snaps[k].data() : {}]));
    const names = {};
    for (const data of byDay.values()) Object.assign(names, data.names || {});
    const nameOf = uid => names[uid] || 'Student';
    const ranking = scores => Object.entries(scores || {}).filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1] || nameOf(a[0]).localeCompare(nameOf(b[0])))
      .map(([uid, points]) => ({ id: uid.slice(-6), name: nameOf(uid), points }));
    const totals = new Map();
    const days = week.map(day => {
      const data = byDay.get(day), lead = leadersOf(data.scores), done = day < today;
      for (const [uid, points] of Object.entries(data.scores || {})) {
        if (!(points > 0)) continue;
        const t = totals.get(uid) || { id: uid.slice(-6), name: nameOf(uid), points: 0, wins: 0, days: 0 };
        t.points += points; t.days++;
        if (done && lead.uids.includes(uid)) t.wins++;
        totals.set(uid, t);
      }
      return { day, done, today: day === today, top: lead.top,
        leaders: lead.uids.map(nameOf).sort(), ranking: ranking(data.scores).slice(0, 5) };
    });
    const last = leadersOf(byDay.get(yesterday).scores);
    return {
      today, week: { start: week[0], end: week[6] },
      todayRanking: ranking(byDay.get(today).scores).slice(0, 10),
      yesterday: { day: yesterday, top: last.top, winners: last.uids.map(nameOf).sort() },
      days,
      standings: [...totals.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name)),
      updatedAt: now
    };
  }

  function mutate(w,body,seat,room) {
    const {op} = body;
    let index = body.index;
    const current = view(w,seat,room);
    if (body.revision !== current.revision) fail(409,'changed','Refresh your balance and try again.');
    w.revision++;
    if (op === 'spin') {
      if (ids.every((_, i) => w.owned.includes(i))) fail(409, 'complete', 'You have every fruit.');
      if (w.net < drawCost) fail(409, 'balance', 'Earn more Beli before spinning.');
      const fruit = spinPick(w.owned, spinRoll);
      const duplicate = w.owned.includes(fruit);
      const refund = duplicate ? spinRules.refund : 0;
      w.net -= drawCost - refund;
      if (!duplicate) {
        w.owned = w.owned.concat(fruit);
        w.equipped = fruit;
      }
      return { spin: { fruit, duplicate, refund } };
    } else if (op === 'lucky') {
      if (!(w.lucky > 0)) fail(409,'no_lucky','Top the day\'s live lesson scores to win a lucky draw.');
      w.lucky--;
      const pool = marketPool(w.owned);
      // Every market fruit already owned: the prize becomes a draw's worth of Beli.
      if (!pool.length) { w.net += drawCost; return; }
      const won = luckyPick(pool);
      w.owned = w.owned.concat(won);
      w.equipped = won;
    } else if (op === 'hero') {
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
      if (!equip && dropOnly.includes(index)) fail(409,'drop_only','Find mythical fruits in hunts or Beli spins.');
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
    if (op === 'board') {
      if (!actor.isTeacher) fail(403,'teacher_only','Only the teacher can open the leaderboard.');
      return board();
    }
    const input = op === 'tide' ? body.index : null;
    if (op === 'tide' && (!input || typeof input.op !== 'string' || input.build !== tide.BUILD))
      fail(400,'invalid_build','Refresh My Polymath before playing.');
    const preview = input?.preview === true;
    if (preview && (!tide.isAdmin(actor) || epoch != null))
      fail(403,'admin_only','The test voyage is for dashboard admins.');
    const control = ['toggle','assign','student'].includes(op);
    const session = control || op === 'choose' || op === 'session';
    if (control && !actor.isTeacher) fail(403,'teacher_only','Only the teacher can do that.');
    if (!session && !['tide','view','attack','challenge','resolve','buy','draw','spin','equip','hero','lucky'].includes(op))
      fail(400,'invalid_op','Choose a fruit action.');
    return db.runTransaction(async tx => {
      // Read focus and permission inside the same transaction as every
      // gameplay change. A concurrent teacher toggle invalidates the read.
      const state = (await tx.get(main)).data();
      const active = state?.open && !stale(state) ? state.epoch : 0;
      if ((session || epoch != null) && (!active || active !== epoch))
        fail(409,'lesson_ended','Rejoin the current live lesson.');
      const member = active && !actor.isTeacher && !preview ? seatRef(actor.uid,active) : null;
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
      const now=clock();
      // Authorise at the same database snapshot as the wallet, classroom
      // and every mutation. Do not cache a release decision across requests.
      let release = (await tx.get(docs.doc(tide.RELEASE))).data();
      const enabled3d = preview || tide.published(release);
      if (input && !enabled3d) fail(403,'unpublished','Tidefall is not open to students.');
      if (enabled3d && (op==='challenge'||op==='resolve'))
        fail(409,'game_changed','Reopen Poly Fruits for the current game.');
      const ref = preview ? docs.doc('poly-preview-' + tide.BUILD + '-' + actor.uid) : account(actor.uid);
      const snap = await tx.get(ref);
      let w = preview && !snap.exists ? tide.testWallet() : read(snap);
      // Virtual raid state may only come from the authenticated preview wallet.
      let player = preview ? w.practice?.seat : seat;
      let arena = preview ? w.practice?.room : room;
      // Reads first: a Firestore transaction must read before it writes.
      const settled = !preview && !actor.isTeacher && await settle(tx, actor.uid, w, now);
      if (op === 'choose') tx.set(member,seat);
      let outcome;
      const readOnly = session || op==='view' || input?.op==='view';
      if (input?.op==='release') {
        release = tide.release(tx,docs,actor,release,input,now,fail);
      } else if (!readOnly) {
        if (input || op==='challenge' || op==='resolve') {
          const current=view(w,player,arena,now);
          if (body.revision!==current.revision) fail(409,'changed','Your battle changed. Refresh and try again.');
          if (!input) {
            outcome=await play(tx,actor,w,body,current,room,seat,now);
            w.revision++;
          } else if (input.op==='reset') {
            if (!preview) fail(403,'admin_only','Only reset a test voyage.');
            w=tide.testWallet(input.starter===true,w.revision+1,input);
            player=w.practice?.seat;
            arena=w.practice?.room;
          } else if (['buy','spin','lucky','hero','equip','draw'].includes(input.op)) {
            outcome=mutate(w,{op:input.op,index:input.id,revision:body.revision},player,arena);
          } else {
            outcome=await voyage(tx,actor,w,input,current,arena,player,now,preview);
            w.revision++;
          }
        } else {
          if (op==='attack') fail(409,'question_required','Choose a technique first.');
          outcome=mutate(w,body,seat,room);
        }
        tx.set(ref,w);
        if (!preview && outcome?.result?.mode==='raid') {
          tx.set(member,seat);
          tx.set(channel,room);
        }
      }
      if (settled && readOnly) tx.set(ref,w);
      const wallet = {...view(w,player,arena,now),...outcome};
      if (enabled3d) wallet.tide=tide.describe(w,player,arena,now,release,preview,actor);
      return session ? {...status, raid:room.raid, wallet} : wallet;
    });
  }
  return { action, record, join, board };
}
module.exports = { createFruits, spinPick, luckyPick, drawOdds, marketPool, weekOf, leadersOf, cleanBoardName };
