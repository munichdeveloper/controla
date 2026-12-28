// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowCopyPlan } from '@/lib/types';
import { WorkflowCopyDialog } from './WorkflowCopyDialog';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: () => ({ isFeatureEnabled: () => true }) }));

const ALL = ['CREATE', 'CREATE_AS_NEW', 'UPDATE', 'CREATE_ARCHIVED', 'SKIP'];

const proposal: WorkflowCopyPlan = {
  workflows: [
    { sourceId: 'wf-a', name: 'Rechnungen', active: true, action: 'CREATE', reason: 'SELECTED', note: null, allowedActions: ALL },
    { sourceId: 'wf-b', name: 'Mahnungen', active: true, action: 'CREATE', reason: 'SELECTED', note: null, allowedActions: ['CREATE'] },
  ],
  credentials: [{
    sourceId: 'c1', name: 'Postfach', type: 'imap', action: 'PLACEHOLDER', targetId: null,
    allowedActions: ['PLACEHOLDER', 'MAP', 'EXISTS'], mapCandidates: [{ id: 'c9', name: 'Ziel-Postfach' }],
  }],
  warnings: [],
};

let planResponse: () => Response;
let root: Root;
let container: HTMLElement;
const fetchMock = vi.fn(async (url: string, _init?: RequestInit): Promise<Response> => {
  if (url.endsWith('/preflight')) {
    return Response.json({
      ok: true, checks: [],
      source: { instanceId: 'inst_a', name: 'Quelle', version: '1' },
      target: { instanceId: 'inst_b', name: 'Ziel', version: '1', workflowCount: 0 },
    });
  }
  if (url.endsWith('/plan')) return planResponse();
  if (url.endsWith('/workflow-copies')) return Response.json({ id: 'run-1', status: 'RUNNING' }, { status: 202 });
  if (url.includes('/instances')) {
    return Response.json([{ id: 'inst_b', name: 'Ziel', baseUrl: '', status: 'online', version: '1', lastSeenAt: '' }]);
  }
  return new Promise<Response>(() => {});
});

const flush = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
const button = (text: string) => [...container.querySelectorAll('button')].find(item => item.textContent === text);
const select = (name: string) => container.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`);

async function click(element: Element | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); });
  await flush();
}

async function choose(name: string, value: string) {
  const element = select(name)!;
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

const posts = (suffix: string) => fetchMock.mock.calls.filter(([url]) => url.endsWith(suffix)).map(([, init]) => ({
  body: JSON.parse(String(init?.body)),
  key: (init?.headers as Record<string, string>)['Idempotency-Key'],
}));

async function openPlan(plan: WorkflowCopyPlan = proposal) {
  planResponse = () => Response.json(plan);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(WorkflowCopyDialog, { sourceInstanceId: 'inst_a', workflowIds: ['wf-a', 'wf-b'], onClose: vi.fn() })));
  });
  await flush();
  await click(container.querySelector('input[type="radio"]'));
  await click(button('Probelauf starten'));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  HTMLDialogElement.prototype.showModal = vi.fn();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('workflow copy overrides', () => {
  it('offers dropdowns with all texts only for several allowed actions', async () => {
    await openPlan();
    expect([...select('Aktion für Rechnungen')!.options].map(option => option.text)).toEqual(
      ['Anlegen', 'Als Kopie anlegen', 'Überschreiben', 'Anlegen und archivieren', 'Überspringen']);
    expect([...select('Aktion für Postfach')!.options].map(option => option.text)).toEqual(
      ['Platzhalter anlegen', 'Vorhandene zuordnen', 'Vorhanden']);
    expect(select('Aktion für Mahnungen')).toBeNull();
    expect(container.textContent).toContain('Wird angelegt');
    expect(button('Plan neu berechnen')).toBeUndefined();
  });

  it('shows no dropdowns without allowedActions', async () => {
    await openPlan({
      ...proposal,
      workflows: proposal.workflows.map(({ allowedActions: _actions, ...row }) => row),
      credentials: proposal.credentials.map(({ allowedActions: _actions, ...row }) => ({ ...row, action: 'MAP' })),
    });
    expect(container.querySelectorAll('select')).toHaveLength(0);
    await click(button('Kopieren'));
    expect(posts('/workflow-copies')[0].body).not.toHaveProperty('overrides');
  });

  it('locks copying until recalculated and sends the overrides with a new key', async () => {
    await openPlan();
    await click(button('Kopieren'));
    await choose('Aktion für Rechnungen', 'SKIP');
    expect(container.querySelectorAll('[data-changed]')).toHaveLength(1);
    expect(button('Kopieren')!.disabled).toBe(true);
    expect(container.textContent).toContain('Berechne zuerst den Plan neu');

    planResponse = () => Response.json({
      ...proposal,
      workflows: [{ ...proposal.workflows[0], action: 'SKIP' }, proposal.workflows[1]],
      warnings: [{ code: 'DEPENDENCY_SKIPPED', message: 'Abhängigkeit übersprungen' }],
    });
    await click(button('Plan neu berechnen'));
    const overrides = { workflows: [{ sourceId: 'wf-a', action: 'SKIP' }], credentials: [] };
    expect(posts('/plan')[1].body.overrides).toEqual(overrides);
    expect(container.textContent).toContain('Abhängigkeit übersprungen');
    expect(button('Kopieren')!.disabled).toBe(false);

    await click(button('Kopieren'));
    const [first, second] = posts('/workflow-copies');
    expect(first.body).not.toHaveProperty('overrides');
    expect(second.body.overrides).toEqual(overrides);
    expect(second.key).toBeTruthy();
    expect(second.key).not.toBe(first.key);

    // Going back to the proposal withdraws the override.
    await choose('Aktion für Rechnungen', 'CREATE');
    expect(select('Aktion für Rechnungen')!.value).toBe('CREATE');
    expect(container.querySelectorAll('[data-changed]')).toHaveLength(0);
    planResponse = () => Response.json(proposal);
    await click(button('Plan neu berechnen'));
    expect(posts('/plan')[2].body).not.toHaveProperty('overrides');
  });

  it('maps a credential to a candidate', async () => {
    await openPlan();
    await choose('Aktion für Postfach', 'MAP');
    expect(button('Plan neu berechnen')!.disabled).toBe(true);
    await choose('Zuordnung für Postfach', 'c9');
    await click(button('Plan neu berechnen'));
    expect(posts('/plan')[1].body.overrides).toEqual({
      workflows: [], credentials: [{ sourceId: 'c1', action: 'MAP', targetId: 'c9' }],
    });
  });

  it('drops overrides of credentials the recalculated plan no longer lists', async () => {
    await openPlan();
    await choose('Aktion für Postfach', 'EXISTS');
    await choose('Aktion für Rechnungen', 'SKIP');
    planResponse = () => Response.json({ ...proposal, credentials: [] });
    await click(button('Plan neu berechnen'));
    await click(button('Kopieren'));
    expect(posts('/workflow-copies')[0].body.overrides.credentials).toEqual([]);
  });

  it('shows INVALID_OVERRIDE and keeps the selection editable', async () => {
    await openPlan();
    await choose('Aktion für Rechnungen', 'UPDATE');
    planResponse = () => Response.json({ code: 'INVALID_OVERRIDE', message: 'Überschreiben ist nicht möglich.' }, { status: 400 });
    await click(button('Plan neu berechnen'));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain('Überschreiben ist nicht möglich.');
    expect(select('Aktion für Rechnungen')!.value).toBe('UPDATE');
    expect(button('Kopieren')!.disabled).toBe(true);
    await choose('Aktion für Rechnungen', 'CREATE');
    expect(container.textContent).not.toContain('Überschreiben ist nicht möglich.');
    expect(button('Kopieren')!.disabled).toBe(false);
  });
});
