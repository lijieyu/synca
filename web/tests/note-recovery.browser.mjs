// Run against a fresh backend/tests/acceptance-server.ts serving the built Web app.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';

const origin='http://127.0.0.1:54671',account='visual-fixture';
const headers={Authorization:'Bearer '+account,'X-Synca-Account':account,'X-Synca-Features':'collections'};
async function api(route,options={}){
  const response=await fetch(origin+route,{...options,headers:{...headers,...options.headers}});
  assert.ok(response.ok,route+' '+response.status);return response.json();
}
assert.equal((await api('/me/access-status')).userId,account);
assert.deepEqual((await api('/scratchpad/conflicts/index')).copies,[]);
const png=new Blob([await readFile(new URL('../public/logo.png',import.meta.url))],{type:'image/png'});
const form=new FormData();form.append('images',png,'first.png');form.append('images',png,'second.png');form.append('textContent','初始说明');
const composed=await api('/messages/composed',{method:'POST',body:form,headers:{'X-Upload-ID':crypto.randomUUID(),'X-Upload-Size':String(2*png.size)}});
const row=composed.composedImageIds.map(id=>'![](synca-image:'+id+')').join(' ');
const unusedForm=new FormData();unusedForm.append('image',png,'unused.png');
const unused=await api('/scratchpad/images',{method:'POST',body:unusedForm,headers:{'X-Upload-Size':String(png.size)}});
const scratch=()=>api('/scratchpad');
async function setNote(content){const {revision}=await scratch();return api('/scratchpad',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({content,expectedRevision:revision,mutationId:crypto.randomUUID()})});}
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const context=await browser.newContext({reducedMotion:'reduce',viewport:{width:1150,height:800},permissions:['clipboard-read','clipboard-write']});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await context.addInitScript(()=>{localStorage.setItem('authToken','visual-fixture');localStorage.setItem('userId','visual-fixture');localStorage.setItem('synca.language','zh-Hans');});
 const p=await context.newPage();p.setDefaultTimeout(6000);
 const shot=async name=>{if(process.env.SYNCA_CAPTURE_DIR)await p.screenshot({path:path.join(process.env.SYNCA_CAPTURE_DIR,name+'.jpg'),type:'jpeg',quality:82,animations:'disabled'});};
 const button=(name)=>p.getByRole('button',{name,exact:true});
 const general=async()=>{await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();await button('通用').click();};
 const record=p.locator('[data-message-id="'+composed.id+'"]');
 const openEdit=async()=>{await record.click({button:'right'});await p.getByRole('menuitem',{name:'编辑文本'}).click();await p.getByRole('textbox',{name:'图片说明'}).waitFor();};
 const dialog=p.locator('.modal-content').last();
 const save=async()=>{const pending=p.waitForResponse(r=>r.url().endsWith('/text')&&r.request().method()==='PATCH');await button('保存').click();const response=await pending;assert.equal(response.status(),200);return response.json();};
 await p.goto(origin);await p.locator('.category-all').click();await openEdit();
 const input=p.getByRole('textbox',{name:'图片说明'});
 assert.equal(await input.inputValue(),'初始说明');
 assert.equal(await input.evaluate(e=>e.selectionStart),4);
 await input.press('End');await p.keyboard.insertText('续写');await shot('composed-caption-edit');
 assert.equal((await save()).textContent,'初始说明续写\n\n'+row);
 await openEdit();await input.fill('a'.repeat(10000));assert.equal(await button('保存').isDisabled(),true);
 await input.fill('整段替换');assert.equal((await save()).textContent,'整段替换\n\n'+row);
 await openEdit();await input.fill('');assert.equal((await save()).textContent,row);
 await p.reload();await p.locator('.category-all').click();
 await record.locator('img.markdown-owned-image').nth(1).waitFor();
 for(const image of await record.locator('img.markdown-owned-image').all()){
  const popup=context.waitForEvent('page');await image.click();const preview=await popup;await preview.waitForURL('blob:**');await preview.close();
 }
 console.log('Caption append, replace, limit and clear; both original photos reopen after reload.');
 await general();await button('未使用的便笺图片').waitFor();assert.equal(await button('便笺恢复副本').count(),0);
 await button('未使用的便笺图片').click();await dialog.locator('img').waitFor();
 assert.equal(await dialog.locator('select option').count(),1);assert.equal(await dialog.locator('select').inputValue(),unused.id);
 await button('7 天后清理').click();await button('取消清理').waitFor();assert.ok((await api('/scratchpad/unused-images')).images[0].cleanupAfter);
 await shot('unused-note-image');await button('取消清理').click();await button('7 天后清理').waitFor();
 assert.equal((await api('/scratchpad/unused-images')).images[0].cleanupAfter,null);await p.keyboard.press('Escape');await p.keyboard.press('Escape');
 const own='synca-image:'+composed.composedImageIds[0];
 const source='[![图](https://example.invalid/image.png)](https://example.invalid/target)\n\n[![图]('+own+')](https://example.invalid/own)\n\n### 图片标题 ![保留]('+own+')\n\n接着写';
 await setNote(source);await button('便笺').click();const editor=p.locator('.tiptap[contenteditable=true]');await editor.getByText('接着写').click();
 await p.keyboard.press('End');const saved=p.waitForResponse(r=>r.url().endsWith('/scratchpad')&&r.request().method()==='PUT');await p.keyboard.insertText('其他段落');assert.equal((await saved).status(),200);
 assert.equal((await scratch()).content,source+'其他段落');
 await p.reload();await button('便笺').click();await editor.getByText('接着写其他段落').waitFor();
 assert.equal(await editor.locator('h3').count(),1);assert.match(await editor.innerText(),/https:\/\/example.invalid\/target/);
 await setNote('共同段落');await p.reload();await button('便笺').click();await editor.getByText('共同段落').waitFor();
 // Let another device save a competing edit after this editor takes its base revision.
 await editor.fill('本机保留的一句话');await setNote('云端设备修改同一段');
 await button('使用云端内容').click();await dialog.waitFor({state:'hidden'});await editor.getByText('云端设备修改同一段').waitFor();
 const canonical=await scratch();await p.reload();await general();await button('便笺恢复副本').click();
 const original=dialog.getByRole('textbox',{name:'副本原文'});await original.waitFor();
 assert.equal(await original.inputValue(),'本机保留的一句话');assert.equal(await original.getAttribute('readonly'),'');
 await dialog.getByRole('button',{name:'拷贝',exact:true}).click();await dialog.getByText('已复制').waitFor();
 assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),'本机保留的一句话');await shot('note-recovery-copy');
 await p.keyboard.press('Escape');await p.keyboard.press('Escape');assert.deepEqual(await scratch(),canonical);
 console.log('Unused image schedule and cancel; editing elsewhere preserves linked images and heading; conflict → choose cloud → reload → settings → read and copy, main revision unchanged.');
}finally{await browser.close();}
