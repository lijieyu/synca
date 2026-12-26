import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright-core/index.mjs';
const origin = process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5188';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  for (const dark of [false, true]) {
    const p = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    p.setDefaultTimeout(5500);
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.stack);
    });
    await p.clock.setFixedTime(new Date('2026-12-17T01:00Z'));
    await p.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
    await p.goto(
      origin +
        '/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&neutralContent=1' +
        (dark ? '&dark=1' : ''),
    );
    const badge = p.locator('.agenda-pill');
    const composer = p.locator('.input-shell');
    const due = composer.locator('.due-chip');
    await due.waitFor();
    const toolCenters = async () => composer.locator(':scope > .photo-upload, :scope > .due-chip').evaluateAll(tools =>
      tools.map(tool => {
        const box = tool.getBoundingClientRect();
        const icon = tool.querySelector('svg').getBoundingClientRect();
        return [icon.x + icon.width/2, icon.y + icon.height/2, icon.width, icon.height, box.height];
      }));
    const initial = await toolCenters();
    assert.equal(initial.length, 3);
    for (const [index, point] of initial.entries()) {
      assert.deepEqual(point, [initial[0][0]+42*index, initial[0][1], 18, 18, 36]);
    }
    await due.click();
    await p.locator('.due-dialog[open]').getByText('明天').click();
    await p.locator('.due-dialog[open] .due-end button').last().click();
    await due.getByText('明天').waitFor();
    await p.mouse.move(0, 0);
    const toolColor = await composer.locator('.photo-upload').first().evaluate(el => getComputedStyle(el).color);
    await p.waitForFunction(expected => getComputedStyle(document.querySelector('.input-shell > .due-chip')).color === expected, toolColor);
    assert.deepEqual(await toolCenters(), initial);
    await composer.screenshot({path:'/tmp/inline-date-'+dark+'.png'});
    await due.click();
    await p.locator('.due-dialog[open]').getByText('移除截止时间').click();
    await due.locator('span').waitFor({state:'detached'});
    assert.deepEqual(await toolCenters(), initial);
    const center = async (locator) => {
      const box = await locator.boundingBox();
      return box.x + box.width / 2;
    };
    assert.ok(
      Math.abs(
        (await center(badge)) - (await center(p.locator('.category-all .category-todo-badge').first())),
      ) < 1,
    );
    const scheduled = p.locator('[data-category-id="work"] .category-agenda-count');
    assert.equal(await scheduled.count(), 0);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('synca-settings', { detail: 'agenda' })));
    const scope = p.getByRole('group', { name: '徽标计数范围' });
    await scope.getByText('当前日程').click();
    await scheduled.waitFor({ state: 'attached' });
    assert.equal(await scheduled.innerText(), '2');
    assert.ok(await badge.evaluate(el => el.classList.contains('late')));
    const categoryColor = await scheduled.evaluate(el => getComputedStyle(el).color);
    assert.notEqual(categoryColor, await badge.evaluate(el => getComputedStyle(el).backgroundColor));
    await p.keyboard.press('Escape');
    const workTotal = p.locator('[data-category-id="work"] .category-todo-badge');
    assert.ok(Math.abs(await center(workTotal) - await center(badge)) < 1);
    const gap = await scheduled.evaluate(el =>
      el.nextElementSibling.getBoundingClientRect().left - el.getBoundingClientRect().right);
    assert.ok(gap >= 0 && gap <= 12, 'schedule count sits beside the total');
    await p.locator('.calm-sidebar').first().screenshot({path:'/tmp/sidebar199-'+dark+'.png'});
    await p.locator('.message-metadata > .message-created').first().waitFor();
    const deadlineStyle = level => p.locator(`.message-metadata .due-chip[data-level="${level}"]:has(span)`).first().evaluate(el => {
      const { color, fontSize, fontWeight } = getComputedStyle(el);
      return { color, fontSize, fontWeight };
    });
    const normal = await deadlineStyle('');
    const today = await deadlineStyle('today');
    const late = await deadlineStyle('late');
    assert.equal(new Set([normal.color, today.color, late.color]).size, 3);
    for (const style of [normal, today, late]) assert.equal(style.fontWeight, '400');
    await badge.click();
    assert.equal(await badge.innerText(), '2');
    const rows = p.locator('.message-metadata .due-chip');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2);
    assert.match(await rows.first().innerText(), /已逾期/);
    assert.deepEqual(await deadlineStyle('late'), late);
    assert.deepEqual(await deadlineStyle('today'), today);
    await p.screenshot({ path: '/tmp/schedule-' + dark + '.png' });
    await rows.first().click();
    const modal = p.locator('.due-dialog[open]');
    const quick = modal.locator('.due-quick button');
    assert.deepEqual(await quick.allTextContents(), ['今天', '明天', '本周', '下周', '本月']);
    assert.equal(await quick.evaluateAll((buttons) => new Set(buttons.map((b) => b.offsetTop)).size), 1);
    await p.screenshot({ path: '/tmp/due-' + dark + '.png' });
    await modal.getByRole('button', { name: '下个月' }).click();
    await modal.locator('[data-date="2027-01-15"]').waitFor();
    await modal.getByRole('button', { name: '上个月' }).click();
    await modal.locator('[data-date="2026-12-16"]').focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.locator(':focus').getAttribute('data-date'), '2026-12-17');
    await modal.getByText('明天').click();
    await p.locator('.due-dialog[open] .due-end button').last().click();
    await p.locator('.agenda-pill:text-is("1")').waitFor();
    assert.equal(await scheduled.innerText(), '1');
    assert.equal(await badge.evaluate(el => el.classList.contains('late')), false);
    assert.equal(await scheduled.evaluate(el => getComputedStyle(el).color), categoryColor);
    const select = p.locator('.agenda-select');
    await select.getByRole('combobox').click();
    await p.screenshot({ path: '/tmp/range-' + dark + '.png' });
    await select.getByRole('option', { name: '明天' }).click();
    await p.locator('.message-metadata .due-chip:has-text("18:00")').waitFor();
    assert.equal(await rows.count(), 2);
    assert.equal(await p.locator('.agenda-date').count(), 0);
    assert.equal(await p.locator('.message-metadata[data-agenda] > .message-created').count(), 0);
    assert.equal(await p.locator('.message-metadata[data-agenda] > .category-assignment + .due-chip').count(), 2);
    const category = p.locator('.message-metadata[data-agenda] .category-assignment').first();
    await category.waitFor();
    assert.ok(await category.evaluate(el => el.getBoundingClientRect().right <= el.nextElementSibling.getBoundingClientRect().left));
    assert.equal(await category.evaluate(el => getComputedStyle(el).borderInlineStartWidth), '0px');
    assert.ok((await rows.allTextContents()).every(text => text.includes('明天')));
    assert.deepEqual(await deadlineStyle(''), normal);
    await p.screenshot({ path: '/tmp/same-day-' + dark + '.png' });
    await p.locator('.header .category-assignment-trigger').click();
    await p.getByRole('menuitemradio', { name: /Ideas/ }).click();
    await p.getByText('这个范围内没有待办').waitFor();
    await p.locator('.input-shell textarea').fill('整理会议纪要');
    await p.locator('.send-btn').click();
    await p.locator('.message-list').getByText('整理会议纪要').waitFor();
    assert.match(await rows.first().innerText(), /明天/);
    await rows.first().click();
    await modal.getByText('移除截止时间').click();
    await p.getByText('这个范围内没有待办').waitFor();
    await select.getByRole('combobox').click();
    const sidebar = p.locator('.category-chip:has(.lucide-calendar-days)');
    await select.getByRole('option', { name: '全部日程' }).click();
    await sidebar.filter({ hasText: /^日程/ }).waitFor();
    assert.equal(await select.getByRole('combobox').innerText(), '日程');
    await select.getByRole('combobox').click();
    await select.getByRole('option', { name: '全部日程', selected: true }).waitFor();
    await select.getByRole('option', { name: '已逾期' }).click();
    await sidebar.filter({ hasText: /^逾期/ }).waitFor();
    await p.locator('.input-shell textarea').waitFor({ state: 'hidden' });
    await p.locator('[data-category-id=work]').click();
    await p.locator('.input-shell textarea').waitFor();
    assert.equal(await p.locator('.input-shell .due-chip').innerText(), '');
    const composerDue = p.locator('.input-shell .due-chip');
    await composerDue.click();
    await modal.locator('[data-date="2026-12-23"]').focus();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Enter');
    assert.equal(await modal.locator('.due-unset').innerText(), '当天结束');
    await modal.locator('.due-unset').click();
    await p.keyboard.type('1530');
    const timeParts = () => modal.locator('.due-clock input').evaluateAll(inputs => inputs.map(i => i.value).join(':'));
    assert.equal(await timeParts(), '15:30');
    await p.keyboard.press('ArrowUp');
    assert.equal(await timeParts(), '15:31');
    await p.keyboard.press('ArrowDown');
    await modal.screenshot({ path: '/tmp/due17/time-' + dark + '.png' });
    await modal.locator('.due-end button').last().click();
    await composerDue.click();
    assert.equal(await modal.locator('[data-date="2026-12-24"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await timeParts(), '15:30');
    for (const [index, date] of ['17', '18', '20', '27', '31'].entries()) {
      await quick.nth(index).click();
      assert.equal(await modal.isVisible(), true);
      assert.equal(await modal.locator('[data-date][aria-pressed=true]').getAttribute('data-date'), '2026-12-' + date);
      assert.equal(await timeParts(), '15:30');
    }
    await modal.locator('.due-clear-time').click();
    assert.equal(await modal.locator('.due-unset').innerText(), '当天结束');
    await modal.getByRole('button', { name: '取消' }).click();
    await composerDue.click();
    assert.equal(await timeParts(), '15:30');
    await modal.getByText('移除截止时间').click();
    await p.locator('.expand-record').click();
    await p.locator('.message-editor-input').waitFor();
    await p.locator('.formatted-record .due-chip').waitFor();
    assert.equal(await p.locator('.input-shell .due-chip').count(),1);
    const addBox=await p.locator('.formatted-record .record-edit-add').boundingBox();
    const dueBox=await p.locator('.formatted-record .due-chip').boundingBox();
    assert.ok(Math.abs(dueBox.x-addBox.x-addBox.width-12)<1);
    await p.locator('.formatted-record .due-chip').click();
    await modal.getByText('明天').click();
    await p.locator('.due-dialog[open] .due-end button').last().click();
    await p.keyboard.press('Escape');
    await p.locator('.input-shell .due-chip:has-text("明天")').waitFor();
    await p.locator('.message-metadata .due-chip').last().click();
    await modal.getByRole('button', { name: '取消' }).click();
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('synca-settings', { detail: 'general' })));
    const settings = p.locator('.desk-settings');
    await settings.locator('nav').getByText('日程', { exact: true }).click();
    await settings.getByText('AI识别截止时间').waitFor();
    assert.equal(await settings.locator('.agenda-smart span').count(), 0);
    const smart = settings.getByRole('switch', { name: 'AI识别截止时间' });
    await smart.check();
    assert.ok(await smart.isChecked());
    await smart.uncheck();
    const weekEnd = settings.getByRole('combobox', { name: '本周结束日' });
    const adjusted = '最后一个工作日（中国大陆）';
    const chooseEnd = async (name, friday, china) => {
      await weekEnd.click();
      assert.deepEqual(await settings.getByRole('option').allTextContents(), ['周日', '周五', adjusted]);
      await settings.getByRole('option', { name }).click();
      await weekEnd.getByText(name, { exact: true }).waitFor();
      assert.equal(await settings.getByText(/周六补班/).count(), Number(china));
      const prefs = await p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('synca.calendar.')))));
      assert.deepEqual([prefs.friday, prefs.china], [friday, china]);
    };
    await weekEnd.getByText('周日').waitFor();
    await chooseEnd('周五', true, false);
    await chooseEnd(adjusted, true, true);
    await p.screenshot({ path: '/tmp/prefs-' + dark + '.png' });
    await scope.getByText('全部待办').click();
    await scheduled.waitFor({ state: 'detached' });
    await chooseEnd('周日', false, false);
    assert.equal(await settings.getByRole('button', { name: '识别说明' }).count(), 0);
    assert.equal(await settings.getByText(/云端 AI/).count(), 0);
    await settings.locator('nav').getByText('提交反馈', { exact: true }).click();
    const link = settings.locator('.feedback-social a');
    await link.waitFor();
    const words = await link.locator('span').boundingBox(),
      arrow = await link.locator('svg').boundingBox();
    assert.ok(Math.abs(arrow.x - words.x - words.width) < 14);
    await p.screenshot({ path: '/tmp/feedback-' + dark + '.png' });
    assert.deepEqual(errors, []);
    await p.close();
  }
  for (const platform of ['macOS', 'Windows', 'Web']) {
    const p = await browser.newPage({ viewport: { width: 1140, height: 740 } });
    p.setDefaultTimeout(5500);
    await p.clock.setFixedTime(new Date('2026-12-17T01:00Z'));
    await p.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await p.addInitScript(platform => {
      localStorage.setItem('synca.calendar.acceptance-editor-r3', '{}');
      const prefs = { badge: true, scheduleBadge: true, ask: true, directory: '/tmp' };
      if (platform === 'Web') return;
      window.syncaDesktop = {
        platform, version: '1.2.2', session() {}, count() {}, subscribe: () => () => {},
        clearCompletedAvailable() {}, preferences: async () => ({ ...prefs }),
        change: async (key, value) => { prefs[key] = value; return { ...prefs }; },
      };
    }, platform);
    await p.goto(origin + '/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&neutralContent=1&plan=free' + (platform === 'macOS' ? '&dark=1&previouslySmart' : ''));
    const scheduled = p.locator('[data-category-id="work"] .category-agenda-count');
    if (platform === 'Web') {
      await p.locator('.agenda-pill').waitFor();
    } else {
      await scheduled.waitFor();
      assert.equal(await scheduled.innerText(), '2');
      assert.equal((await p.evaluate(() => window.syncaDesktop.preferences())).scheduleBadge, false);
    }
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('synca-settings', { detail: 'agenda' })));
    if (platform === 'Web') await p.getByRole('button', { name: '当前日程' }).click();
    await scheduled.waitFor({ state: 'attached' });
    const device = p.getByRole('switch', { name: '在此设备显示徽标' });
    assert.equal(await p.locator('.agenda-smart span').innerText(), 'Pro');
    const upgrade = p.locator('.agenda-upgrade');
    await upgrade.locator('svg').waitFor();
    await p.locator('.desk-settings').screenshot({ path: '/tmp/synca-free-' + platform + '.png' });
    assert.equal(await device.count(), 0);
    assert.equal(await scheduled.innerText(), '2');
    assert.equal(await p.getByRole('button', { name: '当前日程' }).getAttribute('aria-pressed'), 'true');
    if (platform === 'macOS') await upgrade.locator('.agenda-locked-switch').click();
    else if (platform === 'Windows') await upgrade.locator('.agenda-smart').click();
    else await upgrade.press('Enter');
    const purchase = p.locator('.desk-settings .plan-download-link');
    await purchase.waitFor();
    const target = await purchase.getAttribute('href');
    await p.keyboard.press('Escape');
    await p.locator('.desk-settings').waitFor({ state: 'hidden' });
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('synca-settings', { detail: 'upgrade' })));
    await purchase.waitFor();
    assert.equal(await purchase.getAttribute('href'), target);
    await p.locator('.desk-settings').screenshot({ path: '/tmp/plan201-' + platform + '.png' });
    await p.close();
  }
  const overlap = await browser.newPage();
  overlap.setDefaultTimeout(6000);
  await overlap.clock.setFixedTime(new Date('2026-12-17T01:00Z'));
  await overlap.goto(origin + '/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&weekEndsToday=1');
  const trigger = overlap.locator('.input-shell .due-chip');
  await trigger.click();
  const active = overlap.locator('.due-quick button[aria-pressed=true]');
  assert.deepEqual(await active.allTextContents(), ['今天']);
  await overlap.locator('.due-quick').getByText('本周', {exact:true}).click();
  assert.deepEqual(await active.allTextContents(), ['本周']);
  await overlap.locator('.due-dialog[open] .due-end button').last().click();
  await trigger.click();
  assert.deepEqual(await active.allTextContents(), ['今天']);
  await overlap.close();
  const feed = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  feed.setDefaultTimeout(5000);
  await feed.clock.setFixedTime(new Date('2026-12-17T01:00Z'));
  await feed.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await feed.goto(origin + '/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&agendaLong=1&neutralContent=1');
  await feed.locator('.agenda-pill').click();
  const list = feed.locator('.message-list');
  const input = feed.locator('.input-shell textarea');
  const send = async text => {
    await input.fill(text);
    await feed.locator('.send-btn').click();
  };
  const hit = feed.locator('.message-list .search-target');
  await list.getByText('稍后的事项 39', { exact: true }).waitFor();
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.ok(await list.evaluate(el => el.scrollTop > 1000));
  await send('屏外插入');
  await hit.getByText('屏外插入').waitFor();
  assert.ok(await hit.evaluate(el => {
    const row = el.getBoundingClientRect(), view = el.closest('.message-list').getBoundingClientRect();
    return row.top >= view.top && row.bottom <= view.bottom;
  }));
  assert.ok(await input.evaluate(el => el === document.activeElement));
  await list.evaluate(el => { el.scrollTop = 70; });
  await send('连续发送');
  await hit.getByText('连续发送').waitFor();
  assert.equal(await hit.count(), 1);
  assert.equal(await list.evaluate(el => el.scrollTop), 70);
  await list.evaluate(el => el.dispatchEvent(new WheelEvent('wheel')));
  await hit.waitFor({ state: 'detached' });
  await feed.locator('.agenda-select [role=combobox]').click();
  await feed.getByRole('option', { name: '今天', exact: true }).click();
  await feed.locator('.input-shell .due-chip').click();
  await feed.locator('.due-quick').getByText('明天').click();
  await feed.locator('.due-end button').last().click();
  await send('筛选范围以外');
  await feed.getByText('已添加到明天', { exact: true }).waitFor();
  assert.equal(await hit.count(), 0);
  assert.equal(await list.getByText('筛选范围以外').count(), 0);
  await feed.locator('.category-all').click();
  await feed.locator('.message-metadata > .message-created').first().waitFor();
  const frames = await feed.evaluate(async () =>
    (await import('/tests/schedule-session.ts')).firstScheduleFrames());
  assert.deepEqual(frames, [['alpha', 'week'], ['beta', 'month'], ['stale', null], [null, null]]);
  await feed.close();
  console.log('Agenda passed in light and dark, including legacy desktop badge migration');
} finally {
  await browser.close();
}
