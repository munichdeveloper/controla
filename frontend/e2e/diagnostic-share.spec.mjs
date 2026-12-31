import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const report = {
  instanceId: 'demo', generatedAt: '2026-11-04T10:00:00Z', durationMs: 10, overallStatus: 'FAIL', conclusions: [],
  checks: [{
    id: 'n8n.reachability', category: 'CONNECTIVITY', status: 'FAIL', title: 'Erreichbarkeit der Basis-URL',
    summary: "Der Hostname 'n8n.example.com' lässt sich nicht auflösen (DNS).", hint: null,
    details: { baseUrl: 'https://n8n.example.com' }, durationMs: 5,
  }],
};

async function openDiagnostics(page) {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page);
  await page.route('**/api/instances/demo/diagnostics', route => route.fulfill({ json: report }));
  await seedSession(page);
  await page.goto('/instances/demo');
  await page.getByRole('navigation', { name: 'Instanzdetails' }).getByRole('button', { name: 'Diagnose', exact: true }).click();
  return page.getByRole('button', { name: 'Bericht teilen', exact: true });
}

test('shared report can be edited and copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const share = await openDiagnostics(page);
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Bericht teilen' });
  const field = dialog.getByRole('textbox');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/Hostname '\[entfernt\]'/);
  await expect(field).not.toHaveValue(/example\.com/);

  await field.fill('Mein geänderter Text');
  await dialog.getByRole('button', { name: 'Kopieren', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Kopiert');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Mein geänderter Text');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(share).toBeFocused();
});

test('without a clipboard the text is selected for manual copying', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  const share = await openDiagnostics(page);
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Bericht teilen' });
  await dialog.getByRole('button', { name: 'Kopieren', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Bitte mit Strg+C kopieren');
  expect(await dialog.getByRole('textbox').evaluate(el => el.selectionEnd - el.selectionStart === el.value.length)).toBe(true);
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(share).toBeFocused();
});
