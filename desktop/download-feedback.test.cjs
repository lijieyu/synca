const {test}=require('node:test');const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');
const {observeDownload}=require('./app/download-feedback.cjs');
for(const [state,expected] of [['completed','desktop:download-saved'],['interrupted','desktop:download-failed'],['cancelled',null]]){
 test(`download ${state} only reports its final result`,()=>{const item=new EventEmitter(),sent=[];observeDownload(item,{isDestroyed:()=>false,send:name=>sent.push(name)});assert.deepEqual(sent,[]);item.emit('done',{},state);item.emit('done',{},state);assert.deepEqual(sent,expected?[expected]:[]);});
}
test('destroyed window and changed session receive no stale feedback',()=>{for(const destroyed of [false,true]){const item=new EventEmitter();observeDownload(item,{isDestroyed:()=>destroyed,send:()=>assert.fail('stale result')},()=>false);item.emit('done',{},'completed');}});
test('reveals the actual completed destination once, never cancelled or failed downloads',()=>{
 for(const state of ['completed','cancelled','interrupted']){
  const item=new EventEmitter(),revealed=[];
  item.getSavePath=()=>'/chosen folder/photo (2).png';
  observeDownload(item,{isDestroyed:()=>false,send:()=>{}},()=>true,file=>revealed.push(file));
  assert.deepEqual(revealed,[]);
  item.emit('done',{},state);item.emit('done',{},state);
  assert.deepEqual(revealed,state==='completed'?['/chosen folder/photo (2).png']:[]);
 }
});
test('a file manager failure does not turn a completed save into a failure',()=>{
 const item=new EventEmitter(),sent=[];item.getSavePath=()=>'/saved.png';
 observeDownload(item,{isDestroyed:()=>false,send:event=>sent.push(event)},()=>true,()=>{throw Error('file manager unavailable')});
 item.emit('done',{},'completed');assert.deepEqual(sent,['desktop:download-saved']);
});
