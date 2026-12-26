import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';import {extractAll,createPackage} from '@electron/asar';import {createWindowsInstaller} from 'electron-winstaller';
export async function verifySquirrel({stage,appData,out,instrument,launch,close,evidence,currentExe}){
 const arch=process.arch;
 const installed=path.join(process.env.LOCALAPPDATA,'Synca'),version=JSON.parse(await fs.readFile('app/package.json','utf8')).version;
 // Disposable GitHub-hosted runner only. Never install over a developer's app.
 if(process.env.GITHUB_ACTIONS!=='true')throw Error('Squirrel install smoke requires disposable CI runner');
 await assert.rejects(fs.access(installed),'Runner unexpectedly has a Synca installation');
 execFileSync(path.join(process.env.RUNNER_TEMP,"synca-install-smoke",arch,`Synca-${version}-${arch}-Setup.exe`),['--silent'],{timeout:180000});
 const installedApp=path.join(installed,'app-'+version);await fs.access(path.join(installed,'Update.exe'));await fs.access(path.join(installedApp,'Synca Electron.exe'));
 // Instrument the installed test instance; immutable release artifacts stay untouched.
 const exe=await instrument(installedApp,'installed-source',true);
 const future=path.join(stage,'future-app');await fs.cp(installedApp,future,{recursive:true});
 const unpacked=path.join(stage,'future-source');extractAll(path.join(future,'resources/app.asar'),unpacked);
 const metadata=JSON.parse(await fs.readFile(path.join(unpacked,'package.json'),'utf8'));metadata.version='1.2.2';await fs.writeFile(path.join(unpacked,'package.json'),JSON.stringify(metadata));await fs.rm(path.join(future,'resources/app.asar'));await createPackage(unpacked,path.join(future,'resources/app.asar'));
 await fs.writeFile(path.join(future,'resources/build-info.json'),JSON.stringify({version:'1.2.2',build:'89'}));
 const updates=path.join(stage,'future-feed');await createWindowsInstaller({appDirectory:future,outputDirectory:updates,authors:'Synca CI',description:'Isolated native update acceptance fixture.',name:'Synca',version:'1.2.2',exe:'Synca Electron.exe',title:'Synca CI',setupExe:'Synca-CI-Setup.exe',noMsi:true,noDelta:true,skipUpdateIcon:true});
 const setup=path.join(updates,'Synca-CI-Setup.exe'),setupBytes=await fs.readFile(setup);
 const name='Synca-1.2.2-full.nupkg',data=await fs.readFile(path.join(updates,name));const manifest={version:'1.2.2',feed:`https://synca.haerth.cn/downloads/windows/${arch}/`,url:`https://synca.haerth.cn/downloads/windows/${arch}/Synca-1.2.2-${arch}-Setup.exe`,sha256:createHash('sha256').update(setupBytes).digest('hex'),bytes:setupBytes.length,package:{name,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),sha1:createHash('sha1').update(data).digest('hex')}};
 const releasePath=path.join(stage,'ci-release.json');await fs.writeFile(releasePath,JSON.stringify(manifest));process.env.SYNCA_CI_RELEASE=releasePath;process.env.SYNCA_CI_PACKAGE=path.join(updates,name);process.env.SYNCA_CI_SETUP=setup;
 const stop=async()=>{await close().catch(()=>{});execFileSync('pwsh.exe',['-NoProfile','-Command',"$ErrorActionPreference='Stop'; $targets=Get-Process -Name 'Synca Electron' -ErrorAction SilentlyContinue; if($targets){$targets | Stop-Process -Force -ErrorAction Stop}; exit 0"],{timeout:30000});};
 async function receipt(){let result;for(let i=0;i<120;i++){try{result=JSON.parse(await fs.readFile(path.join(appData,'launch-1.2.2.json'),'utf8'));if(result.authToken==='visual-fixture')break;}catch{}await new Promise(r=>setTimeout(r,500));}assert.equal(result?.version,'1.2.2');assert.equal(result?.authToken,'visual-fixture');assert.equal(result?.draft,'本地草稿：升级不能丢失');return result;}
 let page;
 try{
  evidence.updateStage='corrupt package';
  await fs.writeFile(releasePath,JSON.stringify({...manifest,package:{...manifest.package,sha256:'b'.repeat(64)}}));
  page=await launch(exe);assert.equal(await page.evaluate(()=>localStorage.getItem('authToken')),'visual-fixture');
  assert.equal((await page.evaluate(()=>window.syncaDesktop.updateAction('check'))).phase,'available');
  const failed=await page.evaluate(()=>window.syncaDesktop.updateAction('download'));assert.equal(failed.phase,'error');assert.equal(await page.evaluate(()=>localStorage.getItem('authToken')),'visual-fixture');
  evidence.updateStage='verified native download';
  await fs.writeFile(releasePath,JSON.stringify(manifest));assert.equal((await page.evaluate(()=>window.syncaDesktop.updateAction('check'))).phase,'available');
  await page.evaluate(()=>window.syncaDesktop.updateAction('download'));
  const deadline=Date.now()+180000;
  for(;;){const state=await page.evaluate(()=>window.syncaDesktop.updateState());if(state.phase==='error')throw Error('Native Squirrel update failed');if(state.phase==='ready')break;if(Date.now()>deadline)throw Error('Native Squirrel download did not become ready');await new Promise(resolve=>setTimeout(resolve,250));}
  await page.screenshot({path:path.join(out,'windows-native-update-ready.png')});
  // Browser connection closes when quitAndInstall exits this process.
  evidence.updateStage='native restart';
  evidence.nativeInstallResult=await page.evaluate(()=>window.syncaDesktop.updateAction('install')).catch(error=>{if(!/closed|destroyed/i.test(error.message))throw error});
  await close().catch(()=>{}); // Detach the test debugger so the old process can exit.
  evidence.checks.push({name:'Native Setup + verified Squirrel failure/retry + quitAndInstall restart 1.2.1 → synthetic 1.2.2',passed:true,receipt:await receipt(),packageSha256:manifest.package.sha256});
  await stop();
  execFileSync(path.join(installed,'Update.exe'),['--uninstall','--silent'],{timeout:180000});
  await fs.rm(path.join(appData,'launch-1.2.2.json'),{force:true});
  evidence.updateStage='portable installation';
  const portable=await launch(currentExe);
  const state=await portable.evaluate(()=>window.syncaDesktop.updateAction('check'));assert.equal(state.phase,'available');assert.equal(state.migration,true);
  assert.equal((await portable.evaluate(()=>window.syncaDesktop.updateAction('download'))).phase,'ready');
  await portable.screenshot({path:path.join(out,'windows-portable-update-ready.png')});
  await portable.evaluate(()=>window.syncaDesktop.updateAction('install')).catch(error=>{if(!/closed|destroyed/i.test(error.message))throw error});
  await close().catch(()=>{});
  evidence.checks.push({name:'Real portable controller → verified Setup → processStartAndWait → restarted installed app',passed:true,receipt:await receipt()});
 }catch(error){evidence.installedFiles=await fs.readdir(installed).catch(()=>[]);evidence.nativeUpdateState=await page?.evaluate(()=>window.syncaDesktop.updateState()).catch(()=>null);throw error;}finally{
  for(const source of [...(await fs.readdir(installed).catch(()=>[])).filter(name=>name.startsWith('Squirrel-')&&name.endsWith('.log')).map(name=>path.join(installed,name)),path.join(process.env.LOCALAPPDATA,'SquirrelTemp/SquirrelSetup.log')])await fs.copyFile(source,path.join(out,path.basename(path.dirname(source))+'-SquirrelSetup.log')).catch(()=>{});
  delete process.env.SYNCA_CI_RELEASE;delete process.env.SYNCA_CI_PACKAGE;delete process.env.SYNCA_CI_SETUP;await stop().catch(error=>{evidence.cleanupError=error.stack;});
 }
}
