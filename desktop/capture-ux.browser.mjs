import selectionModule from './app/capture/selection.cjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-capture-ux';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const platform of ['macOS','Windows']) for(const dpr of [1,1.25,2]) {
  const page=await browser.newPage({viewport:{width:1100,height:720},deviceScaleFactor:dpr});page.setDefaultTimeout(4000);
  await page.addInitScript(platform=>{
   const canvas=document.createElement('canvas');canvas.width=2200;canvas.height=1440;const c=canvas.getContext('2d');c.scale(2,2);c.fillStyle='#e9edf5';c.fillRect(0,0,1100,720);c.fillStyle='#fff';c.beginPath();c.roundRect(80,130,800,430,18);c.fill();c.fillStyle='#252334';c.font='bold 30px sans-serif';c.fillText('Synca · 捕捉想法，留住重点',120,205);c.font='18px sans-serif';c.fillStyle='#747080';c.fillText('选择窗口，或拖动框选区域',120,247);c.fillStyle='#ede7fa';c.fillRect(120,300,710,150);c.fillStyle='#6d43bd';c.fillRect(120,300,6,150);c.font='22px sans-serif';c.fillText('本地测试画面 · 不含真实用户内容',150,380);
   window.payload={scrollAllowed:true,png:canvas.toDataURL(),display:{x:0,y:0,width:1100,height:720},windows:[{x:80,y:130,width:800,height:430}],cursor:{x:300,y:300},language:'zh',platform};
   window.capture={load:async()=>window.payload,onPrepare:fn=>window.prepareCapture=fn,onReset:fn=>window.resetCapture=fn,ready:()=>{},cancel:()=>window.cancelled=true,finish:async value=>{window.finishCount=(window.finishCount||0)+1;window.finished=value;return {cancelled:true};}};
  },platform);
  await page.goto(pathToFileURL(path.resolve('desktop/app/capture/index.html')).href);await page.locator('body[data-ready=true]').waitFor();
  assert.equal(await page.locator('#hint').isVisible(),false,'capture starts without a top instruction banner');
  await page.mouse.move(300,250);
  await page.locator('#screen').dispatchEvent('pointerleave');
  await page.locator('#size').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>hover),null);
  await page.mouse.move(301,250);
  await page.locator('#size').waitFor();
  // A click with hand tremor must not flash a tiny region before window selection.
  await page.mouse.move(300,250);await page.mouse.down();await page.mouse.move(302,251);
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await page.locator('#size').innerText(),'1600 × 860 px','pending click keeps the hovered window');
  await page.mouse.up();
  const original=await page.evaluate(()=>({...selection}));
  await page.mouse.move(300,250);await page.mouse.down();await page.mouse.move(302,251);
  assert.deepEqual(await page.evaluate(()=>selection),original,'tiny movement does not move selected window');await page.mouse.up();
  await page.mouse.move(300,250);await page.mouse.down();await page.mouse.move(350,280);
  await page.locator('#screen').dispatchEvent('pointercancel');await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>selection),original,'cancel restores selection');
  await page.mouse.dblclick(300,250);await page.waitForFunction(()=>window.finished?.action==='copy');assert.equal(await page.evaluate(()=>window.finishCount),1,'one double click creates exactly one copy');

  assert.equal(await page.locator('#toolbar > button').count(),9,'nine icon buttons');
  assert.equal(await page.locator('#scroll').isEnabled(),true,'unannotated region supports scrolling capture');
  assert.equal((await page.locator('#toolbar').innerText()).trim(),'','no permanent toolbar text');
  assert.match(await page.locator('#size').innerText(),/1600 × 860 px/);
  await page.locator('#annotate').click();await page.locator('#annotation-options').waitFor();
  assert.equal(await page.evaluate(()=>color),'#ff453a','default annotation remains red');
  assert.equal(await page.locator('#colors button').nth(1).getAttribute('data-color'),'#a56eff');
  await page.getByRole('button',{name:'紫',exact:true}).click();
  for(const tool of ['annotate','arrow','redact']) {
   if(tool!=='annotate')await page.locator('#'+tool).click();
   await page.evaluate(()=>new Promise(requestAnimationFrame));
   const toolbar=await page.locator('#toolbar').boundingBox(),options=await page.locator('#annotation-options').boundingBox();
   assert.ok(toolbar);assert.equal(!!options,tool!=='redact');
   await page.mouse.move(140,300);await page.mouse.down();
   for(const [x,y] of [[350,350],[650,410]]) {
    await page.mouse.move(x,y,{steps:4});await page.evaluate(()=>new Promise(requestAnimationFrame));
    assert.deepEqual(await page.locator('#toolbar').boundingBox(),toolbar,tool+' toolbar stays visible and stationary during drag');
    assert.deepEqual(await page.locator('#annotation-options').boundingBox(),options,tool+' options keep their visibility and position during drag');
   }
   await page.mouse.up();await page.evaluate(()=>new Promise(requestAnimationFrame));
   if(tool!=='redact')assert.equal(await page.evaluate(()=>marks.at(-1).color),'#a56eff',tool+' uses selected purple');
   assert.deepEqual(await page.locator('#toolbar').boundingBox(),toolbar,tool+' toolbar remains stationary after release');
  }
  await page.locator('#annotate').click();await page.screenshot({path:path.join(out,platform+'-annotated.png')});
  await page.locator('#annotate').click();await page.locator('#annotation-options').waitFor({state:'hidden'});
  const annotated=await page.evaluate(()=>({selection,marks,mode}));
  await page.mouse.move(30,30);await page.mouse.down();await page.mouse.move(70,70);await page.locator('#screen').dispatchEvent('pointercancel');await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>({selection,marks,mode})),annotated,'cancelled re-selection preserves annotations');

  // Re-select outside the existing window and inspect magnifier during region drag.
  await page.mouse.move(50,70);await page.mouse.down();await page.mouse.move(430,370,{steps:12});
  assert.equal(await page.locator('#toolbar').isVisible(),false,'region selection still hides the toolbar');
  assert.equal(await page.locator('#annotation-options').isVisible(),false,'region selection still hides options');
  await page.locator('#magnifier').waitFor();const lens=await page.locator('#magnifier').boundingBox();assert.equal(lens.width,lens.height,'magnifier including coordinates is square');const target=await page.locator('#zoom-target').boundingBox();const pane=await page.locator('#zoom-pane').boundingBox();assert.ok(target&&pane,'reticle has a dedicated image-pane anchor');assert.equal(target.x+target.width/2,pane.x+pane.width/2,'reticle is horizontally centered');assert.equal(target.y+target.height/2,pane.y+pane.height/2+4,'reticle uses the approved optical center below the mathematical center');const zoom=await page.locator('#zoom').boundingBox();const coordinates=await page.locator('#zoom-position').boundingBox();assert.equal(zoom.y+zoom.height,coordinates.y,'coordinates are below the full image viewport');assert.equal(zoom.height,98);assert.deepEqual(await page.locator('#zoom').evaluate(el=>[el.width,el.height]),[Math.round(120*dpr),Math.round(98*dpr)],'image backing follows device scale');const sampling=await page.evaluate(()=>{const z=document.getElementById('zoom'),sample=z.getContext('2d').getImageData(Math.round(60*devicePixelRatio),Math.round(53*devicePixelRatio),1,1).data;const source=document.createElement('canvas');source.width=source.height=1;const c=source.getContext('2d');c.drawImage(image,Math.floor(pointer.x*image.naturalWidth/data.display.width),Math.floor(pointer.y*image.naturalHeight/data.display.height),1,1,0,0,1,1);return {sample:[...sample],source:[...c.getImageData(0,0,1,1).data]};});assert.deepEqual(sampling.sample,sampling.source,'optical target still shows the exact pointer pixel');const vertical=await page.locator('#zoom-crosshair').evaluate(el=>{const s=getComputedStyle(el,'::before');return {top:s.top,height:s.height};});assert.equal(vertical.top,'0px');assert.equal(vertical.height,'98px','vertical line reaches both image edges');const cross=await page.locator('#zoom-crosshair').boundingBox();assert.deepEqual(cross,pane,'crosshair and white target share the image viewport');assert.match(await page.locator('#zoom-position').innerText(),/\d+, \d+ px/);await page.screenshot({path:path.join(out,platform+'-magnifier.png')});await page.locator('#magnifier').screenshot({path:path.join(out,platform+'-magnifier-detail.png')});
  await page.mouse.move(730,520,{steps:4});await page.mouse.up();await page.locator('#magnifier').waitFor({state:'hidden'});
  assert.equal(await page.locator('#size').innerText(),'1360 × 900 px');
  await page.mouse.move(730,520);await page.mouse.down();await page.mouse.move(750,540);await page.locator('#magnifier').waitFor();await page.mouse.up();
  const backing=await page.locator('#screen').evaluate(el=>[el.width,el.height]);assert.deepEqual(backing,[Math.round(1100*dpr),Math.round(720*dpr)]);
  await page.keyboard.press(platform==='macOS'?'Meta+s':'Control+s');await page.waitForFunction(()=>window.finished?.action==='save');
  const result=await page.evaluate(async()=>{const i=new Image();i.src=window.finished.png;await i.decode();return {width:i.width,height:i.height};});assert.deepEqual(result,{width:1400,height:940});
  await page.evaluate(()=>window.resetCapture());assert.equal(await page.locator('#background').getAttribute('src'),null);assert.equal(await page.locator('#zoom').evaluate(el=>el.getContext('2d').getImageData(60,60,1,1).data[3]),0,'reset clears magnifier pixels');assert.equal(await page.locator('#toolbar').isVisible(),false);
  await page.evaluate(()=>window.prepareCapture(window.payload));await page.locator('body[data-ready=true]').waitFor();assert.equal(await page.locator('#toolbar').isVisible(),false);
  // Draw a mark, resize the selection so the mark is hidden, then move to the right edge.
  await page.mouse.move(30,30);await page.mouse.down();await page.mouse.move(500,400);await page.mouse.up();
  await page.locator('#annotate').click();await page.mouse.move(420,180);await page.mouse.down();await page.mouse.move(480,250);await page.mouse.up();await page.locator('#annotate').click();
  await page.mouse.move(500,215);await page.mouse.down();await page.mouse.move(200,215);await page.mouse.up();
  await page.mouse.move(100,200);await page.mouse.down();await page.mouse.move(950,200);await page.mouse.up();
  await page.locator('#copy').click();const moved=await page.evaluate(()=>window.finished);selectionModule.validateSelection(moved,{width:1100,height:720});
  await page.evaluate(()=>window.prepareCapture(window.payload));await page.locator('body[data-ready=true]').waitFor();
  await page.mouse.move(0,0);await page.mouse.down();await page.mouse.move(1100,720);await page.mouse.up();
  await page.locator('#toolbar').waitFor();const bar=await page.locator('#toolbar').boundingBox();
  assert.ok(bar.y>600&&bar.x>700&&bar.y+bar.height<=712,'fullscreen toolbar sits inside bottom right');
  await page.locator('#annotate').click();await page.locator('#annotation-options').waitFor();const annotatedBar=await page.locator('#toolbar').boundingBox();const options=await page.locator('#annotation-options').boundingBox();
  assert.deepEqual(annotatedBar,bar,'opening tools does not move primary toolbar');assert.ok(options.y+options.height<bar.y,'annotation tools appear above');
  await page.screenshot({path:path.join(out,platform+'-fullscreen.png')});
  await page.evaluate(()=>{data.work={left:0,top:25,right:1020,bottom:630};draw();});
  for(const id of ['#toolbar','#annotation-options']){
   const box=await page.locator(id).boundingBox();
   assert.ok(box.x+box.width<=1012&&box.y+box.height<=622,'controls clear the Dock and menu bar');
  }
  await page.evaluate(()=>window.prepareCapture(window.payload));await page.locator('body[data-ready=true]').waitFor();
  await page.mouse.move(400,550);await page.mouse.down();await page.mouse.move(450,700);await page.mouse.up();await page.locator('#toolbar').waitFor();
  const narrowBar=await page.locator('#toolbar').boundingBox();assert.ok(narrowBar.y+narrowBar.height<550,'narrow selection uses the outside above area');
  await page.locator('#annotate').click();await page.locator('#annotation-options').waitFor();const narrowOptions=await page.locator('#annotation-options').boundingBox();assert.ok(narrowOptions.y+narrowOptions.height<narrowBar.y,'outside-above tools expand upwards');
  const policy=await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content');assert.match(policy,/connect-src 'none'/);assert.match(policy,/base-uri 'none'/);assert.match(policy,/form-action 'none'/);
  await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.cancelled),true);
  console.log('PASS',platform,dpr,'toolbar, Retina, magnifier, resize, save shortcut, pixel dimensions, reset/reuse');await page.close();
 }
}finally{await browser.close();}
