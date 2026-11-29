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

test('old saved customization is ignored and no customization IPC remains', t => {
  const h = harness(t,{stored:{search:'F8',sync:null}})
  assert.equal(h.menu().search,'Meta+KeyF')
  assert.equal(h.press('F8','F8'),false)
  assert.equal(h.press('KeyF','f',{meta:true}),true)
  assert.throws(()=>h.invoke('shortcuts'))
  assert.throws(()=>h.invoke('shortcut-change','search','F8'))
  assert.throws(()=>h.invoke('shortcut-record','app',true))
  assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),{search:'F8',sync:null})
})

for (const platform of ['mac','windows']) test(`${platform}: keyboard and native menu dispatch once, suppress repeat/IME/background`, t => {
  const h = harness(t,{platform})
  const mods = platform === 'mac' ? {meta:true} : {control:true}
  assert.equal(h.press('KeyF','f',mods),true)
  h.shortcuts.menuAction('search',{triggeredByAccelerator:true})
  assert.deepEqual(h.sent,['desktop:search'])
  assert.equal(h.press('KeyF','f',{...mods,isAutoRepeat:true}),true)
  assert.equal(h.press('KeyF','f',{...mods,isComposing:true}),false)
  assert.equal(h.ignoring(),true)
  assert.deepEqual(h.sent,['desktop:search'])
  h.shortcuts.menuAction('sync',{})
  assert.deepEqual(h.sent,['desktop:search','desktop:sync'])
  h.blur()
  assert.equal(h.press('KeyR','r',mods),false)
  h.shortcuts.menuAction('sync',{})
  assert.deepEqual(h.sent,['desktop:search','desktop:sync'])
})

test('clear availability accepts only trusted main-frame booleans and resets on navigation', t => {
  const h = harness(t)
  const press = () => h.press('Backspace','Backspace',{meta:true,shift:true})
  press(); assert.deepEqual(h.sent,[])
  h.ipcMain.emit('desktop:clear-available',{...h.trusted,senderFrame:{url:h.page.getURL()}},true)
  press(); assert.deepEqual(h.sent,[])
  h.ipcMain.emit('desktop:clear-available',h.trusted,'true')
  press(); assert.deepEqual(h.sent,[])
  h.ipcMain.emit('desktop:clear-available',h.trusted,true)
  press(); assert.deepEqual(h.sent,['desktop:clear-completed'])
  h.shortcuts.menuAction('clear-completed',{triggeredByAccelerator:true})
  assert.deepEqual(h.sent,['desktop:clear-completed'])
  h.page.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false,url:h.page.getURL()})
  press(); assert.deepEqual(h.sent,['desktop:clear-completed'])
})

test('screenshot setting still detects conflicts with fixed app keys', t => {
  for (const platform of ['mac','windows']) {
    const h = harness(t,{platform})
    assert.equal(h.shortcuts.captureConflict('CommandOrControl+F'),true)
    assert.equal(h.shortcuts.captureConflict('CommandOrControl+Shift+A'),false)
    assert.equal(h.shortcuts.captureConflict('Alt+Shift+R'),false)
  }
})
