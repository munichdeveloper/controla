import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiModelFinding, AiModels } from '@/lib/api';
import { AiModelsSection, sortFindings } from './AiModelsSection';
import { ServicesSection } from './ServicesSection';

const enabled = vi.hoisted(() => ({ models: true }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ isFeatureEnabled: (key: string) => key === 'services.models' && enabled.models }),
}));

function finding(o: Partial<AiModelFinding> = {}): AiModelFinding {
  return {
    workflowId: 'wf1', workflowName: 'Workflow A', workflowActive: true, nodeName: 'Chat', nodeType: 'x',
    provider: 'OpenAI', model: 'model-a', level: 'CERTAIN', reason: null, shutdownDate: '2027-01-10',
    daysUntilShutdown: 20, effect: null, replacements: ['model-b'], observedAt: null, ...o,
  };
}

function data(findings: AiModelFinding[], extra: Partial<AiModels> = {}): AiModels {
  return {
    instanceId: 'i', scannedAt: '2026-12-22T11:55:00Z', listUpdatedAt: '2026-12-01',
    summary: { total: findings.length, workflows: new Set(findings.map(f => f.workflowId)).size, nextShutdownDate: '2027-01-10' },
    findings, ...extra,
  };
}

function render(models: AiModels | null, error?: Error, el: 'ai' | 'services' = 'ai') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  if (models) qc.setQueryData(['instanceAiModels', 'i'], models);
  if (error) {
    qc.setQueryDefaults(['instanceAiModels', 'i'], { retryOnMount: false });
    qc.getQueryCache().build(qc, { queryKey: ['instanceAiModels', 'i'] })
      .setState({ status: 'error', error, errorUpdateCount: 1, errorUpdatedAt: Date.now(), fetchStatus: 'idle' });
  }
  const node = el === 'ai'
    ? createElement(AiModelsSection, { instanceId: 'i', baseUrl: 'https://n8n.example.com/' })
    : createElement(ServicesSection, { instanceId: 'i' });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, node));
}

beforeEach(() => { enabled.models = true; });
afterEach(() => vi.restoreAllMocks());

describe('sortFindings', () => {
  it('orders shut down, dated, check without date, no date', () => {
    const sorted = sortFindings([
      finding({ workflowName: 'none', shutdownDate: null, daysUntilShutdown: null, level: 'LIKELY' }),
      finding({ workflowName: 'check', shutdownDate: null, daysUntilShutdown: null, level: 'CHECK' }),
      finding({ workflowName: 'late', shutdownDate: '2027-06-01', daysUntilShutdown: 160 }),
      finding({ workflowName: 'gone', shutdownDate: '2026-11-01', daysUntilShutdown: -51 }),
      finding({ workflowName: 'soon', shutdownDate: '2027-01-10', daysUntilShutdown: 20 }),
    ]);
    expect(sorted.map(f => f.workflowName)).toEqual(['gone', 'soon', 'late', 'check', 'none']);
  });
});

describe('rerouted findings', () => {
  const before = finding({ effect: 'rerouted', shutdownDate: '2027-01-10', daysUntilShutdown: 20, replacements: ['gemini-3-pro'] });
  const after = finding({ effect: 'rerouted', shutdownDate: '2026-12-01', daysUntilShutdown: -21, replacements: ['gemini-3-pro'] });

  it('words rerouting before and after the date with a hint and no urgency', () => {
    const b = render(data([before]));
    expect(b).toContain('Wird am 10.01.2027 umgeleitet auf gemini-3-pro');
    expect(b).toContain('Der Workflow läuft weiter');
    expect(b).not.toContain('abgeschaltet');
    const a = render(data([after]));
    expect(a).toContain('Umgeleitet auf gemini-3-pro seit 01.12.2026');
    expect(a).not.toContain('abgeschaltet');
    expect(a).not.toContain('text-danger');
    expect(a).not.toContain('⚠');
  });

  it('falls back to a generic replacement text', () => {
    const html = render(data([{ ...after, replacements: null }]));
    expect(html).toContain('Umgeleitet auf ein Ersatzmodell seit 01.12.2026');
  });

  it('sorts rerouted after shutdown and check findings', () => {
    const sorted = sortFindings([
      finding({ workflowName: 'rer', effect: 'rerouted', shutdownDate: '2026-12-01', daysUntilShutdown: -21 }),
      finding({ workflowName: 'check', shutdownDate: null, daysUntilShutdown: null, level: 'CHECK' }),
      finding({ workflowName: 'late', effect: 'shutdown', shutdownDate: '2027-06-01', daysUntilShutdown: 160 }),
    ]);
    expect(sorted.map(f => f.workflowName)).toEqual(['late', 'check', 'rer']);
  });

  it('counts only shutdown findings in the summary and names rerouted separately', () => {
    const html = render(data([
      after,
      finding({ workflowId: 'w2', effect: 'shutdown', shutdownDate: '2027-03-01', daysUntilShutdown: 70 }),
    ]));
    expect(html).toContain('1 Workflow betroffen');
    expect(html).toContain('Nächste Abschaltung: 01.03.2027');
    expect(html).toContain('1 Workflow umgeleitet');
    expect(render(data([finding()]))).not.toContain('umgeleitet');
  });

  it('treats unknown effects like shutdown', () => {
    const html = render(data([finding({ effect: 'weird', shutdownDate: '2026-11-01', daysUntilShutdown: -51 })]));
    expect(html).toContain('Bereits abgeschaltet seit 51 Tagen');
  });
});

describe('AiModelsSection', () => {
  it('shows summary, row columns, link and inactive marker', () => {
    const html = render(data([finding({ workflowActive: false })]));
    expect(html).toContain('1 Workflow betroffen');
    expect(html).toContain('Nächste Abschaltung: 10.01.2027');
    expect(html).toContain('href="https://n8n.example.com/workflow/wf1"');
    expect(html).toContain('Chat');
    expect(html).toContain('model-a');
    expect(html).toContain('noch 20 Tage');
    expect(html).toContain('model-b');
    expect(html).toContain('inaktiv');
  });

  it.each([
    ['CERTAIN', 'Sicher'], ['LIKELY', 'Wahrscheinlich'], ['CHECK', 'Bitte prüfen'], ['OBSERVED', 'Im Lauf beobachtet'],
  ] as const)('labels level %s as %s', (level, label) => {
    expect(render(data([finding({ level })]))).toContain(label);
  });

  it('never presents CHECK without date as harmless and marks urgency with text', () => {
    const html = render(data([
      finding({ level: 'CHECK', shutdownDate: null, daysUntilShutdown: null, model: null }),
      finding({ workflowId: 'w2', shutdownDate: '2026-11-01', daysUntilShutdown: -51 }),
    ]));
    expect(html).toContain('⚠ Bitte prüfen');
    expect(html).toContain('nicht als unbedenklich');
    expect(html).toContain('Bereits abgeschaltet seit 51 Tagen');
  });

  it('renders a phone card list and a desktop table, with the same values', () => {
    const html = render(data([finding({ level: 'CHECK', shutdownDate: null, daysUntilShutdown: null, model: null })]));
    const cards = html.slice(html.indexOf('<ul'), html.indexOf('</ul>'));
    expect(html).toContain('<ul class="space-y-3 md:hidden"');
    expect(html).toContain('<div class="hidden md:block overflow-x-auto border border-border rounded-lg">');
    for (const label of ['Modell', 'Termin', 'Ersatz', 'Stufe']) {
      expect(cards).toContain(`>${label}</dt>`);
    }
    expect(cards).toContain('Modell unbekannt');
    expect(cards).toContain('Kein Termin bekannt');
    expect(cards).toContain('model-b');
    expect(cards).toContain('⚠ Bitte prüfen');
  });

  it('shows the empty text with the list date', () => {
    const html = render(data([], { summary: { total: 0, workflows: 0, nextShutdownDate: null } }));
    expect(html).toContain('keine KI-Modelle');
    expect(html).toContain('Stand der Liste: 01.12.2026');
  });

  it('shows a role=alert with the error text on a load failure', () => {
    const html = render(null, new Error('boom'));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Die KI-Modelle konnten nicht geladen werden: boom');
    expect(html).not.toContain('KI-Modelle werden eingelesen');
  });

  it('shows a loading state', () => {
    expect(render(null)).toContain('KI-Modelle werden eingelesen');
  });
});

describe('ServicesSection integration', () => {
  it('keeps the Dienste block visible when the models query fails', () => {
    const html = render(null, new Error('boom'), 'services');
    expect(html).toContain('Die KI-Modelle konnten nicht geladen werden: boom');
    expect(html).toContain('<h3 class="text-lg font-semibold text-foreground">Dienste</h3>');
  });

  it('hides the models section without the feature key', () => {
    enabled.models = false;
    expect(render(null, undefined, 'services')).not.toContain('aria-label="KI-Modelle"');
  });

  it('shows the models section next to the services with the feature key', () => {
    const html = render(null, undefined, 'services');
    expect(html).toContain('aria-label="KI-Modelle"');
    expect(html).toContain('<h3 class="text-lg font-semibold text-foreground">Dienste</h3>');
  });
});
