'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createFruits}=require('../poly-fruits');
const {loot,dayOf}=require('../poly-hunt');
const {extract}=require('../poly-science');
const training=require('../poly-cer-quiz.json');

const actor={uid:'student',teacherId:'owner'};
const fixture=topic=>({topic,blocks:[
  {type:'text',content:'<p>Which <b>one</b> &amp; why?</p>'},
  {type:'mcq',correctId:'b',options:[{id:'a',text:'Left'},{id:'b',text:'Right'}]},
  {type:'explanation',content:'Never forward this field'}
]});
function setup(science=false) {
  let now=Date.parse('2026-12-18T15:59:50Z'),queue=Promise.resolve();
  const docs=new Map();
  docs.set('studentAccess/student',{status:'approved',children:[{level:'P6',subjects:science?'science':'math'}]});
  function snap(path) {
    return {exists:docs.has(path),id:path.split('/').at(-1),data:()=>structuredClone(docs.get(path))};
  }
  const collection=root=>({
    doc:id=>({path:root+'/'+id,collection:n=>collection(root+'/'+id+'/'+n)}),
    where:(field,eq,topic)=>{
      assert.equal(root,'users/owner/questions');
      assert.equal(field,'topic'); assert.equal(eq,'==');
      const path=root+'/'+topic;
      if(!docs.has(path))docs.set(path,fixture(topic));
      return {limit:n=>({get:async()=>({size:1,docs:[snap(path)]})})};
    }
  });
  const db={collection,runTransaction(fn){
    const promise=queue.then(async()=>{
      const writes=new Map();
      const result=await fn({get:r=>{assert.equal(writes.size,0);return snap(r.path);},
        set:(r,d)=>writes.set(r.path,structuredClone(d))});
      for(const [path,d] of writes)docs.set(path,d);
      return result;
    });
    queue=promise.catch(()=>{});return promise;
  }};
  const game=createFruits(db,'wallets',(_,code)=>{throw Error(code);},undefined,()=>now);
  const call=(op='view',revision,index,who=actor)=>game.action(who,{op,revision,index});
  async function ask(move=0,target=0){
    const w=await call();return call('challenge',w.revision,{move,target});
  }
  function answer(w,correct=true){
    const {stem,options,token}=w.question;
    const q=training.find(q=>q.stem===stem);
    const pick=options.indexOf(q?q.options[q.answer]:'Right');
    assert.ok(pick>=0);
    return call('resolve',w.revision,{token,choice:(pick+(correct?0:1))%options.length,correct:!correct,damage:8000});
  }
  return {call,ask,answer,docs,advance:()=>{now+=10000;}};
}

test('CER projection keeps the key private and rejects broken, held, scheduled and unsuitable questions',()=>{
  const sample=fixture('Life Cycles');
  const read=q=>extract('a',q,'2026-12-18',4);
  assert.equal(read(sample).stem,'Which one & why?');
  assert.equal(read(sample).answer,1);
  assert.ok(read({...sample,releaseOn:'2026-12-18'}));
  for(const patch of [{holdBack:true},{notInSyllabus:true},{releaseOn:'2026-12-19'},
    {topic:'Cell Systems'},{topic2:'Forces'},{level:'S1'},{autoCheck:{state:'red'}},
    {status:'flagged'},{blocks:[...sample.blocks,{type:'image'}]},
    {blocks:[...sample.blocks,{type:'plainanswer'}]},{blocks:[...sample.blocks,sample.blocks[1]]},
    {blocks:[{type:'text',content:'<img src="x">See figure'},sample.blocks[1]]},
    {blocks:[sample.blocks[0],{...sample.blocks[1],correctId:null}]}]){
    assert.equal(read({...sample,...patch}),null);
  }
});
const IMG='https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/cer-images%2Fab.png?alt=media&token=t';
test('CER projection carries diagrams, data tables, picture and table options, never editor HTML or the key',()=>{
  const read=q=>extract('a',q,'2026-12-18',6);
  const mcq={type:'mcq',correctId:'c',options:[
    {id:'a',text:'Shape: round; Colour: red'},{id:'b',text:'Shape: flat; Colour: red'},
    {id:'c',text:'Shape: round; Colour: blue'},{id:'d',text:'Shape: flat; Colour: blue'}]};
  const q=read({topic:'Light',blocks:[
    {type:'text',content:'<div>Study the set-up in the diagram below.</div><div>H<sub>2</sub>O is <i>water</i>.</div>'},
    {type:'image',url:IMG,scale:0.6,caption:'Fig. 1'},
    {type:'table',rows:2,cols:2,data:{0:{0:'Bulb',1:'Lit?'},1:{0:'A',1:'<b>Yes</b>'}},
      merges:[],cellStyles:{'0_0':{backgroundColor:'#eef',fontWeight:'bold'},'0_1':{backgroundColor:'url(x)'}}},
    {type:'part',label:'(a)',content:'Which is correct?'},
    mcq,{type:'explanation',content:'secret'},{type:'answerKey',content:'secret'}]});
  assert.equal(q.answer,2);
  const [text,img,table,part]=q.rich.parts;
  assert.deepEqual(text.lines,[[{x:'Study the set-up in the diagram below.'}],[{x:'H'},{x:'2',f:'sub'},{x:'O is '},{x:'water',f:'i'},{x:'.'}]]);
  assert.deepEqual(img,{t:'img',src:IMG,w:0.6,caption:'Fig. 1'});
  assert.deepEqual(table.rows[0][0],{lines:[[{x:'Bulb'}]],bg:'#eef',b:1});
  assert.deepEqual(table.rows[0][1],{lines:[[{x:'Lit?'}]]});
  assert.deepEqual(table.rows[1][1],{lines:[[{x:'Yes',f:'b'}]]});
  assert.deepEqual(part.lines[0][0],{x:'(a) ',f:'b'});
  assert.deepEqual(q.rich.grid,{head:['Shape','Colour'],rows:[['round','red'],['flat','red'],['round','blue'],['flat','blue']]});
  assert.match(q.stem,/\[diagram\] Fig\. 1/);
  assert.ok(!/secret|<|correctId/.test(JSON.stringify(q.rich)));
  // Picture options and bare "(n)" markers that point at a labelled diagram.
  const pics=read({topic:'Light',blocks:[{type:'text',content:'Which one?'},{type:'image',url:IMG},
    {type:'mcq',correctId:'b',options:[{id:'a',text:'',image:IMG},{id:'b',text:'Moon',url:IMG.replace('ab','cd')}]}]});
  assert.deepEqual(pics.rich.options[0],[[{img:IMG}]]);
  assert.equal(pics.rich.grid,undefined);
  const marks=read({topic:'Light',blocks:[{type:'image',url:IMG},
    {type:'mcq',correctId:'k2',options:['(1)','( 2 )','(3)'].map((text,n)=>({id:'k'+n,text}))}]});
  assert.deepEqual(marks.options,['(1)','(2)','(3)']);
  // Shared links are turned into picture links, as CER does.
  assert.equal(read({topic:'Light',blocks:[{type:'image',url:'https://www.dropbox.com/s/x/a.png?dl=0'},mcq]}).rich.parts[0].src,
    'https://dl.dropboxusercontent.com/s/x/a.png');
});
test('CER projection refuses what it cannot show whole or safely',()=>{
  const read=q=>extract('a',q,'2026-12-18',6);
  const mcq={type:'mcq',correctId:'a',options:[{id:'a',text:'Yes'},{id:'b',text:'No'}]};
  const ok={topic:'Light',blocks:[{type:'text',content:'Is light a form of energy?'},mcq]};
  assert.ok(read(ok));
  for(const blocks of [
    [{type:'text',content:'Look at the diagram below.'},mcq],                       // diagram missing
    [{type:'image',url:'https://evil.example.com/a.png'},mcq],                         // unknown host
    [{type:'image',url:'http://firebasestorage.googleapis.com/a.png'},mcq],            // not https
    [{type:'image',url:'javascript:alert(1)'},mcq],
    [{type:'text',content:'<script>alert(1)</script>Hi'},mcq],
    [{type:'text',content:'<img src="https://evil.example.com/x.png" onerror="x()">'},mcq],
    [{type:'text',content:'<iframe src="https://polymathlc.github.io"></iframe>'},mcq],
    [{type:'text',content:'Hi'},{type:'fillblank'},mcq],                              // written part
    [{type:'text',content:'Hi'},{type:'brandNewBlock'},mcq],                          // unknown type
    [{type:'text',content:'Hi'},{type:'table',rows:40,cols:2,data:[]},mcq],           // too big
    [{type:'text',content:'Hi'},{type:'mcq',correctId:'a',options:[{id:'a',text:'Yes'},{id:'b',text:'Yes'}]}],
    [{type:'text',content:'Hi'},{type:'mcq',correctId:'a',options:[{id:'a',text:'Yes',image:'https://evil.example.com/a.png'},{id:'b',text:'No'}]}],
    [{type:'text',content:'x'.repeat(3000)},mcq]]){
    assert.equal(read({topic:'Light',blocks}),null,JSON.stringify(blocks[0]).slice(0,60));
  }
});
test('bank questions rechecked on settlement, account and class restrictions are never cached',async()=>{
  const {call,ask,answer,docs}=setup(true);
  const a=await ask();
  assert.equal(a.question.stem,'Which one & why?');
  assert.deepEqual(Object.keys(a.question).sort(),['mode','move','options','rich','stem','token','topic']);
  assert.deepEqual(a.question.rich,{parts:[{t:'text',lines:[[{x:'Which '},{x:'one',f:'b'},{x:' & why?'}]]}],
    options:[[[{x:'Left'}]],[[{x:'Right'}]]]});
  assert.ok(!JSON.stringify(a).includes('Never forward'));
  assert.equal((await call()).question,undefined);
  const row=docs.get('users/owner/questions/'+a.question.topic);
  row.holdBack=true;
  await assert.rejects(answer(a),/replaced/);
  assert.equal((await call()).revision,a.revision);
  row.holdBack=false;
  docs.get('studentAccess/student').status='revoked';
  await assert.rejects(answer(a),/paused/);
  docs.get('studentAccess/student').status='approved';
  const done=await answer(a);
  assert.equal(done.result.correct,true);
  assert.equal(done.result.key,1);
  assert.equal(done.result.solution,'Option 2: Right');
  assert.equal(done.result.explain,'');
});
test('stale, forged, replayed or overlapping requests cannot double settle a hit',async()=>{
  const {call,ask,answer}=setup();
  await assert.rejects(ask(1),/locked_move/);
  await assert.rejects(ask(0,99),/not_ready/);
  const a=await ask(),b=await ask();
  assert.equal(b.question.stem,a.question.stem);
  await assert.rejects(answer(a),/changed/);
  await assert.rejects(call('resolve',b.revision,{token:'bad',choice:0}),/stale_question/);
  await assert.rejects(call('resolve',b.revision,{token:b.question.token,choice:-1}),/invalid_choice/);
  const outcome=await Promise.allSettled([answer(b,false),answer(b)]);
  assert.deepEqual(outcome.map(r=>r.status),['fulfilled','rejected']);
  const weak=outcome[0].value;
  assert.deepEqual(weak.result.hits,[{target:0,damage:4}]);
  assert.equal(weak.hunt.turn,1);
  assert.equal((await answer(await ask(0,1))).result.hits[0].damage,45);
  await assert.rejects(call('resolve',(await call()).revision,{token:b.question.token,choice:0}),/stale_question/);
});
test('two waves count five actual kills, drops reconcile, only ten additional answers enable each refresh',async()=>{
  const {call,ask,answer}=setup();
  let w=await call();
  for(let set=1;set<=2;set++){
    assert.equal(w.hunt.set,set);
    assert.equal(w.hunt.enemies.length,2);
    let drops=0,turns=0;
    while(w.hunt.kills<5 && turns++<20){
      const target=w.hunt.enemies.findIndex(e=>e.hp);
      const n=w.hunt.enemies.filter(e=>e.hp).length;
      const move=w.mastery[0]>=30 && w.hunt.focus?1:0;
      const before=w;
      w=await answer(await ask(move,target));
      assert.equal(w.result.hits.length,move?n:1);
      drops+=w.result.drops.length;
      assert.equal(w.hunt.kills,drops);
      assert.equal(w.balance-before.balance,w.result.drops.reduce((a,b)=>a+b.beli,0));
      assert.equal(w.hunt.enemies.length,drops>=2?3:2);
      assert.deepEqual((await call()).hunt,w.hunt);
    }
    assert.equal(drops,5);
    const balance=w.balance,mastery=w.mastery;
    const stems=new Set();
    for(let n=0;n<10;n++){
      await assert.rejects(ask(0),/complete/);
      const q=await ask(-1);
      stems.add(q.question.stem);
      w=await answer(q,n%2===0);
      assert.equal(w.balance,balance);
      assert.deepEqual(w.mastery,mastery);
      assert.equal(w.hunt.extra,(n+1)%10);
      assert.equal(w.hunt.kills,n<9?5:0);
    }
    assert.equal(stems.size,10);
    await assert.rejects(ask(-1),/locked_move/);
  }
});
test('midnight in Singapore invalidates pending questions and refreshes only the hunt',async()=>{
  const {ask,answer,call,advance}=setup();
  await answer(await ask());
  const a=await ask(); advance();
  await assert.rejects(answer(a),/stale_question/);
  const b=await call();
  assert.equal(a.hunt.day,'2026-12-18');
  assert.equal(b.hunt.day,'2026-12-19');
  assert.equal(dayOf(Date.parse('2026-12-18T16:00Z')),b.hunt.day);
  assert.equal(b.hunt.turn,0);
  assert.equal(b.mastery[0],45);
});
test('all 10,000 loot buckets, duplicate conversion and five item tiers',()=>{
  const totals=Array(26).fill(0),bag=Array(5).fill(0);
  for(let r=0;r<10000;r++){
    const rolls=[0,r,r,0];
    const w={net:0,owned:[0]};
    const d=loot(w,()=>rolls.shift());
    if(d.fruit!=null)totals[d.fruit]++;
    if(d.item!=null)bag[d.item]++;
    assert.equal(w.net,4);
  }
  assert.deepEqual(totals.slice(22),[1,1,1,2]);
  assert.equal(totals.reduce((a,b)=>a+b),800);
  assert.deepEqual(bag,[2400,1100,400,90,10]);
  const w={net:0,owned:[0,22]};
  assert.equal(loot(w,()=>0).duplicate,22);
  assert.equal(w.net,19);
  assert.equal(w.owned.length,2);
});
test('existing owners keep their mythical and old 24-entry mastery arrays extend safely',async()=>{
  const {call,docs}=setup();
  docs.set('wallets/poly-wallet-student',{net:500,owned:[0,22],equipped:0,revision:7,mastery:Array(24).fill(37)});
  const a=await call('equip',7,22);
  assert.equal(a.mastery[22],37);
  const b=await call('buy',8,25);
  assert.equal(b.mastery[25],0);
  assert.equal(b.equipped,25);
});
test('the server copy of option-table.js matches the page copy',()=>{
  const fs=require('node:fs'),path=require('node:path');
  assert.equal(fs.readFileSync(path.join(__dirname,'../option-table.js'),'utf8'),
    fs.readFileSync(path.join(__dirname,'../../option-table.js'),'utf8'));
});
