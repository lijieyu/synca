import {createServer} from '../web/node_modules/vite/dist/node/index.js';
import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-note-statistics-'));
const out=process.env.SYNCA_CAPTURE_DIR||stage;await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:path.resolve('web/tests/markdown-fixture.vite.config.ts'),server:{host:'127.0.0.1',port:0}});let app;
try{
 await server.listen();const url=server.resolvedUrls.local[0]+'tests/note-statistics-fixture.html';
 await fs.writeFile(path.join(stage,'main.cjs'),`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(stage,'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({width:1120,height:1000,webPreferences:{sandbox:true}});w.loadURL(${JSON.stringify(url)});});`);
 app=await _electron.launch({args:[path.join(stage,'main.cjs')]});const page=await app.firstWindow();await page.waitForLoadState();await page.evaluate(async()=>{const {default:i18n}=await import('/src/i18n.ts');localStorage.setItem('synca.language','zh-Hans');await i18n.changeLanguage('zh-Hans');});
 const trigger=page.locator('.note-statistics-trigger'),editor=page.locator('.tiptap');
 const expectCount=async text=>{try{await page.waitForFunction(text=>document.querySelector('.note-statistics-trigger')?.textContent===text,text,{timeout:5000});}catch(e){console.log({expected:text,actual:await trigger.textContent()});throw e;}};
 await expectCount('4 字');
 await editor.click();
 await editor.evaluate(element=>{const text=element.querySelector('p').firstChild;const range=document.createRange();range.setStart(text,0);range.setEnd(text,2);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);});
 await expectCount('2 / 4 字');await page.keyboard.press('Meta+a');await expectCount('4 / 4 字');
 await trigger.click();assert.equal(await page.locator('[role=menu]').count(),1);
 await page.getByRole('menuitemradio',{name:'字符数（计空格）',exact:false}).click();await expectCount('14 / 14 字符');
 assert.equal(await page.locator('output').getAttribute('data-changes'),'0','selection and metric changes do not save');
 await page.getByRole('textbox',{name:'Outside editor'}).click();await expectCount('14 字符');
 await page.reload();await page.waitForLoadState();await expectCount('14 字符');
 await trigger.click();await page.getByRole('menuitemradio',{name:'字数',exact:false}).click();await expectCount('4 字');
 await editor.click();await page.keyboard.press('Meta+a');await page.keyboard.type('hello world');await expectCount('2 字');
 await page.keyboard.press('Meta+z');await expectCount('4 / 4 字');
 await page.getByRole('button',{name:'Long note'}).click();await expectCount('400 字');
 const before=await trigger.boundingBox();await page.locator('.scratch-content').evaluate(e=>e.scrollTop=e.scrollHeight);const after=await trigger.boundingBox();assert.equal(before.y,after.y,'counter is anchored to viewport');
 await page.reload();await expectCount('4 字');
 await editor.click();await page.keyboard.press('Meta+a');await expectCount('4 / 4 字');
 for(const dark of [false,true]){await page.evaluate(dark=>document.documentElement.dataset.appearance=dark?'dark':'light',dark);await trigger.click();await page.screenshot({path:path.join(out,`statistics-${dark?'dark':'light'}.png`)});await page.keyboard.press('Escape');}
 await trigger.focus();await page.keyboard.press('ArrowDown');assert.equal(await page.locator('[role=menuitemradio]:focus').count(),1);await page.keyboard.press('Escape');assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
 await page.setViewportSize({width:390,height:800});assert.equal(await trigger.isVisible(),false);
 await page.setViewportSize({width:1120,height:800});
 await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html');
 await page.getByRole('button',{name:/^便笺$/}).click();await page.locator('.note-statistics-trigger').waitFor();
 for(const dark of [false,true]){await page.evaluate(dark=>document.documentElement.dataset.appearance=dark?'dark':'light',dark);await page.locator('.note-statistics-trigger').click();await page.screenshot({path:path.join(out,`workspace-${dark?'dark':'light'}.png`)});await page.keyboard.press('Escape');}
 await page.getByRole('button',{name:/^全部/}).first().click();
 await page.locator('.input-bar input[type=file][accept*="image"]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:await fs.readFile('web/public/logo.png')});
 await page.locator('.send-btn').click();await page.waitForFunction(()=>Number(document.querySelector('.composer-send-progress > span')?.textContent)>=30);
 assert(!((await page.locator('.composer-send-progress').textContent()).includes('%')));await page.screenshot({path:path.join(out,'send-progress.png')});
 console.log(JSON.stringify({passed:['counts','selection','no-save-on-selection','metric-persistence','external-focus','edit-undo','remote-update','scroll-position','keyboard','mobile-hidden','light-dark','numeric-send-progress'],out}));
}finally{await app?.close();await server.close();}
