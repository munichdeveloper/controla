import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelShutdownFinding, ModelShutdowns } from '@/lib/api';
import { getModelShutdowns } from '@/lib/api';
import { FEATURES } from '@/lib/license/features';
import { NO_FILTER, ModelShutdownsPage, ModelShutdownsView, filterFindings } from './ModelShutdowns';
import type { ModelShutdownFilter } from './ModelShutdowns';

const license = vi.hoisted(() => ({ enabled: true, loading: false }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({
    loading: license.loading,
    isFeatureEnabled: (key: string) => key === 'alert.model_shutdown' && license.enabled,
  }),
}));

function finding(o: Partial<ModelShutdownFinding> = {}): ModelShutdownFinding {
  return {
    instanceId: 'i1', instanceName: 'Produktiv', workflowId: 'wf1', workflowName: 'Workflow A', workflowActive: true,
    nodeName: 'Chat', provider: 'OpenAI', model: 'model-a', level: 'CERTAIN', reason: null,
    shutdownDate: '2027-01-10', daysUntilShutdown: 20, effect: null, replacements: ['model-b'], hints: null, ...o,
  };
}

function data(findings: ModelShutdownFinding[], unreadable: ModelShutdowns['unreadable'] = []): ModelShutdowns {
  return { generatedAt: '2026-12-22T11:55:00Z', findings, unreadable };
}

function view(d: ModelShutdowns | null, filter: ModelShutdownFilter = NO_FILTER, extra: { error?: Error; loading?: boolean } = {}) {
  return renderToStaticMarkup(createElement(ModelShutdownsView, { data: d, filter, onFilterChange: () => {}, ...extra }));
}

beforeEach(() => { license.enabled = true; license.loading = false; });
afterEach(() => vi.unstubAllGlobals());

describe('ModelShutdownsView', () => {
  it('shows instance link, workflow, node, model, deadline, replacement and level per finding', () => {
    const html = view(data([finding({ workflowActive: false })]));
    expect(html).toContain('href="/instances/i1"');
    expect(html).toContain('Produktiv');
    expect(html).toContain('Workflow A');
    expect(html).toContain('inaktiv');
    expect(html).toContain('Chat');
    expect(html).toContain('model-a');
    expect(html).toContain('10.01.2027');
    expect(html).toContain('noch 20 Tage');
    expect(html).toContain('model-b');
    expect(html).toContain('Sicher');
    expect(html).toContain('1 Workflow betroffen');
  });

  it('uses the shared texts for rerouted models and sorts them last', () => {
    const html = view(data([
      finding({ workflowName: 'Umgeleitet', effect: 'rerouted', shutdownDate: '2026-12-01', daysUntilShutdown: -21, replacements: ['gemini-3-pro'] }),
      finding({ workflowName: 'Abgeschaltet', shutdownDate: '2027-03-01', daysUntilShutdown: 70 }),
    ]));
    expect(html).toContain('Umgeleitet auf gemini-3-pro seit 01.12.2026');
    expect(html).toContain('1 Workflow umgeleitet');
    expect(html.indexOf('Abgeschaltet')).toBeLessThan(html.indexOf('Umgeleitet</span>'));
  });

  it('handles empty model and date and shows hints', () => {
    const html = view(data([finding({
      model: '', shutdownDate: null, daysUntilShutdown: null, level: 'CHECK', replacements: null,
      hints: [{ provider: 'OpenAI', model: 'model-x', shutdownDate: '2027-02-01', daysUntilShutdown: 40, effect: 'shutdown' }],
    })]));
    expect(html).toContain('Modell unbekannt');
    expect(html).toContain('nicht als unbedenklich');
    expect(html).toContain('⚠ Bitte prüfen');
    expect(html).toContain('Kein Ersatz genannt');
    expect(html).toContain('Möglich: OpenAI model-x (abgeschaltet am 01.02.2027)');
  });

  it('separates offline from unreadable instances and does not claim all is fine', () => {
    const html = view(data([], [
      { instanceId: 'i2', instanceName: 'Offline-Box', reason: 'OFFLINE' },
      { instanceId: 'i3', instanceName: 'Kaputt-Box', reason: 'UNREADABLE' },
    ]));
    expect(html).toContain('Nicht erreichbar');
    expect(html).toContain('Nicht lesbar');
    expect(html.indexOf('Offline-Box')).toBeLessThan(html.indexOf('Nicht lesbar'));
    expect(html).toContain('href="/instances/i3"');
    expect(html).toContain('wurden nicht geprüft');
    expect(html).not.toContain('Es wurden keine KI-Modelle');
  });

  it('shows only the matching notice when one kind is present', () => {
    const html = view(data([finding()], [{ instanceId: 'i2', instanceName: 'Offline-Box', reason: 'OFFLINE' }]));
    expect(html).toContain('Nicht erreichbar');
    expect(html).not.toContain('Nicht lesbar');
  });

  it('shows the empty state without unreadable instances', () => {
    const html = view(data([]));
    expect(html).toContain('Es wurden keine KI-Modelle mit bekannter Abschaltung gefunden.');
    expect(html).not.toContain('Nicht erreichbar');
  });

  it('shows a no-match text when filters hide everything', () => {
    const html = view(data([finding({ workflowActive: false })]), { instanceId: '', hideInactive: true });
    expect(html).toContain('Keine Funde für die gewählten Filter.');
    expect(html).not.toContain('Es wurden keine KI-Modelle');
    expect(html).toContain('checked=""');
  });

  it('offers all instances in the filter, including unreadable ones, and preselects the choice', () => {
    const html = view(
      data([finding()], [{ instanceId: 'i2', instanceName: 'Offline-Box', reason: 'OFFLINE' }]),
      { instanceId: 'i1', hideInactive: false },
    );
    expect(html).toContain('<option value="i1" selected="">Produktiv</option>');
    expect(html).toContain('<option value="i2">Offline-Box</option>');
  });

  it('shows loading and error states', () => {
    expect(view(null, NO_FILTER, { loading: true })).toContain('KI-Modelle werden eingelesen');
    const html = view(null, NO_FILTER, { error: new Error('boom') });
    expect(html).toContain('role="alert"');
    expect(html).toContain('Die KI-Modelle konnten nicht geladen werden: boom');
    expect(html).not.toContain('keine KI-Modelle');
  });
});

describe('filterFindings', () => {
  const all = [
    finding({ instanceId: 'i1', workflowId: 'a' }),
    finding({ instanceId: 'i1', workflowId: 'b', workflowActive: false }),
    finding({ instanceId: 'i2', instanceName: 'Test', workflowId: 'c' }),
    finding({ instanceId: 'i2', instanceName: 'Test', workflowId: 'd', workflowActive: false }),
  ];
  it('returns everything without filter', () => {
    expect(filterFindings(all, NO_FILTER)).toHaveLength(4);
  });
  it('filters by instance', () => {
    expect(filterFindings(all, { instanceId: 'i2', hideInactive: false }).map(f => f.workflowId)).toEqual(['c', 'd']);
  });
  it('hides inactive workflows', () => {
    expect(filterFindings(all, { instanceId: '', hideInactive: true }).map(f => f.workflowId)).toEqual(['a', 'c']);
  });
  it('combines both filters', () => {
    expect(filterFindings(all, { instanceId: 'i1', hideInactive: true }).map(f => f.workflowId)).toEqual(['a']);
  });
});

describe('ModelShutdownsPage feature gate', () => {
  function page() {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(ModelShutdownsPage)));
    return { html, qc };
  }

  it('shows a hint instead of an error and creates no query without the key', () => {
    license.enabled = false;
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { html, qc } = page();
    expect(html).toContain('steht in dieser Edition nicht zur Verfügung');
    expect(html).not.toContain('konnten nicht geladen werden');
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the loading state while the license loads, without queries', () => {
    license.loading = true;
    const { html, qc } = page();
    expect(html).toContain('Lädt');
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
  });

  it('registers the query with the key', () => {
    const { qc } = page();
    expect(qc.getQueryCache().getAll().map(q => q.queryKey)).toEqual([['modelShutdowns']]);
  });
});

describe('getModelShutdowns', () => {
  it('uses the premium endpoint', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(data([]))));
    vi.stubGlobal('fetch', fetch);
    await getModelShutdowns();
    expect(String(fetch.mock.calls[0][0])).toMatch(/\/api\/premium\/model-shutdowns$/);
  });

  it('knows the feature key', () => {
    expect(FEATURES.ALERT_MODEL_SHUTDOWN).toBe('alert.model_shutdown');
  });
});
