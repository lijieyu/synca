const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const root=process.env.SYNCA_DESKTOP_ROOT||__dirname;
// The build generates this policy; contract tests also run in a clean checkout.
const ts=require('../web/node_modules/typescript');
const stage=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synca-windows-policy-test-'));
test.after(()=>fs.rmSync(stage,{recursive:true,force:true}));
fs.writeFileSync(path.join(stage,'app-shortcuts-policy.cjs'),ts.transpileModule(
 fs.readFileSync(path.join(__dirname,'../web/src/utils/appShortcuts.ts'),'utf8'),
 {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}
).outputText);
fs.copyFileSync(path.join(root,'app/app-shortcuts.cjs'),path.join(stage,'app-shortcuts.cjs'));
fs.copyFileSync(path.join(root,'app/shortcut-preferences.cjs'),path.join(stage,'shortcut-preferences.cjs'));
const appShortcuts=require(path.join(stage,'app-shortcuts.cjs'));

async function saveDialogName(name){
 const handlers={};let selected;
 const page=new EventEmitter();page.getZoomFactor=()=>1;
 const electron={app:{once(){}},dialog:{showSaveDialog:async(_window,options)=>{selected=options.defaultPath;return {canceled:true}}},Menu:{buildFromTemplate:items=>({popup(){items[0].click()},closePopup(){}})}};
 const box={module:{exports:{}},process:{platform:'win32'},Buffer,URL,Blob,AbortSignal,setImmediate,console,require:id=>id==='electron'?electron:id==='node:path'?path.win32:id.startsWith('./')?require(path.join(root,'app',id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'app/context-menu.cjs'),'utf8'),box);
 box.module.exports.installContextMenus({webContents:page},{},(name,fn)=>handlers[name]=fn,()=> 'fixture',()=> 'C:\\Downloads',{home:'https://synca.haerth.cn'});
 await handlers['attachment-action']('saveAs',{url:'/api/media/test.png',name,kind:'file'});
 return selected;
}

test('Windows attachment save dialog gets legal names, preserving Chinese and extension',async()=>{
 for(const [input,expected] of [['周报?.txt','周报_.txt'],['CON.txt','_CON.txt'],['LPT1','_LPT1'],['AUX.','_AUX'],['报告.txt. ','报告.txt'],['a<|>*\".png','a_____.png'],['..\\NUL.txt','_NUL.txt'],['普通文档.txt','普通文档.txt']]){
  assert.equal(await saveDialogName(input),'C:\\Downloads\\'+expected,input);
 }
 const long=await saveDialogName('🙂'.repeat(140)+'.txt');
 assert(path.win32.basename(long).length<=150);
 assert(!/[\uD800-\uDBFF]$/.test(path.win32.basename(long)));
});

async function mainFixture(platform){
 let menu,window;
 const app=Object.assign(new EventEmitter(),{getVersion:()=> '1.2.0',getPath:()=>stage,getLocale:()=> 'zh-CN',requestSingleInstanceLock:()=>true,isReady:()=>true,whenReady:()=>Promise.resolve(),setAppUserModelId(){},quit(){}});
 class BrowserWindow extends EventEmitter{
  constructor(options){super();this.options=options;this.webContents=Object.assign(new EventEmitter(),{sent:[],mainFrame:{url:'https://synca.haerth.cn/'},getURL:()=> 'https://synca.haerth.cn/',isDestroyed:()=>false,setIgnoreMenuShortcuts(){},setWindowOpenHandler(){},send(...args){this.sent.push(args)}});window=this;}
  getSize(){return [1040,760]} getContentSize(){return [1024,721]}
  setMinimumSize(width,height){this.minimum=[width,height]}
  setTitleBarOverlay(value){this.overlay=value}
  loadURL(){return Promise.resolve()} isVisible(){return true} isFocused(){return true}
 }
 const electron={app,BrowserWindow,ipcMain:Object.assign(new EventEmitter(),{handle(){}}),nativeTheme:{shouldUseDarkColors:false},Menu:{buildFromTemplate:x=>x,setApplicationMenu:x=>menu=x,getApplicationMenu:()=>({getMenuItemById:id=>menu.flatMap(x=>x.submenu||[]).find(item=>item.id===id)})},session:{defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}},shell:{},dialog:{}};
 const box={module:{exports:{}},__dirname:path.join(root,'app'),process:{platform,env:{},execPath:'/fixture/Synca'},URL,console,require:id=>id==='electron'?electron:id==='./app-shortcuts.cjs'?appShortcuts:id==='./windows-distribution.cjs'?{distribution:()=>({store:false,profile:null})}:id==='./platform.cjs'?{installPlatform(){return{canScrollCapture:()=>false}}}:id==='./updater.cjs'?{installUpdater(){},squirrelEvent(){return false}}:id==='./capture/main.cjs'?{installCapture(){return {start(){}}}}:id==='./local-ui.cjs'?{installLocalUI(){}}:id.startsWith('./')?require(path.join(root,'app',id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'app/main.cjs'),'utf8'),box);
 await new Promise(resolve=>setImmediate(resolve));
 return {window,ipc:electron.ipcMain,items:menu.flatMap(x=>x.submenu||[])};
}

test('Windows keeps desktop layout and exposes Ctrl+Shift+Delete with IME/repeat guards',async()=>{
 const f=await mainFixture('win32');
 assert.equal(f.window.options.titleBarStyle,'hidden');
 assert.equal(f.window.options.titleBarOverlay.height,36);
 assert(f.window.options.minWidth>=640);assert(f.window.options.minHeight>=500);
 assert.deepEqual(f.window.minimum,[656,539], 'minimum applies to the content, excluding Windows frame');
 const item=f.items.find(x=>x.id==='clear-completed');assert(item,'Windows File menu offers scoped clearing');
 assert.equal(item.accelerator,'Control+Shift+Delete');
 f.ipc.emit('desktop:clear-available',{sender:f.window.webContents,senderFrame:f.window.webContents.mainFrame},true);
 const input={type:'keyDown',key:'Delete',control:true,shift:true,meta:false,alt:false};
 for(const extra of [{isAutoRepeat:true},{isComposing:true},{type:'keyUp'},{}]){
  let blocked=false;const n=f.window.webContents.sent.length;
  f.window.webContents.emit('before-input-event',{preventDefault(){blocked=true;}},{...input,...extra});
  assert.equal(blocked,!extra.isComposing&&extra.type!=='keyUp');assert.equal(f.window.webContents.sent.length-n,Object.keys(extra).length?0:1);
 }
 let blocked=false;
 f.window.webContents.emit('before-input-event',{preventDefault(){blocked=true;}},{...input,shift:false});
 assert.equal(blocked,false,'ordinary Ctrl+Delete remains a text-editing shortcut');
});

test('Mac keeps its existing clear accelerator and minimum window',async()=>{
 const f=await mainFixture('darwin');assert.equal(f.window.options.minWidth,640);assert.equal(f.window.options.minHeight,500);
 const item=f.items.find(x=>x.id==='clear-completed');assert.equal(item.accelerator,'Shift+Command+Backspace');
});

test('Windows caption appearance accepts only boolean updates from its trusted main frame',async()=>{
 const f=await mainFixture('win32');
 const frame={url:'https://synca.haerth.cn/'};f.window.webContents.mainFrame=frame;
 const event={sender:f.window.webContents,senderFrame:frame};
 f.ipc.emit('desktop:window-appearance',event,true);assert.equal(f.window.overlay.symbolColor,'#eeecf2');
 for(const [e,value] of [[event,'dark'],[{...event,senderFrame:{url:frame.url}},false],[{sender:{mainFrame:frame},senderFrame:frame},false]]){
  f.ipc.emit('desktop:window-appearance',e,value);assert.equal(f.window.overlay.symbolColor,'#eeecf2');
 }
 frame.url='https://untrusted.invalid/';f.ipc.emit('desktop:window-appearance',event,false);assert.equal(f.window.overlay.symbolColor,'#eeecf2');
 frame.url='https://synca.haerth.cn/';f.ipc.emit('desktop:window-appearance',event,false);assert.equal(f.window.overlay.symbolColor,'#29272d');
 f.window.emit('closed');assert.equal(f.ipc.listenerCount('desktop:window-appearance'),0);
});
