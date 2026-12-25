import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMaintenanceWindow, deleteMaintenanceWindow, getCurrentMaintenance, getMaintenanceWindows,
  type MaintenanceWindow,
} from '@/lib/api';
import { FEATURES } from '@/lib/license/features';
import { MaintenanceBadge } from './MaintenanceBadge';
import { MaintenanceWindows, MaintenanceWindowsView } from './MaintenanceWindows';
import { maintenanceDetail } from './maintenance';

let enabledFeatures: string[] = [];
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ isFeatureEnabled: (key: string) => enabledFeatures.includes(key) }),
}));

afterEach(() => { vi.unstubAllGlobals(); enabledFeatures = []; });

const win = (overrides: Partial<MaintenanceWindow> = {}): MaintenanceWindow => ({
  id: 7, startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T11:00:00Z', reason: 'Backup-Umzug', state: 'PLANNED', ...overrides,
});

describe('maintenance API', () => {
  it('uses the premium endpoints', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json([])));
    vi.stubGlobal('fetch', fetch);
    await getMaintenanceWindows('inst a');
    await getCurrentMaintenance();
    await createMaintenanceWindow('inst_a', { startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T11:00:00Z' });
    fetch.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteMaintenanceWindow('inst_a', 7)).resolves.toBeUndefined();
    expect(fetch.mock.calls.map(c => [c[0], c[1].method || 'GET'])).toEqual([
      ['/api/premium/instances/inst%20a/maintenance-windows', 'GET'],
      ['/api/premium/maintenance/current', 'GET'],
      ['/api/premium/instances/inst_a/maintenance-windows', 'POST'],
      ['/api/premium/instances/inst_a/maintenance-windows/7', 'DELETE'],
    ]);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T11:00:00Z' });
  });

  it('surfaces the message of a 409 conflict', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Überschneidung mit einem anderen Wartungsfenster', { status: 409 })));
    await expect(createMaintenanceWindow('inst_a', { startsAt: 'a', endsAt: 'b' }))
      .rejects.toMatchObject({ status: 409, message: 'Überschneidung mit einem anderen Wartungsfenster' });
  });

  it('uses German fallback texts when a JSON error has no message', async () => {
    const body = { status: 409, error: 'Conflict', path: '/api/premium/instances/inst_a/maintenance-windows' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 409 })));
    await expect(createMaintenanceWindow('inst_a', { startsAt: 'a', endsAt: 'b' }))
      .rejects.toMatchObject({ status: 409, message: 'Der Zeitraum überschneidet sich mit einem anderen Wartungsfenster.' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 400 })));
    await expect(createMaintenanceWindow('inst_a', { startsAt: 'a', endsAt: 'b' }))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('Ungültiger Zeitraum') });
  });

  it('keeps the message of a JSON error that has one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'Server-Text', error: 'Conflict' }, { status: 409 })));
    await expect(createMaintenanceWindow('inst_a', { startsAt: 'a', endsAt: 'b' }))
      .rejects.toMatchObject({ status: 409, message: 'Server-Text' });
  });
});

describe('maintenance badge', () => {
  it('shows "Wartung" with update, reason and end time details', () => {
    expect(maintenanceDetail({ instanceId: 'a', source: 'UPDATE' })).toBe('Update läuft');
    expect(maintenanceDetail({ instanceId: 'a', source: 'WINDOW', until: '2026-12-20T11:00:00Z', reason: 'Umzug' }))
      .toMatch(/^Wartung bis .*\d{2}:\d{2}.* – Umzug$/);
    const html = renderToStaticMarkup(createElement(MaintenanceBadge, { maintenance: { instanceId: 'a', source: 'UPDATE' } }));
    expect(html).toContain('Wartung');
    expect(html).toContain('title="Update läuft"');
    expect(html).not.toContain('Offline');
  });
});

describe('maintenance windows section', () => {
  it('renders nothing without the feature key', () => {
    expect(renderToStaticMarkup(createElement(MaintenanceWindows, { externalId: 'a', canEdit: true }))).toBe('');
  });

  it('renders the section when the feature key is reported', () => {
    enabledFeatures = [FEATURES.MAINTENANCE_WINDOWS];
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(MaintenanceWindows, { externalId: 'a', canEdit: true })));
    expect(html).toContain('Wartungsfenster');
  });

  it('lists windows and shows form and delete only for editors', () => {
    const view = (canEdit: boolean) => renderToStaticMarkup(createElement(MaintenanceWindowsView, { windows: [win(), win({ id: 8, state: 'ENDED', reason: null })], canEdit }));
    const editor = view(true);
    expect(editor).toContain('Backup-Umzug');
    expect(editor).toContain('geplant');
    expect(editor).toContain('beendet');
    expect(editor).toContain('Wartungsfenster anlegen');
    expect(editor).toContain('Löschen');
    const viewer = view(false);
    expect(viewer).toContain('Backup-Umzug');
    expect(viewer).not.toContain('Wartungsfenster anlegen');
    expect(viewer).not.toContain('Löschen');
  });

  it('shows the error text of a rejected window', () => {
    const html = renderToStaticMarkup(createElement(MaintenanceWindowsView, {
      windows: [], canEdit: true, error: 'Überschneidung mit einem anderen Wartungsfenster',
    }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Überschneidung mit einem anderen Wartungsfenster');
  });

  it('defines the feature key', () => {
    expect(FEATURES.MAINTENANCE_WINDOWS).toBe('maintenance.windows');
  });
});
