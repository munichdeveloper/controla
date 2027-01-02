// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SecuritySettingsPage from '@/app/settings/security/page';
import { visibleNavLinks } from '@/components/AppShell';
import type { LoginHistoryEntry } from '@/lib/types';

const state = vi.hoisted(() => ({ features: [] as string[] }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ loading: false, isFeatureEnabled: (key: string) => state.features.includes(key) }),
  LicenseProvider: () => null,
}));
vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ user: null, logout: vi.fn(), logoutAll: vi.fn() }),
  AuthProvider: () => null,
}));

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
let entries: LoginHistoryEntry[];
let fail: boolean;
const fetchMock = vi.fn(async (_url: string) => fail
  ? Response.json({ message: 'test-error' }, { status: 503 })
  : Response.json(entries));
const text = () => container.textContent ?? '';
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

async function renderPage() {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(SecuritySettingsPage)));
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  state.features = ['security.login-history'];
  entries = [];
  fail = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  vi.unstubAllGlobals();
});

describe('login history', () => {
  it('shows no section and calls no endpoint without security.login-history', async () => {
    state.features = ['auth.session_revocation'];
    await renderPage();
    expect(text()).not.toContain('Letzte Anmeldungen');
    expect(text()).toContain('Die Zwei-Faktor-Anmeldung ist mit diesem Server noch nicht verfügbar.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows entries in the delivered order with translated results and a dash for a missing IP', async () => {
    entries = [
      { occurredAt: '2026-12-01T10:00:00Z', ip: '192.0.2.1', result: 'BLOCKED' },
      { occurredAt: '2026-12-03T10:00:00Z', ip: '', result: 'SUCCESS' },
      { occurredAt: '2026-12-02T10:00:00Z', ip: null, result: 'FAILURE' },
    ];
    await renderPage();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/premium\/audit\/my-logins$/);
    const rows = [...container.querySelectorAll('li')]
      .map((row) => [...row.querySelectorAll('dd')].slice(1).map((cell) => cell.textContent));
    expect(rows).toEqual([['192.0.2.1', 'Gesperrt'], ['–', 'Erfolgreich'], ['–', 'Fehlgeschlagen']]);
    expect(text()).toContain('Kommt dir eine Anmeldung unbekannt vor');
  });

  it('shows no hints about unavailable features', async () => {
    await renderPage();
    expect(text()).toContain('Noch keine Anmeldungen erfasst.');
    expect(text()).not.toContain('nicht verfügbar');
  });

  it('offers a retry after a failed request', async () => {
    fail = true;
    await renderPage();
    expect(text()).toContain('Anmeldungen konnten nicht geladen werden.');
    fail = false;
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Erneut versuchen');
    await act(async () => { retry!.click(); });
    await settle();
    expect(text()).toContain('Noch keine Anmeldungen erfasst.');
  });

  it('adds the navigation entry on its own', () => {
    const hrefs = (keys: string[]) => visibleNavLinks((key) => keys.includes(key), false).map((link) => link.href);
    expect(hrefs(['security.login-history'])).toContain('/settings/security');
    expect(hrefs([])).not.toContain('/settings/security');
  });
});
