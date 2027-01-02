import { test, expect, mockApi, seedSession, login } from './fixtures.mjs';

const permissions = { write: false, diagnostics: false, billing: false, team: false };
const features = {
  'instances.archive': true, 'instances.delete': true, 'backup.scheduled': true,
  'companion.manage': true,
};
const notice = 'Du hast Lesezugriff. Ändern können das Inhaber und Admins deines Teams.';

test('a read-only user sees data but no controls for changes', async ({ page }) => {
  const state = await mockApi(page, { edition: 'Hosted Ops', features, permissions });
  await page.goto('/login');
  await login(page);

  await expect(page.getByRole('link', { name: 'Production n8n' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Instanz hinzufügen' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Production n8n bearbeiten' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aus Ansicht entfernen' })).toHaveCount(0);

  await page.goto('/instances/demo');
  await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Companion', exact: true })).toHaveCount(0);

  await page.goto('/settings/alerts');
  await expect(page.getByText(notice)).toBeVisible();
  await expect(page.locator('#email')).toHaveValue('alerts@example.com');
  await expect(page.locator('#email')).toBeDisabled();

  await page.goto('/settings/backups');
  await expect(page.getByText(notice)).toBeVisible();
  await expect(page.locator('#googleDriveFolderId')).toHaveValue('test-folder');
  await expect(page.locator('#googleDriveFolderId')).toBeDisabled();

  expect(state.calls.filter(call => call.path.startsWith('/premium/companion/'))).toEqual([]);
  expect(state.calls.filter(call => ['PUT', 'DELETE'].includes(call.method))).toEqual([]);
});

test('a read-only user without instances gets no setup wizard', async ({ page }) => {
  await mockApi(page, { edition: 'Hosted Ops', features, permissions, instances: [] });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByText('Es sind noch keine Instanzen verbunden.')).toBeVisible();
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/$/);
});
