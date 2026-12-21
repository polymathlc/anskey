import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import * as T from '../tidefall/vendor/three.mjs';
import {captain,dragon,poseCaptain,seedFruit} from '../tidefall/champions.mjs';
import {monster,poseMonster} from '../tidefall/enemies.mjs';
import {FRUITS,create,coast,ground,makeMap,step,random} from '../tidefall/engine.mjs';
import {dispose} from '../tidefall/forge.mjs';

test('production replay uses the exact same code as the browser',()=>{
  assert.deepEqual(readFileSync(new URL('../tidefall/engine.mjs',import.meta.url)),
    readFileSync(new URL('../functions/tide-engine.mjs',import.meta.url)));
  const mirror=new URL('../../cer/student/tidefall/engine.mjs',import.meta.url);
  if(existsSync(mirror))assert.deepEqual(readFileSync(mirror),readFileSync(new URL('../tidefall/engine.mjs',import.meta.url)));
});
test('the CER screen and the 3D skill bar use the same fruit and move order',()=>{
  const src=readFileSync(new URL('../poly-game.js',import.meta.url),'utf8');
  const names=src.match(/const fruit = (\[[\s\S]+?\n  \]);/)[1];
  assert.deepEqual(JSON.parse(names.replaceAll("'",'"')),FRUITS.map(f=>[f.name,...f.skills.map(k=>k.name)]));
});

function valid(mesh){
  assert.ok(mesh.geometry.index.count>1500);
  for(const attr of Object.values(mesh.geometry.attributes))assert.ok(attr.array.every(Number.isFinite));
  for(const id of mesh.geometry.index.array)assert.ok(id<mesh.geometry.attributes.position.count);
}
function pose(mesh,animate) {
  valid(mesh);
  mesh.rotation.y=.917;mesh.position.set(6,-.16,5);mesh.scale.setScalar(1.104);
  for(let frame=0;frame<9;frame++){
    animate(frame/8);
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    for(const bone of mesh.skeleton.bones){
      const parent=bone.parent.getWorldPosition(new T.Vector3());
      const distance=parent.distanceTo(bone.getWorldPosition(new T.Vector3()));
      assert.ok(Math.abs(bone.position.length()*mesh.scale.x-distance)<1e-4,
        mesh.name+' / '+bone.name+' separated from its joint');
    }
  }
  dispose(mesh);
}
test('all sailors, fruits, both dragons and every guardian and minion stay connected while animated',()=>{
  for(let i=0;i<FRUITS.length;i++){
    const fruit=seedFruit(i);valid(fruit);dispose(fruit);
    for(const m of [captain(i,i%4),...([22,25].includes(i)?[dragon(i)]:[])]){
      pose(m,t=>poseCaptain(m,{stride:7*t,dash:t>.6,combo:i%3,cast:i%4},t*9,.85,t,.33));
    }
  }
  for(let k=0;k<14;k++){
    const foe={kind:k,aspect:k%6,variation:.5,attack:7,stride:14,attacking:{t:4,duration:24}};
    const mesh=monster(foe);
    pose(mesh,t=>poseMonster(mesh,foe,t*3,.78,t));
  }
});
test('seeded coastlines, encounter plans and terrain remain reproducible and bounded',()=>{
  for(let seed=100;seed<212;seed++){
    const spec={seed,region:seed%4,fruit:seed%26,hero:seed%4,mastery:180,round:1+seed%5,
      set:2,raid:seed%7===0,boss:seed%8,relics:[]};
    const sim=create(spec),rng=random(seed);
    assert.deepEqual(sim.map,makeMap(spec));
    assert.deepEqual(sim.foes,create(spec).foes);
    assert.ok(sim.map.rocks.length>=3 && sim.map.rocks.length<=10);
    for(let j=0;j<218;j++){
      step(sim,Math.floor(rng()*33),0,Math.floor(rng()*64));
      const {x,z}=sim.hero;
      assert.ok(Number.isFinite(ground(sim.map,x,z)));
      assert.ok(Math.hypot(x,z)<coast(sim.map,Math.atan2(z,x))+.01);
    }
  }
});

import {effects} from '../tidefall/effects.mjs';
import {heading} from '../tidefall/engine.mjs';

function checkedEffects(sim) {
  const scene=new T.Scene();
  const fx=effects(scene,sim,{lamps:[]},false);
  return {
    frame(){
      for(const event of sim.events)fx.emit(event);
      fx.update(1/30,sim.tick/30,sim.hero);
      // Test the active data, including frames where moves overlap.
      if(sim.tick%9===0)for(const mesh of scene.children){
        const geometry=mesh.geometry,n=geometry.drawRange.count;
        for(const attr of Object.values(geometry.attributes)) {
          const length=n*attr.itemSize;
          assert.ok(length<=attr.array.length);
          for(let i=0;i<length;i++)if(!Number.isFinite(attr.array[i]))
            assert.fail('Invalid effect vertex on '+JSON.stringify(sim.spec)+' frame '+sim.tick);
        }
      }
    },
    close(){fx.close();dispose(scene);}
  };
}
test('all 104 casts, first spawn, reinforcements and boss patterns emit renderable effect vertices',()=>{
  const seen=new Set(),guardians=new Set(),waves=new Set();
  for(let fruit=0;fruit<26;fruit++){
    const spec={seed:20897+fruit,region:fruit%4,fruit,hero:fruit%4,mastery:180,round:1,
      set:1,raid:false,boss:fruit%8,relics:[]};
    const sim=create(spec),fx=checkedEffects(sim);
    // Exercise each technique at full resources, then play a real second wave.
    fx.frame();
    for(let frame=0;frame<1320&&!sim.end;frame++){
      const h=sim.hero;
      const f=[...sim.foes].sort((a,b)=>Math.hypot(a.x-h.x,a.z-h.z)-Math.hypot(b.x-h.x,b.z-h.z))[0];
      const m=f&&Math.hypot(f.x-h.x,f.z-h.z)>1.5?heading(f.x-h.x,f.z-h.z):0;
      if(frame<120)h.focus=100;
      step(sim,m,0,frame<120?frame%30===0?2<<(frame/30):0:31);
      for(const e of sim.events){
        if(e.type==='cast')seen.add(fruit+'/'+e.index);
        if(e.type==='reinforcements')waves.add(fruit);
      }
      if(sim.foes.some(f=>f.boss))guardians.add(spec.boss);
      fx.frame();
    }
    fx.close();
  }
  assert.equal(seen.size,104);
  assert.equal(guardians.size,8);
  assert.equal(waves.size,26);
});


import {navigation} from '../tidefall/navigation.mjs';
test('tap-to-move navigates around generated obstacles, a cache only recharges once',()=>{
  for(let seed=1;seed<=28;seed++){
    const sim=create({seed,round:2,raid:false,region:seed%4,fruit:0,hero:0,mastery:0,boss:0,set:1,relics:[]});
    const {map,hero}=sim,nav=navigation(map);
    sim.foes=[{...sim.foes[0],appear:5000}];
    assert.ok(map.cache);
    const places=[map.cache,...map.rocks.map(r=>nav.destination({x:r.x*1.6,z:r.z*1.6})),{x:0,z:0}];
    let caches=0;
    hero.cd[0]=900;
    for(const goal of places) {
      const distance=()=>Math.hypot(goal.x-hero.x,goal.z-hero.z);
      for(let n=0;n<280&&distance()>=.23;n++){
        step(sim,nav.steer(hero,goal,sim.tick));
        caches+=sim.events.filter(e=>e.type==='cache').length;
      }
      assert.ok(distance()<.23,'Failed to reach waypoint on seed '+seed);
      assert.equal(hero.cd[0],0);
    }
    assert.equal(caches,1);
  }
});
