import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';

const server=await createServer({configFile:'tests/markdown-fixture.vite.config.ts',server:{host:'127.0.0.1',port:0}});
await server.listen();
const origin=new URL(server.resolvedUrls.local[0]).origin;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const source=['## 周会记录','确认**上线范围**与排期','[查看原稿](https://example.org/design)','![样图](synca-image:'+a+') ![流程](synca-image:'+b+')','最后一段'].join('\n\n');
try {
 const page=await browser.newPage({viewport:{width:1100,height:810}});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(3800);
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await page.addInitScript(content=>{
  localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content,revision:1,updatedAt:'2026-12-20T00:00:00Z'}));
  // Leave the host clipboard and real download directories untouched.
  window.actions=[];
  window.noteDesktop=platform=>({platform,nativeAttachmentSave:true,session(){},count(){},
   subscribe:()=>()=>{},clearCompletedAvailable(){},preferences:async()=>({ask:true}),
   copyRecord:async data=>window.actions.push(['copy',data.attachment.url]),
   attachmentAction:async(id,file)=>window.actions.push([id,file.url])});
  if(new URLSearchParams(location.search).has('windows'))window.syncaDesktop=window.noteDesktop('Windows');
  Object.defineProperty(navigator,'clipboard',{value:{
   writeText:async text=>window.actions.push(['text',text]),
   write:async items=>{const item=items[0];window.actions.push(['write',item.types.includes('text/plain')?await (await item.getType('text/plain')).text():'image']);},
   read:async()=>[{types:['text/plain'],getType:async()=>new Blob(['**插入文字**'],{type:'text/plain'})}],
  }});
  window.open=(url)=>window.actions.push(['open',url]);
 },source);
 await page.goto(origin+'/tests/acceptance-fixture.html?lng=zh-Hans');
 await page.evaluate(async()=>{
  const {api}=await import('/src/api/client.ts');
  api.downloadProtectedFile=async(url,name)=>window.actions.push(['download',url,name]);
 });
 const editor=page.locator('.scratchpad .scratch-editor');
 const menu=page.locator('[role=menu].record-context-menu');
 const actions=()=>menu.locator('button').evaluateAll(btns=>btns.map(b=>b.dataset.action));
 const last=()=>page.evaluate(()=>window.actions.at(-1));
 const act=id=>menu.locator('[data-action="'+id+'"]').click();
 const open=async target=>{
  await target.click({button:'right'});
  await menu.waitFor();assert.equal(await menu.count(),1);
 };
 const select=async target=>{
  await target.evaluate(el=>{el.closest('[contenteditable=true]').focus();const r=document.createRange();r.selectNodeContents(el);
   const s=getSelection();s.removeAllRanges();s.addRange(r);});
  await page.waitForTimeout(50);
 };
 await page.getByRole('button',{name:'便笺',exact:true}).click();
 const photos=editor.locator('img.markdown-owned-image'),bold=editor.locator('strong').first(),link=editor.locator('a').first();
 await photos.nth(1).waitFor();
 // An ordinary click opens exactly once. Selecting or editing the link must not navigate.
 const opens=()=>page.evaluate(()=>window.actions.filter(([type])=>type==='open'));
 await link.click();
 assert.deepEqual(await opens(),[['open','https://example.org/design']]);
 assert.deepEqual(await link.evaluate(el=>{
  const style=getComputedStyle(el);
  const row=document.createElement('div'),sample=document.createElement('a');
  row.className='message-content';sample.className='message-link';row.append(sample);el.closest('.scratchpad').append(row);
  const sameColor=style.color===getComputedStyle(sample).color;
  row.remove();
  return [sameColor,style.textDecorationLine,style.cursor];
 }),[true,'none','pointer']);
 const bounds=await link.boundingBox();
 await page.mouse.move(bounds.x+2,bounds.y+bounds.height/2);await page.mouse.down();
 await page.mouse.move(bounds.x+bounds.width-3,bounds.y+bounds.height/2,{steps:10});await page.mouse.up();
 assert.ok(await page.evaluate(()=>getSelection().toString().length>0));
 assert.equal((await opens()).length,1);
 await page.keyboard.press('ArrowRight');
 await open(photos.nth(1));
 assert.deepEqual(await actions(),['copyImage','save','openAttachment','delete']);
 await act('save');
 assert.ok((await last())[1].includes(b));
 await open(photos.nth(1));await act('openAttachment');
 await page.locator('.image-preview-stage img').waitFor();
 await page.keyboard.press('Escape');await page.locator('.image-preview').waitFor({state:'hidden'});
 await photos.nth(1).focus();await page.keyboard.press('Shift+F10');
 await menu.waitFor();await page.keyboard.press('End');await page.keyboard.press('Enter');
 await photos.nth(1).waitFor({state:'detached'});
 assert.ok((await photos.first().getAttribute('data-preview-url')).includes(a));
 const tail=editor.locator('p').filter({hasText:'最后一段'});
 await open(tail);
 assert.deepEqual(await actions(),['undo','redo','paste','insertImage','selectAll']);
 await act('undo');await photos.nth(1).waitFor();
 await open(tail);await act('redo');await photos.nth(1).waitFor({state:'detached'});
 await open(tail);await act('undo');await photos.nth(1).waitFor();
 for(const platform of ['macOS','Windows']){
  await page.evaluate(platform=>{window.syncaDesktop=window.noteDesktop(platform);},platform);
  await open(photos.nth(1));
  assert.deepEqual(await actions(),['copyImage','save','saveAs','reveal',platform==='macOS'?'preview':'openAttachment','delete']);
  await act('copyImage');assert.equal((await last())[0],'copy');assert.ok((await last())[1].includes(b));
  for(const id of ['saveAs','reveal',...platform==='macOS'?['preview']:[]]){
   await open(photos.first());await act(id);assert.equal((await last())[0],id);assert.ok((await last())[1].includes(a));
  }
 }
 await page.evaluate(()=>delete window.syncaDesktop);
 // Clearing a full heading uses the same block reset as the toolbar.
 const heading=editor.locator('h2');
 await heading.click();await page.keyboard.press('Home');await page.keyboard.press('Shift+ArrowRight');
 await page.keyboard.press('Shift+F10');await menu.waitFor();await act('clear');
 assert.equal(await heading.innerText(),'周会记录','a partial selection must not restyle a whole heading');
 await select(heading);await page.keyboard.press('Shift+F10');await menu.waitFor();
 await act('clear');await heading.waitFor({state:'detached'});
 assert.equal(await editor.locator('p').first().innerText(),'周会记录');
 await open(tail);await act('undo');await heading.waitFor();
 await select(link);await open(link);
 assert.equal(await menu.locator('[data-action=addLink]').innerText(),'编辑链接…');
 await page.keyboard.press('Escape');
 // A selection only owns a right click when the pointer is inside it.
 await select(bold);await open(tail);
 assert.ok(!(await actions()).includes('cut'));
 const picker=page.waitForEvent('filechooser');await act('insertImage');
 await (await picker).setFiles([]);
 const target=await bold.boundingBox(),y=target.y+target.height/2;
 await page.mouse.move(target.x+1,y);await page.mouse.down();
 await page.mouse.move(target.x+target.width-1,y,{steps:8});await page.mouse.up();
 assert.equal(await page.evaluate(()=>getSelection().toString()),'上线范围');
 await open(bold);
 assert.deepEqual(await actions(),['cut','copy','copyPlain','paste','addLink','clear','selectAll']);
 await page.locator('.note-statistics-trigger',{hasText:'4 / '}).waitFor();
 const selectedBox=await bold.boundingBox();
 assert.ok((await menu.boundingBox()).y>selectedBox.y+selectedBox.height,'text menu clears the selected line');
 await act('copyPlain');assert.deepEqual(await last(),['text','上线范围']);
 await select(bold);await open(bold);await act('copy');
 await page.waitForFunction(()=>window.actions.at(-1)?.[0]==='write');
 assert.deepEqual(await last(),['write','**上线范围**']);
 // Never delete a selection when the clipboard was denied, or if focus moved
 // before an asynchronous write resolved.
 await page.evaluate(()=>{
  window.normalClipboard={...navigator.clipboard};
  navigator.clipboard.write=async()=>{throw new DOMException('No permission','NotAllowedError')};
 });
 await select(bold);await open(bold);await act('cut');
 await page.locator('.app-toast[role=alert]').waitFor();
 assert.equal(await bold.innerText(),'上线范围');
 await page.evaluate(()=>navigator.clipboard.write=()=>new Promise(resolve=>{window.finishWrite=resolve}));
 await select(bold);await open(bold);await act('cut');
 await tail.click();
 await page.evaluate(()=>{window.finishWrite();Object.assign(navigator.clipboard,window.normalClipboard)});
 assert.equal(await bold.innerText(),'上线范围');
 await page.evaluate(()=>navigator.clipboard.read=async()=>{throw new DOMException('No permission','NotAllowedError')});
 await open(tail);await act('paste');
 await page.locator('.app-toast[role=alert]',{hasText:/按 .*V 粘贴/}).waitFor();
 await page.evaluate(()=>navigator.clipboard.read=()=>new Promise(resolve=>{window.finishRead=resolve}));
 await open(tail);await act('paste');await bold.click();
 await page.evaluate(()=>{window.finishRead([{types:['text/plain'],getType:async()=>new Blob(['过期粘贴'])}]);
  Object.assign(navigator.clipboard,window.normalClipboard)});
 assert.doesNotMatch(await editor.innerText(),/过期粘贴/);
 await select(bold);await open(bold);await act('cut');
 await bold.waitFor({state:'detached'});assert.match(await editor.innerText(),/确认与排期/);
 await open(tail);await act('undo');await bold.waitFor();
 await select(bold);await open(bold);await act('addLink');
 const address=page.locator('.format-link input[type=url]');
 await address.waitFor();assert.equal(await page.locator('.format-link input').first().inputValue(),'上线范围');
 await address.press('Escape');await address.waitFor({state:'hidden'});
 await open(link);assert.deepEqual(await actions(),['openLink','copyLink','editLink','unlink']);
 await act('copyLink');assert.deepEqual(await last(),['text','https://example.org/design']);
 assert.equal((await opens()).length,1,'The context menu must not also open the link');
 await open(link);await act('openLink');assert.deepEqual(await last(),['open','https://example.org/design']);
 await open(link);await act('editLink');assert.equal(await address.inputValue(),'https://example.org/design');
 await address.fill('https://example.org/update');await address.press('Enter');
 assert.equal(await link.getAttribute('href'),'https://example.org/update');
 await tail.click();await open(link);await act('unlink');
 assert.equal(await editor.locator('a').count(),0);assert.match(await editor.innerText(),/查看原稿/);
 await select(bold);await open(bold);await act('clear');assert.equal(await editor.locator('strong').count(),0);
 await open(tail);await act('paste');await editor.locator('strong',{hasText:'插入文字'}).waitFor();
 await open(tail);await act('selectAll');
 assert.match(await page.evaluate(()=>getSelection().toString()),/周会记录/);
 await page.keyboard.press('Shift+F10');await menu.waitFor();await page.keyboard.press('Escape');
 assert.ok(await editor.evaluate(el=>document.activeElement===el));assert.match(await page.evaluate(()=>getSelection().toString()),/周会记录/);
 await page.evaluate(()=>navigator.clipboard.read=async()=>[{
  types:['image/png'],getType:async()=>new Promise(resolve=>document.createElement('canvas').toBlob(resolve)),
 }]);
 await open(tail);await act('paste');await photos.nth(2).waitFor();
 await open(tail);await act('undo');await photos.nth(2).waitFor({state:'detached'});
 await page.evaluate(()=>Object.assign(navigator.clipboard,window.normalClipboard));
 await page.setViewportSize({width:460,height:470});await open(photos.first());
 const box=await menu.boundingBox();assert.ok(box.x>=7&&box.y>=7&&box.x+box.width<=453&&box.y+box.height<=463);
 await page.mouse.click(8,8);await menu.waitFor({state:'hidden'});
 await tail.click();await page.keyboard.press('End');
 for(let i=0;i<12;i++)await page.keyboard.press('Enter');
 await page.keyboard.insertText('窗口底部');
 const bottom=editor.locator('p').filter({hasText:'窗口底部'});
 await bottom.scrollIntoViewIfNeeded();await open(bottom);
 const popup=await menu.boundingBox(),line=await bottom.boundingBox();
 assert.ok(popup.y+popup.height<line.y,'low lines open upwards');
 await page.keyboard.press('Escape');
 for(const [lang,title,folder] of [['en','Scratchpad','Show in Folder'],['zh-Hant','便箋','在資料夾中顯示']]){
  await page.setViewportSize({width:1100,height:820});
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear()});
  await page.goto(origin+'/tests/acceptance-fixture.html?lng='+lang+'&dark=1&windows=1');
  // An ordinary feed image keeps the record menu, including record-level actions.
  const record=page.locator('[data-message-id="mixed-images"] img.markdown-owned-image[data-preview-url]').first();
  await record.waitFor();await page.waitForLoadState('networkidle');
  await record.scrollIntoViewIfNeeded();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await open(record);
  assert.equal(await menu.getAttribute('data-scratchpad'),null);
  const feedActions=await actions();
  assert.ok(feedActions.includes('copyImage')&&feedActions.includes('complete')&&feedActions.includes('category'),feedActions.join(','));
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:title,exact:true}).click();await photos.first().waitFor();
  await page.setViewportSize({width:390,height:460});
  await open(photos.first());
  assert.equal(await menu.locator('[data-action=reveal]').innerText(),folder);
  assert.equal(await menu.locator('[data-action=preview]').count(),0);
  assert.ok(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth-7));
  await page.keyboard.press('Escape');await open(tail);
  assert.equal(await menu.locator('[data-action=paste] kbd').innerText(),'Ctrl+V');
  assert.equal(await menu.locator('[data-action=redo] kbd').innerText(),'Ctrl+Y');
  assert.doesNotMatch(await menu.innerText(),/note_menu\./);
  await page.keyboard.press('Escape');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS note context menus, per-image targeting, editing, rich/plain clipboard, links, undo, keyboard and bounds');
}finally{await browser.close();await server.close();}
