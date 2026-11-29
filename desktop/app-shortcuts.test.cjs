const assert = require('node:assert/strict')
const test = require('node:test')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('../web/node_modules/typescript')
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'synca-shortcut-policy-test-'))
test.after(() => fs.rmSync(stage, { recursive: true, force: true }))
const core = fs.readFileSync(path.join(__dirname, '../web/src/utils/appShortcuts.ts'), 'utf8')
fs.writeFileSync(path.join(stage, 'app-shortcuts-policy.cjs'), ts.transpileModule(core, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)
fs.copyFileSync(path.join(__dirname, 'app/app-shortcuts.cjs'), path.join(stage, 'app-shortcuts.cjs'))
const { installAppShortcuts } = require(path.join(stage, 'app-shortcuts.cjs'))

function harness(t, options = {}) {
  const directory = options.directory ?? fs.mkdtempSync(path.join(os.tmpdir(), 'synca-shortcuts-test-'))
  if (!options.directory) t.after(() => fs.rmSync(directory,{recursive:true,force:true}))
  const file = options.missingParent ? path.join(directory,'missing','shortcuts.json') : path.join(directory,'shortcuts.json')
  if (options.stored) fs.writeFileSync(file,JSON.stringify(options.stored))
  const home = 'https://synca.example'
  const page = Object.assign(new EventEmitter(), {
    getURL: () => home+'/',
    mainFrame:{url: home+'/'},
    send: name => sent.push(name),
    isDestroyed: () => false,
    setIgnoreMenuShortcuts: ignore => { ignoring = ignore },
  })
  const window = Object.assign(new EventEmitter(), { webContents:page, isVisible:()=>true, isFocused:()=>focused })
  const sent = []
  let focused = true, ignoring = false, menu
  const handlers = new Map()
  const ipcMain = Object.assign(new EventEmitter(), { handle:(name,handler)=>handlers.set(name,handler), removeHandler:name=>handlers.delete(name) })
  const shortcuts = installAppShortcuts({ ipcMain, home, platform:options.platform ?? 'mac', file,
    getRegisteredCaptureShortcut: () => options.getRegisteredCaptureShortcut?.() ?? options.capture,
    prepareMenu: config => () => { menu = config },
  })
  options.installCapture?.(window, ipcMain, home)
  shortcuts.attach(window)
  const trusted = {sender:page,senderFrame:page.mainFrame}
  return { shortcuts, file, page, sent, trusted, ipcMain, menu:()=>menu, ignoring:()=>ignoring,
    invoke: (channel, ...args) => handlers.get('desktop:'+channel)(trusted,...args),
    invokeFrom: (channel, event, ...args) => handlers.get('desktop:'+channel)(event,...args),
    blur:()=>{focused=false;window.emit('blur')},
    close:()=>window.emit('closed'),
    press: (code,key,flags={}) => {
      let blocked=false
      page.emit('before-input-event',{preventDefault:()=>{blocked=true}},{type:'keyDown',code,key,...flags})
      return blocked
    },
  }
}

test('main rejects subframes, foreign origins, invalid changes and malformed recording requests', t => {
  const h = harness(t)
  assert.throws(()=>h.invokeFrom('shortcuts',{...h.trusted,senderFrame:{url:h.page.getURL()}}))
  h.page.mainFrame.url = 'https://other.example/'
  assert.throws(()=>h.invoke('shortcuts'))
  h.page.mainFrame.url = h.page.getURL()
  assert.deepEqual(h.invoke('shortcut-change','search','Meta+KeyW'),{error:'system'})
  assert.deepEqual(h.invoke('shortcut-change','search','+F9'),{error:'unsupported'})
  assert.deepEqual(h.invoke('shortcut-change','sync','Meta+KeyF'),{error:'duplicate'})
  assert.deepEqual(h.invoke('shortcut-change','__proto__','F8'),{error:'unsupported'})
  assert.throws(()=>h.invoke('shortcut-record','yes'))
})

test('accepted changes persist and menu and before-input share the current bindings', t => {
  const h = harness(t)
  assert.equal(h.menu().search,'Meta+KeyF')
  assert.equal(h.press('KeyF','f',{meta:true}),true)
  h.shortcuts.menuAction('search',{triggeredByAccelerator:true})
  assert.deepEqual(h.sent,['desktop:search'])
  assert.equal(h.invoke('shortcut-change','search','Alt+Shift+KeyS').config.search,'Alt+Shift+KeyS')
  assert.equal(h.menu().search,'Alt+Shift+KeyS')
  assert.equal(h.press('KeyF','f',{meta:true}),false)
  assert.equal(h.press('KeyS','Í',{alt:true,shift:true}),true)
  assert.deepEqual(h.sent,['desktop:search','desktop:search'])
  const reopened = harness(t,{stored:JSON.parse(fs.readFileSync(h.file,'utf8'))})
  assert.equal(reopened.invoke('shortcuts').search,'Alt+Shift+KeyS')
  assert.equal(reopened.invoke('shortcut-change',null,null).config.search,'Meta+KeyF')
})

test('failed persistence preserves previous menu, binding and renderer config', t => {
  const h = harness(t,{missingParent:true})
  assert.deepEqual(h.invoke('shortcut-change','search','F8'),{error:'save'})
  assert.equal(h.invoke('shortcuts').search,'Meta+KeyF')
  assert.equal(h.menu().search,'Meta+KeyF')
})

test('recording suppresses menu and native key dispatch until ended, including focus loss', t => {
  const h = harness(t)
  h.invoke('shortcut-record','app',true)
  assert.equal(h.shortcuts.recording,true)
  assert.equal(h.ignoring(),true)
  assert.equal(h.press('KeyR','r',{meta:true}),false)
  h.shortcuts.menuAction('settings',{})
  assert.deepEqual(h.sent,[])
  h.invoke('shortcut-record','app',false)
  assert.equal(h.ignoring(),false)
  assert.equal(h.press('KeyR','r',{meta:true,isComposing:true}),false)
  assert.equal(h.ignoring(),true,'native menu should also leave composing input alone')
  assert.equal(h.press('KeyR','r',{meta:true,isAutoRepeat:true}),true)
  assert.equal(h.ignoring(),false)
  assert.equal(h.press('KeyR','r',{meta:true}),true)
  assert.deepEqual(h.sent,['desktop:sync'])
  h.invoke('shortcut-record','app',true)
  h.blur()
  assert.equal(h.shortcuts.recording,false)
  assert.equal(h.ignoring(),false)
  assert.equal(h.press('KeyR','r',{meta:true}),false)
})

test('clear availability gates dispatch and resets when the workspace document changes', t => {
  const h = harness(t)
  const clear = () => h.press('Backspace','Backspace',{meta:true,shift:true})
  assert.equal(clear(),true)
  assert.deepEqual(h.sent,[])
  h.ipcMain.emit('desktop:clear-available',h.trusted,true)
  assert.equal(clear(),true)
  h.shortcuts.menuAction('clear-completed',{triggeredByAccelerator:true})
  assert.deepEqual(h.sent,['desktop:clear-completed'])
  h.invoke('shortcut-record','app',true)
  h.page.emit('did-start-navigation',{url:'https://synca.example/ai',isMainFrame:true,isSameDocument:true})
  assert.equal(h.shortcuts.recording,false)
  assert.equal(clear(),true)
  assert.deepEqual(h.sent,['desktop:clear-completed'])
})

test('screenshot focus suspends app commands and cannot be released by stale app-recorder cleanup', t => {
  const h = harness(t,{platform:'windows'})
  h.invoke('shortcut-change','search','Alt+Shift+KeyR')
  assert.equal(h.press('KeyR','R',{alt:true,shift:true}),true)
  h.invoke('shortcut-record','capture',true)
  assert.throws(() => h.invoke('shortcut-record','app',true))
  h.invoke('shortcut-record','app',false)
  assert.equal(h.ignoring(),true)
  assert.equal(h.press('KeyR','R',{alt:true,shift:true}),false)
  assert.deepEqual(h.sent,['desktop:search'])
  h.invoke('shortcut-record','capture',false)
  assert.equal(h.ignoring(),false)
  assert.equal(h.press('KeyR','R',{alt:true,shift:true}),true)
});

test('an assigned screenshot shortcut is rejected from app settings and reported when OS consumes it', t => {
  const h = harness(t,{capture:'Shift+Alt+R',platform:'windows'})
  assert.deepEqual(h.invoke('shortcut-change','search','Alt+Shift+KeyR'),{error:'capture'})
  assert.equal(h.invoke('shortcuts').search,'Control+KeyF')
  assert.equal(h.shortcuts.consumeCaptureShortcut(),false)
  h.invoke('shortcut-record','app',true)
  assert.equal(h.shortcuts.consumeCaptureShortcut(),true)
  assert.deepEqual(h.sent,['desktop:shortcut-capture-conflict'])
  h.invoke('shortcut-record','app',false)
  h.invoke('shortcut-record','capture',true)
  assert.equal(h.shortcuts.consumeCaptureShortcut(),true)
  assert.deepEqual(h.sent,['desktop:shortcut-capture-conflict'])
});

test('screenshot conflict lookup recognizes Electron modifiers and keeps commands platform-specific', t => {
  const mac = harness(t,{platform:'mac'})
  const windows = harness(t,{platform:'windows'})
  for (const h of [mac,windows]) {
    assert.equal(h.shortcuts.captureConflict('CommandOrControl+F'),true)
    assert.equal(h.shortcuts.captureConflict('Alt+Shift+R'),false)
    assert.equal(h.invoke('shortcut-change','search','Alt+Shift+KeyR').config.search,'Alt+Shift+KeyR')
    assert.equal(h.shortcuts.captureConflict('Shift+Alt+R'),true)
    assert.equal(h.shortcuts.captureConflict('CommandOrControl+F'),false)
  }
});

test('a legacy screenshot binding stays in use and the conflicting app default becomes unassigned', t => {
  for (const platform of ['mac','windows']) {
    const h = harness(t,{capture:'CommandOrControl+F',platform})
    const primary = platform === 'mac' ? {meta:true} : {control:true}
    assert.equal(h.invoke('shortcuts').search,null)
    assert.equal(h.menu().search,null)
    assert.equal(JSON.parse(fs.readFileSync(h.file,'utf8')).search,null)
    assert.equal(h.press('KeyF','f',primary),false)
    assert.deepEqual(h.sent,[])
    assert.deepEqual(h.invoke('shortcut-change',null,null),{error:'capture'})
  }
})

test('a failed legacy capture registration preserves app Search until capture can register on the next launch', t => {
  const vm = require('node:vm')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'synca-shortcut-retry-test-'))
  t.after(() => fs.rmSync(directory,{recursive:true,force:true}))
  const captureFile = path.join(directory,'capture-preferences.json')
  const preference = {shortcut:'CommandOrControl+F'}
  fs.writeFileSync(captureFile,JSON.stringify(preference))
  const captureRoot = path.join(__dirname,'app/capture')
  const captureMain = fs.readFileSync(path.join(captureRoot,'main.cjs'),'utf8')

  function launch(registrationSucceeds) {
    const app = Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=>'en'})
    const registered = new Set()
    const globalShortcut = {
      register(value) {
        if (!registrationSucceeds) return false
        registered.add(value)
        return true
      },
      unregister:value=>registered.delete(value),
    }
    let capture
    const h = harness(t,{
      directory, platform:'windows',
      getRegisteredCaptureShortcut:()=>capture.registeredShortcut,
      installCapture(window, ipcMain, home) {
        const box = {module:{exports:{}},__dirname:captureRoot,URL,require:id=>
          id === 'electron' ? {app,ipcMain,globalShortcut} :
            id.startsWith('./') ? require(path.join(captureRoot,id)) : require(id)}
        vm.runInNewContext(captureMain,box)
        capture = box.module.exports.installCapture(window,{home})
      },
    })
    return {...h,registered}
  }

  const failed = launch(false)
  assert.equal(failed.invoke('capture-settings').shortcut,preference.shortcut)
  assert.equal(failed.invoke('capture-settings').error,true)
  assert.deepEqual([...failed.registered],[])
  assert.equal(failed.invoke('shortcuts').search,'Control+KeyF')
  assert.equal(failed.menu().search,'Control+KeyF')
  assert.equal(fs.existsSync(failed.file),false)
  assert.equal(failed.press('KeyF','f',{control:true}),true)
  assert.deepEqual(failed.sent,['desktop:search'])
  assert.equal(failed.invoke('shortcut-change',null,null).config.search,'Control+KeyF')
  assert.deepEqual(JSON.parse(fs.readFileSync(captureFile,'utf8')),preference)
  failed.close()

  const reopened = launch(true)
  assert.equal(reopened.invoke('capture-settings').error,false)
  assert.deepEqual([...reopened.registered],[preference.shortcut])
  assert.equal(reopened.invoke('shortcuts').search,null)
  assert.equal(reopened.menu().search,null)
  assert.equal(JSON.parse(fs.readFileSync(reopened.file,'utf8')).search,null)
  assert.equal(reopened.press('KeyF','f',{control:true}),false)
  assert.deepEqual(reopened.sent,[])
  assert.deepEqual(reopened.invoke('shortcut-change',null,null),{error:'capture'})
  assert.deepEqual(JSON.parse(fs.readFileSync(captureFile,'utf8')),preference)
  reopened.close()
})
