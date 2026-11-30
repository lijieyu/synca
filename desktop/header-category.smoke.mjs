// Real Electron renderer with synthetic data; never opens the user's account.
import {createServer} from '../web/node_modules/vite/dist/node/index.js';
import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-header-category-'));
const out=process.env.SYNCA_CAPTURE_DIR||path.join(stage,'shots');await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:path.resolve('web/tests/markdown-fixture.vite.config.ts'),server:{host:'127.0.0.1',port:0}});
let app;
try {
 await server.listen();
 const url=server.resolvedUrls.local[0]+'tests/acceptance-fixture.html';
 await fs.writeFile(path.join(stage,'main.cjs'),`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(stage,'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({width:1120,height:800,titleBarStyle:'hiddenInset',webPreferences:{contextIsolation:true,nodeIntegration:false}});w.loadURL(${JSON.stringify(url)});});`);
 app=await _electron.launch({args:[path.join(stage,'main.cjs')]});
 const page=await app.firstWindow();page.setDefaultTimeout(8000);
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.locator('.account-entry').waitFor();
 const css=await fs.readFile('desktop/ui/window.css','utf8');
 for(const platform of ['mac-window','win-window','web'])for(const dark of [false,true]){
  await page.evaluate(({platform,dark})=>{document.documentElement.classList.remove('mac-window','win-window');if(platform!=='web')document.documentElement.classList.add(platform);document.documentElement.dataset.appearance=dark?'dark':'light';},{platform,dark});
  if(!await page.locator('#native-window-style').count())await page.addStyleTag({content:css}).then(s=>s.evaluate(el=>el.id='native-window-style'));
  await page.getByRole('button',{name:/^(资料库|Library)$/}).click();
  const trigger=page.locator('.collection-heading .category-assignment-trigger');
  if(platform!=='web'){
   assert.equal(await page.locator('.calm-main > .header').evaluate(el=>getComputedStyle(el).getPropertyValue('app-region')),'drag','header blank area still drags window');
   assert.equal(await trigger.evaluate(el=>getComputedStyle(el).getPropertyValue('app-region')),'no-drag',platform+' category must be excluded from native window dragging');
  }
  await trigger.click();await page.getByRole('menu').waitFor();
  await page.getByRole('menuitemradio').last().click();assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await trigger.press('ArrowDown');await page.getByRole('menu').waitFor();
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'.png')});
  await page.keyboard.press('Escape');assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  assert(await trigger.evaluate(el=>el===document.activeElement),'Escape returns focus');
  await trigger.click();await page.getByRole('menuitemradio').first().click();
  console.log('PASS',platform,dark?'dark':'light','click, select, keyboard and drag regions');
 }
 console.log('Screenshots:',out);
} finally {if(app)await app.close();await server.close();await fs.rm(stage,{recursive:true,force:true});}
