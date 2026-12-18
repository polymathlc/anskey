'use strict';
const {stats}=require('./battle');
const STEP=40, LIMIT=105000;
const cd={scatter:2700,dash:3400,guard:6500,spark:4600,rail:3700,laser:2900,arc:4400,
  rocket:4800,shield:8500,armour:6500,repair:9700,barrier:6500,drone:4500,pulse:5900,thruster:4000,scope:6300};
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
const confine=p=>{p.x=clamp(p.x,24,976);p.y=clamp(p.y,22,580);};
const centre={x:500,y:300};
function begin(players,start) {
  const bots=players.map((p,i)=>{
    const a=2*Math.PI*i/players.length+Math.PI,r=players.length>24&&i%2?.7:1;
    const s=stats(p),types=[...new Set(p.parts)];
    const skills=['scatter','dash','guard','spark'].map((base,k)=>types[k]||base);
    return {id:p.id,cpu:p.cpu,skills,levels:skills.map(k=>p.parts.filter(x=>x===k).length),ready:[0,0,0,0],
      x:500+400*r*Math.cos(a),y:300+225*r*Math.sin(a),face:i%2?-1:1,
      max:s.hp+15,hp:s.hp+15,speed:155+Math.min(45,(s.speed-72)*.8),power:12+Math.round((s.damage-16)*.38),
      damage:0,kills:0,stun:0,burn:0,guard:0,absorb:0,boost:0,target:0,dead:0,fire:0,seq:-1};
  });
  return {start,step:0,bots,fx:[],serial:0,radius:620,done:false};
}
function input(g,id,v,now) {
  const p=g.bots.find(b=>b.id===id);
  if(!p||!p.hp||p.cpu||g.done||now<g.start||!v||!Number.isSafeInteger(v.seq)||v.seq<=p.seq||v.seq>now+86400000)return;
  const val=(n,max)=>Number.isFinite(n)?clamp(n,-max,max):0;
  p.seq=v.seq;
  const t=now-g.start;
  p.cmd={dx:val(v.dx,1),dy:val(v.dy,1),x:val(v.x,1200),y:val(v.y,800),fire:v.fire===true,at:t};
  if(v.tap===true)p.tap=t+280;
  if(Number.isInteger(v.slot)&&v.slot>=0&&v.slot<4)p.action={slot:v.slot,at:t};
}
function advance(g,now){
  function fx(p,b,key,level=1){
    g.fx.push({n:++g.serial,t:g.step,k:key,l:level,x:p.x,y:p.y,u:b.x,v:b.y});
  }
  function hurt(p,b,amount,type='normal'){
    if(!b.hp)return;
    let d=Math.round(amount);
    if(type!=='ring'){
      if(b.guard>g.step)d=0;
      else if(b.absorb>g.step && type!=='pierce')d=Math.ceil(d*.3);
      if(p.target>g.step)d=Math.round(d*1.4);
    }
    d=Math.min(d,b.hp);
    b.hp-=d;
    if(p)p.damage+=d;
    if(!b.hp){b.dead=g.step;if(p)p.kills++;fx(b,b,'ko');}
    return d;
  }
  function fire(p,cmd,key,n){
    const a=Math.atan2(cmd.y-p.y,cmd.x-p.x),x=Math.cos(a),y=Math.sin(a);
    const t=g.step;
    const foes=g.bots.filter(b=>b.hp&&b!==p).sort((a,b)=>distance(a,p)-distance(b,p));
    const area=(o,r)=>foes.filter(b=>distance(o,b)<r);
    function knock(b,len){
      const angle=Math.atan2(b.y-p.y,b.x-p.x);
      b.x+=Math.cos(angle)*len;b.y+=Math.sin(angle)*len;confine(b);
    }
    function ray(angle,amount,width,multi=false){
      const u=Math.cos(angle),v=Math.sin(angle);
      const targets=foes.filter(b=>(b.x-p.x)*u+(b.y-p.y)*v>0 && Math.abs((b.x-p.x)*v-(b.y-p.y)*u)<width);
      const end=(!multi&&targets[0])||{x:p.x+u*1230,y:p.y+v*1230};
      fx(p,end,key,n);
      for(const b of targets){
        hurt(p,b,amount,key==='rail'?'pierce':'normal');
        if(!multi)break;
      }
    }
    switch(key){
      case 'shot':return ray(a,p.power,27);
      case 'rail':return ray(a,35+n*11,32,true);
      case 'laser':return ray(a,24+n*9,46,true);
      case 'scatter':for(let j=-2;j<=2;j++)ray(a+j*.16,8,20);return;
      case 'guard':case 'shield':p.guard=t+(key==='guard'?800:1700+420*n);break;
      case 'armour':p.absorb=t+2100+550*n;break;
      case 'repair':p.hp=Math.min(p.max,p.hp+23+14*n);break;
      case 'scope':p.target=t+2600+500*n;break;
      case 'dash':case 'thruster':
        p.x+=x*(78+n*23);p.y+=y*(78+n*23);confine(p);p.boost=t+940+n*400;break;
      case 'rocket':{
        const o={x:cmd.x,y:cmd.y};fx(p,o,key,n);
        for(const b of area(o,90+10*n))if(hurt(p,b,24+n*9)){b.burn=t+1700+n*400;b.source=p.id;knock(b,35);}
        return;
      }
      case 'drone':{
        const b=foes.sort((a,b)=>a.hp-b.hp)[0];
        if(b){fx(p,b,key,n);hurt(p,b,17+n*8);}return;
      }
      case 'arc':case 'spark':{
        let prev=p;
        for(const b of foes.slice(0,1+n))if(distance(prev,b)<(key==='arc'?440:230)){
          fx(prev,b,key,n);hurt(p,b,16+n*7);prev=b;
        }
        if(prev!==p)return;break;
      }
      case 'pulse':case 'barrier':
        for(const b of area(p,135+n*26))if(hurt(p,b,16+8*n)){
          knock(b,key==='barrier'?110:38);
          if(key==='pulse')b.stun=t+500+n*160;
        }
        if(key==='barrier')p.absorb=t+1500;break;
    }
    fx(p,p,key,n);
  }
  while(!g.done && g.step+STEP<=now-g.start){
    const t=g.step+=STEP;
    g.radius=clamp(620-(t-15000)*.007,22,620);
    const alive=g.bots.filter(p=>p.hp);
    for(const [i,p] of alive.entries()){
      if(!p.hp)continue;
      if(distance(p,centre)>g.radius && t%400===0)hurt(null,p,t>90000?24:8,'ring');
      if(p.burn>t && t%400===0)hurt(g.bots.find(b=>b.id===p.source),p,3);
      if(!p.hp || p.stun>t)continue;
      let cmd=p.cmd;
      if(p.cpu){
        const target=alive.filter(b=>b!==p&&b.hp).sort((a,b)=>distance(a,p)-distance(b,p))[0];
        if(!target)continue;
        const goal=distance(p,centre)>g.radius-60?centre:target;
        const a=Math.atan2(goal.y-p.y,goal.x-p.x)+(goal===centre?0:distance(target,p)>235?.35:1.63);
        const err=Math.sin(t*.003+i*4)*38;
        cmd={dx:Math.cos(a)*.61,dy:Math.sin(a)*.61,x:target.x+err,y:target.y-err,fire:true,at:t};
        if(t>1500 && (t/STEP+i*13)%47===0)p.action={slot:(Math.floor(t/1880)+i)%4,at:t};
      }
      if(!cmd||t-cmd.at>410)continue;
      const speed=p.speed*STEP/1000*(p.boost>t?1.6:1)/Math.max(1,Math.hypot(cmd.dx,cmd.dy));
      p.x+=cmd.dx*speed;p.y+=cmd.dy*speed;confine(p);
      p.face=cmd.x>=p.x?1:-1;
      if((cmd.fire||p.tap>=t)&&t>=p.fire){
        fire(p,cmd,'shot',1);p.fire=t+(p.cpu?680:280);p.tap=0;
      }
      if(p.action && t>=p.action.at) {
        const {slot,at}=p.action;delete p.action;
        if(t-at<380&&p.ready[slot]<=t){
          const key=p.skills[slot];fire(p,cmd,key,p.levels[slot]);p.ready[slot]=t+cd[key];
        }
      }
    }
    g.fx=g.fx.filter(f=>t-f.t<560).slice(-120);
    if(g.bots.filter(p=>p.hp).length<=1||t>=LIMIT)g.done=true;
  }
  return g;
}
function frame(g){
  return {time:g.step,left:LIMIT-g.step,radius:g.radius,fx:g.fx,done:g.done,
    units:g.bots.map(({id,x,y,hp,max,face,guard,stun,burn,absorb,boost,target,damage,kills,ready,skills,levels,dead,seq})=>
      ({id,x,y,hp,max,face,guard,stun,burn,absorb,boost,target,damage,kills,ready,skills,levels,dead,seq}))};
}
module.exports={begin,input,advance,frame};
