// Local-only Electron smoke test. Requires `node build-ui.mjs` first.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
const { _electron } = await import(process.env.PLAYWRIGHT_MODULE || './node_modules/playwright-core/index.mjs');
const run = randomBytes(16).toString('hex');
const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'synca-keyboard-smoke-'));
const out = process.env.SYNCA_CAPTURE_DIR || path.join(stage, 'screenshots');
await fs.mkdir(out, {recursive:true});
await fs.cp(new URL('./app/', import.meta.url), stage, {recursive:true});
await fs.writeFile(path.join(stage, 'preview-build.json'), JSON.stringify({mode:'mas-preflight'}));
await fs.writeFile(path.join(stage, 'smoke-entry.cjs'), "globalThis.smokeRuntime={fs:require('node:fs/promises'),path:require('node:path')};require('./main.cjs');\n");
const metadata=JSON.parse(await fs.readFile(path.join(stage,'package.json'),'utf8'));
await fs.writeFile(path.join(stage,'package.json'),JSON.stringify({...metadata,main:'smoke-entry.cjs'}));
let app, profile;
try {
  app = await _electron.launch({executablePath:process.env.ELECTRON_PATH, args:[stage], env:{...process.env,SYNCA_PREVIEW_SMOKE_RUN:run}});
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  profile = await app.evaluate(({app}) => app.getPath('userData'));
  // Replace the offline transport with an entirely in-memory fixture. No outgoing requests.
  await app.evaluate(async ({session}, renderer) => {
    const {fs,path} = globalThis.smokeRuntime;
    const stamp='2026-11-24T00:00:00Z';
    const categories=[{id:'inbox',name:'默认',isDefault:true,color:'slate',sortOrder:0},{id:'work',name:'工作',color:'sky',sortOrder:1}].map(c=>({...c,createdAt:stamp,updatedAt:stamp}));
    let messages=[{id:'done',categoryId:'work',textContent:'整理本周的灵感记录',isCleared:true},{id:'pending',categoryId:'work',textContent:'把重要的想法留下来',isCleared:false}].map(m=>({...m,type:'text',isDeleted:false,createdAt:stamp,updatedAt:stamp}));
    globalThis.shortcutSmoke={deletes:[]};
    await session.defaultSession.protocol.unhandle('https');
    await session.defaultSession.protocol.handle('https', async req => {
      const url=new URL(req.url), p=url.pathname;
      if(url.origin!=='https://synca-testflight.invalid')return new Response(null,{status:403});
      if(p==='/messages/delete-completed'){
        const body=await req.json();globalThis.shortcutSmoke.deletes.push(body);
        messages=messages.map(m=>m.isCleared&&(!body.categoryId||m.categoryId===body.categoryId)?{...m,isDeleted:true,updatedAt:new Date().toISOString()}:m);
        return Response.json({ok:true});
      }
      if(p==='/messages')return Response.json({messages});
      if(p==='/message-categories')return Response.json({categories});
      if(p==='/me/access-status')return Response.json({email:'demo@example.invalid',accessStatus:{plan:'unlimited',isUnlimited:true,isTrial:false,todayUsed:2,todayLimit:null}});
      if(p.startsWith('/me/')||p.startsWith('/api/'))return Response.json({connections:[],operations:[],links:[]});
      if(p==='/'||/^\/assets\/[\w.-]+$/.test(p)||p==='/logo.png'){
        const file=p==='/'?'index.html':p.slice(1);
        const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'}[path.extname(file)];
        try{return new Response(await fs.readFile(path.join(renderer,file)),{headers:{'Content-Type':type||'application/octet-stream'}});}catch{return new Response(null,{status:404});}
      }
      return new Response(null,{status:404});
    });
  }, path.join(stage,'renderer'));
  await page.evaluate(() => {
    localStorage.setItem('authToken','offline-keyboard-fixture');
    localStorage.setItem('userEmail','demo@example.invalid');
    localStorage.setItem('synca.language','zh-Hans');
    localStorage.setItem('synca.appearance','light');
  });
  await page.reload();
  await page.locator('[data-message-id=pending]').waitFor();
  const native = fn => app.evaluate(fn);
  await page.locator('.account-entry').click();await page.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
  await page.getByRole('button',{name:'通用',exact:true}).click();
  const layout = () => page.locator('.settings-general').evaluate(el=>({height:el.clientHeight,content:el.scrollHeight,width:el.clientWidth,contentWidth:el.scrollWidth}));
  for(const [name,width,height,theme,language] of [
    ['mac-general-light',1040,760,'light','zh-Hans'],
    ['mac-general-dark',1040,760,'dark','zh-Hans'],
    ['mac-general-minimum',640,500,'dark','zh-Hans'],
    ['mac-general-minimum-english',640,500,'light','en'],
  ]){
    await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setSize(width,height),{width,height});
    await page.evaluate(({theme,language})=>{localStorage.setItem('synca.appearance',theme);localStorage.setItem('synca.language',language);},{theme,language});
    await page.reload();await page.locator('[data-message-id=pending]').waitFor();
    await page.locator('.account-entry').click();await page.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
    await page.getByRole('button',{name:language==='en'?'General':'通用',exact:true}).click();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const size=await layout();assert(size.height > 0, `${name} content remains scrollable`);
    assert.equal(await page.locator('.settings-shortcuts dt').count(),5);
    assert.equal(await page.locator('.shortcut-remove-button, .shortcut-fixed-row').count(),0);
    assert.equal(await page.locator('.shortcut-reset-button').count(),0);
    assert.doesNotMatch(await page.locator('.settings-shortcuts').innerText(),/仅保存在当前设备|Saved on this device|关闭窗口|隐藏应用|Close window|Hide app/);
    assert(size.contentWidth<=size.width+1);
    await page.screenshot({path:path.join(out,name+'.png')});
    console.log('PASS layout',name,size);
  }
  // Exercise the actual renderer recorder and Electron's native dispatch together.
  await app.evaluate(({app,BrowserWindow})=>{app.focus({steal:true});const w=BrowserWindow.getAllWindows()[0];w.show();w.focus();});
  const searchRecorder = page.getByRole('button', {name:/^Change Search shortcut/});
  await searchRecorder.click();
  await page.getByText('Press a shortcut for Search. Press Esc to cancel.', {exact:true}).waitFor();
  await page.keyboard.press('Meta+Shift+l');
  await page.waitForFunction(async () => (await window.syncaDesktop.shortcuts()).search === 'Shift+Meta+KeyL');
  assert.equal(await app.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('search').accelerator), 'Shift+Command+L');
  const syncRecorder = page.getByRole('button', {name:/^Change Sync shortcut/});
  await syncRecorder.click();
  await page.getByText('Press a shortcut for Sync. Press Esc to cancel.', {exact:true}).waitFor();
  await page.keyboard.press('Meta+c');
  await page.getByRole('alert').filter({hasText:'text input or editing'}).waitFor();
  assert.equal(await page.evaluate(async () => (await window.syncaDesktop.shortcuts()).sync), 'Meta+KeyR');
  await page.keyboard.press('Meta+Shift+l');
  await page.getByRole('alert').filter({hasText:'already assigned'}).waitFor();
  assert.equal(await page.evaluate(async () => (await window.syncaDesktop.shortcuts()).sync), 'Meta+KeyR');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.desk-settings').count(),1,'Escape cancels only the recorder');
  assert.equal(await page.locator('[data-recording-shortcut]').count(),0);
  await page.screenshot({path:path.join(out,'mac-custom-shortcuts.png')});
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.shortcutSmokeSearchCount = 0; window.syncaDesktop.subscribe('search', () => window.shortcutSmokeSearchCount++); });
  await app.evaluate(({BrowserWindow}) => {
    const w=BrowserWindow.getAllWindows()[0]; w.show(); w.focus();
    w.webContents.sendInputEvent({type:'keyDown',keyCode:'L',modifiers:['meta','shift']});
    w.webContents.sendInputEvent({type:'keyUp',keyCode:'L',modifiers:['meta','shift']});
  });
  await page.waitForFunction(() => window.shortcutSmokeSearchCount === 1);
  await page.locator('.message-search-field input').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.message-search-field input').waitFor({state:'detached'});
  await app.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('search').click());
  await page.waitForFunction(() => window.shortcutSmokeSearchCount === 2);
  await page.locator('.message-search-field input').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.message-search-field input').waitFor({state:'detached'});
  console.log('PASS real Electron recorder: immediate dispatch, menu, duplicate rejection and single invocation');
  await page.evaluate(() => window.syncaDesktop.shortcutChange(null,null));
  await page.keyboard.press('Escape');
  await page.locator('[data-category-id=work]').click();
  const composer=page.locator('.input-bar textarea');await composer.fill('不要丢失我的草稿');
  const menuState=()=>native(({Menu})=>{const item=Menu.getApplicationMenu().getMenuItemById('clear-completed');return {enabled:item.enabled,accelerator:item.accelerator};});
  assert.equal((await menuState()).enabled,true);
  for(const extra of [{isComposing:true},{isAutoRepeat:true}]) {
    const prevented=await app.evaluate(({BrowserWindow},extra)=>{
      let prevented=false;
      BrowserWindow.getAllWindows()[0].webContents.emit('before-input-event',{preventDefault(){prevented=true;}},{type:'keyDown',key:'Backspace',meta:true,shift:true,control:false,alt:false,...extra});
      return prevented;
    },extra);
    assert.equal(prevented, Boolean(extra.isAutoRepeat), 'IME input reaches the editor and repeats cannot fall through to native accelerators');
    assert.equal(await page.getByRole('dialog').count(),0);
  }
  await native(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.show();w.focus();w.webContents.sendInputEvent({type:'keyDown',keyCode:'Backspace',modifiers:['meta','shift']});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Backspace',modifiers:['meta','shift']});});
  await page.locator('.modal-btn-destructive').waitFor();
  assert.equal((await native(()=>globalThis.shortcutSmoke.deletes)).length,0);
  await page.keyboard.press('Escape');assert.equal(await composer.inputValue(),'不要丢失我的草稿');
  await native(({Menu})=>Menu.getApplicationMenu().getMenuItemById('clear-completed').click());
  await page.locator('.modal-btn-destructive').waitFor();
  await page.screenshot({path:path.join(out,'mac-clear-confirmation.png')});
  await page.locator('.modal-btn-destructive').click();
  await page.locator('[data-message-id=done]').waitFor({state:'detached'});
  assert.deepEqual(await native(()=>globalThis.shortcutSmoke.deletes),[{categoryId:'work'}]);
  assert.equal((await menuState()).enabled,false);
  await native(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({type:'keyDown',keyCode:'Backspace',modifiers:['meta','shift']}));
  assert.equal(await page.getByRole('dialog').count(),0);
  console.log('PASS native key and menu open confirmation; scoped clearing updates list and disables menu');
  // Zoomed text must stay reachable without horizontal clipping.
  await page.locator('.account-entry').click();await page.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();await page.getByRole('button',{name:'General',exact:true}).click();
  await native(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.25));
  await page.getByRole('button',{name:'Done',exact:true}).waitFor();
  await page.locator('.settings-shortcuts dd').last().scrollIntoViewIfNeeded();
  assert(await page.locator('.settings-shortcuts dd').last().isVisible());
  assert(await page.locator('.desk-detail-body:visible').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  console.log('PASS narrow/zoomed settings remain reachable');
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.webContents.setZoomFactor(1);w.setSize(1040,760);});
  // Hold a real OS registration to force an unavailable screenshot shortcut.
  const captureCustom = 'Control+Alt+Shift+8';
  const captureOccupied = 'Control+Alt+Shift+9';
  assert.equal(await app.evaluate(({globalShortcut}, value) => globalShortcut.register(value, () => {}),captureOccupied),true);
  const captureResult = await page.evaluate(value => window.syncaDesktop.captureShortcut(value),captureCustom);
  assert.equal(captureResult.error,false);
  await page.reload(); await page.locator('[data-message-id=pending]').waitFor();
  await page.locator('.account-entry').click(); await page.getByRole('menuitem',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'General',exact:true}).click();
  await app.evaluate(({app,BrowserWindow})=>{app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus();});
  await page.locator('[data-capture-shortcut]').click();
  await page.locator('.capture-shortcut-help').waitFor();
  await page.keyboard.press('Control+Alt+Shift+9');
  await page.locator('.capture-shortcut-error').waitFor();
  assert.equal(await page.evaluate(async () => (await window.syncaDesktop.captureSettings()).shortcut),captureCustom);
  await page.locator('.capture-shortcut-error').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'mac-screenshot-conflict.png')});
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.desk-settings').count(),1,'Screenshot recorder Escape preserves settings');
  await app.evaluate(({globalShortcut},value) => globalShortcut.unregister(value),captureOccupied);
  console.log('PASS screenshot OS registration conflict remains visible and preserves previous shortcut');
  await page.getByRole('button',{name:/^Change Search shortcut/}).click();
  await page.keyboard.press('F8');
  await page.waitForFunction(async()=> (await window.syncaDesktop.shortcuts()).search==='F8');
  const reset=page.locator('.shortcut-heading').getByRole('button',{name:'Reset defaults',exact:true});
  await reset.waitFor();
  assert.equal(await page.locator('.settings-shortcut-row button').count(),5);
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.register('Alt+Q',()=>{})),true);
  await reset.click();await page.locator('.shortcut-error').waitFor();
  assert.equal(await page.evaluate(async()=> (await window.syncaDesktop.shortcuts()).search),'F8');
  assert.equal(await page.evaluate(async()=> (await window.syncaDesktop.captureSettings()).shortcut),captureCustom);
  await app.evaluate(({globalShortcut})=>globalShortcut.unregister('Alt+Q'));
  await reset.click();await reset.waitFor({state:'detached'});
  assert.equal(await page.evaluate(async()=> (await window.syncaDesktop.shortcuts()).search),'Meta+KeyF');
  assert.equal(await page.evaluate(async()=> (await window.syncaDesktop.captureSettings()).shortcut),'Alt+Q');
  await page.screenshot({path:path.join(out,'mac-unified-reset.png')});
  console.log('PASS unified header reset preserves both settings on OS conflict and resets both when available');
  await page.evaluate(value=>window.syncaDesktop.captureShortcut(value),captureCustom);

  await page.evaluate(() => window.syncaDesktop.shortcutChange('search','Shift+Meta+KeyL'));
  await app.close(); app = null;
  app = await _electron.launch({executablePath:process.env.ELECTRON_PATH, args:[stage], env:{...process.env,SYNCA_PREVIEW_SMOKE_RUN:run}});
  const restarted = await app.firstWindow();
  await restarted.waitForFunction(() => Boolean(window.syncaDesktop?.shortcuts));
  assert.equal(await restarted.evaluate(async () => (await window.syncaDesktop.shortcuts()).search),'Shift+Meta+KeyL');
  assert.equal(await restarted.evaluate(async () => (await window.syncaDesktop.captureSettings()).shortcut),'Control+Alt+Shift+8');
  assert.equal(await app.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('search').accelerator),'Shift+Command+L');
  assert.equal(await restarted.evaluate(async () => (await window.syncaDesktop.resetShortcuts()).config.search),'Meta+KeyF');
  assert.equal(await restarted.evaluate(async () => (await window.syncaDesktop.captureSettings()).shortcut),'Alt+Q');
  console.log('PASS real Electron process restart retains custom keys; reset restores defaults');

} finally {
  if(app)await app.close();
  if(profile?.endsWith('-smoke-'+run))await fs.rm(profile,{recursive:true,force:true});
  await fs.rm(stage,{recursive:true,force:true});
}
