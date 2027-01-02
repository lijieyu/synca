import { mutationScrollChecks } from './mutation-scroll.checks.mjs';
import { recordPolishChecks } from './record-polish.checks.mjs';
import { aiClientBrandChecks } from './ai-client-brand.checks.mjs';
import { aboutVersionChecks } from './about-version.checks.mjs';
import { toastPositionChecks } from './toast-position.checks.mjs';
import { keyboardShortcutChecks } from './keyboard-shortcuts.checks.mjs';
import { desktopPolishChecks } from './desktop-polish.checks.mjs';
// Run from web/: node tests/desktop-design.browser.mjs. All writes go to an isolated in-memory API.
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || '../../desktop/node_modules/playwright-core/index.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const baseline=process.env.SYNCA_BASELINE==='1';
const out=path.resolve(process.env.SYNCA_CAPTURE_DIR||'../.desktop-design-evidence',baseline?'before':'after');await fs.mkdir(out,{recursive:true});
console.log('Starting isolated Vite server');const server=await createServer({server:{host:'127.0.0.1',port:0},});await server.listen();const base=server.resolvedUrls.local[0];
console.log('Starting browser',base);const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const stamp='2026-11-20T09:00:00Z';
const seedCats=[['inbox','收件箱','slate'],['work','工作','sky'],['life','生活','mint'],['ideas','灵感','violet'],['empty','旅行计划','amber']].map(([id,name,color],i)=>({id,name,color,isDefault:i===0,sortOrder:i,createdAt:stamp,updatedAt:stamp}));
const seedRecords=[['r1','ideas','## 给想法一个落脚的地方\n\n记录的时候，不急着分类，也不用组织成完整的文章。先把脑海里的那一点火花留下来，回头再慢慢整理。\n\n> 好的工具，让人更专注于内容本身。'],['r2','work','### 本周的小目标\n\n- [x] 整理第一轮用户反馈\n- [ ] 把手机上的记录流程走一遍\n- [ ] 回看这周记下的灵感'],['r3','life','周末去公园走走。带上相机，找一家没去过的咖啡店。'],['long','life','长记录\n\n'+('沿着河边走一走，记录路上的风景。\n'.repeat(100))+'\n远处的紫藤花正在开放。'],['done','inbox','把电脑里的文件同步到手机，路上继续看。']].map(([id,categoryId,textContent],i)=>({id,categoryId,textContent,categoryName:seedCats.find(c=>c.id===categoryId).name,categoryColor:seedCats.find(c=>c.id===categoryId).color,type:'text',isCleared:id==='done',isDeleted:false,createdAt:`2026-11-20T09:0${i}:00Z`,updatedAt:stamp}));
async function fixture(width=1280,height=800,desktop=false,initialRecords=seedRecords,initialCategories=seedCats){
 const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});let messages=structuredClone(initialRecords),categories=structuredClone(initialCategories),listRequests=0,requests=[];
 await ctx.addInitScript(({desktop})=>{localStorage.setItem('authToken','desktop-design-fixture');localStorage.setItem('userEmail','demo@example.invalid');localStorage.setItem('synca.language','zh-Hans');localStorage.setItem('synca.appearance','light');if(desktop)window.syncaDesktop={platform:desktop === 'Windows' ? 'Windows' : 'macOS',version:'1.2.0',build:'87',session(){},count(){},preferences:async()=>({badge:true,ask:true,directory:'/Users/demo/Downloads'}),change:async(key,value)=>({badge:true,ask:true,directory:'',[key]:value}),subscribe:(event,listener)=>{window.addEventListener('fixture-'+event,listener);return()=>window.removeEventListener('fixture-'+event,listener)}};if(desktop==='custom'){
  const defaults={search:'Meta+KeyF',sync:'Meta+KeyR',settings:'Meta+Comma','clear-completed':'Shift+Meta+Backspace'};
  let config={...defaults},capture='Alt+Q';
  Object.assign(window.syncaDesktop,{
   fixedAppShortcuts:true,shortcuts:async()=>({...config}),shortcutChange:async(action,chord)=>{config={...config,[action]:chord};return{config:{...config}};},shortcutRecord:async()=>{},
   captureSettings:async()=>({shortcut:capture,error:false}),captureShortcut:async(value)=>{capture=value;return{shortcut:capture,error:false};},
   resetShortcuts:async()=>{if(window.fixtureResetFailure)return{error:'capture'};config={...defaults};capture='Alt+Q';return{config:{...config},capture:{shortcut:capture,error:false}};},
  });
 }},{desktop});
 await ctx.route('**/*',async route=>{const u=new URL(route.request().url()),p=u.pathname,m=route.request().method();const reply=json=>route.fulfill({json});if(u.origin!==new URL(base).origin)return route.abort();
  if(p==='/sync/state')return reply({messages:JSON.stringify(messages),categories:JSON.stringify(categories),access:'fixture',latestMessage:stamp,count:messages.filter(x=>!x.isDeleted&&!x.isCleared).length});
  if(p==='/sync/events')return route.fulfill({status:503,body:'fixture stream disabled'});
  if(p==='/me/access-status')return reply({email:'demo@example.invalid',accessStatus:{plan:'unlimited',unlimitedSource:'lifetime',isUnlimited:true,isTrial:false,todayUsed:3,todayLimit:null,storage:{usedBytes:2516582,limitBytes:1073741824,canUploadFiles:true,retentionDays:30}}});
  if(p==='/messages'&&m==='GET'){listRequests++;return reply({messages});}
  if(p==='/message-categories'&&m==='GET')return reply({categories});
  if(m!=='GET'){
   const request=route.request(),contentType=request.headers()['content-type']??'';
   const body=contentType.startsWith('multipart/form-data')
    ? Object.fromEntries(await new Response(request.postDataBuffer(),{headers:{'Content-Type':contentType}}).formData())
    : request.postDataJSON();
   requests.push({p,m,body});if(p==='/messages'){const c=categories.find(c=>c.id===body.categoryId)||categories[0];const row={...seedRecords[0],...body,id:'new-'+requests.length,categoryName:c.name,categoryId:c.id,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};messages.push(row);return reply(row);}
   if(p.startsWith('/messages/')){const row=messages.find(x=>x.id===p.split('/')[2]);Object.assign(row,body,{updatedAt:new Date().toISOString()});if(p.endsWith('/collect'))row.collectedAt=row.updatedAt;if(m==='DELETE')row.isDeleted=true;return reply(row);}
   if(p==='/message-categories/order'){categories=[categories[0],...body.categoryIds.map((id,i)=>({...categories.find(c=>c.id===id),sortOrder:i+1}))];return reply({ok:true});}return reply({});}
  if(p.startsWith('/me/')||p.startsWith('/api/ai/'))return reply({connections:[],operations:[],links:[]});return route.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(6000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.locator('[data-message-id=r1]').waitFor();return {ctx,page,errors,requests,get reads(){return listRequests}};
}
const results=[];
async function check(name,fn){if(process.env.SYNCA_CHECK_FILTER&&!new RegExp(process.env.SYNCA_CHECK_FILTER).test(name))return;try{await fn();results.push({name,passed:true});console.log('PASS',name);}catch(e){results.push({name,passed:false,error:e.message});console.error('FAIL',name,e.message);}}
try{
await check('settings detail spacing, official logo and retained confirmations', async () => {
 const f = await fixture(); const p = f.page;
 try {
  await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
  const nav = p.locator('.desk-settings nav');
  await nav.getByRole('button', {name:'分类管理', exact:true}).click();
  const add = p.locator('.settings-embedded .category-manager-add');
  await add.waitFor(); assert((await add.boundingBox()).height >= 44);
  await p.screenshot({path:path.join(out,'detail-desktop-categories-light.png')});
  await nav.getByRole('button', {name:'提交反馈', exact:true}).click();
  const logo = p.locator('#feedback-form .developer-social-logo');
  await logo.waitFor(); await logo.evaluate(el => el.decode());
  assert((await logo.evaluate(el => el.naturalWidth)) >= 256);
  await p.screenshot({path:path.join(out,'detail-desktop-feedback-light.png')});
  await nav.getByRole('button', {name:/账号与套餐/}).click();
  await p.locator('.account-panel').getByRole('button',{name:'退出登录',exact:true}).click();
  await p.getByRole('button', {name:'取消',exact:true}).last().click();
  assert(await p.locator('.account-panel').isVisible());
  await nav.getByRole('button', {name:'通用',exact:true}).click();
  await p.getByRole('combobox',{name:'外观'}).click();
  await p.getByRole('option',{name:'深色',exact:true}).click();
  await nav.getByRole('button',{name:'分类管理',exact:true}).click();
  await p.screenshot({path:path.join(out,'detail-desktop-categories-dark.png')});
  await nav.getByRole('button',{name:'关于',exact:true}).click();
  await p.locator('.developer-social-logo').evaluate(el => el.decode());
  await p.screenshot({path:path.join(out,'detail-desktop-about-dark.png')});
  assert.deepEqual(f.errors,[]);
 } finally { await f.ctx.close(); }
});
await check('sidebar scrollbar fades without moving rows or blocking the last category', async () => {
  const categories = [...seedCats];
  for (let i = categories.length; i < 30; i++) {
    categories.push({ ...seedCats[1], id: 'extra-' + i, name: '项目 ' + i, sortOrder: i });
  }
  const f = await fixture(1280, 800, false, seedRecords, categories);
  const p = f.page;
  try {
    const area = p.locator('.calm-sidebar .category-toolbar');
    const last = area.locator('[data-category-id="extra-29"]');
    const hidden = 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)';
    const color = () => area.evaluate(el => getComputedStyle(el).scrollbarColor);
    const startWidth = (await last.boundingBox()).width;
    assert(await area.evaluate(el => el.scrollHeight > el.clientHeight));
    await p.mouse.move(100, 310);
    await p.screenshot({ path: out + '/sidebar-rest.png' });
    assert.equal(await color(), hidden);
    const feedTop = await p.locator('.message-list').evaluate(el => el.scrollTop);
    await p.mouse.wheel(0, 340);
    await p.waitForFunction(hidden => {
      const el = document.querySelector('.calm-sidebar .category-toolbar');
      return el.scrollTop > 0 && getComputedStyle(el).scrollbarColor !== hidden;
    }, hidden);
    assert.equal((await last.boundingBox()).width, startWidth);
    await p.screenshot({ path: out + '/sidebar-scrolling.png' });
    await p.waitForFunction(hidden => getComputedStyle(document.querySelector('.calm-sidebar .category-toolbar')).scrollbarColor === hidden, hidden);
    assert.equal((await last.boundingBox()).width, startWidth);
    assert.equal(await p.locator('.message-list').evaluate(el => el.scrollTop), feedTop);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await area.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    const gutter = await area.evaluate(el => el.offsetWidth - el.clientWidth);
    if (gutter > 0) {
      const box = await area.boundingBox();
      await p.mouse.move(box.x + box.width - gutter / 2, box.y + box.height / 2);
      assert.notEqual(await color(), hidden);
      await p.mouse.move(100, 310);
      assert.equal(await color(), hidden);
    }
    await p.setViewportSize({ width: 640, height: 500 });
    await area.locator('[data-category-id=work]').focus();
    await p.keyboard.press('End');
    await p.waitForSelector('[data-category-id="extra-29"][aria-pressed=true]:focus');
    assert(await last.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('.category-toolbar').getBoundingClientRect().bottom));
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: out + '/sidebar-keyboard.png' });
    await p.emulateMedia({ forcedColors: 'active' });
    assert.equal(await color(), 'auto');
    assert.deepEqual(f.errors, []);
  } finally { await f.ctx.close(); }
});
await check('sidebar resizing, persistence, keyboard and narrowing',async()=>{const f=await fixture();const p=f.page;try{const grip=p.getByRole('separator');assert.equal(await grip.getAttribute('aria-valuenow'),'236');await grip.focus();await grip.press('End');assert.equal(await grip.getAttribute('aria-valuenow'),'360');await p.setViewportSize({width:800,height:700});await p.waitForFunction(()=>document.querySelector('[role=separator]').getAttribute('aria-valuenow')==='320');assert.equal(await grip.getAttribute('aria-valuenow'),'320');await p.setViewportSize({width:1280,height:800});await p.waitForFunction(()=>document.querySelector('[role=separator]').getAttribute('aria-valuenow')==='360');assert.equal(await grip.getAttribute('aria-valuenow'),'360');await p.reload();await grip.waitFor();assert.equal(await grip.getAttribute('aria-valuenow'),'360');const b=await grip.boundingBox();await p.mouse.move(b.x+4,b.y+100);await p.mouse.down();await p.mouse.move(b.x-500,b.y+100,{steps:8});await p.mouse.up();assert.equal(await grip.getAttribute('aria-valuenow'),'200');await grip.focus();await grip.press('ArrowRight');assert.equal(await grip.getAttribute('aria-valuenow'),'210');await grip.dblclick();await grip.dblclick();assert.equal(await grip.getAttribute('aria-valuenow'),'236');}finally{await f.ctx.close();}});
await check('global search preserves pinyin and late-match navigation',async()=>{const f=await fixture();const p=f.page;try{await p.locator('[data-category-id=work]').click();await p.keyboard.press('Meta+f');await p.locator('.message-search-modal').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));const box=await p.locator('.message-search-modal').boundingBox();assert.equal(await p.locator('.message-search-scopes').count(),0,'scope selector must be removed');for(const q of ['周末','zhoumo','zm']){await p.locator('.message-search-field input').fill(q);await p.locator('.message-search-result').filter({hasText:'周末去公园'}).waitFor();assert.deepEqual(await p.locator('.message-search-modal').boundingBox(),box);}await p.locator('.message-search-field input').fill('紫藤花');const hit=p.locator('.message-search-result').filter({hasText:'紫藤花'});await hit.waitFor();await hit.click();const target=p.locator('[data-message-id=long].search-target');await target.waitFor();assert.equal(await p.locator('[data-category-id=life]').getAttribute('aria-pressed'),'true');assert.equal(await target.locator('.message-expand').getAttribute('aria-expanded'),'true');const visible=await target.evaluate(el=>{const box=document.querySelector('.message-list').getBoundingClientRect();return el.getBoundingClientRect().bottom>box.top&&el.getBoundingClientRect().bottom<box.bottom+100;});assert(visible);assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}});
await check('CmdR synchronizes without navigation or losing draft and scroll',async()=>{const f=await fixture();const p=f.page;try{const input=p.locator('.input-bar textarea');await input.fill('同步保留我的草稿');await input.evaluate(el=>el.setSelectionRange(2,5));await p.locator('.message-list').evaluate(el=>el.scrollTop=35);const scroll=await p.locator('.message-list').evaluate(el=>el.scrollTop);let nav=0;p.on('framenavigated',()=>nav++);const reads=f.reads;await p.keyboard.press('Meta+r');await p.waitForFunction(()=>document.body.textContent.includes('同步成功'));assert(f.reads>reads);assert.equal(nav,0);assert.equal(await input.inputValue(),'同步保留我的草稿');assert.equal(await p.locator('.message-list').evaluate(el=>el.scrollTop),scroll);assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,5]);}finally{await f.ctx.close();}});
for(const [width,height,label] of [[1280,800,'desktop'],[640,500,'minimum']])await check(label+' presentation and settings navigation',async()=>{const f=await fixture(width,height);const p=f.page;try{await p.locator('[data-message-id=r1]').scrollIntoViewIfNeeded();await p.mouse.move(width-2,height-2);await p.screenshot({path:path.join(out,label+'-home.png')});const gear=p.locator('.category-section-heading button'),badge=p.locator('[data-category-id=work] .category-todo-badge');const gb=await gear.boundingBox(),bb=await badge.boundingBox();assert(Math.abs(gb.x+gb.width/2-bb.x-bb.width/2)<1,'category management must align with count column');const row=p.locator('[data-message-id=r1]');const h=(await row.boundingBox()).height;assert.equal(await row.locator('.actions').evaluate(el=>getComputedStyle(el).opacity),'0');await row.hover();assert.equal((await row.boundingBox()).height,h);await row.locator('.actions button').first().focus();await p.waitForFunction(()=>getComputedStyle(document.querySelector('[data-message-id=r1] .actions')).opacity==='1');assert.equal(await row.locator('.actions').evaluate(el=>getComputedStyle(el).opacity),'1');await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();await p.locator('.desk-settings').waitFor();await p.screenshot({path:path.join(out,label+'-settings.png')});await p.locator('.desk-settings nav').getByRole('button',{name:'提交反馈',exact:true}).click();await p.locator('#feedback-form').waitFor();assert.equal(await p.locator('#feedback-form a[href*="xiaohongshu"]').count(),1);await p.locator('#feedback-form textarea').fill('保留草稿');await p.locator('.desk-settings nav').getByRole('button',{name:/账号与套餐/}).click();await p.getByRole('button',{name:'继续编辑',exact:true}).click();assert.equal(await p.locator('#feedback-form textarea').inputValue(),'保留草稿');await p.locator('#feedback-form textarea').fill('');await p.locator('.desk-settings nav').getByRole('button',{name:/账号与套餐/}).click();await p.locator('.account-panel').waitFor();await p.locator('.desk-settings nav').getByRole('button',{name:'通用',exact:true}).click();await p.getByRole('combobox',{name:'外观'}).click();await p.getByRole('option',{name:'深色',exact:true}).click();await p.screenshot({path:path.join(out,label+'-dark-settings.png')});await p.locator('.settings-close').click();await p.screenshot({path:path.join(out,label+'-dark-home.png')});assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.category-switcher,.desktop-account,.calm-main,.desk-detail-body')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className)),[]);assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}});
await check('category drafts/caret, IME, task toggle and editor preservation',async()=>{const f=await fixture();const p=f.page;try{const input=p.locator('.input-bar textarea');await p.locator('[data-category-id=work]').click();await input.fill('工作草稿的光标');await input.evaluate(el=>{el.setSelectionRange(2,4);el.dispatchEvent(new Event('select',{bubbles:true}));});await p.locator('[data-category-id=life]').click();await input.fill('生活草稿');await p.locator('[data-category-id=work]').click();assert.equal(await input.inputValue(),'工作草稿的光标');assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,4]);const writes=f.requests.length;await input.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});assert.equal(f.requests.length,writes);const task=p.locator('[data-message-id=r2] input[type=checkbox]').nth(1);await task.click();await p.waitForFunction(()=>document.querySelector('[data-message-id=r2] input[aria-label="把手机上的记录流程走一遍"]').checked);assert(f.requests.some(r=>r.body?.textContent?.includes('- [x] 把手机上的记录流程走一遍')));await p.locator('[data-message-id=r2]').hover();await p.locator('[data-message-id=r2] button[aria-label="编辑文本"]').click();await p.locator('.message-editor-input').press('ControlOrMeta+a');await p.keyboard.insertText('编辑中保留的内容');await p.keyboard.press('Meta+r');assert.equal(await p.locator('.message-editor-input').textContent(),'编辑中保留的内容');await p.locator('.message-editor-input').press('Control+Enter');await p.locator('.message-editor-input').waitFor({state:'detached'});await p.locator('[data-message-id=r2]').getByText('编辑中保留的内容',{exact:true}).waitFor();}finally{await f.ctx.close();}});
await check('category keyboard and manager drag ordering persist',async()=>{const f=await fixture();const p=f.page;try{await p.locator('[data-category-id=work]').focus();await p.keyboard.press('Alt+ArrowDown');await p.waitForFunction(()=>document.querySelector('.category-switcher [data-sort-id]')?.getAttribute('data-sort-id')==='life');assert(f.requests.some(r=>r.p==='/message-categories/order'&&r.body.categoryIds[0]==='life'));await p.locator('.category-section-heading button').click();await p.locator('.category-manager-row').first().waitFor();const before=await p.locator('.category-manager-row[data-sort-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.sortId));const handle=p.locator('.category-manager-row[data-sort-id]').first().locator('.category-sort-handle');await handle.hover();const first=await handle.boundingBox(),last=await p.locator('.category-manager-row[data-sort-id]').nth(2).boundingBox();await p.mouse.down();await p.mouse.move(first.x+first.width/2,last.y+last.height/2,{steps:15});await p.mouse.up();await p.waitForFunction(id=>document.querySelector('.category-manager-row[data-sort-id]')?.getAttribute('data-sort-id')!==id,before[0]);const refreshed=p.waitForResponse('**/me/access-status');await p.locator('.settings-close').click();await p.locator('.desk-settings').waitFor({state:'detached'});assert(f.requests.filter(r=>r.p==='/message-categories/order').length>=2);await (await refreshed).finished();await p.reload();await p.locator('.category-switcher [data-sort-id]').first().waitFor();assert.notEqual(await p.locator('.category-switcher [data-sort-id]').first().getAttribute('data-sort-id'),before[0]);}finally{await f.ctx.close();}});
for(const width of [320,390])await check('mobile '+width+' existing drawer/settings remain reachable',async()=>{const f=await fixture(width,844);const p=f.page;try{assert.equal(await p.locator('.header-actions button').count(),3);await p.locator('.mobile-category-trigger').click();await p.locator('.account-entry').click();await p.locator('.settings-identity').waitFor();await p.screenshot({path:path.join(out,'mobile-'+width+'-settings.png')});assert.equal(await p.locator('.settings-entry').count(),0);await p.locator('.settings-close').click();await p.locator('.desk-settings').waitFor({state:'detached'});assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}});
await check('mobile category search remains scoped until desktop migration',async()=>{const f=await fixture(390,844);const p=f.page;try{await p.locator('.mobile-category-trigger').click();await p.locator('[data-category-id=work]').click();await p.keyboard.press('Meta+f');const scopes=p.locator('.message-search-scopes');await scopes.waitFor();await p.getByRole('searchbox').fill('周末');await p.locator('.message-search-result').filter({hasText:'周末去公园'}).waitFor();await scopes.getByRole('button').nth(1).click();await p.waitForFunction(()=>document.querySelector('.message-search-results')?.getAttribute('aria-busy')==='false' && !document.querySelector('.message-search-result'));await p.setViewportSize({width:1280,height:800});await scopes.waitFor({state:'detached'});await p.locator('.message-search-result').filter({hasText:'周末去公园'}).waitFor();assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}});
await check('minimum-window settings subpages, long English labels and keyboard focus',async()=>{const f=await fixture(640,500);const p=f.page;try{await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();for(const [name,file] of [['分类管理','categories'],['连接 AI','ai'],['提交反馈','feedback'],['关于','about']]){await p.locator('.desk-settings nav').getByRole('button',{name,exact:true}).click();await p.locator('.settings-title h2').filter({hasText:name}).waitFor();if(file==='ai')await p.locator('.ai-tutorial').waitFor();await p.screenshot({path:path.join(out,'minimum-'+file+'.png')});const box=await p.locator('.desk-settings').boundingBox();assert(box.x>=0&&box.y>=0&&box.x+box.width<=640&&box.y+box.height<=500);const close=await p.locator('.settings-close').boundingBox();assert(close.x+close.width<=box.x+box.width&&close.y>=box.y);assert.deepEqual(await p.locator('.desk-detail-body').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length&&n.scrollWidth>n.clientWidth+2).map(n=>n.dataset.settingsAction)),[]);}await p.locator('.desk-settings nav').getByRole('button',{name:'通用',exact:true}).click();await p.getByRole('combobox',{name:'语言'}).click();await p.getByRole('option',{name:'English',exact:true}).click();await p.screenshot({path:path.join(out,'minimum-english.png')});await p.locator('.settings-close').focus();await p.keyboard.press('Tab');assert(await p.locator('.desk-settings').evaluate(el=>el.contains(document.activeElement)));assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}});
await aboutVersionChecks({fixture,check,assert,out});
await toastPositionChecks({fixture,check,assert,out});
await desktopPolishChecks({fixture,check,assert,out});
await keyboardShortcutChecks({fixture,check,assert,out});
await aiClientBrandChecks({fixture,check,assert,out});
await recordPolishChecks({fixture,check,assert,out});
await mutationScrollChecks({fixture,check,assert,out});
await fs.writeFile(path.join(out,'results.json'),JSON.stringify({date:new Date().toISOString(),baseline,results},null,2));
}finally{await browser.close();await server.close();}
if(results.some(x=>!x.passed))process.exitCode=1;
