// Compare the current /student/ game with Tidefall, using the same question
// from an in-memory CER bank. POLY_REFERENCE can point to a local copy of the
// previous /student/ poly-game.js and poly-game.css for a release comparison.
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,localPage} from './tidefall-browser-page.mjs';
import demo from '../functions/test/tide-fixture.js';

const diagram='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIGBgAJ/4D/X3rP/8AAAAASUVORK5CYII=';
const fixtures=[
  ['grid',{blocks:[
    {type:'text',content:'Study the <b>diagram below</b>. H<sub>2</sub>O &amp; light.'},
    {type:'image',url:diagram,caption:'Samples A and B',scale:.65},
    {type:'table',rows:2,cols:3,data:{0:{0:'Material',1:'Observation'},1:{0:'A',1:'Bright',2:'Clear'}},
      merges:[{sr:0,sc:1,er:0,ec:2}],cellStyles:{'0_0':{backgroundColor:'#ffd777',fontWeight:'bold'}}},
    {type:'part',label:'(a)',content:'Which is correct?'},
    {type:'mcq',correctId:'b',options:[
      {id:'a',text:'Light: All; Shadow: Dark'},{id:'b',text:'Light: All; Shadow: None'},
      {id:'c',text:'Light: None; Shadow: None'},{id:'d',text:'Light: Some; Shadow: Dark'}]}
  ]}],
  ['pictures',{blocks:[
    {type:'text',content:'Choose the picture matching the <i>sample</i>.'},
    {type:'image',url:diagram,caption:'Sample'},
    {type:'mcq',correctId:'b',options:[{id:'a',image:diagram,text:'Sample X'},{id:'b',image:diagram,text:'Sample Y'}]}
  ]}],
  ['training',null],['refresh',null]
];
const output=process.env.POLY_SCREENSHOTS,reference=process.env.POLY_REFERENCE;
if(output)await mkdir(output,{recursive:true});
// Software rasterization keeps gradients deterministic across two tabs.
const browser=await chromium.launch({args:['--disable-gpu']});
const {fixture,student,answer,victory}=demo;

async function sharedWallet(name,bank) {
  const db=fixture(bank);
  await db.publish();
  const refresh=name==='refresh';
  if(refresh){
    const {hunt}=await db.send(student,{op:'view'});
    db.docs.set('game/poly-wallet-pupil',{owned:[0],equipped:0,net:0,revision:0,hunt:{...hunt,kills:5,extra:4,recent:[]}});
  }
  const initial=await db.call('view');
  const run=refresh?initial:await db.call('start',initial);db.advance();
  const asked=refresh?await db.call('ask',run):await db.call('clear',run,victory(run));
  const choice=bank?0:answer(asked).choice;
  if(bank)assert.ok(asked.question.rich);
  if(name==='grid')assert.ok(asked.question.rich.grid);
  const graded=await db.call('answer',asked,{token:asked.question.token,choice});
  return {asked,choice,graded,refresh};
}

async function observe(viewport,values,classic){
  const {page,errors}=await localPage(browser,{viewport,reducedMotion:'reduce'});
  try{
    if(classic&&reference){
      for(const name of ['poly-game.js','poly-game.css'])await page.route('**/'+name,
        route=>route.fulfill({path:path.resolve(reference,name)}));
      await page.reload();
    }
    await page.evaluate(({data,classic})=>{
      const {asked,graded}=data,initial={...asked};
      if(classic)for(const w of [initial,asked,graded])delete w.tide;
      delete initial.question;
      window.PolyGame.open({wallet:initial,request:async(op,index)=>{
        const action=op==='tide'?index.op:op;
        if(action==='ask'||action==='challenge')return asked;
        if(action==='answer'||action==='resolve'){
          if(index.choice!==data.choice||index.token!==asked.question.token)throw Error('Changed choice or token');
          return graded;
        }
        throw Error('Unexpected operation '+op);
      }});
    },{data:values,classic});
    await page.click(classic?(values.refresh?'[data-do=refresh]':'[data-do=move-0]'):'[data-action=start]');
    await page.waitForSelector('dialog.pf-game .pfg-question');
    await page.mouse.move(0,0);
    const html=await page.evaluate(async()=>{
      await Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode())]);
      const node=document.querySelector('.pfg-question');
      if(!node.contains(document.activeElement))throw Error('Question lost focus');
      return node.outerHTML;
    });
    const layout=await page.evaluate(()=>[...document.querySelectorAll('.pfg-top,.pfg-main,.pfg-question,.pfg-question *')].map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      const css=getComputedStyle(el);
      return [x,y,width,height,css.font,css.color,css.background,css.padding,css.border,css.display];
    }));
    // Compare the question itself, including both ends on scrolling devices.
    // The underlying dashboard and classroom can be different behind the dialog.
    const shot=async()=>{
      const clip=await page.evaluate(()=>{
        const q=document.querySelector('.pfg-question').getBoundingClientRect();
        const main=document.querySelector('.pfg-main').getBoundingClientRect();
        const y=Math.max(q.y,main.y);
        return {x:q.x,y,width:q.width,height:Math.min(q.bottom,main.bottom)-y};
      });
      return page.screenshot({clip,animations:'disabled',caret:'hide'});
    };
    const first=await shot();
    await page.locator('.pfg-main').evaluate(e=>{e.scrollTop=e.scrollHeight;});
    const last=await shot();
    await page.click('[data-do=answer-'+values.choice+']');
    await page.waitForSelector('.pfg-result');
    const mark=await page.locator('.pfg-result').evaluate(e=>e.outerHTML);
    assert.deepEqual(errors,[]);
    return {html,mark,layout,first,last};
  }finally{await page.close();}
}

try{
  for(const [name,bank] of fixtures){
    const values=await sharedWallet(name,bank);
    for(const viewport of [{width:1280,height:820},{width:390,height:844}]){
      const original=await observe(viewport,values,true);
      const next=await observe(viewport,values,false);
      const title=name+'-'+viewport.width;
      assert.equal(next.html,original.html,title+' CER question');
      assert.equal(next.mark,original.mark,title+' marking');
      assert.deepEqual(next.layout,original.layout,title+' CER layout and presentation');
      for(const part of ['first','last']){
        if(output)for(const [edition,render] of [['classic',original],['tide',next]])
          await writeFile(path.join(output,'cer-'+title+'-'+edition+'-'+part+'.png'),render[part]);
        if(reference)assert.ok(original[part].equals(next[part]),title+' changed '+part+' question pixels');
      }
      console.log('Matched /student/ CER '+(reference?'pixels, ':'')+'layout and marking · '+title);
    }
  }
}finally{await browser.close();}
