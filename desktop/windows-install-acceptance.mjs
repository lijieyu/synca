import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
// Current production policy: retain website installation; all Windows upgrades use Store.
export async function verifyWindowsInstall({instrument,launch,close,evidence,opened}){
 if(process.env.GITHUB_ACTIONS!=='true')throw Error('Install smoke requires a disposable CI runner');
 const installed=path.join(process.env.LOCALAPPDATA,'Synca'),version=JSON.parse(await fs.readFile('app/package.json','utf8')).version;
 await assert.rejects(fs.access(installed),'Runner unexpectedly has an existing installation');
 execFileSync(path.resolve(`dist/updates/${process.arch}/Synca-${version}-${process.arch}-Setup.exe`),['--silent'],{timeout:180000});
 await fs.access(path.join(installed,'Update.exe'));
 const exe=await instrument(path.join(installed,'app-'+version),'installed-source',true);
 try {
  const page=await launch(exe);
  assert.equal(await page.evaluate(()=>localStorage.getItem('authToken')),'visual-fixture');
  assert.equal(await page.evaluate(()=>localStorage.getItem('synca.ci.unsent')),'本地草稿：升级不能丢失');
  const state=await page.evaluate(()=>window.syncaDesktop.updateAction('check'));
  assert.equal(state.phase,'available');assert.equal(state.storeURL,'https://apps.microsoft.com/detail/9PJ7VZ48QM81');
  for(const action of ['download','install'])await assert.rejects(page.evaluate(action=>window.syncaDesktop.updateAction(action),action),/Invalid update request/);
  await page.locator('.store-upgrade').first().click();
  assert.deepEqual(await opened(),['https://apps.microsoft.com/detail/9PJ7VZ48QM81']);
  assert.deepEqual(await page.evaluate(()=>window.syncaDesktop.updateState()),state);
  evidence.checks.push({name:'Native Setup preserves login/draft and uses Store-only update metadata; executable update IPC rejected',passed:true});
 }finally{await close();}
}
