import assert from 'node:assert/strict';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';

const origin = process.env.NOTE_TEST_ORIGIN || 'http://127.0.0.1:5188';
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/tests/acceptance-fixture.html' + (dark ? '?dark=1' : ''));
    await page.locator('.message-bubble').first().waitFor();
    await page.evaluate(async () => {
      const {installFocusModality} = await import('/src/utils/focusModality.ts');
      installFocusModality();
    });
    for (const forcedColors of ['none', 'active']) {
      await page.emulateMedia({forcedColors});
      for (const selector of ['.sidebar-resizer', '.message-list', '.message-bubble[data-message-id]']) {
        const target = page.locator(selector).first();
        await target.focus();
        assert.equal(await target.evaluate(el => document.activeElement === el && el.matches(':focus-visible')), true);
        assert.equal(await target.evaluate(el => getComputedStyle(el).outlineStyle), 'none', selector + ' must not acquire a container outline');
      }
      const separator = page.locator('.sidebar-resizer');
      await separator.focus();
      assert.equal(await separator.evaluate(el => getComputedStyle(el, '::after').opacity), '0.45', 'separator retains its own focus indicator');
      const button = page.locator('.message-bubble button').first();
      await button.focus();
      assert.notEqual(await button.evaluate(el => getComputedStyle(el).outlineStyle), 'none', 'row actions retain keyboard focus indication');
    }
    await page.close();
  }
  console.log('PASS: container outlines suppressed; separator and action focus retained in light/dark and forced colors');
} finally {
  await browser.close();
}
