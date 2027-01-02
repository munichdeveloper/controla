// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuditLogPage from '@/app/settings/security/audit-log/page';
import SecuritySettingsPage from '@/app/settings/security/page';
import { visibleNavLinks } from '@/components/AppShell';
import { setLocale } from '@/lib/i18n';
import { audit } from '@/lib/i18n/messages/audit';
import type { AuditEvent } from '@/lib/types';
import { actionLabel } from './auditLog';

const state = vi.hoisted(() => ({ features: [] as string[], search: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: state.replace, push: vi.fn() }),
  usePathname: () => '/settings/security/audit-log',
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ loading: false, isFeatureEnabled: (key: string) => state.features.includes(key) }),
  LicenseProvider: () => null,
}));
vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ user: null, logout: vi.fn(), logoutAll: vi.fn() }),
  AuthProvider: () => null,
}));

// Every action of the backend contract.
const ACTIONS = `LOGIN LOGIN_2FA TWO_FACTOR_ENABLED TWO_FACTOR_DISABLED RECOVERY_CODES_RENEWED LOGOUT LOGOUT_ALL
  PASSWORD_RESET_REQUESTED PASSWORD_RESET INSTANCE_CREATED INSTANCE_UPDATED INSTANCE_API_KEY_CHANGED INSTANCE_ARCHIVED
  INSTANCE_RESTORED INSTANCE_DELETED WORKFLOW_IMPORTED WORKFLOW_COPY_STARTED ALERT_SETTINGS_UPDATED
  ALERT_EMAIL_VERIFICATION_RESENT CONTAINER_ALERT_SETTINGS_UPDATED MODEL_SHUTDOWN_SETTINGS_UPDATED
  SILENT_FAILURE_SETTINGS_UPDATED SILENT_FAILURE_WORKFLOW_UPDATED BACKUP_SETTINGS_UPDATED COMPANION_CONFIG_UPDATED
  COMPANION_CONFIG_DELETED COMPANION_UPDATE_TRIGGERED COMPANION_UPDATE_SCHEDULED COMPANION_UPDATE_UNSCHEDULED
  COMPANION_UPDATE_SETTINGS_UPDATED COMPANION_STARTED COMPANION_STOPPED COMPANION_IMAGE_PULLED
  COMPANION_VERSION_CHANGED MAINTENANCE_WINDOW_CREATED MAINTENANCE_WINDOW_DELETED SERVICE_PROBE_CREATED
  SERVICE_PROBE_DELETED ERROR_CONSENT_CHANGED TENANT_EXPORTED DIAGNOSTICS_BUNDLE DIAGNOSTICS_CONTAINER_VIEW
  DIAGNOSTICS_LOGS_DOWNLOAD DIAGNOSTICS_LOGS_VIEW DIAGNOSTICS_SNAPSHOT_VIEW TEAM_MEMBER_UPDATED
  TEAM_INVITATION_CREATED TEAM_INVITATION_REVOKED MFA_ENFORCEMENT_CHANGED`.split(/\s+/);

const entry: AuditEvent = {
  occurredAt: '2026-12-01T10:00:00Z', subject: '', userName: 'admin', ip: '192.0.2.1', action: 'INSTANCE_DELETED',
  targetType: 'INSTANCE', targetId: 'demo', result: 'SUCCESS', detail: 'test-detail',
};

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
let events: AuditEvent[];
let total: number;
let status: number;
const fetchMock = vi.fn(async (url: string) => {
  if (url.includes('/instances')) return Response.json([{ id: 'demo', name: 'Production n8n' }]);
  if (status === 403) return Response.json({ error: 'role_forbidden', requiredRole: 'ADMIN' }, { status });
  if (status !== 200) return Response.json({ message: 'test-error' }, { status });
  return Response.json({ events, page: 0, size: 50, total });
});
const text = () => container.textContent ?? '';
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const auditCalls = () => fetchMock.mock.calls.map(([url]) => url).filter((url) => url.includes('/audit/'));
const query = (url: string) => Object.fromEntries(new URL(url, 'http://localhost').searchParams);
const csv = () => container.querySelector('a[download]')?.getAttribute('href') ?? '';
const button = (name: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === name)!;

async function render(component = AuditLogPage) {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(component)));
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  state.replace.mockClear();
  state.features = ['security.audit-log'];
  state.search = '';
  events = [entry];
  total = 1;
  status = 200;
  client = new QueryClient();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  act(() => setLocale('de'));
  window.localStorage.clear();
});

describe('audit log', () => {
  it('has no content, link or request without security.audit-log', async () => {
    state.features = [];
    await render();
    expect(container.innerHTML).toBe('');
    await render(SecuritySettingsPage);
    expect(text()).not.toContain('Audit-Log');
    expect(container.querySelector('a[href="/settings/security/audit-log"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visibleNavLinks(() => false, false).map((link) => link.href)).not.toContain('/settings/security');
  });

  it('is linked from the security page, which stays reachable from the navigation', async () => {
    await render(SecuritySettingsPage);
    expect(container.querySelector('a[href="/settings/security/audit-log"]')).not.toBeNull();
    const hrefs = visibleNavLinks((key) => key === 'security.audit-log', false).map((link) => link.href);
    expect(hrefs).toContain('/settings/security');
    expect(hrefs).not.toContain('/settings/security/audit-log');
  });

  it('asks for the last 30 days by default', async () => {
    const before = Date.now();
    await render();
    const params = query(auditCalls()[0]);
    expect(Object.keys(params).sort()).toEqual(['from', 'page', 'size']);
    expect(params).toMatchObject({ page: '0', size: '50' });
    const age = before - Date.parse(params.from);
    expect(Math.abs(age - 30 * 86_400_000)).toBeLessThan(5_000);
    expect(query(csv())).toEqual({ from: params.from });
  });

  it('sends the filters of the address, covering both days of a custom period completely', async () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    state.search = 'range=custom&start=2026-03-29&end=2026-11-04&user=jane+doe&action=LOGIN&instanceId=demo&page=3';
    total = 120;
    await render();
    const filters = {
      // The start lies in winter time, the end of March 29 would already be summer time.
      from: '2026-03-28T23:00:00.000Z', to: '2026-11-04T22:59:59.999Z', user: 'jane doe', action: 'LOGIN', instanceId: 'demo',
    };
    expect(query(auditCalls()[0])).toEqual({ ...filters, page: '2', size: '50' });
    expect(csv().split('?')[0]).toBe('/api/premium/audit/events.csv');
    expect(query(csv())).toEqual(filters);
    expect(text()).toContain('Seite 3 von 3');
  });

  it('returns to the first page when a filter changes and keeps it when paging', async () => {
    state.search = 'page=2&user=admin';
    total = 120;
    await render();
    const select = container.querySelectorAll('select')[1];
    await act(async () => {
      select.value = 'LOGIN';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(state.replace).toHaveBeenLastCalledWith('/settings/security/audit-log?user=admin&action=LOGIN', { scroll: false });
    await act(async () => { button('Weiter').click(); });
    expect(state.replace).toHaveBeenLastCalledWith('/settings/security/audit-log?user=admin&page=3', { scroll: false });
  });

  it('shows entries with the instance name as link, otherwise the target id', async () => {
    events = [entry, { ...entry, action: 'SOMETHING_NEW', targetId: 'gone', userName: '', subject: 'test-subject', result: 'BLOCKED' }];
    total = 2;
    await render();
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows[0].textContent).toContain('Instanz gelöscht');
    expect(rows[0].textContent).toContain('test-detail');
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/instances/demo');
    expect(rows[0].querySelector('a')?.textContent).toBe('Production n8n');
    expect(rows[1].textContent).toContain('SOMETHING_NEW');
    expect(rows[1].textContent).toContain('gone');
    expect(rows[1].textContent).toContain('test-subject');
    expect(rows[1].textContent).toContain('Gesperrt');
    expect(rows[1].querySelector('a')).toBeNull();
    expect(text()).toContain('2 Einträge');
    expect(text()).toContain('Einträge werden 365 Tage aufbewahrt.');
    expect(text()).not.toContain('neuesten 50.000');
  });

  it('mentions the CSV limit above 50,000 hits', async () => {
    total = 50_001;
    await render();
    expect(text()).toContain('Die CSV-Datei enthält nur die neuesten 50.000 Einträge.');
  });

  it('distinguishes no entries from no hits', async () => {
    events = [];
    total = 0;
    await render();
    expect(text()).toContain('In den letzten 30 Tagen gibt es keine Einträge.');
    state.search = 'user=nobody';
    await render();
    expect(text()).toContain('Keine Einträge passen zum Filter.');
  });

  it('offers a retry after a failed request', async () => {
    status = 503;
    await render();
    expect(text()).toContain('Das Audit-Log konnte nicht geladen werden.');
    status = 200;
    await act(async () => { button('Erneut versuchen').click(); });
    await settle();
    expect(text()).toContain('Instanz gelöscht');
  });

  it('explains a 403 and offers neither filters nor download', async () => {
    status = 403;
    await render();
    expect(text()).toContain('Das Audit-Log können nur Inhaber und Admins sehen.');
    expect(container.querySelector('select, a[download]')).toBeNull();
    expect(auditCalls()).toHaveLength(1);
  });

  it('has a German and an English label for every action and keeps unknown values', () => {
    for (const action of ACTIONS) {
      for (const texts of [audit.de, audit.en]) {
        expect(actionLabel(texts, action), action).not.toBe(action);
        expect(actionLabel(texts, action), action).toBeTruthy();
      }
    }
    expect(actionLabel(audit.de, 'INSTANCE_DELETED')).toBe('Instanz gelöscht');
    expect(actionLabel(audit.en, 'INSTANCE_DELETED')).toBe('Instance deleted');
    for (const unknown of ['SOMETHING_NEW', 'title', 'toString']) expect(actionLabel(audit.de, unknown)).toBe(unknown);
  });
});
