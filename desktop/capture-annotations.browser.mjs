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
 await page.locator('#annotate').click();
 await page.mouse.click(240,190);
 await draw(300,195,302,196);
 assert.equal(await page.evaluate(()=>marks.length),0,'clicks and small jitter leave no dots');
 await draw(200,200,500,200);
 assert.equal(await page.evaluate(()=>marks.length),1,'horizontal line survives pointerup');
 await page.locator('[data-stroke="5"]').click();
 await draw(610,410,610,210);
 await draw(550,500,260,501);
 assert.deepEqual(await page.evaluate(()=>marks.map(m=>[m.width,m.height])),[[300,3],[5,200],[290,5]]);
 for(const action of ['copy','save']){
  await page.evaluate(()=>{window.result=null;});
  await page.locator('#'+action).click();await page.waitForFunction(()=>window.result);
  const result=await page.evaluate(()=>window.result);
  validateSelection(result,{width:1100,height:720});
  assert.equal(result.action,action);assert.equal(result.marks.length,3);
  const pixels=await page.evaluate(async()=>{
   const image=new Image();image.src=window.result.png;await image.decode();
   const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
   const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
   return [[350,200],[610,300],[400,500],[350,203]].map(([x,y])=>Array.from(ctx.getImageData((x-80)*2,(y-80)*2,1,1).data));
  });
  const red=[255,69,58,255];
  assert.deepEqual(pixels,[red,red,red,[255,255,255,255]],action+' exports the lines at the chosen thickness');
 }
 for(let i=0;i<3;i++)await page.locator('#undo').click();
 assert.equal(await page.evaluate(()=>marks.length),0);
 await page.locator('[data-stroke="3"]').click();
 await page.evaluate(()=>{window.result=null;window.copyCount=0;});
 console.log('PASS',platform,'rectangle lines, jitter, undo and PNG export');
 await page.locator('#arrow').click();await draw(220,330,400,190);assert.equal(await page.evaluate(()=>marks.at(-1).type),'arrow');
 await page.locator('#redact').click();await page.locator('#annotation-options').waitFor({state:'hidden'});await draw(565,222,850,260);
 await page.locator('#copy').click();await page.waitForFunction(()=>window.result);const value=await page.evaluate(()=>window.result);validateSelection(value,{width:1100,height:720});
 const mosaic=await page.evaluate(async()=>{
  const decode=async url=>{const i=new Image();i.src=url;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return ctx;};
  const output=await decode(window.result.png),original=await decode(window.payload.png),overlay=document.querySelector('#screen').getContext('2d');
  const width=560,height=68,out=output.getImageData((567-80)*2,(224-80)*2,width,height).data,raw=original.getImageData(567*2,224*2,width,height).data,preview=overlay.getImageData(567*2,224*2,width,height).data;
  let changed=0,nonblack=0,mismatch=0;for(let i=0;i<out.length;i+=4){if(Math.abs(out[i]-raw[i])>10)changed++;if(out[i]>0||out[i+1]>0||out[i+2]>0)nonblack++;if(out[i]!==preview[i]||out[i+1]!==preview[i+1]||out[i+2]!==preview[i+2])mismatch++;assertAlpha(out[i+3]);}function assertAlpha(a){if(a!==255)throw Error('Mosaic is transparent');}
  const one=[...output.getImageData((567-80)*2,(224-80)*2,1,1).data],two=[...output.getImageData((570-80)*2,(227-80)*2,1,1).data];return{changed,nonblack,mismatch,one,two};
 });assert.ok(mosaic.changed>100,'mosaic replaces source detail');assert.ok(mosaic.nonblack>100,'mosaic keeps image tones rather than a black slab');assert.equal(mosaic.mismatch,0,'preview and exported mosaic match');assert.deepEqual(mosaic.one,mosaic.two,'pixel grid uses flat blocks');

 await page.locator('#undo').click();assert.equal(await page.evaluate(()=>marks.length),1);await draw(565,222,850,260);
 await page.locator('#text').click();
 const editor=page.locator('#text-input');
 await page.mouse.move(170,84);
 assert.match(await page.locator('#screen').evaluate(el=>getComputedStyle(el).cursor),/6 10, text$/);
 await page.mouse.click(170,84);await editor.waitFor();
 assert.equal((await editor.boundingBox()).y,80,'box stays inside selection at top edge');
 await page.keyboard.press('Escape');
 await page.mouse.click(170,390);await editor.waitFor();
 const box=await editor.boundingBox();
 assert.equal(box.x,170);
 assert.equal(box.y,380,'box starts at the top of the I-beam');
 await editor.fill('这里需要调整');await editor.dispatchEvent('compositionstart');await editor.dispatchEvent('keydown',{key:'Enter',isComposing:true});
 assert.equal(await editor.isVisible(),true,'IME Enter keeps text input');assert.equal(await page.evaluate(()=>window.copyCount),1,'IME does not finish capture');await editor.dispatchEvent('compositionend');
 await page.keyboard.press('Enter');assert.equal(await editor.isVisible(),false);assert.equal(await page.evaluate(()=>marks.at(-1).type),'text');assert.deepEqual(await page.evaluate(()=>marks.at(-1).lines),['这里需要调整']);assert.equal(await page.evaluate(()=>window.copyCount),1,'Enter commits text only');
 await page.mouse.click(170,450);await editor.fill('临时文字');await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.cancelled),undefined,'Escape cancels text only');assert.equal(await editor.isVisible(),false);
 await page.mouse.click(170,450);await editor.fill('白色文字');await page.locator('[data-color="#ffffff"]').click();
 assert.equal(await editor.evaluate(el=>document.activeElement===el),true,'color changes keep typing focus');assert.notEqual(await editor.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(255, 255, 255, 0.922)','white text has a dark editing backdrop');await page.locator('[data-color="#ff453a"]').click();await page.keyboard.press('Escape');
 await page.mouse.click(170,450);await editor.fill('太长了'.repeat(100));await page.locator('#copy').click();assert.equal(await page.evaluate(()=>window.copyCount),1,'overflow cannot silently export clipped text');assert.equal(await editor.isVisible(),true);await page.keyboard.press('Escape');
 await page.mouse.click(480,390);await editor.fill('第一行');await page.keyboard.press('Shift+Enter');await page.keyboard.insertText('第二行');await page.locator('[data-font="18"]').click();await page.locator('#copy').click();assert.equal(await page.evaluate(()=>marks.at(-1).fontSize),18);assert.deepEqual(await page.evaluate(()=>marks.at(-1).lines),['第一行','第二行']);
 const rendered=await page.evaluate(async()=>{const i=new Image();i.src=window.result.png;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);const bytes=ctx.getImageData((175-80)*2,(395-80)*2,300,75).data;let red=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]>180&&bytes[i+1]<130&&bytes[i+2]<130)red++;return red;});assert.ok(rendered>50,'Chinese text appears in exported pixels');
 await page.locator('#text').click();
 await page.screenshot({path:path.join(out,platform+'-annotations.png')});await page.screenshot({path:path.join(out,platform+'-arrow-detail.png'),clip:{x:200,y:170,width:220,height:180}});await page.locator('#text').click();await page.locator('[data-font="24"]').click();await page.mouse.click(860,390);await editor.fill('中文标点，测试文字。这个地方。应该测试！');
 const wrapping=await page.evaluate(()=>{const e=document.querySelector('#text-input'),style=getComputedStyle(e),mirror=document.createElement('div');Object.assign(mirror.style,{position:'fixed',left:'-5000px',width:(e.clientWidth-8)+'px',font:style.font,lineHeight:style.lineHeight,whiteSpace:style.whiteSpace,wordBreak:style.wordBreak,overflowWrap:style.overflowWrap,lineBreak:style.lineBreak});mirror.textContent=e.value;document.body.append(mirror);const lines=[];let lastTop;for(let i=0;i<e.value.length;i++){const r=document.createRange();r.setStart(mirror.firstChild,i);r.setEnd(mirror.firstChild,i+1);const top=r.getBoundingClientRect().top;if(top!==lastTop){lines.push('');lastTop=top;}lines[lines.length-1]+=e.value[i];}mirror.remove();return{actual:lines,exported:textLayout().lines};});assert.deepEqual(wrapping.exported,wrapping.actual,'Chinese punctuation wraps identically while typing and after commit');
 await page.keyboard.press('Escape');console.log('PASS',platform,'arrow, pixel mosaic, text export, IME, multiline, sizes, cancel, undo');await page.close();
}}finally{await browser.close();}
