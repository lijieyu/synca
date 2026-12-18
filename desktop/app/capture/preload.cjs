const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('capture',{
 interaction:value=>ipcRenderer.send('capture:interaction',value),
 saveStyle:value=>ipcRenderer.send('capture:style',value),
 onLeave:callback=>ipcRenderer.on('capture:leave',(_event,id)=>callback(id)),
 onInteractive:callback=>ipcRenderer.on('capture:interactive',(_event,value)=>callback(value)),
 onEscape:callback=>ipcRenderer.on('capture:escape',()=>callback()),
 scroll:value=>ipcRenderer.invoke('capture:scroll-start',value),
 load:()=>ipcRenderer.invoke('capture:load'),
 onPrepare:callback=>ipcRenderer.on('capture:prepare',(_event,payload)=>callback(payload)),
 onReset:callback=>ipcRenderer.on('capture:reset',()=>callback()),
 ready:id=>ipcRenderer.invoke('capture:ready',id),
 finish:value=>ipcRenderer.invoke('capture:finish',value),
 cancel:()=>ipcRenderer.send('capture:cancel'),
});
