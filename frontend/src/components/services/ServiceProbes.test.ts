import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createServiceProbe } from '@/lib/api';
import type { ServiceCatalog, ServiceCatalogEntry, ServiceProbeType } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { featureEnabled } from '@/lib/license/entitlements';
import { FEATURES } from '@/lib/license/features';
import { ServiceProbeDialog, ServiceProbeError } from './ServiceProbeDialog';
import type { ProbeAction } from './ServiceProbeDialog';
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
const clients: QueryClient[] = [];
const subscriptions: (() => void)[] = [];

function features(enabled?: boolean) {
  const license = {
    edition: 'Hosted Ops', maxInstances: 3,
    features: { [FEATURES.SERVICES_CATALOG]: true, ...(enabled === undefined ? {} : { [FEATURES.SERVICES_PROBES]: enabled }) },
  };
  vi.mocked(useLicense).mockReturnValue({
    license, loading: false, error: false, isPremium: true, showLockedFeatures: false, maxInstances: 3,
    isFeatureEnabled: key => featureEnabled(license, key),
  });
}

function client(services = [service]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity } } });
  clients.push(queryClient);
  queryClient.setQueryData<ServiceCatalog>(['instanceServices', 'test-instance'], {
    instanceId: 'test-instance', scannedAt: '2026-11-14T12:00:00Z', workflowCount: 1, services,
  });
  return queryClient;
}

function renderCatalog(queryClient: QueryClient) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient },
    createElement(ServicesSection, { instanceId: 'test-instance' })));
}

function observeProbeTypes(queryClient: QueryClient) {
  // Server rendering does not subscribe. Exercise the options registered by the
  // real component with a real observer, without adding a DOM test dependency.
  const query = queryClient.getQueryCache().find<ServiceProbeType[]>({ queryKey: ['serviceProbeTypes'] });
  if (!query) throw new Error('The catalog did not register its probe-types query');
  const observer = new QueryObserver(queryClient, { ...query.options, queryKey: query.queryKey });
  subscriptions.push(observer.subscribe(() => {}));
  return observer;
}

function renderDialog(action: ProbeAction) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: client() },
    createElement(ServiceProbeDialog, { instanceId: 'test-instance', action, onClose: vi.fn() })));
}

beforeEach(() => {
  vi.clearAllMocks();
  features(true);
});

afterEach(() => {
  subscriptions.splice(0).forEach(unsubscribe => unsubscribe());
  clients.splice(0).forEach(queryClient => queryClient.clear());
  vi.unstubAllGlobals();
});

describe('probe feature gate and supported types', () => {
  it.each([undefined, false])('keeps the catalog unchanged and never loads types without the key (%s)', async enabled => {
    features(enabled);
    const queryClient = client([
      service,
      { ...service, key: 'existing', probe: { state: 'OK', lastCheckedAt: null, message: null } },
    ]);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const html = renderCatalog(queryClient);
    observeProbeTypes(queryClient);
    await Promise.resolve();
    expect(html).toContain('Mailversand');
    expect(html).not.toContain('Überwachen');
    expect(html).not.toContain('Überwachung beenden');
    expect(html).not.toContain('Prüfung für diesen Dienst noch nicht verfügbar');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads types once and offers setup only for supported, unmonitored credentials', async () => {
    const queryClient = client([
      service,
      { ...service, key: 'unsupported', credentialType: 'unknown' },
      { ...service, key: 'no-credential', credentialType: null },
      { ...service, key: 'monitored', probe: { state: 'OK', lastCheckedAt: null, message: null } },
    ]);
    const fetch = vi.fn().mockResolvedValue(Response.json(types));
    vi.stubGlobal('fetch', fetch);
    renderCatalog(queryClient);
    const observer = observeProbeTypes(queryClient);
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
    const html = renderCatalog(queryClient);
    expect(html.match(/>Überwachen<\/button>/g)).toHaveLength(1);
    expect(html.match(/Prüfung für diesen Dienst noch nicht verfügbar/g)).toHaveLength(2);
    expect(html).toContain('Überwachung beenden');
    observeProbeTypes(queryClient);
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/premium/services/probe-types', expect.anything());
  });

  it('keeps a probe-types failure inside the tab', async () => {
    const queryClient = client();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({}, { status: 503 })));
    renderCatalog(queryClient);
    const observer = observeProbeTypes(queryClient);
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    const html = renderCatalog(queryClient);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Die verfügbaren Prüfungen konnten nicht geladen werden');
    expect(html).toContain('Mailversand');
    expect(html).not.toContain('>Überwachen</button>');
  });
});

describe('probe confirmation', () => {
  it('explains the workflow, credential, executions and probe behavior with 60 minutes selected', () => {
    const html = renderDialog({ mode: 'create', service, probeType: types[0] });
    for (const text of [
      'als Prüfung gekennzeichneten Prüf-Workflow', 'vorhandene Credential', 'im gewählten Intervall',
      'Jeder Prüflauf verbraucht eine Ausführung in n8n', types[0].description,
      'Empfänger der Testmail', 'Leer lassen: Die Testmail geht an die Absenderadresse aus deinem Workflow.',
    ]) expect(html).toContain(text);
    expect(html).toContain('<option value="15">15 Minuten</option>');
    expect(html).toContain('<option value="60" selected="">60 Minuten</option>');
    expect(html).toContain('<option value="240">240 Minuten</option>');
  });

  it.each([
    ['DATABASE', 'postgres'], ['OTHER', 'smtp'], ['EMAIL', 'postgres'],
  ] as const)('omits the recipient field for %s / %s', (category, credentialType) => {
    const html = renderDialog({ mode: 'create', service: { ...service, category, credentialType }, probeType: types[1] });
    expect(html).not.toContain('Empfänger der Testmail');
  });

  it('explains that removal also deletes the n8n workflow', () => {
    const html = renderDialog({ mode: 'remove', service });
    expect(html).toContain('Überwachung beenden');
    expect(html).toContain('entfernt den zugehörigen Prüf-Workflow aus deiner n8n-Instanz');
    expect(html).not.toContain('Prüfintervall');
  });

  it.each([
    [422, 'Für diese Kategorie ist keine Prüfung verfügbar.', 'Für diese Kategorie ist keine Prüfung verfügbar.'],
    [409, 'Conflict', 'Für diesen Dienst ist bereits eine Prüfung eingerichtet.'],
    [503, 'Service Unavailable', 'Der Server konnte die Änderung nicht durchführen.'],
  ] as const)('renders an understandable API error for HTTP %s', async (status, message, expected) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message }, { status })));
    const result: unknown = await createServiceProbe('test-instance', { serviceKey: service.key, intervalMinutes: 60 }).catch(error => error);
    expect(result).toBeInstanceOf(ApiError);
    if (!(result instanceof ApiError)) throw new Error('Expected the probe request to fail');
    const html = renderToStaticMarkup(createElement(ServiceProbeError, { error: result }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(expected);
  });
});
