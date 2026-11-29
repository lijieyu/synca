import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-capture-settings';await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const platform of ['Web','macOS','Windows'])for(const dark of [false,true]) {
  const ctx=await browser.newContext({viewport:{width:1100,height:760}}),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(platform=>{localStorage.setItem('synca.language','zh-Hans');if(platform==='Web')return;window.captureBinding=platform==='macOS'?'Alt+Q':'CommandOrControl+Shift+A';window.captureChanges=[];window.syncaDesktop={platform,version:'1.2.1',build:'89',session(){},count(){},subscribe:()=>()=>{},preferences:async()=>({badge:true,ask:true,directory:'/tmp'}),change:async()=>({}),clearCompletedAvailable(){},captureSettings:async()=>({shortcut:window.captureBinding,error:false}),captureShortcut:async shortcut=>{window.captureChanges.push(shortcut);window.captureBinding=shortcut;return {shortcut,error:false};}};},platform);
  await page.goto(server.resolvedUrls.local[0]+`tests/acceptance-fixture.html?plan=pro${dark?'&dark=1':''}`);
  await page.locator('.account-entry').click();await page.getByRole('menuitem',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'通用',exact:true}).click();
  const input=page.locator('.settings-shortcuts [data-capture-shortcut]');
  if(platform==='Web')assert.equal(await input.count(),0);
  else {
   await input.waitFor();assert.equal(await input.textContent(),platform==='macOS'?'⌥Q':'CtrlShiftA');
   await page.screenshot({path:out+`/${platform}-shortcuts-${dark?'dark':'light'}.png`});
   await input.focus();await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'œ',code:'KeyQ',altKey:true,bubbles:true,cancelable:true})));
   await page.waitForFunction(()=>window.captureChanges.length===1);assert.deepEqual(await page.evaluate(()=>window.captureChanges),['Alt+Q']);
   await page.getByRole('button',{name:'桌面',exact:true}).click();assert.equal(await page.locator('[data-capture-shortcut]').count(),0);assert.equal(await page.getByRole('button',{name:'开始截图',exact:true}).count(),0);
   await page.getByRole('button',{name:'通用',exact:true}).click();await page.setViewportSize({width:640,height:500});await input.scrollIntoViewIfNeeded();const box=await input.boundingBox();assert(box.x>=0&&box.x+box.width<=640);
  }
  assert.deepEqual(errors,[]);console.log('PASS',platform,dark?'dark':'light','shortcut entry and layout');await ctx.close();
 }
}finally{await browser.close();await server.close();}
