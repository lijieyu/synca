const {spawn}=require('node:child_process'),path=require('node:path');
// A system consent dialog must not share the capture input's two-second queue.
const PERMISSION_TIMEOUT_MS=120000;
function requestScrollPermission({resources=process.resourcesPath,signal}={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('Permission request cancelled'));
  const child=spawn(path.join(resources,'native','synca-scroll-input'),['--request-permission'],{stdio:['ignore','pipe','pipe']});
  let output='',finished=false;
  const settle=(error,allowed)=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(allowed);};
  const cancel=()=>{settle(Error('Permission request cancelled'));child.kill();};
  const timer=setTimeout(()=>{settle(Error('Permission request timed out'));child.kill();},PERMISSION_TIMEOUT_MS);
  signal?.addEventListener('abort',cancel,{once:true});
  child.stdout.on('data',data=>{output+=String(data);if(output.length>4096){settle(Error('Invalid permission reply'));child.kill();}});
  child.stderr.on('data',()=>{});
  child.on('error',error=>settle(error));
  child.on('close',code=>{
   if(finished)return;
   try{if(code!==0)throw Error('Permission helper failed');const value=JSON.parse(output);if(typeof value.allowed!=='boolean')throw Error('Invalid permission reply');settle(null,value.allowed);}catch(error){settle(error);}
  });
 });
}
module.exports={requestScrollPermission};
