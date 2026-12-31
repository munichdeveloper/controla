import { test, expect, mockApi, seedSession } from './fixtures.mjs';

// German interface words; backend and fixture texts are not used on the pages checked here.
const german = /[äöüß]|\b(und|der|die|das|nicht|Einstellungen|Speichern|Abbrechen|Schritt|Instanz|Fehler|Alarme|Datenschutz|Sicherheit|Verbinden|Adresse|Passwort|Einrichten)\b/i;

async function openEnglish(page, options = {}) {
  const api = await mockApi(page, {
    edition: 'Hosted Ops',
    features: {
      'alert.workflow_error': true, 'alert.invalid_api_key': true, 'backup.scheduled': true,
      'history.errors': true, 'auth.two_factor': true, 'auth.session_revocation': true,
      'instances.apiKeyCheck': true,
    },
    ...options,
  });
  await seedSession(page);
  await page.addInitScript(() => window.localStorage.setItem('controla.locale', 'en'));
  return api;
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Visible text, attributes read by users and assistive technology. */
async function expectEnglish(page) {
  const texts = await page.evaluate(() => [
    document.body.innerText,
    ...[...document.querySelectorAll('[aria-label], [title], [placeholder]')]
      .flatMap(element => ['aria-label', 'title', 'placeholder'].map(name => element.getAttribute(name) ?? '')),
  ]);
  expect(texts.join('\n')).not.toMatch(german);
}

test('the setup wizard is English', async ({ page }) => {
  const api = await openEnglish(page, { instances: [] });
  api.alerts = { channels: {}, events: {} };
  api.keyCheck.missing = [{ key: 'monitoring.executions', label: 'Monitoring', impact: 'REQUIRED', missingScopes: ['execution:list'] }];
  await page.goto('/setup');
  await expect(heading(page, 'Connect instance')).toBeVisible();
  await expectEnglish(page);

  await page.getByLabel('Name', { exact: true }).fill('My n8n');
  await page.getByLabel('Address', { exact: true }).fill('https://new.example.com');
  await page.getByLabel('API key', { exact: true }).fill('test-api-key');
  await button(page, 'Connect').click();
  await expect(page.getByTestId('api-key-check-missing')).toContainText('Warning: Monitoring does not work');
  await expectEnglish(page);
  await button(page, 'Continue with this key').click();

  await expect(heading(page, 'Privacy')).toBeVisible();
  await expectEnglish(page);
  await button(page, 'No, do not store').click();

  await expect(heading(page, 'Set up alerts')).toBeVisible();
  await expectEnglish(page);
  await button(page, 'Skip').click();

  await expect(heading(page, 'Setup complete')).toBeVisible();
  await expect(page.getByText('Alert email skipped')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to instance overview' })).toBeVisible();
  await expectEnglish(page);
});

test('alerts, backups, privacy and security are English', async ({ page }) => {
  const api = await openEnglish(page);
  api.errorConsent = { status: 'GRANTED', decidedAt: '2026-12-01T10:00:00Z', storedErrors: 2 };

  await page.goto('/settings/alerts');
  await expect(page.getByLabel('Email address', { exact: true })).toBeVisible();
  await expectEnglish(page);

  await page.goto('/settings/backups');
  await expect(heading(page, 'Backup status')).toBeVisible();
  await expectEnglish(page);

  await page.goto('/settings/privacy');
  await button(page, 'Revoke consent').click();
  await expect(heading(page, 'Delete stored errors?')).toBeVisible();
  await expectEnglish(page);

  await page.goto('/settings/security');
  await expect(button(page, 'Sign out on all devices')).toBeVisible();
  await expect(button(page, 'Set up')).toBeVisible();
  await expectEnglish(page);
});
