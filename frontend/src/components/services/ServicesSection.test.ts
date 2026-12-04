import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceCatalog, ServiceCatalogEntry, ServiceCategory, ServiceProbe } from '@/lib/api';
import { ServicesSection } from './ServicesSection';

vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ isFeatureEnabled: () => false }),
}));

const queryKey = ['instanceServices', 'test-instance'];

function service(overrides: Partial<ServiceCatalogEntry> = {}): ServiceCatalogEntry {
  return {
    key: 'test-service', category: 'EMAIL', label: 'Mailversand', host: 'mail.example.com',
    credentialType: 'smtp', credentialId: null, credentialName: 'Testzugang',
    dynamicTargets: false, usedBy: [], probe: null, ...overrides,
  };
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity } } });
}

function renderClient(queryClient: QueryClient) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient },
    createElement(ServicesSection, { instanceId: 'test-instance' })));
}

function renderCatalog(services: ServiceCatalogEntry[]) {
  const queryClient = client();
  queryClient.setQueryData<ServiceCatalog>(queryKey, {
    instanceId: 'test-instance', scannedAt: '2026-11-14T11:55:00Z', workflowCount: 3, services,
  });
  return renderClient(queryClient);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('service catalog grouping and usage', () => {
  it('groups interleaved services under the German category names and skips empty groups', () => {
    const html = renderCatalog([
      service({ key: 'http', category: 'HTTP', label: 'Bestell-API' }),
      service({ key: 'mail-a', label: 'Transaktionsmails' }),
      service({ key: 'db', category: 'DATABASE', label: 'Kundendatenbank' }),
      service({ key: 'mail-b', label: 'Benachrichtigungen' }),
    ]);
    const groups = [...html.matchAll(/<section aria-label="([^"]+)">([\s\S]*?)<\/section>/g)];
    expect(groups.map(group => group[1])).toEqual(['E-Mail', 'Datenbanken', 'HTTP-APIs']);
    expect(groups[0][2]).toContain('Transaktionsmails');
    expect(groups[0][2]).toContain('Benachrichtigungen');
    expect(groups[0][2]).not.toContain('Kundendatenbank');
    expect(groups[1][2]).toContain('Kundendatenbank');
    expect(groups[2][2]).toContain('Bestell-API');
  });

  it.each<[ServiceCategory, string]>([
    ['GOOGLE', 'Google'], ['MESSAGING', 'Messaging'], ['AI', 'KI'],
    ['PAYMENT', 'Zahlungen'], ['SAAS', 'SaaS'], ['OTHER', 'Sonstige'],
  ])('labels category %s as %s', (category, label) => {
    expect(renderCatalog([service({ category })])).toContain(`aria-label="${label}"`);
  });

  it('shows host, dynamic addresses, active counts and collapsible workflow/node names', () => {
    const html = renderCatalog([service({ dynamicTargets: true, usedBy: [
      { workflowId: 'first', workflowName: 'Bestellungen', workflowActive: true, nodeNames: ['E-Mail senden', 'Bestätigung'] },
      { workflowId: 'second', workflowName: 'Erinnerungen', workflowActive: false, nodeNames: ['Erinnerung senden'] },
      { workflowId: 'third', workflowName: 'Rechnungen', workflowActive: true, nodeNames: ['Beleg senden'] },
    ] })]);
    expect(html).toContain('mail.example.com');
    expect(html).toContain('dynamische Adressen');
    expect(html).toContain('<summary class="cursor-pointer hover:text-foreground">genutzt von 3 Workflows, davon 2 aktiv</summary>');
    expect(html).toContain('<details>');
    expect(html).not.toContain('<details open');
    for (const text of ['Bestellungen', 'Erinnerungen', 'Rechnungen', 'Nodes: E-Mail senden, Bestätigung', 'Nodes: Erinnerung senden']) {
      expect(html).toContain(text);
    }
  });

  it('omits optional host and dynamic-address hint when absent', () => {
    const html = renderCatalog([service({ host: null })]);
    expect(html).not.toContain('mail.example.com');
    expect(html).not.toContain('dynamische Adressen');
  });
});

describe('service probe status', () => {
  it.each<[ServiceProbe['state'], string, string]>([
    ['OK', 'OK', 'text-primary'],
    ['FAILING', 'Fehler', 'text-danger'],
    ['STALE', 'Keine Rückmeldung', 'text-warning'],
    ['PENDING', 'Wird eingerichtet', 'text-muted'],
  ])('renders %s with its label, color and relative last-check time', (state, label, color) => {
    const html = renderCatalog([service({ probe: { state, lastCheckedAt: '2026-11-14T11:55:00Z', message: null } })]);
    expect(html).toMatch(new RegExp(`<span class="[^"]*${color}[^"]*">${label}</span>`));
    expect(html).toContain('zuletzt geprüft:');
    expect(html).toContain('vor 5 Minuten');
    expect(html).not.toContain('Nicht überwacht');
  });

  it('shows a neutral unmonitored state when no probe exists', () => {
    const html = renderCatalog([service()]);
    expect(html).toContain('<span class="text-sm text-muted">Nicht überwacht</span>');
    expect(html).not.toContain('zuletzt geprüft:');
  });

  it('displays the failing probe message', () => {
    const html = renderCatalog([service({ probe: {
      state: 'FAILING', lastCheckedAt: '2026-11-14T11:55:00Z', message: 'Dienst antwortet nicht.',
    } })]);
    expect(html).toContain('Dienst antwortet nicht.');
  });

  it('handles a pending probe that has never been checked', () => {
    const html = renderCatalog([service({ probe: { state: 'PENDING', lastCheckedAt: null, message: null } })]);
    expect(html).toContain('Wird eingerichtet');
    expect(html).toContain('zuletzt geprüft: <span title="Nie">Nie</span>');
  });
});

describe('catalog request states', () => {
  it('shows scan metadata and a refresh button', () => {
    const html = renderCatalog([]);
    expect(html).toContain('Zuletzt eingelesen:');
    expect(html).toContain('vor 5 Minuten');
    expect(html).toContain('3 Workflows gelesen');
    expect(html).toContain('Neu einlesen');
    expect(html).not.toContain('disabled=');
  });

  it('explains an empty catalog', () => {
    expect(renderCatalog([])).toContain('In den Workflows dieser Instanz wurden keine externen Dienste gefunden.');
  });

  it('shows loading feedback and disables refresh during the initial request', () => {
    const html = renderClient(client());
    expect(html).toContain('Dienste werden eingelesen…');
    expect(html).toMatch(/<button[^>]*disabled=""/);
    expect(html).not.toContain('wurden keine externen Dienste gefunden');
  });

  it('renders the server error without treating it as an empty catalog', () => {
    const queryClient = client();
    queryClient.getQueryCache().build(queryClient, { queryKey }).setState({
      status: 'error', error: new Error('n8n ist nicht erreichbar.'), fetchStatus: 'idle',
    });
    const html = renderClient(queryClient);
    expect(html).toContain('role="alert"');
    expect(html).toContain('n8n ist nicht erreichbar.');
    expect(html).not.toContain('wurden keine externen Dienste gefunden');
    expect(html).toContain('Neu einlesen');
  });
});
