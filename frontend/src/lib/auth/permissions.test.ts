// @vitest-environment jsdom
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '@/app/page';
import InstancePage from '@/app/instances/[id]/page';
import AlertSettingsPage from '@/app/settings/alerts/page';
import BackupSettingsPage from '@/app/settings/backups/page';
import PrivacySettingsPage from '@/app/settings/privacy/page';
import SecuritySettingsPage from '@/app/settings/security/page';
import { RoleForbiddenToast } from '@/components/RoleForbiddenToast';
import { archiveInstance, importWorkflow } from '@/lib/api';
import { AuthProvider, useAuth } from './AuthContext';
import { resolvePermissions, usePermissions, type Permissions } from './permissions';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, useParams: () => ({ id: 'demo' }) }));
vi.mock('next/link', async () => {
  const React = await import('react');
  return { default: ({ children, href }: { children: ReactNode; href: string }) => React.createElement('a', { href }, children) };
});
vi.mock('@/lib/license/LicenseContext', () => {
  const license = {
    license: { edition: 'Hosted Ops', maxInstances: -1, features: {} }, loading: false, error: false,
    isPremium: true, showLockedFeatures: false, maxInstances: -1, isFeatureEnabled: () => true,
  };
  return { useLicense: () => license };
});

const instance = { id: 'demo', name: 'Production', baseUrl: 'https://n8n.example.com', status: 'online', version: '1.0.0', lastSeenAt: null, createdAt: '2026-09-01T10:00:00Z' };
const archived = { ...instance, id: 'old', name: 'Old', archivedAt: '2026-11-01T10:00:00Z' };

let permissions: Partial<Permissions> | undefined;
let instances: object[];
let calls: string[];
let root: Root | undefined;
let container: HTMLDivElement;

function answer(method: string, path: string): [number, unknown] {
  if (path === '/auth/login') return [200, { username: 'reader', email: 'reader@example.com', role: 'USER' }];
  if (path === '/auth/me') return [200, { username: 'reader', email: 'reader@example.com', role: 'USER', permissions }];
  if (path === '/auth/2fa/setup') return [200, { secret: 'A'.repeat(32), otpauthUri: 'test-uri' }];
  if (path.startsWith('/auth/logout')) return [204, null];
  if (path.endsWith('/archive') || path.endsWith('/import')) return [403, { error: 'role_forbidden', requiredRole: 'ADMIN' }];
  if (path === '/instances') return [200, instances];
  if (path === '/instances/demo') return [200, instance];
  if (path.endsWith('/workflows')) return [200, [{ id: 'wf1', name: 'Order', active: true }]];
  if (path.endsWith('/maintenance-windows')) return [200, [{ id: 1, startsAt: '2027-02-01T10:00:00Z', endsAt: '2027-02-01T11:00:00Z', state: 'PLANNED' }]];
  if (path.endsWith('/services')) return [200, { instanceId: 'demo', scannedAt: '2026-12-01T10:00:00Z', workflowCount: 1, services: [
    { key: 'mail', category: 'EMAIL', label: 'Mail service', credentialType: 'smtp', usedBy: [], probe: null },
  ] }];
  if (path === '/premium/services/probe-types') return [200, [{ credentialType: 'smtp', label: 'SMTP', description: 'Test' }]];
  if (path.endsWith('/ai-models')) return [200, { instanceId: 'demo', scannedAt: '2026-12-01T10:00:00Z', listUpdatedAt: null, findings: [] }];
  if (path.endsWith('/diagnostics') && path.startsWith('/instances/')) return [200, { generatedAt: '2026-12-01T10:00:00Z', durationMs: 1, overallStatus: 'OK', checks: [], conclusions: [] }];
  if (path.endsWith('/incidents')) return [200, [{ id: 1, startedAt: '2026-12-01T10:00:00Z', resolved: true, diagnosticSnapshotId: 7 }]];
  if (path === '/alerts/settings') return [200, { channels: { email: { address: 'alerts@example.com', verified: false } }, events: { instanceOffline: true } }];
  if (path === '/backups/settings') return [200, { enabled: true, googleDriveFolderId: 'test-folder', intervalHours: 24 }];
  if (path === '/premium/alerts/container-settings') return [200, { containerOom: true, containerCrashLoop: false, containerUnhealthy: false }];
  if (path === '/premium/alerts/model-shutdown-settings') return [200, { enabled: true }];
  if (path === '/premium/history/error-consent') return [200, { status: 'UNDECIDED', decidedAt: null, storedErrors: 0 }];
  if (path.startsWith('/premium/companion/')) return [200, { configured: false, connected: false, capabilities: [] }];
  return [200, []];
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = input.replace(/^\/api/, '').split('?')[0];
    calls.push(`${method} ${path}`);
    const [status, body] = answer(method, path);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  }));
  permissions = undefined;
  instances = [instance, archived];
  calls = [];
  router.push.mockClear();
  router.replace.mockClear();
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

async function unmount() {
  if (!root) return;
  await act(async () => root!.unmount());
  root = undefined;
  container.remove();
}

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().isLoading ? null : children;
}

async function render(page: ComponentType, role?: Partial<Permissions>) {
  permissions = role;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root!.render(createElement(QueryClientProvider, { client },
    createElement(AuthProvider, null, createElement(RoleForbiddenToast), createElement(SignedIn, null, createElement(page))))));
  await settle();
}

const buttons = () => Array.from(container.querySelectorAll('button'));
const find = (name: string) => buttons().find((b) => [b.textContent?.trim(), b.getAttribute('aria-label'), b.title].includes(name));
async function click(name: string) {
  const button = find(name);
  expect(button, name).toBeDefined();
  await act(async () => button!.click());
  await settle();
}
const text = () => container.textContent ?? '';
const copyButton = () => buttons().find((b) => /kopieren/i.test(b.textContent ?? ''));
const selectWorkflow = async () => {
  await act(async () => container.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!.click());
};

const OVERVIEW_ACTIONS = ['+ Instanz hinzufügen', 'Production bearbeiten', 'Aus Ansicht entfernen', 'Wiederherstellen', 'Endgültig löschen'];
const NOTICE = 'Du hast Lesezugriff. Ändern können das Inhaber und Admins deines Teams.';

describe('without the field permissions', () => {
  it('allows everything, also for single missing values', () => {
    const all = { write: true, diagnostics: true, billing: true, team: true };
    expect(resolvePermissions()).toEqual(all);
    expect(resolvePermissions({ billing: false })).toEqual({ ...all, billing: false });
  });

  it('keeps the controls of the overview, instance page and settings', async () => {
    await render(Dashboard);
    for (const name of OVERVIEW_ACTIONS) expect(find(name), name).toBeDefined();
    expect(text()).toContain('Workflow-Fehler speichern?');
    await unmount();

    await render(InstancePage);
    expect(find('Wartungsfenster anlegen')).toBeDefined();
    expect(find('Löschen')).toBeDefined();
    await click('Workflows');
    expect(find('Workflow importieren')).toBeDefined();
    await selectWorkflow();
    expect(copyButton()).toBeDefined();
    await click('Dienste');
    expect(find('Überwachen')).toBeDefined();
    await click('Companion');
    expect(container.querySelector('input')).not.toBeNull();
    await click('Incidents');
    expect(find('Snapshot anzeigen')).toBeDefined();
    await unmount();

    await render(AlertSettingsPage);
    expect(text()).not.toContain(NOTICE);
    expect(container.querySelector('#email')!.matches(':disabled')).toBe(false);
  });
});

describe('with write: false', () => {
  const readOnly = { write: false };

  it('has no changing button on the overview', async () => {
    await render(Dashboard, readOnly);
    expect(text()).toContain('Production');
    expect(text()).toContain('Old');
    for (const name of OVERVIEW_ACTIONS) expect(find(name), name).toBeUndefined();
    expect(calls).not.toContain('GET /premium/history/error-consent');
  });

  it('applies directly after signing in', async () => {
    let login: ReturnType<typeof useAuth>['login'];
    let write: boolean | undefined;
    await render(function Probe() { login = useAuth().login; write = usePermissions().write; return null; });
    permissions = readOnly;
    await act(async () => { await login('reader', 'not-a-real-password'); });
    expect(write).toBe(false);
  });

  it('does not start the setup wizard', async () => {
    instances = [];
    await render(Dashboard, readOnly);
    expect(text()).toContain('Es sind noch keine Instanzen verbunden.');
    expect(container.querySelector('a[href^="/setup"]')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('has no changing control on the instance page', async () => {
    await render(InstancePage, readOnly);
    expect(container.querySelector('form')).toBeNull();
    expect(find('Löschen')).toBeUndefined();
    await click('Workflows');
    expect(find('Workflow importieren')).toBeUndefined();
    await selectWorkflow();
    expect(copyButton()).toBeUndefined();
    await click('Dienste');
    expect(text()).toContain('Mail service');
    expect(find('Überwachen')).toBeUndefined();
    await click('Companion');
    expect(container.querySelector('form, input')).toBeNull();
  });

  it.each([
    ['alerts', AlertSettingsPage, 'alerts@example.com'],
    ['backups', BackupSettingsPage, 'test-folder'],
    ['privacy', PrivacySettingsPage, ''],
  ])('locks the %s settings but keeps them readable', async (_name, page, value) => {
    await render(page, readOnly);
    expect(text()).toContain(NOTICE);
    const controls = Array.from(container.querySelectorAll('input, select, textarea, button'));
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.filter((control) => !control.matches(':disabled'))).toEqual([]);
    if (value) expect(controls.map((control) => (control as HTMLInputElement).value)).toContain(value);
  });

  it('still sets up 2FA and signs out everywhere', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await render(SecuritySettingsPage, readOnly);
    await click('Einrichten');
    expect(calls).toContain('POST /auth/2fa/setup');
    await click('Auf allen Geräten abmelden');
    expect(calls).toContain('POST /auth/logout-all');
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('with diagnostics: false', () => {
  it('requests no companion endpoint', async () => {
    await render(InstancePage, { diagnostics: false });
    expect(find('Companion')).toBeUndefined();
    await click('Diagnose');
    await click('Incidents');
    expect(find('Snapshot anzeigen')).toBeUndefined();
    expect(calls).toContain('GET /instances/demo/diagnostics');
    expect(calls.filter((call) => /companion|snapshots/.test(call))).toEqual([]);
  });
});

describe('403 role_forbidden', () => {
  it.each([
    ['archiving an instance', () => archiveInstance('demo')],
    ['importing a workflow', () => importWorkflow('demo', {})],
  ])('shows the hint and keeps the user signed in when %s', async (_name, request) => {
    let user: unknown;
    await render(function Probe() { user = useAuth().user; return null; });
    await act(async () => {
      await expect(request()).rejects.toMatchObject({
        status: 403, code: 'role_forbidden', message: 'Dafür fehlt dir die Berechtigung.',
      });
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Dafür fehlt dir die Berechtigung.');
    expect(user).toMatchObject({ username: 'reader' });
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
