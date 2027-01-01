import { test, expect, mockApi, seedSession, password } from './fixtures.mjs';
import { features, germanTexts, instances, responses } from './englishData.mjs';

const at = '2026-11-04T09:00:00Z';
const instanceResponses = {
  ...responses,
  'GET /instances/demo/events': [{ id: 'e1', severity: 'ERROR', occurredAt: at, payload: { workflowId: 'wf1', errorMessage: 'status 503', node: 'HTTP Request' } }],
  'GET /premium/instances/demo/incidents': [{ id: 1, startedAt: at, resolvedAt: at, resolved: true, downtimeSeconds: 60, message: 'Health check failed' }],
  'GET /premium/instances/demo/uptime': { last24Hours: 100, last7Days: 99.5, last30Days: 99, last3Months: 98, last6Months: 98, last12Months: 97 },
};

async function mockInstancePage(page) {
  await mockApi(page, {
    features: { ...features, 'instances.incidents': true, 'instances.uptime': true },
    instances: instances.map(instance => ({ ...instance })),
  });
  await page.route('**/api/**', route => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace(/^\/api/, '')}`;
    return key in instanceResponses ? route.fulfill({ json: instanceResponses[key] }) : route.fallback();
  });
  await seedSession(page);
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const languageSwitcher = (page, name) => page.getByRole('combobox', { name, exact: true });
const storedLocale = page => page.evaluate(() => window.localStorage.getItem('controla.locale'));

async function expectEnglish(page) {
  await expect.poll(() => page.locator('body').evaluate(germanTexts)).toEqual([]);
}

async function expectReachableWithoutScrolling(page, switcher) {
  await expect(switcher).toBeVisible();
  const box = await switcher.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
}

test.describe('English browser without a stored choice', () => {
  test.use({ locale: 'en-US' });

  test('sign-in and instance overview are English and nothing is stored', async ({ page }) => {
    await mockApi(page);
    await page.goto('/login');
    await expect(button(page, 'Sign in')).toBeEnabled();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('body')).toBeVisible();
    await expect(languageSwitcher(page, 'Language')).toHaveValue('en');
    await expectEnglish(page);

    await page.locator('#password').fill(password);
    await button(page, 'Sign in').click();
    await expect(heading(page, 'Instance overview')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Production n8n', exact: true })).toBeVisible();
    await expectEnglish(page);
    expect(await storedLocale(page)).toBeNull();
  });

  test('every tab of the instance page is English', async ({ page }) => {
    await mockInstancePage(page);
    await page.goto('/instances/demo');
    const tabs = page.getByRole('navigation', { name: 'Instance details' });
    const loaded = {
      Overview: heading(page, 'Basic information'),
      Workflows: page.getByRole('cell', { name: /Order processing/ }).first(),
      Errors: page.getByText('The connected service is unreachable.', { exact: false }),
      'Error patterns': page.getByText('No error patterns found'),
      Services: button(page, 'Monitor'),
      Diagnostics: page.getByText('Base URL reachability'),
      Companion: heading(page, 'Update settings'),
      Incidents: page.getByText('Health check failed'),
      Uptime: page.getByText('Last 24 hours'),
    };
    await expect(tabs.getByRole('button')).toHaveCount(Object.keys(loaded).length);
    for (const [name, content] of Object.entries(loaded)) {
      await tabs.getByRole('button', { name, exact: true }).click();
      await expect(content).toBeVisible();
      await expectEnglish(page);
    }
  });

  test('alerts and the setup wizard are English', async ({ page }) => {
    const api = await mockApi(page, {
      edition: 'Hosted Ops',
      features: { 'alert.workflow_error': true, 'alert.invalid_api_key': true, 'history.errors': true, 'instances.apiKeyCheck': true },
      instances: [],
    });
    api.alerts = { channels: {}, events: {} };
    await seedSession(page);
    await page.goto('/settings/alerts');
    await expect(page.getByLabel('Email address', { exact: true })).toBeVisible();
    await expectEnglish(page);

    await page.goto('/setup');
    await expect(heading(page, 'Connect instance')).toBeVisible();
    await expectEnglish(page);
    await page.getByLabel('Name', { exact: true }).fill('My n8n');
    await page.getByLabel('Address', { exact: true }).fill('https://new.example.com');
    await page.getByLabel('API key', { exact: true }).fill('test-api-key');
    await button(page, 'Connect').click();
    await expect(heading(page, 'Privacy')).toBeVisible();
    await expectEnglish(page);
    await button(page, 'No, do not store').click();
    await expect(heading(page, 'Set up alerts')).toBeVisible();
    await expectEnglish(page);
    await button(page, 'Skip').click();
    await expect(heading(page, 'Setup complete')).toBeVisible();
    await expectEnglish(page);
  });

  test('the pages without header offer the switcher', async ({ page }) => {
    await mockApi(page);
    for (const path of ['/forgot-password', '/reset-password?token=valid-token', '/settings/alerts/confirm']) {
      await page.goto(path);
      await expect(languageSwitcher(page, 'Language')).toHaveValue('en');
      await expectEnglish(page);
    }
  });
});

// The configured browser language is de-DE.
test('switching on the sign-in page applies at once, survives a reload and keeps the input', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await expect(button(page, 'Anmelden')).toBeEnabled();
  await page.locator('#password').fill('not-a-real-password');

  await languageSwitcher(page, 'Sprache').selectOption({ label: 'English' });
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(page.locator('#password')).toHaveValue('not-a-real-password');

  await page.reload();
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(languageSwitcher(page, 'Language')).toHaveValue('en');
});

test('switching in the header applies at once, survives a reload and keeps the input', async ({ page }) => {
  await mockApi(page);
  await seedSession(page);
  await page.goto('/settings/alerts');
  const email = page.locator('#email');
  await expect(email).toHaveValue('alerts@example.com');
  await email.fill('changed@example.com');

  await languageSwitcher(page, 'Sprache').selectOption({ label: 'English' });
  await expect(button(page, 'Sign out')).toBeVisible();
  await expect(page.getByLabel('Email address', { exact: true })).toHaveValue('changed@example.com');

  await page.reload();
  await expect(button(page, 'Sign out')).toBeVisible();
  await languageSwitcher(page, 'Language').selectOption({ label: 'Deutsch' });
  await expect(button(page, 'Abmelden')).toBeVisible();
});

test('switching reloads the diagnostic report in the chosen language', async ({ page }) => {
  await mockInstancePage(page);
  await page.goto('/instances/demo');
  await page.getByRole('navigation', { name: 'Instanzdetails' }).getByRole('button', { name: 'Diagnose', exact: true }).click();
  await expect(page.getByText('Base URL reachability')).toBeVisible();

  const reload = page.waitForRequest(request => request.url().endsWith('/api/instances/demo/diagnostics')
    && request.headers()['accept-language'] === 'en');
  await languageSwitcher(page, 'Sprache').selectOption({ label: 'English' });
  await reload;
});

test('at 375 px the switcher is reachable without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page);
  await page.goto('/login');
  await expect(button(page, 'Anmelden')).toBeEnabled();
  await expectReachableWithoutScrolling(page, languageSwitcher(page, 'Sprache'));

  await seedSession(page);
  await page.goto('/');
  await expect(heading(page, 'Instanzübersicht')).toBeVisible();
  await button(page, 'Menü').click();
  await expectReachableWithoutScrolling(page, languageSwitcher(page, 'Sprache'));
  await languageSwitcher(page, 'Sprache').selectOption({ label: 'English' });
  await expect(heading(page, 'Instance overview')).toBeVisible();
  await expectReachableWithoutScrolling(page, languageSwitcher(page, 'Language'));
});
