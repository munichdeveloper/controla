import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ModelShutdownFinding, ModelShutdownOverview as Overview } from '@/lib/types';
import AiModelsPage from '@/app/ai-models/page';
import {
  filterByInstance, instanceOptions, ModelShutdownContent, ModelShutdownOverview, summarize,
} from './ModelShutdownOverview';

const license = vi.hoisted(() => ({ enabled: true, loading: false }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({
    loading: license.loading,
    isFeatureEnabled: (key: string) => key === 'alert.model_shutdown' && license.enabled,
  }),
}));

function finding(o: Partial<ModelShutdownFinding> = {}): ModelShutdownFinding {
  return {
    instanceId: 'inst-a', instanceName: 'Alpha', workflowId: 'wf1', workflowName: 'Workflow A', workflowActive: true,
    nodeName: 'Chat', provider: 'OpenAI', model: 'model-a', level: 'CERTAIN', reason: null, shutdownDate: '2027-01-10',
    daysUntilShutdown: 20, effect: null, replacements: ['model-b'], hints: null, ...o,
  };
}

function overview(findings: ModelShutdownFinding[], o: Partial<Overview> = {}): Overview {
  return { generatedAt: '2026-12-22T11:55:00Z', findings, unreadable: [], ...o };
}

const content = (data: Overview, initialInstance = '') =>
  renderToStaticMarkup(createElement(ModelShutdownContent, { data, initialInstance }));

function page(data?: Overview, error?: Error) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  if (data) qc.setQueryData(['modelShutdowns'], data);
  if (error) {
    qc.setQueryDefaults(['modelShutdowns'], { retryOnMount: false });
    qc.getQueryCache().build(qc, { queryKey: ['modelShutdowns'] })
      .setState({ status: 'error', error, errorUpdateCount: 1, errorUpdatedAt: Date.now(), fetchStatus: 'idle' });
  }
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(AiModelsPage)));
}

describe('license gating', () => {
  it('renders the overview with the feature key', () => {
    license.enabled = true; license.loading = false;
    const html = page(overview([finding()]));
    expect(html).toContain('KI-Modelle');
    expect(html).toContain('Workflow A');
  });

  it('shows nothing of the overview without the feature key', () => {
    license.enabled = false; license.loading = false;
    const html = page(overview([finding()]));
    expect(html).not.toContain('Workflow A');
    expect(html).not.toContain('model-shutdown');
    expect(html).toContain('nicht verfügbar');
    license.enabled = true;
  });

  it('shows nothing while the license loads', () => {
    license.loading = true;
    const html = page(overview([finding()]));
    expect(html).not.toContain('Workflow A');
    expect(html).not.toContain('nicht verfügbar');
    license.loading = false;
  });
});

describe('summary', () => {
  it('counts workflows and instances and finds the next shutdown date', () => {
    const s = summarize([
      finding(),
      finding({ workflowId: 'wf2', shutdownDate: '2027-01-05', daysUntilShutdown: 15 }),
      finding({ instanceId: 'inst-b', instanceName: 'Beta', workflowId: 'wf1', shutdownDate: '2026-11-01', daysUntilShutdown: -51 }),
      finding({ instanceId: 'inst-b', instanceName: 'Beta', workflowId: 'wf9', effect: 'rerouted', shutdownDate: '2026-12-30', daysUntilShutdown: 8 }),
    ]);
    expect(s).toEqual({ workflows: 3, instances: 2, reroutedWorkflows: 1, nextShutdown: '2027-01-05' });
  });

  it('renders counts and next date at the top', () => {
    const html = content(overview([finding(), finding({ instanceId: 'inst-b', instanceName: 'Beta', workflowId: 'wf2', shutdownDate: '2027-01-05', daysUntilShutdown: 15 })]));
    expect(html).toContain('Workflows betroffen');
    expect(html).toContain('Instanzen betroffen');
    expect(html).toContain('05.01.2027');
    expect(html).toContain('Geprüft:');
  });
});

describe('table', () => {
  it('shows instance link, workflow, node, model, deadline, replacement and stage', () => {
    const html = content(overview([finding({ instanceId: 'a/b', instanceName: 'Alpha' })]));
    expect(html).toContain('href="/instances/a%2Fb"');
    expect(html).toContain('>Alpha<');
    for (const text of ['Workflow A', 'Chat', 'model-a', 'OpenAI', '10.01.2027', 'noch 20 Tage', 'model-b', 'Sicher']) {
      expect(html).toContain(text);
    }
  });

  it('sorts like the instance tab', () => {
    const html = content(overview([
      finding({ workflowName: 'none', shutdownDate: null, daysUntilShutdown: null, level: 'LIKELY' }),
      finding({ workflowName: 'check', shutdownDate: null, daysUntilShutdown: null, level: 'CHECK' }),
      finding({ workflowName: 'late', shutdownDate: '2027-06-01', daysUntilShutdown: 160 }),
      finding({ workflowName: 'gone', shutdownDate: '2026-11-01', daysUntilShutdown: -51 }),
      finding({ workflowName: 'soon' }),
    ]));
    const order = ['gone', 'soon', 'late', 'check', 'none'].map(n => html.indexOf(`>${n}<`));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('never presents CHECK as harmless and lists possible models', () => {
    const html = content(overview([finding({
      level: 'CHECK', model: null, shutdownDate: null, daysUntilShutdown: null, replacements: null,
      hints: [{ provider: 'OpenAI', model: 'model-x', shutdownDate: '2027-02-01', daysUntilShutdown: 41, effect: null }],
    })]));
    expect(html).toContain('⚠ Bitte prüfen');
    expect(html).toContain('nicht unbedenklich');
    expect(html).toContain('Kein Termin bekannt – nicht als unbedenklich zu werten');
    expect(html).toContain('Modell unbekannt');
    expect(html).toContain('model-x');
    expect(html).toContain('01.02.2027');
  });

  it('marks urgency with text, not colour alone', () => {
    const html = content(overview([finding({ shutdownDate: '2026-11-01', daysUntilShutdown: -51 })]));
    expect(html).toContain('⚠ Bereits abgeschaltet seit 51 Tagen');
  });

  it('does not show rerouted models as shut down', () => {
    const html = content(overview([finding({ effect: 'rerouted', replacements: ['model-z'] })]));
    expect(html).toContain('Wird am 10.01.2027 umgeleitet auf model-z');
    expect(html).not.toContain('Bereits abgeschaltet');
  });
});

describe('instance filter', () => {
  const findings = [
    finding({ workflowName: 'wf-alpha' }),
    finding({ instanceId: 'inst-b', instanceName: 'Beta', workflowName: 'wf-beta' }),
  ];

  it('filters findings and offers each instance once', () => {
    expect(filterByInstance(findings, '').length).toBe(2);
    expect(filterByInstance(findings, 'inst-b').map(f => f.workflowName)).toEqual(['wf-beta']);
    expect(instanceOptions([...findings, finding()])).toEqual([{ id: 'inst-a', name: 'Alpha' }, { id: 'inst-b', name: 'Beta' }]);
  });

  it('renders the selected instance only', () => {
    const html = content(overview(findings), 'inst-b');
    expect(html).toContain('wf-beta');
    expect(html).not.toContain('wf-alpha');
    expect(html).toContain('Alle Instanzen');
    expect(content(overview(findings))).toContain('wf-alpha');
  });
});

describe('empty state', () => {
  it('says so clearly and names the check time', () => {
    const html = content(overview([]));
    expect(html).toContain('keine KI-Modelle mit bekannter Abschaltung gefunden');
    expect(html).toContain('Geprüft:');
    expect(html).not.toContain('<table');
  });
});

describe('unreadable instances', () => {
  const unreadable = [
    { instanceId: 'o', instanceName: 'Offline-Box', reason: 'OFFLINE' as const },
    { instanceId: 'u', instanceName: 'Kaputt-Box', reason: 'UNREADABLE' as const },
  ];

  it('names them and never reports them as fine', () => {
    const html = content(overview([], { unreadable }));
    expect(html).toContain('2 Instanzen konnten nicht geprüft werden');
    expect(html).toContain('Offline-Box');
    expect(html).toContain('Nicht erreichbar');
    expect(html).toContain('Kaputt-Box');
    expect(html).toContain('Workflows nicht lesbar');
    expect(html).toContain('nicht unbedenklich');
    expect(html).toContain('Auf den lesbaren Instanzen');
    expect(html).toContain('role="alert"');
  });

  it('also shows them next to findings', () => {
    const html = content(overview([finding()], { unreadable }));
    expect(html).toContain('Offline-Box');
    expect(html).toContain('Workflow A');
  });
});

describe('error', () => {
  it('shows the failure with a retry button and no empty-state text', () => {
    license.enabled = true;
    const html = page(undefined, new Error('Server nicht erreichbar'));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Die KI-Modelle konnten nicht geladen werden: Server nicht erreichbar');
    expect(html).toContain('Erneut versuchen');
    expect(html).not.toContain('keine KI-Modelle');
  });

  it('is exported for direct use', () => {
    expect(ModelShutdownOverview).toBeTypeOf('function');
  });
});
