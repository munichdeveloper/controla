import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const longName = `Production-${'instance'.repeat(12)}`;
const longUrl = `https://${'long-hostname-'.repeat(8)}example.com/n8n`;
const longError = `WorkflowError:${'details'.repeat(30)}`;

async function expectNoPageOverflow(page) {
  await expect.poll(() => page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))).toEqual({ width: 375, scrollWidth: 375 });
}

async function expectTableScrolls(page) {
  const container = page.locator('table').locator('..');
  await expect.poll(() => container.evaluate(element => {
    element.scrollLeft = 100;
    return element.scrollLeft;
  })).toBeGreaterThan(0);
  await expectNoPageOverflow(page);
}

for (const edition of ['Community Edition', 'Hosted Ops']) {
  test(`instance details contain mobile overflow in ${edition}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const api = await mockApi(page, { edition, features: {
      'diagnostics.report': true,
      'services.catalog': true,
      'companion.manage': edition === 'Hosted Ops',
      'backup.scheduled': edition === 'Hosted Ops',
      // Premium reports these keys for the Incidents and Uptime tabs; the CE does not.
      'instances.incidents': edition === 'Hosted Ops',
      'instances.uptime': edition === 'Hosted Ops',
    } });
    Object.assign(api.instances[0], { name: longName, baseUrl: longUrl });
    // Page routes take precedence over the shared context fixture routes.
    await page.route('**/api/instances/demo/error-patterns?*', route => route.fulfill({ json: [{
      errorMessage: longError, count: 12, lastOccurred: '2026-11-04T10:00:00Z',
      affectedWorkflows: ['Bestellung verarbeiten'],
    }] }));
    await page.route('**/api/instances/demo/events?*', route => route.fulfill({ json: [{
      id: 'test-event', severity: 'ERROR', occurredAt: '2026-11-04T10:00:00Z',
      payload: { workflowName: longName, workflowId: 'wf1', errorMessage: longError },
    }] }));
    await page.route('**/api/instances/demo/services', route => route.fulfill({ json: {
      scannedAt: '2026-11-04T10:00:00Z', workflowCount: 1,
      services: [{ key: 'test-service', category: 'HTTP', label: 'Test API', host: longUrl,
        dynamicTargets: false, probe: null, credentialType: null,
        usedBy: [{ workflowId: 'wf1', workflowName: longName, workflowActive: true, nodeNames: ['Request'] }],
      }],
    } }));
    await page.route('**/api/instances/demo/diagnostics', route => route.fulfill({ json: {
      instanceId: 'demo', generatedAt: '2026-11-04T10:00:00Z', durationMs: 10,
      overallStatus: 'OK', conclusions: [], checks: [],
    } }));
    await page.route('**/api/premium/instances/demo/incidents', route => route.fulfill({ json: [{
      id: 'test-incident', startedAt: '2026-11-04T10:00:00Z', resolvedAt: null,
      resolved: false, downtimeSeconds: 60, message: longError,
    }] }));
    await page.route('**/api/premium/instances/demo/uptime', route => route.fulfill({ json: {
      last24Hours: 99, last7Days: 99, last30Days: 99,
      last3Months: 99, last6Months: 99, last12Months: 99,
    } }));
    await seedSession(page);
    await page.goto('/instances/demo');

    await expect(page.getByRole('heading', { name: longName, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
    await expect(page.getByText('Zuletzt gesehen', { exact: true })).toBeVisible();
    if (edition === 'Hosted Ops') await expect(page.getByText('Letztes Backup', { exact: true })).toBeVisible();
    await expectNoPageOverflow(page);

    const tabs = page.getByRole('navigation', { name: 'Instanzdetails' });
    const scroller = tabs.locator('..');
    await expect.poll(() => scroller.evaluate(element => {
      element.scrollLeft = element.scrollWidth;
      return element.scrollLeft;
    })).toBeGreaterThan(0);
    await expect(tabs.getByRole('button', { name: 'Diagnose', exact: true })).toHaveCount(1);
    if (edition === 'Hosted Ops') await expect(tabs.getByRole('button', { name: 'Companion', exact: true })).toHaveCount(1);
    await expectNoPageOverflow(page);

    for (const [tab, content, table] of [
      ['Workflows', 'Bestellung verarbeiten', true],
      ['Fehler', longError, false],
      ['Fehlermuster', longError, true],
      ['Dienste', 'Test API', false],
      ['Diagnose', 'Diagnosebericht', false],
      ...(edition === 'Hosted Ops' ? [
        ['Incidents', longError, true], ['Uptime', 'Letzte 24 Stunden', false],
      ] : []),
    ]) {
      await tabs.getByRole('button', { name: tab, exact: true }).click();
      await expect(page.getByText(content, { exact: true })).toBeVisible();
      await expectNoPageOverflow(page);
      if (table) await expectTableScrolls(page);
    }

    await tabs.getByRole('button', { name: 'Übersicht', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
    await expectNoPageOverflow(page);
  });
}

const tabBarFeatures = premium => ({
  'diagnostics.report': true,
  'services.catalog': true,
  'companion.manage': premium,
  'instances.incidents': premium,
  'instances.uptime': premium,
});

async function openTabBar(page, { width, edition }) {
  await page.setViewportSize({ width, height: 812 });
  await mockApi(page, { edition, features: tabBarFeatures(edition === 'Hosted Ops') });
  await seedSession(page);
  await page.goto('/instances/demo');
  const tabs = page.getByRole('navigation', { name: 'Instanzdetails' });
  await expect(tabs.getByRole('button', { name: 'Diagnose', exact: true })).toHaveCount(1);
  if (edition === 'Hosted Ops') await expect(tabs.getByRole('button', { name: 'Uptime', exact: true })).toHaveCount(1);
  return { tabs, scroller: tabs.locator('..'), left: page.getByTestId('tab-fade-left'), right: page.getByTestId('tab-fade-right') };
}

test('instance tab bar marks hidden tabs with a gradient at 390px', async ({ page }) => {
  const { scroller, left, right } = await openTabBar(page, { width: 390, edition: 'Community Edition' });
  await expect(right).toBeVisible();
  await expect(left).toHaveCount(0);

  await scroller.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect(left).toBeVisible();
  await expect(right).toHaveCount(0);
});

test('instance tab bar shows a gradient at 768px with all Premium tabs', async ({ page }) => {
  const { left, right } = await openTabBar(page, { width: 768, edition: 'Hosted Ops' });
  await expect(right).toBeVisible();
  await expect(left).toHaveCount(0);
});

for (const edition of ['Community Edition', 'Hosted Ops']) {
  test(`instance tab bar has no gradient without overflow in ${edition}`, async ({ page }) => {
    const { left, right } = await openTabBar(page, { width: 1280, edition });
    await expect(left).toHaveCount(0);
    await expect(right).toHaveCount(0);
  });
}

test('instance tab bar scrolls the activated tab into view at 390px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { tabs, scroller } = await openTabBar(page, { width: 390, edition: 'Community Edition' });
  await page.route('**/api/instances/demo/diagnostics', route => route.fulfill({ json: {
    instanceId: 'demo', generatedAt: '2026-11-04T10:00:00Z', durationMs: 10,
    overallStatus: 'OK', conclusions: [], checks: [],
  } }));
  const diagnose = tabs.getByRole('button', { name: 'Diagnose', exact: true });
  await expect(diagnose).not.toBeInViewport({ ratio: 1 });

  // click() would scroll the button into view itself and hide a missing scroll in the bar.
  await diagnose.dispatchEvent('click');
  await expect(diagnose).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => scroller.evaluate(element => {
    const bar = element.getBoundingClientRect();
    const tab = element.querySelector('[aria-current]').getBoundingClientRect();
    const fade = side => element.parentElement.querySelector(`[data-testid="tab-fade-${side}"]`)?.offsetWidth ?? 0;
    return tab.left >= bar.left + fade('left') - 0.5 && tab.right <= bar.right - fade('right') + 0.5;
  })).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
