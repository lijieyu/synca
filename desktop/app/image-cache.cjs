const fs = require('node:fs/promises')
const path = require('node:path')
const {createHash, randomUUID} = require('node:crypto')

// Private media lives on disk until its attachment deadline, not a display TTL.
// Session-keyed filenames contain neither credentials nor original media names.
function createImageCache({directory, home, getToken, fetcher, now = Date.now}) {
  let generation = 0
  const pending = new Map(), controllers = new Set()
  const keyFor = (token, url) => createHash('sha256').update(token + '\n' + url).digest('hex')
  const files = key => ({data: path.join(directory,key+'.image'), meta: path.join(directory,key+'.json')})
  const remove = async key => {const p=files(key);await Promise.all([fs.rm(p.data,{force:true}),fs.rm(p.meta,{force:true})])}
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
  async function prune() {
    let names
    try { names=await fs.readdir(directory) } catch { return }
    for(const name of names){
      const key=name.slice(0,64)
      if(pending.has(key))continue
      if(/^[a-f0-9]{64}\.image$/.test(name)) {
        if(!names.includes(key+'.json')) await fs.rm(path.join(directory,name),{force:true}).catch(()=>{})
        continue
      }
      if(/^[a-f0-9]{64}\.(?:image|json)\..+\.tmp$/.test(name)) {
        await fs.rm(path.join(directory,name),{force:true}).catch(()=>{});continue
      }
      if(!/^[a-f0-9]{64}\.json$/.test(name))continue
      try{const meta=JSON.parse(await fs.readFile(path.join(directory,name),'utf8'))
        if(meta.expiresAt!==null && !(meta.expiresAt>now())) await remove(name.slice(0,-5))
      }catch{await remove(name.slice(0,-5)).catch(()=>{})}
    }
  }
  async function invalidate(value) {
    const token=getToken();if(!token)return
    const key=keyFor(token,targetURL(value))
    // A retry/deletion must not allow an already-running write to resurrect the entry.
    const operation=pending.get(key);operation?.controller.abort();pending.delete(key)
    await remove(key)
  }
  async function read(value, expiresAt) {
    const token=getToken(),epoch=generation,url=targetURL(value)
    if(!token)throw Error('Session changed')
    const key=keyFor(token,url),deadline=expiresAt?Date.parse(expiresAt):Infinity
    if(!(deadline>now())){await remove(key);throw Error('Attachment expired')}
    const existing=pending.get(key)
    if(existing){await existing.promise;return read(value,expiresAt)}
    const controller=new AbortController();controllers.add(controller)
    const current=()=>getToken()===token && generation===epoch && !controller.signal.aborted
    const operation={controller,promise:null}
    operation.promise=(async()=>{
      const p=files(key)
      let metadata
      try {metadata=JSON.parse(await fs.readFile(p.meta,'utf8'))}catch{}
      if(metadata && typeof metadata.type==='string' && metadata.type.startsWith('image/')){
        const storedDeadline=metadata.expiresAt===null?Infinity:metadata.expiresAt
        const effective=Math.min(deadline,storedDeadline)
        if(effective>now()){
          try{
            const data=await fs.readFile(p.data)
            if(!current())throw Error('Session changed')
            if(!(effective>now())){await remove(key);throw Error('Attachment expired')}
            if(data.length===metadata.size){
              if(effective!==storedDeadline)await writeMetadata(p.meta,{...metadata,expiresAt:Number.isFinite(effective)?effective:null})
              if(!current())throw Error('Session changed')
              if(!(effective>now())){await remove(key);throw Error('Attachment expired')}
              return {bytes:data,type:metadata.type}
            }
          }catch(error){if(!current() || !(effective>now()))throw error}
        }
        await remove(key)
      }
      const response=await fetcher(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:controller.signal})
      if(!response.ok)throw Error(response.status===410?'Attachment expired':'Image download failed')
      const type=(response.headers.get('content-type')||'').split(';')[0]
      if(!type.startsWith('image/'))throw Error('Invalid image content')
      const data=Buffer.from(await response.arrayBuffer())
      if(!current() || !(deadline>now()))throw Error('Session changed or attachment expired')
      const temporary=p.data+'.'+randomUUID()+'.tmp'
      let wroteData=false
      try{
        await fs.mkdir(directory,{recursive:true,mode:0o700})
        await fs.writeFile(temporary,data,{mode:0o600})
        if(!current() || !(deadline>now()))throw Error('Session changed or attachment expired')
        await fs.rename(temporary,p.data);wroteData=true
        await writeMetadata(p.meta,{size:data.length,type,expiresAt:Number.isFinite(deadline)?deadline:null})
        if(!current()){await remove(key);throw Error('Session changed')}
      }catch(error){
        await fs.rm(temporary,{force:true}).catch(()=>{})
        if(wroteData)await remove(key).catch(()=>{})
        if(!current())throw error
        // Disk full/unavailable must not prevent displaying an otherwise valid image.
      }
      if(!current())throw Error('Session changed')
      if(!(deadline>now())){await remove(key).catch(()=>{});throw Error('Attachment expired')}
      return {bytes:data,type}
    })()
    pending.set(key,operation)
    try{return await operation.promise}finally{controllers.delete(controller);if(pending.get(key)===operation)pending.delete(key)}
  }
  function reset(){generation++;for(const controller of controllers)controller.abort();pending.clear()}
  return {read,invalidate,prune,reset}
}
module.exports={createImageCache}
