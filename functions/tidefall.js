'use strict';
const { randomInt, randomUUID } = require('node:crypto');
const { BUILD, HZ, replay, relics, FRUITS, GATES } = require('./tide-engine.mjs');
const { science, access } = require('./poly-science');
const { issue, grade } = require('./poly-question');
const { dayOf, today, wave, loot, cerDamage } = require('./poly-hunt');

// Release is opt-in per build. A missing, malformed or other-build record
// cannot enable gameplay. Neither a URL nor the browser's theme grants access.
const RELEASE = 'poly-release-' + BUILD;
const isAdmin = actor => !actor.anonymous && (actor.isTeacher === true || actor.polyAdmin === true);
const published = doc => doc?.build === BUILD && doc.published === true &&
  Number.isSafeInteger(doc.revision) && doc.revision > 0;
const version = doc => doc?.build === BUILD && Number.isSafeInteger(doc.revision) && doc.revision > 0 ? doc.revision : 0;

function release(tx, docs, actor, previous, input, now, fail) {
  if (!actor.isTeacher || !isAdmin(actor) || input.preview !== true)
    fail(403,'owner_only','Only the verified class owner can change the student game.');
  if (input.build !== BUILD || typeof input.published !== 'boolean' ||
      input.expected !== version(previous) || input.published === published(previous))
    fail(409,'release_changed','The release has changed. Check the current status and try again.');
  const doc = {build:BUILD, published:input.published, revision:version(previous)+1, changedAt:now, changedBy:actor.uid};
  tx.set(docs.doc(RELEASE), doc);
  tx.set(docs.doc(RELEASE + '-' + doc.revision), doc);
  return doc;
}
function testWallet(starter=false,revision=0,setup={}) {
  // A practice raid lives inside the preview document. Its charges and health
  // never reference an actual classroom, participant or lesson score.
  const boss=Number.isInteger(setup.boss)&&setup.boss>=0&&setup.boss<8?setup.boss:randomInt(8);
  const practice=setup.raid===true?{room:{epoch:1,version:1,round:1,raid:{boss,hp:200,max:200}},
    seat:{earned:3,used:0,round:1,damage:0}}:null;
  return {net:500, owned:starter?[0]:FRUITS.map((_,i)=>i), equipped:0, hero:0,
    mastery:FRUITS.map(()=>starter?0:180), revision, lucky:starter?1:0, practice};
}

function state(w,seat,room,now) {
  const day=dayOf(now), h=today(w,now), key=seat?'raidTide':'tide';
  const run=w[key];
  const same=run?.day===day && run.build===BUILD && (seat?
    run.epoch===room.epoch && run.round===room.round : run.set===h.set && run.kills===h.kills);
  if (same) return run;
  return {build:BUILD, day, relics:[], offers:[], recent:h.recent || [],
    ...(seat?{epoch:room.epoch,round:room.round}:{set:h.set,kills:h.kills})};
}
function describe(w,seat,room,now,doc,preview,actor) {
  const run=state(w,seat,room,now), h=today(w,now);
  const refresh=!seat && h.kills===5;
  return {build:BUILD,preview,published:published(doc),
    ...(preview?{release:version(doc),canPublish:!!actor.isTeacher}:{}),
    phase:refresh?'refresh':run.cleared?'question':run.offers.length?'relic':run.spec?'retry':'ready',
    relics:run.relics, offers:run.offers,
    ...(run.spec?{region:run.spec.region,boss:run.spec.boss,fruit:run.spec.fruit}:{}),
    ...(run.receipt?{receipt:run.receipt}:{})};
}

function tideService(db,fail,seedOf=()=>randomInt(1,0x7fffffff)) {
  const question=science(db,fail);
  return async function expedition(tx,actor,w,input,current,room,seat,now,preview) {
    const {op}=input;
    const h=w.hunt=today(w,now);
    const run=w[seat?'raidTide':'tide']=state(w,seat,room,now);
    const raid=current.raid, refresh=!seat && h.kills===5;
    if(seat && (!raid?.hp || !raid.charges)) fail(409,'no_charge','Earn a class attack and wait for a live boss.');
    if (op==='relic') {
      if (seat || !run.offers.includes(input.id)) fail(409,'no_relic','Choose one of the offered relics.');
      run.relics.push(input.id);
      run.offers=[];
      return {};
    }
    if (op==='start') {
      if(refresh || run.cleared || run.pending) fail(409,'question_required','Answer the CER question before the next shore.');
      if(run.offers.length) fail(409,'choose_relic','Choose a relic before sailing.');
      await access(tx,db,actor,fail,now);
      const i=w.equipped;
      const seed=run.spec?.seed ?? seedOf();
      // Retrying the same encounter never rerolls a guardian or awards loot.
      const region=run.spec?.region ?? (preview && Number.isInteger(input.region) && input.region>=0 && input.region<4 ?
        input.region : run.lastRegion==null ? seed%4 : (seed%3+run.lastRegion+1)%4);
      const boss=run.spec?.boss ?? (seat ? raid.boss : preview && Number.isInteger(input.boss) && input.boss>=0 && input.boss<8 ?
        input.boss : run.lastBoss==null ? (seed>>>8)%8 : ((seed>>>8)%7+run.lastBoss+1)%8);
      run.spec={seed, region, boss, raid:!!seat, round:seat?1:h.kills+1, set:seat?1:h.set,
        fruit:i,hero:w.hero||0,mastery:current.mastery[i],relics:run.relics.slice()};
      run.id=randomUUID();
      run.started=now;
      delete run.receipt;
      delete h.pending; // retire outstanding classic choices for the same wallet
      return {encounter:{id:run.id,spec:run.spec}};
    }
    if (op==='clear') {
      if(!run.spec || run.id!==input.id || run.cleared || run.spec.fruit!==w.equipped || refresh)
        fail(409,'stale_round','Reopen the current shore.');
      // No client kill count, damage, elapsed time, seed or reward is trusted.
      const result=replay(run.spec,input.log);
      if(!result || result.ticks*1000/HZ > now-run.started+1200)
        fail(409,'incomplete','Finish the encounter and try again.');
      run.cleared=result;
    }
    if (!['ask','clear','answer'].includes(op)) fail(400,'invalid_op','Choose a voyage action.');
    if(!refresh && !run.cleared) fail(409,'no_clear','Defeat the guardian first.');
    const mode=refresh?'refresh':seat?'raid':'voyage';
    const answering=op==='answer';
    if(answering && (!run.pending || input.token!==run.pending.token || run.pending.mode!==mode))
      fail(409,'stale_question','Reopen the current question.');
    const q=await question(tx,actor,run,answering,now);
    // The cleared encounter fixes the fruit and strongest unlocked finisher
    // for this CER question, even if the player changes gear before returning.
    const move=refresh?-1:GATES.filter(g=>run.spec.mastery>=g).length-1;
    if(!answering) return issue(q,run,mode,{move});
    const result=grade(q,run,input.choice,fail);
    h.recent=run.recent;
    if(refresh) {
      if(++h.extra===10) {
        h.set++;
        h.kills=h.extra=h.turn=0;
        wave(h);
        delete w.tide;
      }
      return {result};
    }
    const spec=run.spec;
    const i=spec.fruit;
    w.mastery=current.mastery.slice();
    result.fruit=i;
    result.clear=run.cleared;
    const strike=cerDamage(i,move,result.correct);
    if(seat) {
      const damage=Math.min(raid.hp,strike);
      room.raid.hp-=damage;
      seat.used=(seat.used||0)+1;
      seat.damage=raid.damage+damage;
      seat.round=room.round;
      result.hits.push({target:0,damage});
      result.mastery=damage;
    } else {
      // One existing daily hunt slot and one original loot roll per shore,
      // regardless of how many procedurally spawned minions the player fought.
      const target=h.enemies.find(e=>e.hp>0);
      if(!target) fail(409,'stale_round','Reopen the daily hunt.');
      target.hp=0;
      h.kills++;h.turn++;
      if (h.kills<5 && !h.enemies.some(e=>e.hp>0)) wave(h);
      run.kills=h.kills;
      result.drops.push(loot(w));
      result.mastery=strike;
      if (h.kills<5) run.offers=relics(spec.seed,run.relics).slice(0,result.correct?3:2);
    }
    w.mastery[i]+=result.mastery;
    run.lastRegion=spec.region;
    run.lastBoss=spec.boss;
    run.receipt={correct:result.correct,mastery:result.mastery,fruit:i,drops:result.drops,hits:result.hits};
    delete run.spec;
    delete run.id;
    delete run.started;
    delete run.cleared;
    return {result};
  };
}
module.exports={BUILD, RELEASE, isAdmin, published, describe, release, testWallet, tideService};
