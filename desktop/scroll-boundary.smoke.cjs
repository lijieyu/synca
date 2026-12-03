const {app,BrowserWindow,screen}=require('electron');
const assert=require('node:assert/strict');
const {createScrollBoundary}=require('./app/capture/scroll-boundary.cjs');
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 let boundary;
 try{
  boundary=await createScrollBoundary({rect:{x:40,y:40,width:400,height:240},display:{x:100,y:100,width:500,height:340},BrowserWindow});
  const window=BrowserWindow.getAllWindows()[0];
  assert.equal(window.isVisible(),true);assert.equal(window.isFocusable(),false);
  const image=await window.webContents.capturePage();const size=image.getSize(),pixels=image.toBitmap();
  const sx=size.width/500,sy=size.height/340;
  const alpha=(x,y)=>pixels[(Math.floor(y*sy)*size.width+Math.floor(x*sx))*4+3];
  assert.equal(alpha(100,100),0,'content stays transparent');
  assert.ok(alpha(40,100)>0,'left boundary visible');assert.ok(alpha(439,100)>0,'right boundary visible');
  assert.ok(alpha(100,40)>0,'top boundary visible');assert.ok(alpha(100,279)>0,'bottom boundary visible');
  boundary.close();
  const display=screen.getPrimaryDisplay().bounds;
  boundary=await createScrollBoundary({rect:{x:40,y:40,width:400,height:240},display,BrowserWindow});
  assert.deepEqual(BrowserWindow.getAllWindows()[0].getBounds(),display,'boundary must use screen origin, not work area origin');
  boundary.close();assert.equal(BrowserWindow.getAllWindows().length,0);
  console.log('PASS: Electron rendered all four boundaries with transparent content; cleanup passed.');
 }catch(error){console.error(error);process.exitCode=1;}finally{boundary?.close();app.exit(process.exitCode||0);}
});
