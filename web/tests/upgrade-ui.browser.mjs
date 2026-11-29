// Synthetic accounts only; real shared UI and delayed lazy-module loading.
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const out=process.env.SYNCA_CAPTURE_DIR||'/private/tmp/synca-store-polish';await fs.mkdir(out,{recursive:true});
const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
let checks=0;
try {
 for(const platform of ['Web','macOS','Windows','Windows Store'])for(const dark of [false,true])for(const language of ['zh-Hans','en']){
  const ctx=await browser.newContext({viewport:{width:1280,height:800}}),page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const shot=name=>page.screenshot({path:path.join(out,`${platform}-${language}-${dark?'dark':'light'}-${name}.png`)});
  await ctx.addInitScript(({platform,language})=>{
   localStorage.setItem('synca.language',language);
   if(platform==='Web')return;
   let state={phase:'current'};const listeners=new Set();
   window.fixtureUpdate=next=>{state=next;listeners.forEach(fn=>fn());};
   window.syncaDesktop={platform:platform.startsWith('Windows')?'Windows':'macOS',version:'1.2.1',build:'89',session(){},count(){},subscribe:(name,fn)=>{if(name==='update')listeners.add(fn);return()=>listeners.delete(fn);},preferences:async()=>({badge:true,ask:true,directory:'/tmp'}),change:async()=>({}),clearCompletedAvailable(){},updateState:async()=>state};
  },{platform,language});
  let releaseLazy;const lazy=new Promise(resolve=>releaseLazy=resolve);
  if(platform==='Web'&&language==='zh-Hans')await page.route('**/src/components/Scratchpad.tsx*',async route=>{await lazy;await route.continue();});
  await page.goto(server.resolvedUrls.local[0]+'tests/acceptance-fixture.html'+(dark?'?dark=1':''));
  await page.locator('.account-entry').waitFor();
  assert.equal(await page.locator('.settings-entry,.calm-main > .update-notice,.store-upgrade').count(),0);
  if(platform==='Web'&&language==='zh-Hans'){
   await page.getByRole('button',{name:'便笺',exact:true}).click();
   await page.locator('.scratch-panel .app-loading-spinner').waitFor();
   const pane=await page.locator('.scratch-panel').boundingBox(),spinner=await page.locator('.scratch-panel .app-loading-spinner').boundingBox();
   assert(Math.abs(pane.x+pane.width/2-spinner.x-spinner.width/2)<2,'loading horizontally centered in note');
   assert(Math.abs(pane.y+pane.height/2-spinner.y-spinner.height/2)<2,'loading vertically centered in note');
   await shot('note-loading');releaseLazy();await page.locator('.scratchpad').waitFor();
   await page.locator('.category-chip').first().click();
  }else releaseLazy();
  for(const key of ['Home','End']){
   await page.locator('.sidebar-resizer').press(key);await page.locator('.account-entry').press('ArrowDown');
   const menu=await page.locator('.account-menu-panel').boundingBox(),button=await page.locator('.account-entry').boundingBox();
   assert(Math.abs(menu.width-button.width)<1&&Math.abs(menu.x-button.x)<1);
   assert.equal(await page.locator('.account-menu-identity').count(),0);
   assert.match(await page.getByRole('menuitem').first().innerText(),/^(设置|Settings)$/);
   assert.equal(await page.locator('.account-menu-panel [role=separator]').count(),1);
   await page.keyboard.press('Escape');assert(await page.locator('.account-entry').evaluate(el=>el===document.activeElement));
  }
  await page.locator('.sidebar-resizer').press('Home');await page.locator('.account-entry').click();await shot('menu');
  const about=()=>page.getByRole('menuitem',{name:/^(关于 Synca|About Synca)$/}).click();await about();
  await page.locator('.about-panel').waitFor();
  if(platform!=='Web'){
   await page.locator('.update-current').waitFor();assert.match(await page.locator('.update-current').innerText(),/^(最新版|Up to date)$/);
   assert.equal(await page.locator('.update-notice button').count(),0);await shot('about-current');
   for(const phase of ['idle','checking','error']){
    await page.evaluate(phase=>window.fixtureUpdate({phase}),phase);await page.locator('.update-current').waitFor({state:'detached'});assert.equal(await page.locator('.store-upgrade').count(),0);
   }
   await page.evaluate(()=>window.fixtureUpdate({phase:'available',version:'1.2.2'}));
   await page.locator('.about-version .store-upgrade').waitFor();
   const links=page.locator('.store-upgrade');assert.equal(await links.count(),2);
   const destination=platform==='macOS'?'https://apps.apple.com/app/id6761647007':'https://apps.microsoft.com/detail/9PJ7VZ48QM81';
   for(const link of await links.all()){
    assert.equal(await link.getAttribute('href'),destination);assert.equal(await link.getAttribute('target'),'_blank');
    assert((await link.getAttribute('aria-label')).includes('1.2.2'));
    const style=await link.evaluate(el=>{const s=getComputedStyle(el);return {color:s.color,background:s.backgroundColor,width:el.getBoundingClientRect().width};});
    assert.equal(style.width,24);assert.equal(style.color,dark?'rgb(196, 164, 255)':'rgb(101, 54, 201)');
    const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const a=luminance(style.color),b=luminance(style.background);assert((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);
   }
   assert.equal(await page.locator('.update-current').count(),0);await shot('about-available');
   await page.locator('.settings-close').click();await page.locator('.account-entry').click();await shot('menu-upgrade');await about();
   for(const phase of ['ready','error']){await page.evaluate(phase=>window.fixtureUpdate({phase,version:'1.2.2'}),phase);assert.equal(await links.count(),2);}
   await page.evaluate(()=>window.fixtureUpdate({phase:'current'}));await page.locator('.update-current').waitFor();assert.equal(await links.count(),0);
  }else assert.equal(await page.locator('.update-notice,.update-current').count(),0);
  await page.setViewportSize({width:720,height:600});assert(await page.locator('.about-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(errors,[]);console.log('PASS',platform,language,dark?'dark':'light');checks++;await ctx.close();
 }
 console.log(`${checks} platform/theme/language scenarios passed; ${out}`);
}finally{await browser.close();await server.close();}
