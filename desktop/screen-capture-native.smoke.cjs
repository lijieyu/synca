// Run with a built addon path in an explicitly authorized screenshot session.
// Captures stay in memory; only dimensions, byte counts and timing are printed.
const assert=require('node:assert/strict');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const addon=process.argv[2];
if(!addon)throw Error('Expected the built synca-screen-capture.node path');
const capture=require(path.resolve(addon));
assert.equal(typeof capture.supportsCaptureScreens,'boolean');
function checkWindows(windows){
 assert.ok(Array.isArray(windows));
 for(const bounds of windows){for(const key of ['x','y','width','height','pid'])assert.ok(Number.isFinite(bounds[key]));assert.ok(bounds.width>0&&bounds.height>0);}
}
async function run(){
 // Independent live display-mode baseline: do not only compare a PNG header
 // with the dimensions reported by the same capture implementation.
 const expected=JSON.parse(execFileSync('xcrun',['swift','-e',`
import CoreGraphics
import Foundation
var count: UInt32 = 0
guard CGGetActiveDisplayList(0, nil, &count) == .success else { fatalError("Display enumeration failed") }
var displays = [CGDirectDisplayID](repeating: 0, count: Int(count))
guard CGGetActiveDisplayList(count, &displays, &count) == .success else { fatalError("Display enumeration failed") }
var result: [[String: Any]] = []
for id in displays.prefix(Int(count)) {
 guard let mode = CGDisplayCopyDisplayMode(id) else { fatalError("Missing display mode") }
 let bounds = CGDisplayBounds(id)
 // Bounds are already rotated; backing-to-logical scale is orientation independent.
 let scale = Double(mode.pixelWidth) / Double(mode.width)
 result.append(["displayId": id, "width": Int((bounds.width * scale).rounded()), "height": Int((bounds.height * scale).rounded()), "logicalWidth": bounds.width, "logicalHeight": bounds.height])
}
print(String(data: try JSONSerialization.data(withJSONObject: result), encoding: .utf8)!)
 `],{encoding:'utf8'}));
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
   const display=expected.find(item=>item.displayId===frame.displayId);assert.ok(display,'Unknown captured display');
   assert.equal(frame.width,display.width,'Capture must preserve the live display backing width');
   assert.equal(frame.height,display.height,'Capture must preserve the live display backing height');
   assert.ok(Number.isInteger(frame.displayId));assert.ok(Buffer.isBuffer(frame.png));
   assert.equal(frame.png.toString('hex',0,8),'89504e470d0a1a0a');
   assert.equal(frame.png.readUInt32BE(16),frame.width);assert.equal(frame.png.readUInt32BE(20),frame.height);
   assert.ok(frame.width>0&&frame.height>0);
   const {pixels}=require('./app/capture/geometry.cjs');
   const crop=pixels({x:0,y:0,width:100,height:80},{width:frame.width,height:frame.height},{x:0,y:0,width:display.logicalWidth,height:display.logicalHeight});
   assert.equal(crop.width,Math.round(100*display.width/display.logicalWidth));
   assert.equal(crop.height,Math.round(80*display.height/display.logicalHeight));
  }
  if(elapsed>=50)assert.ok(ticks>0,'Capture blocked the JavaScript event loop');
  for(const phase of ['lookupMs','captureMs','encodeMs'])assert.ok(Number.isFinite(result.timings[phase])&&result.timings[phase]>=0,'Invalid native phase timing: '+phase);
  assert.ok(Object.values(result.timings).reduce((sum,value)=>sum+value,0)<=elapsed+10,'Native phase timing exceeds the measured operation');
  results.push({elapsed,ticks,timings:result.timings,windows:result.windows.length,screens:result.screens.map(({displayId,width,height,png})=>({displayId,width,height,bytes:png.length}))});
 }
 console.log(JSON.stringify({nativeScreenshots:true,expected,results}));
}
run().catch(error=>{console.error(error.code??'ERROR',error.message);process.exitCode=1;});
