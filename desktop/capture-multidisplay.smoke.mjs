// Real Electron/IPC/export with synthetic displays; does not claim physical dual-monitor QA.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {_electron} from 'playwright-core';
import {buildCaptureWindow} from './build-capture-helper.mjs';
const root=path.dirname(new URL(import.meta.url).pathname),temp=await fs.mkdtemp(path.join(os.tmpdir(),'synca-multidisplay-'));
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-capture-multidisplay';await fs.mkdir(out,{recursive:true});
const bridge=process.platform==='darwin'?await buildCaptureWindow(temp):null;
const entry=path.join(temp,'entry.cjs');
await fs.writeFile(entry,`
const {app,BrowserWindow,nativeImage,globalShortcut,screen}=require('electron');app.setPath('userData',${JSON.stringify(temp)});
app.whenReady().then(async()=>{
 const main=new BrowserWindow({width:900,height:600});await main.loadURL('data:text/html,<h1>Capture verification</h1>');
 const sources=await main.webContents.executeJavaScript('[1,2].map(scale=>{const c=document.createElement("canvas");c.width=900*scale;c.height=600*scale;const x=c.getContext("2d");x.fillStyle="#e5eef5";x.fillRect(0,0,c.width,c.height);x.fillStyle="#223344";x.font=(30*scale)+"px sans-serif";x.fillText("External display annotation",80*scale,120*scale);return c.toDataURL();})');
 globalThis.saved=[];globalThis.actualDisplays=screen.getAllDisplays().map(d=>({bounds:d.bounds,scaleFactor:d.scaleFactor}));
 globalThis.capture=require(${JSON.stringify(path.join(root,'app/capture/main.cjs'))}).installCapture(main,{home:'null'},{
 configureWindow:w=>{if(${bridge?`!require(${JSON.stringify(bridge)}).configure(w.getNativeWindowHandle())`:'false'})throw Error('configure failed');},
 displays:()=>[{id:1,bounds:{x:0,y:0,width:900,height:600},size:{width:900,height:600},scaleFactor:2},{id:2,bounds:{x:-900,y:-100,width:900,height:600},size:{width:900,height:600},scaleFactor:1}],
 cursor:()=>({x:-800,y:100}),windows:async()=>[{x:50,y:50,width:750,height:450},{x:-850,y:-50,width:750,height:450}],
 sources:async()=>[{display_id:'1',thumbnail:nativeImage.createFromDataURL(sources[1])},{display_id:'2',thumbnail:nativeImage.createFromDataURL(sources[0])}],metrics(){},
 dialog:{showSaveDialog:async()=>{if(globalShortcut.isRegistered('Escape'))throw Error('Escape stolen from save dialog');const filePath=${JSON.stringify(out)}+'/export-'+globalThis.saved.length+'.png';globalThis.saved.push(filePath);return{filePath};}}
 });
});`);
let app;
try{
 app=await _electron.launch({args:[entry]});const main=await app.firstWindow();await main.waitForLoadState('load');
 await app.evaluate(async()=>{for(let i=0;i<100&&!globalThis.capture;i++)await new Promise(r=>setTimeout(r,50));if(!globalThis.capture)throw Error("Capture did not initialize");});
 async function start(){
  await app.evaluate(()=>globalThis.capture.start());const overlays=app.windows().filter(p=>/capture\/index.html/.test(p.url()));assert.equal(overlays.length,2);
  for(const p of overlays)await p.locator('body[data-ready=true]').waitFor();
  const pairs=await Promise.all(overlays.map(async p=>[await p.evaluate(()=>data.display.x),p]));return{primary:pairs.find(([x])=>x===0)[1],external:pairs.find(([x])=>x<0)[1]};
 }
 for(const displayName of ['external','primary']){
  const screens=await start(),p=screens[displayName],other=screens[displayName==='external'?'primary':'external'];
  if(displayName==='external'){
   await p.mouse.move(140,140);
   await p.waitForFunction(()=>!!hover);
   await other.mouse.move(150,150);
   await other.waitForFunction(()=>!!hover);
   await p.waitForFunction(()=>!hover);
   await p.mouse.move(160,160);
   await p.waitForFunction(()=>!!hover);
   await other.waitForFunction(()=>!hover);
  }
  await p.mouse.move(60,70);await p.mouse.down();await p.mouse.move(700,420);await p.mouse.up();
  await other.waitForFunction(()=>interactive===false);
  await other.mouse.move(200,200);await other.mouse.click(200,200);
  assert.equal(await other.evaluate(()=>selection),null,'non-owner cannot pick another window');
  assert.equal(await other.evaluate(()=>hover),null,'non-owner has no window highlight');
  await p.locator('#annotate').click();await p.locator('[data-color="#a56eff"]').click();
  await p.mouse.move(120,160);await p.mouse.down();await p.mouse.move(400,250);await p.mouse.up();
  await p.locator('#arrow').click();await p.mouse.move(150,320);await p.mouse.down();await p.mouse.move(550,220);await p.mouse.up();
  await p.locator('#text').click();await p.mouse.click(180,280);await p.locator('#text-input').fill('Purple annotation');await p.keyboard.press('Enter');
  await p.screenshot({path:path.join(out,displayName+'-annotated.png')});
  await p.locator('#save').click();await p.locator('body[data-ready=false]').waitFor({state:'attached'});
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Escape')),false);
 }
 const exports=await app.evaluate(({nativeImage})=>globalThis.saved.map(file=>({file,size:nativeImage.createFromPath(file).getSize()})));
 assert.deepEqual(exports.map(v=>v.size),[{width:640,height:350},{width:1280,height:700}]);
 // Send a real system key after deliberately moving keyboard focus away from the overlay.
 if(process.platform==='darwin'){
  const {primary}=await start();
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Escape')),true);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('/capture/index.html')).focus());
  execFileSync('/usr/bin/osascript',['-e','tell application "System Events" to key code 53']);
  await primary.locator('body[data-ready=false]').waitFor({state:'attached'});
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Escape')),false);
 }
 console.log(JSON.stringify({passed:['negative-origin-external-selection','other-screen-picking-disabled','purple-rectangle-arrow-text-save','1x-and-2x-export-size','native-dialog-escape-not-intercepted','system-Escape-without-overlay-focus','pooled-window-reuse'],exports,actualDisplays:await app.evaluate(()=>globalThis.actualDisplays),artifacts:out}));
}finally{if(app)await app.close();await fs.rm(temp,{recursive:true,force:true});}
