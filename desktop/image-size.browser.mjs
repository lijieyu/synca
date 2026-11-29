import {chromium} from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
// Exercise the shipped selectors in their actual import order, including MarkdownImage's dependency CSS.
const sheets=['web/src/components/MarkdownImage.css','web/src/index.css','web/src/calm.css','web/src/focus.css','web/src/DesktopDesign.css'];
const css=(await Promise.all(sheets.map(p=>fs.readFile(p,'utf8')))).join('\n');
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1000,height:800}});
 await page.setContent('<style>'+css+'</style><main style="padding:24px;width:800px"><h2>单图记录尺寸验收</h2><div class="message-bubble"><span class="owned-image-frame"><img class="markdown-owned-image message-image"></span></div></main>');
 for(const [w,h,container] of [[1200,1000,750],[800,1600,750],[80,100,750],[1200,1000,200]]){
  await page.evaluate(async({w,h,container})=>{const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.fillStyle='#ece7f8';ctx.fillRect(0,0,w,h);ctx.fillStyle='#6841b4';ctx.font='36px system-ui';ctx.fillText('Synca · 单图尺寸',20,60);const el=document.querySelector('img');el.src=canvas.toDataURL();await el.decode();document.querySelector('.message-bubble').style.transition='none';document.querySelector('.message-bubble').style.width=container+'px';},{w,h,container});
  const size=await page.locator('img').boundingBox();console.log({natural:[w,h],container,rendered:[size.width,size.height]});
  assert.ok(size.width<=Math.min(320,container,w)+.1,'single image stays within 320px and never upscales');assert.ok(size.height<=450.1,'single image stays within 450px');assert.ok(Math.abs(size.width/size.height-w/h)<.01,'preserves aspect ratio');
  if(container===750&&w===1200){await fs.mkdir('/private/tmp/synca-capture-ux',{recursive:true});await page.screenshot({path:'/private/tmp/synca-capture-ux/single-image.png'});}
 }
}finally{await browser.close();}
