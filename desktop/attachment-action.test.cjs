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
  box.module.exports.installContextMenus({webContents:page},{fetch:()=>{fetches++;throw Error('unexpected fetch')}},
    (name,fn)=>handlers.set(name,fn),()=>token,()=>'/downloads',{home:'https://synca.example'})
  return {invoke:(...args)=>handlers.get('attachment-action')(...args),handlers,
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
