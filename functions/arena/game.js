'use strict';
const {randomUUID,randomInt}=require('node:crypto');
const {check}=require('./bank');
const team=require('./battle'),royale=require('./royale');
const ids=team.parts.map(p=>p.id);
const fresh=()=>({parts:[],index:0,won:0,last:null,due:0,review:null});
const publicSeat=p=>({id:p.id,seat:p.seat,name:p.name,cpu:p.cpu,team:p.team,parts:p.parts});
const balance=r=>r.people.forEach((p,i)=>p.team=i%2);
function append(r,key,name,cpu=false){
  check(r.people.length<48,'All 48 places are taken.',409);
  let n=0;while(r.people.some(p=>p.seat===n))n++;
  const p={key,seat:n,id:'p'+n,name:name||((cpu?'Bot ':'Pilot ')+String(n+1).padStart(2,'0')),cpu,...fresh()};
  r.people.push(p);balance(r);return p;
}
function create(body,test,now){
  check(['royale','team'].includes(body.mode),'Choose a battle mode.');
  check(Number.isInteger(body.seconds)&&body.seconds>=10&&body.seconds<=900,'Choose 10–900 seconds.');
  check(Number.isInteger(body.bots)&&body.bots>=0&&body.bots<=47,'Choose 0–47 bots.');
  check(body.test!=='practice'||body.private===true,'Choose a saved test for a class.');
  const r={round:randomUUID(),test:body.test,name:test.name,mode:body.mode,private:body.private===true,
    level:/^P[1-6]$/.test(body.level)?body.level:'',subjects:[...new Set(test.items.map(q=>q.bank))],seconds:body.seconds,expires:now+7200000,people:[],
    phase:'lobby',blocked:[],size:test.items.length};
  if(body.play)append(r,'host','Mr Chung');
  for(let i=0;i<body.bots;i++)append(r,'bot-'+i,null,true);
  return r;
}
function eligible(actor,r){
  if(actor.owner)return true;
  return !r.private && !r.blocked.includes(actor.key) && r.subjects.every(s=>actor.subjects.includes(s)) &&
    (!r.level || actor.children?.some(c=>c.level===r.level&&r.subjects.every(s=>c.subjects===s||c.subjects==='both')));
}
function options(p,r){
  const set=[...new Set(p.parts)];
  return ids.filter(id=>p.parts.filter(k=>k===id).length<4 && (r.mode!=='royale'||set.length<4||set.includes(id)));
}
function score(p,r,correct){
  p.last=correct?'correct':'wrong';p.index++;
  if(correct){p.won++;if(options(p,r).length)p.due++;}
}
function fit(p,r,id){
  check(p.due && options(p,r).includes(id),'Choose an available part.');
  p.parts.push(id);p.due--;if(!options(p,r).length)p.due=0;
}
function simulateStudent(p,r,test,now){
  const elapsed=Math.min(now,r.end)-r.start;
  const count=Math.min(r.size,Math.floor(elapsed/(1800+((p.seat*743)%2700))));
  while(p.index<count){
    const q=test.items[p.index],n=p.index+p.seat*3;
    const guess=n%4!==1 ? q.correct : q.card.written ? false : (q.correct+1)%q.card.options.length;
    score(p,r,guess===q.correct);
    if(p.due){const a=options(p,r); fit(p,r,a[(p.seat*7+Math.floor(p.index/3))%a.length]);}
  }
}
function launch(r,now){
  const start=now+3200;
  for(const p of r.people)while(p.due)fit(p,r,options(p,r)[0]);
  r.phase='battle';
  const players=r.people.map(publicSeat);
  if(r.mode==='team'){
    const seed=randomInt(0x7fffffff),{duration,winner,ranking}=team.simulate(players,seed);
    r.auto={start,seed,duration,winner,ranking};
  }else r.game=royale.begin(players,start);
}
function tick(r,test,now){
  if(r.phase==='build'){
    for(const p of r.people)if(p.cpu)simulateStudent(p,r,test,now);
    if(now>=r.end){
      if(r.people.some(p=>p.review))r.phase='mark';
      else launch(r,now);
    }
  }
  if(r.phase==='battle'){
    if(r.game){
      royale.advance(r.game,now);
      if(r.game.done)r.phase='results';
    }else if(now>=r.auto.start+r.auto.duration+700)r.phase='results';
  }
}
function update(r,test,actor,b,now){
  const host=actor.host,op=b.op;
  let me=r.people.find(p=>p.key===actor.key);
  if(op==='watch'){
    if(!host&&!me&&['lobby','build'].includes(r.phase)){
      if(r.people.length>=48)return {full:true};
      me=append(r,actor.key,actor.owner?'Test pilot':null);
    }
  }else{
    check(r.round===b.round,'The round has changed.',409);
    if(!['answer','fit','move'].includes(op))check(host,'Only the host can do that.',403);
    if(op==='bot'||op==='remove'||op==='start'){
      check(r.phase==='lobby','The lobby has closed.',409);
      if(op==='bot')append(r,'cpu'+randomUUID(),null,true);
      if(op==='remove'){
        const p=r.people.find(p=>p.id===b.id);
        check(p&&p.key!=='host','Select a different pilot.');
        if(!p.cpu)r.blocked.push(p.key);
        r.people.splice(r.people.indexOf(p),1);balance(r);
      }
      if(op==='start'){
        check(r.people.length>=2,'Add a simulated student or wait for a second pilot.');
        r.phase='build';r.start=now;r.end=now+r.seconds*1000;
      }
    }else if(op==='answer'||op==='fit'){
      check(me&&r.phase==='build'&&now<r.end,'The build timer has ended.',409);
      if(op==='answer'){
        const q=test.items[me.index];
        check(!r.finalFit&&q&&b.index===me.index&&!me.due&&!me.review,'That answer is already in.',409);
        if(q.card.written){
          check(typeof b.text==='string'&&b.text.trim()&&b.text.length<=1600,'Enter your written answer.');
          me.review=b.text.trim();me.last='review';
        }else{
          check(Number.isInteger(b.choice)&&b.choice>=0&&b.choice<q.card.options.length,'Select a choice.');
          score(me,r,b.choice===q.correct);
        }
      }else{
        check(b.index===me.parts.length,'This upgrade was already fitted.',409);fit(me,r,b.part);
      }
    }else if(op==='grade'){
      const p=r.people.find(p=>p.id===b.id);
      check(p?.review && b.index===p.index && typeof b.correct==='boolean','This answer has already been reviewed.',409);
      score(p,r,b.correct);p.review=null;
      if(r.phase==='mark'&&!r.people.some(p=>p.review)){
        if(r.people.some(p=>p.due)){r.phase='build';r.end=now+15000;r.finalFit=true;}
        else launch(r,now);
      }
    }else if(op==='finish'){
      check(r.phase==='build'&&!r.people.some(p=>p.review),'Review written answers first.');
      launch(r,now);
    }else if(op==='again'){
      check(r.phase==='results','Finish this battle first.');
      for(const p of r.people)Object.assign(p,fresh());
      r.round=randomUUID();r.phase='lobby';r.expires=now+7200000;
      delete r.start;delete r.end;delete r.game;delete r.auto;delete r.finalFit;
    }else if(op==='move'){
      check(r.game&&['battle','results'].includes(r.phase),'Return to the current round.',409);
      if(me)royale.input(r.game,me.id,b.input,now);
      return {round:r.round,frame:royale.frame(r.game),now};
    }else check(false,'Unknown action.');
  }
  const {name,round,mode,phase,seconds,start,end,size}=r;
  const view={name,round,mode,phase,seconds,start,end,size,now,host,level:r.level,private:r.private,me:me?.id,
    players:r.people.map(p=>({...publicSeat(p),...(host||me===p?{answered:p.index,won:p.won}:{})}))};
  if(['build','mark'].includes(phase)){
    if(host)view.reviews=r.people.filter(p=>p.review).map(p=>({id:p.id,name:p.name,index:p.index,text:p.review,
      title:test.items[p.index].title}));
    if(me){
      view.last=me.last;
      if(me.due)view.options=options(me,r);
      else if(!me.review&&!r.finalFit&&phase==='build'&&test.items[me.index])view.question=test.items[me.index].card;
    }
  }
  if(r.game){view.frame=royale.frame(r.game);view.launch=r.game.start;}
  if(r.auto)view.auto=r.auto;
  return view;
}
module.exports={create,eligible,tick,update};
