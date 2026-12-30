import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const user = 'new@example.com';
const CONSENT_PATH = '/premium/history/error-consent';
const withConsent = { 'instances.archive': true, 'instances.delete': true, 'history.errors': true };
const noAlerts = () => ({ channels: {}, events: { instanceOffline: false, workflowError: false, invalidApiKey: false } });

async function newUser(page, options = {}) {
  const api = await mockApi(page, { instances: [], ...options });
  api.alerts = noAlerts();
  await seedSession(page, user);
  return api;
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const calls = (api, method, path) => api.calls.filter(call => call.method === method && call.path === path);
const consentSaves = api => calls(api, 'PUT', CONSENT_PATH);
const creations = api => calls(api, 'POST', '/instances');

async function fillInstance(page) {
  await page.getByLabel('Name', { exact: true }).fill('Meine Instanz');
  await page.getByLabel('Adresse', { exact: true }).fill('https://new.example.com');
  await page.getByLabel('API-Schlüssel', { exact: true }).fill('test-api-key');
}

async function connect(page) {
  await page.goto('/setup');
  await fillInstance(page);
  await button(page, 'Verbinden').click();
}

test('the question follows the instance and needs the key and an undecided consent', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  await connect(page);
  await expect(heading(page, 'Datenschutz')).toBeFocused();
  await expect(page).toHaveURL('/setup?step=privacy');
  await expect(page.getByText('Schritt 2 von 4')).toBeVisible();
  await expect(button(page, 'Ja, Fehler speichern')).toBeVisible();
  await expect(button(page, 'Nein, nicht speichern')).toBeVisible();
  expect(consentSaves(api)).toHaveLength(0);
});

for (const [name, features, status] of [
  ['without the key', { 'instances.archive': true, 'instances.delete': true }, undefined],
  ['when granted', withConsent, 'GRANTED'],
  ['when declined', withConsent, 'DECLINED'],
]) {
  test(`no question ${name}`, async ({ page }) => {
    const api = await newUser(page, { features });
    if (status) api.errorConsent = { status, decidedAt: '2026-12-01T10:00:00Z', storedErrors: 0 };
    await connect(page);
    await expect(heading(page, 'Alarme einrichten')).toBeVisible();
    await expect(page.getByText('Schritt 2 von 3')).toBeVisible();
    expect(consentSaves(api)).toHaveLength(0);
    if (!features['history.errors']) expect(calls(api, 'GET', CONSENT_PATH)).toHaveLength(0);
  });
}

for (const [label, granted] of [['Ja, Fehler speichern', true], ['Nein, nicht speichern', false]]) {
  test(`"${label}" sends one save, continues and hides the overview card`, async ({ page }) => {
    const api = await newUser(page, { features: withConsent });
    await connect(page);
    await expect(heading(page, 'Datenschutz')).toBeVisible();
    expect(consentSaves(api)).toHaveLength(0);

    await button(page, label).click();
    await expect(heading(page, 'Alarme einrichten')).toBeVisible();
    expect(consentSaves(api)).toHaveLength(1);
    expect(consentSaves(api)[0].data).toEqual({ granted, textVersion: '2026-12-30' });

    await button(page, 'Überspringen').click();
    await expect(heading(page, 'Einrichtung abgeschlossen')).toBeVisible();
    await expect(page.getByText(granted ? 'Workflow-Fehler werden gespeichert' : 'Workflow-Fehler werden nicht gespeichert')).toBeVisible();
    await page.getByRole('link', { name: 'Zur Instanzübersicht', exact: true }).click();
    await expect(heading(page, 'Instanzübersicht')).toBeVisible();
    await expect(page.getByText('Workflow-Fehler speichern?')).toHaveCount(0);
    expect(consentSaves(api)).toHaveLength(1);
  });
}

test('a failed save offers retry or later; later keeps the setup going and stays undecided', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  api.failConsentSave = true;
  await connect(page);
  await button(page, 'Ja, Fehler speichern').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Simulierter Speicherfehler' })).toBeVisible();
  await expect(heading(page, 'Datenschutz')).toBeVisible();

  await button(page, 'Später entscheiden').click();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  await button(page, 'Überspringen').click();
  await expect(heading(page, 'Einrichtung abgeschlossen')).toBeVisible();
  await expect(page.getByText('Workflow-Fehler: noch nicht entschieden')).toBeVisible();
  expect(api.errorConsent.status).toBe('UNDECIDED');
  expect(creations(api)).toHaveLength(1);
});

test('retry sends the same answer again', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  api.failConsentSave = true;
  await connect(page);
  await button(page, 'Nein, nicht speichern').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Simulierter Speicherfehler' })).toBeVisible();
  api.failConsentSave = false;
  await button(page, 'Erneut versuchen').click();
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  expect(consentSaves(api)).toHaveLength(2);
  expect(consentSaves(api).map(call => call.data)).toEqual([
    { granted: false, textVersion: '2026-12-30' },
    { granted: false, textVersion: '2026-12-30' },
  ]);
});

test('a failed load offers retry or later', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  api.failConsentLoad = true;
  await connect(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Die Einstellung konnte nicht geladen werden.' })).toBeVisible({ timeout: 30_000 });
  await expect(button(page, 'Ja, Fehler speichern')).toHaveCount(0);

  api.failConsentLoad = false;
  await button(page, 'Erneut versuchen').click();
  await expect(button(page, 'Ja, Fehler speichern')).toBeVisible();
  expect(consentSaves(api)).toHaveLength(0);
});

test('reload on the privacy step stays there and creates no second instance', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  await connect(page);
  await expect(heading(page, 'Datenschutz')).toBeVisible();
  await page.reload();
  await expect(heading(page, 'Datenschutz')).toBeVisible();
  await expect(page).toHaveURL('/setup?step=privacy');
  await expect(page.getByText('Schritt 2 von 4')).toBeVisible();
  expect(creations(api)).toHaveLength(1);
});

test('after a failed load, later keeps the setup going to the summary', async ({ page }) => {
  const api = await newUser(page, { features: withConsent });
  api.failConsentLoad = true;
  await connect(page);
  await button(page, 'Später entscheiden').click({ timeout: 20_000 });
  await expect(heading(page, 'Alarme einrichten')).toBeVisible();
  await button(page, 'Überspringen').click();
  await expect(heading(page, 'Einrichtung abgeschlossen')).toBeVisible();
  await expect(page.getByText('Workflow-Fehler: noch nicht entschieden')).toBeVisible();
  expect(consentSaves(api)).toHaveLength(0);
});
