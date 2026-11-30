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
 const url=server.resolvedUrls.local[0]+'tests/acceptance-fixture.html?neutralContent=1';
 await fs.writeFile(path.join(stage,'main.cjs'),`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(stage,'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({width:1120,height:800,titleBarStyle:'hiddenInset',webPreferences:{contextIsolation:true,nodeIntegration:false}});w.loadURL(${JSON.stringify(url)});});`);
 app=await _electron.launch({args:[path.join(stage,'main.cjs')]});
 const page=await app.firstWindow();page.setDefaultTimeout(8000);
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.locator('.account-entry').waitFor();
 await page.evaluate(async()=>{const {default:i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('zh-Hans');});
 const css=await fs.readFile('desktop/ui/window.css','utf8');
 for(const platform of ['mac-window','win-window','web'])for(const dark of [false,true]){
  await page.setViewportSize({width:dark ? 1120 : 1440,height:800});
  await page.evaluate(({platform,dark})=>{document.documentElement.classList.remove('mac-window','win-window');if(platform!=='web')document.documentElement.classList.add(platform);document.documentElement.dataset.appearance=dark?'dark':'light';},{platform,dark});
  if(!await page.locator('#native-window-style').count())await page.addStyleTag({content:css}).then(s=>s.evaluate(el=>el.id='native-window-style'));
  const inline = page.locator('.inline-library-toggle');
  await page.locator('.category-chip').filter({hasText:'Work'}).click();
  await page.waitForFunction(() => {
   const feed = document.querySelector('.message-list');
   return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 5;
  });
  const libraryRow = page.locator('#inline-library-records [data-message-id="library"]');
  assert.equal(await libraryRow.locator('.message-copy').count(), 1, 'reuse the library row actions');
  assert.equal(await libraryRow.getByRole('button',{name:/^(标记完成|取消完成)$/}).count(), 0);
  assert.match(await page.locator('.stream-summary').textContent(), /18 条待处理/);
  await page.locator('.message-list').hover();
  await page.mouse.wheel(0, -5000);
  await inline.waitFor();
  assert.equal(await inline.getAttribute('aria-expanded'), 'true');
  const streamLeft = await page.evaluate(() => {
   const selectors = ['.inline-library-toggle > svg:first-child',
    '#inline-library-records .message-content', '[data-message-id="record-0"] .message-content',
    '.calm-main .input-bar'];
   return selectors.map(selector => document.querySelector(selector).getBoundingClientRect().left);
  });
  assert(Math.max(...streamLeft)-Math.min(...streamLeft)<1,
   `${platform}: library lock, both record bodies and composer share the left edge: ${streamLeft}`);
  const titleInset = await page.locator('.stream-heading h1').evaluate(title => {
   const header = title.closest('header');
   return title.getBoundingClientRect().left - header.getBoundingClientRect().left;
  });
  assert([28,32].includes(titleInset), 'category title uses the original header inset');
  const restingColor = await inline.evaluate(button => getComputedStyle(button).color);
  await inline.hover();
  const hover = await inline.evaluate(button => {
   const style = getComputedStyle(button);
   return {background:style.backgroundColor, color:style.color, fontSize:style.fontSize,
    width:button.offsetWidth, columnWidth:button.parentElement.clientWidth};
  });
  assert.equal(hover.background, 'rgba(0, 0, 0, 0)', 'hover does not paint a bar');
  assert.notEqual(hover.color, restingColor, 'hover emphasizes the label');
  assert.equal(hover.fontSize, '13px');
  assert(hover.width < hover.columnWidth, 'hit area follows the label');
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'-inline-library.png')});
  await inline.press('Space');
  assert.equal(await inline.evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
  assert.equal(await inline.getAttribute('aria-expanded'), 'false');
  assert.equal(await libraryRow.count(), 0);
  assert.equal(await page.locator('[data-message-id="record-0"]').count(), 1);
  await inline.click();
  assert.equal(await libraryRow.count(), 1);
  await page.locator('.category-chip').filter({hasText:'Ideas'}).click();
  assert.equal(await inline.count(), 0);
  await page.locator('.category-all').click();
  assert.equal(await inline.count(), 0);
  await page.getByRole('button',{name:/^(资料库|Library)$/}).click();
  const trigger=page.locator('.collection-heading .category-assignment-trigger');
  const header=page.locator('.calm-main > .header');
  const syncToast=page.locator('.app-toast:visible').filter({hasText:'同步成功'});
  await header.getByRole('button',{name:'同步',exact:true}).click();
  await syncToast.waitFor();
  const toastBounds=await syncToast.boundingBox(),headerBounds=await header.boundingBox();
  const viewport=page.viewportSize();
  assert(Math.abs(toastBounds.x+toastBounds.width/2-viewport.width/2)<1,'library toast is centered across the window');
  assert(Math.abs(toastBounds.y+toastBounds.height/2-headerBounds.y-headerBounds.height/2)<1,
   `${platform}: library sync toast must stay on the header centerline`);
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'-library-toast.png')});
  await syncToast.waitFor({state:'hidden'});
  if(platform!=='web'){
   assert.equal(await page.locator('.calm-main > .header').evaluate(el=>getComputedStyle(el).getPropertyValue('app-region')),'drag','header blank area still drags window');
   assert.equal(await trigger.evaluate(el=>getComputedStyle(el).getPropertyValue('app-region')),'no-drag',platform+' category must be excluded from native window dragging');
  }
  assert.equal(await trigger.locator('.library-count-badge').textContent(),'1');
  assert.match(await trigger.getAttribute('aria-label'),/1 saved record|1 条资料|1 筆資料/);
  await trigger.click();await page.getByRole('menu').waitFor();
  assert.deepEqual(await page.locator('.library-menu-count').allTextContents(),['1','','1','']);
  const names=await page.locator('.category-assignment-menu .category-menu-label').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().left));
  assert(Math.max(...names)-Math.min(...names)<1,'all-category and category names align');
  const menuPadding=await page.getByRole('menu').evaluate(el=>getComputedStyle(el).paddingTop);
  assert.equal(menuPadding,'8px');
  const geometry=await page.locator('.category-assignment-menu').evaluate(menu=>{
   const row=menu.querySelector('button');const icon=row.querySelector('.category-menu-icon');
   return {inset:icon.getBoundingClientRect().left-menu.getBoundingClientRect().left-menu.clientLeft,
    iconWidth:icon.getBoundingClientRect().width, overview:!!icon.querySelector('svg'),
    rightPadding:getComputedStyle(row).paddingRight};
  });
  assert.deepEqual(geometry,{inset:20,iconWidth:16,overview:true,rightPadding:'8px'});

  const columns=await page.locator('.library-menu-count').evaluateAll(els=>els.filter(el=>el.textContent).map(el=>el.getBoundingClientRect().right));
  assert(Math.max(...columns)-Math.min(...columns)<1,'menu numbers align independently of checkmarks');
  await page.getByRole('menuitemradio').last().click();
  assert.equal(await trigger.locator('.library-count-badge').textContent(),'0','selected empty category shows zero');
  assert.match(await trigger.getAttribute('aria-label'),/0 saved records|0 条资料|0 筆資料/);
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await trigger.press('ArrowDown');await page.getByRole('menu').waitFor();
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'.png')});
  await page.keyboard.press('Escape');assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  assert(await trigger.evaluate(el=>el===document.activeElement),'Escape returns focus');
  await trigger.click();await page.getByRole('menuitemradio').filter({hasText:'Work'}).click();
  assert.equal(await trigger.locator('.library-count-badge').textContent(),'1');
  assert.match(await trigger.getAttribute('aria-label'),/1 saved record|1 条资料|1 筆資料/);
  await trigger.click();await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'-counts.png')});await page.getByRole('menuitemradio').first().click();
  const neutral=async root=>{
   for(const selector of ['pre','p code','th']){
    const color=await root.locator(selector).first().evaluate(el=>getComputedStyle(el).backgroundColor);
    const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number);
    assert.equal(rgb[0],rgb[1],selector+' uses neutral background');assert.equal(rgb[1],rgb[2]);
   }
  };
  await neutral(page.locator('[data-message-id="library"]'));
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'-content.png')});
  await page.getByRole('button',{name:'便笺',exact:true}).click();
  await page.locator('.scratch-editor pre').waitFor();await neutral(page.locator('.scratch-editor'));
  await page.screenshot({path:path.join(out,platform+'-'+(dark?'dark':'light')+'-note.png')});
  console.log('PASS',platform,dark?'dark':'light','click, select, keyboard and drag regions');
 }
 await page.getByRole('button',{name:'资料库',exact:true}).click();
 const trigger=page.locator('.collection-heading .category-assignment-trigger');
 await trigger.click();await page.getByRole('menuitemradio').filter({hasText:'Work'}).click();
 await page.locator('.input-bar textarea').fill('Library count mutation acceptance');
 await page.locator('.send-btn').click();
 await page.waitForFunction(()=>document.querySelector('.collection-heading .library-count-badge')?.textContent==='2');
 await trigger.click();assert.deepEqual(await page.locator('.library-menu-count').allTextContents(),['2','','2','']);
 await page.keyboard.press('Escape');
 const newRow=page.locator('[data-message-id]').filter({hasText:'Library count mutation acceptance'});
 await newRow.locator('.category-assignment-trigger').click();await page.getByRole('menuitemradio').filter({hasText:'Ideas'}).click();
 await page.waitForFunction(()=>document.querySelector('.collection-heading .library-count-badge')?.textContent==='1');
 await trigger.click();assert.deepEqual(await page.locator('.library-menu-count').allTextContents(),['2','','1','1']);
 await page.getByRole('menuitemradio').first().click();
 assert.equal(await trigger.locator('.library-count-badge').textContent(),'2');
 await page.emulateMedia({colorScheme:'dark'});
 await page.evaluate(()=>document.documentElement.dataset.appearance='dark');
 const explicitDark=await trigger.locator('.library-count-badge').evaluate(el=>getComputedStyle(el).backgroundColor);
 await page.evaluate(()=>document.documentElement.dataset.appearance='system');
 assert.equal(await trigger.locator('.library-count-badge').evaluate(el=>getComputedStyle(el).backgroundColor),explicitDark,'system dark badge matches explicit dark');
 console.log('PASS library send and category reassignment update header, per-category and total counts');
 await page.setViewportSize({width:1030,height:800});
 await page.evaluate(async()=>{
  const {default:i18n}=await import('/src/i18n.ts');
  await i18n.changeLanguage('en');
  document.documentElement.classList.add('mac-window');
  document.documentElement.dataset.appearance='dark';
 });
 await page.locator('[data-category-id=work]').click();
 const narrowHeader=page.locator('.calm-main>.header');
 await narrowHeader.locator('h1').evaluate(el=>{el.textContent='TinyWorks';});
 await narrowHeader.getByRole('button',{name:'Sync',exact:true}).click();
 const narrowToast=page.locator('.app-toast:visible').filter({hasText:'Synced'});
 await narrowToast.waitFor();
 const notice=await narrowToast.boundingBox(),bar=await narrowHeader.boundingBox();
 assert(Math.abs(notice.x+notice.width/2-515)<1 && Math.abs(notice.y+notice.height/2-bar.y-bar.height/2)<1,
  'windowed Electron sync stays centered on the header');
 await page.screenshot({path:path.join(out,'mac-window-dark-english-sync.png'),animations:'disabled'});
 console.log('PASS windowed Electron English sync toast placement');
 console.log('Screenshots:',out);
} finally {if(app)await app.close();await server.close();await fs.rm(stage,{recursive:true,force:true});}
