'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const game=require('../arena/game'),br=require('../arena/royale');
const {samples,project}=require('../arena/bank');
const {access}=require('../arena/service');
const host={host:true,owner:true,key:'host'},pilot={owner:true,key:'other'};
const deck={items:samples,name:'Test'};
function room(mode='royale',bots=2) {
  return game.create({mode,bots,private:true,test:'practice',play:true,seconds:30},deck,0);
}
function send(r,actor,op,fields={},now=0,d=deck){
  game.tick(r,d,now);
  return game.update(r,d,actor,{op,round:r.round,...fields},now);
}
test('server-only selection, answer order, correct/wrong, no key or identity in pilot view',()=>{
  const r=room();
  assert.equal(game.eligible({subjects:['math']},r),false);
  assert.equal(game.eligible(pilot,r),true);
  send(r,pilot,'watch');send(r,pilot,'watch');assert.equal(r.people.length,4);
  assert.throws(()=>send(r,pilot,'start'));
  send(r,host,'start');
  const v=send(r,pilot,'watch');
  assert.deepEqual(v.question,samples[0].card);
  assert.doesNotMatch(JSON.stringify(v),/"key"|"correct"|"correctId"|"explanation"/);
  assert.equal(send(r,pilot,'answer',{index:0,choice:0}).last,'wrong');
  assert.throws(()=>send(r,pilot,'answer',{index:0,choice:1}));
  assert.equal(send(r,pilot,'answer',{index:1,choice:0}).last,'correct');
  assert.deepEqual(send(r,pilot,'fit',{index:0,part:'shield'}).question,samples[2].card);
  assert.throws(()=>send(r,pilot,'fit',{index:1,part:'shield'}));
  assert.ok(send(r,host,'watch',{},15000).players[1].answered>0);
  assert.equal(send(r,pilot,'watch',{},31000).frame.units.at(-1).skills[0],'shield');
});
test('manual move, click, shield, cooldown and no idle attacks',()=>{
  const p=[{id:1,seat:0,parts:['shield','shield','shield','shield']},{id:2,seat:1,parts:[]}];
  const g=br.begin(p,0),[a,b]=g.bots;
  br.advance(g,1000);assert.equal(a.hp,a.max);assert.equal(b.hp,b.max);
  br.input(g,1,{dx:1,slot:0,seq:1,x:b.x,y:b.y,tap:true},1000);
  br.input(g,2,{dx:0,seq:1,x:a.x,y:a.y,fire:true},1000);
  br.advance(g,1200);assert.ok(a.x>100&&b.hp<b.max);assert.equal(a.hp,a.max);
  assert.equal(a.levels[0],4);const t=a.guard;assert.ok(t>3000);
  br.input(g,1,{seq:2,slot:0},1200);br.advance(g,1280);assert.equal(a.guard,t);
  br.advance(g,7000);assert.ok(a.guard<g.step);
});
test('all four slots and every part can be activated, bots battle to a result',()=>{
  const list=require('../arena/battle').parts.map(p=>p.id);
  for(let i=0;i<12;i+=4){
    const g=br.begin([{id:'u',seat:0,parts:list.slice(i,i+4)},{id:'v',seat:1,parts:[]}],0);
    for(let j=0;j<4;j++){
      br.input(g,'u',{slot:j,seq:j,x:900,y:300},j*40);br.advance(g,(j+1)*40);
      assert.ok(g.bots[0].ready[j]>g.step);
    }
  }
  const r=room('royale',7);send(r,host,'start');
  send(r,host,'watch',{},31000);
  assert.equal(send(r,host,'watch',{},150000).phase,'results');
  assert.ok(r.game.bots.some(b=>b.damage>0));
});
test('automatic team playback and rematch',()=>{
  const r=room('team',5);send(r,host,'start');
  const v=send(r,host,'watch',{},31000);assert.ok(v.auto.duration);assert.ok(!v.frame);
  assert.equal(send(r,host,'again',{},95000).phase,'lobby');
});
test('project both banks, preserve diagrams, block holds and never trust keys from pupils',()=>{
  const blocks=[{type:'text',content:'Pick <b>one</b>'},{type:'image',url:'https://polymathlc.com.sg/a.png'},
    {type:'mcq',options:[{text:'Two',id:'a'},{text:'Zero',id:'b'}],correctId:'b'},{type:'explanation',content:'secret'}];
  const q=project('science','x',{blocks},0);assert.equal(q.card.parts[1].t,'img');assert.equal(q.correct,1);
  assert.doesNotMatch(JSON.stringify(q.card),/secret|correctId/);
  assert.throws(()=>project('science','x',{blocks,holdBack:true},0));
  assert.throws(()=>project('science','x',{blocks,releaseOn:'2099-01-01'},0));
  assert.throws(()=>project('math','x',{blocks:[blocks[0]],options:['3','4']},0));
  assert.equal(project('math','x',{blocks:[blocks[0]],options:['3','4'],correctOption:0},0).correct,0);
});
test('a written response waits for review, stays private, and earns one upgrade',()=>{
  const d={items:[project('science','x',{blocks:[{type:'text',content:'Explain'},{type:'answer'}]},0)]};
  const r=room();r.size=1;send(r,pilot,'watch');send(r,host,'start');
  const v=send(r,pilot,'answer',{index:0,text:'an explanation'},100,d);assert.equal(v.last,'review');
  assert.doesNotMatch(JSON.stringify(v),/an explanation/);
  const mark=send(r,host,'watch',{},31000,d);assert.equal(mark.phase,'mark');assert.equal(mark.reviews.length,1);
  const grade={id:v.me,index:0,correct:true};
  assert.throws(()=>send(r,pilot,'grade',grade,31000,d));
  send(r,host,'grade',grade,31200,d);assert.ok(send(r,pilot,'watch',{},31400,d).options.includes('rail'));
  assert.throws(()=>send(r,host,'grade',grade,31500,d));
});
test('enrolment, subject, grade, trial expiry and practice restriction',()=>{
  const children=[{level:'P4',subjects:'both'}], rec={status:'approved',children};
  assert.deepEqual(access(rec,50),['math','science']);
  assert.deepEqual(access({...rec,trial:true,trialEndsAt:20},50),[]);
  assert.deepEqual(access({...rec,status:'revoked'},50),[]);
  const r=room();r.private=false;r.level='P4';
  assert.ok(game.eligible({subjects:['math'],children},r));
  assert.ok(!game.eligible({subjects:['math'],children:[]},r));
  assert.throws(()=>game.create({bots:2,seconds:30,mode:'team',private:false,test:'practice'},deck,0));
});
