import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const catalog = {
  instanceId: 'demo', scannedAt: '2026-11-14T12:00:00Z', workflowCount: 3,
  services: [{
    key: 'test-mail', category: 'EMAIL', label: 'Mailversand',
    credentialType: 'smtp', credentialId: null, credentialName: 'Testzugang',
    host: 'mail.example.com', dynamicTargets: true, probe: null,
    usedBy: [
      { workflowId: 'first', workflowName: 'Bestellbestätigung', workflowActive: true, nodeNames: ['Mail senden'] },
      { workflowId: 'second', workflowName: 'Erinnerung', workflowActive: false, nodeNames: ['Erinnerung senden'] },
      { workflowId: 'third', workflowName: 'Belegversand', workflowActive: true, nodeNames: ['Beleg senden'] },
    ],
  }],
};

for (const edition of ['Community Edition', 'Hosted Ops']) {
  for (const enabled of [undefined, false]) {
    test(`catalog stays hidden without an enabled feature (${edition}, ${enabled})`, async ({ page }) => {
      const api = await mockApi(page, {
        edition,
        features: enabled === undefined ? {} : { 'services.catalog': enabled },
      });
      await seedSession(page);
      await page.goto('/instances/demo');
      await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Workflows', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Bestellung verarbeiten', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Dienste', exact: true })).toHaveCount(0);
      expect(api.calls.filter(call => call.path.endsWith('/services'))).toEqual([]);
    });
  }
}

test('catalog loads on tab activation, expands usage and explicitly refreshes', async ({ page }) => {
  await mockApi(page, { features: { 'services.catalog': true } });
  await seedSession(page);
  const requests = [];
  let releaseScan;
  const scanGate = new Promise(resolve => { releaseScan = resolve; });
  await page.route('**/api/instances/demo/services*', async route => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    await scanGate;
    const refreshed = url.searchParams.get('refresh') === 'true';
    await route.fulfill({ json: refreshed ? { ...catalog, workflowCount: 4, services: [] } : catalog });
  });

  await page.goto('/instances/demo');
  await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
  expect(requests).toEqual([]);

  await page.getByRole('button', { name: 'Dienste', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Dienste werden eingelesen…');
  await expect(page.getByRole('button', { name: 'Wird eingelesen…', exact: true })).toBeDisabled();
  releaseScan();

  const group = page.getByRole('region', { name: 'E-Mail', exact: true });
  await expect(group.getByText('Mailversand', { exact: true })).toBeVisible();
  await expect(group.getByText('mail.example.com', { exact: true })).toBeVisible();
  await expect(group.getByText('dynamische Adressen', { exact: true })).toBeVisible();
  await expect(group.getByText('Nicht überwacht', { exact: true })).toBeVisible();
  await expect(group.getByText('Bestellbestätigung', { exact: false })).toBeHidden();
  await group.locator('summary').click();
  await expect(group.getByText('Bestellbestätigung', { exact: false })).toBeVisible();
  await expect(group.getByText('Nodes: Mail senden', { exact: true })).toBeVisible();
  expect(requests).toEqual(['']);

  await page.getByRole('button', { name: 'Neu einlesen', exact: true }).click();
  await expect(page.getByText('In den Workflows dieser Instanz wurden keine externen Dienste gefunden.', { exact: true })).toBeVisible();
  await expect(page.getByText('4 Workflows gelesen', { exact: false })).toBeVisible();
  expect(requests).toEqual(['', '?refresh=true']);
});

test('a catalog error stays inside the tab and can be retried', async ({ page }) => {
  await mockApi(page, { features: { 'services.catalog': true } });
  await seedSession(page);
  let failing = true;
  await page.route('**/api/instances/demo/services*', route => route.fulfill({
    status: failing ? 502 : 200,
    json: failing ? { error: 'n8n ist nicht erreichbar.' } : catalog,
  }));

  await page.goto('/instances/demo');
  await page.getByRole('button', { name: 'Dienste', exact: true }).click();
  const catalogError = page.getByRole('alert').filter({ hasText: 'Der Dienstkatalog konnte nicht geladen werden' });
  await expect(catalogError).toHaveText('Der Dienstkatalog konnte nicht geladen werden: n8n ist nicht erreichbar.');
  await expect(page.getByRole('heading', { name: 'Production n8n', exact: true })).toBeVisible();

  failing = false;
  await page.getByRole('button', { name: 'Neu einlesen', exact: true }).click();
  await expect(catalogError).toHaveCount(0);
  await expect(page.getByText('Mailversand', { exact: true })).toBeVisible();
});
