import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';

const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 const origin=new URL(server.resolvedUrls.local[0]).origin;
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const image=i=>'![](synca-image:e873dec7-a966-4f4b-8e43-00000000000'+i+')';
 const source=['## Photos',image(1),image(2),image(3),image(4)+' '+image(5),'End'].join('\n\n');
 await page.addInitScript(content=>localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content,revision:1,updatedAt:'2026-12-20T00:00:00Z'})),source);
 await page.goto(origin+'/tests/acceptance-fixture.html?lng=en');
 await page.locator('.message-bubble .markdown-owned-image').first().waitFor();
 assert.ok(await page.locator('.message-bubble .markdown-owned-image').evaluateAll(imgs=>imgs.every(img=>img.width<=320&&img.height<=450)));
 await page.evaluate(async()=>{
  const {api}=await import('/src/api/client.ts');
  api.getProtectedFileBlob=async url=>{
   const [w,h]=[[1200,700],[800,3200],[100,60],[1200,700],[800,1500]][Number(url.at(-1))-1];
   return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="teal"/></svg>`],{type:'image/svg+xml'});
  };
 });
 await page.getByRole('button',{name:'Scratchpad',exact:true}).click();
 const pad=page.locator('.scratchpad .scratch-content');
 const photos=pad.locator('img.markdown-owned-image');
 const waitForPhotos=async count=>{
  await photos.nth(count-1).waitFor();
  await photos.evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
 };
 await waitForPhotos(5);
 for(const [width,zoom] of [[1440,1],[900,1],[390,1],[1440,1.5],[1440,2]]){
  await page.setViewportSize({width,height:860});
  await page.evaluate(scale=>document.documentElement.style.zoom=scale,zoom);
  const sizes=await photos.evaluateAll(imgs=>imgs.map(img=>{
   const row=img.closest('.markdown-image-row');
   return {width:img.width,height:img.height,row:row.clientWidth,count:row.children.length,original:img.naturalWidth,ratio:img.naturalHeight/img.naturalWidth};
  }));
  assert.ok(sizes[0].row>0);
  for(const size of sizes.slice(0,3)){
   assert.equal(size.count,1);
   assert.ok(Math.abs(size.width-Math.min(size.original,size.row))<=1,JSON.stringify({width,zoom,size}));
   assert.ok(Math.abs(size.height-size.width*size.ratio)<=size.ratio+1);
  }
  assert.equal(sizes[3].count,2);
  assert.ok(sizes[3].width<=320&&sizes[4].height<=450);
  assert.ok(await pad.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'horizontal overflow');
 }
 await page.evaluate(()=>document.documentElement.style.zoom=1);
 await photos.nth(1).evaluate(img=>img.scrollIntoView({block:'end'}));
 assert.ok(await photos.nth(1).evaluate(img=>img.getBoundingClientRect().bottom<=img.closest('.scratch-content').getBoundingClientRect().bottom+1));
 await photos.nth(4).hover();
 await pad.locator('.image-delete-button').last().click();
 await waitForPhotos(4);
 assert.equal(await photos.count(),4);
 assert.equal(await photos.last().evaluate(el=>el.width),760,'remaining image expands even when already loaded');
 await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
 await waitForPhotos(5);
 assert.equal(await photos.nth(3).evaluate(el=>el.width),320,'undo restores the group');
 // Move the last picture into its own row and undo without reloading the note.
 await photos.nth(3).evaluate(img=>img.scrollIntoView({block:'center'}));
 const start=await photos.last().boundingBox(),target=await photos.nth(3).boundingBox();
 await page.mouse.move(start.x+20,start.y+70);
 await page.mouse.down();
 await page.mouse.move(target.x+5,target.y-5,{steps:12});
 await page.mouse.up();
 await waitForPhotos(5);
 assert.equal(await pad.locator('.markdown-image-row').count(),5);
 assert.equal(await photos.last().evaluate(el=>el.width),760,'moving a sibling expands the remaining image');
 await pad.locator('.scratch-editor').focus();
 await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
 await waitForPhotos(5);
 assert.equal(await pad.locator('.markdown-image-row').count(),4);
 assert.equal(await photos.nth(3).evaluate(el=>el.width),320);
 await photos.first().focus();
 await page.keyboard.press('Enter');
 await page.locator('.image-preview-stage img').waitFor();
 await page.keyboard.press('Escape');
 await page.locator('.image-preview').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('PASS scratchpad single / long / small images, grouped delete + drag + undo, resize, zoom, preview and compact feed');
}finally{await browser.close();await server.close();}
