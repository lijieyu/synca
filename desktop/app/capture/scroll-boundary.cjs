async function createScrollBoundary({rect,display,BrowserWindow}){
 const window=new BrowserWindow({...display,show:false,frame:false,transparent:true,backgroundColor:'#00000000',focusable:false,resizable:false,movable:false,skipTaskbar:true,hasShadow:false,enableLargerThanScreen:true,alwaysOnTop:true,...(process.platform==='darwin'?{type:'panel'}:{}),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 try{
  window.setIgnoreMouseEvents(true);window.setContentProtection(true);window.setAlwaysOnTop(true,'screen-saver');window.setMenu(null);
  // Only numeric selection geometry enters the document. No script or remote content.
  const values=[rect.x,rect.y,rect.width,rect.height];if(!values.every(Number.isFinite))throw Error('Invalid capture boundary');
  const [x,y,width,height]=values;
  const html=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>html,body{margin:0;background:transparent;overflow:hidden}div{position:absolute;box-sizing:border-box;left:${x}px;top:${y}px;width:${width}px;height:${height}px;border:2px solid #9166df;box-shadow:inset 0 0 0 1px #ffffff80}</style><div></div>`;
  await window.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
  window.showInactive();
  return{get windowId(){return Number(window.getMediaSourceId().split(':')[1]);},close(){if(!window.isDestroyed())window.destroy();}};
 }catch(error){if(!window.isDestroyed())window.destroy();throw error;}
}
module.exports={createScrollBoundary};
