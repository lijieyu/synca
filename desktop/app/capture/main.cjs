const {privacySettingsURL}=require('./privacy-settings.cjs');
const {app,BrowserWindow,desktopCapturer,screen,globalShortcut,ipcMain,clipboard,ClipboardItem,nativeImage,dialog,shell}=require('electron');
const fs=require('node:fs/promises'),{randomUUID}=require('node:crypto'),path=require('node:path'),{promisify}=require('node:util'),{execFile}=require('node:child_process'),{pathToFileURL}=require('node:url');
const execute=promisify(execFile),{validateSelection}=require('./selection.cjs'),{pixels,contains,workBounds}=require('./geometry.cjs');
const {isCaptureDocument}=require('./trusted-document.cjs');
const {captureShortcut}=require('./shortcut.cjs');
const {acquireCaptureFrames}=require('./frames.cjs');
const {createCapturePreferences}=require('./preferences.cjs');
const {saveOptions,returnAfterSave}=require('./save.cjs');
const DEFAULT=captureShortcut(process.platform);
function language(){const value=app.getLocale().toLowerCase();return /zh-(tw|hk|hant)/.test(value)?'zh-Hant':value.startsWith('zh')?'zh':'en';}
async function windowBounds(session){
 let result;
 if(process.platform==='darwin'){
  const helper=path.join(process.resourcesPath,'native','synca-window-bounds');
  const {stdout}=await execute(helper,[],{timeout:5000,maxBuffer:1024*1024});result=JSON.parse(stdout);
 }else{
  const helper=path.join(process.resourcesPath,'native','synca-window-bounds.exe');
  const {stdout}=await execute(helper,session?['--capture']:[],{timeout:5000,maxBuffer:1024*1024,windowsHide:true});
  result=JSON.parse(stdout);
  if(session&&!Array.isArray(result)){
   const {handle,pid,windows}=result;
   if(pid&&pid!==process.pid&&/^[0-9]+$/.test(handle)){
    session.restore=()=>execute(helper,['--return-focus',String(process.pid),handle,String(pid)],{timeout:1000,windowsHide:true});
   }
   result=windows;
  }
 }
 if(!Array.isArray(result))throw Error('Window enumeration unavailable');
 return result.filter(r=>['x','y','width','height'].every(key=>Number.isFinite(r[key]))&&r.width>0&&r.height>0).map(r=>process.platform==='win32'?screen.screenToDipRect(null,{x:r.x,y:r.y,width:r.width,height:r.height}):r);
}
function installCapture(mainWindow,cfg,services={}){
 const preferences=createCapturePreferences(app.getPath('userData'),app.getPath('downloads'));let shortcut=DEFAULT,shortcutError=false,active=null,starting=false,activeLanguage=language(),disposed=false;
 let scrolling=null,escapeRegistered=false;
 const pool=new Map();
 const ownerPage=mainWindow.webContents;
 const canScrollCapture=()=>services.canScrollCapture?.()??Promise.resolve(false);
 const sessionChanged=()=>{cancel();scrolling?.close();};
 mainWindow.on('capture:session-changed',sessionChanged);
 const trustedMain=e=>e.sender===mainWindow.webContents&&e.senderFrame===e.sender.mainFrame&&new URL(e.senderFrame.url).origin===cfg.home;
 const overlayURL=pathToFileURL(path.join(__dirname,'index.html')).href;
 const overlay=e=>{const entry=active?.entries.find(item=>item.window.webContents===e.sender);if(!entry||e.senderFrame!==e.sender.mainFrame||!isCaptureDocument(e.senderFrame.url,overlayURL))throw Error('Untrusted capture request');return entry;};
 // Keep the non-activating panel behavior: focus its page, not the application.
 function focusEntry(entry){
  if(!active||active.finishing||!active.entries.includes(entry)||(active.owner&&active.owner!==entry))return;
  const previous=active.focused;
  if(!active.owner&&previous&&previous!==entry)previous.window.webContents.send('capture:leave',previous.sessionId);
  active.focused=entry;entry.window.focus();entry.window.webContents.focus?.();
 }
 function releaseEscape(){if(escapeRegistered){globalShortcut.unregister('Escape');escapeRegistered=false;}}
 function captureEscape(){
  if(escapeRegistered)return;
  try{escapeRegistered=globalShortcut.register('Escape',()=>{
   const state=active;if(!state||state.finishing)return;
   (state.owner||state.focused||state.entries[0]).window.webContents.send('capture:escape');
  });}catch{escapeRegistered=false;}
 }
 function publishOwner(){for(const entry of active.entries)entry.window.webContents.send('capture:interactive',!active.owner||active.owner===entry);}
 function cancel(){
  const state=active;active=null;releaseEscape();if(!state)return;
  for(const entry of state.entries){entry.payload=null;entry.rejectReady?.(Error('Capture cancelled'));entry.resolveReady=entry.rejectReady=null;if(!entry.window.isDestroyed()){entry.window.hide();entry.window.webContents.send('capture:reset');}}
 }
 function dispose(){disposed=true;mainWindow.removeListener?.('capture:session-changed',sessionChanged);scrolling?.dispose();ownerPage.removeListener?.('did-finish-load',prepareOverlays);cancel();for(const entry of pool.values())if(!entry.window.isDestroyed())entry.window.destroy();pool.clear();}
 function getOverlay(display){
  let entry=pool.get(display.id);
  if(entry&&(entry.window.isDestroyed()||JSON.stringify(entry.display)!==JSON.stringify(display.bounds))){if(!entry.window.isDestroyed())entry.window.destroy();pool.delete(display.id);entry=null;}
  if(entry)return entry;
  // Windows fullscreen requires resizable:true (Electron #51957); the overlay has no resize UI.
  // A non-activating macOS panel already joins all Spaces, including fullscreen.
  // Do not transform the whole application with setVisibleOnAllWorkspaces: that
  // hides its Dock icon/windows and changes the desktop while we freeze a frame.
  const window=new BrowserWindow({...display.bounds,...(process.platform==='darwin'?{type:'panel',acceptFirstMouse:true}:{}),frame:false,transparent:false,backgroundColor:'#18191c',show:false,resizable:process.platform==='win32',movable:false,skipTaskbar:true,alwaysOnTop:true,fullscreenable:process.platform==='win32',fullscreen:process.platform==='win32',hasShadow:false,enableLargerThanScreen:true,
   webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs'),partition:`capture-${randomUUID()}`,backgroundThrottling:false}});
  if(process.platform==='darwin'){
   try{
    if(services.configureWindow)services.configureWindow(window);
    else if(!require(path.join(process.resourcesPath,'native','synca-capture-window.node')).configure(window.getNativeWindowHandle()))throw Error('Capture window animation configuration failed');
   }catch(error){window.destroy();throw error;}
  }
  window.setAlwaysOnTop(true,'screen-saver');window.setMenu(null);
  entry={window,display:display.bounds,payload:null};pool.set(display.id,entry);
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());
  window.on('closed',()=>{if(pool.get(display.id)===entry)pool.delete(display.id);if(active?.entries.includes(entry))cancel();});
  window.webContents.on('render-process-gone',()=>{if(active?.entries.includes(entry))cancel();if(!window.isDestroyed())window.destroy();});
  entry.loaded=window.loadFile(path.join(__dirname,'index.html'));entry.loaded.catch(()=>{if(!window.isDestroyed())window.destroy();});return entry;
 }
 async function prepareOverlays(){
  if(disposed||active||starting)return;
  try{
   // Prepare only the empty local UI. No screen pixels, SCK lookup or consent
   // request occurs until the person invokes capture. Panels stay hidden.
   const displays=(services.displays??(()=>screen.getAllDisplays()))();
   await Promise.all(displays.map(display=>getOverlay(display).loaded));
  }catch(error){console.warn('[capture] overlay preparation deferred',error?.code??error?.message??'unknown');}
 }
 async function withTimeout(promise,milliseconds,message){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),milliseconds);})]);}finally{clearTimeout(timer);}}

 async function report(error){
  console.warn('[capture] unavailable',error?.code??error?.message??'unknown');
  const zh=activeLanguage!=='en';
  if(error?.code==='SCROLL_CAPTURE_UNSUPPORTED'){await dialog.showMessageBox(mainWindow,{type:'info',message:zh?'长截图需要 macOS 14 或更高版本':'Scrolling capture requires macOS 14 or later',detail:zh?'普通截图仍然可以使用。':'Regular screenshots are still available.',buttons:[zh?'好':'OK']});return;}
  const denied=error?.code==='SCREEN_PERMISSION_REQUIRED';
  const result=await dialog.showMessageBox(mainWindow,{type:'info',message:denied?(zh?'请允许 Synca 录制屏幕以使用截图':'Allow Synca to record the screen to take screenshots'):(zh?'截图未能启动，请重试':'Could not start capture. Please try again.'),detail:denied?(zh?'在系统设置的“隐私与安全性 → 屏幕与系统音频录制”中允许 Synca，然后重新打开应用。\n\n如果已允许但仍无法截图，请退出 Synca，在上述列表中移除 Synca，再点击“+”重新添加“应用程序”中的 Synca，允许后重新打开。':'Allow Synca in System Settings → Privacy & Security → Screen & System Audio Recording, then reopen the app.\n\nIf access is already enabled but capture still does not work, quit Synca, remove it from the list, then use + to add Synca from Applications again. Enable access and reopen Synca.'):(zh?'屏幕或窗口信息暂时不可用。':'Screen or window information is unavailable.'),buttons:denied?[zh?'打开系统设置':'Open System Settings',zh?'取消':'Cancel']:[zh?'好':'OK'],cancelId:denied?1:0});
  if(denied&&result.response===0)await shell.openExternal(privacySettingsURL('Privacy_ScreenCapture'));
 }
 async function start(){
  if(starting||active||scrolling?.active||disposed)return;starting=true;const begun=Date.now();let state;
  try{
   const displays=(services.displays??(()=>screen.getAllDisplays()))();const readCursor=services.cursor??(()=>screen.getCursorScreenPoint());
   if(!displays.length)throw Error('Missing display');
   for(const [id,entry] of pool)if(!displays.some(d=>d.id===id)){entry.window.destroy();pool.delete(id);}
   const reused=displays.every(d=>pool.has(d.id));
   const entries=displays.map(getOverlay);state={entries,finishing:false};active=state;
   if(process.platform==='darwin'&&!services.configureWindow){
    state.restore=require(path.join(process.resourcesPath,'native','synca-capture-window.node')).rememberFocus();
   }
   let frameMs=0,windowMs=0;
   const [preference,frames,,scrollAllowed]=await withTimeout(Promise.all([
    mainWindow.webContents.executeJavaScript('localStorage.getItem("synca.language")').catch(()=>null),
    acquireCaptureFrames(displays,{nativeCapture:process.platform==='darwin'&&!services.sources?require(path.join(process.resourcesPath,'native','synca-screen-capture.node')):undefined,getWindows:services.windows??(()=>windowBounds(state)),getSources:services.sources??(options=>desktopCapturer.getSources(options))}).then(value=>{frameMs=Date.now()-begun;return value;}),
    Promise.all(entries.map(entry=>entry.loaded)).then(()=>{windowMs=Date.now()-begun;}),
    canScrollCapture(),
   ]),12000,'Capture preparation timeout');
   if(active!==state||disposed)return;
   activeLanguage=preference==='zh-Hans'?'zh':['zh-Hant','en'].includes(preference)?preference:language();
   const {windows,screens}=frames;
   const decodeStarted=Date.now(),initialCursor=readCursor(),annotationStyle=preferences.style();
   await Promise.all(entries.map(async(entry,index)=>{
    const source=screens.find(item=>String(item.displayId)===String(displays[index].id));if(!source||!source.png?.length||!Number.isInteger(source.width)||!Number.isInteger(source.height)||source.width<=0||source.height<=0)throw Error('Missing screen');
    const frozen=source.png;entry.size={width:source.width,height:source.height};
    const id=randomUUID();entry.sessionId=id;entry.payload={id,scrollAllowed,png:'data:image/png;base64,'+frozen.toString('base64'),display:entry.display,work:workBounds(entry.display,displays[index].workArea),windows,cursor:initialCursor,language:activeLanguage,platform:process.platform==='darwin'?'macOS':'Windows'};
    entry.payload.annotationStyle=annotationStyle;
    const ready=new Promise((resolve,reject)=>{entry.resolveReady=resolve;entry.rejectReady=reject;});
    entry.window.webContents.send('capture:prepare',entry.payload);
    try{await withTimeout(ready,12000,'Capture frame timeout');}finally{entry.resolveReady=entry.rejectReady=null;}
   }));
   if(active!==state||disposed)return;
   // All displays have decoded fresh frames before any overlay becomes visible.
   const cursor=readCursor();
   const target=entries.find(entry=>contains(entry.display,cursor))||entries[0];
   for(const entry of entries){
    // A pooled panel may have been moved by macOS when Spaces or monitors changed.
    if(process.platform==='darwin')entry.window.setBounds?.(entry.display,false);
    if(entry!==target){
     if(contains(entry.display,initialCursor))entry.window.webContents.send('capture:leave',entry.sessionId);
     entry.window.showInactive();
    }
   }
   target.window.showInactive();
   focusEntry(target);captureEscape();
   const metrics={reused,readyMs:Date.now()-begun,windowMs,frameMs,decodeMs:Date.now()-decodeStarted,displays:entries.length,...(frames.timings?{native:frames.timings}:{})};
   services.metrics?.(metrics);
   if(!services.metrics)console.info('[capture] timing',JSON.stringify(metrics));
  }catch(error){if(active===state||(!state&&!active)){cancel();if(!disposed)await report(error);}}finally{starting=false;}
 }
 function register(value){
  try{return globalShortcut.register(value,()=>{if(!services.consumeShortcut?.())void start();});}
  catch{return false;}
 }
 function saveShortcut(value){preferences.update({shortcut:value});}
 function prepareShortcutReset(equivalent=(left,right)=>left===right){
  // The coordinator is replacing app bindings too, so their current custom
  // assignments must not block registering the capture default.
  const previous=shortcut,previousError=shortcutError,newRegistration=!equivalent(shortcut,DEFAULT)||shortcutError;
  if(newRegistration&&!register(DEFAULT))return{error:'capture'};
  let staged;
  try{staged=preferences.prepareUpdate({shortcut:DEFAULT});}
  catch{if(newRegistration)globalShortcut.unregister(DEFAULT);return{error:'save'};}
  return{
   persist:()=>staged.commit(),
   rollback(){try{staged.rollback();}finally{if(newRegistration)globalShortcut.unregister(DEFAULT);}},
   finish(){
    staged.finish();
    if(newRegistration&&!previousError)globalShortcut.unregister(previous);
    shortcut=DEFAULT;shortcutError=false;
    return{shortcut,error:false};
   },
  };
 }

 try{
  const value=preferences.read().shortcut;
  if(typeof value==='string'&&value.length<80)shortcut=captureShortcut(process.platform,value);
 }catch{}
 shortcutError=Boolean(services.appShortcutConflict?.(shortcut))||!register(shortcut);
 ipcMain.handle('desktop:capture-settings',e=>{if(!trustedMain(e))throw Error('Untrusted');return{shortcut,error:shortcutError};});
 ipcMain.handle('desktop:capture-shortcut',(e,value)=>{
  if(!trustedMain(e)||typeof value!=='string'||!/^(?:(?:CommandOrControl|Command|Control|Alt|Shift|Super)\+){1,4}[A-Z0-9]$/.test(value))throw Error('Invalid shortcut');
  if(value===shortcut&&!shortcutError)return{shortcut,error:false};
  if(services.appShortcutConflict?.(value))return{shortcut,error:true,conflict:'app'};
  if(!register(value))throw Error('Shortcut unavailable');
  // Keep the previous binding registered until the new preference is durable.
  try{saveShortcut(value);}catch(error){globalShortcut.unregister(value);throw error;}
  if(value!==shortcut&&!shortcutError)globalShortcut.unregister(shortcut);
  shortcut=value;shortcutError=false;
  return{shortcut,error:false};
 });
 ipcMain.handle('desktop:capture-start',e=>{if(!trustedMain(e))throw Error('Untrusted');void start();return{ok:true};});
 ipcMain.handle('capture:load',e=>{
  const entry=[...pool.values()].find(item=>item.window.webContents===e.sender);
  if(!entry||e.senderFrame!==e.sender.mainFrame||!isCaptureDocument(e.senderFrame.url,overlayURL))throw Error('Untrusted capture request');
  return null; // Reused documents receive each fresh frame explicitly after loading.
 });
 ipcMain.handle('capture:ready',(e,id)=>{const entry=overlay(e);if(entry.payload?.id!==id)throw Error('Stale capture frame');entry.payload=null;entry.resolveReady?.();});
 const onInteraction=(e,value)=>{
  try{
   const entry=overlay(e);if(value?.id!==entry.sessionId||active.finishing)return;
   if(value.phase==='focus'){
    // AppKit can deliver enter events from a panel being ordered behind the current one.
    if(!services.cursor&&!contains(entry.display,screen.getCursorScreenPoint())){
     entry.window.webContents.send('capture:leave',entry.sessionId);return;
    }
    if(active.focused!==entry||!entry.window.isFocused?.())focusEntry(entry);
    return;
   }
   if(value.phase==='claim'){
    if(!active.owner)active.owner=entry;
    publishOwner();focusEntry(active.owner);
   }else if(value.phase==='release'&&active.owner===entry){active.owner=null;publishOwner();}
  }catch{}
 };
 ipcMain.on('capture:interaction',onInteraction);
 const onStyle=(e,value)=>{
  try{
   const entry=overlay(e);
   if(active.owner!==entry||active.finishing||value?.id!==entry.sessionId)return;
   preferences.saveStyle(value);
  }catch(error){console.warn('[capture] annotation preference not saved',error?.code??'invalid request');}
 };
 ipcMain.on('capture:style',onStyle);
 mainWindow.once('closed',()=>ipcMain.removeListener('capture:style',onStyle));
 const onCancel=e=>{try{overlay(e);cancel();}catch{}};
 ipcMain.on('capture:cancel',onCancel);
 ipcMain.handle('capture:scroll-start',async(e,value)=>{
  const entry=overlay(e),state=active;
  if(!await canScrollCapture()||active!==state)return{error:true};
  if(active.owner&&active.owner!==entry)return{error:true};validateSelection(value,entry.display);
  if(value.marks.length||value.rect.width<32||value.rect.height<64)return{error:true};
  const display=screen.getAllDisplays().find(item=>JSON.stringify(item.bounds)===JSON.stringify(entry.display));if(!display)return{error:true};
  const args={rect:value.rect,display:entry.display,displayId:display.id,language:activeLanguage,restore:state.restore};
  cancel();
  try{scrolling??=require('./scroll-capture.cjs').installScrollingCapture({preferences,services:services.scrolling});await scrolling.start(args);return{ok:true};}catch(error){await report(error);return{error:true};}
 });
 ipcMain.handle('capture:finish',async(e,value)=>{
  const entry=overlay(e),state=active;if(state.finishing||(state.owner&&state.owner!==entry))return{error:true};state.finishing=true;
  try{
   if(!['copy','save'].includes(value?.action))throw Error('Invalid action');validateSelection(value,entry.display);
   if(typeof value.png!=='string'||!value.png.startsWith('data:image/png;base64,')||value.png.length>160*1024*1024)throw Error('Invalid image');
   const bytes=Buffer.from(value.png.slice(22),'base64');
   const expected=pixels(value.rect,entry.size,entry.display);
   if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==expected.width||bytes.readUInt32BE(20)!==expected.height||expected.width*expected.height>40000000)throw Error('Invalid PNG');
   const image=nativeImage.createFromBuffer(bytes);const size=image.getSize();
   if(image.isEmpty()||size.width!==expected.width||size.height!==expected.height)throw Error('Invalid crop size');
   if(value.action==='copy'){await (services.clipboard??clipboard).write([new ClipboardItem({'image/png':new Blob([image.toPNG()],{type:'image/png'})})]);cancel();return{ok:true};}
   releaseEscape(); // The native save dialog must receive Escape itself.
   for(const item of state.entries)item.window.setAlwaysOnTop(false);
   const options=await saveOptions(preferences.directory(),activeLanguage,false);
   if(active!==state)return{cancelled:true};
   const result=await (services.dialog??dialog).showSaveDialog(entry.window,options);
   if(active!==state||result.canceled||!result.filePath)return{cancelled:true};
   await fs.writeFile(result.filePath,image.toPNG());
   // Only successful writes update this preference; a cancelled dialog never changes it.
   try{preferences.update({saveDirectory:path.dirname(result.filePath)});}catch(error){console.warn('[capture] save directory preference failed',error?.code??'unknown');}
   if(active===state)await returnAfterSave(state.restore);
   if(active===state)cancel();return{ok:true};
  }catch(error){console.warn('[capture] finish failed',error?.message??'unknown');return{error:true};}finally{state.finishing=false;if(active===state){for(const item of state.entries)if(!item.window.isDestroyed())item.window.setAlwaysOnTop(true,'screen-saver');focusEntry(entry);captureEscape();}}
 });
 mainWindow.on('closed',()=>{dispose();globalShortcut.unregister(shortcut);ipcMain.removeListener('capture:cancel',onCancel);ipcMain.removeListener('capture:interaction',onInteraction);for(const channel of ['desktop:capture-settings','desktop:capture-shortcut','desktop:capture-start','capture:load','capture:ready','capture:finish','capture:scroll-start'])ipcMain.removeHandler(channel);});
 app.once('will-quit',()=>{dispose();globalShortcut.unregister(shortcut);});
 if(process.platform==='darwin'){
  if(mainWindow.webContents.getURL?.()&&!mainWindow.webContents.isLoadingMainFrame())void prepareOverlays();
  else mainWindow.webContents.once?.('did-finish-load',prepareOverlays);
 }
 return{start,prepareShortcutReset,get active(){return Boolean(active||scrolling?.active);},get registeredShortcut(){return shortcutError ? undefined : shortcut;}};
}
module.exports={installCapture,windowBounds};
