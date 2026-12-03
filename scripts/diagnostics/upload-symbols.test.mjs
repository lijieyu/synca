import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {symbolUploadArguments} from './upload-symbols.mjs';
test('empty archives cannot report symbol upload success',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-symbol-upload-'));
 try{
  fs.mkdirSync(path.join(root,'synca@abc1234/web/assets'),{recursive:true});
  assert.throws(()=>symbolUploadArguments('javascript',root,'synca@abc1234','web'),/matching/);
  assert.throws(()=>symbolUploadArguments('native',root),/dSYM/);
  const assets=path.join(root,'synca@abc1234/web/assets');
  fs.writeFileSync(path.join(assets,'a.js'),'throw Error()');fs.writeFileSync(path.join(assets,'a.js.map'),'{}');
  assert.ok(symbolUploadArguments('javascript',root,'synca@abc1234','web').includes('~/assets'));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
