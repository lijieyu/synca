import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../web/package.json', import.meta.url));
const {TraceMap,originalPositionFor}=require('@jridgewell/trace-mapping');

// Reads only the sanitized inspect report, never raw Sentry payloads or source text.
const [reportFile,surface='web']=process.argv.slice(2);
if(!reportFile||!['web','desktop-renderer'].includes(surface)) throw Error('Usage: symbolicate.mjs report.json [web|desktop-renderer]');
const report=JSON.parse(await fs.readFile(reportFile,'utf8'));
const event=report.latestEvent;
if(!/^synca@[a-f0-9]{7,40}$/.test(event?.release||'')) throw Error('Missing verified event release');
const root=process.env.SYNCA_DIAGNOSTICS_ARCHIVE||path.join(os.homedir(),'.local/share/synca/diagnostics');
const frames=[];
for(const exception of event.exceptions||[]) for(const frame of exception.frames||[]) {
 if(!/^[\w.-]+\.js$/.test(frame.file||'')||!Number.isInteger(frame.line)||!Number.isInteger(frame.column)) continue;
 try {
  const map=new TraceMap(JSON.parse(await fs.readFile(path.join(root,event.release,surface,'assets',frame.file+'.map'),'utf8')));
  const result=originalPositionFor(map,{line:frame.line,column:Math.max(0,frame.column-1)});
  // Source maps may contain absolute build paths. Output only project-relative paths.
  const source=result.source?.replaceAll('\\','/');
  const safeSource=source?.match(/(?:^|\/)((?:src|scripts)\/[^?]+)(?:\?.*)?$/)?.[1];
  frames.push({asset:frame.file,status:safeSource?'mapped':'source_path_unavailable',source:safeSource,line:result.line,column:result.column});
 } catch(error) {frames.push({asset:frame.file,status:error.code==='ENOENT'?'map_missing':'map_invalid'});}
}
console.log(JSON.stringify({release:event.release,surface,frames},null,2));
if(!frames.length||frames.some(f=>f.status!=='mapped')) process.exitCode=2;
