// Native macOS capture returns explicit ScreenCaptureKit errors and encodes
// frames away from Electron's UI thread. Never downgrade a real denial.
async function acquireCaptureFrames(displays,{nativeCapture,getSources,getWindows}){
 let windows;
 if(nativeCapture){
  try{return await nativeCapture.captureScreens();}
  catch(error){if(error?.code!=='SCREEN_CAPTURE_UNSUPPORTED')throw error;}
  // macOS 13: obtain live authorization in this process before the legacy
  // desktop capturer, which can otherwise supply an incomplete desktop image.
  windows=(await nativeCapture.shareableContent()).windows;
 }
 const [bounds,sources]=await Promise.all([
  windows?Promise.resolve(windows):getWindows(),
  getSources({types:['screen'],thumbnailSize:{width:Math.min(16384,Math.max(...displays.map(d=>Math.ceil(d.size.width*d.scaleFactor)))),height:Math.min(16384,Math.max(...displays.map(d=>Math.ceil(d.size.height*d.scaleFactor))))},fetchWindowIcons:false}),
 ]);
 const screens=displays.map(display=>{
  const source=sources.find(item=>String(item.display_id)===String(display.id));
  if(!source||source.thumbnail.isEmpty())throw Error('Missing screen');
  const {width,height}=source.thumbnail.getSize();
  return{displayId:display.id,width,height,png:source.thumbnail.toPNG()};
 });
 return{windows:bounds,screens};
}
module.exports={acquireCaptureFrames};
