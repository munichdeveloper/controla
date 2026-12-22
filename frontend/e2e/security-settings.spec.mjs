import { test, expect, mockApi, seedSession } from './fixtures.mjs';

async function openSecurity(page) {
  const api = await mockApi(page, { features: { 'auth.session_revocation': true } });
  await seedSession(page);
  await page.context().addCookies([{ name: 'XSRF-TOKEN', value: 'test-csrf-token', url: 'http://127.0.0.1:3027' }]);
  await page.goto('/');
  await page.getByRole('link', { name: 'Sicherheit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sicherheit', exact: true })).toBeVisible();
  return api;
}

test('logout-all requires confirmation, sends CSRF and returns to login', async ({ page }) => {
  const api = await openSecurity(page);
  const button = page.getByRole('button', { name: 'Auf allen Geräten abmelden', exact: true });
  page.once('dialog', dialog => dialog.dismiss());
  await button.click();
  expect(api.calls.some(call => call.path === '/auth/logout-all')).toBe(false);

  page.once('dialog', dialog => dialog.accept());
  const [request] = await Promise.all([
    page.waitForRequest(request => new URL(request.url()).pathname === '/api/auth/logout-all'),
    button.click(),
  ]);
  expect(request.method()).toBe('POST');
  expect(request.headers()['x-xsrf-token']).toBe('test-csrf-token');
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeEnabled();
  expect((await page.context().cookies()).some(cookie => cookie.name === 'controla_session')).toBe(false);
});

test('a failed logout-all keeps the session and offers a retry', async ({ page }) => {
  const api = await openSecurity(page);
  api.failLogoutAll = true;
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auf allen Geräten abmelden', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Abmelden fehlgeschlagen' })).toBeVisible();
  await expect(page).toHaveURL('/settings/security');
  expect((await page.context().cookies()).some(cookie => cookie.name === 'controla_session')).toBe(true);
  api.failLogoutAll = false;
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auf allen Geräten abmelden', exact: true }).click();
  await expect(page).toHaveURL('/login');
});

test('older backends hide the security link and logout-all control', async ({ page }) => {
  const api = await mockApi(page, { features: {} });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sicherheit', exact: true })).toHaveCount(0);
  await page.goto('/settings/security');
  await expect(page.getByText('Das Abmelden auf allen Geräten ist mit diesem Server noch nicht verfügbar.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Auf allen Geräten abmelden', exact: true })).toHaveCount(0);
  expect(api.calls.some(call => call.path === '/auth/logout-all')).toBe(false);
});
