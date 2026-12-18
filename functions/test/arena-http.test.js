'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createService}=require('../arena/service');
function fixture(){
  const text=content=>[{type:'text',content}];
  const data=new Map(Object.entries({
    'users/T/questions/leaf':{level:'P4',qno:23,title:'Leaf',topic:'Plant Systems',blocks:[...text('Which part traps light?'),
      {type:'mcq',options:[{id:'x',text:'Roots'},{id:'y',text:'Leaf'}],correctId:'y'}]},
    'users/T/questions/root':{level:'P4',qno:24,title:'Roots',topic:'Plant Systems',blocks:[...text('Explain the function of roots.'),{type:'answer'}]},
    'users/T/mathQuestions/num':{level:'P3',title:'Addition',topic:'Whole numbers',blocks:text('1 + 2 = ?'),options:['3','6']},
    'users/T/mathQuestionKeys/num':{correctOption:0,markingGuide:'private text'},
    'config/mathAdmin':{uid:'T'},
    'studentAccess/pupil':{status:'approved',children:[{level:'P4',subjects:'both'}]}
  }));
  let version=0;
  function store(path=''){
    const join=k=>[path,k].filter(Boolean).join('/');
    const stamp=()=>({isEqual:v=>v===version});
    const write=o=>{data.set(path,o);return {writeTime:++version};};
    return {
      collection:k=>store(join(k)),doc:k=>store(join(k)),select:()=>store(path),orderBy:()=>store(path),
      get:async()=>({exists:data.has(path),data:()=>data.get(path),updateTime:data.has(path)?stamp():undefined,
        docs:[...data].filter(([k])=>k.startsWith(path+'/')).map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))}),
      create:o=>{assert.ok(!data.has(path));return write(o);},update:write
    };
  }
  const db=store();
  const identify=async req=>({uid:req.get('authorization'),teacherId:'T',isTeacher:req.get('authorization')==='T'});
  return {db,identify,data};
}
test('host, second device, approved pupil, saved mixed-bank order, access and close',async()=>{
  const f=fixture(),handler=createService(f);
  async function call(user,body,status=200){
    let out;
    const headers={origin:'https://polymathlc.com.sg',authorization:user,'x-firebase-appcheck':'fixture','content-type':'application/json'};
    await handler({body,method:'POST',rawBody:Buffer.from(JSON.stringify(body)),get:k=>headers[k]},
      {set(){},status(code){assert.equal(code,status);return this;},json(data){out=data;}});
    return out;
  }
  await call('pupil',{op:'bank',bank:'science',host:true},403);
  await call('pupil',{op:'save'},403);
  const host=(op,params={})=>call('T',{op,host:true,...params});
  const {items}=await host('bank',{bank:'science'});assert.equal(items.length,2);
  const {test}=await host('save',{name:'P4 practice',refs:[{id:'num',bank:'math'},items[0]]});
  assert.equal((await host('tests')).tests[0].name,'P4 practice');
  const {round}=await host('create',{test:test.id,mode:'royale',private:false,seconds:90,bots:0,play:true});
  assert.equal((await call('T',{op:'watch'})).me,'p1');
  assert.equal((await call('pupil',{op:'watch'})).me,'p2');
  await host('start',{round});
  const v=await call('pupil',{op:'watch'});
  assert.match(JSON.stringify(v.question),/1 \+ 2/);
  assert.doesNotMatch(JSON.stringify(v),/private text|correctOption|teacherId/);
  await call('pupil',{op:'answer',round,index:0,choice:0});
  const two=await call('pupil',{op:'fit',round,index:0,part:'shield'});
  assert.match(JSON.stringify(two.question),/traps light/);
  await host('close',{round});assert.ok((await call('pupil',{op:'watch'})).waiting);
});
module.exports={fixture};
