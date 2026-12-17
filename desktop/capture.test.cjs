const {test}=require('node:test'),assert=require('node:assert/strict');const {rect,windowAt,pixels}=require('./app/capture/geometry.cjs');
test('reversed drags clamp to a display and preserve positive size',()=>{assert.deepEqual(rect({x:90,y:80},{x:-10,y:10},{width:100,height:100}),{x:0,y:10,width:90,height:70});});
test('window picking respects front-to-back order and negative screen origins',()=>{
 const display={x:-1920,y:0,width:1920,height:1080};const windows=[{x:-1800,y:100,width:300,height:200},{x:-1900,y:0,width:1000,height:800}];
 assert.deepEqual(windowAt({x:-1700,y:150},windows,display),{x:120,y:100,width:300,height:200});assert.equal(windowAt({x:100,y:10},windows,display),null);
});
test('DIP crop maps exactly to Retina image pixels and never exceeds edges',()=>{
 assert.deepEqual(pixels({x:10,y:20,width:100,height:50},{width:2000,height:1000},{width:1000,height:500}),{x:20,y:40,width:200,height:100});
 assert.deepEqual(pixels({x:99.5,y:49.5,width:1,height:1},{width:200,height:100},{width:100,height:50}),{x:199,y:99,width:1,height:1});
});
const {validateSelection}=require('./app/capture/selection.cjs');
test('capture accepts equivalent local file URL encoding without accepting another document',()=>{
 const {isCaptureDocument}=require('./app/capture/trusted-document.cjs');
 const expected='file:///C:/Users/RUNNER%7E1/Synca%20Electron/resources/app.asar/capture/index.html';
 assert.equal(isCaptureDocument('file:///C:/Users/RUNNER~1/Synca%20Electron/resources/app.asar/capture/index.html',expected),true);
 for(const actual of [expected+'?other',expected+'#other',expected.replace('index.html','other.html'),expected.replace('file:///','https://example.com/'),'file://evil.example/C:/capture/index.html',expected.replace('capture/','capture%2F')])assert.equal(isCaptureDocument(actual,expected),false,actual);
 assert.equal(isCaptureDocument(undefined,expected),false);
});
test('IPC rejects malformed or oversized selections and limits annotation complexity',()=>{
 const display={width:1000,height:800};const good={rect:{x:10,y:20,width:200,height:150},marks:[{x:20,y:30,width:100,height:60,color:'#ff453a',stroke:3}]};
 assert.deepEqual(validateSelection(good,display),good);
 for(const value of [{...good,rect:{...good.rect,x:-1}},{...good,rect:{...good.rect,width:Infinity}},{...good,marks:Array(501).fill(good.marks[0])},{...good,marks:[{...good.marks[0],color:'url(evil)'}]}])assert.throws(()=>validateSelection(value,display));
});

test('Windows capture runs the packaged native helper and maps physical bounds to DIP',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');let invoked;
 const root=path.join(__dirname,'app/capture');
 const box={module:{exports:{}},__dirname:root,process:{platform:'win32',resourcesPath:'/fixture/resources',env:{}},require:id=>id==='electron'?{screen:{screenToDipRect:(_window,r)=>({...r,x:r.x/2,width:r.width/2})}}:id==='node:child_process'?{execFile:(file,args,options,callback)=>{invoked={file,args,options};callback(null,{stdout:'[{"x":200,"y":100,"width":800,"height":600}]'})}}:id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 const bounds=await box.module.exports.windowBounds();
 assert.equal(invoked.file,path.join('/fixture/resources','native','synca-window-bounds.exe'));
 assert.equal(invoked.args.length,0);assert.equal(invoked.options.timeout,5000);assert.equal(invoked.options.windowsHide,true);
 assert.equal(bounds[0].x,100);assert.equal(bounds[0].width,400);
});

test('capture IPC rejects app bindings before touching the existing global registration', async t => {
 const vm=require('node:vm'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {EventEmitter}=require('node:events');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-capture-shortcut-test-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(__dirname,'app/capture'), registrations=new Map(), handlers=new Map();
 const configFile=path.join(directory,'capture-preferences.json');
 const initial='Control+Shift+P';
 fs.writeFileSync(configFile,JSON.stringify({shortcut:initial}));
 const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
 const ipcMain=Object.assign(new EventEmitter(),{handle:(channel,handler)=>handlers.set(channel,handler)});
 const globalShortcut={
  register:(value,callback)=>{registrations.set(value,callback);return true;},
  unregister:value=>registrations.delete(value),
 };
 const box={module:{exports:{}},__dirname:root,URL,process,
  require:id=>id==='electron'?{app,ipcMain,globalShortcut}:id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 const home='https://synca.example';
 let screenStarts=0;
 const page={mainFrame:{url:home+'/'},executeJavaScript:()=>{screenStarts++;return Promise.resolve(null);}};
 const window=Object.assign(new EventEmitter(),{webContents:page,isDestroyed:()=>false});
 let recording=true, consumed=0;
 const services={appShortcutConflict:value=>value==='Alt+Shift+R',consumeShortcut:()=>{consumed++;return recording;}};
 const capture=box.module.exports.installCapture(window,{home},services);
 const trusted={sender:page,senderFrame:page.mainFrame};
 const change=handlers.get('desktop:capture-shortcut');
 const conflict=await change(trusted,'Alt+Shift+R');
 assert.equal(conflict.conflict,'app');
 assert.equal(conflict.shortcut,initial);
 assert.equal(fs.readFileSync(configFile,'utf8'),JSON.stringify({shortcut:initial}));
 assert.deepEqual([...registrations.keys()],[initial]);
 assert.equal(typeof registrations.get(initial),'function');
 assert.equal(screenStarts,0);
 registrations.get(initial)();assert.equal(consumed,1,'recording must consume a globally registered capture key before capture starts');
 assert.equal(screenStarts,0);recording=false;
 const accepted=await change(trusted,'Alt+Shift+S');
 assert.equal(accepted.shortcut,'Alt+Shift+S');
 assert.equal(capture.registeredShortcut,'Alt+Shift+S');
 assert.deepEqual([...registrations.keys()],['Alt+Shift+S']);
 registrations.clear();services.appShortcutConflict=value=>value==='Alt+Shift+S';
 const restored=box.module.exports.installCapture(window,{home},services);
 assert.equal(restored.registeredShortcut,undefined,'a restored app binding must not be shadowed by a global capture binding');
 assert.equal(registrations.size,0);
 assert.equal(handlers.get('desktop:capture-settings')(trusted).shortcut,'Alt+Shift+S','retain the saved choice for user correction');
});

const {captureShortcut}=require('./app/capture/shortcut.cjs');
test('macOS uses Option Q and migrates the former default without replacing custom shortcuts',()=>{
 assert.equal(captureShortcut('darwin'),'Alt+Q');
 assert.equal(captureShortcut('darwin','CommandOrControl+Shift+A'),'Alt+Q');
 assert.equal(captureShortcut('darwin','Control+Shift+P'),'Control+Shift+P');
 assert.equal(captureShortcut('win32'),'CommandOrControl+Shift+A');
});

test('native capture initialization failure reports an error and destroys the unusable overlay',async t=>{
 const vm=require('node:vm'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-capture-init-test-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(__dirname,'app/capture');let destroyed=false,reports=0,reportOptions;
 const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
 const ipcMain=Object.assign(new EventEmitter(),{handle:()=>{}});
 const main=Object.assign(new EventEmitter(),{webContents:{},isDestroyed:()=>false});
 const electron={app,ipcMain,globalShortcut:{register:()=>true,unregister:()=>{}},BrowserWindow:class{destroy(){destroyed=true;}},systemPreferences:{getMediaAccessStatus:()=> 'denied'},dialog:{showMessageBox:async(_window,options)=>{reports++;reportOptions=options;return {response:1};}}};
 const box={module:{exports:{}},__dirname:root,URL,console:{warn:()=>{},info:()=>{}},setTimeout,clearTimeout,process:{platform:'darwin'},require:id=>id==='electron'?electron:id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 const capture=box.module.exports.installCapture(main,{home:'https://synca.example'},{displays:()=>[{id:1,bounds:{x:0,y:0,width:100,height:100}}],cursor:()=>({x:10,y:10}),configureWindow:()=>{throw Error('Native bridge unavailable');}});
 await capture.start();assert.equal(destroyed,true);assert.equal(reports,1,'initialization errors must not disappear silently');
 assert.equal(reportOptions.message,'Could not start capture. Please try again.','a native initialization failure is not a screen permission rejection');
});

test('Mac overlay consumes native frames without a cached permission query, and preserves typed failures',async t=>{
 const vm=require('node:vm'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-native-capture-test-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(__dirname,'app/capture'),handlers=new Map(),reports=[],payloads=[];let nextError=null,shown=0,calls=0;
 const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
 const ipcMain=Object.assign(new EventEmitter(),{handle:(name,handler)=>handlers.set(name,handler),removeHandler:name=>handlers.delete(name)});
 const native={captureScreens:async()=>{calls++;if(nextError)throw nextError;return{windows:[],screens:[{displayId:1,width:200,height:120,png:Buffer.from('native-image')}]};}};
 class Overlay extends EventEmitter{
  constructor(){super();this.webContents=Object.assign(new EventEmitter(),{mainFrame:{url:require('node:url').pathToFileURL(path.join(root,'index.html')).href},setWindowOpenHandler:()=>{},send:(channel,payload)=>{if(channel==='capture:prepare'){payloads.push(payload);queueMicrotask(()=>handlers.get('capture:ready')({sender:this.webContents,senderFrame:this.webContents.mainFrame},payload.id));}}});}
  isDestroyed(){return false;}setAlwaysOnTop(){}setMenu(){}loadFile(){return Promise.resolve();}showInactive(){shown++;}focus(){}hide(){}destroy(){}
 }
 const main=Object.assign(new EventEmitter(),{webContents:{executeJavaScript:async()=> 'en'},isDestroyed:()=>false});
 const electron={app,ipcMain,BrowserWindow:Overlay,globalShortcut:{register:()=>true,unregister:()=>{}},systemPreferences:{getMediaAccessStatus:()=>assert.fail('cached permission must not reject a live native result')},desktopCapturer:{getSources:()=>assert.fail('Mac14 must use native capture')},dialog:{showMessageBox:async(_window,options)=>{reports.push(options);return{response:1};}}};
 const box={module:{exports:{}},__dirname:root,URL,console:{warn:()=>{},info:()=>{}},setTimeout,clearTimeout,process:{platform:'darwin',resourcesPath:directory},require:id=>id==='electron'?electron:id.endsWith('synca-screen-capture.node')?native:id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 const capture=box.module.exports.installCapture(main,{home:'https://synca.example'},{displays:()=>[{id:1,bounds:{x:0,y:0,width:100,height:60},size:{width:100,height:60},scaleFactor:2}],cursor:()=>({x:10,y:10}),configureWindow:()=>{}});
 await capture.start();assert.equal(shown,1);assert.equal(calls,1);assert.equal(reports.length,0);assert.equal(payloads[0].png,'data:image/png;base64,'+Buffer.from('native-image').toString('base64'));
 // Dispose the successful session through the same close lifecycle as the app.
 main.emit('closed');
 const second=Object.assign(new EventEmitter(),{webContents:main.webContents,isDestroyed:()=>false});
 const failureCapture=box.module.exports.installCapture(second,{home:'https://synca.example'},{displays:()=>[{id:1,bounds:{x:0,y:0,width:100,height:60},size:{width:100,height:60},scaleFactor:2}],cursor:()=>({x:10,y:10}),configureWindow:()=>{}});
 nextError=Object.assign(Error('user declined'),{code:'SCREEN_PERMISSION_REQUIRED'});await failureCapture.start();assert.equal(reports.at(-1).buttons[0],'Open System Settings');assert.equal(shown,1);
 nextError=Object.assign(Error('temporary failure'),{code:'SCREEN_CAPTURE_FAILED'});await failureCapture.start();assert.equal(reports.at(-1).message,'Could not start capture. Please try again.');assert.equal(shown,1);
});

test('Mac prepares hidden overlays after workspace load without capturing or requesting permission',async t=>{
 const vm=require('node:vm'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-capture-warm-test-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(__dirname,'app/capture'),windows=[];
 const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
 const ipcMain=Object.assign(new EventEmitter(),{handle(){},removeHandler(){}});
 class Overlay extends EventEmitter{
  constructor(options){super();assert.equal(options.show,false);assert.equal(options.type,'panel');this.destroyed=false;windows.push(this);this.webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler(){}});}
  isDestroyed(){return this.destroyed;}setAlwaysOnTop(){}setMenu(){}loadFile(){this.loaded=true;return Promise.resolve();}destroy(){this.destroyed=true;}
  showInactive(){assert.fail('preparation must stay invisible');}focus(){assert.fail('preparation must not take focus');}
 }
 const page=Object.assign(new EventEmitter(),{getURL:()=>'',isLoadingMainFrame:()=>false});
 const main=Object.assign(new EventEmitter(),{webContents:page,isDestroyed:()=>false});
 const electron={app,ipcMain,BrowserWindow:Overlay,globalShortcut:{register:()=>true,unregister(){}},dialog:{showMessageBox:()=>assert.fail('preparation must not prompt')}};
 const box={module:{exports:{}},__dirname:root,URL,setTimeout,clearTimeout,console,process:{platform:'darwin',resourcesPath:directory},require:id=>id==='electron'?electron:id.endsWith('synca-screen-capture.node')?assert.fail('preparation must not load capture or probe permission'):id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 box.module.exports.installCapture(main,{home:'https://synca.example'},{displays:()=>[{id:1,bounds:{x:0,y:0,width:100,height:60}}],configureWindow(){}});
 assert.equal(windows.length,0,'wait until the workspace has loaded');
 page.emit('did-finish-load');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(windows.length,1);assert.equal(windows[0].loaded,true);
 page.emit('did-finish-load');assert.equal(windows.length,1,'workspace reload must not allocate another pool');
 Object.defineProperty(main,'webContents',{get(){throw Error('Object has been destroyed');}});
 main.emit('closed');assert.equal(windows[0].destroyed,true,'dispose the idle overlay even after its owner is destroyed');
 page.emit('did-finish-load');assert.equal(windows.length,1,'never prepare after disposal');
});

test('every visible annotation swatch passes IPC validation on a negative-origin external screen',()=>{
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'app/capture/index.html'),'utf8');
 const colors=[...html.matchAll(/data-color="([^"]+)"/g)].map(m=>m[1]);
 for(const color of colors) assert.doesNotThrow(()=>validateSelection({rect:{x:10,y:20,width:200,height:150},marks:[{x:20,y:30,width:100,height:60,color,stroke:3}]},{x:-1920,y:-200,width:1920,height:1080}),color);
});
test('a spanning window highlights only the display containing the cursor',()=>{
 const windows=[{x:-300,y:100,width:500,height:300}];
 const left={x:-1200,y:-100,width:1200,height:800},right={x:0,y:0,width:1000,height:700};
 assert.equal(windowAt({x:-1,y:180},windows,right),null);
 assert.equal(windowAt({x:0,y:180},windows,left),null);
 assert.deepEqual(windowAt({x:-1,y:180},windows,left),{x:900,y:200,width:300,height:300});
});
test('Dock insets are converted to local display coordinates',()=>{
 const {workBounds}=require('./app/capture/geometry.cjs');
 const display={x:-1200,y:-100,width:1200,height:800};
 assert.deepEqual(workBounds(display,{x:-1140,y:-75,width:1140,height:710}),{left:60,top:25,right:1200,bottom:735});
});
