const { app, BrowserWindow, Menu, dialog, session, shell, ipcMain, nativeTheme } = require('electron')
const {readBuildInfo}=require('./build-info.cjs')
const path = require('node:path')
const fs = require('node:fs')
const { variant } = require('./variant.cjs')
const {installLocalUI}=require('./local-ui.cjs')
const {installPlatform}=require('./platform.cjs')
const {installCapture}=require('./capture/main.cjs')
const {installUpdater,squirrelEvent}=require('./updater.cjs')
const {requestInstance}=require('./instance.cjs')
const {installAppShortcuts,shortcutAccelerator}=require('./app-shortcuts.cjs')

const marker = path.join(__dirname, 'preview-build.json')
const hasMarker = fs.existsSync(marker)
const builtMode = hasMarker ? JSON.parse(fs.readFileSync(marker, 'utf8')).mode : 'production'
if (hasMarker && !['preview', 'local-preview', 'mas-preflight', 'mas-testflight', 'mas-production'].includes(builtMode)) throw Error('Invalid preview marker')
const distributionFile=path.join(__dirname,'distribution.json')
const distribution=require('./windows-distribution.cjs').distribution(process.platform,process.windowsStore,fs.existsSync(distributionFile)?JSON.parse(fs.readFileSync(distributionFile,'utf8')):null)
let diagnosticConfig;
try { diagnosticConfig=JSON.parse(fs.readFileSync(path.join(__dirname,'diagnostics-config.json'),'utf8')); } catch {}
const modeCfg=variant(builtMode)
const baseCfg = {...modeCfg,store:distribution.store,profile:modeCfg.profile??distribution.profile}
const cfg = baseCfg.local ? Object.freeze({...baseCfg, readAdmission() {
  const secureFile = path.join(app.getPath('userData'), 'launch-admission')
  const fd = fs.openSync(secureFile, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const st = fs.fstatSync(fd)
    if (!st.isFile() || (st.mode & 0o777) !== 0o600 || st.uid !== process.getuid() || st.size > 128)
      throw Error('Invalid local launch admission file')
    const key = fs.readFileSync(fd, 'utf8').trim()
    if (!/^[A-Za-z0-9_-]{32,96}$/.test(key)) throw Error('Invalid local launch admission')
    return key
  } finally { fs.closeSync(fd) }
}}) : baseCfg
const home = cfg.home
if (cfg.profile) {
  const smoke = /^[a-f0-9]{32}$/.test(process.env.SYNCA_PREVIEW_SMOKE_RUN || '') ? process.env.SYNCA_PREVIEW_SMOKE_RUN : ''
  const folder = path.join(app.getPath('appData'), cfg.profile + (smoke ? '-smoke-' + smoke : ''))
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(folder).isDirectory() || fs.realpathSync(folder) !== path.join(fs.realpathSync(app.getPath('appData')), path.basename(folder)))
    throw Error('Desktop profile is not an independent real directory')
  app.setPath('userData', folder)
  app.setPath('sessionData', folder)
}
require('./diagnostics.cjs').installDiagnostics(app,diagnosticConfig,builtMode);
const apple = 'https://appleid.apple.com'
let quitting = false
app.on('before-quit',()=>{quitting=true})
const preferences = { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false }
let mainWindow, opening, capture, shortcuts
async function openWorkspace(){
  if(mainWindow)return restore()
  if(!opening)opening=(async()=>{
    if(cfg.gate&&!await require('./tf-gate.cjs').ensureGate(session.defaultSession,home,require('electron')))return
    if(!quitting)createWindow()
  })().finally(()=>{opening=undefined})
  return await opening
}

function origin(url) {
  return URL.canParse(url) ? new URL(url).origin : ''
}

function restore(){
  if(mainWindow?.isMinimized())mainWindow.restore()
  mainWindow?.show();mainWindow?.focus()
}
function showSettings(){restore();mainWindow?.webContents.send('desktop:settings')}
function createWindow() {
  const identity = readBuildInfo(process.resourcesPath, app.getVersion())
  const window = new BrowserWindow({ title: cfg.name, width: 1040, height: 760,
    ...(process.platform === 'darwin' && {titleBarStyle:'hiddenInset', trafficLightPosition:{x:16,y:14}}),
    ...(process.platform === 'win32' && {titleBarStyle:'hidden', titleBarOverlay:{color:'#00000000',symbolColor:nativeTheme.shouldUseDarkColors?'#eeecf2':'#29272d',height:36}}),
    minWidth: 640, minHeight: 500, autoHideMenuBar: true, webPreferences: {...preferences, preload:path.join(__dirname,"preload.cjs"), additionalArguments: ['--synca-version='+identity.version, '--synca-build='+identity.build, ...(cfg.store?['--synca-store']:[]), ...(cfg.offline ? ['--synca-mas-preflight'] : cfg.local ? ['--synca-local-preview'] : cfg.isolated ? ['--synca-internal-preview'] : [])]} })
  // BrowserWindow minimum dimensions include the native Windows frame.
  if (process.platform === 'win32') {
    const [width, height] = window.getSize()
    const [contentWidth, contentHeight] = window.getContentSize()
    window.setMinimumSize(640 + Math.max(0, width - contentWidth), 500 + Math.max(0, height - contentHeight))
    const appearance = (event, dark) => {
      if (typeof dark !== 'boolean' || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith(home+'/')) return
      window.setTitleBarOverlay({symbolColor:dark?'#eeecf2':'#29272d'})
    }
    ipcMain.on('desktop:window-appearance', appearance)
    window.on('closed',()=>ipcMain.removeListener('desktop:window-appearance',appearance))
  }
  mainWindow = window
  const page = window.webContents
  page.on('will-navigate', (event, url) => {
    if (![home+'/',home+'/ai'].includes(url)) event.preventDefault()
  })
  page.on('will-redirect', (event, url) => {
    if (![home+'/',home+'/ai'].includes(url)) event.preventDefault()
  })
  page.setWindowOpenHandler(({url}) => {
    if (cfg.isolated) return { action: 'deny' }
    if (origin(page.getURL()) !== home) return { action: 'deny' }
    if (origin(url) === apple || url === 'about:blank') {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 560, height: 700, titleBarStyle: 'default', webPreferences: preferences } }
    }
    if (/^https:\/\//.test(url)) shell.openExternal(url).catch(console.error)
    return { action: 'deny' }
  })
  page.on('did-create-window', popup => {
    const guard = (event, url) => {
      if (![home, apple, 'https://account.apple.com'].includes(origin(url))) event.preventDefault()
    }
    popup.webContents.on('will-navigate', guard)
    popup.webContents.on('will-redirect', guard)
    popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
  page.on('will-prevent-unload', event => {
    const discard = dialog.showMessageBoxSync(window, { type: 'question', message: '放弃尚未保存的编辑？',
      buttons: ['继续编辑', '放弃编辑'], defaultId: 0, cancelId: 0 })
    if (discard === 1) event.preventDefault()
    else quitting=false
  })
  window.on('close', event => { if(!quitting){event.preventDefault();window.hide()} })
  const platform=installPlatform(window,session.defaultSession,restore,showSettings,cfg)
  installUpdater(window,cfg,identity.version,()=>{quitting=true})
  capture=installCapture(window,cfg,{
    canScrollCapture: platform.canScrollCapture,
    appShortcutConflict: shortcuts.captureConflict,
    consumeShortcut: shortcuts.consumeCaptureShortcut,
  })
  shortcuts.attach(window)
  window.on('closed', () => { mainWindow = undefined })
  void window.loadURL(home).catch(() => {})
}

if (squirrelEvent(app,cfg) || !requestInstance(process,builtMode,()=>app.requestSingleInstanceLock())) app.quit()
else {
  app.on('second-instance', () => {
    if (app.isReady()) void openWorkspace()
  })
  app.whenReady().then(() => {
    installLocalUI(session.defaultSession,cfg)
    if (cfg.isolated) session.defaultSession.webRequest.onBeforeRequest((details, done) =>
      done({ cancel: !cfg.allows(details.url) && !/^(?:data|blob|devtools):/.test(details.url) }))
    app.setAppUserModelId(process.platform==='win32' && !cfg.store && require('./update-policy.cjs').isSquirrelInstalled(process.execPath,process.env.LOCALAPPDATA) ? 'com.squirrel.Synca.Synca Electron' : cfg.bundleId)
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    const platform = process.platform === 'darwin' ? 'mac' : 'windows'
    const zh = app.getLocale().startsWith('zh')
    shortcuts = installAppShortcuts({ ipcMain, home, platform, showSettings,
      file: path.join(app.getPath('userData'), 'app-shortcuts.json'),
      getRegisteredCaptureShortcut: () => capture?.registeredShortcut,
      prepareCaptureReset: equivalent => capture?.prepareShortcutReset(equivalent),
      setClearEnabled: enabled => {
        const item = Menu.getApplicationMenu()?.getMenuItemById('clear-completed')
        if (item) item.enabled = enabled
      },
      prepareMenu: (config, clearAvailable) => {
        const command = (id, label, enabled = true) => ({
          id, label, enabled, accelerator: shortcutAccelerator(config[id], platform), registerAccelerator: false,
          click: (_item, _window, event) => shortcuts.menuAction(id, event),
        })
        const clear = command('clear-completed', zh ? '清除已完成…' : 'Clear Completed…', clearAvailable)
        const menu = Menu.buildFromTemplate([
          { label:platform === 'mac' ? cfg.name : 'File', submenu:[
            ...(platform === 'mac' ? [{role:'about'},{type:'separator'}] : []),
            {label:zh ? '截图' : 'Capture Screen',click:()=>void capture?.start()},
            command('settings', zh ? '设置…' : 'Settings…'),
            ...(platform === 'mac' ? [{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'}] : [clear,{type:'separator'},{role:'close'}]),
            {type:'separator'},{role:'quit'}]},
          ...(platform === 'mac' ? [{label:'File',submenu:[{role:'close'},{type:'separator'},clear]}] : []),
          {role:'editMenu'},
          {label:'View',submenu:[command('search', zh ? '搜索…' : 'Search…'),command('sync', zh ? '同步' : 'Sync'),
            {role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
          {role:'windowMenu'},
        ])
        return () => Menu.setApplicationMenu(menu)
      },
    })
    void openWorkspace()
    // A native capture save panel can activate Synca without a request to show the workspace.
    app.on('activate', () => { if (!capture?.active) void openWorkspace() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
