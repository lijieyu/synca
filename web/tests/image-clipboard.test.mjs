import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

test('clipboard loads only current authorized images, rejects account changes/expiry/denial, and copies the resolved single asset',async()=>{
 const server=await createServer({root:new URL('..',import.meta.url).pathname,server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let token='session-a';
 globalThis.localStorage={getItem:key=>key==='authToken'?token:key==='userId'?'owner':null};
 globalThis.window={};globalThis.ClipboardItem=class{constructor(data){this.data=data;}};
 let writes=[];
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{write:async items=>{writes.push(await items[0].data['image/png']);}}}});
 try{
  const {copyProtectedImage,copyOwnedMarkdownImage}=await server.ssrLoadModule('/src/utils/clipboard.ts');
  const {api}=await server.ssrLoadModule('/src/api/client.ts');
  let requested=[];api.getProtectedFileBlob=async url=>{requested.push(url);return new Blob([url],{type:'image/png'});};
  api.markdownImageAsset=async(account,id)=>{assert.equal(account,'owner');return id==='foreign'?null:{imageUrl:`/api/media/${id}`};};
  await copyOwnedMarkdownImage('second');assert.deepEqual(requested,['/api/media/second']);assert.equal(await writes[0].text(),'/api/media/second');
  await assert.rejects(copyOwnedMarkdownImage('foreign'),/unavailable/);assert.equal(requested.length,1);
  await assert.rejects(copyProtectedImage('/expired','2000-01-01'),/expired/);assert.equal(requested.length,1);
  let finish;api.getProtectedFileBlob=()=>new Promise(resolve=>{finish=resolve;});
  const pending=copyProtectedImage('/late');await new Promise(resolve=>setImmediate(resolve));token='session-b';finish(new Blob(['stale'],{type:'image/png'}));
  await assert.rejects(pending,{name:'AbortError'});assert.equal(writes.length,1);
  api.getProtectedFileBlob=async()=>new Blob(['ok'],{type:'image/png'});
  navigator.clipboard.write=async()=>{throw new DOMException('Denied','NotAllowedError');};
  await assert.rejects(copyProtectedImage('/denied'),{name:'NotAllowedError'});
  window.syncaDesktop={copyRecord:async value=>{writes.push(value);}};
  await copyProtectedImage('/native');assert.equal(writes.at(-1).attachment.url,'/native');
 }finally{
  delete globalThis.window;delete globalThis.localStorage;delete globalThis.ClipboardItem;
  if(navigatorDescriptor)Object.defineProperty(globalThis,'navigator',navigatorDescriptor);else delete globalThis.navigator;
  await server.close();
 }
});
