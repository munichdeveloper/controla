import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const service = {
  key: 'EMAIL:smtp:test/service', category: 'EMAIL', label: 'Mailversand', host: 'mail.example.com',
  credentialType: 'smtp', credentialId: null, credentialName: 'Testzugang',
  dynamicTargets: false, usedBy: [], probe: null,
};
const types = [
  { credentialType: 'smtp', label: 'SMTP', description: 'Sendet eine Testmail an die hinterlegte Prüfadresse.' },
  { credentialType: 'postgres', label: 'PostgreSQL', description: 'Prüft die Verbindung zur Datenbank.' },
];

async function openCatalog(page, { features = { 'services.probes': true }, services = [service], typesFail = false } = {}) {
  await mockApi(page, { edition: 'Hosted Ops', features: { 'services.catalog': true, ...features } });
  const state = { services, typesRequests: 0, catalogRequests: 0, mutations: [], error: null };
  await page.route('**/api/instances/demo/services*', route => {
    state.catalogRequests++;
    return route.fulfill({ json: {
      instanceId: 'demo', scannedAt: '2026-11-14T12:00:00Z', workflowCount: 1, services: state.services,
    } });
  });
  await page.route('**/api/premium/services/probe-types', route => {
    state.typesRequests++;
    return route.fulfill({ status: typesFail ? 503 : 200, json: typesFail ? {} : types });
  });
  await page.route(/\/api\/premium\/instances\/demo\/services\/probes(?:\/.*)?$/, route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const data = request.postDataJSON();
    state.mutations.push({ path, method, data });
    if (state.error) return route.fulfill({ status: state.error.status, json: { message: state.error.message } });
    if (method === 'DELETE') {
      const key = decodeURIComponent(path.split('/').at(-1));
      state.services = state.services.map(entry => entry.key === key ? { ...entry, probe: null } : entry);
      return route.fulfill({ status: 204 });
    }
    const probe = { state: 'PENDING', probeWorkflowId: 'test-probe' };
    state.services = state.services.map(entry => entry.key === data.serviceKey ? {
      ...entry, probe: { ...probe, lastCheckedAt: null, message: null },
    } : entry);
    return route.fulfill({ status: 201, json: probe });
  });
  await seedSession(page);
  await page.goto('/instances/demo');
  await expect(page.getByRole('heading', { name: 'Basis-Informationen', exact: true })).toBeVisible();
  expect(state.typesRequests).toBe(0);
  await page.getByRole('button', { name: 'Dienste', exact: true }).click();
  await expect(page.getByText('Mailversand', { exact: true })).toBeVisible();
  return state;
}

async function openSetup(page) {
  await page.getByRole('button', { name: 'Überwachen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Überwachung einrichten' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openRemoval(page) {
  await page.getByText('Überwachung', { exact: true }).click();
  await page.getByRole('button', { name: 'Überwachung beenden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Überwachung beenden' });
  await expect(dialog).toBeVisible();
  return dialog;
}

for (const enabled of [undefined, false]) {
  test(`probe controls and requests stay absent without an enabled key (${enabled})`, async ({ page }) => {
    const state = await openCatalog(page, {
      features: enabled === undefined ? {} : { 'services.probes': enabled },
      services: [service, { ...service, key: 'existing', label: 'Bestehender Dienst', probe: { state: 'OK', lastCheckedAt: null, message: null } }],
    });
    await expect(page.getByRole('button', { name: 'Überwachen', exact: true })).toHaveCount(0);
    await expect(page.getByText('Überwachung beenden', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Prüfung für diesen Dienst noch nicht verfügbar')).toHaveCount(0);
    expect(state.typesRequests).toBe(0);
    expect(state.mutations).toEqual([]);
  });
}

test('only supported credentials can be monitored and probe types load once across tab visits and refresh', async ({ page }) => {
  const state = await openCatalog(page, { services: [
    service,
    { ...service, key: 'unsupported', label: 'Unbekannter Dienst', credentialType: 'unknown' },
    { ...service, key: 'no-credential', label: 'Ohne Credential', credentialType: null },
    { ...service, key: 'existing', label: 'Bestehender Dienst', probe: { state: 'OK', lastCheckedAt: null, message: null } },
  ] });
  await expect(page.getByRole('button', { name: 'Überwachen', exact: true })).toHaveCount(1);
  await expect(page.getByText('Prüfung für diesen Dienst noch nicht verfügbar')).toHaveCount(2);
  await page.getByRole('button', { name: 'Workflows', exact: true }).click();
  await page.getByRole('button', { name: 'Dienste', exact: true }).click();
  await page.getByRole('button', { name: 'Neu einlesen', exact: true }).click();
  await expect.poll(() => state.catalogRequests).toBe(2);
  expect(state.typesRequests).toBe(1);
});

for (const [recipient, interval, expectedRecipient] of [
  ['', '60', undefined], ['   ', '240', undefined], [' test@example.com ', '15', 'test@example.com'],
]) {
  test(`setup confirms the workflow and posts interval ${interval} with recipient ${JSON.stringify(recipient)}`, async ({ page }) => {
    const state = await openCatalog(page);
    const dialog = await openSetup(page);
    for (const text of [
      'als Prüfung gekennzeichneten Prüf-Workflow', 'vorhandene Credential', 'im gewählten Intervall',
      'Jeder Prüflauf verbraucht eine Ausführung in n8n', types[0].description,
      'Leer lassen: Die Testmail geht an die Absenderadresse aus deinem Workflow.',
    ]) await expect(dialog).toContainText(text);
    await expect(dialog.getByLabel('Prüfintervall')).toHaveValue('60');
    await dialog.getByLabel('Empfänger der Testmail').fill(recipient);
    await dialog.getByLabel('Prüfintervall').selectOption(interval);
    expect(state.mutations).toEqual([]);
    await dialog.getByRole('button', { name: 'Überwachung einrichten', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Wird eingerichtet', { exact: true })).toBeVisible();
    await expect.poll(() => state.catalogRequests).toBe(2);
    expect(state.mutations).toEqual([{
      path: '/api/premium/instances/demo/services/probes', method: 'POST',
      data: { serviceKey: service.key, intervalMinutes: Number(interval), ...(expectedRecipient ? { recipient: expectedRecipient } : {}) },
    }]);
  });
}

test('an invalid optional email stays in the dialog and cancellation makes no request', async ({ page }) => {
  const state = await openCatalog(page);
  const dialog = await openSetup(page);
  await dialog.getByLabel('Empfänger der Testmail').fill('invalid-address');
  await dialog.getByRole('button', { name: 'Überwachung einrichten', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('gültige E-Mail-Adresse');
  expect(state.mutations).toEqual([]);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.mutations).toEqual([]);
});

for (const [category, credentialType] of [['DATABASE', 'postgres'], ['OTHER', 'smtp'], ['EMAIL', 'postgres']]) {
  test(`the recipient is omitted for ${category} / ${credentialType}`, async ({ page }) => {
    const state = await openCatalog(page, { services: [{ ...service, category, credentialType }] });
    const dialog = await openSetup(page);
    await expect(dialog.getByLabel('Empfänger der Testmail')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Überwachung einrichten', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(state.mutations[0].data).toEqual({ serviceKey: service.key, intervalMinutes: 60 });
  });
}

for (const [status, message, expected] of [
  [422, 'Für diese Kategorie ist keine Prüfung verfügbar.', 'Für diese Kategorie ist keine Prüfung verfügbar.'],
  [409, 'Conflict', 'Für diesen Dienst ist bereits eine Prüfung eingerichtet.'],
  [503, 'Service Unavailable', 'Der Server konnte die Änderung nicht durchführen.'],
]) {
  test(`HTTP ${status} stays understandable in the setup dialog and can be retried`, async ({ page }) => {
    const state = await openCatalog(page);
    state.error = { status, message };
    const dialog = await openSetup(page);
    await dialog.getByRole('button', { name: 'Überwachung einrichten', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(expected);
    await expect(dialog).toBeVisible();
    expect(state.catalogRequests).toBe(1);
    state.error = null;
    await dialog.getByRole('button', { name: 'Überwachung einrichten', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Wird eingerichtet', { exact: true })).toBeVisible();
  });
}

test('removal requires confirmation, encodes the service key and reloads the catalog', async ({ page }) => {
  const state = await openCatalog(page, { services: [{ ...service, probe: { state: 'OK', lastCheckedAt: null, message: null } }] });
  let dialog = await openRemoval(page);
  await expect(dialog).toContainText('entfernt den zugehörigen Prüf-Workflow');
  expect(state.mutations).toEqual([]);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // The details menu remains open after cancelling the confirmation.
  await page.getByRole('button', { name: 'Überwachung beenden', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Überwachung beenden' });
  expect(state.mutations).toEqual([]);
  await dialog.getByRole('button', { name: 'Überwachung beenden', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Überwachen', exact: true })).toBeVisible();
  await expect.poll(() => state.catalogRequests).toBe(2);
  expect(state.mutations).toEqual([{
    path: '/api/premium/instances/demo/services/probes/EMAIL%3Asmtp%3Atest%2Fservice', method: 'DELETE', data: null,
  }]);
});

test('existing probes can still be removed when loading types fails; removal errors retain the status', async ({ page }) => {
  const state = await openCatalog(page, {
    services: [{ ...service, probe: { state: 'OK', lastCheckedAt: null, message: null } }], typesFail: true,
  });
  await expect(page.getByRole('alert').filter({ hasText: 'Die verfügbaren Prüfungen konnten nicht geladen werden' })).toContainText('Die verfügbaren Prüfungen konnten nicht geladen werden');
  state.error = { status: 503, message: 'Service Unavailable' };
  const dialog = await openRemoval(page);
  await dialog.getByRole('button', { name: 'Überwachung beenden', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Bitte versuche es später erneut.');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(page.getByText('OK', { exact: true })).toBeVisible();
  expect(state.catalogRequests).toBe(1);
});
