// Real shared surfaces, synthetic profiles; no production account writes or purchases.
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-plan-menu';await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});let passed=0;
try{
 for(const platform of ['Web','macOS','Windows'])for(const plan of ['free','pro'])for(const dark of [false,true])for(const language of ['zh-Hans','en']){
  const ctx=await browser.newContext({viewport:{width:1280,height:800}}),page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(({platform,language})=>{localStorage.setItem('synca.language',language);if(platform!=='Web')window.syncaDesktop={platform,version:'1.2.1',build:'89',session(){},count(){},subscribe:()=>()=>{},preferences:async()=>({badge:true,ask:true,directory:'/tmp'}),change:async()=>({}),clearCompletedAvailable(){}};},{platform,language});
  await page.goto(server.resolvedUrls.local[0]+`tests/acceptance-fixture.html?plan=${plan}${dark?'&dark=1':''}`);
  await page.locator('.account-entry').click();const top=page.locator('.account-plan-entry');
  await top.locator('strong').getByText(plan==='free'?'Free':'Synca Pro',{exact:true}).waitFor();
  assert.equal(await page.locator('.account-menu-identity').count(),0);
  assert.equal(await top.getAttribute('aria-disabled'),'false');
  assert((await top.boundingBox()).height>=44);
  await page.screenshot({path:path.join(out,`${platform}-${language}-${plan}-${dark?'dark':'light'}-menu.png`)});
  for(const key of ['Home','End']){
   await page.keyboard.press('Escape');await page.locator('.sidebar-resizer').press(key);await page.locator('.account-entry').press('ArrowDown');
   assert(await top.evaluate(el=>el===document.activeElement));
   assert(await top.evaluate(el=>el.scrollWidth<=el.clientWidth));
   assert(await top.locator('.account-plan-action').evaluate(el=>el.getBoundingClientRect().height<=20),'plan action remains one line');
  }
  await top.press('Enter');await page.locator('.desk-settings').waitFor();
  if(plan==='free'){
   await page.locator('.storage-plans .plan-download-link').waitFor();
   assert.equal(await page.locator('.account-identity').count(),0,'Free opens plan directly, not account overview');
   assert.equal(await page.locator('.storage-plan-paid').count(),1);
  }else{await page.locator('.account-identity').waitFor();assert.equal(await page.locator('.storage-plans').count(),0);}
  assert.equal(ctx.pages().length,1,'navigation never starts external purchase');
  await page.screenshot({path:path.join(out,`${platform}-${language}-${plan}-${dark?'dark':'light'}-destination.png`)});
  await page.locator('.settings-close').click();await page.locator('.account-entry').click();await page.getByRole('menuitem',{name:/^(设置|Settings)$/}).click();
  await page.locator('.account-identity').waitFor();assert.equal(await page.locator('.storage-plans').count(),0,'ordinary Settings resets account subpage');
  assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',platform,plan,dark,language);passed++;
 }
 const ctx=await browser.newContext({viewport:{width:1280,height:800}}),page=await ctx.newPage();
 await page.addInitScript(()=>localStorage.setItem('synca.language','zh-Hans'));
 await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html?profileDelay=10000');await page.locator('.account-entry').click();
 const unknown=page.locator('.account-plan-entry');assert.equal(await unknown.getAttribute('aria-disabled'),'true');assert(!/Free|Pro/.test(await unknown.innerText()));
 await unknown.press('Enter');assert.equal(await page.locator('.desk-settings').count(),0);await page.keyboard.press('ArrowDown');assert.match(await page.locator('[role=menuitem]:focus').innerText(),/设置/);
 await ctx.close();console.log('PASS unknown profile never advertises Free');passed++;
 console.log(`${passed} account menu scenarios passed. Screenshots: ${out}`);
}finally{await browser.close();await server.close();}
