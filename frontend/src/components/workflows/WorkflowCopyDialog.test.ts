import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, planWorkflowCopy, preflightWorkflowCopy } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { featureEnabled } from '@/lib/license/entitlements';
import { FEATURES } from '@/lib/license/features';
import type { InstanceSummary, WorkflowCopyPlan, WorkflowCopyPreflight } from '@/lib/types';
import {
  NotAllowedNotice, PlanView, PreflightStep, TargetList, WorkflowCopyAction, WorkflowCopyDialog, WorkflowCopyError, copyTargets,
  groupPreflightChecks,
} from './WorkflowCopyDialog';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));

function features(enabled: boolean) {
  const license = { edition: 'Hosted Ops', maxInstances: 3, features: { [FEATURES.WORKFLOW_COPY]: enabled } as Record<string, boolean> };
  vi.mocked(useLicense).mockReturnValue({
    license, loading: false, error: false, isPremium: enabled, showLockedFeatures: false, maxInstances: 3,
    isFeatureEnabled: key => featureEnabled(license, key),
  });
}

function instance(id: string, name: string, version: string, archivedAt: string | null = null): InstanceSummary {
  return { id, name, baseUrl: `https://${id}.example.com`, status: 'online', version, lastSeenAt: '', archivedAt };
}

const preflight: WorkflowCopyPreflight = {
  ok: true,
  source: { instanceId: 'inst_a', name: 'Quelle', version: '3.7.2' },
  target: { instanceId: 'inst_b', name: 'Ziel', version: '3.7.2', workflowCount: 4 },
  checks: [
    { key: 'version_match', status: 'OK', message: 'Versionen passen' },
    { key: 'community_packages', status: 'WARN', message: 'Pakete fehlen' },
  ],
};

const plan: WorkflowCopyPlan = {
  workflows: [{ sourceId: 'wf-a', name: 'Rechnungen', active: true, action: 'CREATE', reason: 'SELECTED', note: 'Name vorhanden' }],
  credentials: [{ sourceId: 'c1', name: 'Postfach', type: 'imap', action: 'PLACEHOLDER', targetId: null }],
  communityPackages: [{ name: 'n8n-nodes-beispiel', sourceVersion: '1.2.3', targetVersion: null, action: 'INSTALL' }],
  tags: [{ name: 'Produktion', action: 'CREATE' }],
  folders: [{ path: 'Kunden/Rechnungen', action: 'EXISTS' }],
  warnings: [{ code: 'NAME_EXISTS_ON_TARGET', message: 'Name existiert auf dem Ziel', workflowId: 'wf-a' }],
};

function renderAction(workflowIds: string[]) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(WorkflowCopyAction, { sourceInstanceId: 'inst_a', workflowIds })));
}

function renderStep(value: WorkflowCopyPreflight) {
  return renderToStaticMarkup(createElement(PreflightStep, {
    preflight: value, includeDependencies: true, pending: false, onIncludeDependencies: vi.fn(), onPlan: vi.fn(),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  features(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('workflow copy feature gate', () => {
  it('renders no button and calls no endpoint without the key', () => {
    features(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(renderAction(['wf-a', 'wf-b'])).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the button with the selection count when the key is active', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(renderAction(['wf-a', 'wf-b'])).toContain('In andere Instanz kopieren (2)');
    expect(renderAction([])).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('target selection', () => {
  it('excludes the source and archived instances', () => {
    const all = [
      instance('inst_a', 'Quelle', '3.7.2'),
      instance('inst_b', 'Ziel', '3.7.2'),
      instance('inst_c', 'Alt', '3.0.0', '2026-11-14T10:00:00Z'),
    ];
    const targets = copyTargets(all, 'inst_a');
    expect(targets.map(target => target.id)).toEqual(['inst_b']);
    const html = renderToStaticMarkup(createElement(TargetList, { instances: targets, selectedId: null, onSelect: vi.fn() }));
    expect(html).toContain('Ziel');
    expect(html).toContain('n8n 3.7.2');
    expect(html).not.toContain('Quelle');
    expect(html).not.toContain('Alt');
  });

  it('explains an empty target list', () => {
    expect(renderToStaticMarkup(createElement(TargetList, { instances: [], selectedId: null, onSelect: vi.fn() })))
      .toContain('keine weitere aktive Instanz');
  });

  it('loads the instances only inside the opened dialog', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(WorkflowCopyDialog, { sourceInstanceId: 'inst_a', workflowIds: ['wf-a'], onClose: vi.fn() })));
    expect(html).toContain('Kopierte Workflows sind auf dem Ziel inaktiv');
    expect(html).toContain('Werte von Zugangsdaten werden nicht übertragen');
    expect(html).not.toContain('Probelauf starten');
  });
});

describe('preflight', () => {
  it('shows an icon and text per status', () => {
    const html = renderStep({
      ...preflight, ok: false,
      checks: [...preflight.checks, { key: 'version_old', status: 'BLOCK', message: 'Ziel zu alt' }],
    });
    expect(html).toContain('aria-label="OK"');
    expect(html).toContain('Versionen passen');
    expect(html).toContain('aria-label="Warnung"');
    expect(html).toContain('Pakete fehlen');
    expect(html).toContain('aria-label="Blockiert"');
    expect(html).toContain('Ziel zu alt');
  });

  it('blocks the dry run when ok is false', () => {
    expect(renderStep({ ...preflight, ok: false })).toMatch(/<button type="button" disabled=""[^>]*>Probelauf starten/);
    expect(renderStep(preflight)).not.toMatch(/<button type="button" disabled=""/);
  });

  it('includes dependencies by default', () => {
    expect(renderStep(preflight)).toMatch(/<input type="checkbox" checked=""[^>]*\/>Abhängige Workflows mitnehmen/);
  });
});

describe('plan', () => {
  it('shows every section', () => {
    const html = renderToStaticMarkup(createElement(PlanView, { plan }));
    for (const text of [
      'Rechnungen', 'Name vorhanden', 'Ausgewählt', 'Wird angelegt', 'Postfach', 'imap',
      'Muss auf dem Ziel ausgefüllt werden', 'n8n-nodes-beispiel', '1.2.3', 'Wird installiert',
      'Produktion', 'Kunden/Rechnungen', 'Vorhanden', 'Name existiert auf dem Ziel',
    ]) expect(html).toContain(text);
    for (const heading of ['Workflows', 'Zugangsdaten', 'Community-Pakete', 'Tags', 'Ordner', 'Warnungen']) {
      expect(html).toContain(`>${heading}</h3>`);
    }
  });

  it('translates every workflow action and reason the backend sends', () => {
    const html = renderToStaticMarkup(createElement(PlanView, { plan: { ...plan, workflows: [
      { sourceId: 'wf-1', name: 'A', active: false, action: 'CREATE_ARCHIVED', reason: 'SUB_WORKFLOW', note: null },
      { sourceId: 'wf-2', name: 'B', active: false, action: 'CREATE_AS_NEW', reason: 'ERROR_WORKFLOW', note: null },
    ] } }));
    expect(html).toContain('Wird angelegt und archiviert');
    expect(html).toContain('Wird als neuer Workflow angelegt');
    expect(html).toContain('Unter-Workflow');
    expect(html).toContain('Fehler-Workflow');
    for (const code of ['CREATE_ARCHIVED', 'CREATE_AS_NEW', 'SUB_WORKFLOW', 'ERROR_WORKFLOW']) expect(html).not.toContain(code);
  });

  it('omits optional sections the backend does not deliver', () => {
    const { communityPackages: _packages, tags: _tags, folders: _folders, ...minimal } = plan;
    const html = renderToStaticMarkup(createElement(PlanView, { plan: { ...minimal, warnings: [] } }));
    expect(html).toContain('>Workflows</h3>');
    expect(html).toContain('>Zugangsdaten</h3>');
    expect(html).not.toContain('Community-Pakete');
    expect(html).not.toContain('>Tags</h3>');
    expect(html).not.toContain('>Ordner</h3>');
    expect(html).toContain('Keine Warnungen');
  });
});

describe('API and errors', () => {
  it('posts to the premium endpoints', async () => {
    const fetch = vi.fn().mockImplementation(async (url: string) =>
      Response.json(url.endsWith('/preflight') ? preflight : plan));
    vi.stubGlobal('fetch', fetch);
    await expect(preflightWorkflowCopy('inst_a', 'inst_b')).resolves.toEqual(preflight);
    await expect(planWorkflowCopy({
      sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b', workflowIds: ['wf-a'], includeDependencies: true,
    })).resolves.toEqual(plan);
    expect(fetch.mock.calls[0][0]).toBe('/api/premium/workflow-copies/preflight');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b' });
    expect(fetch.mock.calls[1][0]).toBe('/api/premium/workflow-copies/plan');
    expect(JSON.parse(fetch.mock.calls[1][1].body).includeDependencies).toBe(true);
  });

  it('shows message of an error response with code and message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ code: 'TARGET_NOT_FOUND', message: 'Die Zielinstanz existiert nicht.' }, { status: 404 })));
    const error = await preflightWorkflowCopy('inst_a', 'inst_x').catch(caught => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('TARGET_NOT_FOUND');
    const html = renderToStaticMarkup(createElement(WorkflowCopyError, { error }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Die Zielinstanz existiert nicht.');
  });

  it('shows the preflight result of a 409 PREFLIGHT_BLOCKED', async () => {
    const blocked = { ...preflight, ok: false, checks: [{ key: 'version_old', status: 'BLOCK', message: 'Ziel zu alt' }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ code: 'PREFLIGHT_BLOCKED', message: 'Vorprüfung blockiert.', preflight: blocked }, { status: 409 })));
    const error = await planWorkflowCopy({
      sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b', workflowIds: ['wf-a'], includeDependencies: false,
    }).catch(caught => caught);
    const html = renderToStaticMarkup(createElement(WorkflowCopyError, { error }));
    expect(html).toContain('Vorprüfung blockiert.');
    expect(html).toContain('Ziel zu alt');
    expect(html).toContain('aria-label="Blockiert"');
  });

  it('shows a generic text for network and server failures', () => {
    expect(renderToStaticMarkup(createElement(WorkflowCopyError, { error: new Error('boom') }))).toContain('Verbindung');
    expect(renderToStaticMarkup(createElement(WorkflowCopyError, { error: new ApiError('intern', 500) }))).not.toContain('intern');
  });
});

describe('community package usage and permissions', () => {
  const wf = (n: number) => Array.from({ length: n }, (_, i) => ({ sourceId: `wf-${i}`, name: `Flow${i}` }));
  const withPackage = (pkg: Record<string, unknown>): WorkflowCopyPlan => ({
    ...plan,
    communityPackages: [{ name: 'n8n-nodes-beispiel', sourceVersion: '2.0.1', targetVersion: null, action: 'INSTALL', ...pkg }],
  });
  const render = (value: WorkflowCopyPlan) => renderToStaticMarkup(createElement(PlanView, { plan: value }));

  it('has the column and an empty cell without workflows', () => {
    const html = render(withPackage({ workflows: [] }));
    expect(html).toContain('>Verwendet von</th>');
    expect(html).not.toContain('title=');
  });

  it('is empty when the field is missing', () => {
    const html = render(withPackage({}));
    expect(html).toContain('>Verwendet von</th>');
    expect(html).not.toContain('weitere');
  });

  it('lists two workflows', () => {
    expect(render(withPackage({ workflows: wf(2) }))).toContain('<span title="Flow0, Flow1">Flow0, Flow1</span>');
  });

  it('shortens five workflows and keeps the full list in the title', () => {
    const html = render(withPackage({ workflows: wf(5) }));
    expect(html).toContain('title="Flow0, Flow1, Flow2, Flow3, Flow4"');
    expect(html).toContain('Flow0, Flow1, Flow2 + 2 weitere');
    expect(html).not.toContain('>Flow0, Flow1, Flow2, Flow3');
  });

  it('shows readable action texts and unknown values raw', () => {
    expect(render(withPackage({ action: 'NOT_ALLOWED' }))).toContain('Installation nicht erlaubt');
    expect(render(withPackage({ action: 'UNKNOWN_PERMISSION' }))).toContain('Erlaubnis unklar');
    expect(render(withPackage({ action: 'FUTURE_ACTION' }))).toContain('FUTURE_ACTION');
  });

  it('warns before copying about affected workflows only for NOT_ALLOWED', () => {
    const html = renderToStaticMarkup(createElement(NotAllowedNotice, {
      plan: withPackage({ action: 'NOT_ALLOWED', workflows: wf(2) }),
    }));
    expect(html).toContain('Flow0, Flow1');
    expect(renderToStaticMarkup(createElement(NotAllowedNotice, { plan: withPackage({ action: 'INSTALL' }) }))).toBe('');
  });

  const copiedText = 'werden kopiert, laufen aber erst, wenn das Paket auf dem Ziel installiert ist';
  const noticeFor = (value: WorkflowCopyPlan) => renderToStaticMarkup(createElement(NotAllowedNotice, { plan: value }));
  const withActions = (actions: Record<string, string>): WorkflowCopyPlan => ({
    ...withPackage({ action: 'NOT_ALLOWED', workflows: wf(2) }),
    workflows: Object.entries(actions).map(([sourceId, action]) => ({
      sourceId, name: sourceId, active: true, action, reason: 'SELECTED', note: null,
    })),
  });

  it('names only skipped workflows when every affected workflow is SKIP', () => {
    const html = noticeFor(withActions({ 'wf-0': 'SKIP', 'wf-1': 'SKIP' }));
    expect(html).toContain('Die betroffenen Workflows werden übersprungen: Flow0, Flow1.');
    expect(html).not.toContain(copiedText);
    expect(html).toContain('Das Ziel lässt nicht von n8n geprüfte Community-Pakete nicht zu');
  });

  it('names only copied workflows when no affected workflow is SKIP', () => {
    const html = noticeFor(withActions({ 'wf-0': 'CREATE', 'wf-1': 'CREATE' }));
    expect(html).toContain(`Die betroffenen Workflows ${copiedText}: Flow0, Flow1.`);
    expect(html).not.toContain('übersprungen');
    expect(html).toContain('Das Ziel lässt nicht von n8n geprüfte Community-Pakete nicht zu');
  });

  it('splits a mixed set into skipped and copied workflows', () => {
    const html = noticeFor(withActions({ 'wf-0': 'SKIP', 'wf-1': 'CREATE' }));
    expect(html).toContain('Die betroffenen Workflows werden übersprungen: Flow0.');
    expect(html).toContain(`Die betroffenen Workflows ${copiedText}: Flow1.`);
  });

  it('treats affected workflows missing from the plan as copied', () => {
    const html = noticeFor(withActions({ 'wf-0': 'SKIP' }));
    expect(html).toContain('übersprungen: Flow0.');
    expect(html).toContain(`${copiedText}: Flow1.`);
  });
});

describe('preflight grouping by scope', () => {
  const scoped: WorkflowCopyPreflight = {
    ...preflight,
    checks: [
      { key: 'version_match', status: 'OK', message: 'Versionen passen', scope: 'BOTH' },
      { key: 'target_free', status: 'OK', message: 'Ziel frei', scope: 'TARGET' },
      { key: 'source_active', status: 'OK', message: 'Quelle aktiv', scope: 'SOURCE' },
      { key: 'target_old', status: 'BLOCK', message: 'Ziel zu alt', scope: 'TARGET' },
      { key: 'community_packages', status: 'WARN', message: 'Pakete fehlen', scope: 'BOTH' },
      { key: 'source_warn', status: 'WARN', message: 'Quelle unvollständig', scope: 'SOURCE' },
    ],
  };

  it('groups checks under source, target and comparison headings', () => {
    const html = renderStep(scoped);
    expect(html).toContain('Quelle: Quelle');
    expect(html).toContain('Ziel: Ziel');
    expect(html).toContain('Vergleich');
    const source = html.indexOf('Quelle: Quelle');
    const target = html.indexOf('Ziel: Ziel');
    const both = html.indexOf('Vergleich');
    expect(source).toBeLessThan(target);
    expect(target).toBeLessThan(both);
    expect(html.slice(source, target)).toContain('Quelle aktiv');
    expect(html.slice(target, both)).toContain('Ziel zu alt');
    expect(html.slice(both)).toContain('Versionen passen');
  });

  it('orders each group BLOCK, then WARN, then OK', () => {
    const groups = groupPreflightChecks(scoped.checks);
    expect(groups.target.map(check => check.status)).toEqual(['BLOCK', 'OK']);
    expect(groups.source.map(check => check.status)).toEqual(['WARN', 'OK']);
    expect(groups.both.map(check => check.status)).toEqual(['WARN', 'OK']);
    const html = renderStep(scoped);
    expect(html.indexOf('Quelle unvollständig')).toBeGreaterThan(html.indexOf('Quelle: Quelle'));
    expect(html.indexOf('Quelle unvollständig')).toBeLessThan(html.indexOf('Quelle aktiv'));
  });

  it('keeps the plain list without scope', () => {
    const html = renderStep(preflight);
    expect(html).not.toContain('Vergleich');
    expect(html).not.toContain('Quelle: Quelle');
    expect(html).toContain('Versionen passen');
    expect(html).toContain('Pakete fehlen');
  });

  it('puts source and target side by side and the comparison below', () => {
    const html = renderStep(scoped);
    const grid = html.indexOf('sm:grid-cols-2');
    expect(grid).toBeGreaterThan(-1);
    expect(grid).toBeLessThan(html.indexOf('Quelle: Quelle'));
    expect(html.indexOf('</div>', html.indexOf('Ziel zu alt'))).toBeLessThan(html.indexOf('Vergleich'));
  });

  it('shows "unbekannt" instead of an empty version', () => {
    const html = renderStep({ ...scoped, source: { ...scoped.source, version: null as unknown as string } });
    expect(html).toContain('(n8n unbekannt)');
    expect(html).not.toContain('(n8n )');
  });
});
