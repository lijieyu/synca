import assert from 'node:assert/strict';import path from 'node:path';import fs from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {chromium} from 'playwright-core';
import {validateSelection} from './app/capture/selection.cjs';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-capture-annotations';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{for(const platform of ['macOS','Windows']){
 const page=await browser.newPage({viewport:{width:1100,height:720},deviceScaleFactor:2});page.setDefaultTimeout(4000);
 await page.addInitScript(platform=>{
  const c=document.createElement('canvas');c.width=2200;c.height=1440;const ctx=c.getContext('2d');ctx.scale(2,2);ctx.fillStyle='#eef0f7';ctx.fillRect(0,0,1100,720);ctx.fillStyle='white';ctx.fillRect(80,80,900,520);ctx.fillStyle='#272333';ctx.font='28px system-ui';ctx.fillText('Synca · 截图标注验收',140,150);ctx.font='20px system-ui';ctx.fillText('账号：example@example.com',480,250);
  window.payload={png:c.toDataURL(),display:{x:0,y:0,width:1100,height:720},windows:[{x:80,y:80,width:900,height:520}],cursor:{x:300,y:300},language:'zh',platform};
  window.capture={load:async()=>window.payload,onPrepare:f=>window.prepare=f,onReset:f=>window.reset=f,ready:()=>{},cancel:()=>window.cancelled=true,finish:async value=>{window.result=value;window.copyCount=(window.copyCount||0)+1;return{cancelled:true};}};
 },platform);
 await page.goto(pathToFileURL(path.resolve('desktop/app/capture/index.html')).href);await page.locator('body[data-ready=true]').waitFor();await page.mouse.click(300,300);
 const draw=async(x,y,xx,yy)=>{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(xx,yy,{steps:5});await page.mouse.up();};
 await page.locator('#arrow').click();await draw(220,330,400,190);assert.equal(await page.evaluate(()=>marks.at(-1).type),'arrow');
 await page.locator('#redact').click();await page.locator('#annotation-options').waitFor({state:'hidden'});await draw(565,222,850,260);
 await page.locator('#copy').click();await page.waitForFunction(()=>window.result);const value=await page.evaluate(()=>window.result);validateSelection(value,{width:1100,height:720});
 const pixel=await page.evaluate(async()=>{const i=new Image();i.src=window.result.png;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return [...ctx.getImageData((600-80)*2,(240-80)*2,1,1).data];});assert.deepEqual(pixel,[0,0,0,255],'exported redaction is opaque black');
 await page.locator('#undo').click();assert.equal(await page.evaluate(()=>marks.length),1);await draw(565,222,850,260);
 await page.screenshot({path:path.join(out,platform+'-annotations.png')});console.log('PASS',platform,'arrow, opaque redaction export, undo');await page.close();
}}finally{await browser.close();}
