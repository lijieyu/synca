const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {prepareJsonWrite}=require('../shortcut-preferences.cjs');
function readObject(file){try{const value=JSON.parse(fs.readFileSync(file,'utf8'));return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return{};}}
function createCapturePreferences(userData,downloads){
 const file=path.join(userData,'capture-preferences.json');
 const read=()=>readObject(file);
 function update(patch){
  const temp=file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,JSON.stringify({...read(),...patch}),{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
  catch(error){try{fs.rmSync(temp,{force:true});}catch{}throw error;}
 }
 function directory(){
  const configured=readObject(path.join(userData,'desktop-preferences.json')).directory;
  for(const value of [read().saveDirectory,configured]){
   if(typeof value!=='string'||!path.isAbsolute(value))continue;
   try{if(fs.statSync(value).isDirectory())return value;}catch{}
  }
  return downloads;
 }
 return{read,update,directory,prepareUpdate:patch=>prepareJsonWrite(file,{...read(),...patch})};
}
module.exports={createCapturePreferences};
