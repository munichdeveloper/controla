import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const longError = `WorkflowError:${'details'.repeat(20)}`;

test('dashboard table card does not stretch to the height of the error panel at xl', async ({ page }) => {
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
  const lastRow = table.locator('tbody tr').last();
  const cardBox = await card.boundingBox();
  const rowBox = await lastRow.boundingBox();
  const panelBox = await page.locator('aside').filter({ hasText: 'Letzter Fehler' }).boundingBox();

  // The error panel is meaningfully taller than the table, so a stretched card would be visible.
  expect(panelBox.height).toBeGreaterThan(cardBox.height + 50);
  // The card ends directly below the last instance row (allowing for its 1px bottom border).
  expect(cardBox.y + cardBox.height - (rowBox.y + rowBox.height)).toBeLessThanOrEqual(2);

  // Archived instances appear only in the archive section, not in the table.
  await expect(table.getByRole('link', { name: 'Archivierte Instanz', exact: true })).toHaveCount(0);
  await expect(page.getByText('Archiv (1)', { exact: true })).toBeVisible();
});
