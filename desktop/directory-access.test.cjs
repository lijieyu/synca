const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createDirectoryAccess} = require('./app/directory-access.cjs')
test('directory authorization survives a new instance and is balanced on success/failure', async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synca-bookmark-')),file=path.join(dir,'access.json')
 try {
  let starts=0,stops=0,active=0
  const app={startAccessingSecurityScopedResource:bookmark=>{assert.equal(bookmark,'opaque-bookmark');starts++;active++;return()=>{stops++;active--}}}
  createDirectoryAccess({app,file}).remember(dir,'opaque-bookmark')
  const restarted=createDirectoryAccess({app,file})
  await restarted.withAccess(dir,async()=>{assert.equal(active,1);await fs.promises.writeFile(path.join(dir,'after-restart.txt'),'saved')})
  await assert.rejects(restarted.withAccess(dir,async()=>{throw Error('disk full')}),/disk full/)
  assert.equal(starts,2);assert.equal(stops,2);assert.equal(active,0)
  assert.equal(fs.statSync(file).mode & 0o777,0o600)
  await restarted.withAccess(path.join(dir,'other'),async()=>assert.equal(active,0))
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
})
test('invalid bookmark allows permission recovery; non-MAS requires no bookmark',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synca-bookmark-')),file=path.join(dir,'access.json')
 try {
  const access=createDirectoryAccess({file,app:{startAccessingSecurityScopedResource:()=>{throw Error('stale')}}})
  access.remember(dir,'stale')
  await assert.rejects(access.withAccess(dir,()=>assert.fail('must not write')),{code:'EACCES'})
  assert.throws(()=>access.remember(dir,''),/authorization/i)
  const plain=createDirectoryAccess({file:path.join(dir,'plain.json'),app:{}})
  plain.remember(dir,undefined)
  assert.equal(await plain.withAccess(dir,()=>42),42)
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
})

test('authorization is restored in a fresh process, not just from memory',()=>{
 const {execFileSync}=require('node:child_process')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synca-bookmark-restart-'))
 const modulePath=require.resolve('./app/directory-access.cjs')
 try {
  const script=`const {createDirectoryAccess}=require(${JSON.stringify(modulePath)});
   const fs=require('node:fs');let active=false;
   const access=createDirectoryAccess({file:process.argv[1],app:{startAccessingSecurityScopedResource:bookmark=>{
    if(bookmark!=='restart-grant')throw Error('missing grant');active=true;return()=>{active=false};
   }}});
   if(process.argv[2]==='authorize')access.remember(process.argv[3],'restart-grant');
   else access.withAccess(process.argv[3],()=>{if(!active)throw Error('not authorized');fs.writeFileSync(process.argv[3]+'/saved.txt','after process restart')}).catch(()=>process.exit(1));`
  const file=path.join(dir,'grant.json')
  execFileSync(process.execPath,['-e',script,file,'authorize',dir])
  execFileSync(process.execPath,['-e',script,file,'save',dir])
  assert.equal(fs.readFileSync(path.join(dir,'saved.txt'),'utf8'),'after process restart')
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
})
