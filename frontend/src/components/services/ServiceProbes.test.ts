// @vitest-environment jsdom

import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceCatalog, ServiceCatalogEntry, ServiceProbeType } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { ServicesSection } from './ServicesSection';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));

const service: ServiceCatalogEntry = {
  key: 'EMAIL:smtp:test/service', category: 'EMAIL', label: 'Mailversand', host: 'mail.example.com',
  credentialType: 'smtp', credentialId: null, credentialName: 'Testzugang',
  dynamicTargets: false, usedBy: [], probe: null,
};
const types: ServiceProbeType[] = [
  { credentialType: 'smtp', label: 'SMTP', description: 'Sendet eine Testmail an die hinterlegte Prüfadresse.' },
  { credentialType: 'postgres', label: 'PostgreSQL', description: 'Prüft die Verbindung zur Datenbank.' },
];
let catalog: ServiceCatalog;
let responseError: { status: number; message: string } | undefined;
let typesFail: boolean;
const clients: QueryClient[] = [];
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input);
  if (path === '/api/premium/services/probe-types') {
    return typesFail ? Response.json({}, { status: 503 }) : Response.json(types);
  }
  if (path === '/api/instances/test-instance/services' || path === '/api/instances/test-instance/services?refresh=true') {
    return Response.json(catalog);
  }
  if (init?.method === 'POST' || init?.method === 'DELETE') {
    if (responseError) return Response.json({ message: responseError.message }, { status: responseError.status });
    if (init.method === 'DELETE') {
      catalog = { ...catalog, services: catalog.services.map(entry => ({ ...entry, probe: null })) };
      return new Response(null, { status: 204 });
    }
    const body = JSON.parse(String(init.body));
    catalog = { ...catalog, services: catalog.services.map<ServiceCatalogEntry>(entry => entry.key === body.serviceKey ? {
      ...entry, probe: { state: 'PENDING', probeWorkflowId: 'test-probe', lastCheckedAt: null, message: null },
    } : entry) };
    return Response.json({ probeWorkflowId: 'test-probe', state: 'PENDING' }, { status: 201 });
  }
  throw new Error(`Unexpected request: ${path}`);
});

function mount({ enabled }: { enabled?: boolean } = { enabled: true }) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading: false, error: false, isPremium: true, showLockedFeatures: false, maxInstances: 3,
    isFeatureEnabled: key => key === FEATURES.SERVICES_PROBES && enabled === true,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  return render(createElement(QueryClientProvider, { client }, createElement(ServicesSection, { instanceId: 'test-instance' })));
}

function callsTo(path: string) {
  return fetchMock.mock.calls.filter(([input]) => String(input) === path);
}

function mutations() {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'DELETE');
}

async function openSetup() {
  fireEvent.click(await screen.findByRole('button', { name: 'Überwachen', exact: true }));
  return screen.getByRole('dialog', { name: 'Überwachung einrichten' });
}

beforeEach(() => {
  vi.clearAllMocks();
  responseError = undefined;
  typesFail = false;
  catalog = { instanceId: 'test-instance', scannedAt: '2026-11-14T12:00:00Z', workflowCount: 1, services: [{ ...service }] };
  vi.stubGlobal('fetch', fetchMock);
  // jsdom does not implement native modal focus management.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
  });
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach(client => client.clear());
  vi.unstubAllGlobals();
});

describe('probe feature gate and supported types', () => {
  it.each([undefined, false])('keeps the catalog unchanged without an enabled key (%s)', async enabled => {
    catalog.services.push({ ...service, key: 'existing', probe: { state: 'OK', lastCheckedAt: null, message: null } });
    mount({ enabled });
    await screen.findAllByText('Mailversand');
    expect(screen.queryByRole('button', { name: 'Überwachen', exact: true })).toBeNull();
    expect(screen.queryByText('Überwachung beenden')).toBeNull();
    expect(screen.queryByText('Prüfung für diesen Dienst noch nicht verfügbar')).toBeNull();
    expect(callsTo('/api/premium/services/probe-types')).toHaveLength(0);
  });

  it('loads types once and offers setup only for supported, unmonitored credentials', async () => {
    catalog.services.push(
      { ...service, key: 'unsupported', label: 'Unbekannter Dienst', credentialType: 'unknown' },
      { ...service, key: 'no-credential', label: 'Ohne Credential', credentialType: null },
      { ...service, key: 'monitored', label: 'Überwachter Dienst', probe: { state: 'OK', lastCheckedAt: null, message: null } },
    );
    mount();
    await screen.findByRole('button', { name: 'Überwachen', exact: true });
    expect(screen.getAllByRole('button', { name: 'Überwachen', exact: true })).toHaveLength(1);
    expect(screen.getAllByText('Prüfung für diesen Dienst noch nicht verfügbar')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Neu einlesen' }));
    await waitFor(() => expect(callsTo('/api/instances/test-instance/services?refresh=true')).toHaveLength(1));
    await openSetup();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(callsTo('/api/premium/services/probe-types')).toHaveLength(1);
    expect(mutations()).toHaveLength(0);
  });

  it('handles failure to load supported types inside the tab', async () => {
    typesFail = true;
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('Die verfügbaren Prüfungen konnten nicht geladen werden');
    expect(screen.queryByRole('button', { name: 'Überwachen', exact: true })).toBeNull();
    expect(await screen.findByText('Mailversand')).toBeTruthy();
  });
});

describe('setting up a probe', () => {
  it('explains the workflow, credential, executions and probe behavior with 60 minutes selected', async () => {
    mount();
    const dialog = await openSetup();
    expect(dialog.textContent).toContain('als Prüfung gekennzeichneten Prüf-Workflow');
    expect(dialog.textContent).toContain('vorhandene Credential');
    expect(dialog.textContent).toContain('im gewählten Intervall');
    expect(dialog.textContent).toContain('Jeder Prüflauf verbraucht eine Ausführung in n8n');
    expect(dialog.textContent).toContain(types[0].description);
    expect((within(dialog).getByLabelText('Prüfintervall') as HTMLSelectElement).value).toBe('60');
    expect(within(dialog).getAllByRole('option').map(option => (option as HTMLOptionElement).value)).toEqual(['15', '60', '240']);
    expect(within(dialog).getByLabelText('Empfänger der Testmail')).toBeTruthy();
    expect(dialog.textContent).toContain('Leer lassen: Die Testmail geht an die Absenderadresse aus deinem Workflow.');
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mutations()).toHaveLength(0);
  });

  it.each([
    ['', '60', undefined],
    ['   ', '240', undefined],
    [' test@example.com ', '15', 'test@example.com'],
  ])('posts the selected interval and optional recipient (%s, %s)', async (input, interval, recipient) => {
    mount();
    const dialog = await openSetup();
    fireEvent.change(within(dialog).getByLabelText('Empfänger der Testmail'), { target: { value: input } });
    fireEvent.change(within(dialog).getByLabelText('Prüfintervall'), { target: { value: interval } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung einrichten' }));
    await screen.findByText('Wird eingerichtet');
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0][0]).toBe('/api/premium/instances/test-instance/services/probes');
    expect(JSON.parse(String(mutations()[0][1]?.body))).toEqual({
      serviceKey: service.key, intervalMinutes: Number(interval), ...(recipient ? { recipient } : {}),
    });
    await waitFor(() => expect(callsTo('/api/instances/test-instance/services')).toHaveLength(2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('validates an optional email before sending a request', async () => {
    mount();
    const dialog = await openSetup();
    fireEvent.change(within(dialog).getByLabelText('Empfänger der Testmail'), { target: { value: 'invalid-address' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung einrichten' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('gültige E-Mail-Adresse');
    expect(mutations()).toHaveLength(0);
  });

  it.each([
    ['DATABASE', 'postgres'], ['OTHER', 'smtp'], ['EMAIL', 'postgres'],
  ] as const)('omits the recipient field for %s / %s', async (category, credentialType) => {
    catalog.services = [{ ...service, category, credentialType }];
    mount();
    const dialog = await openSetup();
    expect(within(dialog).queryByLabelText('Empfänger der Testmail')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung einrichten' }));
    await screen.findByText('Wird eingerichtet');
    expect(JSON.parse(String(mutations()[0][1]?.body))).toEqual({ serviceKey: service.key, intervalMinutes: 60 });
  });

  it.each([
    [422, 'Für diese Kategorie ist keine Prüfung verfügbar.', 'Für diese Kategorie ist keine Prüfung verfügbar.'],
    [409, 'Conflict', 'Für diesen Dienst ist bereits eine Prüfung eingerichtet.'],
    [503, 'Service Unavailable', 'Der Server konnte die Änderung nicht durchführen.'],
  ] as const)('shows a readable error for HTTP %s in the open dialog', async (status, message, expected) => {
    responseError = { status, message };
    mount();
    const dialog = await openSetup();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung einrichten' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(expected);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(callsTo('/api/instances/test-instance/services')).toHaveLength(1);
  });
});

describe('removing a probe', () => {
  beforeEach(() => {
    catalog.services = [{ ...service, probe: { state: 'OK', lastCheckedAt: null, message: null } }];
  });

  async function openRemoval() {
    const summary = await screen.findByText('Überwachung', { exact: true });
    if (!summary.closest('details')?.open) fireEvent.click(summary);
    fireEvent.click(screen.getByRole('button', { name: 'Überwachung beenden', exact: true }));
    return screen.getByRole('dialog', { name: 'Überwachung beenden' });
  }

  it('requires confirmation, deletes the encoded service key and reloads the catalog', async () => {
    mount();
    let dialog = await openRemoval();
    expect(dialog.textContent).toContain('entfernt den zugehörigen Prüf-Workflow');
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(mutations()).toHaveLength(0);
    dialog = await openRemoval();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung beenden' }));
    await screen.findByRole('button', { name: 'Überwachen', exact: true });
    expect(mutations()[0][0]).toBe('/api/premium/instances/test-instance/services/probes/EMAIL%3Asmtp%3Atest%2Fservice');
    expect(mutations()[0][1]?.method).toBe('DELETE');
    await waitFor(() => expect(callsTo('/api/instances/test-instance/services')).toHaveLength(2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the confirmation and status visible when removal fails', async () => {
    responseError = { status: 503, message: 'Service Unavailable' };
    typesFail = true;
    mount();
    const dialog = await openRemoval();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Überwachung beenden' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Bitte versuche es später erneut.');
    expect(screen.getByText('OK', { exact: true })).toBeTruthy();
  });
});
