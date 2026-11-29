'use strict';
function createWindowsBadge(window,native,fallback){
 let count=0,description='';
 function apply(){
  if(window.isDestroyed())return;
  try{if(native.setBadge(window.getNativeWindowHandle(),count,description))return;}
  catch(error){console.warn('Native taskbar badge unavailable:',error.message);}
  fallback(count,description);
 }
 // Read DPI after Windows has processed WM_DPICHANGED. Explorer also asks
 // applications to restore overlays when its taskbar is recreated.
 for(const message of [0x02e0,native.taskbarMessage]){
  if(message)window.hookWindowMessage(message,()=>setImmediate(apply));
 }
 return(n,label)=>{count=n;description=label;apply();};
}
module.exports={createWindowsBadge};
