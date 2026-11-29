import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageDisplayWidth,imageInsertion} from '../src/utils/imageGeometry.ts';
import {loadPreviewImage} from '../src/utils/imagePreviewResource.ts';

test('intrinsic sizes preserve portrait and landscape maxima without widening small images',()=>{
 assert.equal(imageDisplayWidth(800,1600),225);
 assert.equal(imageDisplayWidth(1600,800),320);
 assert.equal(imageDisplayWidth(80,100),80);
});
test('insertion line uses displayed image edges and the real gap',()=>{
 const boxes=[{left:20,right:120},{left:128,right:328}];
 assert.deepEqual(imageInsertion(boxes,40),{index:0,left:20});
 assert.deepEqual(imageInsertion(boxes,123),{index:1,left:124});
 assert.deepEqual(imageInsertion(boxes,300),{index:2,left:328});
});
test('preview close aborts pending load and cannot expose its late result',async()=>{
 let finish!:(value:Blob)=>void;const controller=new AbortController();let created=0;
 const pending=loadPreviewImage(()=>new Promise(resolve=>{finish=resolve;}),controller.signal,()=>true,()=>{created++;return 'blob:late';});
 controller.abort();finish(new Blob(['image']));
 await assert.rejects(pending,{name:'AbortError'});assert.equal(created,0);
});
test('preview rejects account changes and propagates expired or failed loads',async()=>{
 const signal=new AbortController().signal;
 await assert.rejects(loadPreviewImage(async()=>new Blob(),signal,()=>false,()=> 'blob:old'),{name:'AbortError'});
 const expired=new Error('expired');await assert.rejects(loadPreviewImage(async()=>{throw expired;},signal,()=>true,()=> 'blob:x'),expired);
});
test('preview load returns an owned object URL for the caller to release',async()=>{
 const blob=new Blob(['image']);assert.equal(await loadPreviewImage(async()=>blob,new AbortController().signal,()=>true,value=>{assert.equal(value,blob);return 'blob:owned';}),'blob:owned');
});

test('gallery is scoped to one record or note, keeps visual order, and deduplicates assets',async()=>{
 const {imageGallery}=await import('../src/utils/imagePreview.ts');
 const image=(url:string,name:string)=>({dataset:{previewUrl:url,previewName:name,previewExpires:'2030-01-01'},getAttribute:()=>name});
 const scope={querySelectorAll:()=>[image('/api/media/a','one'),image('/api/media/b','two'),image('/api/media/a','copy')]};
 const trigger={closest:(selector:string)=>{assert.equal(selector,'.scratch-editor,.message-bubble');return scope;}};
 assert.deepEqual(imageGallery(trigger as unknown as HTMLElement).map(item=>[item.url,item.name]),[['/api/media/a','one'],['/api/media/b','two']]);
});
