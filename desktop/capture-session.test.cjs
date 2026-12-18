const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
async function fixture(t,services={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-multiscreen-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(__dirname,'app/capture'),handlers=new Map(),keys=new Map(),windows=[];
 const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
 const ipcMain=Object.assign(new EventEmitter(),{handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)});
 class Overlay extends EventEmitter{
  constructor(){super();windows.push(this);this.messages=[];this.focusCount=0;this.pageFocusCount=0;this.webContents=Object.assign(new EventEmitter(),{mainFrame:{url:require('node:url').pathToFileURL(path.join(root,'index.html')).href},focus:()=>this.pageFocusCount++,setWindowOpenHandler(){},send:(name,value)=>{this.messages.push([name,value]);if(name==='capture:prepare'){this.id=value.id;queueMicrotask(()=>handlers.get('capture:ready')(this.event(),value.id));}}});}
  event(){return{sender:this.webContents,senderFrame:this.webContents.mainFrame};}
  isDestroyed(){return false;}setAlwaysOnTop(){}setMenu(){}loadFile(){return Promise.resolve();}showInactive(){this.visible=true;}focus(){this.focusCount++;}hide(){this.visible=false;}destroy(){}
 }
 const main=Object.assign(new EventEmitter(),{webContents:{executeJavaScript:async()=> 'en'},isDestroyed:()=>false});
 const electron={app,ipcMain,BrowserWindow:Overlay,globalShortcut:{register:(key,fn)=>{keys.set(key,fn);return true;},unregister:key=>keys.delete(key)},dialog:{showMessageBox:()=>assert.fail('unexpected startup error')}};
 const displays=[{id:1,bounds:{x:0,y:0,width:1000,height:700},size:{width:1000,height:700},scaleFactor:2},{id:2,bounds:{x:-1200,y:-100,width:1200,height:800},size:{width:1200,height:800},scaleFactor:1}];
 const box={module:{exports:{}},__dirname:root,URL,console,setTimeout,clearTimeout,process:{platform:'darwin',resourcesPath:directory},require:id=>id==='electron'?electron:id.endsWith('synca-screen-capture.node')?{captureScreens:async()=>({windows:[],screens:displays.map(d=>({displayId:d.id,width:d.size.width*d.scaleFactor,height:d.size.height*d.scaleFactor,png:Buffer.from('fixture')}))})}:id.startsWith('./')?require(path.join(root,id)):require(id)};
 vm.runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
 const capture=box.module.exports.installCapture(main,{home:'https://synca.example'},{displays:()=>displays,cursor:()=>({x:20,y:20}),configureWindow(){},metrics(){},...services});
 t.after(()=>main.emit('closed'));await capture.start();
 return{main,capture,windows,keys,handlers,style:(w,style,id=w.id)=>ipcMain.emit('capture:style',w.event(),{id,...style}),interaction:(w,phase,id=w.id)=>ipcMain.emit('capture:interaction',w.event(),{id,phase}),cancel:()=>ipcMain.emit('capture:cancel',windows[0].event())};
}
test('annotation choices survive cancel on both screens and ignore stale or inactive overlays',async t=>{
 const f=await fixture(t),[primary,external]=f.windows;
 const oldId=external.id,style={color:'#a56eff',stroke:5,fontSize:32};
 f.interaction(external,'claim');
 f.style(external,style);
 f.style(primary,{...style,stroke:2});
 f.cancel();
 await f.capture.start();
 f.interaction(external,'claim');
 f.style(external,{...style,fontSize:18},oldId);
 f.cancel();
 await f.capture.start();
 for(const window of f.windows){
  const frames=window.messages.filter(([name])=>name==='capture:prepare');
  assert.equal(frames.length,3);
  for(const [,frame] of frames.slice(1))assert.deepEqual(frame.annotationStyle,style);
 }
});
test('capture focuses the page and hands keyboard focus across displays before selection',async t=>{
 const f=await fixture(t),[primary,external]=f.windows;
 assert.equal(primary.pageFocusCount,1,'the renderer must receive keyboard focus');
 f.interaction(external,'focus');assert.equal(external.focusCount,1);assert.equal(external.pageFocusCount,1);
});
test('claiming an external display disables other pickers and rejects competing export',async t=>{
 const f=await fixture(t),[primary,external]=f.windows;
 f.interaction(external,'claim');
 assert.equal(primary.messages.at(-1)[0],'capture:interactive');assert.equal(primary.messages.at(-1)[1],false);
 assert.equal(external.messages.at(-1)[1],true);
 const count=primary.focusCount;f.interaction(primary,'focus');assert.equal(primary.focusCount,count);
 f.interaction(primary,'claim');assert.equal(primary.messages.at(-1)[1],false);
 assert.equal((await f.handlers.get('capture:finish')(primary.event(),{})).error,true);
 f.interaction(primary,'release');assert.equal(primary.messages.at(-1)[1],false,'another display cannot release ownership');
 f.interaction(external,'release');assert.equal(primary.messages.at(-1)[1],true);
});
test('Escape remains routed without window focus, releases registration, and ignores stale sessions',async t=>{
 const f=await fixture(t),[primary,external]=f.windows;
 assert.equal(typeof f.keys.get('Escape'),'function','escape must work even if a panel did not become key');
 f.interaction(external,'claim');f.keys.get('Escape')();assert.equal(external.messages.at(-1)[0],'capture:escape');
 const stale=external.id;f.cancel();assert.equal(f.keys.has('Escape'),false);assert.equal(primary.visible,false);assert.equal(external.visible,false);
 await f.capture.start();f.interaction(external,'claim',stale);assert.notEqual(primary.messages.at(-1)[1],false,'old messages cannot lock a fresh capture');
});

test('unverified accounts never receive scrolling access and IPC is denied',async t=>{
 const f=await fixture(t),w=f.windows[0];
 assert.equal(w.messages.find(([name])=>name==='capture:prepare')[1].scrollAllowed,false);
 assert.equal((await f.handlers.get('capture:scroll-start')(w.event(),{})).error,true);
 assert.equal(w.visible,true,'regular capture is unaffected');
});
test('verified access reaches overlay and account changes close the active selection',async t=>{
 const f=await fixture(t,{canScrollCapture:()=>true}),w=f.windows[0];
 assert.equal(w.messages.find(([name])=>name==='capture:prepare')[1].scrollAllowed,true);
 f.main.emit('capture:session-changed');assert.equal(w.visible,false);
});
test('external display starts focused and clears its hover when focus moves away',async t=>{
 const f=await fixture(t,{cursor:()=>({x:-500,y:90})}),[primary,external]=f.windows;
 assert.equal(primary.pageFocusCount,0);assert.equal(external.pageFocusCount,1);
 f.interaction(primary,'focus');
 assert.deepEqual(external.messages.at(-1),['capture:leave',external.id]);
});
