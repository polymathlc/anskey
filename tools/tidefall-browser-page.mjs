// Self-contained Playwright origin. Serve checked-out files only and deny
// every unhandled request. Never sign in to, read or write a real classroom.
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const runtime=process.env.PW||'/opt/node22/lib/node_modules/playwright/index.mjs';
export const {chromium}=await import(runtime.startsWith('file:')?runtime:pathToFileURL(runtime).href);
export const repo=fileURLToPath(new URL('../',import.meta.url));
const mime={'.js':'text/javascript','.mjs':'text/javascript','.webp':'image/webp','.css':'text/css','.woff2':'font/woff2'};
const origin='https://poly-fruits.invalid';
export async function localPage(browser,options={}) {
  const page=await browser.newPage({viewport:{width:1280,height:820},serviceWorkers:'block',...options});
  const assets=new Set(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1);
    if(url.origin!==origin)return route.abort();
    if(!name)return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local game check</title><link rel="stylesheet" href="poly-game.css"><body><script src="poly-art.js"></script><script src="poly-game.js"></script></body></html>'});
    if(!/^(tidefall\/[a-z0-9_./-]+|live-class\.css|poly-(art|game|live)\.(css|js))$/i.test(name)||name.includes('..'))return route.abort();
    assets.add(name);
    try{
      const body=await readFile(path.join(repo,name));
      return route.fulfill({contentType:mime[path.extname(name)],body});
    }catch{errors.push('Missing asset '+name);return route.abort();}
  });
  await page.goto(origin);
  return {page,errors,assets};
}
