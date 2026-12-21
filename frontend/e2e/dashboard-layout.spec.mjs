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
  const tiles = [];
  for (const label of ['Instanzen', 'Erreichbar', 'Fehler 24 h', 'Updates verfügbar']) {
    tiles.push(await page.getByText(label, { exact: true }).first().locator('..').boundingBox());
  }
  expect(Math.abs(tiles[0].x - cardBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[2].x + tiles[2].width - (cardBox.x + cardBox.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[3].x - panelBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tiles[3].x + tiles[3].width - (panelBox.x + panelBox.width))).toBeLessThanOrEqual(1);

  // Archived instances appear only in the archive section, not in the table.
  await expect(table.getByRole('link', { name: 'Archivierte Instanz', exact: true })).toHaveCount(0);
  await expect(page.getByText('Archiv (1)', { exact: true })).toBeVisible();
});
