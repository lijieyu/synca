import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

test('Markdown images share downloads and warm sources without crossing cancellation or session boundaries',async()=>{
 const server=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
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


test('large record images survive category/library switches, metadata refresh and ordinary saves',async()=>{
 const server=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
 const savedFetch=globalThis.fetch,savedNow=Date.now;let token='owner-token',now=Date.now(),requests=0;
 Date.now=()=>now;
 globalThis.localStorage={getItem:key=>key==='authToken'?token:key==='userId'?'owner':null};
 globalThis.window={location:{href:'https://synca.test/',origin:'https://synca.test'},dispatchEvent:()=>{}};
 try{
  const {api}=await server.ssrLoadModule('/src/api/client.ts');const url='/api/media/large.png';
  globalThis.fetch=async()=>{requests++;return new Response(new Blob([new Uint8Array(8*1024*1024)],{type:'image/png'}));};
  await api.getProtectedFileBlob(url,{cacheImage:true});const source=api.cachedImageSource(url);assert.ok(source);
  for(let i=0;i<8;i++){now+=5*60*1000;assert.equal(api.cachedImageSource(url),source);await api.getProtectedFileBlob(url,{cacheImage:true});}
  assert.equal(requests,1,'repeated category/library mounts must not download an 8 MiB image again');
  await api.getProtectedFileBlob(url);assert.equal(api.cachedImageSource(url),source,'ordinary save must not revoke the display source');
  const id='11111111-1111-4111-8111-111111111111';let finish;
  api.getScratchImages=async()=>({images:[{id,imageUrl:url}]});await api.markdownImageAsset('owner',id);
  now+=30001;assert.equal(api.cachedMarkdownImageAsset('owner',id)?.imageUrl,url);
  api.getScratchImages=()=>new Promise(resolve=>{finish=resolve;});const refresh=api.markdownImageAsset('owner',id);
  assert.equal(api.cachedMarkdownImageAsset('owner',id)?.imageUrl,url,'keep known metadata during refresh');
  finish({images:[]});assert.equal(await refresh,null);assert.equal(api.cachedMarkdownImageAsset('owner',id),undefined,'deleted metadata must disappear');
  assert.equal(api.cachedImageSource(url,new Date(now-1).toISOString()),null);
  await assert.rejects(api.getProtectedFileBlob(url,{cacheImage:true,expiresAt:new Date(now-1).toISOString()}),{code:'attachment_expired'});
  token='another-account';assert.equal(api.cachedImageSource(url),null);assert.equal(api.cachedMarkdownImageAsset('owner',id),undefined);
 }finally{Date.now=savedNow;globalThis.fetch=savedFetch;delete globalThis.window;delete globalThis.localStorage;await server.close();}
});

test('deletion invalidates direct, composed and scratch images only after confirmed removal',async t=>{
 const server=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
 const saved=globalThis.fetch, removed=[];
 t.after(async()=>{globalThis.fetch=saved;delete globalThis.window;delete globalThis.localStorage;await server.close()});
 globalThis.localStorage={getItem:key=>key==='authToken'?'a':key==='userId'?'owner':null};
 globalThis.window={location:{href:'https://synca.test/',origin:'https://synca.test'},dispatchEvent:()=>{},
   syncaDesktop:{invalidateCachedImage:async url=>removed.push(new URL(url).pathname)}};
 const {api}=await server.ssrLoadModule('/src/api/client.ts');
 const id=crypto.randomUUID(), note=crypto.randomUUID();
 api.getScratchImages=async()=>({images:[{id,imageUrl:'/api/media/composed'},{id:note,imageUrl:'/api/media/note'}]});
 const feed=[{id:'ref',imageUrl:'/api/media/library',collectedAt:'2026-12-01'},{id:'post',composedImageIds:[id]},{id:'other',imageUrl:'/api/media/keep'}];
 api.syncRecordImages('a',feed);
 await api.markdownImageAsset('owner',id);
 await api.markdownImageAsset('owner',note);
 api.syncRecordImages('stale',[]);
 api.syncRecordImages('a',feed.slice().reverse());
 assert.deepEqual(removed,[]);
 api.syncRecordImages('a',feed.slice(2));
 assert.deepEqual(removed.sort(),['/api/media/composed','/api/media/library']);
 globalThis.fetch=async()=>{throw Error('offline')};
 await assert.rejects(api.deleteScratchImage('owner',note));
 assert.equal(removed.length,2);
 globalThis.fetch=async()=>Response.json({ok:true});
 await api.deleteScratchImage('owner',note);
 assert.equal(removed.at(-1),'/api/media/note');
 let finish;
 globalThis.fetch=async()=>new Promise(resolve=>{finish=()=>resolve(new Response(new Blob(['pixels'],{type:'image/png'})))});
 const read=api.getProtectedFileBlob('/api/media/keep',{cacheImage:true});
 api.syncRecordImages('a',[]);
 finish();
 await assert.rejects(read,{name:'AbortError'});
 assert.equal(api.cachedImageSource('/api/media/keep'),null);
});
