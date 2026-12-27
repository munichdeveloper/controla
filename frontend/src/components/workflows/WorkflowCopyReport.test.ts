import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getWorkflowCopy, listWorkflowCopies, startWorkflowCopy } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { featureEnabled } from '@/lib/license/entitlements';
import { FEATURES } from '@/lib/license/features';
import type { WorkflowCopyPlanRequest, WorkflowCopyRun, WorkflowCopyRunListEntry } from '@/lib/types';
import { CopyButton, WorkflowCopyError } from './WorkflowCopyDialog';
import {
  WorkflowCopyHistory, WorkflowCopyHistoryList, WorkflowCopyReport, createCopyStarter, newIdempotencyKey,
  workflowCopyListOptions, workflowCopyRefetchInterval, workflowCopyStartOptions,
} from './WorkflowCopyReport';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));

function features(enabled: boolean) {
  const license = { edition: 'Hosted Ops', maxInstances: 3, features: { [FEATURES.WORKFLOW_COPY]: enabled } as Record<string, boolean> };
  vi.mocked(useLicense).mockReturnValue({
    license, loading: false, error: false, isPremium: enabled, showLockedFeatures: false, maxInstances: 3,
    isFeatureEnabled: key => featureEnabled(license, key),
  });
}

const request: WorkflowCopyPlanRequest = {
  sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b', workflowIds: ['wf-a'], includeDependencies: true,
};

const run: WorkflowCopyRun = {
  id: 'run-1', sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b', status: 'COMPLETED_WITH_ERRORS',
  startedBy: 'user', startedAt: '2026-12-18T10:00:00Z', finishedAt: '2026-12-18T10:01:00Z', errorMessage: null,
  items: [
    { kind: 'WORKFLOW', sourceId: 'wf-a', targetId: 'wf-x', name: 'Rechnungen', result: 'CREATED', code: null, message: null },
    { kind: 'WORKFLOW', sourceId: 'wf-b', targetId: null, name: 'Mahnungen', result: 'FAILED', code: 'TARGET_REJECTED', message: 'Ziel lehnt Knoten ab' },
    { kind: 'WORKFLOW', sourceId: 'wf-c', targetId: 'wf-y', name: 'Berichte', result: 'UPDATED', code: null, message: 'Interne Notiz' },
    { kind: 'CREDENTIAL', sourceId: 'c1', targetId: 't1', name: 'Postfach', result: 'CREATED', code: null, message: null },
    { kind: 'CREDENTIAL', sourceId: 'c2', targetId: 't2', name: 'Konto', result: 'MAPPED', code: null, message: null },
    { kind: 'TAG', sourceId: null, targetId: null, name: 'Produktion', result: 'EXISTS', code: 'TAG_EXISTS', message: 'Tag bereits vorhanden' },
  ],
};

const listEntry: WorkflowCopyRunListEntry = {
  id: 'run-1', sourceInstanceId: 'inst_a', targetInstanceId: 'inst_b', status: 'COMPLETED_WITH_ERRORS',
  startedBy: 'user', startedAt: '2026-12-18T10:00:00Z', finishedAt: '2026-12-18T10:01:00Z', errorMessage: null,
  created: 4, updated: 3, skipped: 2, failed: 1,
};

function renderHistory() {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(WorkflowCopyHistory, { sourceInstanceId: 'inst_a' })));
}

beforeEach(() => {
  vi.clearAllMocks();
  features(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('feature gate', () => {
  it('renders no section and calls no endpoint without the key', () => {
    features(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(renderHistory()).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('renders the section with the key', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));
    expect(renderHistory()).toContain('Kopien aus dieser Instanz');
  });
});

describe('start', () => {
  it('sends the Idempotency-Key and the plan request', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: 'run-1', status: 'RUNNING' }, { status: 202 }));
    vi.stubGlobal('fetch', fetch);
    await expect(startWorkflowCopy(request, 'key-1')).resolves.toEqual({ id: 'run-1', status: 'RUNNING' });
    expect(fetch.mock.calls[0][0]).toBe('/api/premium/workflow-copies');
    expect(fetch.mock.calls[0][1].method).toBe('POST');
    expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe('key-1');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(request);
  });

  it('reuses the key on a second click', async () => {
    const fetch = vi.fn().mockImplementation(async () => Response.json({ id: 'run-1', status: 'RUNNING' }));
    vi.stubGlobal('fetch', fetch);
    const generateKey = vi.fn().mockReturnValueOnce('key-a').mockReturnValueOnce('key-b');
    const click = createCopyStarter(request, { generateKey });
    await click();
    await click();
    expect(generateKey).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map(call => call[1].headers['Idempotency-Key'])).toEqual(['key-a', 'key-a']);
  });

  it('uses a new key for a new dry run', async () => {
    const start = vi.fn().mockResolvedValue({ id: 'run-1', status: 'RUNNING' });
    const generateKey = vi.fn().mockReturnValueOnce('key-a').mockReturnValueOnce('key-b');
    await createCopyStarter(request, { start, generateKey })();
    await createCopyStarter(request, { start, generateKey })();
    expect(start.mock.calls.map(call => call[1])).toEqual(['key-a', 'key-b']);
  });

  it('generates a UUID', () => {
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('locks the button while the preflight reports ok: false', () => {
    const html = (ok: boolean) => renderToStaticMarkup(createElement(CopyButton, { ok, pending: false, onCopy: vi.fn() }));
    expect(html(false)).toMatch(/<button type="button" disabled=""[^>]*>Kopieren</);
    expect(html(true)).not.toContain('disabled=""');
    expect(html(true)).toContain('>Kopieren<');
  });

  it('shows 409 RUN_IN_PROGRESS as text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ code: 'RUN_IN_PROGRESS', message: 'Für das Ziel läuft bereits ein Kopiervorgang.' }, { status: 409 })));
    const error = await startWorkflowCopy(request, 'key-1').catch(caught => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('RUN_IN_PROGRESS');
    const html = renderToStaticMarkup(createElement(WorkflowCopyError, { error }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Für das Ziel läuft bereits ein Kopiervorgang.');
    expect(renderToStaticMarkup(createElement(WorkflowCopyError, { error: new ApiError('RUN_IN_PROGRESS', 409, 'RUN_IN_PROGRESS') })))
      .toContain('läuft bereits ein Kopiervorgang');
  });
});

describe('polling', () => {
  it('polls every 2 seconds only while RUNNING', () => {
    expect(workflowCopyRefetchInterval({ status: 'RUNNING' })).toBe(2000);
    expect(workflowCopyRefetchInterval({ status: 'COMPLETED' })).toBe(false);
    expect(workflowCopyRefetchInterval({ status: 'COMPLETED_WITH_ERRORS' })).toBe(false);
    expect(workflowCopyRefetchInterval({ status: 'FAILED' })).toBe(false);
    expect(workflowCopyRefetchInterval(undefined)).toBe(false);
  });

  it('reads the run from the premium endpoint', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(run));
    vi.stubGlobal('fetch', fetch);
    await expect(getWorkflowCopy('run-1')).resolves.toEqual(run);
    expect(fetch.mock.calls[0][0]).toBe('/api/premium/workflow-copies/run-1');
  });
});

describe('report', () => {
  const html = renderToStaticMarkup(createElement(WorkflowCopyReport, { run, targetBaseUrl: 'https://ziel.example.com' }));

  it('shows the counts per result', () => {
    for (const [result, count] of [['CREATED', 2], ['UPDATED', 1], ['MAPPED', 1], ['EXISTS', 1], ['SKIPPED', 0], ['FAILED', 1]]) {
      expect(html).toMatch(new RegExp(`data-result="${result}"[^>]*>.*?<dd[^>]*>${count}</dd>`));
    }
    expect(html).toContain('Abgeschlossen mit Fehlern');
  });

  it('has one table per kind', () => {
    for (const title of ['Workflows', 'Zugangsdaten', 'Tags']) expect(html).toContain(`>${title}</h4>`);
    expect(html).not.toContain('>Ordner</h4>');
    expect(html).not.toContain('>Community-Pakete</h4>');
  });

  it('highlights FAILED items and created credentials', () => {
    expect(html.match(/data-highlight="failed"/g)).toHaveLength(1);
    expect(html.match(/data-highlight="placeholder"/g)).toHaveLength(1);
    expect(html).toMatch(/data-highlight="failed"[^>]*>\s*<td[^>]*>Mahnungen/);
    expect(html).toMatch(/data-highlight="placeholder"[^>]*>\s*<td[^>]*>Postfach/);
  });

  it('shows the message for FAILED or a set code only', () => {
    expect(html).toContain('Ziel lehnt Knoten ab');
    expect(html).toContain('Tag bereits vorhanden');
    expect(html).not.toContain('Interne Notiz');
  });

  it('shows the next steps with the placeholder count and the target link', () => {
    expect(html).toContain('>Nächste Schritte</h4>');
    expect(html).toContain('Zugangsdaten auf dem Ziel ausfüllen: 1 Platzhalter wurde angelegt');
    expect(html).toContain('Workflows auf dem Ziel prüfen und aktivieren');
    expect(html).toContain('href="https://ziel.example.com/"');
  });

  it('omits the link without a known or valid base URL', () => {
    expect(renderToStaticMarkup(createElement(WorkflowCopyReport, { run }))).not.toContain('Zielinstanz öffnen');
    expect(renderToStaticMarkup(createElement(WorkflowCopyReport, { run, targetBaseUrl: 'javascript:alert(1)' })))
      .not.toContain('Zielinstanz öffnen');
  });

  it('shows the items so far without next steps while RUNNING', () => {
    const running = renderToStaticMarkup(createElement(WorkflowCopyReport, {
      run: { ...run, status: 'RUNNING', finishedAt: null, items: run.items.slice(0, 1) },
    }));
    expect(running).toContain('Rechnungen');
    expect(running).toContain('Läuft');
    expect(running).not.toContain('Nächste Schritte');
  });

  it('shows the error message of a FAILED run', () => {
    const failed = renderToStaticMarkup(createElement(WorkflowCopyReport, {
      run: { ...run, status: 'FAILED', items: [], errorMessage: 'Ziel nicht erreichbar' },
    }));
    expect(failed).toContain('Ziel nicht erreichbar');
    expect(failed).toContain('Keine Einträge');
  });
});

describe('earlier runs', () => {
  it('lists target, time, status and counts', () => {
    const html = renderToStaticMarkup(createElement(WorkflowCopyHistoryList, {
      runs: [listEntry], instanceNames: { inst_b: 'Ziel' }, onOpen: vi.fn(),
    }));
    expect(html).toContain('>Ziel</button>');
    expect(html).toContain('Abgeschlossen mit Fehlern');
    for (const count of [4, 3, 2, 1]) expect(html).toContain(`>${count}</td>`);
  });

  it('falls back to the instance id and explains an empty list', () => {
    expect(renderToStaticMarkup(createElement(WorkflowCopyHistoryList, {
      runs: [listEntry], instanceNames: {}, onOpen: vi.fn(),
    }))).toContain('>inst_b</button>');
    expect(renderToStaticMarkup(createElement(WorkflowCopyHistoryList, { runs: [], instanceNames: {}, onOpen: vi.fn() })))
      .toContain('noch nichts kopiert');
  });

  it('queries the runs of the source with a limit', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json([listEntry]));
    vi.stubGlobal('fetch', fetch);
    await expect(listWorkflowCopies({ sourceInstanceId: 'inst_a', limit: 10 })).resolves.toEqual([listEntry]);
    expect(fetch.mock.calls[0][0]).toBe('/api/premium/workflow-copies?sourceInstanceId=inst_a&limit=10');
  });
});

describe('list refresh', () => {
  // Without window, TanStack Query assumes a server and never polls.
  beforeEach(() => environmentManager.setIsServer(() => false));
  afterEach(() => {
    environmentManager.setIsServer(() => typeof window === 'undefined');
    vi.useRealTimers();
  });

  const running: WorkflowCopyRunListEntry = {
    ...listEntry, status: 'RUNNING', finishedAt: null, created: 0, updated: 0, skipped: 0, failed: 0,
  };

  /** Same staleTime as the app; `server` is what the list endpoint returns. */
  function setup() {
    vi.useFakeTimers();
    const server = { runs: [] as WorkflowCopyRunListEntry[] };
    const fetch = vi.fn().mockImplementation(async () => Response.json(server.runs));
    vi.stubGlobal('fetch', fetch);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    const openTab = () => {
      const observer = new QueryObserver(client, workflowCopyListOptions('inst_a', 10));
      const close = observer.subscribe(() => {});
      return { observer, close };
    };
    const startCopy = () => new MutationObserver(client, workflowCopyStartOptions(client, 'inst_a', async () => {
      server.runs = [running];
      return { id: 'run-1', status: 'RUNNING' };
    })).mutate();
    return { server, fetch, openTab, startCopy };
  }

  it('shows a started run at once and its final status and counts after the end', async () => {
    const { server, fetch, openTab, startCopy } = setup();
    const tab = openTab();
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.observer.getCurrentResult().data).toEqual([]);

    await startCopy();
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.observer.getCurrentResult().data).toEqual([running]);

    server.runs = [listEntry];
    await vi.advanceTimersByTimeAsync(2000);
    expect(tab.observer.getCurrentResult().data).toEqual([listEntry]);

    const calls = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(calls);
    tab.close();
  });

  it('reloads when the tab is opened again after the run ended', async () => {
    const { server, openTab, startCopy } = setup();
    const first = openTab();
    await vi.advanceTimersByTimeAsync(0);
    await startCopy();
    await vi.advanceTimersByTimeAsync(0);
    first.close();

    server.runs = [listEntry];
    const second = openTab();
    await vi.advanceTimersByTimeAsync(0);
    expect(second.observer.getCurrentResult().data).toEqual([listEntry]);
    second.close();
  });
});

describe('skipped workflows because of community packages', () => {
  const skipped: WorkflowCopyRun = {
    ...run,
    items: [
      { kind: 'WORKFLOW', sourceId: 'wf-a', targetId: null, name: 'Rechnungen', result: 'SKIPPED',
        code: 'COMMUNITY_PACKAGE_NOT_ALLOWED', message: 'Paket n8n-nodes-beispiel ist nicht erlaubt' },
    ],
  };

  it('shows code, message and the extra next step', () => {
    const html = renderToStaticMarkup(createElement(WorkflowCopyReport, { run: skipped }));
    expect(html).toContain('COMMUNITY_PACKAGE_NOT_ALLOWED');
    expect(html).toContain('n8n-nodes-beispiel');
    expect(html).toContain('Community-Pakete auf dem Ziel freigeben');
  });

  it('also reacts to COMMUNITY_PACKAGE_INSTALL_FAILED', () => {
    const failed = { ...skipped, items: [{ ...skipped.items[0], code: 'COMMUNITY_PACKAGE_INSTALL_FAILED' }] };
    expect(renderToStaticMarkup(createElement(WorkflowCopyReport, { run: failed }))).toContain('auf dem Ziel freigeben');
  });

  it('omits the step otherwise', () => {
    expect(renderToStaticMarkup(createElement(WorkflowCopyReport, { run }))).not.toContain('auf dem Ziel freigeben');
  });
});
