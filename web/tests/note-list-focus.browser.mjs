import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188';
const output=process.env.NOTE_TEST_OUTPUT||'/tmp/synca-note-list-focus';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{for(const dark of [false,true]){
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await context.addInitScript(()=>localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content:'## 列表缩进验收\n\n- 第一项\n- 第二项\n- 第三项',revision:1,updatedAt:'2026-12-03T00:00:00Z'})));
 const page=await context.newPage();page.on('pageerror',e=>console.error(e.message));await page.goto(origin+'/tests/acceptance-fixture.html'+(dark?'?dark=1':''));
 await page.evaluate(async()=>{const {installFocusModality}=await import('/src/utils/focusModality.ts');installFocusModality();});
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).click();
 const editor=page.locator('.scratch-editor');await editor.locator('li').nth(1).locator('p').click();
 await editor.press('Tab');assert.equal(await editor.locator('li[data-list-indent="1"]').count(),1);
 await page.screenshot({path:output+`/${dark?'dark':'light'}-tab.png`});
 assert.equal(await editor.evaluate(el=>getComputedStyle(el).outlineStyle),'none','Tab indent must not outline the whole editor');
 assert.equal(await editor.locator('hr').count(),0);
 // Separate two user edits beyond ProseMirror's history grouping delay.
 await page.waitForTimeout(600);
 await editor.press('Shift+Tab');assert.equal(await editor.locator('li[data-list-indent]').count(),0);
 assert.equal(await editor.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
 await editor.press('Meta+z');assert.equal(await editor.locator('li[data-list-indent="1"]').count(),1);
 assert.equal(await editor.evaluate(el=>document.activeElement===el),true);
 // Actual navigation controls still have a visible keyboard focus indicator.
 await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).focus();
 assert.notEqual(await page.getByRole('button',{name:/^(便笺|Scratchpad)$/}).evaluate(el=>getComputedStyle(el).outlineStyle),'none');
 await context.close();
}console.log('PASS: list indent/outdent/undo, no editor outline, navigation focus retained in light/dark');}finally{await browser.close();}
