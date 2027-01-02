import { test as base, expect } from '@playwright/test';

export const password = 'browser-fixture-password';
const contractErrors = new WeakMap();
export const demo = {
  id: 'demo', name: 'Production n8n', baseUrl: 'https://n8n.example.com',
  status: 'online', version: '1.70.0', latestVersion: '1.71.0',
  lastSeenAt: '2026-11-04T10:00:00Z', createdAt: '2026-09-01T10:00:00Z',
};

// These are contract fixtures, not a connection to the private Premium backend.
export async function mockApi(page, options = {}) {
  const premium = options.edition === 'Hosted Ops';
  const state = {
    edition: premium ? 'Hosted Ops' : 'Community Edition',
    features: options.features ?? {
      'diagnostics.report': true,
      'instances.archive': true,
      'instances.delete': true,
      'alert.workflow_error': premium,
      'alert.invalid_api_key': premium,
      'backup.scheduled': premium,
      // Premium backend reports these keys (tier COMMUNITY); the CE does not.
      'instances.incidents': premium,
      'instances.uptime': premium,
      'system.version': premium,
      'auth.emailLogin': premium,
    },
    instances: options.instances ?? [{ ...demo }],
    // Answer of POST /instances/api-key-check (feature instances.apiKeyCheck).
    keyCheck: { keyValid: true, scopesKnown: true, scopes: ['workflow:list'], missing: [], error: null },
    alerts: { channels: { email: { address: 'alerts@example.com', verified: true, verificationSentAt: '2026-11-04T10:00:00Z' } }, events: { instanceOffline: true, workflowError: false, invalidApiKey: false } },
    backups: { enabled: true, googleDriveFolderId: 'test-folder', intervalHours: 24 },
    // Premium consent (feature key history.errors); undecided unless a test says otherwise.
    errorConsent: options.errorConsent ?? { status: 'UNDECIDED', decidedAt: null, storedErrors: 0 },
    calls: [], errors: [], failSave: false, failInstances: false, failConsentLoad: false, failConsentSave: false,
  };
  contractErrors.set(page, state.errors);
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = request.method();
    expect(request.headers().authorization, 'no Authorization header').toBeUndefined();
    const session = /(?:^|;\s*)controla_session=([^;]*)/.exec(request.headers().cookie || '')?.[1] || '';
    const username = session ? decodeURIComponent(session) : '';
    state.calls.push({ method, path, query: url.search, username, data: request.postDataJSON() });
    const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const text = (body, status) => route.fulfill({ status, body });
    if (path === '/license') {
      if (options.licenseGate) await options.licenseGate;
      if (options.licenseFailure) return text('API unavailable', 503);
      return reply({ edition: state.edition, maxInstances: premium ? -1 : 3, features: state.features });
    }
    if (path === '/auth/login') {
      const input = request.postDataJSON();
      if (input.password !== password) return text('Ungültige Anmeldedaten', 401);
      expect(request.headers()['x-controla-session-cookie']).toBe('true');
      await page.context().addCookies([{ name: 'controla_session', value: encodeURIComponent(input.username), url: url.origin }]);
      return reply({ username: input.username, email: input.username, role: 'ADMIN' });
    }
    if (path === '/auth/logout') {
      await page.context().clearCookies({ name: 'controla_session' });
      return route.fulfill({ status: 204 });
    }
    if (path === '/auth/validate-reset-token') return reply({}, url.searchParams.get('token') === 'valid-token' ? 200 : 400);
    if (path === '/alerts/email/confirm') {
      if (request.postDataJSON().token === 'unauthorized-token') return text('Nicht autorisiert', 401);
      return request.postDataJSON().token === 'valid-token'
        ? reply({ address: 'j***@example.com' })
        : reply({ message: 'Der Link ist ungültig oder abgelaufen.' }, 400);
    }
    if (path === '/auth/accept-invite') {
      // The invited address has no account yet.
      const input = request.postDataJSON();
      if (input.token !== 'valid-token') return reply({ error: 'invite_invalid' }, 400);
      return input.password ? reply({}) : reply({ error: 'password_required' }, 400);
    }
    if (path === '/auth/reset-password') return reply({ message: 'ok' });
    if (path === '/auth/request-password-reset') return reply({ message: 'ok' });
    if (!username && path === '/auth/me' && url.searchParams.get('optional') === 'true') return route.fulfill({ status: 204 });
    if (!username) return text('Session expired', 401);
    if (path === '/auth/logout-all' && method === 'POST') {
      if (state.failLogoutAll) return text('Abmelden fehlgeschlagen', 503);
      await page.context().clearCookies({ name: 'controla_session' });
      return route.fulfill({ status: 204 });
    }
    // `permissions` only exists on backends with roles.
    if (path === '/auth/me') return reply({ username, email: username, role: 'ADMIN', permissions: options.permissions });
    if (path === '/version') return reply({ version: '1.2.0' });
    if (path === '/instances' && method === 'GET') {
      if (options.instancesGate) await options.instancesGate;
      if (state.failInstances) return text('Simulierter Ladefehler', 503);
      return reply(state.instances.filter(item => !item.archivedAt || url.searchParams.get('includeArchived') === 'true')
        .map(item => ({ ...item, name: options.scopedInstances ? `Instanz für ${username}` : item.name })));
    }
    if (path === '/instances' && method === 'POST') {
      if (state.createConflict) return reply({ code: 'instance_limit_exceeded', message: 'Instanzlimit erreicht.' }, 409);
      const input = request.postDataJSON();
      const created = { ...demo, ...input, id: 'created', name: `Gespeichert: ${input.name}` };
      state.instances.push(created);
      return reply(created);
    }
    if (path === '/instances/api-key-check' && method === 'POST') {
      return state.failKeyCheck ? text('Prüfung nicht möglich', 503) : reply(state.keyCheck);
    }
    if (/^\/instances\/[^/]+$/.test(path)) {
      const instance = state.instances.find(item => path.endsWith(`/${item.id}`));
      if (!instance) return text('Not found', 404);
      if (method === 'DELETE') {
        if (state.failDelete) return text('Löschen fehlgeschlagen', 500);
        state.instances = state.instances.filter(item => item.id !== instance.id);
        return route.fulfill({ status: 204 });
      }
      if (method === 'PUT') Object.assign(instance, request.postDataJSON(), { name: `Gespeichert: ${request.postDataJSON().name}` });
      return reply(instance);
    }
    if (/^\/instances\/[^/]+\/(archive|restore)$/.test(path) && method === 'POST') {
      const instance = state.instances.find(item => path.split('/')[2] === item.id);
      if (!instance) return text('Not found', 404);
      if (path.endsWith('/archive')) {
        instance.archivedAt = new Date().toISOString();
        instance.slotAvailableAt = new Date(Date.now() + 6 * 3600000).toISOString();
      } else {
        if (state.restoreConflict) return reply({ code: 'instance_limit_exceeded', message: 'Kein Instanzplatz frei.' }, 409);
        instance.archivedAt = null;
        instance.slotAvailableAt = null;
      }
      return reply(instance);
    }
    if (/^\/instances\/[^/]+\/error-patterns$/.test(path)) return reply([]);
    if (path.endsWith('/workflows')) return reply([{ id: 'wf1', name: 'Bestellung verarbeiten', active: true, lastRunAt: null, lastErrorAt: null }]);
    if (path === '/alerts/settings') {
      if (method === 'PUT') {
        if (state.failSave) return text('Simulierter Speicherfehler', 503);
        state.alerts = request.postDataJSON();
        if (state.alerts.channels.email) {
          state.alerts.channels.email.address = state.alerts.channels.email.address.toLowerCase();
          state.alerts.channels.email.verified = false;
          state.alerts.channels.email.verificationSentAt = new Date().toISOString();
        }
      }
      return reply(state.alerts);
    }
    if (path === '/alerts/email/resend' && method === 'POST') {
      return state.resendLimited ? reply({ message: 'Bitte warte 60 Sekunden.' }, 429) : reply({});
    }
    if (path === '/backups/settings') {
      if (method === 'PUT') {
        state.backups = request.postDataJSON();
        state.backups.googleDriveFolderId = state.backups.googleDriveFolderId.trim();
      }
      return reply(state.backups);
    }
    if (path === '/premium/history/error-consent') {
      if (method === 'PUT') {
        if (state.failConsentSave) return text('Simulierter Speicherfehler', 503);
        const { granted } = request.postDataJSON();
        state.errorConsent = {
          status: granted ? 'GRANTED' : 'DECLINED',
          decidedAt: '2026-12-30T10:00:00Z',
          storedErrors: granted ? state.errorConsent.storedErrors : 0,
        };
      } else if (state.failConsentLoad) {
        return text('Simulierter Ladefehler', 503);
      }
      return reply(state.errorConsent);
    }
    if (path === '/premium/instances/backups') return reply({ demo: '2026-11-04T10:00:00Z' });
    if (path === '/premium/instances/demo/backup') return reply({ lastBackupAt: '2026-11-04T10:00:00Z' });
    if (path === '/premium/companion/demo/status') return reply({ configured: false, connected: false, capabilities: [] });
    state.errors.push(`${method} ${path}`);
    return text(`Unexpected fixture API: ${path}`, 404);
  });
  return state;
}

export async function seedSession(page, username = 'admin') {
  await page.context().addCookies([{ name: 'controla_session', value: encodeURIComponent(username), url: 'http://127.0.0.1:3027' }]);
}

export async function login(page, username = 'admin') {
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeEnabled();
  if (username !== 'admin') await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
}

export const test = base.extend({
  browserSafety: [async ({ page }, runTest) => {
    const errors = [], credentialGets = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /hydration|Minified React error|server rendered HTML/i.test(message.text())) errors.push(message.text());
    });
    page.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'GET' && (url.searchParams.has('password') || url.searchParams.has('username'))) credentialGets.push(url.pathname);
    });
    await runTest();
    expect(errors, 'browser runtime/hydration errors').toEqual([]);
    expect(credentialGets, 'credentials sent via GET').toEqual([]);
    expect(contractErrors.get(page) || [], 'unexpected backend calls').toEqual([]);
  }, { auto: true }],
});
export { expect };
