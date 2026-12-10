import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5197';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 const page=await browser.newPage();
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.addInitScript(()=>localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content:'# 一级\n\n## 二级\n\n### 三级\n\n#### 四级标题\n\n##### 五级\n\n###### 六级\n\n- 列表项',revision:1,updatedAt:'2026-12-03T00:00:00Z'})));
 await page.goto(origin+'/tests/acceptance-fixture.html');
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
 const editor=page.locator('.scratch-editor');await editor.locator('h4').waitFor();
 for(let level=1;level<=6;level++) {
  await editor.locator('h'+level).evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r)});
  await page.waitForTimeout(50);
  const copy=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return {text:data.getData('text/plain'),html:data.getData('text/html')}});
  assert.ok(copy.text.startsWith('#'.repeat(level)+' '));
 }
 await editor.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range)});
 await page.waitForTimeout(50);
 const mixed=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return {text:data.getData('text/plain'),html:data.getData('text/html')}});
 assert.match(mixed.text,/#### 四级标题/);
 const pasted=await page.evaluate(async mixed=>{
  const {pasteRichList,richListMarkdown}=await import('/src/utils/richListMarkdown.ts');
  if(richListMarkdown('<ul><li>外部列表</li></ul>','外部列表')!=='- 外部列表')throw Error('external list conversion regressed');
  if(richListMarkdown('<h4 data-pm-slice="1 1 []">标题</h4>','#### 标题')!=='#### 标题')throw Error('heading-only payload changed');
  const textarea=document.createElement('textarea');document.body.append(textarea);
  textarea.value='前后';textarea.setSelectionRange(1,1);
  const data=new DataTransfer();data.setData('text/plain',mixed.text);data.setData('text/html',mixed.html);
  let prevented=false;
  const handled=pasteRichList({clipboardData:data,currentTarget:textarea,preventDefault(){prevented=true}},text=>textarea.value=text);
  if(!handled)textarea.setRangeText(data.getData('text/plain'),textarea.selectionStart,textarea.selectionEnd);
  const result=textarea.value;textarea.remove();return result;
 },mixed);
 assert.equal(pasted,'前'+mixed.text+'后','Synca record/edit inputs must preserve source Markdown headings, lists and spacing');
 console.log('PASS heading levels and mixed selection pasted into Synca plain-text editor');

} finally {await browser.close()}
