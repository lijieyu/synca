const {spawn}=require('node:child_process'),{createInterface}=require('node:readline'),path=require('node:path');
function createScrollInput(rect,{resources=process.resourcesPath,platform=process.platform,convert=p=>p,diagnostics=()=>{}}={}){
 const a=convert({x:rect.x,y:rect.y}),b=convert({x:rect.x+rect.width,y:rect.y+rect.height});
 const child=spawn(path.join(resources,'native',`synca-scroll-input${platform==='win32'?'.exe':''}`),[a.x,a.y,b.x-a.x,b.y-a.y].map(String),{stdio:['pipe','pipe','pipe'],windowsHide:true});
 child.stderr.on('data',data=>diagnostics(String(data)));
 const lines=createInterface({input:child.stdout});let pending=null,dead=false,queue=Promise.resolve();
 function fail(){dead=true;if(pending){clearTimeout(pending.timer);pending.reject(Error('Scroll input unavailable'));pending=null;}}
 child.on('error',fail);child.on('exit',(code,signal)=>{diagnostics(`Scroll helper exited (${code??signal})`);fail();});child.stdin.on('error',fail);
 lines.on('line',line=>{if(!pending)return;const current=pending;pending=null;clearTimeout(current.timer);try{current.resolve(JSON.parse(line));}catch{current.reject(Error('Invalid scroll input reply'));}});
 function execute(value){if(dead)return Promise.reject(Error('Scroll input unavailable'));if(pending)return Promise.reject(Error('Concurrent input request'));return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{fail();child.kill();},2000);pending={resolve,reject,timer};child.stdin.write(value+'\n');});}
 function command(value){const result=queue.then(()=>execute(value));queue=result.catch(()=>{});return result;}
 return{status:()=>command('status'),resume:()=>command('resume'),scroll:async()=>Boolean((await command('scroll')).ok),close(){fail();lines.close();child.stdin.end();child.kill();}};
}
module.exports={createScrollInput};
