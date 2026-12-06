const {test}=require('node:test');const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');
const {observeDownload}=require('./app/download-feedback.cjs');
for(const [state,expected] of [['completed','desktop:download-saved'],['interrupted','desktop:download-failed'],['cancelled',null]]){
 test(`download ${state} only reports its final result`,()=>{const item=new EventEmitter(),sent=[];observeDownload(item,{isDestroyed:()=>false,send:name=>sent.push(name)});assert.deepEqual(sent,[]);item.emit('done',{},state);item.emit('done',{},state);assert.deepEqual(sent,expected?[expected]:[]);});
}
test('destroyed window and changed session receive no stale feedback',()=>{for(const destroyed of [false,true]){const item=new EventEmitter();observeDownload(item,{isDestroyed:()=>destroyed,send:()=>assert.fail('stale result')},()=>false);item.emit('done',{},'completed');}});
