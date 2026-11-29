import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

test('Markdown images share downloads and warm sources without crossing cancellation or session boundaries',async()=>{
 const server=await createServer({root:new URL('..',import.meta.url).pathname,server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
 const savedFetch=globalThis.fetch;let token='a',requests=0,finish;
 globalThis.localStorage={getItem:key=>key==='authToken'?token:key==='userId'?'owner':null};
 globalThis.window={location:{href:'https://synca.test/',origin:'https://synca.test'},dispatchEvent:()=>{}};
 try{
  const {api}=await server.ssrLoadModule('/src/api/client.ts');
  globalThis.fetch=async()=>{requests++;return new Promise(resolve=>{finish=()=>resolve(new Response(new Blob(['pixels'],{type:'image/png'})));});};
  const abort=new AbortController();
  const first=api.getProtectedFileBlob('/api/media/a',{cacheImage:true,signal:abort.signal});
  const second=api.getProtectedFileBlob('/api/media/a',{cacheImage:true});
  assert.equal(requests,1);abort.abort();await assert.rejects(first,{name:'AbortError'});finish();await second;
  const src=api.cachedImageSource('/api/media/a');assert.ok(src);assert.equal(api.cachedImageSource('/api/media/a'),src);
  await api.getProtectedFileBlob('/api/media/a',{cacheImage:true});assert.equal(requests,1);
  assert.equal(api.cachedImageSource('/api/media/a','2000-01-01'),null);
  api.invalidateImageSource('/api/media/a');assert.equal(api.cachedImageSource('/api/media/a'),null);
  const retry=api.getProtectedFileBlob('/api/media/a',{cacheImage:true});assert.equal(requests,2);finish();await retry;
  token='b';assert.equal(api.cachedImageSource('/api/media/a'),null);
  const old=api.getProtectedFileBlob('/api/media/b',{cacheImage:true});api.resetSession();finish();await assert.rejects(old,{name:'AbortError'});
  assert.equal(api.cachedImageSource('/api/media/b'),null);
  const id='11111111-1111-4111-8111-111111111111';let indexReads=0;
  api.getScratchImages=async()=>{indexReads++;return {images:[{id,imageUrl:'/api/media/a'}]};};
  await api.markdownImageAsset('owner',id);
  assert.equal(api.cachedMarkdownImageAsset('owner',id).imageUrl,'/api/media/a');assert.equal(indexReads,1);
  token='c';assert.equal(api.cachedMarkdownImageAsset('owner',id),undefined);
 }finally{globalThis.fetch=savedFetch;delete globalThis.window;delete globalThis.localStorage;await server.close();}
});
