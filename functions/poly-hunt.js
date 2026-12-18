'use strict';
const {randomInt,randomUUID}=require('node:crypto');
const {science,signature}=require('./poly-science');

const dropOnly = [22,23,24];
const items = [
  ['Sea glass','Common'],['Pearl compass','Uncommon'],['Tide blade','Rare'],
  ['Star mantle','Epic'],['Sun crown','Legendary']
];
const basePower=(i,j)=>[15,24,33,48][j]+(i*7+j*3)%6+(dropOnly.includes(i)?10:i===25?6:0);
const dayOf=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const gates=[0,30,90,180];

function wave(h) {
  const offset=(Number(h.day.replaceAll('-',''))+h.set*5+h.kills)%8;
  h.enemies=Array.from({length:h.kills===0?2:3},(_,j)=>{
    const boss=(offset+j)%8;
    const max=72+boss*5+(h.kills?18:0);
    return {boss,hp:max,max};
  });
  h.focus=1;
  h.health=110;
}
function today(w,now) {
  const day=dayOf(now);
  if (w.hunt?.day===day) return w.hunt;
  const h={day,set:1,kills:0,extra:0,recent:[],turn:0};
  wave(h);
  return h;
}
function summary(w,now) {
  const {day,set,kills,extra,health,focus,enemies,turn}=today(w,now);
  return {day,set,kills,extra,health,focus,enemies,turn,bag:items.map(([name,rarity],i)=>
    ({name,rarity,count:w.items?.[i]||0}))};
}

// Per enemy, independent of the shop and of which fruits are already owned.
// Never reweight a rare tier when the player completes the easier tiers.
function loot(w,roll=randomInt) {
  const drop={beli:4+roll(7)};
  const item=roll(10000);
  if (item<4000) {
    const i=item<10?4:item<100?3:item<500?2:item<1600?1:0;
    w.items ||= items.map(()=>0);
    w.items[i]++;
    drop.item=i;
  }
  const r=roll(10000);
  // 1/10,000 each mythical, 2/10,000 Dragon, 0.15% legendary,
  // 0.8% epic, 2% rare, 5% common. Duplicate fruit becomes 15 Beli.
  const i=r<3?dropOnly[r]:r<5?25:r<20?18+roll(4):r<100?12+roll(6):
    r<300?6+roll(6):r<800?1+roll(5):null;
  if (i!==null) {
    if (w.owned.includes(i)) { drop.duplicate=i; drop.beli+=15; }
    else { w.owned.push(i); drop.fruit=i; }
  }
  w.net+=drop.beli;
  return drop;
}

function huntService(db,fail) {
  const question=science(db,fail);
  return async function play(tx,actor,w,body,current,room,seat,now) {
    const answering=body.op==='resolve', i=w.equipped;
    const h=w.hunt=today(w,now);
    const p=answering?h.pending:body.index;
    const raid=current.raid;
    const mode=seat?'raid':h.kills===5?'refresh':'hunt';
    if (answering && (!p || body.index?.token!==p.token || p.fruit!==i || p.mode!==mode ||
        (raid && (room.epoch!==p.epoch || room.round!==p.round))))
      fail(409,'stale_question','Choose a move for the current battle.');
    if (seat && (!raid?.hp || !raid.charges)) fail(409,'not_ready','Earn a class attack first.');
    const j=p?.move,target=p?.target;
    if (mode==='refresh') {
      if (j!==-1) fail(409,'complete','Answer ten more questions for another five enemies.');
    } else {
      if (!Number.isInteger(j) || j<0 || j>3 || current.mastery[i]<gates[j])
        fail(409,'locked_move','Earn more mastery for that technique.');
      if (!seat && (!Number.isInteger(target) || !h.enemies[target]?.hp || h.focus<j))
        fail(409,'not_ready','Choose an active enemy and check your focus.');
    }
    const q=await question(tx,actor,h,answering,now);
    if (!answering) {
      const token=randomUUID();
      // CER training choices have a strong position bias. Shuffle those,
      // retaining order on re-open. Authored bank choices may cross-reference
      // one another and must keep their original labels.
      const order=q.options.map((_,n)=>n);
      if(q.id.startsWith('tcg:')){
        if(h.pending?.id===q.id && h.pending.order) order.splice(0,order.length,...h.pending.order);
        else for(let n=order.length-1;n>0;n--){
          const k=randomInt(n+1);
          [order[n],order[k]]=[order[k],order[n]];
        }
      }
      h.pending={id:q.id,signature:signature(q),order,token,mode,fruit:i,move:j,
        target:mode==='hunt'?target:0,epoch:room?.epoch||0,round:room?.round||0};
      // A /cer bank question also carries its diagrams, tables and picture
      // options (poly-cer-rich.js); stem and options stay plain for older pages.
      return {question:{token,mode,move:j,topic:q.topic,stem:q.stem,options:order.map(n=>q.options[n]),
        ...(q.rich?{rich:{parts:q.rich.parts,options:order.map(n=>q.rich.options[n]),...(q.rich.grid?{grid:{head:q.rich.grid.head,rows:order.map(n=>q.rich.grid.rows[n])}}:{})}}:{})}};
    }
    const {choice}=body.index;
    if (!Number.isInteger(choice) || choice<0 || choice>=q.options.length)
      fail(400,'invalid_choice','Choose one answer.');
    delete h.pending;
    h.recent=[...h.recent.filter(id=>id!==q.id),q.id].slice(-20);
    const correct=p.order[choice]===q.answer;
    // After the answer the page may mark the right choice: key is its place on
    // screen. A bank answer is named by its number too, since it can be a picture.
    const key=p.order.indexOf(q.answer);
    const solution=q.rich?'Option '+(key+1)+(q.options[q.answer]&&q.options[q.answer]!=='('+(q.answer+1)+')'?': '+q.options[q.answer]:''):q.options[q.answer];
    const result={mode,correct,solution,key,explain:q.explain||'',hits:[],drops:[]};
    if (mode==='refresh') {
      if (++h.extra===10) {
        h.set++; h.kills=h.extra=h.turn=0;
        wave(h);
      }
      return {result};
    }
    const amount=Math.max(1,Math.round(basePower(i,j)*(correct?3:0.25)));
    w.mastery=current.mastery.slice();
    if (seat) {
      const damage=Math.min(raid.hp,amount);
      room.raid.hp-=damage;
      seat.used=(seat.used||0)+1;
      seat.damage=raid.damage+damage;
      seat.round=room.round;
      w.mastery[i]+=damage;
      result.hits.push({target:0,damage});
      return {result};
    }
    const aoe=j===1 || j===3;
    h.enemies.forEach((enemy,k)=>{
      if (!enemy.hp || (!aoe && target!==k)) return;
      const damage=Math.min(enemy.hp,amount);
      enemy.hp-=damage;
      result.hits.push({target:k,damage});
      w.mastery[i]+=damage;
      if (!enemy.hp) {
        h.kills++;
        result.drops.push(loot(w));
      }
    });
    h.focus=Math.min(3,h.focus+(j===0?1:-j));
    h.turn++;
    const left=h.enemies.filter(e=>e.hp);
    if (left.length) {
      result.counter=j===2 ? 0 : left.length*5+(correct?2:9);
      h.health-=result.counter;
      if (h.health<=0) {
        // Stand back up against the same remaining enemies. No fresh rolls.
        h.health=110;
        h.focus=0;
        result.recovered=true;
      }
    } else if (h.kills<5) wave(h);
    return {result};
  };
}
module.exports={huntService,dropOnly,summary,loot,dayOf};
