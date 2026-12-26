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
fs.copyFileSync(path.join(__dirname,'app/shortcut-preferences.cjs'),path.join(stage,'shortcut-preferences.cjs'))
const { installAppShortcuts } = require(path.join(stage, 'app-shortcuts.cjs'))

function harness(t, options = {}) {
  const directory = options.directory ?? fs.mkdtempSync(path.join(os.tmpdir(), 'synca-shortcuts-test-'))
  if (!options.directory) t.after(() => fs.rmSync(directory,{recursive:true,force:true}))
  const file = options.missingParent ? path.join(directory,'missing','shortcuts.json') : path.join(directory,'shortcuts.json')
  if (options.stored) fs.writeFileSync(file,JSON.stringify(options.stored))
  const home = 'https://synca.example'
  const page = Object.assign(new EventEmitter(), {
    getURL: () => home+'/',
    isLoadingMainFrame: () => true,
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
  let capture
  const shortcuts = installAppShortcuts({ ipcMain, home, platform:options.platform ?? 'mac', file,
    getRegisteredCaptureShortcut: () => options.getRegisteredCaptureShortcut?.() ?? options.capture,
    prepareCaptureReset: equivalent => capture?.prepareShortcutReset(equivalent),
    prepareMenu: config => () => { menu = config },
  })
  capture=options.installCapture?.(window, ipcMain, home,shortcuts,directory)
  shortcuts.attach(window)
  const trusted = {sender:page,senderFrame:page.mainFrame}
  return { shortcuts,capture, file, page, sent, trusted, ipcMain, menu:()=>menu, ignoring:()=>ignoring,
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
  assert.deepEqual(h.sent,['desktop:shortcut-capture-conflict','desktop:shortcut-capture-current'])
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

test('loading saved bindings never silently clears a conflicting app shortcut', t => {
  const stored = {search:'Meta+KeyF',sync:'Meta+KeyR',settings:'Meta+Comma','clear-completed':'Shift+Meta+Backspace'}
  const h = harness(t,{stored,capture:'CommandOrControl+F'})
  assert.deepEqual(h.invoke('shortcuts'),stored)
  assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),stored)
  assert.deepEqual(h.invoke('shortcut-change',null,null),{error:'capture'})
})

for (const platform of ['mac','windows']) test(`${platform}: all app actions can be changed, persist, and reset without cross-action changes`, t => {
  const h=harness(t,{platform}); const initial=h.invoke('shortcuts');
  for (const [action,chord] of [['search','F8'],['sync','F9'],['settings','Alt+Shift+KeyS'],['clear-completed','Alt+Shift+KeyC']]) {
    assert.equal(h.invoke('shortcut-change',action,chord).config[action],chord)
    assert.equal(h.menu()[action],chord)
  }
  const saved=JSON.parse(fs.readFileSync(h.file));
  const restarted=harness(t,{platform,stored:saved});
  assert.deepEqual(restarted.invoke('shortcuts'),saved)
  assert.deepEqual(restarted.invoke('shortcut-change',null,null).config,initial)
})

function combinedHarness(t,options={}){
 const registrations=new Map(),blocked=new Set();let captureFile;
 const h=harness(t,{platform:options.platform??'mac',stored:options.stored,installCapture:(window,ipcMain,home,shortcuts,directory)=>{
  captureFile=path.join(directory,'capture-preferences.json');
  fs.writeFileSync(captureFile,JSON.stringify({shortcut:options.capture??'Control+Shift+P',saveDirectory:directory}));
  const root=path.join(__dirname,'app/capture');
  const app=Object.assign(new EventEmitter(),{getPath:()=>directory,getLocale:()=> 'en'});
  const globalShortcut={register:(value,callback)=>{if(blocked.has(value)||registrations.has(value))return false;registrations.set(value,callback);return true;},unregister:value=>registrations.delete(value)};
  const box={module:{exports:{}},__dirname:root,URL,process:{platform:options.platform==='windows'?'win32':'darwin'},require:id=>id==='electron'?{app,ipcMain,globalShortcut}:id.startsWith('./')?require(path.join(root,id)):require(id)};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),box);
  return box.module.exports.installCapture(window,{home},{appShortcutConflict:shortcuts.captureConflict});
 }});
 return{...h,registrations,blocked,captureFile};
}
for(const platform of ['mac','windows'])test(`${platform}: one reset restores app and capture defaults and preserves other capture preferences`,t=>{
 const h=combinedHarness(t,{platform});
 h.invoke('shortcut-change','search','F8');const other=JSON.parse(fs.readFileSync(h.captureFile)).saveDirectory;
 const result=h.invoke('shortcuts-reset');
 assert.equal(result.config.search,platform==='mac'?'Meta+KeyF':'Control+KeyF');
 assert.equal(result.capture.shortcut,platform==='mac'?'Alt+Q':'CommandOrControl+Shift+A');assert.equal(result.capture.error,false);
 assert.equal(h.menu().search,result.config.search);assert.equal(h.capture.registeredShortcut,result.capture.shortcut);
 assert.deepEqual([...h.registrations.keys()],[result.capture.shortcut]);
 assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),result.config);
 assert.deepEqual(JSON.parse(fs.readFileSync(h.captureFile)),{shortcut:result.capture.shortcut,saveDirectory:other});
 assert.throws(()=>h.invokeFrom('shortcuts-reset',{...h.trusted,senderFrame:{url:h.page.getURL()}}));
});
test('combined reset resolves both directions of cross-category conflict',t=>{
 const stored={search:'F8',sync:'Alt+KeyQ',settings:'Meta+Comma','clear-completed':'Shift+Meta+Backspace'};
 const h=combinedHarness(t,{stored,capture:'CommandOrControl+F'});
 const result=h.invoke('shortcuts-reset');
 assert.equal(result.config.search,'Meta+KeyF');assert.equal(result.config.sync,'Meta+KeyR');
 assert.equal(result.capture.shortcut,'Alt+Q');assert.deepEqual([...h.registrations.keys()],['Alt+Q']);
});
test('blocked default capture leaves app/capture settings and registrations unchanged',t=>{
 const h=combinedHarness(t);h.invoke('shortcut-change','search','F8');h.blocked.add('Alt+Q');
 const appBefore=fs.readFileSync(h.file,'utf8'),captureBefore=fs.readFileSync(h.captureFile,'utf8');
 assert.deepEqual(h.invoke('shortcuts-reset'),{error:'capture'});
 assert.equal(h.invoke('shortcuts').search,'F8');assert.equal(h.menu().search,'F8');
 assert.equal(fs.readFileSync(h.file,'utf8'),appBefore);assert.equal(fs.readFileSync(h.captureFile,'utf8'),captureBefore);
 assert.deepEqual([...h.registrations.keys()],['Control+Shift+P']);
});
for(const failure of ['app-write','capture-write','app-rename','capture-rename'])test(`combined reset rolls back both settings on ${failure}`,t=>{
 const h=combinedHarness(t);h.invoke('shortcut-change','search','F8');
 const appBefore=fs.readFileSync(h.file,'utf8'),captureBefore=fs.readFileSync(h.captureFile,'utf8');
 const method=failure.endsWith('-rename')?'renameSync':'writeFileSync',original=fs[method];
 t.mock.method(fs,method,(...args)=>{
  const failing=failure.endsWith('-rename')?args[1]===(failure==='app-rename'?h.file:h.captureFile):String(args[0]).startsWith((failure==='app-write'?h.file:h.captureFile)+'.');
  if(failing)throw Object.assign(Error('Injected preference failure'),{code:'EACCES'});
  return original(...args);
 });
 assert.deepEqual(h.invoke('shortcuts-reset'),{error:'save'});
 assert.equal(h.invoke('shortcuts').search,'F8');assert.equal(h.menu().search,'F8');
 assert.equal(fs.readFileSync(h.file,'utf8'),appBefore);assert.equal(fs.readFileSync(h.captureFile,'utf8'),captureBefore);
 assert.deepEqual([...h.registrations.keys()],['Control+Shift+P']);
 assert.equal(h.capture.registeredShortcut,'Control+Shift+P');
 assert.deepEqual(fs.readdirSync(path.dirname(h.file)).sort(),['capture-preferences.json','shortcuts.json']);
});

test('combined reset reuses an already registered default and preserves a missing app file on failure',t=>{
 const same=combinedHarness(t,{capture:'Alt+Q'});
 assert.equal(same.invoke('shortcuts-reset').capture.shortcut,'Alt+Q');
 assert.deepEqual([...same.registrations.keys()],['Alt+Q']);
 const h=combinedHarness(t);assert.equal(fs.existsSync(h.file),false);
 const original=fs.renameSync;
 t.mock.method(fs,'renameSync',(...args)=>{if(args[1]===h.captureFile)throw Error('Injected failure');return original(...args)});
 assert.deepEqual(h.invoke('shortcuts-reset'),{error:'save'});
 assert.equal(fs.existsSync(h.file),false);
 assert.equal(h.invoke('shortcuts').search,'Meta+KeyF');
 assert.deepEqual([...h.registrations.keys()],['Control+Shift+P']);
});

test('Windows reset reuses the existing Control alias of its CommandOrControl default',t=>{
 const h=combinedHarness(t,{platform:'windows',capture:'Control+Shift+A'});
 h.blocked.add('CommandOrControl+Shift+A'); // The same physical key is already owned.
 const result=h.invoke('shortcuts-reset');
 assert.equal(result.capture?.shortcut,'CommandOrControl+Shift+A');
 assert.equal(h.registrations.size,1);
 assert.equal(h.capture.registeredShortcut,'CommandOrControl+Shift+A');
});

test('trusted preload resetShortcuts uses only the coordinated native reset IPC',async()=>{
 let exposed;const invoked=[];
 require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'app/preload.cjs'),'utf8'),{
  window:{addEventListener(){}},
  require:()=>({contextBridge:{exposeInMainWorld:(_name,value)=>{exposed=value}},ipcRenderer:{invoke:async(...args)=>{invoked.push(args);return{error:'capture'}}}}),
  process:{argv:[],platform:'darwin',isMainFrame:true},location:{origin:'https://synca.haerth.cn'},
 });
 assert.deepEqual(await exposed.resetShortcuts(),{error:'capture'});
 assert.deepEqual(invoked,[['desktop:shortcuts-reset']]);
});
