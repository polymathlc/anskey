'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFruits, spinPick } = require('../poly-fruits');

function makeShop(spinRoll) {
  const docs = new Map();
  let queue = Promise.resolve();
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
  const fruits = createFruits(db, 'test', (_,code) => { throw Error(code); }, undefined, undefined, spinRoll);
  return {
    db, docs, fruits, mark: (rows, uid='student1') => fruits.record(uid, 'seat', 1, rows),
    run: (op='view', args={}, actor={uid:'student1'}) => fruits.action(actor, { op, ...args })
  };
}
const right = i => ({ qid:String(i), m:'correct', confirmed:true });

test('one confirmed reward per lesson question, across resends, reconnects and corrections', async () => {
  const {mark, run} = makeShop();
  const rows = [right(1),right(1),{...right(2),pred:1},{...right(3),confirmed:false},
    {...right(4),m:'partial'},{...right(5),m:'wrong'}];
  await mark(rows);
  await mark(rows);
  await mark(rows,'student2');
  assert.equal((await run()).balance,10);
  assert.equal((await run('view',{uid:'student1'},{uid:'student2'})).balance,0);
  await mark([{...right(1),m:'wrong'}]);
  assert.equal((await run()).balance,0);
  await mark([right(1)]);
  assert.equal((await run()).balance,10);
  await assert.rejects(run('view',{},{uid:'student1',anonymous:true}),/join_required/);
  await assert.rejects(run('earn',{amount:999}),/invalid_op/);
});

test('server prices, ownership, concurrent spends and post-purchase corrections', async () => {
  const {mark,run} = makeShop();
  await mark([1,2,3].map(right));
  const args = { index:1, revision:1, cost:0, balance:999 };
  await assert.rejects(run('equip',args),/ownership/);
  await assert.rejects(run('draw',args),/balance/);
  await assert.rejects(run('buy',{...args,index:-1}),/invalid_fruit/);
  const results = await Promise.allSettled([run('buy',args),run('buy',args)]);
  assert.deepEqual(results.map(x=>x.status),['fulfilled','rejected']);
  assert.equal((await run()).balance,0);
  await assert.rejects(run('buy',{...args,revision:2}),/ownership/);
  await mark([{...right(1),m:'wrong'}]);
  assert.equal((await run()).adjustment,10);
  assert.equal((await run('equip',{index:0,revision:3})).equipped,0);
  await mark([right(1)]);
  assert.equal((await run()).adjustment,0);
  assert.deepEqual((await run()).owned,[0,1]);
});

test('a draw adds one unowned fruit until the collection is complete', async () => {
  const {mark,run} = makeShop();
  await mark(Array.from({length:120},(_,i)=>right(i)));
  let w = await run();
  while (w.owned.length < w.ids.length - w.dropOnly.length) {
    const next = await run('draw',{revision:w.revision});
    assert.equal(next.balance,w.balance-50);
    assert.equal(next.owned.length,w.owned.length+1);
    assert.ok(!w.owned.includes(next.equipped));
    w = next;
  }
  assert.equal(new Set(w.owned).size,23);
  for (const index of [22,23,24]) {
    assert.ok(!w.owned.includes(index));
    assert.equal(w.prices[index],null);
    await assert.rejects(run('buy',{revision:w.revision,index}),/drop_only/);
  }
  await assert.rejects(run('draw',{revision:w.revision}),/complete/);
});

test('lesson integration accepts only authenticated teacher marks for this lesson', async () => {
  const {db,run} = makeShop();
  const { withFruits } = require('../poly-fruits-route');
  const { LiveClassError, LIVE_CLASS_ORIGINS } = require('../live-class');
  let teacher = false, authenticated = true, saves = 0;
  const route = withFruits({
    handler: () => 'original',
    identify: async () => {
      if (!authenticated) throw new LiveClassError(403,'app_check_required','Denied');
      return { uid:'student1', isTeacher:teacher };
    },
    action: async () => ({ filed: ++saves })
  },db);
  const call = (body,origin=LIVE_CLASS_ORIGINS[1]) => route({
    body, method:'POST', get: key => key === 'origin' ? origin : 'application/json'
  }, { set(){}, status(n){ this.code=n;return this; }, json(data){ return [this.code,data]; } });
  const person = { identity:'r:family_child', uid:'student1', rows:[
    {...right(1),id:'123-q1',q:'Test'}, {...right(2),id:'124-q2',q:'Test'}
  ] };
  const lesson = {action:'learn',epoch:123,people:[person]};
  assert.equal(await call({action:'status'}),'original');
  assert.equal((await call(lesson))[0],403);
  teacher = true;
  assert.equal((await call(lesson,'https://example.invalid'))[0],403);
  assert.equal(saves,0);
  await call({...lesson,people:[{...person,identity:'g:demo-1'}]});
  assert.equal((await run()).balance,0);
  assert.deepEqual(await call(lesson),[200,{filed:2}]);
  await call(lesson);
  teacher = false;
  const view = {action:'fruits',op:'view'};
  assert.equal((await call(view))[1].balance,10);
  authenticated = false;
  assert.equal((await call(view))[0],403);
});

function lessonShop() {
  const {docs,fruits,mark,run} = makeShop();
  docs.set('main',{open:true,epoch:1});
  return {docs,fruits,run,mark,
    student:(op,args={})=>run(op,{epoch:1,...args}),
    teacher:(op,args={})=>run(op,{epoch:1,...args},{uid:'teacher',isTeacher:true})};
}
test('Vanilla is locked for one lesson, preserves Beli, resets next lesson and cannot assign a boss',async () => {
  const {docs,fruits,run,student,mark} = lessonShop();
  await assert.rejects(student('session'),/join_required/);
  await fruits.join('student1',1,'seat');
  assert.equal((await student('session')).mode,'choose');
  assert.equal((await run()).reason,'choose');
  await student('choose',{mode:'vanilla'});
  await mark([right(1)]);
  await fruits.join('student1',1,'seat');
  await assert.rejects(student('choose',{mode:'poly'}),/mode_set/);
  await assert.rejects(student('assign',{index:1,hp:500}),/teacher_only/);
  await assert.rejects(student('toggle',{enabled:true}),/teacher_only/);
  assert.deepEqual(await run(),{locked:true,reason:'vanilla'});
  assert.equal((await student('session')).wallet,undefined);
  docs.set('main',{open:true,epoch:2});
  assert.equal((await run()).balance,10);
  await fruits.join('student1',2,'seat');
  assert.equal((await run('session',{epoch:2})).mode,'choose');
  await assert.rejects(student('session'),/lesson_ended/);
});

test('focus locks dashboard and class including stale purchases, keeps rewards and boss HP',async () => {
  const {fruits,run,student,teacher,mark} = lessonShop();
  await fruits.join('student1',1,'seat');
  await student('choose',{mode:'poly'});
  await teacher('assign',{index:3,hp:500});
  await mark([right(1),right(2),right(3)]);
  const {revision} = await run();
  await teacher('toggle',{enabled:false});
  await mark([right(4)]);
  for (const op of ['view','buy','equip','hero','attack','draw','spin']) {
    assert.deepEqual(await run(op,{index:1,revision}),{locked:true,reason:'focus'});
  }
  assert.equal((await student('session')).wallet,undefined);
  assert.equal((await teacher('session')).raid.hp,500);
  await teacher('toggle',{enabled:true});
  await assert.rejects(run('buy',{index:1,revision}),/changed/);
  const w = (await student('session')).wallet;
  assert.equal(w.balance,40);
  assert.equal(w.raid.charges,4);
  assert.equal(w.raid.hp,500);
});

test('shared boss uses real damage, one hit per charge and mastery per fruit',async () => {
  const {docs,fruits,run,student,teacher,mark} = lessonShop();
  await fruits.join('student1',1,'seat');
  await fruits.join('student2',1,'seat2');
  const other = (op,args={})=>run(op,{epoch:1,...args},{uid:'student2',anonymous:true});
  await student('choose',{mode:'poly'});
  await other('choose',{mode:'poly'});
  await assert.rejects(teacher('assign',{index:7,hp:-1}),/invalid_boss/);
  await teacher('assign',{index:7,hp:165});
  const move={move:0,target:0};
  await assert.rejects(student('challenge',{index:move,revision:(await run()).revision}),/not_ready/);
  await mark([1,2,3,4].map(right));
  await fruits.record('student2','seat2',1,[right(1)]);
  const w = await run();
  await assert.rejects(student('attack',{index:0,revision:w.revision}),/question_required/);
  await assert.rejects(student('challenge',{index:{move:1},revision:w.revision}),/locked_move/);
  const hit=async (call,revision,j=0)=>{
    const ask=await call('challenge',{index:{move:j},revision});
    const {token,stem}=ask.question;
    const q=require('../poly-cer-quiz.json').find(q=>q.stem===stem);
    const choice=ask.question.options.indexOf(q.options[q.answer]);
    return call('resolve',{revision:ask.revision,index:{token,choice}});
  };
  const first = await hit(student,w.revision);
  await assert.rejects(hit(student,w.revision),/changed/);
  const second = await hit(student,first.revision);
  assert.equal(second.mastery[0],90);
  const otherHit = await hit(other,(await other('view')).revision);
  assert.equal(otherHit.raid.hp,30);
  assert.equal(otherHit.raid.charges,0);
  const last = await hit(student,second.revision,1);
  assert.equal(last.mastery[0],120);
  assert.equal(last.raid.hp,0);
  assert.equal(last.raid.damage,120);
  assert.equal((await teacher('session')).raid.hp,0);
  await teacher('assign',{index:4,hp:200});
  await assert.rejects(hit(student,last.revision,1),/changed/);
  const next = await student('buy',{index:1,revision:(await run()).revision});
  assert.equal(next.mastery[1],0);
  assert.equal(next.raid.charges,1);
  assert.equal(next.raid.damage,0);
  await assert.rejects(hit(student,next.revision,1),/locked_move/);
  docs.set('main',{open:false,epoch:1});
  assert.equal((await run()).raid,null);
  assert.equal((await run()).mastery[0],120);
});

test('per-student focus survives rejoin and class changes, never exposes the roster', async () => {
  const {fruits,run,teacher,student,mark} = lessonShop();
  const seat = 'r:class_one';
  const pause = {identity:seat,enabled:false};
  await fruits.join('student1',1,seat);
  await fruits.join('student2',1,'g:class_two');
  await student('choose',{mode:'poly'});
  const other = (op,args={})=>run(op,{epoch:1,...args},{uid:'student2'});
  await other('choose',{mode:'poly'});
  await assert.rejects(student('student',pause),/teacher_only/);
  await assert.rejects(teacher('student',{...pause,identity:'t:teacher'}),/invalid_student/);
  assert.deepEqual((await teacher('student',pause)).paused,[seat]);
  await fruits.join('student1',1,seat);
  assert.equal((await student('session')).enabled,false);
  assert.equal((await other('session')).enabled,true);
  assert.equal((await other('session')).paused,undefined);
  await mark([right(1)]);
  await teacher('toggle',{enabled:false});
  assert.equal((await other('view')).reason,'focus');
  await teacher('toggle',{enabled:true});
  assert.equal((await run()).reason,'focus');
  assert.equal((await other('session')).enabled,true);
  await teacher('student',{...pause,enabled:true});
  assert.equal((await run()).balance,10);
  await teacher('toggle',{enabled:false});
  await teacher('student',pause);
  await teacher('student',{...pause,enabled:true});
  assert.equal((await run()).reason,'focus');
});

test('one slot per missing mythical, fixed even after collecting the market', () => {
  const market = [...Array(22).keys(),25];
  for (const owned of [[0], market, market.concat(23)]) {
    const counts = [0,0,0];
    for (let slot=0; slot<1000; slot++) {
      const id = spinPick(owned, n => n===1000 ? slot : n-1);
      if ([22,23,24].includes(id)) counts[id-22]++;
      else assert.equal(id,25);
    }
    assert.deepEqual(counts, [1,owned.includes(23)?0:1,1]);
  }
});

test('a spin charges only once, ignores the posted reward and does not consume lucky draws', async () => {
  const {docs,run} = makeShop(() => 1);
  await assert.rejects(run('spin',{revision:0, balance:999}),/balance/);
  docs.set('poly-wallet-student1',{net:100,owned:[0],revision:2,equipped:0,lucky:1});
  const req = {revision:2,index:24,cost:0};
  const results = await Promise.allSettled([run('spin',req),run('spin',req)]);
  const next=results[0].value;
  assert.match(results[1].reason.message,/changed/);
  assert.deepEqual(next.spin, {fruit:23,duplicate:false,refund:0});
  assert.equal(next.equipped,23);
  assert.equal(next.balance,50);
  assert.equal(next.lucky,1);
  const second=await run('spin',{revision:next.revision});
  assert.deepEqual(second.owned,[0,23,2]);
  assert.equal(second.balance,0);
  assert.equal((await run()).equipped,2);
});

test('a full market converts duplicates and a full atlas prevents spending', async () => {
  const {docs,run} = makeShop(n=>n-1);
  const owned = [...Array(22).keys(),25];
  docs.set('poly-wallet-student1',{net:100,owned,revision:1,equipped:4});
  const r = await run('spin',{revision:1});
  assert.deepEqual(r.spin,{fruit:25,duplicate:true,refund:15});
  assert.equal(r.equipped,4);
  assert.equal(r.balance,65);
  const key='poly-wallet-student1';
  docs.get(key).owned.push(22,23,24);
  await assert.rejects(run('spin',{revision:r.revision}),/complete/);
  assert.equal((await run()).balance,65);
});
