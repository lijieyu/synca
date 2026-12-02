import {createServer} from '../web/node_modules/vite/dist/node/index.js';
import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-record-fold-'));
const out=process.env.SYNCA_CAPTURE_DIR||stage;await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:path.resolve('web/tests/markdown-fixture.vite.config.ts'),server:{host:'127.0.0.1',port:0}});let app;
try{
 await server.listen();const url=server.resolvedUrls.local[0]+'tests/record-fold-fixture.html';
 await fs.writeFile(path.join(stage,'main.cjs'),`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(stage,'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({width:1120,height:1000,webPreferences:{sandbox:true}});w.loadURL(${JSON.stringify(url)});});`);
 app=await _electron.launch({args:[path.join(stage,'main.cjs')]});const page=await app.firstWindow();await page.waitForLoadState();await page.evaluate(async()=>{const {default:i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('zh-Hans');});
 const content=name=>page.locator(`[data-case="${name}"] .message-content`);
 await page.waitForFunction(()=>document.querySelector('[data-case="mixed"] .message-content-folded'));
 for(const width of [1120,390]){
  await page.setViewportSize({width,height:1000});
  await page.waitForTimeout(150);
  const heights=await Promise.all(['text','mixed'].map(name=>content(name).evaluate(e=>e.getBoundingClientRect().height)));
  assert(Math.abs(heights[0]-heights[1])<1);assert(heights[0]<150);
  assert.equal(await page.locator('[data-case="images"] .message-expand').count(),0);
  const button=page.locator('[data-case="text"] .message-expand');await button.click();assert.equal(await button.getAttribute('aria-expanded'),'true');assert((await content('text').boundingBox()).height>600);
  await button.click();assert.equal(await button.getAttribute('aria-expanded'),'false');assert((await content('text').boundingBox()).height<150);
  for(const dark of [false,true]){await page.evaluate(dark=>document.documentElement.dataset.appearance=dark?'dark':'light',dark);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(out,`${width}-${dark?'dark':'light'}.png`)});}
 }
 await page.setViewportSize({width:1120,height:1000});await page.waitForTimeout(150);
 assert.equal(await page.locator('[data-case="moderate"] .message-expand').count(),0,'moderate record stays complete');
 await page.locator('[data-case="focus"] a').focus();await page.waitForFunction(()=>document.querySelector('[data-case="focus"] .message-expand')?.getAttribute('aria-expanded')==='true');assert.equal(await page.locator('[data-case="focus"] .message-expand').getAttribute('aria-expanded'),'true');
 // Late image sizing must remeasure the natural body even while the preview is clipped.
 await page.locator('[data-case="mixed"] img').evaluateAll(images=>images.forEach(image=>image.style.height='12px'));
 await page.waitForFunction(()=>!document.querySelector('[data-case="mixed"] .message-expand'));
 await page.locator('[data-case="mixed"] img').evaluateAll(images=>images.forEach(image=>image.style.height='450px'));
 await page.waitForFunction(()=>document.querySelector('[data-case="mixed"] .message-content-folded'));
 // Large body text changes both preview and overflow allowance without changing stored content.
 await page.addStyleTag({content:'.calm-main .message-content {font-size:24px;line-height:1.65}'});await page.waitForTimeout(100);
 assert((await content('text').boundingBox()).height>230);
 console.log(JSON.stringify({passed:['equal-text-mixed-preview','expand-collapse','pure-images-unfolded','moderate-full','keyboard-reveal','responsive-width','font-size-change','late-image-sizing','light-dark'],out}));
}finally{await app?.close();await server.close();}
