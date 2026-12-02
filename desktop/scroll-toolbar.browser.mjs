import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const out=process.env.SYNCA_CAPTURE_DIR||'/tmp/synca-scroll-toolbar';
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const colorScheme of ['light','dark']) for(const language of ['zh','zh-Hant','en']) {
  const page=await browser.newPage({viewport:{width:520,height:76},deviceScaleFactor:2,colorScheme});
  await page.addInitScript(language=>{window.scrollCapture={load:async()=>({language,mode:'auto',height:11258}),onState:fn=>window.update=fn,action:async()=>({error:true})};},language);
  await page.goto(pathToFileURL(path.resolve('desktop/app/capture/scroll.html')).href);
  for(const reason of ['', 'paused','match','stalled','target','permission','capture','limit','unstable']) {
   await page.evaluate(({reason,language})=>window.update({language,reason,mode:reason?'manual':'auto',height:11258}),{reason,language});
   const geometry=await page.evaluate(()=>{const e=document.querySelector('#message'),f=document.querySelector('#feedback');return {textFits:e.scrollWidth<=e.clientWidth,feedbackBottom:f.getBoundingClientRect().bottom,bodyHeight:document.body.scrollHeight,headerWidth:document.querySelector('header').scrollWidth};});
   assert(geometry.textFits,`${language} ${reason}: full single-line message fits`);
   assert.equal(geometry.feedbackBottom,66,'only 10px bottom padding');
   assert(geometry.bodyHeight<=76,'no clipped vertical content');
   assert(geometry.headerWidth<=500,'header fits');
   if(language==='zh'&&['','paused','permission'].includes(reason))await page.screenshot({path:path.join(out,`${colorScheme}-${reason||'auto'}.png`)});
  }
  await page.evaluate(language=>window.update({language,mode:'manual',height:11258,png:'data:image/png;base64,iVBORw0KGgo='}),language);
  assert(await page.locator('#feedback').isHidden(),'preview hides empty feedback row');
  await page.locator('#save').click();
  assert(await page.locator('#message').isVisible(),'save failure remains visible');
  await page.close();console.log('PASS',colorScheme,language,'all toolbar states');
 }
}finally{await browser.close();}
