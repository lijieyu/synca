const test=require('node:test'),assert=require('node:assert/strict');
const {createScrollBoundary}=require('./app/capture/scroll-boundary.cjs');
test('boundary is visible without taking focus, ignores input and is excluded from capture',async()=>{
 let window;
 class Window{
  constructor(options){this.options=options;window=this;}setIgnoreMouseEvents(value){this.ignores=value;}setContentProtection(value){this.protected=value;}setAlwaysOnTop(){}setMenu(){}async loadURL(url){this.url=url;}showInactive(){this.shown=true;}isDestroyed(){return this.destroyed;}destroy(){this.destroyed=true;}getMediaSourceId(){return 'window:42:0';}
 }
 const boundary=await createScrollBoundary({rect:{x:10,y:20,width:300,height:200},display:{x:-1000,y:0,width:1000,height:800},BrowserWindow:Window});
 assert.equal(window.options.enableLargerThanScreen,true);assert.equal(window.options.focusable,false);assert.equal(window.options.transparent,true);assert.equal(window.ignores,true);assert.equal(window.protected,true);assert.equal(window.shown,true);
 assert.equal(boundary.windowId,42);boundary.close();assert.equal(window.destroyed,true);boundary.close();
});
