import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

export function symbolUploadArguments(kind,directory,release,surface) {
 if(!directory||!fs.statSync(directory).isDirectory())throw Error('Missing symbol directory');
 if(kind==='native') {
  if(!fs.readdirSync(directory).some(name=>name.endsWith('.dSYM')&&fs.statSync(path.join(directory,name,'Contents/Resources/DWARF')).isDirectory()))throw Error('No dSYM bundles to upload');
  return ['debug-files','upload',directory];
 }
 if(kind!=='javascript'||!/^synca@[a-f0-9]{7,40}$/.test(release||'')||!['web','desktop-renderer'].includes(surface))throw Error('Expected native DIR or javascript DIR RELEASE SURFACE');
 const assets=path.join(directory,release,surface,'assets');
 const names=fs.readdirSync(assets);
 if(!names.some(name=>name.endsWith('.js.map')&&names.includes(name.slice(0,-4))))throw Error('No matching JavaScript and source maps to upload');
 return ['sourcemaps','upload','--release',release,'--url-prefix',surface==='web'?'~/assets':'app:///assets','--rewrite',assets];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const require=createRequire(new URL('../../web/package.json',import.meta.url));
 const cli=path.join(path.dirname(require.resolve('@sentry/cli/package.json')),'bin/sentry-cli');
 if(process.argv[2]==='--version')execFileSync(process.execPath,[cli,'--version'],{stdio:'inherit'});
 else {
  if(!process.env.SENTRY_AUTH_TOKEN)throw Error('Missing private SENTRY_AUTH_TOKEN');
  execFileSync(process.execPath,[cli,...symbolUploadArguments(...process.argv.slice(2))],{env:{...process.env,SENTRY_ORG:'synca-f9',SENTRY_PROJECT:'javascript-react'},stdio:'inherit'});
 }
}
