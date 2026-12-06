import { test, expect, mockApi, login, password } from './fixtures.mjs';

test('login shows Retry-After in minutes and allows retry after the limit clears', async ({ page }) => {
  await mockApi(page);
  let blocked = true;
  await page.route('**/api/auth/login', route => blocked
    ? route.fulfill({ status: 429, headers: { 'Retry-After': '61' }, body: 'Generic server message' })
    : route.fallback());
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeEnabled();
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByText('Zu viele Versuche. Bitte in 2 Minuten erneut versuchen.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  blocked = false;
  await login(page);
});
