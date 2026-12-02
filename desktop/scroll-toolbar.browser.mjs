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
  for(const reason of ['', 'cropped', 'paused','match','stalled','target','permission','capture','limit','unstable']) {
   await page.evaluate(({reason,language})=>window.update({language,reason:reason==='cropped'?'':reason,cropped:reason==='cropped',mode:reason&&reason!=='cropped'?'manual':'auto',height:11258}),{reason,language});
   const geometry=await page.evaluate(()=>{const e=document.querySelector('#message'),f=document.querySelector('#feedback');return {textFits:e.scrollWidth<=e.clientWidth,feedbackBottom:f.getBoundingClientRect().bottom,bodyHeight:document.body.scrollHeight,headerWidth:document.querySelector('header').scrollWidth};});
   assert(geometry.textFits,`${language} ${reason}: full single-line message fits`);
   assert.equal(geometry.feedbackBottom,66,'only 10px bottom padding');
   assert(geometry.bodyHeight<=76,'no clipped vertical content');
   assert(geometry.headerWidth<=500,'header fits');
   if(language==='zh'&&['','cropped','paused','permission'].includes(reason))await page.screenshot({path:path.join(out,`${colorScheme}-${reason||'auto'}.png`)});
  }
  await page.setViewportSize({width:880,height:760});
  const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=800;canvas.height=2400;const ctx=canvas.getContext('2d');for(let i=0;i<12;i++){ctx.fillStyle=i%2?'#eae9f0':'#f5f5f5';ctx.fillRect(0,i*200,800,200);ctx.fillStyle='#333';ctx.font='24px sans-serif';ctx.fillText('Synca · Scrolling capture '+(i+1),32,i*200+70);}return canvas.toDataURL();});
  await page.evaluate(({language,png})=>window.update({language,mode:'manual',height:11258,png}),{language,png});
  const footer=await page.locator('#result-actions').boundingBox();
  const save=await page.locator('#save').boundingBox();
  assert(footer.y>700&&save.x+save.width===870,'result actions fixed to bottom right');
  const close=await page.locator('#close').boundingBox();
  assert(close.y===10&&close.x+close.width===870,'close icon at top right');
  assert(await page.locator('#cancel').isHidden(),'capture cancel hidden in preview');
  await page.locator('#preview').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert(await page.locator('#preview').evaluate(el=>el.scrollTop>0),'long image scrolls inside preview');
  assert.deepEqual(await page.locator('#save').boundingBox(),save,'footer stays fixed while scrolling');
  assert.deepEqual(await page.locator('#close').boundingBox(),close,'close stays fixed while scrolling');
  await page.locator('#preview').evaluate(el=>{el.scrollTop=0;});
  if(language==='zh')await page.screenshot({path:path.join(out,`${colorScheme}-result.png`)});
  assert(await page.locator('#feedback').isHidden(),'preview hides empty feedback row');
  await page.locator('#save').click();
  assert(await page.locator('#message').isVisible(),'save failure remains visible');
  await page.close();console.log('PASS',colorScheme,language,'all toolbar states');
 }
}finally{await browser.close();}
