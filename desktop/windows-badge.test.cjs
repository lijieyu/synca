const {test}=require('node:test'),assert=require('node:assert/strict');
const {createWindowsBadge}=require('./app/windows-badge.cjs');

function fixture(){
 const hooks=new Map(),calls=[],fallback=[];let destroyed=false,success=true;
 const handle=Buffer.alloc(8);
 const window={getNativeWindowHandle:()=>handle,isDestroyed:()=>destroyed,hookWindowMessage:(id,fn)=>hooks.set(id,fn)};
 const native={taskbarMessage:49152,setBadge:(...args)=>{calls.push(args);return success;}};
 const badge=createWindowsBadge(window,native,(...args)=>fallback.push(args));
 return {badge,calls,fallback,hooks,handle,destroy:()=>{destroyed=true},fail:()=>{success=false}};
}
test('Windows sends the current count to native overlay without Electron downsampling',()=>{
 const f=fixture();f.badge(123,'123 pending');assert.deepEqual(f.calls,[[f.handle,123,'123 pending']]);assert.equal(f.fallback.length,0);
 f.badge(0,'');assert.deepEqual(f.calls.at(-1),[f.handle,0,''],'zero clears the same native overlay');
});
test('DPI and Explorer restart repaint the latest badge after the Windows message completes',async()=>{
 const f=fixture();f.badge(1,'1 pending');f.hooks.get(0x02e0)();f.badge(8,'8 pending');
 await new Promise(setImmediate);assert.deepEqual(f.calls.at(-1),[f.handle,8,'8 pending']);
 const before=f.calls.length;f.hooks.get(49152)();await new Promise(setImmediate);assert.equal(f.calls.length,before+1);
 f.hooks.get(0x02e0)();f.destroy();await new Promise(setImmediate);assert.equal(f.calls.length,before+1);
});
test('native overlay failure retains the existing readable fallback and clearing behavior',()=>{
 const f=fixture();f.fail();f.badge(12,'12 pending');f.badge(0,'');assert.deepEqual(f.fallback,[[12,'12 pending'],[0,'']]);
});
