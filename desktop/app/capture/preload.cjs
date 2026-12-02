const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('capture',{
 scroll:value=>ipcRenderer.invoke('capture:scroll-start',value),
 load:()=>ipcRenderer.invoke('capture:load'),
 onPrepare:callback=>ipcRenderer.on('capture:prepare',(_event,payload)=>callback(payload)),
 onReset:callback=>ipcRenderer.on('capture:reset',()=>callback()),
 ready:id=>ipcRenderer.invoke('capture:ready',id),
 finish:value=>ipcRenderer.invoke('capture:finish',value),
 cancel:()=>ipcRenderer.send('capture:cancel'),
});
