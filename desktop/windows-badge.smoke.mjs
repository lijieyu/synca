import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const root=process.cwd(),out=path.resolve('dist/evidence/windows-badge');
const native=process.env.SYNCA_BADGE_ADDON||path.resolve(`dist/Synca Electron-win32-${process.arch}/resources/native/synca-taskbar-badge.node`);
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'synca-badge-qa-'));await fs.mkdir(out,{recursive:true});
const entry=path.join(temp,'main.cjs');
await fs.writeFile(entry,`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(temp,'profile'))});app.setAppUserModelId('cn.haerth.synca.badge.qa');app.whenReady().then(async()=>{globalThis.badgeNative=require(${JSON.stringify(native)});globalThis.window=new BrowserWindow({title:'Synca badge QA',width:500,height:220,webPreferences:{sandbox:true}});globalThis.badgeFallback=[];globalThis.updateBadge=require(${JSON.stringify(path.join(root,'app/windows-badge.cjs'))}).createWindowsBadge(window,badgeNative,(...args)=>badgeFallback.push(args));await window.loadURL('data:text/html,<h2>Synca badge QA</h2><p>Synthetic badge data only.</p>');});`);
let running;
try{
 running=await _electron.launch({args:[entry],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined}});
 const page=await running.firstWindow();await page.waitForLoadState('domcontentloaded');
 // Explorer creates the taskbar button asynchronously after the window opens.
 const deadline=Date.now()+10000;
 while(!await running.evaluate(()=>badgeNative.setBadge(window.getNativeWindowHandle(),0,''))){
  assert.ok(Date.now()<deadline,'Windows taskbar became available');await new Promise(resolve=>setTimeout(resolve,100));
 }
 const result=await running.evaluate(({screen})=>{
  const handle=window.getNativeWindowHandle();
  const applied=[1,16,99,100,0].map(count=>badgeNative.setBadge(handle,count,`${count} pending`));
  const invalid=[Buffer.alloc(1),Buffer.alloc(handle.length)].map(value=>{try{badgeNative.setBadge(value,2,'2 pending');return false;}catch{return true;}});
  updateBadge(16,'16 pending');
  return{applied,invalid,fallback:badgeFallback,scale:screen.getDisplayMatching(window.getBounds()).scaleFactor,taskbarMessage:badgeNative.taskbarMessage};
 });
 assert.deepEqual(result.applied,[true,true,true,true,true]);assert.deepEqual(result.invalid,[true,true]);assert.deepEqual(result.fallback,[]);assert.ok(result.taskbarMessage>=0xc000);
 await fs.writeFile(path.join(out,'native-runtime.json'),JSON.stringify(result,null,2));
 console.log('PASS Windows native addon applies 1/16/99/99+, clears, rejects foreign handles, and bypasses Electron scaling',result);
}finally{await running?.close();await fs.rm(temp,{recursive:true,force:true});}
