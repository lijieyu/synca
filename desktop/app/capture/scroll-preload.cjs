const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('scrollCapture',{
 load:()=>ipcRenderer.invoke('capture:scroll-load'),
 action:action=>ipcRenderer.invoke('capture:scroll-action',action),
 onState:callback=>ipcRenderer.on('capture:scroll-state',(_event,value)=>callback(value)),
});
