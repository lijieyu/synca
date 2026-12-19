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
function installDiagnostics(app,config,builtMode){
 if(!app.isPackaged||!config||!['preview','production'].includes(config.environment)||!/^synca@[a-f0-9]{7,40}$/.test(config.release))return;
 const directory=path.join(app.getPath('userData'),'diagnostics');
 let count=0,started=Date.now(),sending=false;
 function remember(kind,error,details,override){
  if(Date.now()-started>60000){count=0;started=Date.now();}if(++count>10)return false;
  try{
   fs.mkdirSync(directory,{recursive:true,mode:0o700});
   if(fs.readdirSync(directory).filter(n=>/^[a-f0-9]{32}\.json$/.test(n)).length>=20)return false;
   const event=override||{...safeFailure(kind,error,details,config.release),environment:config.environment};
   const temp=path.join(directory,event.event_id+'.tmp');
   fs.writeFileSync(temp,JSON.stringify(event),{mode:0o600,flag:'wx'});
   fs.renameSync(temp,path.join(directory,event.event_id+'.json'));
   return true;
  }catch{/* Diagnostics must never block application operations. */}
  return false;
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
 // Cocoa runs in this main process; a separate crash helper cannot observe its native stack.
 if(process.platform==='darwin'&&config.nativeMac===true){
  let boot='unknown';
  const identity=require('./build-info.cjs').readBuildInfo(process.resourcesPath,app.getVersion());
  try {
   const bridge=require(path.join(process.resourcesPath,'native/synca-native-diagnostics.node'));
   boot=bridge.start(config.dsn,config.environment,config.release,identity.build,path.join(directory,'native',config.environment));
  }catch{
   const event={...safeFailure('native-collector-unavailable',null,null,config.release),environment:config.environment,dist:identity.build};
   event.exception.values[0].type='NativeCollectorUnavailable';
   remember(null,null,null,event);
  }
  const run=require('./diagnostic-run.cjs').startRun(path.join(directory,'runs',config.environment),{...config,build:identity.build,boot});
  for(const previous of run.interrupted){
   const event={...safeFailure('previous-run-interrupted',null,null,previous.release),environment:previous.environment,dist:previous.build,level:'warning'};
   event.exception.values[0].type='PreviousRunInterrupted';
   // A build transition is evidence about the next launch, not a cause of termination.
   event.tags.reason=previous.reason;
   event.tags.build_change=previous.buildChange;
   event.tags.boot_change=previous.bootChange;
   // A production archive may also be distributed through TestFlight.
   if(['mas-testflight','mas-production','mas-preflight','production','preview','local-preview'].includes(builtMode))event.tags.current_mode=builtMode;
   if(previous.currentBuild)event.tags.current_build=previous.currentBuild;
   // The detection timestamp is now, not a fabricated crash timestamp.
   event.contexts={run:{started:previous.started}};
   if(remember(null,null,null,event))run.acknowledge(previous);
  }
  // before-quit/will-quit can be cancelled. Only the final quit is clean.
  app.on('quit',()=>run.finish());
 }
 // Monitor preserves Node's fatal-exception behavior; do not install a swallowing handler.
 process.on('uncaughtExceptionMonitor',error=>remember('main-exception',error));
 app.on('render-process-gone',(_event,_contents,details)=>{if(reasons.has(details.reason)){remember('render-process-gone',null,details);void flush();}});
 app.on('child-process-gone',(_event,details)=>{if(reasons.has(details.reason)){remember('child-process-gone',null,details);void flush();}});
 app.whenReady().then(()=>{void flush();const timer=setInterval(flush,60000);timer.unref();});
}
module.exports={safeFailure,installDiagnostics};
