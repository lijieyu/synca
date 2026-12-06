// Windows-only evidence. Instrumented copies redirect ALL service traffic to a
// synthetic loopback fixture. Release ZIP/Setup/MSIX bytes are never modified.
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {spawn,execFileSync} from 'node:child_process';
import {verifyWindowsInstall} from './windows-install-acceptance.mjs';
import {extractAll,createPackage} from '@electron/asar';import {_electron} from 'playwright-core';
if(process.platform!=='win32'||!['x64','arm64'].includes(process.arch))throw Error('Run on Windows x64 or ARM64');
const arch=process.arch;
const release=JSON.parse(await fs.readFile(new URL('./app/package.json',import.meta.url),'utf8')).version;
const [major,minor,patch]=release.split('.').map(Number);
const futureVersion=`${major}.${minor}.${patch+1}`;
assert.match(futureVersion,/^\d+\.\d+\.\d+$/);
const out=path.resolve('dist/evidence');await fs.mkdir(out,{recursive:true});
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-windows-acceptance-')),appData=path.join(stage,'AppData');await fs.mkdir(appData);
const evidence={os:os.release(),arch:process.arch,commit:process.env.GITHUB_SHA,scope:'Real Windows binaries; instrumented copies only; synthetic account and loopback service. Not Store certification.',checks:[],failures:[],limitations:['Formal Microsoft Store signed installation and Store-managed upgrade require Partner Center identity and approval']};
let running,backend;
const log=await fs.open(path.join(out,'backend.log'),'w');
const powershell=(script)=>execFileSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+script],{encoding:'utf8',timeout:180000});
const quote=s=>"'"+s.replaceAll("'","''")+"'";
async function instrument(source,name,inPlace=false){
 const target=inPlace?source:path.join(stage,name);if(!inPlace)await fs.cp(source,target,{recursive:true});
 const archive=path.join(target,'resources/app.asar'),unpacked=path.join(stage,name+'-source');extractAll(archive,unpacked);
 const metadata=JSON.parse(await fs.readFile(path.join(unpacked,'package.json'),'utf8'));
 const captureMain=path.join(unpacked,'capture/main.cjs');
 try{const source=await fs.readFile(captureMain,'utf8');await fs.writeFile(captureMain,source.replace("throw Error('Untrusted capture request')","{console.warn('CI_CAPTURE_TRUST',JSON.stringify({entry:!!entry,main:e.senderFrame===e.sender.mainFrame,actual:e.senderFrame?.url,expected:overlayURL}));throw Error('Untrusted capture request')}"));}catch(error){if(error.code!=='ENOENT')throw error;}
 const entry=`const {app,session,net}=require('electron');const fs=require('node:fs/promises'),path=require('node:path');
// Observe the real legacy defaults; no userData/sessionData/appData overrides.
if(app.getVersion()==='1.2.0'){const syncFS=require('node:fs');const profile=app.getPath('userData');if(syncFS.existsSync(profile)&&syncFS.readdirSync(profile).length)throw Error('Legacy profile must be empty on this disposable runner');}
const proxy=async(request,options={})=>{const url=new URL(typeof request==='string'?request:request.url);if(url.origin!=='https://synca.haerth.cn')return new Response(null,{status:403});if(url.pathname==='/app-updates')return Response.json({schema:1,windowsStore:{version:${JSON.stringify(futureVersion)},storeURL:'https://apps.microsoft.com/detail/9PJ7VZ48QM81'},windows:process.env.SYNCA_CI_RELEASE?{[process.arch]:JSON.parse(await fs.readFile(process.env.SYNCA_CI_RELEASE,'utf8'))}:{}});if(url.pathname.endsWith('-Setup.exe')&&process.env.SYNCA_CI_SETUP)return new Response(await fs.readFile(process.env.SYNCA_CI_SETUP));if(url.pathname.endsWith('/'+path.basename(process.env.SYNCA_CI_PACKAGE||'missing'))&&process.env.SYNCA_CI_PACKAGE)return new Response(await fs.readFile(process.env.SYNCA_CI_PACKAGE));const response=await fetch('http://127.0.0.1:54671'+url.pathname+url.search,{method:options.method??request.method??'GET',headers:options.headers??request.headers,body:options.body,redirect:'error'});return response;};
net.fetch=proxy;
const {autoUpdater}=require('electron');autoUpdater.on('error',error=>console.warn('CI_UPDATE_ERROR',error.stack));for(const name of ['checking-for-update','update-available','update-not-available','update-downloaded'])autoUpdater.on(name,()=>console.warn('CI_UPDATE_EVENT',name));
require('./local-ui.cjs').installLocalUI=(ses,cfg)=>{
 ses.fetch=proxy;
 ses.webRequest.onBeforeRequest((details,done)=>done({cancel:!details.url.startsWith(cfg.home+'/')&&!/^(data|blob|devtools|file):/.test(details.url)}));
 ses.protocol.handle('https',async req=>{const url=new URL(req.url);if(url.origin!==cfg.home)return new Response(null,{status:403});
  if(req.method==='GET'&&(url.pathname==='/'||/^\\/(assets\\/|logo.png|favicon.png)/.test(url.pathname))){try{const name=url.pathname==='/'?'index.html':url.pathname.slice(1);return new Response(await fs.readFile(path.join(__dirname,'renderer',name)),{headers:{'Content-Type':name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'image/png'}});}catch{return new Response(null,{status:404})}}
  return proxy(req,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:await req.arrayBuffer()});
 });
};
app.on('browser-window-created',(_event,window)=>window.webContents.on('did-finish-load',async()=>{if(app.getVersion()==='1.2.2'){const values=await window.webContents.executeJavaScript('({authToken:localStorage.getItem("authToken"),draft:localStorage.getItem("synca.ci.unsent")})');await fs.writeFile(path.join(process.env.SYNCA_CI_APPDATA,'launch-1.2.2.json'),JSON.stringify({...values,version:app.getVersion(),profile:app.getPath('userData')}));}}));
if(require('node:fs').existsSync(path.join(__dirname,'updater.cjs'))){const updaterModule=require('./updater.cjs'),originalInstallUpdater=updaterModule.installUpdater;updaterModule.installUpdater=(...args)=>{const controller=originalInstallUpdater(...args);if(controller){const install=controller.install.bind(controller),dispose=controller.dispose.bind(controller);controller.install=()=>{console.warn('CI_INSTALL_CONTROLLER',JSON.stringify({disposed:controller.disposed,state:controller.state}));return install();};controller.dispose=()=>{console.warn('CI_DISPOSE_CONTROLLER',new Error().stack);return dispose();};}return controller;};}
globalThis.syncaCIOpened=[];require('electron').shell.openExternal=async url=>{globalThis.syncaCIOpened.push(url);};
globalThis.syncaCIWindowBounds=async()=>{try{return await require('./capture/main.cjs').windowBounds();}catch(e){console.warn('CI_BOUNDS_ERROR',JSON.stringify({code:e.code,killed:e.killed,signal:e.signal,stdout:e.stdout,stderr:e.stderr}));throw e;}};
require('./${metadata.main}');`;
 await fs.writeFile(path.join(unpacked,'ci-entry.cjs'),entry);metadata.main='ci-entry.cjs';await fs.writeFile(path.join(unpacked,'package.json'),JSON.stringify(metadata));await fs.rm(archive);await createPackage(unpacked,archive);
 return path.join(target,'Synca Electron.exe');
}
async function launch(executable){
 running=await _electron.launch({executablePath:executable,env:{...process.env,SYNCA_CI_APPDATA:appData},timeout:60000});
 for(const stream of [running.process().stdout,running.process().stderr])stream?.on('data',data=>{void fs.appendFile(path.join(out,'runtime.log'),data).catch(()=>{});});
 running.on('window',page=>{page.on('pageerror',error=>{void fs.appendFile(path.join(out,'runtime.log'),error.stack+'\n');});page.on('console',message=>{if(['error','warning'].includes(message.type()))void fs.appendFile(path.join(out,'runtime.log'),message.text()+'\n');});});
 const page=await running.firstWindow();page.setDefaultTimeout(20000);await page.waitForLoadState('domcontentloaded');return page;
}
async function close(){if(running){await running.close();running=null;}}
try{
 backend=spawn(process.execPath,[path.resolve('../backend/node_modules/tsx/dist/cli.mjs'),path.resolve('../backend/tests/acceptance-server.ts')],{stdio:['ignore',log.fd,log.fd]});
 for(let i=0;i<60;i++){try{const r=await fetch('http://127.0.0.1:54671/health');if(r.ok)break;}catch{}if(i===59)throw Error('Fixture failed to start');await new Promise(r=>setTimeout(r,500));}
 const oldZip=path.join(stage,'1.2.0.zip');const response=await fetch(`https://synca.haerth.cn/downloads/windows/1.2.0-20261125-r3/Synca-1.2.0-Windows-${arch}.zip`,{redirect:'error',signal:AbortSignal.timeout(180000)});assert(response.ok);
 const bytes=Buffer.from(await response.arrayBuffer());const digest=createHash('sha256').update(bytes).digest('hex');assert.equal(digest,{x64:'988ad348b73e2690b0f8ce2807bf370c669c42060e44d08ab21aba0db8f2711e',arm64:'3526b7be1429d4e21d0c24c16562b5de0f4202307b57b9e2ab5ed5884a323068'}[arch]);await fs.writeFile(oldZip,bytes);
 powershell(`Expand-Archive -LiteralPath ${quote(oldZip)} -DestinationPath ${quote(path.join(stage,'old'))}`);
 const oldSource=path.join(stage,'old',`Synca Electron-win32-${arch}`);assert.deepEqual(JSON.parse(await fs.readFile(path.join(oldSource,'resources/build-info.json'),'utf8')),{version:'1.2.0',build:'89'});
 const oldExe=await instrument(oldSource,'legacy-runtime');let page=await launch(oldExe);
 const oldProfile=await running.evaluate(({app})=>({name:app.getName(),profile:app.getPath('userData'),session:app.getPath('sessionData')}));assert.equal(oldProfile.name,'Synca Electron');
 await page.evaluate(async()=>{
  localStorage.setItem('authToken','visual-fixture');localStorage.setItem('userId','visual-fixture');localStorage.setItem('userEmail','demo@example.invalid');localStorage.setItem('synca.language','zh-Hans');localStorage.setItem('synca.appearance','light');localStorage.setItem('synca.ci.unsent','本地草稿：升级不能丢失');
  await new Promise((resolve,reject)=>{const req=indexedDB.open('synca-ci-preservation',1);req.onupgradeneeded=()=>req.result.createObjectStore('records');req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,tx=db.transaction('records','readwrite');tx.objectStore('records').put('未同步的本地内容','draft');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}});
 });
 await running.evaluate(async({session})=>{await session.defaultSession.cookies.set({url:'https://synca.haerth.cn',name:'ci-session',value:'synthetic-session',secure:true,expirationDate:Math.floor(Date.now()/1000)+86400});await session.defaultSession.cookies.flushStore();await session.defaultSession.flushStorageData()});
 await fs.writeFile(path.join(oldProfile.profile,'desktop-preferences.json'),JSON.stringify({badge:false,ask:false,directory:''}));await fs.writeFile(path.join(oldProfile.profile,'local-file.txt'),'本地附件样本');
 await close();evidence.checks.push({name:'official 1.2.0 (89) runtime profile seed',sha256:digest,...oldProfile});
 const currentExe=await instrument(path.resolve(`dist/Synca Electron-win32-${arch}`),'website-runtime');page=await launch(currentExe);
 const currentProfile=await running.evaluate(({app})=>app.getPath('userData'));assert.equal(currentProfile,oldProfile.profile);
 assert.equal(await page.evaluate(()=>localStorage.getItem('authToken')),'visual-fixture');assert.equal(await page.evaluate(()=>localStorage.getItem('synca.ci.unsent')),'本地草稿：升级不能丢失');
 assert.equal(await page.evaluate(()=>new Promise((resolve,reject)=>{const req=indexedDB.open('synca-ci-preservation');req.onsuccess=()=>{const db=req.result,r=db.transaction('records').objectStore('records').get('draft');r.onsuccess=()=>{db.close();resolve(r.result)};r.onerror=()=>reject(r.error)}})),'未同步的本地内容');
 assert.equal((await running.evaluate(async({session})=>session.defaultSession.cookies.get({name:'ci-session'})))[0].value,'synthetic-session');
 assert.equal(await fs.readFile(path.join(currentProfile,'local-file.txt'),'utf8'),'本地附件样本');assert.equal(JSON.parse(await fs.readFile(path.join(currentProfile,'desktop-preferences.json'),'utf8')).badge,false);
 await page.locator('[data-message-id]').first().waitFor();evidence.checks.push({name:`1.2.0 → ${release} profile: auth token, cookie, localStorage, IndexedDB, preferences, file`,passed:true});
 await running.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
 await page.screenshot({path:path.join(out,'windows-tasks-zh-CN.png')});
 await page.getByRole('button',{name:'资料库',exact:true}).click();await page.locator('.collection-heading').waitFor();await page.screenshot({path:path.join(out,'windows-library-zh-CN.png')});
 await page.getByRole('button',{name:'便笺',exact:true}).click();const editor=page.locator('.scratch-editor[contenteditable=true]');await editor.waitFor();await page.waitForFunction(()=>document.querySelector('.scratch-editor')?.textContent.includes('随时接着写'));
 const saved=page.waitForResponse(r=>new URL(r.url()).pathname==='/scratchpad'&&r.request().method()==='PUT'&&r.ok());await editor.fill((await editor.innerText())+'\n\nWindows：自动保存与同步回归。');await page.keyboard.press('Control+s');await saved;await page.locator('.scratch-save-status time').waitFor();
 await page.reload();await page.locator('.scratch-editor').getByText('Windows：自动保存与同步回归。',{exact:false}).waitFor();await page.screenshot({path:path.join(out,'windows-note-zh-CN.png')});
 await page.evaluate(()=>localStorage.setItem('synca.appearance','dark'));await page.reload();await page.getByRole('button',{name:'资料库',exact:true}).click();await page.locator('.collection-heading').waitFor();await page.screenshot({path:path.join(out,'windows-library-dark-zh-CN.png')});
 await page.evaluate(()=>{localStorage.setItem('synca.language','en');localStorage.setItem('synca.appearance','light')});await page.reload();
 await page.getByRole('button',{name:'Library',exact:true}).click();await page.locator('.collection-heading').waitFor();await page.screenshot({path:path.join(out,'windows-library-en-US.png')});
 await page.getByRole('button',{name:'Scratchpad',exact:true}).click();await page.locator('.scratch-editor[contenteditable=true]').waitFor();await page.screenshot({path:path.join(out,'windows-note-en-US.png')});
 evidence.checks.push({name:'Windows library, WYSIWYG note save/reload, light/dark, Chinese/English UI',passed:true});
 let captureOverlay;
 try {
 evidence.captureEnvironment=await running.evaluate(async({screen,desktopCapturer})=>{const started=Date.now(),windows=await globalThis.syncaCIWindowBounds();return {windowEnumerationMs:Date.now()-started,displays:screen.getAllDisplays(),windows,sources:(await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:320,height:180}})).map(s=>({id:s.id,displayId:s.display_id,size:s.thumbnail.getSize(),empty:s.thumbnail.isEmpty()}))};});
 // Native Windows screen enumeration and capture, not a mocked image source.
 async function capture(){const existing=running.windows().find(p=>/capture\/index.html/.test(p.url()));const opened=existing?Promise.resolve(existing):running.waitForEvent('window',p=>p!==page);await page.evaluate(()=>window.syncaDesktop.captureStart());const overlay=await opened;captureOverlay=overlay;try{await overlay.locator('body[data-ready=true]').waitFor();await overlay.waitForFunction(size=>innerWidth===size.width&&innerHeight===size.height, evidence.captureEnvironment.displays[0].bounds);}catch(error){evidence.capturePage=await overlay.evaluate(()=>({url:location.href,ready:document.readyState,viewport:{width:innerWidth,height:innerHeight,scale:devicePixelRatio},html:document.body.innerHTML,capture:typeof window.capture,geometry:typeof window.captureGeometry})).catch(()=>({closed:overlay.isClosed()}));throw error;}return overlay;}
 await running.evaluate(({clipboard})=>clipboard.writeText('Synca CI cancel sentinel'));
 let overlay=await capture();await overlay.screenshot({path:path.join(out,'windows-native-capture.png')});await overlay.keyboard.press('Escape');await overlay.locator('body[data-ready=false]').waitFor({state:'attached'});assert.equal(await running.evaluate(({clipboard})=>clipboard.readText()),'Synca CI cancel sentinel');
 overlay=await capture();await overlay.mouse.move(120,150);await overlay.mouse.down();await overlay.mouse.move(650,450,{steps:10});await overlay.mouse.up();await overlay.locator('#annotate').click();await overlay.mouse.move(170,220);await overlay.mouse.down();await overlay.mouse.move(510,340,{steps:8});await overlay.mouse.up();await overlay.screenshot({path:path.join(out,'windows-native-capture-annotated.png')});
 evidence.captureSelection=await overlay.evaluate(()=>({image:{width:image.naturalWidth,height:image.naturalHeight},display:data.display,selection,marks}));
 await overlay.locator('#copy').click();await overlay.locator('body[data-ready=false]').waitFor({state:'attached'});
 const copied=await running.evaluate(async({clipboard,nativeImage})=>{const item=(await clipboard.read()).find(item=>item.types.includes('image/png'));if(!item)throw Error('Captured PNG missing from native clipboard');const bytes=Buffer.from(await (await item.getType('image/png')).arrayBuffer()),image=nativeImage.createFromBuffer(bytes);return {size:image.getSize(),png:bytes.toString('base64')}});assert.deepEqual(copied.size,{width:530,height:300});await fs.writeFile(path.join(out,'windows-native-clipboard.png'),Buffer.from(copied.png,'base64'));
 evidence.checks.push({name:'Windows native capture region/rectangle/clipboard/cancel',passed:true,clipboardSize:copied.size});
 }catch(error){if(captureOverlay&&!captureOverlay.isClosed()){await captureOverlay.screenshot({path:path.join(out,'windows-capture-failure.png')}).catch(()=>{});evidence.captureErrorHint=await captureOverlay.locator('#hint').textContent().catch(()=>null);}evidence.failures.push({name:'native capture',error:error.stack});}
 await close();
 try{await verifyWindowsInstall({stage,appData,out,instrument,launch,close,evidence,currentExe,opened:()=>running.evaluate(()=>globalThis.syncaCIOpened)});}catch(error){evidence.failures.push({name:'native installer and Store updates',error:error.stack});await close().catch(()=>{});}
 const storeExe=await instrument(path.resolve(`dist/store-app/Synca Electron-win32-${arch}`),'store-runtime');page=await launch(storeExe);
 assert.equal(await running.evaluate(({app})=>app.getPath('userData')),path.join(path.dirname(oldProfile.profile),'Synca Store'));
 assert.equal((await page.evaluate(()=>window.syncaDesktop.updateAction('check'))).phase,'available');for(const action of ['download','install'])await assert.rejects(page.evaluate(action=>window.syncaDesktop.updateAction(action),action),/Invalid update request/);assert.equal(await page.evaluate(()=>localStorage.getItem('authToken')),null);evidence.checks.push({name:'Store marker runtime: isolated profile, Store metadata and no in-app installer',passed:true});await close();
 assert.equal(evidence.failures.length,0,JSON.stringify(evidence.failures));
 evidence.result='passed';
} catch(error){evidence.result='failed';evidence.error=error.stack;throw error;}
finally{await close();backend?.kill();await log.close();await fs.writeFile(path.join(out,'windows-acceptance.json'),JSON.stringify(evidence,null,2));await fs.rm(stage,{recursive:true,force:true}).catch(()=>{});}
