const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os')
const {createSavedAttachments,copyToDownloadDirectory}=require('./app/saved-attachments.cjs')
test('saved paths survive restart, isolate logins, and reject removed or changed files',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synca-saved-'))
 try{
 const file=path.join(dir,'image.png'),index=path.join(dir,'index.json');await fs.writeFile(file,'image')
 createSavedAttachments(index).remember('account-a-token','https://example/media/1',file)
 const saved=createSavedAttachments(index)
 assert.equal(saved.find('account-a-token','https://example/media/1'),file)
 assert.equal(saved.find('account-b-token','https://example/media/1'),undefined)
 assert.equal((await fs.readFile(index,'utf8')).includes('account-a-token'),false)
 await fs.writeFile(file,'changed contents');assert.equal(saved.find('account-a-token','https://example/media/1'),undefined)
 await fs.unlink(file);assert.equal(saved.find('account-a-token','https://example/media/1'),undefined)
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
test('downloads preserve existing files and reserve distinct names concurrently',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synca-download-'))
 try{
 const source=path.join(dir,'source');await fs.writeFile(source,'new');await fs.writeFile(path.join(dir,'报告.png'),'old')
 const files=await Promise.all([1,2].map(()=>copyToDownloadDirectory(source,dir,'报告.png')))
 assert.equal(new Set(files).size,2);assert.equal(await fs.readFile(path.join(dir,'报告.png'),'utf8'),'old')
 for(const file of files)assert.equal(await fs.readFile(file,'utf8'),'new')
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
test('invalid index data falls back to an empty history',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synca-invalid-index-'))
 try{
  const index=path.join(dir,'index.json')
  for(const data of ['null','[]','broken']){
   await fs.writeFile(index,data);assert.equal(createSavedAttachments(index).find('token','url'),undefined)
  }
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
