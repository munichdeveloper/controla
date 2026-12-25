import { test, expect, mockApi } from './fixtures.mjs';

for (const path of ['/ai-models', '/settings/backups', '/settings/alerts', '/instances/demo']) {
  test(`${path} without a session leads to the login`, async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(path);
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeEnabled();
    await expect(page.getByText('mit diesem Server nicht verfügbar')).toHaveCount(0);
    // Only the session check and the license lookup: the guarded page never ran.
    expect(api.calls.filter(call => !['/auth/me', '/license'].includes(call.path))).toEqual([]);
  });
}
