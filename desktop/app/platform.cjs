const { createChangeNotifications } = require('./change-notifications.cjs')
const { app, dialog, ipcMain, Menu, nativeImage, powerMonitor, pushNotifications, shell, Tray } = require('electron')
const fs=require('node:fs')
const path=require('node:path')
const { safeFileName } = require('./file-names.cjs')
function installPlatform(window, ses, restore, settings, cfg) {
  const HOME=cfg.home, topic=cfg.bundleId
  const file=path.join(app.getPath('userData'),'desktop-preferences.json')
  let prefs={scheduleBadge:false,ask:true,directory:''}
  try{
    const stored=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const k of Object.keys(prefs)) if(typeof stored[k]===typeof prefs[k]) prefs[k]=stored[k]
  }catch(error){if(error.code!=='ENOENT') console.warn('Desktop preferences reset')}
  let count=0, token=null, generation=0, apnsToken=null, registration=null, changes=null, hasServerCount=false
  const captureAccess=require('./capture/access.cjs').createCaptureAccess({
    getToken:()=>token,
    fetchProfile:async current=>{
      const response=await ses.fetch(HOME+'/me/access-status',{headers:{Authorization:'Bearer '+current},redirect:'error',signal:AbortSignal.timeout(3000),bypassCustomProtocolHandlers:!cfg.local})
      if(!response.ok)throw Error('Profile unavailable')
      return response.json()
    }
  })
  const asset=(name)=>nativeImage.createFromPath(path.join(__dirname,'icons',name+'.png'))
  const label=app.getLocale().startsWith('zh')?['打开 Synca','设置','退出','待处理']:['Open Synca','Settings','Quit','pending']
  const tray=process.platform==='win32'?new Tray(asset('tray')):null
  let windowsBadge=null
  if(tray){
    const fallback=(n,description)=>window.setOverlayIcon(n?asset(String(Math.min(n,100))):null,description)
    try{
      const native=require(path.join(process.resourcesPath,'native','synca-taskbar-badge.node'))
      windowsBadge=require('./windows-badge.cjs').createWindowsBadge(window,native,fallback)
    }catch(error){console.warn('Native taskbar badge unavailable:',error.message);windowsBadge=fallback}
  }
  if(tray){
    tray.setContextMenu(Menu.buildFromTemplate([{label:label[0],click:restore},{label:label[1],click:settings},{type:'separator'},{label:label[2],click:()=>app.quit()}]))
    tray.on('click',restore)
  }
  function badge(visible){
    count=visible
    if(process.platform==='darwin') app.setBadgeCount(visible)
    if(tray){
      const icon=visible?asset(String(Math.min(visible,100))):null
      windowsBadge(visible,visible?visible+' '+label[3]:'')
      tray.setImage(icon||asset('tray'));tray.setToolTip(visible?'Synca · '+visible+' '+label[3]:'Synca')
    }
  }
  function save(next){
    fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600})
    fs.renameSync(file+'.tmp',file);prefs=next;badge(count)
    return prefs
  }
  const directoryAccess=require('./directory-access.cjs').createDirectoryAccess({app,
    file:path.join(app.getPath('userData'),'download-directory-access.json')})
  const getDirectory=()=>prefs.directory || app.getPath('downloads')
  async function chooseDirectory(message) {
    const result=await dialog.showOpenDialog(window,{defaultPath:getDirectory(),message,
      properties:['openDirectory','createDirectory'],securityScopedBookmarks:true})
    if(result.canceled || !result.filePaths[0])return {canceled:true}
    const directory=result.filePaths[0]
    directoryAccess.remember(directory,result.bookmarks?.[0])
    save({...prefs,directory})
    return {directory}
  }
  const trusted=e=>e.sender===window.webContents && e.senderFrame===e.sender.mainFrame && e.senderFrame.url===HOME+'/'
  function handle(name,fn){ipcMain.handle('desktop:'+name,(e,...args)=>{
    if(!trusted(e)) throw Error('Invalid desktop view')
    return fn(...args)
  })}
  require('./context-menu.cjs').installContextMenus(window, ses, handle, () => token,
    getDirectory, cfg, () => prefs.ask, {directoryAccess,chooseDirectory})
  const imageCache=require('./image-cache.cjs').createImageCache({
    directory:path.join(app.getPath('userData'),'protected-image-cache'),autoPrune:true,home:HOME,getToken:()=>token,
    fetcher:(url,options)=>ses.fetch(url,{...options,bypassCustomProtocolHandlers:!cfg.local})
  })
  handle('image-read',(url,expiresAt)=>imageCache.read(url,expiresAt))
  handle('image-invalidate',url=>imageCache.invalidate(url))
  let cacheSessionKnown=false
  app.once('will-quit',()=>imageCache.reset())
  handle('preferences',()=>prefs)
  handle('change',(key,value)=>{
    if(!['ask','scheduleBadge'].includes(key)||typeof value!=='boolean') throw Error('Invalid preference')
    const saved=save({...prefs,[key]:value})
    if(key!=='ask'){void refresh(generation).catch(()=>{});void bindPush(generation)}
    return saved
  })
  handle('directory',async()=>{
    await chooseDirectory()
    return prefs
  })
  ipcMain.on('desktop:count',(e,n)=>{
    if(!trusted(e)||!token||!Number.isSafeInteger(n)||n<0)return
    if(!hasServerCount&&!prefs.scheduleBadge&&window.isVisible())badge(n)
    changes?.hint()
  })
  function refreshView(){if(window.isVisible()&&!window.isDestroyed())window.webContents.send('desktop:refresh')}
  async function refresh(epoch){
    if(!token||window.isDestroyed()||epoch!==generation)return true
    const response=await ses.fetch(HOME+'/sync/state',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000),bypassCustomProtocolHandlers:!cfg.local})
    if(epoch!==generation)return true
    if(response.status===401){setSession(null);return true}
    if(!response.ok)return false
    const state=await response.json()
    if(epoch!==generation)return true
    if(!Number.isSafeInteger(state.count)||state.count<0)return false
    hasServerCount=true
    const scheduled = state.scheduleBadge ?? prefs.scheduleBadge
    badge(scheduled && Number.isSafeInteger(state.scheduleCount) ? state.scheduleCount : state.count)
    refreshView()
    return true
  }
  async function bindPush(epoch){
    if(!cfg.push||process.platform!=='darwin'||!token)return
    try{
      registration ||= pushNotifications.registerForAPNSNotifications()
      apnsToken=await registration
      if(epoch!==generation||!token)return
      // Reconcile the Dock after the asynchronous OS notification setup, using
      // the latest count and preference (not values captured at registration).
      badge(count)
      const response=await ses.fetch(HOME+'/me/push-token',{method:'POST',redirect:'error',bypassCustomProtocolHandlers:true,
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({token:apnsToken,followAccountBadge:true,badgeMode:prefs.scheduleBadge?'schedule':'all',platform:'macos',apnsEnvironment:'production',topic}),signal:AbortSignal.timeout(12000)})
      if(!response.ok)console.warn('Push registration unavailable',response.status)
    }catch{registration=null;console.warn('APNs unavailable for this installation')}
  }
  function setSession(next){
    if(next===token && cacheSessionKnown)return
    cacheSessionKnown=true
    changes?.stop();changes=null
    imageCache.reset();generation++;token=next;hasServerCount=false;badge(0)
    // Don't evict warm media until the renderer has restored its actual login.
    void imageCache.prune().catch(()=>{})
    captureAccess.reset();window.emit?.('capture:session-changed')
    if(next)void captureAccess()
    const epoch=generation
    if(next)changes=createChangeNotifications({token:next,base:HOME,
      fetcher:(url,options)=>ses.fetch(url,{...options,bypassCustomProtocolHandlers:!cfg.local}),
      onChange:async()=>{
        try { const ok=await refresh(epoch);if(!ok&&epoch===generation)refreshView();return ok }
        catch(error){if(epoch===generation)refreshView();throw error}
      },onUnauthorized:()=>{if(epoch===generation)setSession(null)}
    })
    if(next)void bindPush(generation)
    else if(apnsToken){pushNotifications.unregisterForAPNSNotifications();apnsToken=null;registration=null}
  }
  ipcMain.on('desktop:session',(e,next)=>{if(trusted(e)&&(next===null||(typeof next==='string'&&next.length<=8192)))setSession(next)})
  if(cfg.push&&process.platform==='darwin')pushNotifications.on('received-apns-notification',()=>{changes?.hint()})
  powerMonitor.on('resume',()=>{changes?.hint();if(cacheSessionKnown)void imageCache.prune().catch(()=>{})})
  // Activation after replacing the app must restore the icon immediately,
  // even if the next sync request is delayed or the machine is offline.
  window.on('focus',()=>badge(count))
  window.on('show',()=>{badge(count);refreshView();changes?.hint()})
  const pendingDownloads=new Set()
  ses.on('will-download',(_event,item,contents)=>{
    if(contents!==window.webContents)return
    const downloadToken=token;
    require('./download-feedback.cjs').observeDownload(item,contents,()=>token===downloadToken, file => shell.showItemInFolder(file));
    const dir=getDirectory()
    let stopAccess
    try { stopAccess=directoryAccess.acquire(dir) } catch {}
    if(stopAccess)item.once('done',stopAccess)
    const filename=safeFileName(item.getFilename())
    const target=path.join(dir,filename)
    if(!stopAccess||prefs.ask||fs.existsSync(target)||pendingDownloads.has(target))item.setSaveDialogOptions({defaultPath:target})
    else {pendingDownloads.add(target);item.once("done",()=>pendingDownloads.delete(target));item.setSavePath(target)}
  })
  app.once('will-quit',()=>{changes?.stop();tray?.destroy()})
  return {canScrollCapture:()=>captureAccess.allowed()}
}
module.exports={installPlatform}
