const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const reasons=new Set(['crashed','oom','abnormal-exit','launch-failed','integrity-failure']);
function safeFailure(kind,error,details,release){
 const type=['Error','TypeError','RangeError','ReferenceError','SyntaxError'].includes(error?.name)?error.name:'Error';
 const frames=[];
 for(const line of String(error?.stack||'').split('\n').slice(1,51)) {
  const match=/[\\/]app(?:\.asar)?[\\/]([\w./\\-]+\.cjs):(\d+):(\d+)\)?$/.exec(line);
  if(match&&!match[1].includes('..'))frames.unshift({filename:'app:///'+match[1].replaceAll('\\','/'),lineno:Number(match[2]),colno:Number(match[3]),in_app:true});
 }
 return {event_id:randomUUID().replaceAll('-',''),timestamp:Date.now()/1000,platform:'javascript',level:'error',release,
 tags:{surface:'desktop-main',kind,...(reasons.has(details?.reason)?{reason:details.reason}:{})},
 exception:{values:[{type,value:'[redacted]',stacktrace:{frames}}]}};
}
function installDiagnostics(app,config){
 if(!app.isPackaged||!config||!['preview','production'].includes(config.environment)||!/^synca@[a-f0-9]{7,40}$/.test(config.release))return;
 const directory=path.join(app.getPath('userData'),'diagnostics');
 let count=0,started=Date.now(),sending=false;
 function remember(kind,error,details){
  if(Date.now()-started>60000){count=0;started=Date.now();}if(++count>10)return;
  try{
   fs.mkdirSync(directory,{recursive:true,mode:0o700});
   if(fs.readdirSync(directory).filter(n=>/^[a-f0-9]{32}\.json$/.test(n)).length>=20)return;
   const event={...safeFailure(kind,error,details,config.release),environment:config.environment};
   const temp=path.join(directory,event.event_id+'.tmp');
   fs.writeFileSync(temp,JSON.stringify(event),{mode:0o600,flag:'wx'});
   fs.renameSync(temp,path.join(directory,event.event_id+'.json'));
  }catch{/* Diagnostics must never block application operations. */}
 }
 async function flush(){
  if(sending)return;sending=true;
  try{
   for(const name of fs.readdirSync(directory).filter(n=>/^[a-f0-9]{32}\.json$/.test(n))){
    const file=path.join(directory,name);const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)continue;
    let event;try{event=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fs.renameSync(file,file+'.invalid');continue;}
    if(event.environment!==config.environment||!/^synca@[a-f0-9]{7,40}$/.test(event.release||''))continue;
    const body=JSON.stringify({event_id:event.event_id,dsn:config.dsn})+'\n'+JSON.stringify({type:'event'})+'\n'+JSON.stringify(event);
    const dsn=new URL(config.dsn);
    const url=`https://${dsn.host}/api${dsn.pathname}/envelope/?sentry_version=7&sentry_key=${dsn.username}`;
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-sentry-envelope'},body,signal:AbortSignal.timeout(5000)});
    if(response.ok)fs.unlinkSync(file);else break;
   }
  }catch{/* Retry on next startup/timer. */}finally{sending=false;}
 }
 // Monitor preserves Node's fatal-exception behavior; do not install a swallowing handler.
 process.on('uncaughtExceptionMonitor',error=>remember('main-exception',error));
 app.on('render-process-gone',(_event,_contents,details)=>{if(reasons.has(details.reason)){remember('render-process-gone',null,details);void flush();}});
 app.on('child-process-gone',(_event,details)=>{if(reasons.has(details.reason)){remember('child-process-gone',null,details);void flush();}});
 app.whenReady().then(()=>{void flush();const timer=setInterval(flush,60000);timer.unref();});
}
module.exports={safeFailure,installDiagnostics};
