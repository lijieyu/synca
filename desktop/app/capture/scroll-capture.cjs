const {saveOptions,returnAfterSave}=require('./save.cjs');
const {privacySettingsURL}=require('./privacy-settings.cjs');
const {BrowserWindow,ipcMain,screen,desktopCapturer,nativeImage,clipboard,ClipboardItem,dialog,shell}=require('electron');
const {Worker}=require('node:worker_threads'),{createHash}=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {createScrollInput}=require('./scroll-input.cjs'),{ScrollSession}=require('./scroll-session.cjs'),{pixels}=require('./geometry.cjs');
const {createScrollBoundary}=require('./scroll-boundary.cjs');
const {requestScrollPermission}=require('./scroll-permission.cjs');
const CAPTURE_PANEL={width:520,height:284,margin:16};
function installScrollingCapture({preferences,services={},onClosed}){
 let active=null;
 const url=pathToFileURL(path.join(__dirname,'scroll.html')).href;
 function trusted(e){if(!active||e.sender!==active.window.webContents||e.senderFrame!==e.sender.mainFrame||e.senderFrame.url!==url)throw Error('Untrusted scrolling request');return active;}
 function close(){const s=active;active=null;if(!s)return;s.permissionAbort?.abort();s.session?.stop();s.boundary?.close();clearTimeout(s.timer);s.input?.close();void s.worker?.terminate();for(const item of s.pending.values()){clearTimeout(item.timer);item.reject(Error('Capture closed'));}s.pending.clear();s.png=null;if(!s.window.isDestroyed())s.window.destroy();onClosed?.();}
 function send(s,value){if(active!==s)return;s.state={...s.state,...value};if(!s.window.isDestroyed())s.window.webContents.send('capture:scroll-state',s.state);}
 async function start({rect,display,displayId,language,restore}){
  if(active)throw Error('Capture already running');
  const area=screen.getDisplayMatching(display).workArea;
  const window=new BrowserWindow({transparent:true,backgroundColor:'#00000000',width:CAPTURE_PANEL.width,height:CAPTURE_PANEL.height,x:Math.round(area.x+area.width-CAPTURE_PANEL.width-CAPTURE_PANEL.margin),y:Math.round(area.y+area.height-CAPTURE_PANEL.height-CAPTURE_PANEL.margin),show:false,frame:false,resizable:false,alwaysOnTop:true,skipTaskbar:true,type:process.platform==='darwin'?'panel':undefined,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,preload:path.join(__dirname,'scroll-preload.cjs')}});
  const s={window,restore,state:{language,mode:'auto',height:0},pending:new Map(),next:0,png:null};active=s;
  window.setContentProtection(true);window.setAlwaysOnTop(true,'screen-saver');window.setMenu(null);
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',e=>e.preventDefault());window.on('closed',()=>{if(active===s)close();});window.webContents.on('render-process-gone',()=>{if(active===s)close();});window.on('unresponsive',()=>{if(active===s)close();});
  try{
   const worker=s.worker=new Worker(path.join(__dirname,'scroll-worker.cjs'));
   worker.on('message',({id,result,error})=>{const wait=s.pending.get(id);if(!wait)return;s.pending.delete(id);clearTimeout(wait.timer);error?wait.reject(Error(error)):wait.resolve(result);});
   const workerFailed=()=>{if(active===s){s.session?.stop();send(s,{mode:'manual',reason:'capture',running:false});}for(const wait of s.pending.values()){clearTimeout(wait.timer);wait.reject(Error('Image processing failed'));}s.pending.clear();};worker.on('error',workerFailed);worker.on('exit',()=>{if(!s.png&&active===s)workerFailed();});
   s.request=value=>new Promise((resolve,reject)=>{if(active!==s)return reject(Error('Capture closed'));const id=++s.next;const timer=setTimeout(()=>{s.pending.delete(id);reject(Error('Image processing timeout'));s.session?.stop();void worker.terminate();},15000);s.pending.set(id,{resolve,reject,timer});try{worker.postMessage({id,...value});}catch(error){clearTimeout(timer);s.pending.delete(id);reject(error);}});
   const globalRect={...rect,x:display.x+rect.x,y:display.y+rect.y};
   s.input=services.input?.(globalRect)??createScrollInput(globalRect,{convert:process.platform==='win32'?p=>screen.dipToScreenPoint(p):p=>p});
   const native=process.platform==='darwin'&&!services.capture?services.native??require(path.join(process.resourcesPath,'native','synca-screen-capture.node')):null;
   if(native?.supportsCaptureScreens===false)throw Object.assign(Error('Scrolling capture requires macOS 14'),{code:'SCROLL_CAPTURE_UNSUPPORTED'});
   s.capture=async()=>{
    const current=(services.displays?.()??screen.getAllDisplays()).find(d=>d.id===displayId);if(!current||JSON.stringify(current.bounds)!==JSON.stringify(display))throw Error('Display changed');
    let image;
    if(services.capture)image=await services.capture();
    else if(native){const id=Number(window.getMediaSourceId().split(':')[1]);const frames=await native.captureScreens([id,s.boundary?.windowId].filter(value=>Number.isInteger(value)&&value>0));const source=frames.screens.find(item=>item.displayId===displayId);if(!source)throw Error('Display unavailable');image=nativeImage.createFromBuffer(source.png);}
    else{const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:Math.ceil(current.size.width*current.scaleFactor),height:Math.ceil(current.size.height*current.scaleFactor)},fetchWindowIcons:false});image=sources.find(item=>String(item.display_id)===String(displayId))?.thumbnail;}
    if(!image||image.isEmpty())throw Error('No frame');const crop=image.crop(pixels(rect,image.getSize(),display));const size=crop.getSize(),data=crop.toBitmap();services.metrics?.({image:image.getSize(),display,size,bytes:data.length});return{...size,data,signature:createHash('sha256').update(data).digest('hex')};
   };
   s.session=new ScrollSession({capture:s.capture,match:async frame=>{const result=await s.request({frame});if(result.thumbnail){const thumb=result.thumbnail;send(s,{height:result.height,thumbnail:nativeImage.createFromBitmap(Buffer.from(thumb.data),{width:thumb.width,height:thumb.height}).toDataURL()});delete result.thumbnail;}return result;},input:s.input,notify:value=>send(s,value)});
   s.requestPermission=async()=>{
    if(s.permissionPending)return s.permissionPending;
    s.permissionAbort=new AbortController();send(s,{requestingPermission:true});
    s.permissionPending=(services.requestPermission??requestScrollPermission)({signal:s.permissionAbort.signal});
    try{return await s.permissionPending;}finally{s.permissionPending=null;if(active===s)send(s,{requestingPermission:false});}
   };
   await window.loadFile(path.join(__dirname,'scroll.html'));if(active!==s)return;
   s.boundary=await (services.boundary??createScrollBoundary)({rect,display,BrowserWindow});if(active!==s){s.boundary.close();return;}
   window.showInactive();
   const access=await s.input.status();if(active!==s)return;
   if(process.platform==='darwin'&&!access.allowed){
    s.session.pause('permission');
    try{if(await s.requestPermission()&&active===s)s.session.resume();}catch{if(active===s)s.session.pause('permission');}
    if(active!==s)return;
   }
   let resumed=await s.input.resume();if(active!==s)return;s.session.manual=resumed?.manual??null;
   // macOS activates another app asynchronously. Do not mistake that transition for user takeover.
   for(let attempt=0;resumed?.allowed&&!resumed.valid&&attempt<15&&active===s;attempt++){await new Promise(resolve=>setTimeout(resolve,50));if(active!==s)return;resumed=await s.input.status();}
   if(active!==s)return;
   // First stable frame is also required in manual mode; it is never taken from the frozen selection overlay.
   const tick=async()=>{if(active!==s||s.png)return;await s.session.step();if(active===s&&s.session.running)s.timer=setTimeout(tick,250);};void tick();
  }catch(error){if(active!==s)return;close();throw error;}
 }
 ipcMain.handle('capture:scroll-load',e=>trusted(e).state);
 ipcMain.handle('capture:scroll-action',async(e,action)=>{
  const s=trusted(e);
  if(action==='cancel'){close();return{ok:true};}
  if(action==='pause'){if(s.png)return{error:true};s.session.pause();const state=await s.input.resume();if(active===s)s.session.manual=state?.manual??s.session.manual;return{ok:true};}
  if(action==='resume'){if(s.png||!s.session.running||s.permissionPending)return{error:true};const state=await s.input.resume();if(active===s){s.session.manual=state?.manual??s.session.manual;state?.allowed===false?s.session.pause('permission'):s.session.resume();}return{ok:true};}
  if(action==='permission'){
   if(process.platform!=='darwin'||s.png||s.permissionPending)return{error:true};
   try{
    const allowed=await s.requestPermission();if(active!==s)return{error:true};
    if(allowed){const state=await s.input.resume();if(active===s){s.session.manual=state?.manual??s.session.manual;state?.allowed===false?s.session.pause('permission'):s.session.resume();}}
    else await shell.openExternal(privacySettingsURL('Privacy_Accessibility'));
    return{ok:true};
   }catch{return{error:true};}
  }
  if(s.actionBusy)return{error:true};s.actionBusy=true;
  try{
   if(action==='done'){
    if(s.png||!s.session.height)return{error:true};
    s.session.stop();s.boundary?.close();clearTimeout(s.timer);s.input.close();
    const frame=await s.request({finish:true});if(active!==s)return{error:true};
    const output=nativeImage.createFromBitmap(Buffer.from(frame.data),{width:frame.width,height:frame.height});services.metrics?.({finished:{width:frame.width,height:frame.height,bytes:frame.data.length},output:output.getSize()});if(output.isEmpty())throw Error('No image');s.png=output.toPNG();
    await s.worker.terminate();
    const area=screen.getDisplayMatching(s.window.getBounds()).workArea;const width=Math.min(880,area.width-32),height=Math.min(760,area.height-32);
    s.window.setBounds({width,height,x:Math.round(area.x+(area.width-width)/2),y:Math.round(area.y+(area.height-height)/2)});s.window.setResizable(true);s.window.setContentProtection(false);send(s,{height:frame.height,png:'data:image/png;base64,'+s.png.toString('base64')});s.window.show();return{ok:true};
   }
   if(!s.png)return{error:true};
   if(action==='copy'){await (services.clipboard??clipboard).write([new ClipboardItem({'image/png':new Blob([s.png],{type:'image/png'})})]);close();return{ok:true};}
   if(action==='save'){
    const options=await saveOptions(preferences.directory(),s.state.language,true);
    if(active!==s)return{cancelled:true};
    const result=await (services.dialog??dialog).showSaveDialog(s.window,options);
    if(result.canceled||!result.filePath||active!==s)return{cancelled:true};await fs.writeFile(result.filePath,s.png);try{preferences.update({saveDirectory:path.dirname(result.filePath)});}catch{}
    if(active===s)await returnAfterSave(s.restore);
    if(active===s)close();return{ok:true};
   }
   return{error:true};
  }catch{if(active===s)send(s,{mode:'manual',reason:'capture'});return{error:true};}finally{s.actionBusy=false;}
 });
 return{start,close,get active(){return Boolean(active);},dispose(){close();ipcMain.removeHandler('capture:scroll-load');ipcMain.removeHandler('capture:scroll-action');}};
}
module.exports={installScrollingCapture};
