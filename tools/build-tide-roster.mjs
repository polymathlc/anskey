// Run with PW set to Playwright's entry point and WebGL 2 available.
import {chromium,localPage,repo} from './tidefall-browser-page.mjs';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
const {page}=await localPage(browser);
try{
const data=await page.evaluate(async()=>{
  const T=await import('/tidefall/vendor/three.mjs');
  const G=await import('/tidefall/champions.mjs');
  const M=await import('/tidefall/enemies.mjs');
  const {dispose}=await import('/tidefall/forge.mjs');
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(400,400,false);renderer.setClearColor(0,0);
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.31;
  const atlas=document.createElement('canvas'),cell=160;atlas.width=cell*8;atlas.height=cell*6;
  const ctx=atlas.getContext('2d');ctx.imageSmoothingQuality='high';
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,90);
  const lights=[new T.HemisphereLight(0xc0eaff,0x8b6178,1.62),new T.DirectionalLight(0xffe4ab,3),new T.DirectionalLight(0x58ebff,4.9)];
  lights[1].position.set(-3,7,4);lights[2].position.set(1,4,-6);scene.add(...lights);
  for(let j=0;j<46;j++){
    const who=j-26,kind=j-30;
    const m=j<26?G.seedFruit(j):j<30?G.captain([0,6,12,16][who],who):j<44?M.monster({kind,aspect:0,variation:.5}):G.dragon(j===44?22:25);
    if(j>=26&&j<30||j>=44)G.poseCaptain(m,{combo:0,stride:0,dash:0,cast:false},1,0,0);
    const y=j<26?.055:j<30?1.845:j<44?(kind===0||kind===6?.65:kind===3||kind===8?.87:1.28):1.17;
    const zoom=j<26?.793:j<30?.99:j<44?.69:.433;
    if(j>=30)m.scale.setScalar(1);
    m.rotation.y=j<26?-.38:j>=44?.89:-.39;
    camera.position.set(0,y+(j<26?3.3:1.58),14);camera.lookAt(0,y,0);
    camera.zoom=zoom;camera.updateProjectionMatrix();
    scene.add(m);renderer.render(scene,camera);
    ctx.drawImage(renderer.domElement,j%8*cell,Math.floor(j/8)*cell,cell,cell);
    dispose(m);
  }
  renderer.dispose();
  return atlas.toDataURL('image/webp',.94).split(',')[1];
});
await writeFile(repo+'tidefall/art/roster.webp',Buffer.from(data,'base64'));
}finally{await browser.close()}
