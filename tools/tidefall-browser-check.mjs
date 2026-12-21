// Run with PW=/path/to/playwright/index.mjs, optionally TIDE_GRAPHICS=auto
// for GPU checks. CI uses the same sim in tactical mode for portability.
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
import {chromium,localPage} from './tidefall-browser-page.mjs';
import fixtures from '../functions/test/tide-fixture.js';

const {student,admin,owner,fixture,victory}=fixtures;
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIGBgAJ/4D/X3rP/8AAAAASUVORK5CYII=';
const service=fixture({blocks:[
  {type:'text',content:'<p>Which object lets <b>light</b> through?</p>'},
  {type:'image',url:PNG,scale:.45,caption:'Samples'},
  {type:'table',rows:2,cols:2,data:{0:{0:'Object',1:'Light'},1:{0:'P',1:'Passes'}}},
  {type:'mcq',correctId:'c',options:[{id:'a',text:'Left'},{id:'b',text:'Neither'},{id:'c',text:'Right'}]},
  {type:'explanation',content:'Never send this explanation'}]});
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
const output=process.env.POLY_SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
const devices=[];
async function device(actor,settings={}) {
  const {page,errors,assets}=await localPage(browser,settings);
  const preview=actor!==student;
  const requests=[];
  let wallet;
  const refresh=async()=>{
    wallet=preview?await service.call('view',null,{},actor):await service.send(actor,{op:'view'});
    return wallet;
  };
  await refresh();
  await page.evaluate(quality=>localStorage.setItem('poly-tide-settings-1',JSON.stringify({quality,reduced:true})),process.env.TIDE_GRAPHICS||'map');
  await page.exposeFunction('submitFruit',async(op,index)=>{
    if(!preview)assert.notEqual(index?.preview,true);
    if(index?.op==='clear')service.advance();
    requests.push(index?.op??op);
    const next=await service.send(actor,{op,index,revision:wallet.revision});
    wallet=next;
    return next;
  });
  const launch=async()=>page.evaluate(w=>window.PolyGame.open({wallet:w,request:window.submitFruit}),await refresh());
  const update=async()=>page.evaluate(w=>window.PolyGame.update(w),await refresh());
  const click=action=>page.locator('[data-action="'+action+'"]:visible,[data-do="'+action+'"]:visible').first().click();
  const tab=name=>page.waitForSelector('dialog [data-tab="'+name+'"]:not(.tf-busy)');
  const shot=async name=>{
    if(!output)return;
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(output,'tide-'+name+'.png')});
  };
  const result={page,errors,assets,launch,update,tab,click,shot,requests,w:()=>wallet};
  devices.push(result);return result;
}
async function checkClassroom(){
  const {page,assets,errors}=await localPage(browser);
  const epoch=77, classroom=fixture();
  classroom.docs.set('game/main',{open:true,epoch});
  await classroom.publish();
  await classroom.api.join(student.uid,epoch,'r:one');
  await classroom.send(owner,{op:'assign',epoch,index:5,hp:500});
  await page.exposeFunction('liveClassCall',async(action,body)=>{
    assert.equal(action,'fruits');assert.equal(body.epoch,epoch);
    return classroom.send(student,body);
  });
  await page.evaluate(({epoch,uid})=>{
    document.body.innerHTML='<div id="vcWin"><div class="vcHead"></div><div class="vcLive"><div class="vcQLayer" hidden></div></div></div>';
    window.currentUser={uid};
    window.liveClass={isLive:()=>true,isDemo:()=>false,state:()=>({epoch,role:'student'})};
    window.loadPolyGame=async()=>{};
    localStorage.setItem('poly-tide-settings-1',JSON.stringify({quality:'map',reduced:true}));
  },{epoch,uid:student.uid});
  await page.addStyleTag({url:'/live-class.css'});
  await page.addStyleTag({url:'/poly-live.css'});
  await page.addScriptTag({url:'/poly-live.js'});
  await page.waitForSelector('.pfLChoice:not([hidden])');
  assert.equal([...assets].some(n=>n.startsWith('tidefall/')),false);
  await page.getByRole('button',{name:'Poly Fruits',exact:true}).click();
  await page.locator('.pfLControl').click();
  await page.waitForSelector('#vcWin .tf-shell[open] [data-tab=home]');
  assert.equal(await page.locator('[data-action=start]').isDisabled(),true);
  await classroom.api.record(student.uid,'r:one',epoch,[{qid:'lesson-q',confirmed:true,m:'correct'}]);
  await page.waitForSelector('[data-action=start]:enabled',{timeout:22000});
  await page.click('[data-action=start]');await page.waitForSelector('[data-action=resume]');
  assert.match(await page.locator('.tf-vs').innerText(),/Storm Warden/);
  await page.click('[data-action=resume]');
  await page.evaluate(()=>{
    const layer=document.querySelector('.vcQLayer');
    layer.innerHTML='<div class="vcQ">Teacher question</div>';
    layer.hidden=false;
  });
  await page.waitForSelector('.tf-shell',{state:'detached'});
  assert.equal((await classroom.send(student,{op:'view'})).raid.charges,1);
  await page.evaluate(()=>{document.querySelector('.vcQLayer').hidden=true;});
  await page.locator('.pfLControl').click();await page.waitForSelector('.tf-shell[open]');
  await classroom.send(owner,{op:'toggle',epoch,enabled:false});
  await page.waitForSelector('.tf-shell',{state:'detached',timeout:22000});
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Live classroom holds, earns a raid attempt and returns control to the lesson.');
}


try{
  const pupil=await device(student,{viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await pupil.launch();await pupil.page.waitForSelector('.pf-game[open]');
  assert.equal([...pupil.assets].some(n=>n.startsWith('tidefall/')),false,'Classic downloads no Tidefall content');
  const staff=await device(admin);
  await staff.launch();await staff.tab('home');
  assert.equal(await staff.page.locator('.tf-admin').count(),1);
  assert.equal(await staff.page.locator('[data-action=publish]').count(),0);
  await staff.click('quit');await staff.page.close();
  const ownerUI=await device(owner),{page,click,tab,shot,w}=ownerUI;
  await ownerUI.launch();await tab('home');
  await shot('private-preview');
  await click('publish');await tab('confirm');await click('back');
  assert.equal(ownerUI.requests.includes('release'),false);
  await click('test');await click('starter');await click('confirm');await tab('home');
  assert.deepEqual(w().owned,[0]);
  await click('atlas');await tab('atlas');
  assert.equal(await page.locator('.tf-cells button').count(),26);
  assert.equal(await page.locator('.tf-locked').count(),3);
  await click('fruit-6');await click('buy');await tab('confirm');
  assert.equal(w().balance,500);
  await click('confirm');await tab('reveal');
  assert.equal(w().equipped,6);assert.equal(w().balance,450);
  await click('atlas');await click('hero-3');
  await page.waitForSelector('[data-action="hero-3"][aria-pressed="true"]');
  if(process.env.TIDE_GRAPHICS&&process.env.TIDE_GRAPHICS!=='map')
    await page.waitForSelector('.tf-showcase canvas');
  await shot('vault');await click('back');
  await click('test');await page.selectOption('[data-setting=boss]','0');
  await page.selectOption('[data-setting=region]','1');
  await click('raid');await click('confirm');await tab('home');
  assert.equal(w().raid.charges,3);
  await click('start');await tab('fight');await page.waitForSelector('[data-action=resume]');
  assert.equal(w().encounter.spec.region,1);assert.equal(w().encounter.spec.boss,0);
  if(process.env.TIDE_GRAPHICS&&process.env.TIDE_GRAPHICS!=='map')
    await page.waitForSelector('.tf-board [data-stage] canvas');
  await click('resume');await page.keyboard.press('Escape');
  await page.waitForSelector('.tf-curtain .tf-ready');
  await click('resume');await page.keyboard.down('q');await page.keyboard.down('j');
  await page.waitForFunction(()=>document.querySelector('time')?.textContent==='1:53');
  await shot('raid');
  await page.waitForSelector('[data-tab=science]',{timeout:80000});
  await page.keyboard.up('q');await page.keyboard.up('j');
  assert.ok(w().question?.rich);
  assert.ok(!JSON.stringify(w()).includes('Never send'));
  await click('back');await tab('home');await click('start');await tab('science');
  assert.equal(ownerUI.requests.at(-1),'ask','A reload resumes the pending CER gate');
  await page.locator('[data-do=answer-2]').click();await tab('result');
  assert.equal(w().result.correct,true);
  assert.equal(w().raid.charges,2);assert.equal(w().raid.hp,47);
  await click('continue');await tab('home');
  assert.equal((await service.send(student,{op:'view'})).balance,0);
  await click('publish');await click('confirm');await tab('home');
  assert.equal(w().tide.published,true);
  assert.equal(ownerUI.requests.filter(op=>op==='release').length,1);
  await pupil.update();await pupil.page.waitForSelector('.pf-game',{state:'detached'});
  // Prepare a completed shore with a server-validated recording. Resume from
  // the dashboard, including diagrams and a deliberately incorrect answer.
  const run=await service.call('start',pupil.w());service.advance();
  await service.call('clear',run,victory(run));
  await pupil.launch();await pupil.tab('home');
  assert.equal(await pupil.page.locator('.tf-admin').count(),0);
  await pupil.click('start');await pupil.tab('science');
  const diagram=pupil.page.locator('.pfg-fig');
  await diagram.locator('button').tap();
  assert.equal(await diagram.evaluate(el=>el.classList.contains('pfg-big')),true);
  assert.equal(await pupil.page.locator('.pfg-table').count(),1);
  assert.equal(await pupil.page.locator('.pfg-stem b').first().textContent(),'light');
  assert.ok(await pupil.page.locator('.pfg-main').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  await pupil.shot('science-phone');
  await pupil.page.locator('[data-do=answer-0]').tap();await pupil.tab('result');
  assert.equal(pupil.w().result.correct,false);
  assert.equal(pupil.w().mastery[0],4);
  assert.match(await pupil.page.locator('.pfg-result').innerText(),/Right/);
  await pupil.click('continue');await pupil.tab('relic');
  assert.equal(await pupil.page.locator('.tf-card').count(),2);
  await pupil.page.locator('.tf-card').first().tap();await pupil.tab('home');
  assert.equal(pupil.w().tide.relics.length,1);
  await click('publish');await click('confirm');await tab('home');
  assert.equal(w().tide.published,false);
  await pupil.update();await pupil.page.waitForSelector('.tf-shell',{state:'detached'});
  await pupil.launch();await pupil.page.waitForSelector('.pf-game');
  assert.equal(pupil.w().mastery[0],4);assert.equal(pupil.w().hunt.kills,1);
  for(const client of devices)assert.deepEqual(client.errors,[]);
  await checkClassroom();
  console.log('Tidefall browser check passed: admin presets, combat, CER, loot, publish and rollback (in memory).');
}finally{await browser.close();}
