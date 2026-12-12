// Real UI and synthetic accounts only; no production API writes.
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out='/tmp/synca-sync-recovery';await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const dark of [false,true]) {
  const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();
  await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html?neutralContent=1'+(dark?'&dark=1&lng=zh-Hans':'&lng=en'));
  await page.locator('.message-bubble').first().waitFor();
  await page.evaluate(async()=>{
   const {api}=await import('/src/api/client.ts');
   window.syncFixture={api,list:api.listMessages,delta:api.listMessageChanges,profile:api.getMyProfile,state:api.getSyncState};
   api.listMessages=api.listMessageChanges=api.getSyncState=async()=>{throw new TypeError('offline fixture')};
  });
  await page.locator('.header-actions button').nth(1).click();
  const notice=page.locator('.app-toast[data-variant=error]');await notice.waitFor();
  assert.equal(await page.locator('.sync-recovery-notice').count(),0);
  assert.match(await notice.innerText(),/同步失败|Sync failed/);
  assert(await page.locator('.message-bubble').count()>0,'existing records retained');
  await notice.waitFor({state:'hidden',timeout:6000});
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(1200);
  assert.equal(await notice.count(),0,'continuous background failure does not repeat toast');
  await page.locator('.header-actions button').nth(1).click();await notice.waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({path:out+`/desktop-${dark?'dark':'light'}.png`});
  await page.setViewportSize({width:390,height:844});
  assert(await notice.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'fits narrow viewport');
  await page.screenshot({path:out+`/mobile-web-${dark?'dark':'light'}.png`});
  await page.evaluate(()=>{const f=window.syncFixture;f.api.listMessages=f.list;f.api.listMessageChanges=f.delta;f.api.getMyProfile=async()=>{throw new TypeError('profile fixture')};});
  await page.locator('.header-actions button').nth(1).click();assert(await notice.isVisible(),'partial success remains failure');
  await page.evaluate(()=>{const f=window.syncFixture;f.api.getMyProfile=f.profile;f.api.getSyncState=f.state;});
  await page.locator('.header-actions button').nth(1).click();await notice.waitFor({state:'hidden'});
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await notice.waitFor();
  await page.evaluate(()=>{const f=window.syncFixture;f.api.getSyncState=async()=>{throw new TypeError('offline')};window.dispatchEvent(new Event('online'));});
  assert(await notice.isVisible(),'reconnection event alone cannot clear warning');
  await page.evaluate(()=>{const f=window.syncFixture;f.api.getSyncState=f.state;window.dispatchEvent(new Event('online'));});
  await notice.waitFor({state:'hidden'});
  // A late failure from the previous login cannot affect the new session.
  await page.evaluate(()=>{
   const f=window.syncFixture;
   f.api.listMessages=f.api.listMessageChanges=()=>new Promise((_,reject)=>{f.rejectOld=reject;});
  });
  await page.locator('.header-actions button').nth(1).click();
  await page.waitForFunction(()=>Boolean(window.syncFixture.rejectOld));
  await page.evaluate(()=>{
   const f=window.syncFixture;f.api.listMessages=f.list;f.api.listMessageChanges=f.delta;
   localStorage.setItem('authToken','next-synthetic-account');
   window.dispatchEvent(new StorageEvent('storage',{key:'authToken',newValue:'next-synthetic-account'}));
  });
  await page.waitForTimeout(100);
  await page.evaluate(()=>window.syncFixture.rejectOld(new TypeError('previous session failure')));
  await page.waitForTimeout(100);
  assert.equal(await notice.count(),0,'stale failure cannot leak across account switch');
  await context.close();
 }
 console.log('PASS: toast dismissal, no background toast loop, refresh retries, retained records, partial failure, recovery, stale session protection; light/dark and narrow layouts');
} finally {await browser.close();await server.close();}
