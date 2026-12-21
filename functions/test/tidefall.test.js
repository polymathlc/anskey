'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {owner,admin,student,fixture,victory,answer,play}=require('./tide-fixture');
const {BUILD, RELEASE}=require('../tidefall');
const E=require('../tide-engine.mjs');

test('classic is unchanged until the owner explicitly publishes this build',async()=>{
  const {send,call,docs,publish}=fixture();
  const view=()=>send(student,{op:'view'});
  const w=await view();
  assert.equal(w.tide,undefined);
  assert.ok((await send(student,{op:'challenge',revision:w.revision,index:{move:0,target:0}})).question);
  for(const op of ['view','start','clear','answer','release','reset']) {
    await assert.rejects(call(op,w,{preview:true,isTeacher:true,polyAdmin:true}),/admin_only/);
    await assert.rejects(call(op,w,{published:true}),/unpublished/);
  }
  for(const bad of [{published:'yes'},{published:true,build:'other'},{published:true,revision:2}]){
    docs.set('game/'+RELEASE,bad);
    assert.equal((await view()).tide,undefined);
  }
  docs.delete('game/'+RELEASE);
  assert.equal((await call('view',null,{},admin)).tide.canPublish,false);
  await assert.rejects(call('release',null,{published:true,expected:0},admin),/owner_only/);
  await assert.rejects(call('release',null,{published:1,expected:0},owner),/release_changed/);
  await assert.rejects(call('release',null,{published:true,expected:0,build:'another'},owner),/invalid_build/);
  const twins=await Promise.allSettled([publish(),publish()]);
  assert.equal(twins.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await view()).tide.published,true);
  await assert.rejects(send(student,{op:'challenge',revision:1,index:{move:0,target:0}}),/game_changed/);
  await assert.rejects(call('reset',await view()),/admin_only/);
  const battle=await call('start',await view());
  await assert.rejects(publish(false,0),/release_changed/);
  assert.equal((await publish(false,1)).tide.published,false);
  assert.equal((await view()).tide,undefined);
  await assert.rejects(call('clear',battle,victory(battle)),/unpublished/);
  assert.equal(docs.get('game/'+RELEASE+'-2').published,false);
});

test('preview is a separate per-admin sandbox, with all fruit or a starter loadout',async()=>{
  const {call,docs,advance}=fixture();
  const qa=(op,w,args)=>call(op,w,args,owner);
  const w=await qa('view');
  assert.equal(w.owned.length,26); assert.ok(w.mastery.every(m=>m>=180));
  assert.ok(w.tide.preview && w.tide.canPublish && !w.tide.published);
  assert.deepEqual(w.ids,E.FRUITS.map(f=>f.id));
  let equipped=await qa('equip',w,{id:25});
  equipped=await qa('hero',equipped,{id:2});
  const run=await qa('start',equipped,{region:3,boss:7});
  assert.equal(run.encounter.spec.fruit,25);
  assert.equal(run.encounter.spec.hero,2);
  assert.equal(run.encounter.spec.region,3);
  assert.equal(run.encounter.spec.boss,7);
  advance();
  const q=await qa('clear',run,victory(run));
  const r=await qa('answer',q,answer(q));
  assert.equal(r.hunt.kills,1);
  assert.equal((await call('view',null,{},admin)).hunt.kills,0);
  const fresh=await qa('reset',r,{starter:true});
  assert.deepEqual(fresh.owned,[0]);
  const bought=await qa('buy',fresh,{id:3});
  assert.equal(bought.equipped,3);assert.equal(bought.balance,470);
  assert.ok([...docs.keys()].filter(k=>k.startsWith('game/')).every(k=>k.startsWith('game/poly-preview-')));
});

test('a CER finisher keeps its cleared fruit and technique if equipment changes',async()=>{
  const {call,advance}=fixture();
  const test=(op,w,args)=>call(op,w,args,owner);
  const start=await test('start',await test('view'));
  advance();
  const asked=await test('clear',start,victory(start));
  const other=await test('equip',asked,{id:25});
  const again=await test('ask',other,{move:0,fruit:25});
  assert.equal(again.tide.fruit,0);
  assert.equal(again.question.move,3);
  assert.equal(again.question.stem,asked.question.stem);
  const done=await test('answer',again,answer(again));
  assert.equal(done.mastery[0],180+153);
  assert.equal(done.mastery[25],180);
  assert.equal(done.equipped,25);
});

test('replay is bounded and CER gates the next shore through reloads, revocation and races',async()=>{
  const {send,call,docs,publish,advance}=fixture();
  await publish();
  const view=()=>send(student,{op:'view'});
  const w=await view();
  const start=await call('start',w,{seed:1,fruit:25,mastery:9999});
  assert.equal(start.encounter.spec.fruit,0); assert.equal(start.encounter.spec.mastery,0);
  await assert.rejects(call('ask',start),/no_clear/);
  const correct=victory(start);
  await assert.rejects(call('clear',start,correct),/incomplete/);
  advance();
  for(const log of ['','/$!','00000','0000000000','_____','0'.repeat(20000)]) {
    await assert.rejects(call('clear',start,{...correct,log,kills:99,hp:999,damage:1e6}),/incomplete/);
  }
  const retry=await call('start',start);
  advance();
  assert.deepEqual(start.encounter.spec,retry.encounter.spec);
  await assert.rejects(call('clear',retry,correct),/stale_round/);
  const q=await call('clear',retry,victory(retry));
  assert.equal(q.balance,0);assert.equal(q.hunt.kills,0);
  assert.equal((await view()).tide.phase,'question');
  await assert.rejects(call('start',q),/question_required/);
  const again=await call('ask',q);
  assert.deepEqual(q.question.options,again.question.options);
  assert.equal(q.question.stem,again.question.stem);
  assert.notEqual(q.question.token,again.question.token);
  await assert.rejects(call('answer',again,answer(q)),/stale_question/);
  await assert.rejects(call('answer',again,{token:again.question.token,choice:999}),/invalid_choice/);
  const account=docs.get('studentAccess/pupil');
  account.status='revoked';
  await assert.rejects(call('answer',again,answer(again)),/paused/);
  account.status='approved';
  const res=await Promise.allSettled([1,2].map(()=>call('answer',again,{...answer(again,false),correct:true,beli:1000})));
  assert.equal(res.filter(r=>r.status==='fulfilled').length,1);
  const next=res.find(r=>r.value).value;
  assert.equal(next.result.correct,false);assert.equal(next.mastery[0],4);
  assert.equal(next.hunt.kills,1);assert.equal(next.result.drops.length,1);
  assert.equal(next.tide.offers.length,2);
  assert.ok(next.balance<=25);
  await assert.rejects(call('start',next),/choose_relic/);
  await assert.rejects(call('relic',next,{id:20}),/no_relic/);
  const picked=await call('relic',next,{id:next.tide.offers[0]});
  assert.equal((await call('start',picked)).encounter.spec.round,2);
  advance(86400000);
  assert.equal((await view()).tide.phase,'ready');
  assert.equal((await view()).hunt.kills,0);
});

test('full daily loop, five drops, ten CER refreshes, no key leak, rich question edited before marking',async()=>{
  const bank={blocks:[
    {type:'text',content:'Which one?'},
    {type:'image',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIGBgAJ/4D/X3rP/8AAAAASUVORK5CYII='},
    {type:'mcq',correctId:'b',options:[{id:'a',text:'Left'},{id:'b',text:'Right'}]},
    {type:'explanation',content:'Teacher ONLY'}]};
  const {docs,call,publish,advance}=fixture(bank);
  await publish();
  let w=await call('view');
  for(let i=1;i<=5;i++){
    const run=await call('start',w);
    advance();
    let q=await call('clear',run,victory(run));
    if(i===1){
      assert.ok(q.question.rich.parts.some(p=>p.t==='img'));
      assert.doesNotMatch(JSON.stringify(q),/correctId|Teacher ONLY|signature|"key"/);
      docs.get('users/owner/questions/'+q.question.topic).holdBack=true;
      await assert.rejects(call('answer',q,answer(q)),/replaced/);
      q=await call('ask',q);
    }
    w=await call('answer',q,answer(q));
    assert.equal(w.result.drops.length,1);
    assert.equal(w.hunt.kills,i);
    assert.equal(q.question.move,[0,1,2,3,3][i-1]);
    assert.equal(w.mastery[0],[45,126,225,378,531][i-1]);
    if(i<5) w=await call('relic',w,{id:w.tide.offers[0]});
  }
  assert.equal(w.tide.phase,'refresh');
  const net=w.balance;
  for(let i=1;i<=10;i++){
    await assert.rejects(call('start',w),/question_required/);
    const q=await call('ask',w);
    w=await call('answer',q,answer(q,false));
    assert.equal(w.hunt.extra,i%10);
    assert.equal(w.balance,net);
  }
  assert.equal(w.hunt.set,2); assert.equal(w.hunt.kills,0);
  assert.deepEqual(w.tide.relics,[]);
});

test('live mode respects teacher focus, class charges, replacement bosses and vanilla',async()=>{
  const {api,docs,send,call,publish,advance}=fixture();
  const set=(op,args)=>send(owner,{op,epoch:77,...args});
  docs.set('game/main',{open:true,epoch:77});
  await publish();
  await api.join(student.uid,77,'r:one');
  assert.ok((await send(student,{op:'view'})).locked);
  await send(student,{op:'choose',mode:'poly',epoch:77});
  await set('assign',{index:3,hp:500});
  await assert.rejects(call('start',await call('view')),/no_charge/);
  await api.record(student.uid,'r:one',77,[{qid:'x',confirmed:true,m:'correct'}]);
  let w=await call('start',await call('view'));
  assert.equal(w.encounter.spec.raid,true);assert.equal(w.encounter.spec.boss,3);
  await set('student',{identity:'r:one',enabled:false});
  assert.equal((await call('clear',w,victory(w))).reason,'focus');
  await set('student',{identity:'r:one',enabled:true});
  await set('assign',{index:6,hp:200});
  await assert.rejects(call('clear',await call('view'),victory(w)),/stale_round/);
  w=await call('start',await call('view'));
  advance();
  const q=await call('clear',w,victory(w));
  const done=await call('answer',q,answer(q));
  assert.equal(done.raid.charges,0); assert.equal(done.raid.damage,45);
  assert.equal(done.raid.hp,155); assert.equal(done.hunt,null);
  assert.deepEqual(done.result.drops,[]);
  await assert.rejects(call('start',done),/no_charge/);
});

test('26 unique kits, all 104 skills fire, all eight guardians and all four terrains replay',()=>{
  const names=new Set();
  for (const [i,fruit] of E.FRUITS.entries()){
    const spec={fruit:i,hero:i%4,mastery:180,region:i%4,boss:i%8,round:2,set:1,seed:987+i*7,raid:false,relics:[]};
    for(const [j,skill] of fruit.skills.entries()){
      const sim=E.create(spec);
      E.step(sim,0,0,2<<j);
      assert.equal(sim.hero.action,skill.kind); assert.ok(sim.hero.cd[j]);
      assert.ok(E.MOVES[skill.kind]);
      if(skill.effect) assert.ok(E.EFFECTS[skill.effect]);
      names.add(skill.name);
      const locked=E.create({...spec,mastery:E.GATES[j]-1});
      E.step(locked,0,0,2<<j);
      assert.equal(locked.hero.action,null);
    }
    const {log,game}=play(spec);
    assert.equal(game.end,'won');
    assert.deepEqual(E.replay(spec,log),{ticks:game.tick,kills:game.kills,hp:game.hero.hp});
  }
  assert.equal(E.FRUITS.length,26);
  assert.equal(names.size,104);
});

test('a private raid cannot touch an actual open, paused classroom or another account',async()=>{
  const {call,docs,advance,api}=fixture();
  docs.set('game/main',{open:true,epoch:77});
  docs.set('game/poly-room-77',{epoch:77,enabled:false,raid:{hp:40,boss:3,max:300}});
  await api.join(admin.uid,77,'r:qa');
  const before=structuredClone(docs);
  const test=(op,w,args)=>call(op,w,args,admin);
  let w=await test('reset',await test('view'),{raid:true,boss:7});
  assert.equal(w.live,true);
  assert.equal(w.tide.canPublish,false);
  assert.equal(w.hunt,null);
  assert.deepEqual(w.raid,{hp:200,max:200,boss:7,damage:0,charges:3});
  w=await test('equip',w,{id:22});
  w=await test('start',w,{boss:0,region:3});
  assert.equal(w.encounter.spec.boss,7);
  assert.equal(w.encounter.spec.region,3);
  advance();
  const q=await test('clear',w,victory(w));
  const done=await test('answer',q,answer(q,true));
  assert.equal(done.raid.hp,23);assert.equal(done.raid.charges,2);
  assert.equal((await test('view')).raid.damage,177);
  w=await test('reset',done,{starter:true});
  assert.equal(w.live,false);assert.equal(w.raid,null);assert.equal(w.hunt.kills,0);
  assert.equal(w.lucky,1);
  assert.equal(docs.size,before.size+1);
  for(const [name,data] of before) assert.deepEqual(docs.get(name),data);
});

test('HTTP preview and release use the verified identity, including revocation and owner UID',async()=>{
  const {createLiveClassService}=require('../live-class');
  const {TEACHER_EMAIL,APP_ID}=require('../live-service');
  const {db}=fixture();
  const account={uid:'teacher',email:TEACHER_EMAIL,email_verified:true};
  const staff={uid:'testAdmin',email:'admin@polymathlc.com.sg',email_verified:true};
  const tokens=new Map([
    ['owner',account],['staff',staff],['unknown',{...account,uid:'unrelated'}],
    ['student',{uid:'pupil',email:'student@example.invalid',email_verified:true}],
    ['unverified',{...staff,email_verified:false}],['guest',{...staff,firebase:{sign_in_provider:'anonymous'}}]
  ]);
  const route=createLiveClassService({
    db,appCheck:{verifyToken:async()=>({appId:APP_ID})},
    auth:{
      verifyIdToken:async(token,checkRevoked)=>{
        assert.equal(checkRevoked,true);
        if(!tokens.has(token))throw Error('revoked');
        return tokens.get(token);
      },
      getUserByEmail:async()=>({uid:account.uid,emailVerified:true})
    }
  }).handler;
  async function post(token,fields) {
    const headers={origin:'https://polymathlc.com.sg','content-type':'application/json',
      authorization:'Bearer '+token,'x-firebase-appcheck':'app'};
    const body={action:'fruits',op:'tide',index:{op:'view',build:BUILD,preview:true,...fields},
      isTeacher:true,polyAdmin:true,uid:account.uid};
    const res={set(){return this;},status(n){this.code=n;return this;},json(data){this.data=data;}};
    await route({method:'POST',get:key=>headers[key],body,rawBody:Buffer.from(JSON.stringify(body))},res);
    return res;
  }
  for(const token of ['unknown','student','unverified','guest'])assert.equal((await post(token)).code,403);
  assert.equal((await post('revoked')).code,401);
  assert.equal((await post('student',{preview:false,published:true})).data.error.code,'unpublished');
  assert.equal((await post('staff')).data.tide.canPublish,false);
  const release={op:'release',published:true,expected:0};
  assert.equal((await post('staff',release)).code,403);
  assert.equal((await post('owner')).data.tide.canPublish,true);
  assert.equal((await post('owner',release)).data.tide.published,true);
  assert.equal((await post('student',{preview:false})).data.tide.published,true);
  tokens.delete('owner');
  assert.equal((await post('owner',{...release,published:false,expected:1})).code,401);
});
