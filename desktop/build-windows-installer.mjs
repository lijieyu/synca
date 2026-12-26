import {verifySquirrelRelease} from './squirrel-release.mjs';
import {createWindowsInstaller} from 'electron-winstaller';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {releaseVersion} from './release-version.mjs';
if(process.platform!=='win32')throw Error('Build the Squirrel installer on Windows after build:windows.');
const arch=process.argv[2]??process.arch;
if(!['x64','arm64'].includes(arch))throw Error('Expected x64 or arm64');
const {version}=releaseVersion();
const appDirectory=path.resolve(process.env.SYNCA_BUILD_DIR??'dist',`Synca Electron-win32-${arch}`);
if(process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP)throw Error('Setup is only for disposable Windows CI checks');
const outputDirectory=path.join(process.env.RUNNER_TEMP,'synca-install-smoke',arch);
const setupExe=`Synca-${version}-${arch}-Setup.exe`;
await fs.access(path.join(appDirectory,'Synca Electron.exe'));
// Preserve the established app/profile name while giving Squirrel a stable NuGet identity.
await createWindowsInstaller({appDirectory,outputDirectory,authors:'Synca',description:'Capture ideas and keep your notes in sync across devices.',name:'Synca',version,
 exe:'Synca Electron.exe',title:'Synca',setupExe,noMsi:true,setupIcon:path.resolve('icons/Synca.ico'),
 iconUrl:'https://synca.haerth.cn/favicon.ico',
 ...(process.env.SYNCA_WINDOWS_CERTIFICATE_FILE?{certificateFile:process.env.SYNCA_WINDOWS_CERTIFICATE_FILE,certificatePassword:process.env.SYNCA_WINDOWS_CERTIFICATE_PASSWORD}:{}),
});
const file=await fs.readFile(path.join(outputDirectory,setupExe));
const packageName=`Synca-${version}-full.nupkg`;
const packageBytes=await fs.readFile(path.join(outputDirectory,packageName));
const packageInfo={name:packageName,sha256:createHash('sha256').update(packageBytes).digest('hex'),sha1:createHash('sha1').update(packageBytes).digest('hex'),bytes:packageBytes.length};
const releases=await fs.readFile(path.join(outputDirectory,'RELEASES'),'utf8');
verifySquirrelRelease(releases,packageInfo);
await fs.mkdir('dist/evidence',{recursive:true});
await fs.writeFile('dist/evidence/installer-check.json',JSON.stringify({
 scope:'Temporary Setup for installation smoke only',version,arch,
 sha256:createHash('sha256').update(file).digest('hex'),bytes:file.length,package:packageInfo
},null,2)+'\n');
