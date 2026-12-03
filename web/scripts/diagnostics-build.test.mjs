import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {diagnosticsArchive} from './diagnostics-build.mjs';
test('archives exact maps privately and strips them from public bundle', async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'synca-map-test-'));
 try {
  const bundle={'assets/a.js':{type:'chunk',code:'throw Error()'},'assets/a.js.map':{type:'asset',source:'{"version":3}'}};
  await diagnosticsArchive({directory:root,release:'synca@abc1234',surface:'web'}).generateBundle({},bundle);
  assert.equal(bundle['assets/a.js.map'],undefined);
  assert.equal(await fs.readFile(path.join(root,'synca@abc1234/web/assets/a.js.map'),'utf8'),'{"version":3}');
  assert.equal((await fs.stat(path.join(root,'synca@abc1234/web/assets/a.js.map'))).mode&0o777,0o600);
 } finally {await fs.rm(root,{recursive:true,force:true});}
});
test('rejects unsafe archive identifiers',()=>{
 assert.throws(()=>diagnosticsArchive({directory:'/tmp/maps',release:'../escape',surface:'web'}));
});

test('rebuilds normalize temporary roots and virtual image tokens while retaining source and paired code', async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'synca-rebuild-'));
 try {
  for(const suffix of ['first','second']) {
   const map={version:3,sources:[`/tmp/stage-${suffix}/src/main.ts`,`/tmp/stage-${suffix}/src/logo.svg`],sourcesContent:['throw new Error()',`export default "__VITE_ASSET_${suffix}__"`],sourceRoot:'/tmp/private'};
   const bundle={'assets/a.js':{type:'chunk',code:'throw Error()'},'assets/a.js.map':{type:'asset',source:JSON.stringify(map)}};
   await diagnosticsArchive({directory:root,release:'synca@abc1234',surface:'desktop-renderer'}).generateBundle({},bundle);
  }
  const base=path.join(root,'synca@abc1234/desktop-renderer/assets');
  const result=JSON.parse(await fs.readFile(path.join(base,'a.js.map'),'utf8'));
  assert.deepEqual(result.sources,['src/main.ts','src/logo.svg']);
  assert.deepEqual(result.sourcesContent,['throw new Error()',null]);
  assert.equal(result.sourceRoot,undefined);
  assert.equal(await fs.readFile(path.join(base,'a.js'),'utf8'),'throw Error()');
 } finally {await fs.rm(root,{recursive:true,force:true});}
});
