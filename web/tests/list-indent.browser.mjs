import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188';
const output=process.env.NOTE_TEST_OUTPUT||'/tmp/synca-independent-indent';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{for(const dark of [false,true]){
 const page=await browser.newPage({viewport:{width:1280,height:850}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.addInitScript(()=>{const key='fixture.r3.cloud:acceptance-editor-r3';if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({content:'## 单项缩进\n\n- 第一项\n- 第二项\n- 第三项\n- 第四项\n\n## 已有嵌套\n\n- 父项\n  - 子项一\n  - 子项二',revision:1,updatedAt:'2026-12-03T00:00:00Z'}));});
 await page.goto(origin+'/tests/acceptance-fixture.html'+(dark?'?dark=1':''));
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
 const editor=page.locator('.scratch-editor');
 const first=editor.locator('li').first();await first.locator('p').click();await page.keyboard.press('Tab');
 assert.equal(await first.getAttribute('data-list-indent'),'1');
 assert.equal(await first.evaluate(el=>getComputedStyle(el).listStyleType),'circle');
 assert.equal(await editor.locator('li[data-list-indent]').count(),1);
 const firstX=await first.boundingBox(),secondX=await editor.locator('li').nth(1).boundingBox();assert(firstX.x>secondX.x+15);
 // Select only the second and third items. The fourth must remain unchanged.
 await editor.evaluate(el=>{const p=el.querySelectorAll('li > p'),r=document.createRange();r.setStart(p[1].firstChild,0);r.setEnd(p[2].firstChild,p[2].textContent.length);const s=window.getSelection();s.removeAllRanges();s.addRange(r);});
 await page.waitForTimeout(50);await page.keyboard.press('Tab');
 assert.equal(await editor.locator('li[data-list-indent]').count(),3);
 assert.equal(await editor.locator('li').nth(3).getAttribute('data-list-indent'),null);
 await page.keyboard.press('Shift+Tab');assert.equal(await editor.locator('li[data-list-indent]').count(),1);
 // A first nested item also indents independently of its next sibling.
 const child=editor.locator('li ul li').first();await child.locator('p').click();await page.keyboard.press('Tab');
 assert.equal(await child.getAttribute('data-list-indent'),'1');
 assert.equal(await child.evaluate(el=>getComputedStyle(el).listStyleType),'square');
 assert.equal(await editor.locator('li ul li').nth(1).getAttribute('data-list-indent'),null);
 await page.waitForFunction(()=>{const note=JSON.parse(localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3')||'null');return (note?.content.match(/\u2003/g)||[]).length===2;});await page.reload();
 await editor.locator('li[data-list-indent="1"]').first().waitFor();
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
 assert.equal(await editor.locator('li[data-list-indent="1"]').count(),2,'save and reload retains indentation');
 assert.equal(await first.evaluate(el=>getComputedStyle(el).listStyleType),'circle');
 assert.equal(await child.evaluate(el=>getComputedStyle(el).listStyleType),'square');
 await page.screenshot({path:output+`/${dark?'dark':'light'}.png`});
  // Select the whole first list: every item moves once, without changing nesting.
  await editor.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el.querySelector('ul'));const s=window.getSelection();s.removeAllRanges();s.addRange(r);});
  await page.waitForTimeout(50);
  const copied=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return {text:data.getData('text/plain'),html:data.getData('text/html')};});
  assert(copied.text.startsWith('  - 第一项'));assert(copied.html.includes('data-list-indent="1"'));
  assert(!copied.text.includes('\u2003'),'external Markdown does not include persistence spacing');
  await page.keyboard.press('Tab');
  assert.deepEqual(await editor.locator(':scope > ul').first().locator(':scope > li').evaluateAll(items=>items.map(el=>el.getAttribute('data-list-indent'))),['2','1','1','1']);
  await page.keyboard.press('Shift+Tab');
  assert.deepEqual(await editor.locator(':scope > ul').first().locator(':scope > li').evaluateAll(items=>items.map(el=>el.getAttribute('data-list-indent'))),['1',null,null,null]);
 assert.deepEqual(errors,[]);await page.close();
}console.log('PASS: first item, selected items, nested first item, sibling isolation and reload in light/dark');}finally{await browser.close();}
