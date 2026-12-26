const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const {EventEmitter} = require('node:events')

function fixture(platform = 'win32') {
  let token = 'fixture-token', saves = 0, fetches = 0
  const handlers = new Map(), page = new EventEmitter()
  const electron = {app:{once(){}},dialog:{showSaveDialog:async()=>{saves++;return {canceled:true}}}}
  const box = {module:{exports:{}}, process:{platform},URL,require: id => id === 'electron' ? electron
    : id.startsWith('./') ? require(path.join(__dirname,'app',id)) : require(id)}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/context-menu.cjs'),'utf8'),box)
  box.module.exports.installContextMenus({webContents:page,isFocused:()=>true},{fetch:()=>{fetches++;throw Error('unexpected fetch')}},
    (name,fn)=>handlers.set(name,fn),()=>token,()=>'/downloads',{home:'https://synca.example'})
  return {invoke:(...args)=>handlers.get('attachment-action')(...args),handlers,page,
    logout:()=>{token=null},counts:()=>({saves,fetches})}
}

test('frontend attachment action reaches native save dialog and removes native business menu', async () => {
  for (const platform of ['darwin','win32']) {
    const h = fixture(platform)
    assert.equal(h.handlers.has('record-menu'),false)
    await h.invoke('saveAs',{url:'/api/media/report.txt',name:'report.txt',kind:'file'})
    assert.deepEqual(h.counts(),{saves:1,fetches:0})
  }
})

test('note paste requires the current trusted menu click, editor focus and an active account', async () => {
  for (const platform of ['darwin','win32']) {
    const h=fixture(platform)
    let api, click, focused=true, pastes=0
    class Element {
      closest(selector){return this.menu && selector.includes('[data-action="paste"]')}
      matches(selector){return focused && selector.includes('.scratch-editor')}
    }
    const target=Object.assign(new Element(),{menu:true})
    const invokes=[]
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/preload.cjs'),'utf8'),{
      Element, setTimeout, window:{addEventListener:(type,fn)=>{if(type==='click')click=fn}},
      document:{activeElement:new Element()}, location:{origin:'https://synca.haerth.cn'},
      process:{platform,argv:[],isMainFrame:true},
      require:()=>({contextBridge:{exposeInMainWorld:(_,value)=>{api=value}},
        ipcRenderer:{invoke:async(...args)=>{invokes.push(args)}}})
    })
    const trusted={isTrusted:true,eventPhase:1,target}
    for(const event of [{...trusted,isTrusted:false},{...trusted,eventPhase:0},{...trusted,target:new Element()}]){
      click(event)
      await assert.rejects(api.pasteIntoNote(),/focused note/)
    }
    focused=false
    click(trusted)
    await assert.rejects(api.pasteIntoNote(),/focused note/)
    focused=true
    click(trusted)
    await api.pasteIntoNote()
    await assert.rejects(api.pasteIntoNote(),/focused note/)
    assert.deepEqual(invokes,[['desktop:paste-into-note']])
    h.page.paste=()=>{pastes++}
    h.page.isFocused=()=>focused
    const paste=h.handlers.get('paste-into-note')
    focused=false
    assert.throws(paste,/Inactive/)
    focused=true
    paste()
    h.logout()
    assert.throws(paste,/Inactive/)
    assert.equal(pastes,1)
  }
})

test('native attachment bridge rejects unexpected action, foreign URL, traversal, missing session and invalid preview', async () => {
  const h = fixture(), asset={url:'/api/media/report.txt',name:'report.txt',kind:'file'}
  assert.throws(()=>h.invoke('delete',asset),/Invalid attachment action/)
  for (const url of ['https://evil.example/api/media/x','/api/media/../private','/api/media/file?secret=1','/api/media/file#x'])
    await assert.rejects(h.invoke('saveAs',{...asset,url}),/Invalid attachment/)
  await assert.rejects(h.invoke('preview',asset),/Invalid attachment/)
  h.logout()
  await assert.rejects(h.invoke('saveAs',asset),/Invalid attachment/)
  assert.deepEqual(h.counts(),{saves:0,fetches:0})
})

test('Mac and Windows reveal saved files without refetch; missing files download to the chosen folder', async () => {
 for(const platform of ['darwin','win32']){
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synca-reveal-'))
  try{
   let token='owner',fetches=0
   const handlers=new Map(),revealed=[],page=new EventEmitter()
   page.isDestroyed=()=>false;page.getURL=()=> 'https://synca.example';page.send=()=>{}
   const electron={app:{once(){},getPath:()=>dir},shell:{showItemInFolder:file=>revealed.push(file)},dialog:{showSaveDialog:async()=>({canceled:false,filePath:path.join(dir,'custom.png')})}}
   const box={module:{exports:{}},process:{platform},URL,Buffer,Blob,AbortSignal,console,require:id=>id==='electron'?electron:id.startsWith('./')?require(path.join(__dirname,'app',id)):require(id)}
   const source=fs.readFileSync(path.join(__dirname,'app/context-menu.cjs'),'utf8')
   vm.runInNewContext(source,box)
   function install(){box.module.exports.installContextMenus({webContents:page,isDestroyed:()=>false},{fetch:async()=>{fetches++;return new Response('image data')}},(name,fn)=>handlers.set(name,fn),()=>token,()=>dir,{home:'https://synca.example'},()=>false)}
   install()
   const asset={url:'/api/media/image.png',name:'image.png',kind:'image'}
   const invoke=action=>handlers.get('attachment-action')(action,asset)
   await invoke('saveAs');assert.equal(fetches,1);assert.equal(revealed.at(-1),path.join(dir,'custom.png'))
   install();await invoke('reveal');assert.equal(fetches,1);assert.equal(revealed.at(-1),path.join(dir,'custom.png'))
   fs.unlinkSync(path.join(dir,'custom.png'));await invoke('reveal');assert.equal(fetches,2);assert.equal(revealed.at(-1),path.join(dir,'image.png'))
   await invoke('reveal');assert.equal(fetches,2)
   token='other-owner';await invoke('reveal');assert.equal(fetches,3);assert.equal(revealed.at(-1),path.join(dir,'image (1).png'))
   const count=revealed.length
   await assert.rejects(handlers.get('attachment-action')('reveal',{...asset,expiresAt:'2000-01-01'}),/unavailable/)
   assert.equal(revealed.length,count)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
 }
})

test('permission recovery keeps downloaded bytes, resumes save and reveals only on success', async () => {
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synca-save-recovery-'))
 try {
  let fetches=0,panels=0,token='owner',cancel=false
  const handlers=new Map(),page=new EventEmitter(),revealed=[],sent=[]
  page.isDestroyed=()=>false;page.getURL=()=> 'https://synca.example';page.send=event=>sent.push(event)
  page.executeJavaScript=async()=> 'zh-Hans'
  const target=path.join(dir,'allowed.png')
  const electron={app:{once(){},getPath:()=>dir},shell:{showItemInFolder:file=>revealed.push(file)},dialog:{showSaveDialog:async(_window,options)=>{
   panels++;assert.match(options.message,/授权/);return cancel?{canceled:true}:{filePath:target}
  }}}
  const actual=require('./app/saved-attachments.cjs')
  const box={module:{exports:{}},process:{platform:'darwin'},URL,Buffer,Blob,AbortSignal,console,require:id=>id==='electron'?electron:
   id==='./saved-attachments.cjs'?{...actual,copyToDownloadDirectory:async()=>{throw Object.assign(Error('sandbox denied'),{code:'EPERM'})}}:
   id.startsWith('./')?require(path.join(__dirname,'app',id)):require(id)}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/context-menu.cjs'),'utf8'),box)
  box.module.exports.installContextMenus({webContents:page,isDestroyed:()=>false},{fetch:async()=>{fetches++;return new Response('original image bytes')}},
   (name,fn)=>handlers.set(name,fn),()=>token,()=>dir,{home:'https://synca.example'},()=>false)
  const asset={url:'/api/media/image.png',name:'image.png',kind:'image'}
  await handlers.get('attachment-action')('save',asset)
  assert.equal(fs.readFileSync(target,'utf8'),'original image bytes')
  assert.equal(fetches,1);assert.equal(panels,1);assert.deepEqual(revealed,[target]);assert.deepEqual(sent,['desktop:download-saved'])
  cancel=true
  await handlers.get('attachment-action')('save',asset)
  assert.equal(revealed.length,1);assert.equal(sent.length,1)
  const tempDirs=fs.readdirSync(dir).filter(name=>name.startsWith('synca-attachments-'))
  for (const root of tempDirs) assert.equal(fs.readdirSync(path.join(dir,root)).length,0)
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
})
