import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5197';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const source='### Spacing\n\n- first\n\n* second\n\n\n\n- third\n- fourth';
try {
 const page=await browser.newPage();
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.addInitScript(source=>localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content:source,revision:1,updatedAt:'2026-12-10T00:00:00Z'})),source);
 await page.goto(origin+'/tests/acceptance-fixture.html');
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
 const editor=page.locator('.scratch-editor');await editor.locator('h3').waitFor();
 assert.equal(await editor.locator(':scope > ul').count(),3);
 assert.equal(await editor.locator(':scope > p').count(),1);
 assert.ok(await editor.locator(':scope > p').first().evaluate(el=>el.getBoundingClientRect().height)>10);
 await editor.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range)});
 await page.waitForTimeout(50);
 const copy=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain')});
 assert.equal(copy,'### Spacing\n\n- first\n* second\n\n\n\n- third\n- fourth');
 const reopened=await page.evaluate(async copy=>{
  const {markdownToEditor,editorToMarkdown}=await import('/src/markdown/editorDocument.ts');
  const doc=markdownToEditor(copy);return {types:doc.content.map(n=>n.type),copy:editorToMarkdown(doc,{clipboard:true})};
 },copy);
 assert.deepEqual(reopened.types,['heading','bulletList','bulletList','paragraph','bulletList']);assert.equal(reopened.copy,copy);
 for(const mode of ['light','dark']){
  await page.emulateMedia({colorScheme:mode});
  await page.screenshot({path:`/tmp/synca-list-spacing-${mode}.png`});
 }
 for(const marker of ['-','*','+']){
  await editor.click();await page.keyboard.press('Meta+a');await page.keyboard.press('Backspace');
  await editor.evaluate((el,source)=>{const data=new DataTransfer();data.setData('text/plain',source);el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},marker+' pasted');
  assert.equal(await editor.locator('ul').getAttribute('data-bullet'),marker);
  await page.keyboard.press('Meta+a');
  const copied=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain')});
  assert.equal(copied,marker+' pasted');
  await page.keyboard.press('Backspace');await editor.pressSequentially(marker+' typed');
  assert.equal(await editor.locator('ul').getAttribute('data-bullet'),marker);
 }
 console.log('PASS real editor copy preserves blank paragraph and original bullet markers');
}finally{await browser.close()}
