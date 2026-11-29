const {test}=require('node:test'),assert=require('node:assert/strict');
const {distribution}=require('./app/windows-distribution.cjs');
const {validateRelease}=require('./app/update-policy.cjs');
const {verifiedFeed}=require('./app/verified-feed.cjs');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const data=Buffer.from('verified package');
const release={version:'1.2.2',feed:'https://synca.haerth.cn/downloads/windows/x64/',url:'https://synca.haerth.cn/downloads/windows/x64/Synca-1.2.2-x64-Setup.exe',bytes:10,sha256:'a'.repeat(64),package:{name:'Synca-1.2.2-full.nupkg',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),sha1:createHash('sha1').update(data).digest('hex')}};
test('Store marker and native Store identity independently disable website updates',()=>{
 for(const [runtime,marker] of [[true,null],[false,{channel:'store'}],[true,{channel:'website'}]])assert.equal(distribution('win32',runtime,marker).store,true);
 assert.equal(distribution('win32',false,null).store,false);
 assert.throws(()=>distribution('win32',false,{channel:'unknown'}));
 assert.equal(distribution('darwin',false,null).profile,null);
 assert.equal(distribution('win32',false,null).profile,'Synca Electron');
 assert.equal(distribution('win32',true,null).profile,'Synca Store');
});
test('release rejects malformed package metadata or path traversal',()=>{
 assert.equal(validateRelease(release,'win32','x64'),release);
 for(const patch of [{name:'../Synca-1.2.2-full.nupkg'},{name:'Synca-1.2.3-full.nupkg'},{sha256:'x'.repeat(64)},{sha1:'a'},{bytes:0}])assert.throws(()=>validateRelease({...release,package:{...release.package,...patch}},'win32','x64'));
});
test('verified loopback feed exposes only verified package and closes cleanly',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'synca-feed-test-'));let feed;
 try{
  const fetcher=async(url,opts)=>{assert.equal(url,release.feed+release.package.name);assert.equal(opts.redirect,'error');return new Response(data)};
  feed=await verifiedFeed(release,fetcher,root);
  assert.match(feed.url,/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\/$/);
  assert.equal(await (await fetch(feed.url+'RELEASES')).text(),`${release.package.sha1} ${release.package.name} ${data.length}\n`);
  assert.deepEqual(Buffer.from(await (await fetch(feed.url+release.package.name)).arrayBuffer()),data);
  assert.equal((await fetch(feed.url+'missing')).status,404);
  assert.equal((await fetch(feed.url+'RELEASES',{method:'POST'})).status,405);
  await feed.close();await assert.rejects(fetch(feed.url+'RELEASES'));assert.deepEqual(await fs.readdir(root),[]);
  await assert.rejects(verifiedFeed({...release,package:{...release.package,sha256:'b'.repeat(64)}},fetcher,root));assert.deepEqual(await fs.readdir(root),[]);
 }finally{await feed?.close();await fs.rm(root,{recursive:true,force:true})}
});

test('Store startup permits metadata checks but never native installation or Squirrel',async()=>{
 const vm=require('node:vm'),syncFS=require('node:fs'),{EventEmitter}=require('node:events');
 for(const native of [true,false]){
  const handlers=new Map(),app=new EventEmitter(),window=new EventEmitter();
  window.webContents={mainFrame:{url:'https://synca.haerth.cn/'},send(){}};window.isDestroyed=()=>false;
  const electron={app,autoUpdater:{on(){throw Error('Store bound native updater')}},ipcMain:{handle:(key,fn)=>handlers.set(key,fn),removeHandler:key=>handlers.delete(key)},net:{fetch:async()=>new Response(JSON.stringify({windowsStore:{version:'1.2.2',storeURL:'https://apps.microsoft.com/detail/9PJ7VZ48QM81'}}))}};
  const box={module:{exports:{}},process:{platform:'win32',arch:'x64',execPath:'/fixture',env:{},windowsStore:native,argv:['--squirrel-install']},URL,AbortSignal,AbortController,console,setTimeout:()=>1,setInterval:()=>2,clearTimeout(){},clearInterval(){},require:id=>id==='electron'?electron:id.startsWith('./')?require(path.join(__dirname,'app',id)):id==='node:child_process'?{spawn(){throw Error('Store spawned installer')}}:require(id)};
  vm.runInNewContext(syncFS.readFileSync(path.join(__dirname,'app/updater.cjs'),'utf8'),box);
  box.module.exports.installUpdater(window,{store:!native,home:'https://synca.haerth.cn'},'1.2.1',()=>{throw Error('Store restarted')});
  const event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
  assert.equal(handlers.get('desktop:update-state')(event).phase,'idle');
  assert.equal((await handlers.get('desktop:update-action')(event,'check')).phase,'available');
  for(const action of ['download','install'])assert.throws(()=>handlers.get('desktop:update-action')(event,action),/Invalid update/);
  assert.throws(()=>handlers.get('desktop:update-state')({sender:null}),/Untrusted/);
  assert.equal(box.module.exports.squirrelEvent({quit(){throw Error('Store quit')}},{store:!native}),false);
  window.emit('closed');await new Promise(resolve=>setImmediate(resolve));assert.equal(handlers.size,0);
 }
});
test('native updater requires Synca canonical install path and NuGet identity',()=>{
 const {isSquirrelInstalled}=require('./app/update-policy.cjs');
 const local='C:\\Users\\CI\\AppData\\Local',exe=local+'\\Synca\\app-1.2.1\\Synca Electron.exe';
 const fs={existsSync:()=>true,readFileSync:()=> '\ufeff'+'A'.repeat(40)+' Synca-1.2.1-full.nupkg 100'};
 assert.equal(isSquirrelInstalled(exe,local,fs),true);
 for(const target of ['C:\\Downloads\\Synca Electron\\Synca Electron.exe',local+'\\Other\\app-1.2.1\\Synca Electron.exe',local+'\\Synca\\app-1.2.1\\Other.exe'])assert.equal(isSquirrelInstalled(target,local,fs),false);
 assert.equal(isSquirrelInstalled(exe,local,{...fs,readFileSync:()=> 'A'.repeat(40)+' Other-1.2.1-full.nupkg 100'}),false);
});
test('package bytes substituted between verification and sending never reach updater',async()=>{
 const nativeFS=require('node:fs'),{Readable}=require('node:stream');const original=nativeFS.createReadStream;let opens=0,feed;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'synca-feed-race-'));
 nativeFS.createReadStream=(...args)=>++opens===2?Readable.from([Buffer.alloc(data.length,120)]):original(...args);
 try{
  feed=await verifiedFeed(release,async()=>new Response(data),root);
  const result=await fetch(feed.url+release.package.name).then(async response=>({status:response.status,bytes:Buffer.from(await response.arrayBuffer())})).catch(()=>null);
  assert(!result||result.status!==200||result.bytes.equals(data),'unverified replacement was served');
 }finally{nativeFS.createReadStream=original;await feed?.close();await fs.rm(root,{recursive:true,force:true})}
});
