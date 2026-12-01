import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});
await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 const page=await browser.newPage();
 await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html');
 await page.evaluate(async()=>{
  const {api}=await import('/src/api/client.ts');
  api.getProtectedFileBlob=async()=>new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="purple"/></svg>'],{type:'image/svg+xml'});
  localStorage.setItem('authToken','viewer-test');
  window.viewerCloseCount=0;window.backgroundEscapeCount=0;
  document.addEventListener('keydown',e=>{if(e.key==='Escape')window.backgroundEscapeCount++;});
  const opener=document.createElement('button');opener.id='viewer-test-open';opener.textContent='Open test image';document.body.append(opener);
  const {mountImagePreview}=await import('/src/utils/mountImagePreview.ts');
  opener.onclick=()=>mountImagePreview([{url:'/test-image'}],0,'viewer-test',()=>window.viewerCloseCount++);
 });
 for(const interaction of ['image','background','zoom-drag','disabled-button']){
  await page.locator('#viewer-test-open').click();
  await page.locator('.image-preview-stage img').waitFor();
  if(interaction==='image')await page.locator('.image-preview-stage img').click();
  if(interaction==='background')await page.locator('.image-preview-stage').click({position:{x:5,y:5}});
  if(interaction==='zoom-drag'){
   await page.locator('.image-preview-stage img').dblclick();
   const box=await page.locator('.image-preview-stage').boundingBox();
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+50,box.y+box.height/2+30);await page.mouse.up();
  }
  if(interaction==='disabled-button'){
   await page.locator('.image-preview-toolbar button').nth(2).click();
   await page.locator('.image-preview-toolbar button').nth(0).click();
  }
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('.image-preview'),{},{timeout:1500});
  assert.equal(await page.locator('#viewer-test-open').evaluate(el=>el===document.activeElement),true);
  assert.equal(await page.evaluate(()=>window.backgroundEscapeCount),0,'viewer Escape must not dismiss underlying UI');
  console.log('PASS',interaction);
 }
 assert.equal(await page.evaluate(()=>window.viewerCloseCount),4);
 await page.keyboard.press('Escape');
 assert.equal(await page.evaluate(()=>window.backgroundEscapeCount),1,'viewer listener removed after closing');
}finally{await browser.close();await server.close();}
