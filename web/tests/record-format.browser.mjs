import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width:1280,height:840}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.stack);});
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/tests/acceptance-fixture.html?lng=zh-Hans&neutralContent=1'+(dark?'&dark=1':''));
  await page.locator('[data-category-id=work]').click();
  const input=page.locator('.input-shell textarea'),expand=page.locator('.expand-record');
  const field=page.locator('.message-editor-input');
  const checkLinkPosition=async target=>{
   await target.evaluate(el=>Promise.all(el.closest('[role=dialog]').getAnimations().map(animation=>animation.finished)));
   const rect=await target.evaluate(el=>{
    const range=window.getSelection().getRangeAt(0).cloneRange();
    if(!range.collapsed)range.selectNodeContents(el);
    const boxes=Array.from(range.getClientRects());
    return {x:boxes[0].left,bottom:boxes.at(-1).bottom};
   });
   await format('link');
   const panel=await page.locator('.format-link').boundingBox();
   assert.ok(Math.abs(panel.x-rect.x)<2,JSON.stringify({panel,rect}));
   assert.ok(Math.abs(panel.y-rect.bottom-8)<2,JSON.stringify({panel,rect}));
  };
  const format=async name=>{
   const tools=page.locator('.format-bar:visible');
   const action=tools.locator('[data-format="'+name+'"]');
   if(!await action.count())await tools.locator('.format-split > [aria-expanded]').click();
   await action.click();
  };
  const primary=async tools=>{
   await tools.locator('[data-format=rule]').waitFor();
   assert.deepEqual(await tools.locator('[data-format]').evaluateAll(items=>items.map(item=>item.dataset.format)),['bold','bullet','ordered','task','quote','rule','link','code','block','clear']);
  };
  const checkDesktopDialog=async()=>{
   const dialog=page.locator('.formatted-record');
   await dialog.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
   assert.equal((await dialog.boundingBox()).width,760);
   assert.ok(Math.abs((await field.boundingBox()).height-840*.44)<1);
   assert.ok(await dialog.evaluate(el=>el.scrollHeight<=el.clientHeight));
  };
  const source='## 项目计划\n\n- 确认设计\n- 完成验收';
  await input.fill(source);
  const box=await input.boundingBox();
  assert.ok(box.x+box.width<=(await expand.boundingBox()).x);
  await expand.click();
  await field.locator('h2').waitFor();
  assert.equal(await field.locator('li').count(),2);
  await checkDesktopDialog();
  assert.equal(await field.evaluate(el=>el===document.activeElement?"focused":document.activeElement.className),"focused");
  await primary(page.locator('.message-text-editor .format-bar'));
  await page.screenshot({path:'/tmp/record-format-'+dark+'.png'});
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(),source);
  await input.fill('下周计划');
  await expand.click();await field.waitFor();
  await field.press('ControlOrMeta+a');
  await format('bold');
  await field.locator('strong').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(),'**下周计划**');
  await expand.click();await field.waitFor();
  await field.press('ControlOrMeta+a');await format('task');
  await field.locator('li input').waitFor();
  await field.locator('li input').click();
  await page.keyboard.press('Escape');
  assert.match(await input.inputValue(),/^- \[x\] /);
  const checkHeadingMenu=async select=>{
   await select.click();
   assert.deepEqual(await page.getByRole('menuitemradio').evaluateAll(options=>options.map(o=>o.dataset.level)),['0','1','2','3','4']);
   await page.keyboard.press('Escape');
  };
  const chooseHeading=async(select,level)=>{
   await select.click();
   await page.locator('.format-style [role=menuitemradio][data-level="'+level+'"]').click();
  };
  for(let level=1;level<=4;level++){
   await input.fill('标题层级');
   await expand.click();await field.waitFor();
   await checkHeadingMenu(page.locator('.format-style > button'));
   await chooseHeading(page.locator('.format-style > button'),String(level));
   await field.locator('h'+level).waitFor();
   await page.keyboard.press('Escape');
   assert.equal((await input.inputValue()).trimEnd(),'#'.repeat(level)+' 标题层级');
   await expand.click();await field.locator('h'+level).waitFor();
   await page.keyboard.press('Escape');
  }
  for(const level of [5,6]){
   const markdown='#'.repeat(level)+' 深层标题';
   await input.fill(markdown);
   await expand.click();
   await field.locator('h'+level).click();
   const select=page.locator('.message-text-editor .format-style > button');
   await checkHeadingMenu(select);
   assert.equal(await select.getAttribute('data-level'),String(level));
   await field.locator('h'+level).click();
   await page.keyboard.press('End');
   await page.keyboard.insertText('更新');
   await page.keyboard.press('Escape');
   assert.equal((await input.inputValue()).trimEnd(),markdown+'更新');
   await expand.click();
   await field.locator('h'+level).click();
   await chooseHeading(select,'0');
   await field.locator('p').filter({hasText:'深层标题更新'}).waitFor();
   await page.keyboard.press('Escape');
  }
  await input.fill('跨行文字'.repeat(20));
  await expand.click();await field.waitFor();await field.press('ControlOrMeta+a');
  await checkLinkPosition(field.locator('p').first());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await input.fill('链接文字');
  await expand.click();await field.waitFor();await field.press('ControlOrMeta+a');
  await checkLinkPosition(field.locator('p').first());
  const link=page.locator('.format-link input[type=url]');
  const label=page.locator('.format-link input:not([type])');
  assert.equal(await label.inputValue(),'链接文字');
  await label.fill('新标题');
  await link.fill('https://example.com');await link.press('Enter');
  await field.locator('a[href="https://example.com"]').waitFor();
  await field.locator('a').filter({hasText:'新标题'}).click();
  await format('link');
  assert.equal(await label.inputValue(),'新标题');
  assert.equal(await link.inputValue(),'https://example.com');
  await label.fill('链接文字');
  await link.press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(),'[链接文字](https://example.com)');
  await expand.click();
  await field.locator('a').click();
  await format('link');
  await page.locator('[data-format=unlink]').click();
  await page.keyboard.press('Escape');
  assert.equal((await input.inputValue()).trim(),'链接文字');
  await expand.click();await field.waitFor();
  await field.press('End');await checkLinkPosition(field.locator('p').first());
  assert.equal(await label.inputValue(),'');
  await link.fill('https://example.org');await link.press('Enter');
  await field.locator('a[href="https://example.org"]').filter({hasText:'https://example.org'}).waitFor();
  await page.keyboard.press('Escape');
  for(const kind of ['code','block']){
   await input.fill('npm run build');await expand.click();await field.waitFor();
   await field.press('ControlOrMeta+a');await format(kind);
   await field.locator(kind==='code'?'p code':'pre code').waitFor();
   await page.keyboard.press('Escape');
  }
  await input.fill('准备发布');
  await expand.click();await field.waitFor();
  await chooseHeading(page.locator('.format-style > button'),'2');
  await field.locator('h2').waitFor();
  await field.press('End');await field.press('Enter');
  await page.keyboard.insertText('验收完毕');
  await field.press(dark?'Meta+Enter':'Control+Enter');
  await field.waitFor({state:'detached'});
  await page.locator('[data-message-id] h2').filter({hasText:'准备发布'}).last().waitFor();
  assert.equal(await input.inputValue(),'');
  const row=page.locator('[data-message-id]').filter({hasText:'准备发布'}).last();
  await row.hover();await row.getByRole('button',{name:/编辑文本|Edit text|Edit record|^Edit$/i}).click();
  await field.locator('h2').waitFor();await checkDesktopDialog();
  await field.press('ControlOrMeta+a');await page.keyboard.insertText('新内容');
  await field.press('Control+Enter');await field.waitFor({state:'detached'});
  await page.getByText('新内容',{exact:true}).waitFor();
  await page.getByRole('button',{name:/^(资料库|Library)$/}).click();
  await input.fill('资料库配图');
  await expand.click();await field.waitFor();
  await page.locator('.record-edit-tools input').setInputFiles({name:'draft.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
  await page.locator('.message-text-editor .composer-image img').waitFor();
  await page.locator('.message-text-editor .modal-btn-cancel').click();
  await page.locator('.input-bar .composer-image img').waitFor();
  await expand.click();await field.waitFor();
  await field.press('ControlOrMeta+a');await format('italic');
  await page.locator('.message-text-editor .modal-btn-confirm').click();
  await page.locator('.composer-transfer-tools button').first().click();
  await page.locator('.expand-record:enabled').waitFor();
  assert.equal(await input.inputValue(),'*资料库配图*');
  await page.locator('.input-bar .composer-image img').waitFor();
  await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
  const note=page.locator('.scratch-content h2');
  await note.waitFor();
  const initialY=(await note.boundingBox()).y;
  const bar=page.locator('#scratch-header-formats .format-bar');
  await primary(bar);
  // Previously collapsed installations also get the permanent header toolbar.
  await page.evaluate(()=>localStorage.setItem('synca:preferences:scratch-format-expanded','false'));
  await page.reload();
  await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
  assert.equal(await page.locator('.scratch-format-toggle').count(),0);
  await primary(bar);
  await page.locator('[data-category-id=work]').click();
  await bar.waitFor({state:'detached'});
  await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
  await primary(bar);
  await note.waitFor();
  assert.equal((await note.boundingBox()).y,initialY);
  for(const width of [1280,860,640]){
   await page.setViewportSize({width,height:500});
   if(width===1280){
    await bar.locator('.format-split > [aria-expanded]').click();
    await bar.locator('[data-format=italic]').waitFor();
    await page.keyboard.press('Escape');
    continue;
   }
   const more=bar.locator('.format-more > [aria-expanded]');
   await more.click();
   await bar.locator('[data-format=clear]').waitFor();
   const popup=await bar.locator('.format-overflow').boundingBox();
   assert.ok(popup.x>=0&&popup.x+popup.width<=width);
   if(width===640){
    await bar.locator('[data-format=link]').click();
    await bar.locator('input[type=url]').waitFor();
   }
   await page.keyboard.press('Escape');
   await bar.locator('.format-overflow').waitFor({state:'hidden'});
  }
  await page.setViewportSize({width:1280,height:840});
  await page.locator('.scratch-content h2').click();
  await page.waitForTimeout(1600);
  await page.screenshot({path:'/tmp/scratch-format-'+dark+'.png'});
  await bar.locator('.format-style > button').waitFor();
  await checkHeadingMenu(bar.locator('.format-style > button'));
  for(let level=1;level<=4;level++){
   await chooseHeading(page.locator('#scratch-header-formats .format-style > button'),String(level));
   await page.locator('.scratch-content h'+level).filter({hasText:'项目配置'}).waitFor();
  }
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3')||'{}').content?.startsWith('#### 项目配置'));
  await page.getByRole('button',{name:/^(资料库|Library)$/}).click();
  await page.setViewportSize({width:640,height:500});
  await expand.click();await field.waitFor();
  const dialog=page.locator('.message-text-editor');
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await dialog.locator('.modal-btn-cancel').click();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS record formatting, drafts, send, edit and note toolbar in light and dark');
}finally{await browser.close();}
