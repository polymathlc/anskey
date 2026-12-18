'use strict';
const {createHash}=require('node:crypto');
const {Problem,check,bankService}=require('./bank');
const game=require('./game');
const fingerprint=(...s)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const allowed=new Set(['https://polymathlc.com.sg','https://www.polymathlc.com.sg']);
function access(record,now){
  const until=record?.trialEndsAt,ms=typeof until==='number'?until:until?.toMillis?.()??Date.parse(until);
  if(record?.status!=='approved'||(record.trial&&(record.trialEnded||!(ms>now))))return [];
  const subjects=(record.children||[]).map(c=>c.subjects);
  return ['math','science'].filter(k=>subjects.includes(k)||subjects.includes('both'));
}
// One Singapore instance owns the fixed-step simulation. No frame-by-frame
// Firestore writes. Store the lobby, answers and periodic recovery checkpoints
// under the existing server-only Live collection, outside the voice lease query.
function createService({identify,db,clock=Date.now}){
  const root=db.collection('ansKeyLiveSessions').doc('robotArena');
  const ref=root.collection('arena').doc('current'),cache=new Map();
  let bank,room,test,version,checkpoint=0,readAt=0,queue=Promise.resolve();
  async function actorFor(req,body) {
    const token=req.get('authorization'),app=req.get('x-firebase-appcheck');
    check(token&&app,'Sign in to Polymath.',401);
    const k=fingerprint(token,app),now=clock();
    let entry=cache.get(k);
    if(!entry||entry.until<now){
      const a=await identify(req);
      check(!a.anonymous&&a.uid,'Sign in with your Polymath account.',403);
      const record=a.isTeacher?null:(await db.collection('studentAccess').doc(a.uid).get()).data();
      const subjects=access(record,now);
      const children=(record?.children||[]).map(({level,subjects})=>({level,subjects}));
      check(a.isTeacher||subjects.length,'Use an approved Polymath student account.',403);
      entry={uid:a.uid,owner:a.isTeacher,teacher:a.teacherId,subjects,children,until:now+30000};
      for(const [key,item] of cache)if(item.until<now)cache.delete(key);
      if(cache.size<160)cache.set(k,entry);
    }
    check(!body.host||entry.owner,'Only the teacher can open the host screen.',403);
    bank ||= bankService(db,root,entry.teacher);
    const host=entry.owner&&body.host===true;
    return {key:host?'host':fingerprint('arena',entry.uid),host,owner:entry.owner,subjects:entry.subjects,children:entry.children};
  }
  async function refresh(now) {
    if(room!==undefined && now-readAt<6000)return;
    const snap=await ref.get();
    if(room!==undefined && (snap.updateTime?.isEqual(version)||(!snap.exists&&!version))){readAt=now;return;}
    const next=snap.exists?JSON.parse(snap.data().state):null;
    const live=next&&next.expires>now?next:null;
    let loaded;
    if(live){
      try{loaded=await bank.load(live.test);}
      catch(e){if(!(e instanceof Problem))throw e;live.unavailable=true;}
    }
    room=live;test=loaded;version=snap.updateTime;readAt=now;
  }
  async function persist(now){
    try{
      const state=JSON.stringify(room);
      check(Buffer.byteLength(state)<950000,'End the room to clear older responses.',409);
      const saved=version?await ref.update({state},{lastUpdateTime:version}):await ref.create({state});
      version=saved.writeTime;checkpoint=now;readAt=now;
    }catch(e){room=undefined;readAt=0;throw e;}
  }
  async function session(actor,b,newTest){
    await refresh(clock());
    const now=clock();
    if(room?.expires<=now){room=null;test=null;await persist(now);}
    if(b.op==='create'){
      check(actor.host,'Teacher only.',403);
      check(!room,'End the current room first.',409);
      room=game.create(b,newTest,now);test=newTest;
      await persist(now);
      b={op:'watch'};
    }
    if(!room||!game.eligible(actor,room))return {waiting:true};
    if(b.op==='close'){
      check(actor.host&&b.round===room.round,'Only the current host may end this room.',403);
      room=null;test=null;await persist(now);return {waiting:true};
    }
    if(room.unavailable)return actor.host?{round:room.round,unavailable:true}:{waiting:true};
    const phase=room.phase,n=room.people.length;
    game.tick(room,test,now);
    const result=game.update(room,test,actor,b,now);
    if(room.phase!==phase||n!==room.people.length||!['move','watch'].includes(b.op)||
      (room.phase==='battle'&&room.game&&now-checkpoint>=4000))await persist(now);
    return result;
  }
  async function execute(actor,b){
    if(!['watch','fit','answer','move'].includes(b.op))check(actor.host,'Teacher only.',403);
    if(b.op==='tests')return {tests:await bank.list()};
    if(b.op==='bank')return {items:await bank.catalogue(b.bank)};
    if(b.op==='save')return {test:await bank.save(b)};
    if(b.op==='preview'){
      const [item]=await bank.read([{bank:b.bank,id:b.id}]);return {card:item.card};
    }
    const loaded=b.op==='create'?await bank.load(b.test):null;
    // Queue room mutations only. Reads of the catalogue and permission checks
    // never block a round. A rejected request cannot poison the next one.
    const work=queue.then(()=>session(actor,b,loaded));
    queue=work.catch(()=>{});return work;
  }
  return async function handler(req,res){
    res.set('Cache-Control','no-store');res.set('Vary','Origin');
    const origin=req.get('origin');
    if(!allowed.has(origin))return res.status(403).json({error:'Open Robot Arena on Polymath.'});
    res.set('Access-Control-Allow-Origin',origin);
    res.set('Access-Control-Allow-Headers','Authorization, Content-Type, X-Firebase-AppCheck');
    res.set('Access-Control-Allow-Methods','POST, OPTIONS');res.set('Access-Control-Max-Age','7200');
    if(req.method==='OPTIONS')return res.status(204).send('');
    try{
      check(req.method==='POST'&&/^application\/json(?:;|$)/i.test(req.get('content-type')||'')&&
        req.rawBody?.length<=24000&&typeof req.body?.op==='string','Send a valid game request.');
      const actor=await actorFor(req,req.body);
      const result=await execute(actor,req.body);
      return res.status(200).json(result);
    }catch(e){
      if(e instanceof Problem)return res.status(e.status).json({error:e.message});
      if([401,403].includes(e.status))return res.status(e.status).json({error:'Sign in again or refresh to verify this device.'});
      console.warn('arena_request_failed',String(e.code||e.name).slice(0,48));
      return res.status(503).json({error:'Reconnecting to the arena. Please try again.'});
    }
  };
}
module.exports={createService,access};
