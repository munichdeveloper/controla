import { test, expect, mockApi, seedSession, demo } from './fixtures.mjs';

const user = 'new@example.com';
const noAlerts = () => ({ channels: {}, events: { instanceOffline: false, workflowError: false, invalidApiKey: false } });
const withCheck = { 'instances.archive': true, 'instances.apiKeyCheck': true };

async function newUser(page, options = {}) {
  const api = await mockApi(page, { instances: [], ...options });
  api.alerts = noAlerts();
  await seedSession(page, user);
  return api;
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const calls = (api, method, path) => api.calls.filter(call => call.method === method && call.path === path);
const creations = api => calls(api, 'POST', '/instances');
const alertSaves = api => calls(api, 'PUT', '/alerts/settings');
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function fillInstance(page, url = 'https://new.example.com') {
  await page.getByLabel('Name', { exact: true }).fill('Meine Instanz');
  await page.getByLabel('Adresse', { exact: true }).fill(url);
  await page.getByLabel('API-Schlüssel', { exact: true }).fill('test-api-key');
}

async function createInstance(page) {
  await page.goto('/setup');
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
}

test('an empty instance list leads to the wizard', async ({ page }) => {
  await newUser(page);
  await page.goto('/');
  await expect(page).toHaveURL('/setup?step=instance');
  await expect(heading(page, 'Instanz verbinden')).toBeFocused();
  await expect(page.getByText('Schritt 1 von 3')).toBeVisible();
});

test('a load error never leads to the wizard', async ({ page }) => {
  const api = await newUser(page);
  api.failInstances = true;
  await page.goto('/');
  await expect(page.getByText('Fehler beim Laden')).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL('/');
});

test('users with an instance stay on the overview and leave /setup', async ({ page }) => {
  await newUser(page, { instances: [{ ...demo }] });
  await page.goto('/setup');
  await expect(heading(page, 'Instanzübersicht')).toBeVisible();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: demo.name, exact: true })).toBeVisible();
});

test('an archived instance prevents the redirect; the button still opens the wizard', async ({ page }) => {
  await newUser(page, { instances: [{ ...demo, archivedAt: '2026-11-04T09:00:00Z' }] });
  await page.goto('/');
  await expect(page.getByText('Archiv (1)', { exact: true })).toBeVisible();
  await expect(page).toHaveURL('/');
  await page.getByRole('link', { name: 'Einrichtung starten', exact: true }).click();
  await expect(heading(page, 'Instanz verbinden')).toBeVisible();
});

for (const storage of ['available', 'unavailable']) {
  test(`"Später einrichten" does not redirect again (sessionStorage ${storage})`, async ({ page }) => {
    await newUser(page);
    if (storage === 'unavailable') {
      await page.addInitScript(() => {
        for (const method of ['getItem', 'setItem']) {
          const original = Storage.prototype[method];
          Storage.prototype[method] = function (key, ...rest) {
            if (String(key).startsWith('controla.setup')) throw new Error('blocked');
            return original.call(this, key, ...rest);
          };
        }
      });
    }
    await page.goto('/');
    await button(page, 'Später einrichten').click();
    await expect(heading(page, 'Instanzübersicht')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Einrichtung starten', exact: true })).toBeVisible();
    await expect(page).toHaveURL('/');
    if (storage === 'available') {
      await page.reload();
      await expect(page.getByRole('link', { name: 'Einrichtung starten', exact: true })).toBeVisible();
      await expect(page).toHaveURL('/');
    }
  });
}

test('the whole run creates one instance, saves the alert address and ends on the overview', async ({ page }) => {
  const api = await newUser(page);
  await page.goto('/');
  await fillInstance(page);
  await button(page, 'Verbinden').dblclick();

  await expect(heading(page, 'Alarme einrichten')).toBeFocused();
  await expect(page).toHaveURL('/setup?step=alerts');
  await expect(page.getByText('Schritt 2 von 3')).toBeVisible();
  await expect(page.getByLabel('E-Mail-Adresse für Alarme')).toHaveValue(user);
  await expect(page.getByRole('checkbox', { name: 'Instanz offline' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Workflow-Fehler' })).toHaveCount(0);
  await page.getByLabel('E-Mail-Adresse für Alarme').fill('alarm@example.com');
  await button(page, 'Speichern und weiter').click();

  await expect(heading(page, 'Einrichtung abgeschlossen')).toBeFocused();
  await expect(page.getByText('alarm@example.com – Instanz offline')).toBeVisible();
  await expect(page.getByText('Wir haben dir eine Bestätigungsmail geschickt. Alarme kommen erst nach der Bestätigung.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Als Nächstes' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Zur Instanzübersicht', exact: true }).click();
  await expect(heading(page, 'Instanzübersicht')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Gespeichert: Meine Instanz', exact: true })).toBeVisible();

  expect(creations(api)).toHaveLength(1);
  // Without instances.apiKeyCheck the check endpoint is never called.
  expect(calls(api, 'POST', '/instances/api-key-check')).toHaveLength(0);
  expect(alertSaves(api).map(call => call.data.channels.email.address)).toEqual(['alarm@example.com']);
});

test('a rejected key and an unreachable address have their own message and create nothing', async ({ page }) => {
  const api = await newUser(page, { features: withCheck });
  api.keyCheck = { keyValid: false, scopesKnown: false, scopes: [], missing: [], error: null };
  await page.goto('/setup');
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Der API-Schlüssel wurde von n8n abgelehnt.' })).toBeVisible();
  await expect(button(page, 'Trotzdem speichern')).toHaveCount(0);

  api.keyCheck = { ...api.keyCheck, error: 'Instanz nicht erreichbar' };
  await button(page, 'Verbinden').click();
  const unreachable = page.getByRole('alert').filter({ hasText: 'Controla erreicht n8n unter dieser Adresse nicht. Instanz nicht erreichbar' });
  await expect(unreachable).toBeVisible();
  expect(creations(api)).toHaveLength(0);

  // A changed address invalidates the result of the check.
  await page.getByLabel('Adresse', { exact: true }).fill('https://other.example.com');
  await expect(unreachable).toHaveCount(0);
  await expect(button(page, 'Trotzdem speichern')).toHaveCount(0);

  await button(page, 'Verbinden').click();
  await button(page, 'Trotzdem speichern').click();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  expect(creations(api).map(call => call.data.baseUrl)).toEqual(['https://other.example.com']);
});

test('a failed check and a create conflict keep the input', async ({ page }) => {
  const api = await newUser(page, { features: withCheck });
  api.failKeyCheck = true;
  api.createConflict = true;
  await page.goto('/setup');
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Die Prüfung ist fehlgeschlagen.' })).toBeVisible();
  await button(page, 'Trotzdem speichern').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Instanzlimit erreicht.' })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Meine Instanz');
  await expect(page.getByLabel('API-Schlüssel', { exact: true })).toHaveValue('test-api-key');
});

test('missing scopes are shown and do not block', async ({ page }) => {
  const api = await newUser(page, { features: withCheck });
  api.keyCheck.missing = [{ key: 'monitoring.executions', label: 'Monitoring', impact: 'REQUIRED', missingScopes: ['execution:list'] }];
  await page.goto('/setup');
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(page.getByTestId('api-key-check-missing')).toContainText('execution:list');
  expect(creations(api)).toHaveLength(0);
  await button(page, 'Mit diesem Schlüssel weiter').click();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  expect(creations(api)).toHaveLength(1);
});

test('reload stays on the alert step and back never returns to creation', async ({ page }) => {
  const api = await newUser(page);
  await page.goto('/settings/alerts');
  await page.getByRole('link', { name: 'Instanzen', exact: true }).click();
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(page).toHaveURL('/setup?step=alerts');
  await page.reload();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  await expect(page).toHaveURL('/setup?step=alerts');
  await page.goBack();
  await expect(page).toHaveURL('/settings/alerts');
  await page.goto('/setup?step=instance');
  await expect(page).toHaveURL('/setup?step=alerts');
  expect(creations(api)).toHaveLength(1);
});

test('unknown steps and later steps without an instance show the first step', async ({ page }) => {
  await newUser(page);
  for (const step of ['done', 'unknown']) {
    await page.goto(`/setup?step=${step}`);
    await expect(heading(page, 'Instanz verbinden')).toBeVisible();
    await expect(page).toHaveURL('/setup?step=instance');
  }
});

test('skipping the alerts saves nothing', async ({ page }) => {
  const api = await newUser(page);
  await createInstance(page);
  await button(page, 'Überspringen').click();
  await expect(page.getByText('Alarm-E-Mail übersprungen')).toBeVisible();
  expect(alertSaves(api)).toHaveLength(0);
});

test('hidden events keep their stored value and a failed save keeps the step open', async ({ page }) => {
  const api = await newUser(page);
  api.alerts.events.workflowError = true;
  await createInstance(page);
  api.failSave = true;
  await button(page, 'Speichern und weiter').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Simulierter Speicherfehler' })).toBeVisible();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  api.failSave = false;
  await button(page, 'Speichern und weiter').click();
  await expect(heading(page, 'Einrichtung abgeschlossen')).toBeVisible();
  expect(alertSaves(api).at(-1).data.events).toEqual({ instanceOffline: true, workflowError: true, invalidApiKey: false });
});

test('the wizard fits a phone and links only available features', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await newUser(page, {
    edition: 'Hosted Ops',
    features: { 'alert.workflow_error': true, 'alert.invalid_api_key': true, 'backup.scheduled': true, 'auth.two_factor': true },
  });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.goto('/setup');
  await expect(heading(page, 'Instanz verbinden')).toBeVisible();
  expect(await fits()).toBe(true);
  await fillInstance(page);
  await button(page, 'Verbinden').click();
  await expect(page.getByRole('checkbox', { name: 'Workflow-Fehler' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'API-Schlüssel ungültig' })).toBeChecked();
  expect(await fits()).toBe(true);
  await button(page, 'Speichern und weiter').click();
  await expect(page.getByRole('link', { name: 'Backups einrichten' })).toHaveAttribute('href', '/settings/backups');
  // premium/frontend has no security page yet, so the wizard must not link to it.
  await expect(page.getByRole('link', { name: 'Zwei-Faktor-Anmeldung aktivieren' })).toHaveCount(0);
  expect(await fits()).toBe(true);
});
