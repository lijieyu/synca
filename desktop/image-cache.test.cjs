const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {createImageCache}=require('./app/image-cache.cjs')
async function fixture(run){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'synca-image-cache-'))
 let token='owner-a',requests=0,now=Date.now(),fetcher=async()=>new Response(new Uint8Array(8*1024*1024),{headers:{'Content-Type':'image/png'}})
 const options={directory,home:'https://synca.test',getToken:()=>token,now:()=>now,fetcher:async(...args)=>{requests++;return fetcher(...args)}}
 const cache=createImageCache(options)
 try{await run({cache,directory,restart:()=>createImageCache(options),requests:()=>requests,advance:ms=>now+=ms,deadline:ms=>new Date(now+ms).toISOString(),token:value=>{token=value;cache.reset()},fetch:fn=>{fetcher=fn}})}finally{cache.reset();await fs.rm(directory,{recursive:true,force:true})}
}
test('large images persist across window/app restarts and many weeks without arbitrary eviction',()=>fixture(async h=>{
 const first=await h.cache.read('/api/media/large.png');assert.equal(first.bytes.length,8*1024*1024)
 h.advance(90*86400000)
 for(let i=0;i<6;i++)assert.equal((await h.restart().read('/api/media/large.png')).bytes.length,first.bytes.length)
 assert.equal(h.requests(),1)
 const names=await fs.readdir(h.directory);assert.equal(names.length,2);assert(!names.some(name=>name.includes('owner')))
}))
test('expiry purges disk bytes and metadata; shorter deadlines are persisted',()=>fixture(async h=>{
 const expiry=h.deadline(1000)
 await h.cache.read('/api/media/a.png')
 await h.cache.read('/api/media/a.png',expiry)
 h.advance(1001);await h.restart().prune();assert.deepEqual(await fs.readdir(h.directory),[])
 await assert.rejects(h.cache.read('/api/media/a.png',expiry),/expired/);assert.equal(h.requests(),1)
}))
test('accounts are isolated, simultaneous reads coalesce, stale downloads never return',()=>fixture(async h=>{
 await Promise.all([1,2,3].map(()=>h.cache.read('/api/media/a.png')));assert.equal(h.requests(),1)
 h.token('owner-b');await h.cache.read('/api/media/a.png');assert.equal(h.requests(),2)
 let finish;h.fetch(()=>new Promise(resolve=>{finish=resolve}))
 const pending=h.cache.read('/api/media/b.png');while(!finish)await new Promise(resolve=>setImmediate(resolve))
 h.token('owner-c');finish(new Response('pixels',{headers:{'content-type':'image/png'}}))
 await assert.rejects(pending,/Session changed/)
}))
test('invalid origins/expiry and non-image content do not enter cache; explicit deletion removes it',()=>fixture(async h=>{
 for(const url of ['https://other.test/api/media/a','/api/media/../secret','/api/media/a?key=x'])await assert.rejects(h.cache.read(url),/Invalid image URL/)
 await assert.rejects(h.cache.read('/api/media/a','invalid'),/expired/)
 h.fetch(async()=>new Response('file',{headers:{'content-type':'text/plain'}}));await assert.rejects(h.cache.read('/api/media/a'),/Invalid image content/)
 h.fetch(async()=>new Response('pixels',{headers:{'content-type':'image/png'}}));await h.cache.read('/api/media/a');await h.cache.invalidate('/api/media/a');assert.deepEqual(await fs.readdir(h.directory),[])
}))
test('unwritable cache still displays the downloaded image',()=>fixture(async h=>{
 const file=path.join(h.directory,'not-a-folder');await fs.writeFile(file,'x')
 const cache=createImageCache({directory:file,home:'https://synca.test',getToken:()=> 'a',fetcher:async()=>new Response('pixels',{headers:{'content-type':'image/png'}})})
 assert.equal((await cache.read('/api/media/a')).bytes.toString(),'pixels')
}))
test('startup cleanup removes interrupted-write orphans and expired cache metadata',()=>fixture(async h=>{
 const key='a'.repeat(64)
 await fs.writeFile(path.join(h.directory,key+'.image'),'orphan')
 await fs.writeFile(path.join(h.directory,key+'.json.interrupted.tmp'),'partial')
 await h.cache.prune();assert.deepEqual(await fs.readdir(h.directory),[])
}))
test('metadata disk-full failure never leaves an untracked image behind',()=>fixture(async h=>{
 const write=fs.writeFile
 fs.writeFile=async(file,...args)=>{if(String(file).includes('.json.'))throw Object.assign(Error('full'),{code:'ENOSPC'});return write(file,...args)}
 try{assert.equal((await h.cache.read('/api/media/a',h.deadline(1000))).bytes.length,8*1024*1024)}finally{fs.writeFile=write}
 assert.deepEqual(await fs.readdir(h.directory),[])
}))
test('expiry or account change during metadata commit cannot return cached or downloaded bytes',()=>fixture(async h=>{
 await h.cache.read('/api/media/existing')
 const rename=fs.rename
 for(const mode of ['expiry-cached','expiry-new','session-cached']){
  const url=mode==='expiry-new'?'/api/media/new':'/api/media/existing'
  const deadline=h.deadline(1000)
  fs.rename=async(from,to)=>{await rename(from,to);if(String(to).endsWith('.json')){if(mode.startsWith('expiry'))h.advance(1001);else h.token('another')}}
  try{await assert.rejects(h.cache.read(url,deadline),/expired|Session changed/)}finally{fs.rename=rename}
  if(mode==='expiry-new')await h.cache.read('/api/media/existing')
 }
}))

test('logout, a different account at startup and an interrupted cleanup reclaim private cache only',()=>fixture(async h=>{
 const keep=path.join(h.directory,'saved.png')
 await fs.writeFile(keep,'user file')
 h.fetch(async()=>new Response('one',{headers:{'content-type':'image/png'}}))
 await h.cache.read('/api/media/a')
 h.token(null);await h.cache.prune()
 assert.deepEqual(await fs.readdir(h.directory),['saved.png'])
 h.token('A');await h.cache.read('/api/media/same')
 h.token('B');const fresh=h.restart()
 await fresh.prune()
 await fresh.read('/api/media/same')
 const names=await fs.readdir(h.directory)
 assert.equal(names.filter(n=>n.endsWith('.image')).length,1)
 assert.equal(await fs.readFile(keep,'utf8'),'user file')
 await fresh.invalidate('/api/media/same')
 assert.deepEqual(await fs.readdir(h.directory),['saved.png'])
}))
test('idle cleanup does no directory work, expiry removes only due entries and the daily audit still reclaims orphans',()=>fixture(async h=>{
 h.fetch(async()=>new Response('one',{headers:{'content-type':'image/png'}}))
 await h.cache.read('/api/media/forever')
 await h.cache.read('/api/media/early',h.deadline(90000))
 await h.cache.read('/api/media/late',h.deadline(180000))
 await h.cache.prune()
 const read=fs.readFile, list=fs.readdir
 let reads=0,lists=0
 fs.readFile=async(...args)=>{reads++;return read(...args)}
 fs.readdir=async(...args)=>{lists++;return list(...args)}
 try{
   h.advance(60000);await h.cache.prune()
   assert.equal(reads,0);assert.equal(lists,0)
   h.advance(30000);await h.cache.prune()
   assert.equal(reads,0);assert.equal(lists,0)
   assert.equal((await list(h.directory)).length,4)
   await fs.writeFile(path.join(h.directory,'a'.repeat(64)+'.image'),'orphan')
   h.advance(86400000);await h.cache.prune()
   assert.equal((await list(h.directory)).length,2)
   assert.equal(lists,1)
 }finally{fs.readFile=read;fs.readdir=list}
}))
test('a stale read cannot undo invalidation or delete a replacement written while the old download ends',()=>fixture(async h=>{
 let finish
 h.fetch(()=>new Promise(resolve=>{finish=resolve}))
 const pending=h.cache.read('/api/media/one')
 while(!finish)await new Promise(resolve=>setImmediate(resolve))
 await h.cache.invalidate('/api/media/one')
 h.fetch(async()=>new Response('replacement',{headers:{'content-type':'image/png'}}))
 await h.cache.read('/api/media/one')
 finish(new Response('stale',{headers:{'content-type':'image/png'}}))
 await assert.rejects(pending,/Session changed/)
 assert.equal((await h.restart().read('/api/media/one')).bytes.toString(),'replacement')
 assert.equal(h.requests(),2)
}))
