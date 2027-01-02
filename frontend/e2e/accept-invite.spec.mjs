import { test, expect, mockApi, password } from './fixtures.mjs';

test('an invited person without an account joins the team', async ({ page }) => {
  const api = await mockApi(page);
  const sent = () => api.calls.filter(call => call.path === '/auth/accept-invite').map(call => call.data);
  await page.goto('/accept-invite?token=valid-token');

  await expect(page.getByText('Du wurdest in ein Team in Controla eingeladen.')).toBeVisible();
  await expect(page).toHaveURL('/accept-invite');
  await expect(page.getByRole('banner')).toHaveCount(0);
  expect(sent()).toEqual([]);

  await page.getByRole('button', { name: 'Einladung annehmen' }).click();
  await page.getByLabel('Vorname (freiwillig)').fill('Erika');
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByLabel('Passwort wiederholen').fill(password);
  await page.getByRole('button', { name: 'Konto anlegen' }).click();

  await expect(page.getByText('Dein Konto ist angelegt.')).toBeVisible();
  expect(sent()).toEqual([{ token: 'valid-token' }, { token: 'valid-token', password, firstName: 'Erika' }]);
  await page.getByRole('button', { name: 'Zur Anmeldung' }).click();
  await expect(page).toHaveURL('/login');
});
