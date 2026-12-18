'use strict';
const rich = require('../poly-cer-rich');
const { randomUUID, createHash } = require('node:crypto');
class Problem extends Error {
  constructor(message,status=400) { super(message); this.status=status; }
}
function check(ok,message,status) { if(!ok) throw new Problem(message,status); }
const day = now => new Date(now+28800000).toISOString().slice(0,10);
const clean = (s,n=120)=>typeof s==='string'?s.trim().slice(0,n):'';
const idOK = id=>typeof id==='string' && /^[\w.-]{1,180}$/.test(id) && id!=='.' && id!=='..';
const available = (q,now)=>q && !q.holdBack && !q.hidden && !q.deleted && !q.archived && !q.disabled &&
  !q.notInSyllabus && !q.flagged && !['amber','red','error'].includes(q.autoCheck?.state) &&
  (!q.status || ['active','approved','published'].includes(q.status)) && (!q.releaseOn || q.releaseOn<=day(now));
const info=(bank,id,q)=>({bank,id,title:clean(q.title)||clean(q.topic)||'Untitled',number:Number(q.qno)||0,
  level:clean(q.level,30),topic:[clean(q.topic),clean(q.topic2)].filter(Boolean).join(' · ')});
const digest = q=>createHash('sha256').update(JSON.stringify(q)).digest('hex');

// Only projected question-side fields leave this module. No key, answer image,
// rubric, explanation, authored solution or editor markup travels to a pilot.
function project(bank,id,q,now) {
  check(available(q,now) && Array.isArray(q.blocks),'Question unavailable or on hold. Choose another question.');
  const blocks=[], choices=[], written=[];
  for(const b of q.blocks) {
    if(!b || ['answerKey','explanation','pageBreak','objectivesBox'].includes(b.type))continue;
    if(b.type==='mcq') { choices.push(b); continue; }
    if(['answer','plainanswer','answerLine','workingSpace','openLines'].includes(b.type)){
      if(b.type!=='workingSpace')written.push(b);
      continue;
    }
    if(b.type==='fillblank'){
      written.push(b);
      blocks.push({type:'text',content:String(b.text||'').replace(/\[\[[\s\S]+?\]\]/g,'_____')});
      continue;
    }
    check(['image','table','text','part','commonMistake'].includes(b.type) && !(b.type==='image' && b.annotate),
      'This question needs a feature available only in the original app.');
    blocks.push(b);
  }
  if(bank==='math' && Array.isArray(q.options) && q.options.length){
    choices.push({options:q.options.map((text,i)=>({id:i,text})),correctId:q.correctOption});
  }
  const stem=rich.stem({...q,blocks});
  check(stem?.parts.length && stem.plain && stem.plain.length<=9000,'The entire question cannot be displayed in the arena.');
  check(stem.media || !/\b(?:diagram|figure|graph|table|picture|illustration|chart)\s*(?:below|above|shows|\d|[a-z]\b)/i.test(stem.words),
    'Check the missing diagram or table in the original bank.');
  const card={parts:stem.parts,options:[],letters:q.mcqLabels==='letters',written:!choices.length};
  let correct=null;
  if(choices.length) {
    const m=choices[0],opts=m.options;
    check(choices.length===1 && !written.length && Array.isArray(opts) && opts.length>=2 && opts.length<=8 &&
      opts.every(o=>o && o.id!=null) && new Set(opts.map(o=>o.id)).size===opts.length,'Use a single multiple-choice question or a written question.');
    correct=opts.findIndex(o=>o.id===m.correctId);
    const picks=rich.choices(m);
    check(correct>=0 && picks,'Check the choices and marking key in the original bank.');
    card.options=picks.options;
    if(picks.grid)card.grid=picks.grid;
  }
  check(Buffer.byteLength(JSON.stringify(card))<720000,'This diagram is too large for the arena.');
  return {...info(bank,id,q),card,correct};
}
const samples=[
  ['Which part of a plant takes in water from the soil?', ['Flower','Roots','Fruit','Leaf'],1],
  ['What do green leaves need to trap for photosynthesis?', ['Light','Sound','Soil','Oxygen'],0],
  ['Which part usually carries water from the roots to the leaves?', ['Seed','Flower','Stem','Fruit'],2],
  ['A plant has 4 branches with 6 leaves on each branch. How many leaves are there?', ['10','18','20','24'],3],
  ['Which part protects the seeds of a mango plant?', ['Fruit','Leaf','Root','Stem'],0],
  ['There are 36 seedlings in 4 equal rows. How many are in each row?', ['6','9','12','8'],1],
  ['Which part holds a plant firmly in the ground?', ['Flower','Leaf','Roots','Fruit'],2],
  ['A tray has 25 pots. 8 are empty. How many pots contain plants?', ['15','16','17','18'],2]
].map(([content,options,correctOption],i)=>project('math','demo'+i,{title:'Practice '+(i+1),blocks:[{type:'text',content}],options,correctOption},0));

function bankService(db,root,owner) {
  const tests=root.collection('tests');
  async function source(bank) {
    check(bank==='math'||bank==='science','Select Science or Maths.');
    const uid=bank==='math'?(await db.doc('config/mathAdmin').get()).data()?.uid:owner;
    check(idOK(uid),'The bank owner is unavailable.');
    return db.collection('users').doc(uid);
  }
  const collection=(src,bank)=>src.collection(bank==='math'?'mathQuestions':'questions');
  async function catalogue(bank) {
    const ref=collection(await source(bank),bank);
    const snap=await ref.select('title','level','qno','topic','topic2','holdBack','releaseOn','hidden','archived','deleted',
      'flagged','disabled','status','autoCheck.state','notInSyllabus').get();
    return snap.docs.filter(d=>idOK(d.id)&&available(d.data(),Date.now())).map(d=>info(bank,d.id,d.data()));
  }
  async function read(refs) {
    check(Array.isArray(refs)&&refs.length>=1&&refs.length<=40,'Choose 1 to 40 questions.');
    const seen=new Set(),sources=new Map();
    for(const r of refs){
      check(idOK(r?.id) && !seen.has(r.bank+'/'+r.id),'Check for duplicate or invalid questions.');
      seen.add(r.bank+'/'+r.id);
      if(!sources.has(r.bank))sources.set(r.bank,await source(r.bank));
    }
    const items=[];
    for(let i=0;i<refs.length;i+=6) {
      const batch=await Promise.all(refs.slice(i,i+6).map(async ({bank,id},j)=>{
        const src=sources.get(bank);
        const [pub,key]=await Promise.all([collection(src,bank).doc(id).get(),
          bank==='math'?src.collection('mathQuestionKeys').doc(id).get():null]);
        const data=pub.data();
        const q=data && {...data};
        if(q && key?.exists && key.data().correctOption!=null)q.correctOption=key.data().correctOption;
        try {return project(bank,id,q,Date.now());}
        catch(e){if(e instanceof Problem)e.message='Question '+(i+j+1)+' • '+e.message;throw e;}
      }));
      items.push(...batch);
    }
    check(Buffer.byteLength(JSON.stringify(items))<6500000,'Split this test into smaller sets of diagrams.');
    return items;
  }
  async function save(body){
    const name=clean(body.name,80);
    check(name,'Give your test a name.');
    const items=await read(body.refs),id=randomUUID();
    const refs=items.map(({card,correct,...r},i)=>({...r,open:card.written,version:digest(items[i])}));
    const test={name,refs,at:Date.now()};
    await tests.doc(id).create(test);
    return {id,...test};
  }
  async function list(){
    const snap=await tests.orderBy('at','desc').get();
    return snap.docs.map(d=>({id:d.id,...d.data()}));
  }
  async function load(id){
    if(id==='practice')return {name:'Practice circuit',items:samples};
    check(idOK(id),'Choose a saved test.');
    const test=(await tests.doc(id).get()).data();
    check(test,'That saved test could not be found.');
    const items=await read(test.refs);
    check(items.every((q,i)=>digest(q)===test.refs[i].version),'A question changed. Review the test and save a new copy before hosting.');
    return {name:test.name,items};
  }
  return {catalogue,save,list,load,read};
}
module.exports={bankService,check,Problem,project,samples};
