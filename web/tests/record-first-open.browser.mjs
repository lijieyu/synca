import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';

const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try {
 for(const [width,height,dark] of [[1280,840,false],[1024,710,true],[640,500,true]]){
  const page=await browser.newPage({viewport:{width,height}});
  page.setDefaultTimeout(6000);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname.endsWith('/MarkdownEditor.tsx'))await gate;
   return route.continue();
  });
  await page.goto(origin+'/tests/acceptance-fixture.html?lng=zh-Hans'+(dark?'&dark=1':''));
  await page.locator('[data-category-id=work]').click();
  await page.locator('.expand-record').click();
  const dialog=page.locator('.formatted-record');
  const measure=()=>dialog.evaluate(el=>[el.offsetHeight,el.querySelector('.modal-actions').offsetTop]);
  await dialog.locator('.record-field-loading').waitFor();
  await dialog.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
  const loading=await measure();
  release();
  await dialog.locator('.message-editor-input').waitFor();
  await dialog.locator('.format-bar').waitFor();
  const ready=await measure();
  console.log({width,height,loading,ready});
  assert.deepEqual(loading,ready);
  await page.close();
 }
} finally {await browser.close();}
