import { test, expect, mockApi, password } from './fixtures.mjs';

test('a member of several tenants chooses one after the password', async ({ page }) => {
  await mockApi(page, { edition: 'Hosted Ops', features: {} });
  const chosen = [];

  // Registered after the fixtures, so it answers first and hands the rest on.
  await page.context().route('**/api/auth/login**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/auth/login') {
      return route.fulfill({ json: {
        requiresTenantSelection: true,
        tenants: [{ id: 'test-own', name: 'Eigener Mandant' }, { id: 'test-team', name: 'Team' }],
        selectionToken: 'test-selection-token',
      } });
    }
    expect(url.pathname).toBe('/api/auth/login/tenant');
    expect(request.headers()['x-controla-session-cookie']).toBe('true');
    chosen.push(request.postDataJSON());
    if (chosen.length === 1) return route.fulfill({ status: 403, json: { error: 'tenant_unavailable' } });
    await page.context().addCookies([{ name: 'controla_session', value: 'admin', url: url.origin }]);
    return route.fulfill({ json: { token: 'test-token', tenantId: 'test-team' } });
  });

  await page.goto('/login');
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Wo möchtest du arbeiten?' })).toBeFocused();
  await expect(page).toHaveURL('/login');

  await page.getByRole('button', { name: 'Eigener Mandant' }).press('Enter');
  await expect(page.getByText('Auf diesen Mandanten kannst du gerade nicht zugreifen.')).toBeVisible();
  await page.getByRole('button', { name: 'Team', exact: true }).press('Enter');

  await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
  expect(chosen.map(body => body.tenantId)).toEqual(['test-own', 'test-team']);
  expect(chosen[1].selectionToken).toBe('test-selection-token');
});
