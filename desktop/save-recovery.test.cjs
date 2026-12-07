const test = require('node:test')
const assert = require('node:assert/strict')
const {saveWithRecovery} = require('./app/save-recovery.cjs')
for (const code of ['EPERM','EACCES','EROFS','ENOENT']) {
  test(`${code}: continue same save after system location selection`, async () => {
    let writes=0, panels=0
    const result=await saveWithRecovery({isCurrent:()=>true,choose:async()=>{panels++;return {filePath:'/authorized/image.png'}},write:async destination=>{
      writes++;if (!destination) throw Object.assign(Error('denied'),{code});return destination
    }})
    assert.equal(result,'/authorized/image.png');assert.equal(writes,2);assert.equal(panels,1)
  })
}
test('cancellation is quiet; session change prevents resumed write',async()=>{
  let current=true,writes=0
  const write=async()=>{writes++;throw Object.assign(Error('denied'),{code:'EPERM'})}
  assert.equal(await saveWithRecovery({write,isCurrent:()=>true,choose:async()=>({canceled:true})}),null)
  await assert.rejects(saveWithRecovery({write,isCurrent:()=>current,choose:async()=>{current=false;return {filePath:'/target'}}}),/unavailable/)
  assert.equal(writes,2)
})
test('non-permission failures do not request authorization; repeated denial does not loop',async()=>{
  for(const code of ['ENOSPC','EPERM']) {
    let panels=0
    await assert.rejects(saveWithRecovery({isCurrent:()=>true,choose:async()=>{panels++;return {filePath:'/target'}},write:async()=>{throw Object.assign(Error(code),{code})}}),new RegExp(code))
    assert.equal(panels,code==='EPERM'?1:0)
  }
})
test('directory reauthorization retries with the selected folder rather than overwriting a filename',async()=>{
 let calls=0
 const result=await saveWithRecovery({isCurrent:()=>true,choose:async()=>({directory:'/authorized'}),write:async(file,directory)=>{
  if(++calls===1)throw Object.assign(Error('denied'),{code:'EACCES'})
  assert.equal(file,undefined);assert.equal(directory,'/authorized');return directory+'/image (1).png'
 }})
 assert.equal(result,'/authorized/image (1).png')
})
