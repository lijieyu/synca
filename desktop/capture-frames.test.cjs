const {test}=require('node:test');
const assert=require('node:assert/strict');
const {acquireCaptureFrames}=require('./app/capture/frames.cjs');
const displays=[{id:7,size:{width:100,height:60},scaleFactor:2}];
const png=Buffer.from('native-png');
const output={screens:[{displayId:7,width:200,height:120,png}],windows:[{x:1,y:2,width:80,height:40}]};

test('Mac native capture retains actual frames and never consults stale Electron permission state',async()=>{
 const result=await acquireCaptureFrames(displays,{nativeCapture:{captureScreens:async()=>output},getSources:()=>assert.fail('no legacy capture'),getWindows:()=>assert.fail('no helper process')});
 assert.equal(result,output);assert.equal(result.screens[0].png,png);
});
test('Mac rejection preserves its exact cause and never falls back around a permission failure',async()=>{
 for(const code of ['SCREEN_PERMISSION_REQUIRED','SCREEN_CAPTURE_FAILED']){
  const failure=Object.assign(Error('capture failed'),{code});
  await assert.rejects(acquireCaptureFrames(displays,{nativeCapture:{captureScreens:async()=>{throw failure;}},getSources:()=>assert.fail('no downgrade')}),error=>error===failure);
 }
});
test('macOS 13 fallback first obtains live same-process consent and uses its window bounds',async()=>{
 const steps=[];
 const result=await acquireCaptureFrames(displays,{nativeCapture:{captureScreens:async()=>{throw Object.assign(Error('old OS'),{code:'SCREEN_CAPTURE_UNSUPPORTED'});},shareableContent:async()=>{steps.push('authorized');return {windows:output.windows};}},getSources:async options=>{steps.push('capture');assert.deepEqual(options.thumbnailSize,{width:200,height:120});return[{display_id:'7',thumbnail:{isEmpty:()=>false,getSize:()=>({width:200,height:120}),toPNG:()=>png}}];},getWindows:()=>assert.fail('no helper process')});
 assert.deepEqual(steps,['authorized','capture']);assert.deepEqual(result,output);
});
test('macOS 13 denial stops before desktop capture instead of returning a wallpaper-only image',async()=>{
 await assert.rejects(acquireCaptureFrames(displays,{nativeCapture:{captureScreens:async()=>{throw Object.assign(Error(),{code:'SCREEN_CAPTURE_UNSUPPORTED'});},shareableContent:async()=>{throw Object.assign(Error(),{code:'SCREEN_PERMISSION_REQUIRED'});}},getSources:()=>assert.fail('denial must stop capture')}),{code:'SCREEN_PERMISSION_REQUIRED'});
});
test('legacy Windows capture preserves physical dimensions and rejects a missing display',async()=>{
 const services={getWindows:async()=>[],getSources:async()=>[{display_id:'7',thumbnail:{isEmpty:()=>false,getSize:()=>({width:200,height:120}),toPNG:()=>png}}]};
 assert.deepEqual((await acquireCaptureFrames(displays,services)).screens,output.screens);
 await assert.rejects(acquireCaptureFrames([{...displays[0],id:8}],services),/Missing screen/);
});
