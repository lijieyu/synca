import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright-core/index.mjs';

const origin = process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5188';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
try {
  for (const platform of ['Web', 'macOS', 'Windows']) for (const mode of ['Light', 'Dark']) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 960 }, deviceScaleFactor: 2 });
    await page.addInitScript(platform => {
      if (platform === 'Web') return;
      const prefs = { badge: true, scheduleBadge: false, ask: true, directory: '/tmp' };
      window.syncaDesktop = {
        platform, version: '1.3.0', session() {}, count() {}, subscribe: () => () => {},
        clearCompletedAvailable() {}, preferences: async () => ({ ...prefs }),
        change: async (key, value) => { prefs[key] = value; return { ...prefs }; },
      };
    }, platform);
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-18T01:00Z'));
    await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await page.goto(origin + '/tests/acceptance-fixture.html?lng=zh-Hans&agenda=1&feedSections=1' + (mode === 'Dark' ? '&dark=1' : ''));
    const work = page.locator('[data-category-id=work]');
    const headers = page.locator('.message-list-content button[aria-expanded][aria-controls^="inline-"]');
    const section = id => page.locator('[aria-controls="inline-' + id + '-records"]');
    const shot = async state => {
      if (!process.env.SECTION_SHOTS) return;
      await page.mouse.move(0, 0);
      await page.waitForTimeout(550);
      await page.screenshot({ path: process.env.SECTION_SHOTS + '/' + (platform === 'Web' ? 'Desktop' : platform) + state + mode + '.png' });
    };
    await page.locator('.category-all').click();
    const library = section('library');
    const state = () => library.getAttribute('aria-expanded');
    assert.equal(await state(), 'false');
    assert.equal(await page.locator('[data-message-id=reference]').count(), 0);
    await library.click();
    await page.locator('#inline-library-records [data-message-id=reference]').waitFor();
    await page.reload();
    await page.locator('#inline-library-records [data-message-id=reference]').waitFor();
    assert.equal(await state(), 'true');
    await library.click();
    await page.reload();
    assert.equal(await state(), 'false');
    await work.click();
    await section('library').waitFor();
    assert.deepEqual(await headers.evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-controls'))),
      ['inline-library-records', 'inline-completed-records', 'inline-inbox-records']);
    assert.equal(await page.locator('[data-message-id]').count(), 4);
    const counts = () => headers.locator('.inline-library-count').allTextContents();
    assert.deepEqual(await counts(), ['1', '1', '2']);
    await shot('');
    for (const id of ['library', 'completed', 'inbox']) {
      await section(id).click();
      assert.equal(await section(id).getAttribute('aria-expanded'), 'false');
    }
    assert.equal(await page.locator('[data-message-id]').count(), 0);
    assert.deepEqual(await counts(), ['1', '1', '2']);
    await shot('Closed');
    await page.locator('[data-category-id=ideas]').click();
    await page.locator('[data-message-id=shopping]').waitFor();
    assert.equal(await headers.count(), 1);
    await work.click();
    assert.equal(await section('inbox').getAttribute('aria-expanded'), 'false');
    await page.keyboard.press(platform === 'Windows' ? 'Control+f' : 'Meta+f');
    await page.locator('.message-search-field input').fill('首页方案');
    await page.locator('.message-search-result').first().click();
    await page.locator('[data-message-id=finished]').waitFor();
    assert.equal(await section('inbox').getAttribute('aria-expanded'), 'false');
    await page.locator('.input-shell textarea').fill('核对会场地址');
    await page.locator('.send-btn').click();
    await page.locator('#inline-inbox-records').getByText('核对会场地址').waitFor();
    assert.deepEqual(await counts(), ['1', '1', '3']);
    await section('completed').click();
    await page.locator('[data-message-id=demo]').hover();
    await page.locator('[data-message-id=demo]').getByLabel('标记完成').click();
    await page.locator('[data-message-id=demo]').waitFor({ state:'detached' });
    assert.deepEqual(await counts(), ['1', '2', '2']);
    await section('completed').click();
    await page.locator('#inline-completed-records [data-message-id=demo]').waitFor();
    assert.equal(await section('library').getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
    await page.close();
    console.log(platform, mode, 'passed');
  }
} finally { await browser.close(); }
