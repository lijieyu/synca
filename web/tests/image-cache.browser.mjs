import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});
await server.listen();const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const page=await browser.newPage();await page.clock.install();await page.goto(server.resolvedUrls.local[0]+'tests/image-cache-fixture.html');
 await page.evaluate(async()=>{
  localStorage.setItem('authToken','cache-owner');
  const original=window.fetch;window.imageReads=0;
  window.fetch=async(...args)=>String(args[0]).includes('/api/media/large.png')?(window.imageReads++,new Response(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="purple"/><!--','x'.repeat(8*1024*1024),'--></svg>'],{type:'image/svg+xml'}))):original(...args);
  window.cacheFixture=await import('/tests/image-cache-fixture.tsx');window.cacheFixture.show('Work');
 });
 await page.locator('.markdown-owned-image').waitFor();await page.locator('.markdown-owned-image').evaluate(image=>image.decode());
 for(const scope of ['Life','Library','Work','Library','Life','Work']){
  await page.clock.fastForward(5*60*1000);
  const result=await page.evaluate(scope=>window.cacheFixture.show(scope),scope);
  assert.deepEqual(result,{images:1,placeholders:0},scope+' should render cached image immediately');
 }
 assert.equal(await page.evaluate(()=>window.imageReads),1);
 await page.evaluate(()=>window.cacheFixture.show('expires',new Date(Date.now()+1000).toISOString()));
 await page.clock.fastForward(1001);await page.waitForFunction(()=>!document.querySelector('.markdown-owned-image'));
 await page.evaluate(()=>{localStorage.setItem('authToken','other-owner');window.cacheFixture.show('other');});
 await page.locator('.markdown-owned-image').waitFor();assert.equal(await page.evaluate(()=>window.imageReads),2);
 console.log('PASS: 8 MiB category/library remounts have no placeholder and one download; mounted expiry hides image; account switch fetches separately');
}finally{await browser.close();await server.close();}
