const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm')
const {EventEmitter}=require('node:events')
function boot(root, selected, grants, invalid=false){
 const handlers=new Map(),app=new EventEmitter(),page=new EventEmitter(),window=new EventEmitter(),session=new EventEmitter()
 let services,getDirectory,panels=0
 Object.assign(app,{getPath:name=>name==='downloads'?path.join(root,'old'):root,getLocale:()=> 'en',setBadgeCount(){},startAccessingSecurityScopedResource:bookmark=>{
  assert.equal(bookmark,'folder-grant');if(invalid)throw Error('revoked');grants.starts++;return()=>grants.stops++
 }})
 const frame={url:'https://synca.example/'};Object.assign(page,{mainFrame:frame})
 Object.assign(window,{webContents:page,isVisible:()=>true,isDestroyed:()=>false})
 const ipcMain=new EventEmitter();ipcMain.handle=(key,handler)=>handlers.set(key,handler)
 const electron={app,ipcMain,powerMonitor:new EventEmitter(),pushNotifications:{},dialog:{showOpenDialog:async(_window,options)=>{
  panels++;assert.equal(options.securityScopedBookmarks,true);assert.ok(options.properties.includes('openDirectory'))
  return selected ? {filePaths:[selected],bookmarks:['folder-grant']} : {canceled:true,filePaths:[]}
 }}}
 const box={module:{exports:{}},__dirname:path.join(__dirname,'app'),process:{platform:'darwin'},console,setInterval,clearInterval,require:id=>id==='electron'?electron:
  id==='./context-menu.cjs'?{installContextMenus:(w,s,h,t,d,c,a,service)=>{services=service;getDirectory=d}}:
  id==='./image-cache.cjs'?{createImageCache:()=>({prune:async()=>{},reset(){}})}:
  id.startsWith('./')?require(path.join(__dirname,'app',id)):require(id)}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/platform.cjs'),'utf8'),box)
 box.module.exports.installPlatform(window,session,()=>{},()=>{},{home:'https://synca.example'})
 return {services,getDirectory,panels:()=>panels,close:()=>app.emit('will-quit'),
  preferences:()=>handlers.get('desktop:preferences')({sender:page,senderFrame:frame}),
  choose:()=>handlers.get('desktop:directory')({sender:page,senderFrame:frame})}
}
test('settings selection and recovery both persist path and grant across platform restart without extra panels',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-directory-platform-')),selected=path.join(root,'chosen'),grants={starts:0,stops:0}
 fs.mkdirSync(selected)
 let runtime
 try{
  runtime=boot(root,selected,grants);await runtime.choose();assert.equal(runtime.panels(),1)
  assert.equal(runtime.preferences().directory,selected);assert.equal('bookmark' in runtime.preferences(),false)
  runtime.close();runtime=boot(root,null,grants)
  assert.equal(runtime.getDirectory(),selected)
  await runtime.services.directoryAccess.withAccess(runtime.getDirectory(),()=>fs.promises.writeFile(path.join(selected,'after-restart.png'),'image'))
  assert.equal(runtime.panels(),0);assert.equal(grants.starts,1);assert.equal(grants.stops,1)
  runtime.close();runtime=boot(root,selected,grants,true)
  await assert.rejects(runtime.services.directoryAccess.withAccess(selected,()=>assert.fail('revoked grant must not write')),{code:'EACCES'})
  await runtime.services.chooseDirectory('Allow access');assert.equal(runtime.panels(),1)
  runtime.close();runtime=boot(root,null,grants)
  assert.equal((await runtime.services.chooseDirectory()).canceled,true)
  assert.equal(runtime.getDirectory(),selected)
 }finally{runtime?.close();fs.rmSync(root,{recursive:true,force:true})}
})
