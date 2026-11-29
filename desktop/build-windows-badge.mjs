import {execFileSync} from 'node:child_process';
import {access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import headers from 'node-api-headers';
export async function buildWindowsBadge(resources,arch){
 if(process.platform!=='win32')throw Error('Build the taskbar badge on the Windows Runner.');
 const destination=path.resolve(resources,'native');
 execFileSync('pwsh.exe',['-NoProfile','-File',fileURLToPath(new URL('./build-windows-badge.ps1',import.meta.url)),
  '-Arch',arch,'-OutputDirectory',destination,'-Headers',headers.include_dir,
  '-TestDirectory',path.resolve('dist/evidence/windows-badge'),
  ...(arch===process.arch||process.arch==='arm64'&&arch==='x64'?['-RunTests']:[])],{stdio:'inherit'});
 await access(path.join(destination,'synca-taskbar-badge.node'));
}
