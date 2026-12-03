import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
test('maps a scoped sanitized event without exposing source contents or build paths',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synca-symbol-test-'));
 try{
  const assets=path.join(dir,'synca@abc1234/web/assets');await fs.mkdir(assets,{recursive:true});
  await fs.writeFile(path.join(assets,'index-test.js.map'),JSON.stringify({version:3,file:'index-test.js',sources:['/Users/private/build/src/editor.ts'],sourcesContent:['private source'],names:[],mappings:'AAAA'}));
  const report=path.join(dir,'report.json');await fs.writeFile(report,JSON.stringify({latestEvent:{release:'synca@abc1234',exceptions:[{frames:[{file:'index-test.js',line:1,column:1}]}]}}));
  const output=execFileSync(process.execPath,['scripts/diagnostics/symbolicate.mjs',report],{env:{...process.env,SYNCA_DIAGNOSTICS_ARCHIVE:dir},encoding:'utf8'});
  const parsed=JSON.parse(output);assert.equal(parsed.frames[0].source,'src/editor.ts');assert.equal(parsed.frames[0].line,1);assert.ok(!output.includes('private'));
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
