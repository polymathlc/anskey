'use strict';
// In-memory Firestore facade for the real route, with serial transactions,
// read-before-write checks and a controllable Singapore clock.
const assert = require('node:assert/strict');
const {createFruits}=require('../poly-fruits');
const {BUILD}=require('../tidefall');
const {create,step,heading,record}=require('../tide-engine.mjs');
const training=require('../poly-cer-quiz.json');
const owner={uid:'owner',teacherId:'owner',isTeacher:true};
const admin={uid:'admin',teacherId:'owner',polyAdmin:true};
const student={uid:'pupil',teacherId:'owner'};
function fixture(bank) {
  let now=Date.parse('2026-12-21T02:00:00Z'), queue=Promise.resolve();
  const docs=new Map([['studentAccess/pupil',{status:'approved',children:[{level:'P6',subjects:bank?'science':'math'}]}]]);
  const snap=path=>({exists:docs.has(path),id:path.split('/').at(-1),data:()=>structuredClone(docs.get(path))});
  const collection=root=>({
    doc:id=>({path:root+'/'+id,collection:n=>collection(root+'/'+id+'/'+n)}),
    where:(_,__,topic)=>({limit:()=>({get:async()=>{
      const path=root+'/'+topic;
      if(!bank) return {size:0,docs:[]};
      if(!docs.has(path)) docs.set(path,{topic,...structuredClone(bank)});
      return {size:1,docs:[snap(path)]};
    }})})
  });
  const db={collection,runTransaction(fn){
    const job=queue.then(async()=>{
      const writes=new Map();
      const result=await fn({get:r=>{assert.equal(writes.size,0,'read after write');return snap(r.path);},
        set:(r,d)=>writes.set(r.path,structuredClone(d))});
      for(const [k,v] of writes)docs.set(k,v);
      return result;
    });
    queue=job.catch(()=>{});return job;
  }};
  let seed=48271;
  const api=createFruits(db,'game',(status,code)=>{throw Object.assign(Error(code),{status});},undefined,()=>now,undefined,()=>seed=(seed*48271)%2147483647);
  const send=(who,body)=>api.action(who,body);
  const call=(op,w,fields={},who=student,preview=who!==student)=>send(who,{op:'tide',revision:w?.revision,
    index:{build:BUILD,preview,op,...fields}});
  const publish=(published=true,expected=0)=>call('release',null,{published,expected},owner);
  const advance=(ms=120000)=>{now+=ms;};
  return {db,docs,send,call,publish,advance,api};
}
function play(spec,style=0) {
  const game=create(spec);
  let log='',previous=-1;
  while(!game.end) {
    const h=game.hero, dist=f=>(h.x-f.x)**2+(h.z-f.z)**2;
    const f=[...game.foes].sort((a,b)=>dist(a)-dist(b))[0];
    let move=0, keys=0;
    if(f) {
      keys=31;
      const angle=heading(f.x-h.x,f.z-h.z);
      if(dist(f)>2.5) move=angle;
      if (f.attacking?.t<5 && !h.dodge) {
        keys=32;move=1+(angle+7+style*6)%32;
      }
    }
    const input=move*100+keys;
    if(input!==previous)log+=record(game.tick,move,0,keys);
    previous=input;step(game,move,0,keys);
  }
  return {game,log};
}
function victory(w) {
  for(let i=0;i<6;i++) {
    const attempt=play(w.encounter.spec,i);
    if(attempt.game.end==='won')return {id:w.encounter.id,log:attempt.log};
  }
  throw Error('Test crew could not clear '+JSON.stringify(w.encounter.spec));
}
function answer(w,correct=true) {
  const q=w.question, original=training.find(t=>t.stem===q.stem);
  const key=q.options.indexOf(original?original.options[original.answer]:'Right');
  assert.ok(key>=0);
  return {token:q.token,choice:(key+(correct?0:1))%q.options.length};
}
module.exports={owner,admin,student,fixture,play,victory,answer};
