// Synthetic accounts only. Covers the shared Web/macOS/Windows renderer.
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-upgrade-ui';
await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});
await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
let checks=0;
try {
 for(const platform of ['Web','macOS','Windows','Windows Store'])for(const dark of [false,true])for(const language of ['zh-Hans','en']){
  const ctx=await browser.newContext({viewport:{width:1280,height:800}});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(({platform,language})=>{
   localStorage.setItem('synca.language',language);
   if(platform==='Web')return;
   let state={phase:'current'};const listeners=new Set();
   window.fixtureUpdate=next=>{state=next;listeners.forEach(fn=>fn());};
   window.syncaDesktop={platform:platform.startsWith('Windows')?'Windows':'macOS',version:'1.2.1',build:'89',session(){},count(){},subscribe:(name,fn)=>{if(name==='update')listeners.add(fn);return()=>listeners.delete(fn);},preferences:async()=>({badge:true,ask:true,directory:'/tmp'}),change:async()=>({}),clearCompletedAvailable(){},
    ...(platform==='Windows Store'?{}:{updateState:async()=>state,updateAction:async action=>{window.fixtureAction=action;window.fixtureUpdate(action==='check'?{phase:'current'}:action==='download'?{phase:'ready',version:'1.2.2'}:{phase:'installing',version:'1.2.2'});return state;}})};
  },{platform,language});
  await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html'+(dark?'?dark=1':''));
  await page.locator('.account-entry').waitFor();
  assert.equal(await page.locator('.settings-entry,.calm-main > .update-notice,.sidebar-upgrade').count(),0);
  for(const key of ['Home','End']){
   await page.locator('.sidebar-resizer').press(key);
   await page.locator('.account-entry').press('ArrowDown');
   const menu=await page.locator('.account-menu-panel').boundingBox(),button=await page.locator('.account-entry').boundingBox(),row=await page.locator('.desktop-account-row').boundingBox();
   assert(Math.abs(menu.width-row.width)<1&&Math.abs(button.width-row.width)<1);
   assert(Math.abs(menu.x-button.x)<1);
   await page.keyboard.press('Escape');
   assert(await page.locator('.account-entry').evaluate(el=>el===document.activeElement));
  }
  await page.locator('.sidebar-resizer').press('Home');
  await page.locator('.account-entry').click();
  await page.screenshot({path:path.join(out,`${platform}-${language}-${dark?'dark':'light'}-menu.png`)});
  await page.getByRole('menuitem',{name:/^(关于 Synca|About Synca)$/}).click();
  await page.locator('.about-panel').waitFor();
  if(['macOS','Windows'].includes(platform)){
   const button=page.locator('.update-notice button');await button.waitFor();
   assert.match((await button.innerText()).trim(),/^(检查更新|Check for updates)$/);
   const contrast=await button.evaluate(el=>{
    const rgba=color=>color.match(/[\d.]+/g).map(Number);
    const composite=(front,back)=>{const a=front[3]??1;return front.slice(0,3).map((v,i)=>v*a+back[i]*(1-a));};
    let bg=[255,255,255];
    const ancestors=[];for(let node=el;node;node=node.parentElement)ancestors.unshift(node);
    for(const node of ancestors)bg=composite(rgba(getComputedStyle(node).backgroundColor),bg);
    const text=composite(rgba(getComputedStyle(el).color),bg);
    const luminance=c=>c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const a=luminance(text),b=luminance(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
   });
   assert(contrast>=4.5,`Update button contrast ${contrast} must meet WCAG AA`);
   assert(await button.evaluate(el=>Boolean(el.closest('.about-version'))));
   await button.click();assert.equal(await page.evaluate(()=>window.fixtureAction),'check');
   await page.screenshot({path:path.join(out,`${platform}-${language}-${dark?'dark':'light'}-about-current.png`)});
   await page.evaluate(platform=>window.fixtureUpdate({phase:'available',version:'1.2.2',store:platform==='macOS'}),platform);
   await page.locator('.sidebar-upgrade').waitFor();
   const link=page.locator('.sidebar-upgrade');
   assert.equal(await link.getAttribute('href'),platform==='macOS'?'https://apps.apple.com/app/id6761647007':'https://synca.haerth.cn/home/#download');
   assert((await link.getAttribute('aria-label')).includes('1.2.2'));
   assert.equal(await page.locator('.calm-main > .update-notice').count(),0);
   await page.screenshot({path:path.join(out,`${platform}-${language}-${dark?'dark':'light'}-about-available.png`)});
   await page.locator('.settings-close').click();
   await page.screenshot({path:path.join(out,`${platform}-${language}-${dark?'dark':'light'}-home-upgrade.png`)});
   await page.locator('.account-entry').click();
   await page.getByRole('menuitem',{name:/^(关于 Synca|About Synca)$/}).click();
   await page.evaluate(()=>window.fixtureUpdate({phase:'ready',version:'1.2.2'}));
   await page.getByRole('button',{name:/^(重启并安装|Restart and install)$/}).waitFor();
   await page.evaluate(()=>window.fixtureUpdate({phase:'error',version:'1.2.2'}));
   await page.getByRole('button',{name:/^(检查更新|Check for updates)$/}).waitFor();
   assert.equal(await link.count(),1);
   await page.evaluate(()=>window.fixtureUpdate({phase:'current'}));
   await link.waitFor({state:'detached'});
  }else assert.equal(await page.locator('.update-notice').count(),0);
  await page.setViewportSize({width:720,height:600});
  assert(await page.locator('.about-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(errors,[]);
  console.log('PASS',platform,language,dark?'dark':'light');checks++;
  await ctx.close();
 }
 console.log(`${checks} platform/theme scenarios passed. Screenshots: ${out}`);
}finally{await browser.close();await server.close();}
