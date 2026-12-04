import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin = process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5188';
const source = '## 标题\n\n- 第一项\n- 第二项\n  - 子项\n\n普通文字';
const browser = await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for (const dark of [false,true]) {
  const page = await browser.newPage();
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript(source=>{if(!localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3'))localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content:source,revision:1,updatedAt:'2026-12-03T00:00:00Z'}));},source);
  await page.goto(origin+'/tests/acceptance-fixture.html'+(dark?'?dark=1':''));
  await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
  const editor=page.locator('.scratch-editor');
  await editor.locator('li p').first().click();
  await page.keyboard.press('Tab');
  assert.equal(await editor.evaluate(el=>document.activeElement===el),true,'first list item must retain focus when indentation is unavailable');
  assert.equal(await editor.locator('li').first().getAttribute('data-list-indent'),'1');
  await page.keyboard.press('Shift+Tab');
  await editor.locator('li > p').nth(1).click();
  await page.keyboard.press('Tab');
  assert.equal(await editor.locator('li[data-list-indent="1"]').count(),1,'only the current parent receives indentation');
  assert.equal(await editor.locator('li ul li').count(),1,'existing nested content remains intact');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await editor.locator('li ul li ul li').count(),0);
  // Select the actual rendered document, then capture the clipboard event output.
  await editor.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r);});
  await page.waitForTimeout(50);
  const copy=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return{text:data.getData('text/plain'),html:data.getData('text/html')};});
  assert.equal(copy.text.trim(),source);
  assert.match(copy.html,/<h2/);assert.match(copy.html,/<ul/);
  await editor.evaluate((el,copy)=>{const data=new DataTransfer();data.setData('text/plain',copy.text);data.setData('text/html',copy.html);el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},copy);
  assert.equal(await editor.locator('li').count(),3,'internal paste preserves list hierarchy');
  assert.equal(await editor.locator('li ul li').count(),1);
  // A partial selection must not copy adjacent text or add paragraph whitespace.
  await editor.locator('p').last().evaluate(el=>{const r=document.createRange();r.setStart(el.firstChild,1);r.setEnd(el.firstChild,3);const s=window.getSelection();s.removeAllRanges();s.addRange(r);});
  await page.waitForTimeout(50);
  const partial=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain');});
  assert.equal(partial,'通文');
  // Empty and plain paragraphs consume Tab instead of focusing footer controls.
  await editor.click();await page.keyboard.press('Meta+End');await page.keyboard.press('Meta+a');await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  assert.equal(await editor.evaluate(el=>document.activeElement===el),true);
  assert.equal(await editor.textContent(),'    ');
  await page.keyboard.type('空行缩进');
  await page.keyboard.press('Home');await page.keyboard.press('Shift+Tab');
  assert.equal(await editor.textContent(),'空行缩进');
  await page.keyboard.press('Tab');assert.equal(await editor.textContent(),'    空行缩进');
  await page.keyboard.press('Meta+z');assert.equal(await editor.textContent(),'空行缩进');
  await page.keyboard.press('Tab');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3')||'null')?.content==='&#x20;   空行缩进');
  await page.reload();await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
  await editor.waitFor();assert.equal(await editor.locator('p').first().textContent(),'    空行缩进');
  await page.close();
 }
 console.log('PASS: persisted list Tab/outdent; Markdown + HTML clipboard; partial selection in light/dark');
} finally {await browser.close();}
