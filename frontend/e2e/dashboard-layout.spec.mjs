import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const longError = `WorkflowError:${'details'.repeat(20)}`;

test('dashboard table card matches the error panel height and tiles align with table and panel at xl', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await mockApi(page);
  api.instances.push(
    { ...api.instances[0], id: 'second', name: 'Staging n8n', baseUrl: 'https://staging.example.com' },
    { ...api.instances[0], id: 'archived', name: 'Archivierte Instanz', baseUrl: 'https://archived.example.com', archivedAt: '2026-11-04T09:00:00Z', slotAvailableAt: '2026-11-04T15:00:00Z' },
  );
  // Page routes take precedence over the shared context fixture routes.
  await page.route('**/api/instances/demo/error-patterns?*', route => route.fulfill({ json: [{
    errorMessage: longError, count: 12, lastOccurred: '2026-11-04T10:00:00Z',
    affectedWorkflows: ['Bestellung verarbeiten'],
  }] }));
  await page.route('**/api/instances/demo/events?*', route => route.fulfill({ json: [{
    id: 'test-event', severity: 'ERROR', occurredAt: '2026-11-04T10:00:00Z',
    payload: { workflowName: 'Bestellung verarbeiten', workflowId: 'wf1', errorMessage: longError },
  }] }));
  await seedSession(page);
  await page.goto('/');

  const table = page.locator('table');
  await expect(table.getByRole('link', { name: 'Staging n8n', exact: true })).toBeVisible();
  await expect(page.locator('aside').filter({ hasText: 'Letzter Fehler' })).toContainText(longError);

  const card = table.locator('..');
  const cardBox = await card.boundingBox();
  const panelBox = await page.locator('aside').filter({ hasText: 'Letzter Fehler' }).boundingBox();

  // Card and panel are equally tall and end flush at the bottom.
  expect(Math.abs(cardBox.y + cardBox.height - (panelBox.y + panelBox.height))).toBeLessThanOrEqual(2);

  // Stat tiles line up with the table card (first three) and the panel (fourth).
  const tileLocator = page.getByTestId('stat-tile');
  await expect(tileLocator).toHaveCount(4);
  const tiles = [];
  for (let i = 0; i < 4; i++) tiles.push(await tileLocator.nth(i).boundingBox());
  expect(Math.abs(tiles[0].x - cardBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[2].x + tiles[2].width - (cardBox.x + cardBox.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[3].x - panelBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[3].x + tiles[3].width - (panelBox.x + panelBox.width))).toBeLessThanOrEqual(1);

  // Archived instances appear only in the archive section, not in the table.
  await expect(table.getByRole('link', { name: 'Archivierte Instanz', exact: true })).toHaveCount(0);
  await expect(page.getByText('Archiv (1)', { exact: true })).toBeVisible();
});

for (const { title, errorMessage, hint } of [
  {
    title: 'explains a known n8n error',
    errorMessage: 'The resource you are requesting could not be found',
    hint: 'Die angefragte Ressource wurde nicht gefunden. Prüfe im Workflow die Adresse oder ID, die der Node abfragt.',
  },
  { title: 'adds no hint to an unknown error', errorMessage: 'Something unexpected happened', hint: null },
]) {
  test(`latest error panel ${title} and links to the workflow`, async ({ page }) => {
    const api = await mockApi(page);
    api.instances[0].baseUrl = 'https://n8n.example.com/';
    await page.route('**/api/instances/demo/error-patterns?*', route => route.fulfill({ json: [{
      errorMessage, count: 1, lastOccurred: '2026-11-04T10:00:00Z',
      affectedWorkflows: ['Bestellung verarbeiten'],
    }] }));
    await page.route('**/api/instances/demo/events?*', route => route.fulfill({ json: [{
      id: 'test-event', severity: 'ERROR', occurredAt: '2026-11-04T10:00:00Z',
      payload: { workflowName: 'Bestellung verarbeiten', workflowId: 'wf1', errorMessage },
    }] }));
    await seedSession(page);
    await page.goto('/');

    const panel = page.locator('aside').filter({ hasText: 'Letzter Fehler' });
    const link = panel.getByRole('link', { name: 'Workflow in n8n öffnen' });
    await expect(link).toHaveAttribute('href', 'https://n8n.example.com/workflow/wf1');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(panel.getByText('Originalmeldung aus n8n')).toBeVisible();
    await expect(panel.getByText(errorMessage, { exact: true })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Instanz öffnen →' })).toBeVisible();
    if (hint) {
      await expect(panel.getByText(hint, { exact: true })).toBeVisible();
    } else {
      await expect(panel).not.toContainText('Der angebundene Dienst');
      await expect(panel).not.toContainText('Die angefragte Ressource');
    }
  });
}
