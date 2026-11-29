// Run with a built addon path in an explicitly authorized screenshot session.
// Captures stay in memory; only dimensions, byte counts and timing are printed.
const assert=require('node:assert/strict');
const path=require('node:path');
const addon=process.argv[2];
if(!addon)throw Error('Expected the built synca-screen-capture.node path');
const capture=require(path.resolve(addon));
assert.equal(typeof capture.supportsCaptureScreens,'boolean');
function checkWindows(windows){
 assert.ok(Array.isArray(windows));
 for(const bounds of windows){for(const key of ['x','y','width','height','pid'])assert.ok(Number.isFinite(bounds[key]));assert.ok(bounds.width>0&&bounds.height>0);}
}
async function run(){
 const content=await capture.shareableContent();checkWindows(content.windows);
 if(!capture.supportsCaptureScreens){
  await assert.rejects(capture.captureScreens(),{code:'SCREEN_CAPTURE_UNSUPPORTED'});
  console.log(JSON.stringify({nativeScreenshots:false,windows:content.windows.length}));return;
 }
 const results=[];
 for(let attempt=0;attempt<3;attempt++){
  const started=Date.now();let ticks=0;const timer=setInterval(()=>ticks++,10);
  let result;try{result=await capture.captureScreens();}finally{clearInterval(timer);}
  const elapsed=Date.now()-started;
  checkWindows(result.windows);assert.ok(result.screens.length>0);
  assert.equal(new Set(result.screens.map(frame=>frame.displayId)).size,result.screens.length);
  for(const frame of result.screens){
   assert.ok(Number.isInteger(frame.displayId));assert.ok(Buffer.isBuffer(frame.png));
   assert.equal(frame.png.toString('hex',0,8),'89504e470d0a1a0a');
   assert.equal(frame.png.readUInt32BE(16),frame.width);assert.equal(frame.png.readUInt32BE(20),frame.height);
   assert.ok(frame.width>0&&frame.height>0);
  }
  if(elapsed>=50)assert.ok(ticks>0,'Capture blocked the JavaScript event loop');
  results.push({elapsed,ticks,windows:result.windows.length,screens:result.screens.map(({displayId,width,height,png})=>({displayId,width,height,bytes:png.length}))});
 }
 console.log(JSON.stringify({nativeScreenshots:true,results}));
}
run().catch(error=>{console.error(error.code??'ERROR',error.message);process.exitCode=1;});
