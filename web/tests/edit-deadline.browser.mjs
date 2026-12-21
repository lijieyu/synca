import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright-core/index.mjs';
const origin = process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5188';
const browser = await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try {
  for (const dark of [false,true]) {
    const p = await browser.newPage({viewport:{width:1200,height:800}});
    p.setDefaultTimeout(5500);
    await p.clock.setFixedTime(new Date('2026-12-17T01:00Z'));
    await p.route('**/*', r => new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
    await p.goto(origin+'/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&neutralContent=1'+(dark?'&dark=1':''));
    const row = p.locator('[data-message-id="record-6"]');
    const editor = p.locator('.message-text-editor');
    const chip = editor.locator('.record-edit-tools .due-chip');
    const save = editor.getByRole('button',{name:'保存',exact:true});
    const open = async () => {
      await row.hover();
      await row.getByRole('button',{name:'编辑文本'}).click();
      await chip.waitFor();
      assert.ok(await save.isDisabled());
    };
    const choose = async day => {
      await chip.click();
      const dialog = p.locator('.due-dialog[open]');
      if(day){
        await dialog.locator('.due-quick').getByText(day,{exact:true}).click();
        await dialog.locator('.due-end button').last().click();
      } else await dialog.locator('.due-remove').click();
      await dialog.waitFor({state:'hidden'});
      assert.ok(await save.isEnabled());
    };
    await open();
    await choose('明天');
    await editor.getByRole('button',{name:'取消',exact:true}).click();
    await p.getByRole('button',{name:'放弃修改',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    assert.equal(await row.locator('.due-chip span').count(),0);
    for(const day of ['明天','今天',null]){
      await open();
      await choose(day);
      await save.click();
      await editor.waitFor({state:'hidden'});
      assert.equal(await row.locator('.message-created').count(), day ? 0 : 1);
      if(day) await row.locator('.due-chip').getByText(day).waitFor();
      else assert.equal(await row.locator('.due-chip span').count(),0);
    }
    await p.close();
  }
  console.log('Edit deadline passed in light and dark');
} finally { await browser.close(); }
