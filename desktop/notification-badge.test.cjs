const test=require('node:test'), assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {EventEmitter}=require('node:events');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
for (const scheduleBadge of [false,true]) test('hidden Mac applies saved badge mode and fences logout, schedule='+scheduleBadge,async t=>{
 const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synca-notification-test-'));
 fs.writeFileSync(path.join(profile,'desktop-preferences.json'),JSON.stringify({badge:true,scheduleBadge}));
 t.after(()=>fs.rmSync(profile,{recursive:true,force:true}));
 const badges=[],sent=[],requests=[];let stream,count=2,accountMode;
 const ipcMain=new EventEmitter();ipcMain.handle=()=>{};
 const app=Object.assign(new EventEmitter(),{getPath:()=>profile,getLocale:()=> 'en',setBadgeCount:n=>badges.push(n)});
 const window=Object.assign(new EventEmitter(),{isVisible:()=>false,isMinimized:()=>false,isDestroyed:()=>false,webContents:{send:(...args)=>sent.push(args)}});
 const frame={url:'https://synca.haerth.cn/'};window.webContents.mainFrame=frame;
 const session=Object.assign(new EventEmitter(),{fetch:async(url,options)=>{
  requests.push(url); if(url.endsWith('/sync/events'))return new Response(new ReadableStream({start(c){stream=c;c.enqueue(new TextEncoder().encode('event: change\ndata: {}\n\n'));options.signal.addEventListener('abort',()=>{try{c.close()}catch{}})}}),{headers:{'content-type':'text/event-stream'}});
  return Response.json({scheduleBadge:accountMode,messages:'r'+count,categories:'c',access:'a',count,scheduleCount:count-1});
 }});
 const powerMonitor=new EventEmitter();
 const electron={app,ipcMain,powerMonitor,pushNotifications:{},Menu:{getApplicationMenu:()=>null},nativeImage:{},dialog:{}};
 const box={module:{exports:{}},__dirname:path.resolve('app'),process:{platform:'darwin'},console,AbortSignal,setInterval,clearInterval,setTimeout,clearTimeout,require:id=>id==='electron'?electron:id==='./context-menu.cjs'?{installContextMenus(){}}:id.startsWith('./')?require(path.resolve('app',id)):require(id)};
 vm.runInNewContext(fs.readFileSync('app/platform.cjs','utf8'),box);
 box.module.exports.installPlatform(window,session,()=>{},()=>{},{home:'https://synca.haerth.cn',push:false});
 const event={sender:window.webContents,senderFrame:frame};
 try {
  ipcMain.emit('desktop:session',event,'test-token');await delay(80);assert.equal(badges.at(-1),scheduleBadge?1:2);
  count=7;stream.enqueue(new TextEncoder().encode('event: change\ndata: {}\n\n'));await delay(80);assert.equal(badges.at(-1),scheduleBadge?6:7);
  ipcMain.emit('desktop:count',event,2);assert.equal(badges.at(-1),scheduleBadge?6:7,'stale renderer cannot replace newer server count');
  accountMode=!scheduleBadge;
  stream.enqueue(new TextEncoder().encode('event: change\ndata: {}\n\n'));await delay(100);
  assert.equal(badges.at(-1),accountMode?6:7,'account preference overrides legacy desktop preference');
  assert.equal(sent.length,0,'hidden renderer does not refresh');assert(!requests.some(x=>x.includes('/messages')),'no list download for background badge');
  ipcMain.emit('desktop:session',event,null);const n=requests.length;await delay(50);assert.equal(badges.at(-1),0);assert.equal(requests.length,n);
 }finally{app.emit('will-quit');}
});

// The OS badge can be out of sync with the process after an installation.
// Restoration must use the current count without waiting for another API reply.
function badgeLifecycle(t, enabled=true) {
 const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synca-badge-lifecycle-'));
 fs.writeFileSync(path.join(profile,'desktop-preferences.json'),JSON.stringify({badge:enabled}));
 let visible=0, finishRegistration;
 const ipcMain=new EventEmitter();ipcMain.handle=()=>{};
 const app=Object.assign(new EventEmitter(),{getPath:()=>profile,getLocale:()=> 'en',setBadgeCount:n=>{visible=n}});
 const window=Object.assign(new EventEmitter(),{isVisible:()=>true,isDestroyed:()=>false,webContents:{send(){}}});
 const frame={url:'https://synca.haerth.cn/'};window.webContents.mainFrame=frame;
 const pushNotifications=Object.assign(new EventEmitter(),{
  registerForAPNSNotifications:()=>new Promise(resolve=>{finishRegistration=resolve}),unregisterForAPNSNotifications(){}
 });
 const registrations=[];
 const session=Object.assign(new EventEmitter(),{fetch:async(url,options)=>{
  if(url.endsWith('/me/push-token')&&options.method==='POST')registrations.push(JSON.parse(options.body));
  return Response.json({});
 }});
 const electron={app,ipcMain,pushNotifications,powerMonitor:new EventEmitter(),nativeImage:{},Menu:{},dialog:{}};
 const box={module:{exports:{}},__dirname:path.resolve('app'),process:{platform:'darwin'},console,AbortSignal,setInterval,clearInterval,
  require:id=>id==='electron'?electron:id==='./context-menu.cjs'?{installContextMenus(){}}:
   id==='./change-notifications.cjs'?{createChangeNotifications:()=>({hint(){},stop(){}})}:
   id.startsWith('./')?require(path.resolve('app',id)):require(id)};
 vm.runInNewContext(fs.readFileSync('app/platform.cjs','utf8'),box);
 box.module.exports.installPlatform(window,session,()=>{},()=>{},{home:frame.url.slice(0,-1),push:true});
 const event={sender:window.webContents,senderFrame:frame};
 ipcMain.emit('desktop:session',event,'fixture-session');ipcMain.emit('desktop:count',event,16);
 t.after(()=>{app.emit('will-quit');fs.rmSync(profile,{recursive:true,force:true})});
 return {window,ipcMain,event,registrations,get visible(){return visible},clearOSBadge(){visible=0},finishRegistration(){finishRegistration('fixture-device')}};
}
for(const event of ['focus','show']) test(`Mac restores the current badge on ${event} without waiting for network`,t=>{
 const runtime=badgeLifecycle(t);assert.equal(runtime.visible,16);
 runtime.clearOSBadge();runtime.window.emit(event);assert.equal(runtime.visible,16);
});
test('Mac restores badge after asynchronous push registration',async t=>{
 const runtime=badgeLifecycle(t);runtime.clearOSBadge();runtime.finishRegistration();await delay(0);assert.equal(runtime.visible,16);
});
test('legacy badge suppression is ignored, but logout still clears the badge',async t=>{
 const disabled=badgeLifecycle(t,false);disabled.window.emit('focus');disabled.window.emit('show');disabled.finishRegistration();await delay(0);assert.equal(disabled.visible,16);
 assert.equal(disabled.registrations[0].badgeMode,'all');
 assert.equal(disabled.registrations[0].followAccountBadge,true);
 const loggedOut=badgeLifecycle(t);loggedOut.ipcMain.emit('desktop:session',loggedOut.event,null);loggedOut.finishRegistration();await delay(0);loggedOut.window.emit('focus');assert.equal(loggedOut.visible,0);
});
