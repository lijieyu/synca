const fs=require('node:fs')
const {randomUUID}=require('node:crypto')

// Stage the new contents and retain the old inode before changing any live
// file. A coordinator can commit multiple preferences and roll back on error.
function prepareJsonWrite(file,value){
 const token=randomUUID(),temp=file+'.'+token+'.tmp',backup=file+'.'+token+'.bak'
 let existed=false,committed=false
 const remove=value=>{try{fs.rmSync(value,{force:true})}catch{}}
 try{
  fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:'wx'})
  try{fs.linkSync(file,backup);existed=true}catch(error){if(error.code!=='ENOENT')throw error}
 }catch(error){remove(temp);remove(backup);throw error}
 return{
  commit(){fs.renameSync(temp,file);committed=true},
  rollback(){
   if(committed){if(existed)fs.renameSync(backup,file);else fs.rmSync(file,{force:true});committed=false}
   remove(temp);remove(backup)
  },
  finish(){remove(temp);remove(backup)},
 }
}
module.exports={prepareJsonWrite}
