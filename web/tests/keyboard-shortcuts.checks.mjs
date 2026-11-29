// Runs against the real UI with the existing isolated API fixture. Never touches live records.
export async function keyboardShortcutChecks({ fixture, check, assert, out }) {
  for (const desktop of [false, true, 'Windows']) await check(`fixed shortcut help (${desktop === 'Windows' ? 'Windows' : desktop ? 'Mac' : 'Web'})`, async () => {
    const f = await fixture(1100, 760, desktop), p = f.page;
    try {
      await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
      await p.getByRole('button', { name: '通用', exact: true }).click();
      const section = p.locator('.settings-shortcuts');
      await section.waitFor();
      assert.match(await section.innerText(), /搜索/);
      assert.doesNotMatch(await section.innerText(), /关闭窗口|隐藏应用|仅保存在当前设备/);
      assert.equal(await section.locator('button,input,select,[tabindex]').count(), 0);
      assert.equal(await section.locator('dt').count(), 4);
      const body = p.locator('.desk-detail-body:visible');
      assert(await body.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'normal desktop has no settings scroll');
      if (out) await p.screenshot({ path: out + `/shortcuts-${desktop === 'Windows' ? 'windows' : desktop ? 'mac' : 'web'}-light.png` });
      await p.getByRole('combobox', {name:'外观'}).click();
      await p.getByRole('option', {name:'深色',exact:true}).click();
      if (out) await p.screenshot({ path: out + `/shortcuts-${desktop === 'Windows' ? 'windows' : desktop ? 'mac' : 'web'}-dark.png` });
      await p.setViewportSize({ width:640, height:500 });
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await p.locator('.desk-settings').count(), 1);
      const bounds = await section.boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= 640, 'minimum window has no horizontal overflow');
      if (out) await p.screenshot({ path: out + `/shortcuts-${desktop === 'Windows' ? 'windows' : desktop ? 'mac' : 'web'}-minimum.png` });
      await p.getByRole('combobox', {name:'语言'}).click();
      await p.getByRole('option', {name:'English',exact:true}).click();
      assert.match(await section.innerText(), /Search/);
      await p.setViewportSize({width:512,height:400});
      await section.locator('dd').last().scrollIntoViewIfNeeded();
      assert(await section.locator('dd').last().isVisible(), 'help remains available when the layout narrows');
      assert.deepEqual(f.errors, []);
    } finally { await f.ctx.close(); }
  });

  await check('custom shortcuts use one conditional header reset for app and screenshot', async () => {
    const f = await fixture(1100,760,'custom'), p=f.page;
    try {
      await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
      await p.getByRole('button',{name:'通用',exact:true}).click();
      const section=p.locator('.settings-shortcuts'), reset=section.getByRole('button',{name:'恢复默认',exact:true});
      assert.equal(await section.locator('dt').count(),5);
      assert.equal(await reset.count(),0);
      assert.doesNotMatch(await section.innerText(),/关闭窗口|隐藏应用|仅保存在当前设备/);
      await section.getByRole('button',{name:/^修改「搜索」/}).click();await p.keyboard.press('F8');
      await reset.waitFor();assert.equal(await section.locator('.settings-shortcut-row button').count(),5);
      assert.equal(await section.locator('.shortcut-heading button').count(),1);
      await p.locator('[data-capture-shortcut]').click();await p.keyboard.press('Alt+Shift+b');
      await p.waitForFunction(async()=> (await window.syncaDesktop.captureSettings()).shortcut==='Alt+Shift+B');
      if(out)await p.screenshot({path:out+'/shortcuts-custom-header-light.png'});
      await p.getByRole('combobox',{name:'外观'}).click();await p.getByRole('option',{name:'深色',exact:true}).click();
      if(out)await p.screenshot({path:out+'/shortcuts-custom-header-dark.png'});
      await p.evaluate(()=>{window.fixtureResetFailure=true;});await reset.click();
      await section.getByRole('alert').waitFor();
      assert.equal(await p.evaluate(async()=> (await window.syncaDesktop.shortcuts()).search),'F8');
      assert.equal(await p.evaluate(async()=> (await window.syncaDesktop.captureSettings()).shortcut),'Alt+Shift+B');
      await p.evaluate(()=>{window.fixtureResetFailure=false;});await reset.click();await reset.waitFor({state:'detached'});
      assert.equal(await p.evaluate(async()=> (await window.syncaDesktop.shortcuts()).search),'Meta+KeyF');
      assert.equal(await p.evaluate(async()=> (await window.syncaDesktop.captureSettings()).shortcut),'Alt+Q');
      await p.locator('[data-capture-shortcut]').click();await p.keyboard.press('Alt+Shift+b');await reset.waitFor();
      await reset.click();await reset.waitFor({state:'detached'});
      assert.equal(await section.locator('.settings-shortcut-row button').count(),5);
      assert.deepEqual(f.errors,[]);
    } finally { await f.ctx.close(); }
  });

  await check('current global screenshot chord finishes recording without changing it', async () => {
    const f = await fixture(1100,760,true), p = f.page;
    try {
      await p.evaluate(() => {
        window.captureChanges=0; window.recorderCalls=[];
        Object.assign(window.syncaDesktop, {
          captureSettings: async () => ({shortcut:'Alt+Q',error:false}),
          captureShortcut: async () => { window.captureChanges++; return {shortcut:'Alt+Q',error:false}; },
          shortcutRecord: async (name,active) => {window.recorderCalls.push([name,active]);},
        });
      });
      await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
      await p.getByRole('button',{name:'通用',exact:true}).click();
      await p.locator('[data-capture-shortcut]').click();
      await p.locator('[data-capture-shortcut][data-recording-shortcut]').waitFor();
      await p.evaluate(() => window.dispatchEvent(new Event('fixture-shortcut-capture-current')));
      await p.locator('[data-capture-shortcut][data-recording-shortcut]').waitFor({state:'detached'});
      assert.equal(await p.evaluate(()=>window.captureChanges),0);
      assert.deepEqual(await p.evaluate(()=>window.recorderCalls),[['capture',true],['capture',false]]);
      assert.equal(await p.locator('.desk-settings').count(),1);
      assert.deepEqual(f.errors,[]);
    } finally { await f.ctx.close(); }
  });

  await check('legacy capture shortcut remains read-only without native recorder', async () => {
    const f = await fixture(1100,760,true), p = f.page;
    try {
      await p.evaluate(() => Object.assign(window.syncaDesktop, {
        captureSettings: async () => ({shortcut:'Command+Shift+B',error:false}),
        captureShortcut: async () => { throw Error('must remain read-only'); },
      }));
      await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
      await p.getByRole('button',{name:'通用',exact:true}).click();
      const row=p.locator('.capture-shortcut-row'); await row.waitFor();
      assert.equal(await row.locator('button').count(),0);
      assert.match(await row.innerText(),/B/);
      assert.deepEqual(f.errors,[]);
    } finally { await f.ctx.close(); }
  });

  for (const platform of ['macOS', 'Windows']) await check(`${platform} clear shortcut: confirmation, scope, drafts, repeat and IME`, async () => {
    const windows = platform === 'Windows', modifier = windows ? 'Control' : 'Meta';
    const combo = modifier + '+Shift+' + (windows ? 'Delete' : 'Backspace');
    const f = await fixture(1100, 760, windows ? 'Windows' : true), p = f.page, clears = [];
    try {
      await f.ctx.route('**/messages/delete-completed', async route => {
        clears.push(route.request().postDataJSON());
        await route.fulfill({json:{ok:true}});
      });
      const composer = p.locator('.input-bar textarea');
      await composer.fill('尚未发送的草稿');
      await p.keyboard.press(combo);
      const dialog = p.getByRole('dialog');
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /1/);
      assert.equal(clears.length, 0);
      await p.keyboard.press(combo);
      assert.equal(await dialog.count(), 1);
      assert.equal(clears.length, 0);
      await p.keyboard.press('Escape');
      assert.equal(await composer.inputValue(), '尚未发送的草稿');
      for (const extra of [{repeat:true}, {isComposing:true}, {keyCode:229}, {altKey:true}]) {
        await p.evaluate(({extra, windows}) => window.dispatchEvent(new KeyboardEvent('keydown', {key:windows?'Delete':'Backspace',metaKey:!windows,ctrlKey:windows,shiftKey:true,bubbles:true,cancelable:true,...extra})), {extra,windows});
        assert.equal(await dialog.count(), 0);
      }
      await p.locator('[data-category-id=inbox]').click();
      await p.keyboard.press(combo);
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /默认/);
      await dialog.locator('.modal-btn-destructive').click();
      await dialog.waitFor({state:'detached'});
      assert.deepEqual(clears, [{categoryId:'inbox'}]);
      await p.locator('.category-all').click();
      await p.evaluate(() => window.dispatchEvent(new Event('fixture-clear-completed')));
      await dialog.waitFor();
      await dialog.locator('.modal-btn-destructive').click();
      await dialog.waitFor({state:'detached'});
      assert.deepEqual(clears, [{categoryId:'inbox'}, {categoryId:null}]);
      await p.locator('[data-category-id=empty]').click();
      await p.keyboard.press(combo);
      assert.equal(await dialog.count(), 0);
      await p.locator('.category-all').click();
      await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();
      await p.keyboard.press(combo);
      assert.equal(await p.locator('.modal-content').count(), 0);
      await p.keyboard.press('Escape');
      await p.keyboard.press(modifier + '+f');
      await p.locator('.message-search-field input').waitFor();
      await p.keyboard.press(combo);
      assert.equal(await p.getByRole('dialog').count(), 1);
      assert.equal(await p.locator('.message-search-field input').count(), 1);
      assert.deepEqual(f.errors, []);
    } finally { await f.ctx.close(); }
  });

  await check('Web does not claim the browser clear-data shortcut', async () => {
    const f = await fixture(), p = f.page;
    try {
      const unhandled = await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {key:'Backspace',metaKey:true,shiftKey:true,bubbles:true,cancelable:true})));
      assert.equal(unhandled, true);
      assert.equal(await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {key:'Delete',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))), true);
      assert.equal(await p.getByRole('dialog').count(), 0);
      assert(!/⌘|⇧/.test(await p.getByRole('button', {name:'清除已完成',exact:true}).getAttribute('title')));
    } finally { await f.ctx.close(); }
  });
}
