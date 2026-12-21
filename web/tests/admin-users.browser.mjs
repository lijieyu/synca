import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright-core/index.mjs';

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(8000);
  await p.addInitScript(() => {
    localStorage.setItem('authToken', 'fixture');
    localStorage.setItem('isAdmin', 'true');
  });
  await p.route('**/me/access-status', route => route.fulfill({ json: { userId: 'fixture', isAdmin: true } }));
  await p.route('**/api/admin/users?*', route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page'));
    const users = Array.from({ length: page === 3 ? 1 : 100 }, (_, i) => ({
      id: String((page - 1) * 100 + i + 1), loginMethods: ['email'], plan: 'Free',
      registeredAt: '2026-01-01', lastActive: '2026-01-02', todoCount: 0,
    }));
    return route.fulfill({ json: { users, total: 201, page, pageSize: 100 } });
  });
  await p.goto((process.env.ADMIN_TEST_ORIGIN || 'http://127.0.0.1:5197') + '/admin?tab=users');
  const next = p.getByRole('button', { name: 'Next page' });
  const prev = p.getByRole('button', { name: 'Previous page' });
  const check = async (range, size) => {
    await p.getByText(range, { exact: true }).first().waitFor();
    assert.equal(await p.locator('tbody tr').count(), size);
    assert.equal(await p.locator('.admin-content').evaluate(el => el.scrollTop), 0);
  };
  await check('1–100 of 201', 100);
  assert.ok(await prev.first().isDisabled());
  await next.last().click();
  await check('101–200 of 201', 100);
  await p.reload();
  await check('101–200 of 201', 100);
  await next.first().click();
  await check('201–201 of 201', 1);
  assert.ok(await next.first().isDisabled());
  await prev.first().click();
  await check('101–200 of 201', 100);
  console.log('Admin Users pagination passed');
} finally {
  await browser.close();
}
