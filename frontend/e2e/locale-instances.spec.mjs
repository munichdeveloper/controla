import { test, expect, mockApi, seedSession, demo } from './fixtures.mjs';

// Umlauts and frequent German words of this area; test data below is English only.
const german = /[äöüÄÖÜß]|\b(Instanz|Instanzen|Fehler|Wartung|Abbrechen|Speichern|Keine?|Nie|Aktiv|Inaktiv|Alle|Archiv|Letzter?|Ende|Grund|Zustand|Anzahl|Dienste|Diagnose|und|oder|nicht|mit|der|die|das)\b/i;

async function expectEnglishOnly(page) {
  const texts = await page.evaluate(() => [
    document.body.innerText,
    ...[...document.querySelectorAll('[aria-label], [title], [placeholder]')]
      .flatMap(element => ['aria-label', 'title', 'placeholder'].map(name => element.getAttribute(name) || '')),
  ]);
  expect(texts.join('\n').split('\n').filter(line => german.test(line))).toEqual([]);
}

async function open(page, options) {
  const api = await mockApi(page, options);
  await seedSession(page);
  await page.addInitScript(() => window.localStorage.setItem('controla.locale', 'en'));
  return api;
}

const occurredAt = '2026-11-04T09:00:00Z';

test('empty overview and the add dialog are English', async ({ page }) => {
  await open(page, { instances: [{ ...demo, archivedAt: occurredAt }] });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Instance overview', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No instances connected' })).toBeVisible();
  await page.getByText('Archive (1)', { exact: true }).click();
  await expectEnglishOnly(page);

  await page.getByRole('button', { name: '+ Add instance' }).click();
  await expect(page.getByRole('heading', { name: 'Add new instance' })).toBeVisible();
  await expectEnglishOnly(page);
});

test('filled overview and the archive dialog are English', async ({ page }) => {
  await open(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: demo.name, exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Last contact' })).toBeVisible();
  await expectEnglishOnly(page);

  await page.getByRole('button', { name: 'Remove from view', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Monitoring will be paused.');
  await expectEnglishOnly(page);
});

test('instance page with the workflow and error tabs is English', async ({ page }) => {
  await open(page);
  await page.route('**/api/instances/demo/workflows', route => route.fulfill({
    json: [{ id: 'wf1', name: 'Process orders', active: true, lastRunAt: null, lastErrorAt: null }],
  }));
  await page.route('**/api/instances/demo/events*', route => route.fulfill({
    json: [{ id: 'e1', severity: 'ERROR', occurredAt, payload: { workflowId: 'wf1', errorMessage: 'status 503', node: 'HTTP Request' } }],
  }));
  await page.goto('/instances/demo');
  await expect(page.getByRole('heading', { name: 'Basic information' })).toBeVisible();
  await expectEnglishOnly(page);

  const tabs = page.getByRole('navigation', { name: 'Instance details' });
  await tabs.getByRole('button', { name: 'Workflows', exact: true }).click();
  await expect(page.getByRole('cell', { name: /Process orders/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Last run' })).toBeVisible();
  await expectEnglishOnly(page);

  await tabs.getByRole('button', { name: 'Errors', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Unknown workflow' })).toBeVisible();
  await expect(page.getByText('The connected service is unreachable.', { exact: false })).toBeVisible();
  await expectEnglishOnly(page);
});
