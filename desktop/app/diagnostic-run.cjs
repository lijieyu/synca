// A missing clean-exit marker is evidence of interruption, never proof of a crash.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const namePattern=/^[a-f0-9-]{36}\.json$/;
const releasePattern=/^synca@[a-f0-9]{7,40}$/;
function validBuild(value){
 return typeof value==='string'&&/^\d{1,9}(\.\d{1,9}){0,2}$/.test(value)?value:undefined;
}
function compareBuilds(previous,current){
 if(!previous||!current)return 'unknown';
 const a=previous.split('.').map(Number),b=current.split('.').map(Number);
 for(let i=0;i<3;i++){
  const delta=(b[i]||0)-(a[i]||0);
  if(delta)return delta>0?'upgrade':'downgrade';
 }
 return 'same';
}
function alive(pid){try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}}
function startRun(directory,{release,environment,build,pid=process.pid,boot='unknown',isAlive=alive}){
 const interrupted=[];
 let own;
 const pending=new Map();
 function createOwn(){
  if(own)return;
  try {
   if(fs.readdirSync(directory).filter(n=>namePattern.test(n)).length>=40)return;
   const file=path.join(directory,randomUUID()+'.json');
   fs.writeFileSync(file,JSON.stringify({release,environment,build:validBuild(build),pid,boot,started:Date.now()/1000}),{mode:0o600,flag:'wx'});
   own=file;
  }catch{/* Diagnostics never block app startup. */}
 }
 try {
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const names=fs.readdirSync(directory).filter(n=>namePattern.test(n));
  for(const name of names.slice(0,40)){
   const file=path.join(directory,name);
   try {
    const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2048){fs.unlinkSync(file);continue;}
    const previous=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!releasePattern.test(previous.release||'')||!Number.isSafeInteger(previous.pid)||previous.pid<=0||!Number.isFinite(previous.started)){fs.unlinkSync(file);continue;}
    if(previous.environment!==environment)continue;
    const knownBoots=boot&&boot!=='unknown'&&typeof previous.boot==='string'&&previous.boot&&previous.boot!=='unknown';
    const knownDifferentBoot=knownBoots&&previous.boot!==boot;
    if(!knownDifferentBoot&&isAlive(previous.pid))continue;
    const evidence={release:previous.release,environment,build:validBuild(previous.build),
     currentBuild:validBuild(build),buildChange:compareBuilds(validBuild(previous.build),validBuild(build)),
     bootChange:knownBoots?(knownDifferentBoot?'changed':'same'):'unknown',started:previous.started,reason:'unknown'};
    interrupted.push(evidence);pending.set(evidence,file);
   }catch{try{fs.unlinkSync(file);}catch{} /* Discard only our malformed diagnostic marker. */}
  }
  createOwn();
 }catch{/* Diagnostics never block app startup. */}
 return {interrupted,acknowledge(evidence){const file=pending.get(evidence);if(file){try{fs.unlinkSync(file);pending.delete(evidence);createOwn();}catch{}}},finish(){if(own){try{fs.unlinkSync(own);own=undefined;}catch{}}}};
}
module.exports={startRun};
