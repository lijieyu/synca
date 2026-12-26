const fs = require('node:fs/promises')
const path = require('node:path')
const {createHash, randomUUID} = require('node:crypto')

const auditInterval = 24 * 60 * 60 * 1000
const retryInterval = 60 * 1000
const digest = value => createHash('sha256').update(value).digest('hex')
const ownerFor = token => digest('synca-private-image-v2\n' + token).slice(0,32)
const keyFor = (token,url) => ownerFor(token) + digest(token + '\n' + url).slice(0,32)
const cacheName = /^([a-f0-9]{64})\.(image|json)(\..+\.tmp)?$/

// Keep durable private media per session. The opaque prefix lets us reclaim
// other sessions after a crash even when the old token is no longer available.
// No capacity limit or shorter display TTL is imposed on stored attachments.
function createImageCache({directory, home, getToken, fetcher, now = Date.now, autoPrune = false}) {
  let generation = 0, nextAudit = 0, nextExpiry = Infinity, sweep, timer, armedAt
  const pending = new Map(), disk = new Map(), expiries = new Map()
  const files = key => ({data: path.join(directory,key+'.image'), meta: path.join(directory,key+'.json')})

  // Serialize filesystem work on the same key, not unrelated images or network waits.
  async function locked(key, operation) {
    const task = (disk.get(key) ?? Promise.resolve()).then(operation, operation)
    disk.set(key,task)
    try { return await task } finally { if (disk.get(key) === task) disk.delete(key) }
  }
  function schedule() {
    if (!autoPrune || !nextAudit) return
    const at = Math.min(nextExpiry,nextAudit)
    if (timer && armedAt <= at) return
    clearTimeout(timer)
    armedAt = at
    timer = setTimeout(() => { timer = undefined; void prune().catch(()=>{}) }, Math.max(0,at-now()))
    timer.unref()
  }
  function track(key, deadline) {
    if (Number.isFinite(deadline)) {
      expiries.set(key,deadline)
      if (deadline < nextExpiry) { nextExpiry = deadline; schedule() }
    } else expiries.delete(key)
  }
  async function remove(key) {
    const p = files(key)
    expiries.delete(key)
    const results = await Promise.allSettled([fs.rm(p.data,{force:true}),fs.rm(p.meta,{force:true})])
    const failed = results.find(result=>result.status==='rejected')
    if (failed) { track(key,now()+retryInterval); throw failed.reason }
  }
  function targetURL(value) {
    const url = new URL(value,home)
    if(url.origin!==home || url.username || url.password || !/^\/api\/media\/[A-Za-z0-9_.-]+$/.test(url.pathname) || url.search || url.hash) throw Error('Invalid image URL')
    return url.href
  }
  async function writeMetadata(destination, value) {
    const temporary=destination+'.'+randomUUID()+'.tmp'
    try { await fs.writeFile(temporary,JSON.stringify(value),{mode:0o600});await fs.rename(temporary,destination) }
    finally { await fs.rm(temporary,{force:true}).catch(()=>{}) }
  }
  async function audit(epoch) {
    const token=getToken(), owner=token && ownerFor(token)
    let names
    try { names=new Set(await fs.readdir(directory)) }
    catch(error) {
      if (error.code !== 'ENOENT') throw error
      return
    }
    const entries = names.values()
    async function visit() {
      for (const name of entries) {
        if (epoch !== generation) return
        const match = cacheName.exec(name)
        if (!match) continue
        const [,key,kind,temporary] = match
        if (pending.has(key)) continue
        if (!temporary && kind==='image' && names.has(key+'.json')) continue
        await locked(key,async()=>{
          if (epoch !== generation || pending.has(key)) return
          if (temporary) return fs.rm(path.join(directory,name),{force:true})
          // Pre-v2 pairs have no recoverable owner; discard them once on upgrade.
          if (!owner || !key.startsWith(owner)) return remove(key)
          if (!names.has(key+'.image') || !names.has(key+'.json')) {
            // A write may have committed both halves since readdir.
            try { await Promise.all([fs.access(files(key).data),fs.access(files(key).meta)]) }
            catch { return remove(key) }
          }
          let meta
          try { meta = JSON.parse(await fs.readFile(files(key).meta,'utf8')) }
          catch(error) {
            if (error instanceof SyntaxError || error.code==='ENOENT') return remove(key)
            throw error
          }
          if (epoch !== generation) return
          if (!meta || (meta.expiresAt!==null && !(Number.isFinite(meta.expiresAt) && meta.expiresAt>now()))) return remove(key)
          track(key,meta.expiresAt)
        }).catch(()=>{ if (epoch===generation) nextAudit=Math.min(nextAudit,now()+retryInterval) })
      }
    }
    await Promise.all(Array.from({length:8},visit))
  }
  async function prune() {
    if (sweep) return sweep
    const epoch = generation
    const task = (async()=>{
      if (now() >= nextAudit) {
        nextAudit = now() + auditInterval
        try { await audit(epoch) }
        catch { if (epoch === generation) nextAudit = now() + retryInterval }
      }
      if (epoch !== generation || now() < nextExpiry) return
      nextExpiry = Infinity
      for (const [key, at] of expiries) {
        if (epoch !== generation) return
        if (at > now()) { nextExpiry = Math.min(nextExpiry,at); continue }
        await locked(key, async()=>{
          if (epoch === generation && expiries.get(key) === at) await remove(key)
        }).catch(()=>{})
      }
    })()
    sweep = task
    try { await task } finally {
      if (sweep === task) { sweep = undefined; schedule() }
    }
  }
  async function invalidate(value) {
    const token=getToken()
    if (!token) return
    const key=keyFor(token,targetURL(value))
    pending.get(key)?.controller.abort()
    pending.delete(key)
    await locked(key,()=>remove(key))
  }
  async function read(value, expiresAt) {
    const token=getToken(),epoch=generation,url=targetURL(value)
    if(!token)throw Error('Session changed')
    const key=keyFor(token,url),deadline=expiresAt?Date.parse(expiresAt):Infinity
    if(!(deadline>now())){await invalidate(value);throw Error('Attachment expired')}
    const existing=pending.get(key)
    if(existing){
      const result=await existing.promise
      if (generation!==epoch || token!==getToken() || existing.controller.signal.aborted) throw Error('Session changed')
      if (existing.deadline===deadline && deadline>now()) return result
      return read(value,expiresAt)
    }
    const controller=new AbortController()
    const check=()=>{
      if(getToken()!==token || generation!==epoch || controller.signal.aborted)throw Error('Session changed')
      if(!(deadline>now()))throw Error('Attachment expired')
    }
    const operation={controller,deadline,promise:null}
    operation.promise=(async()=>{
      const p=files(key)
      const cached=await locked(key,async()=>{
        check()
        let meta
        try { meta=JSON.parse(await fs.readFile(p.meta,'utf8')) } catch { return }
        if (meta && typeof meta.type==='string' && meta.type.startsWith('image/')) {
          const stored=meta.expiresAt===null?Infinity:meta.expiresAt
          const effective=Math.min(deadline,stored)
          if (effective>now()) {
            let data
            try { data=await fs.readFile(p.data) } catch { /* replace partial pair */ }
            check()
            if (data && data.length===meta.size) {
              if (effective!==stored) {
                try { await writeMetadata(p.meta,{...meta,expiresAt:effective}) }
                catch { await remove(key).catch(()=>{}) }
              }
              check()
              track(key,effective)
              if (effective<=now()) {await remove(key);throw Error('Attachment expired')}
              return {bytes:data,type:meta.type}
            }
          }
        }
        await remove(key).catch(()=>{})
      })
      check()
      if (cached) return cached
      const response=await fetcher(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:controller.signal})
      if(!response.ok)throw Error(response.status===410?'Attachment expired':'Image download failed')
      const type=(response.headers.get('content-type')||'').split(';')[0]
      if(!type.startsWith('image/'))throw Error('Invalid image content')
      const data=Buffer.from(await response.arrayBuffer())
      check()
      await locked(key,async()=>{
        check()
        const temporary=p.data+'.'+randomUUID()+'.tmp'
        let wroteData=false
        try {
          await fs.mkdir(directory,{recursive:true,mode:0o700})
          await fs.writeFile(temporary,data,{mode:0o600})
          check()
          await fs.rename(temporary,p.data);wroteData=true
          await writeMetadata(p.meta,{size:data.length,type,expiresAt:Number.isFinite(deadline)?deadline:null})
          check()
          track(key,deadline)
        } catch {
          await fs.rm(temporary,{force:true}).catch(()=>{})
          if(wroteData)await remove(key).catch(()=>{})
          // A full disk must not prevent displaying a valid download.
          check()
        }
      })
      check()
      return {bytes:data,type}
    })()
    pending.set(key,operation)
    try{return await operation.promise}finally{if(pending.get(key)===operation)pending.delete(key)}
  }
  function reset(){
    generation++
    for (const {controller} of pending.values()) controller.abort()
    pending.clear()
    expiries.clear()
    nextExpiry=Infinity
    nextAudit=0
    sweep=undefined
    clearTimeout(timer);timer=undefined
  }
  return {read,invalidate,prune,reset}
}
module.exports={createImageCache}
