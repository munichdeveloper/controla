import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const entry = index => ({
  occurredAt: '2026-11-04T10:00:00Z', subject: '', userName: 'admin', ip: '2001:db8:85a3:8d3:1319:8a2e:370:7348',
  action: index === 0 ? 'INSTANCE_DELETED' : 'LOGIN', targetType: 'INSTANCE',
  targetId: index === 1 ? 'demo' : 'a-very-long-target-id-without-any-break-0123456789012345678901234567890123456789',
  result: 'SUCCESS', detail: 'test-detail',
});

async function openAuditLog(page) {
  await mockApi(page, { features: { 'security.audit-log': true } });
  const queries = [];
  await page.context().route('**/api/premium/audit/events?**', route => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(Object.fromEntries(params));
    return route.fulfill({ json: { events: [entry(0), entry(1)], page: Number(params.get('page')), size: 50, total: 120 } });
  });
  await seedSession(page);
  await page.goto('/settings/security');
  await page.getByRole('link', { name: 'Audit-Log öffnen' }).click();
  await expect(page.getByRole('heading', { name: 'Audit-Log', exact: true })).toBeVisible();
  return queries;
}

test('opens, filters and pages the audit log', async ({ page }) => {
  const queries = await openAuditLog(page);
  await expect(page.getByRole('cell').filter({ hasText: 'Instanz gelöscht' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Production n8n' })).toHaveAttribute('href', '/instances/demo');
  await expect(page.getByRole('link', { name: 'Sicherheit', exact: true }).first()).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText('Seite 2 von 3')).toBeVisible();

  await page.getByLabel('Ereignis', { exact: true }).selectOption('INSTANCE_DELETED');
  await expect(page).toHaveURL('/settings/security/audit-log?action=INSTANCE_DELETED');
  await expect(page.getByText('Seite 1 von 3')).toBeVisible();

  await page.getByLabel('Zeitraum', { exact: true }).selectOption('custom');
  await page.getByLabel('Beginn', { exact: true }).fill('2026-11-01');
  await page.getByLabel('Ende', { exact: true }).fill('2026-11-04');
  await expect.poll(() => queries.at(-1)).toMatchObject({
    from: '2026-10-31T23:00:00.000Z', to: '2026-11-04T22:59:59.999Z', action: 'INSTANCE_DELETED', page: '0',
  });
  await page.reload();
  await expect(page.getByLabel('Beginn', { exact: true })).toHaveValue('2026-11-01');
  await expect(page.getByLabel('Ereignis', { exact: true })).toHaveValue('INSTANCE_DELETED');
  await expect(page.getByRole('link', { name: 'CSV herunterladen' }))
    .toHaveAttribute('href', /events\.csv\?from=2026-10-31.*action=INSTANCE_DELETED/);
});

test('shows cards without horizontal scrolling on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openAuditLog(page);
  await expect(page.getByRole('cell').filter({ hasText: 'Instanz gelöscht' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
