// Poly Fruits draws /cer bank questions whole: words with their formatting,
// diagrams (tap to enlarge), data tables and options printed as a table.
// The question comes from the real server code (functions/poly-fruits.js) with
// an in-memory bank, so this checks the two halves together.
//   node tools/poly-cer-browser-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const {createFruits}=require('../functions/poly-fruits.js');
const runtime=process.env.PW||'/opt/node22/lib/node_modules/playwright/index.mjs';
const {chromium}=await import(runtime.startsWith('file:')?runtime:pathToFileURL(runtime).href);

// A 2×1 PNG as inline picture data, so the check needs no network.
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIGBgAJ/4D/X3rP/8AAAAASUVORK5CYII=';
const bank={topic:'Light',blocks:[
  {type:'text',content:'<p>Ali shone a torch at four objects, as shown in the <b>diagram below</b>.</p><p>H<sub>2</sub>O &lt; 5 &amp; "quotes" <script>x</script></p>'.replace('<script>x</script>','')},
  {type:'image',url:PNG,scale:0.5,caption:'Set-up'},
  {type:'table',rows:3,cols:3,data:{0:{0:'Object',1:'Light passes?',2:''},1:{0:'P',1:'Yes',2:'x'},2:{0:'Q',1:'<i>No</i>',2:'y'}},
    merges:[{sr:0,sc:1,er:0,ec:2}],cellStyles:{'0_0':{backgroundColor:'#fde68a',fontWeight:'bold'}}},
  {type:'mcq',correctId:'c',options:[
    {id:'a',text:'Shadow: dark; Size: big'},{id:'b',text:'Shadow: light; Size: big'},
    {id:'c',text:'Shadow: dark; Size: small'},{id:'d',text:'Shadow: light; Size: small'}]},
  {type:'explanation',content:'NEVER SHOWN'}]};
const docs=new Map([['studentAccess/student',{status:'approved',children:[{level:'P6',subjects:'science'}]}]]);
const snap=p=>({exists:docs.has(p),id:p.split('/').at(-1),data:()=>structuredClone(docs.get(p))});
const collection=root=>({doc:id=>({path:root+'/'+id,collection:n=>collection(root+'/'+id+'/'+n)}),
  where:(f,eq,topic)=>{const p=root+'/'+topic;if(!docs.has(p))docs.set(p,{...structuredClone(bank),topic});
    return {limit:()=>({get:async()=>({size:1,docs:[snap(p)]})})};}});
const db={collection,runTransaction:async fn=>{const writes=new Map();
  const r=await fn({get:x=>snap(x.path),set:(x,d)=>writes.set(x.path,structuredClone(d))});
  for(const [p,d] of writes)docs.set(p,d);return r;}};
const game=createFruits(db,'wallets',(_,code)=>{throw Error(code);},undefined,()=>Date.parse('2026-12-18T10:00:00Z'));
const actor={uid:'student',teacherId:'owner'};
const wallet=await game.action(actor,{op:'view'});
const asked=await game.action(actor,{op:'challenge',revision:wallet.revision,index:{move:0,target:0}});
assert.ok(asked.question.rich,'the server sends the question whole');
assert.ok(!JSON.stringify(asked).includes('NEVER SHOWN'),'the explanation stays on the server');

const out=path.resolve(process.env.POLY_SCREENSHOTS||'../poly-validation');fs.mkdirSync(out,{recursive:true});
const page_=path.join(out,'poly-cer-fixture.html');
fs.writeFileSync(page_,'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="'+
  pathToFileURL(path.resolve('.')+path.sep).href+'"><link rel="stylesheet" href="poly-game.css"></head><body>'+
  '<script src="poly-art.js"></script><script src="poly-game.js"></script></body></html>');
const browser=await chromium.launch(process.env.PLAYWRIGHT_BROWSER_CHANNEL?{channel:process.env.PLAYWRIGHT_BROWSER_CHANNEL}:{});
let checks=0;const check=(name,ok)=>{assert.ok(ok,name);checks++;console.log('✓ '+name);};
for(const [label,viewport] of [['desktop',{width:1100,height:800}],['phone',{width:390,height:780}]]){
  const page=await browser.newPage({viewport}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(page_).href);
  await page.evaluate(({wallet,asked})=>{
    window.sent=[];
    wallet.balance=50;
    window.PolyGame.open({wallet,request:async(op,index)=>{window.sent.push({op,index});
      if(op==='spin')return {...wallet,owned:[0,23],equipped:23,balance:0,spin:{fruit:23,duplicate:false,refund:0}};
      return op==='challenge'?{...wallet,question:asked.question}:op==='resolve'?{...wallet,
        result:{mode:'refresh',correct:index.choice===2,solution:'Option 3: Shadow: dark; Size: small',key:2,explain:'',hits:[],drops:[]}}:wallet;}});
  },{wallet,asked});
  await page.click('[data-do="move-0"]');
  await page.waitForSelector('.pfg-stem');
  check(label+': the question takes focus',await page.evaluate(()=>document.activeElement?.classList.contains('pfg-stem')));
  check(label+': formatting is kept and text is escaped',await page.evaluate(()=>{
    const s=document.querySelector('.pfg-stem');
    return s.querySelector('b')?.textContent==='diagram below' && s.querySelector('sub')?.textContent==='2' &&
      s.textContent.includes('H2O < 5 & "quotes"') && !s.querySelector('script');
  }));
  check(label+': the diagram shows inside the window',await page.evaluate(()=>{
    const img=document.querySelector('.pfg-fig img'),box=img.getBoundingClientRect(),main=document.querySelector('.pfg-main').getBoundingClientRect();
    return img.complete && img.naturalWidth===2 && box.width>0 && box.right<=main.right+1 && document.querySelector('figcaption').textContent==='Set-up';
  }));
  const before=await page.evaluate(()=>document.querySelector('.pfg-fig img').getBoundingClientRect().width);
  await page.click('.pfg-zoom');
  const after=await page.evaluate(()=>document.querySelector('.pfg-fig img').getBoundingClientRect().width);
  check(label+': tapping the diagram enlarges it',after>before && await page.evaluate(()=>!document.querySelector('.pfg-notice').textContent.includes('Saving')));
  await page.click('.pfg-zoom');
  check(label+': the data table keeps merges and colours',await page.evaluate(()=>{
    const cells=[...document.querySelectorAll('.pfg-table td')];
    return cells.length===8 && cells[1].colSpan===2 && cells[0].style.fontWeight==='800' &&
      getComputedStyle(cells[0]).backgroundColor==='rgb(253, 230, 138)' && cells.at(-2).querySelector('i')?.textContent==='No';
  }));
  check(label+': options printed as a table line up under their headings',await page.evaluate(()=>{
    const head=[...document.querySelectorAll('.pfg-ohead .pfg-cells span')].map(s=>s.textContent);
    const row=[...document.querySelectorAll('[data-do="answer-2"] .pfg-cells span')];
    const h=document.querySelectorAll('.pfg-ohead .pfg-cells span')[1].getBoundingClientRect();
    return head.join('|')==='Shadow|Size' && row.map(s=>s.textContent).join('|')==='dark|small' &&
      Math.abs(row[1].getBoundingClientRect().left-h.left)<3 &&
      document.querySelector('[data-do="answer-2"]').getAttribute('aria-label')==='Option 3: Shadow: dark; Size: small';
  }));
  check(label+': nothing is wider than the window',await page.evaluate(()=>{
    const main=document.querySelector('.pfg-main');return main.scrollWidth<=main.clientWidth+1;
  }));
  await page.screenshot({path:path.join(out,'poly-cer-'+label+'.png'),fullPage:false});
  await page.click('[data-do="answer-2"]');
  await page.waitForSelector('.pfg-result');
  check(label+': answering sends the chosen option and shows the answer',await page.evaluate(()=>
    window.sent.some(s=>s.op==='resolve'&&s.index.choice===2) && !window.sent.some(s=>s.op==='view') &&
    document.querySelector('.pfg-result').textContent.includes('Option 3: Shadow: dark; Size: small')));
  check(label+': a correct answer has a visible verdict',await page.locator('.pfg-grade').innerText().then(t=>t.includes('Correct!')));
  await page.click('[data-do="move-0"]');
  await page.click('[data-do="answer-1"]');
  await page.waitForSelector('.pfg-result[data-correct="false"]');
  check(label+': wrong shows the selected and correct options',await page.evaluate(()=>{
    const verdict=document.querySelector('.pfg-result');
    return verdict.textContent.includes('Wrong') && verdict.textContent.includes('option 2') &&
      verdict.textContent.includes('Option 3') && verdict.getBoundingClientRect().top>=0;
  }));
  await page.screenshot({path:path.join(out,'poly-feedback-'+label+'.png')});
  await page.click('[data-do="shop"]');
  check(label+': five spaced rarity labels and a visible title',await page.evaluate(()=>{
    const legend=document.querySelector('.pfg-legend');
    return legend.children.length===5 && parseFloat(getComputedStyle(legend).columnGap)>=12 &&
      document.querySelector('.pfg-title svg').getBoundingClientRect().width>100 &&
      !document.querySelector('.pfg-main').scrollLeft;
  }));
  await page.screenshot({path:path.join(out,'poly-atlas-'+label+'.png')});
  await page.click('[data-do="reels"]');
  check(label+': show the price and odds before charging',await page.evaluate(()=>
    !sent.some(s=>s.op==='spin') && document.querySelector('.pfg-machine').innerText.includes('1,000') &&
    document.querySelector('[data-do="spin"]').innerText.includes('50 Beli')));
  if(label==='phone')await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('[data-do="spin"]');
  await page.waitForSelector('.pfg-prize');
  check(label+': one charge and all three reels match the awarded mythical',await page.evaluate(()=>{
    const imgs=Array.from(document.querySelectorAll('.pfg-strip img'));
    const main=document.querySelector('.pfg-main');
    return sent.filter(s=>s.op==='spin').length===1 && document.querySelector('[data-do="spin"]').disabled &&
      document.querySelector('.pfg-prize').textContent.includes('Imu') && imgs.length===3 &&
      imgs.every(img=>img.getAttribute('src')===document.querySelector('.pfg-strip img').getAttribute('src')) &&
      main.scrollWidth<=main.clientWidth+1;
  }));
  await page.screenshot({path:path.join(out,'poly-spin-'+label+'.png')});
  check(label+': no page errors',!errors.length);
  await page.close();
}
await browser.close();
console.log(checks+' checks passed');

// Exercise owner preview and release against an isolated in-memory wallet.
await import('./tidefall-browser-check.mjs');
await import('./tidefall-cer-check.mjs');
