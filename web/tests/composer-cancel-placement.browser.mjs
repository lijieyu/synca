import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188',out='/tmp/synca-composer-cancel';await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{for(const width of [390,1280])for(const dark of [false,true]){
 const page=await browser.newPage({viewport:{width,height:850}});
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.goto(origin+'/tests/acceptance-fixture.html'+(dark?'?dark=1':''));
 const input=page.locator('.input-shell textarea');await input.fill('取消后保留文字与图片');
 await page.locator('input[type=file][accept]').setInputFiles({name:'pixel.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 const before=await input.boundingBox();await page.locator('.send-btn').click();
 const cancel=page.locator('.composer-transfer-tools button').first();await cancel.waitFor();
 const cb=await cancel.boundingBox(),send=await page.locator('.send-btn').boundingBox();
 assert.ok(cb.x+cb.width<=send.x,'cancel precedes send on the right');
 assert.deepEqual(await input.boundingBox(),before,'upload does not shift or resize input');
 await page.screenshot({path:`${out}/${width}-${dark?'dark':'light'}.png`});
 await cancel.click();await page.waitForFunction(()=>!document.querySelector('.send-btn')?.hasAttribute('data-sending'));
 assert.equal(await input.inputValue(),'取消后保留文字与图片');
 assert.ok(await page.locator('.composer-images img').count()||await page.locator('.input-bar img').count(),'image remains after cancellation');
 await page.close();
}console.log('PASS cancellation placement, stable input and retained draft at mobile/desktop light/dark');}finally{await browser.close();}
