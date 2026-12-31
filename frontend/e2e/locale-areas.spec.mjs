import { test, expect, mockApi, seedSession } from './fixtures.mjs';
import { features, germanTexts, instances, responses } from './englishData.mjs';

async function openEnglish(page, path) {
  await mockApi(page, { features, instances: instances.map(instance => ({ ...instance })) });
  await page.route('**/api/**', route => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace(/^\/api/, '')}`;
    return key in responses ? route.fulfill({ json: responses[key] }) : route.fallback();
  });
  await page.addInitScript(() => window.localStorage.setItem('controla.locale', 'en'));
  await seedSession(page);
  await page.goto(path);
}

/** The innermost element of this kind around the heading: the area itself, not the whole instance page. */
function area(page, selector, heading) {
  return page.locator(selector).filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).last();
}

async function expectEnglish(locator) {
  await expect.poll(() => locator.evaluate(germanTexts)).toEqual([]);
}

// The tabs of the instance page belong to another area and may still be German.
const tab = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });

test('diagnostics and the shared report are English', async ({ page }) => {
  await openEnglish(page, '/instances/demo');
  await tab(page, /^(Diagnose|Diagnostics)$/).click();
  const diagnostics = area(page, 'div.space-y-8', 'Diagnostic report');
  await expect(diagnostics.getByText('Base URL reachability')).toBeVisible();
  await expect(diagnostics.getByRole('heading', { name: 'Docker events: n8n' })).toBeVisible();
  await expect(diagnostics.getByRole('heading', { name: 'Logs: n8n' })).toBeVisible();
  await expect(diagnostics.getByText('1 line (truncated)', { exact: false })).toBeVisible();
  await expect(diagnostics.getByRole('heading', { name: 'State of n8n-1' })).toBeVisible();
  await expect(diagnostics.getByRole('heading', { name: 'Host & disk space' })).toBeVisible();
  await expectEnglish(diagnostics);

  await diagnostics.getByRole('button', { name: 'Share report', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Share report' });
  const report = dialog.getByRole('textbox');
  await expect(report).toHaveValue(/Host '\[removed\]'/);
  await expect(report).toHaveValue(/\nCreated with \[Controla\]\(https:\/\/github\.com\/munichdeveloper\/controla\), monitoring for n8n$/);
  await expectEnglish(dialog);
});

test('services, their AI models and the probe dialog are English', async ({ page }) => {
  await openEnglish(page, '/instances/demo');
  await tab(page, 'Services').click();
  const services = area(page, 'div.space-y-6', 'Services');
  await expect(services.getByRole('button', { name: 'Monitor', exact: true })).toBeVisible();
  await expect(services.getByRole('region', { name: 'AI models' }).getByTestId('ai-models-summary')).toBeVisible();
  await expectEnglish(services);

  await services.getByRole('button', { name: 'Monitor', exact: true }).click();
  await expectEnglish(page.getByRole('dialog', { name: 'Set up monitoring' }));
});

test('the AI model page is English', async ({ page }) => {
  await openEnglish(page, '/ai-models');
  await expect(page.getByTestId('model-shutdown-summary')).toBeVisible();
  await expect(page.getByTestId('model-shutdown-unreadable')).toBeVisible();
  await expectEnglish(page.getByRole('main'));
});

test('the copy dialog, its report and the history are English', async ({ page }) => {
  await openEnglish(page, '/instances/demo');
  await tab(page, 'Workflows').click();
  const history = area(page, 'section', 'Copies from this instance');
  await expect(history.getByRole('cell', { name: 'Completed with errors' })).toBeVisible();
  await expectEnglish(history);
  await page.getByRole('row').filter({ hasText: 'Order processing' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Copy to another instance (1)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Copy to another instance' });
  await dialog.getByRole('radio', { name: /Staging n8n/ }).check();
  await dialog.getByRole('button', { name: 'Start dry run' }).click();
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Next steps' })).toBeVisible();
  await expectEnglish(dialog);
});

test('the companion tab is English', async ({ page }) => {
  await openEnglish(page, '/instances/demo');
  await tab(page, 'Companion').click();
  const companion = area(page, 'div.space-y-6', 'Companion configuration');
  await expect(companion.getByRole('heading', { name: 'Update settings' })).toBeVisible();
  await expect(companion.getByRole('cell', { name: '1.69.0' })).toBeVisible();
  await expectEnglish(companion);
});
