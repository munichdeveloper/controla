'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { getInstances, getWorkflowCopy, listWorkflowCopies, startWorkflowCopy } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import type {
  WorkflowCopyItem, WorkflowCopyItemKind, WorkflowCopyItemResult, WorkflowCopyPlanRequest, WorkflowCopyRun,
  WorkflowCopyRunListEntry, WorkflowCopyRunStatus, WorkflowCopyStart,
} from '@/lib/types';
import { WorkflowCopyError } from './WorkflowCopyDialog';

export const POLL_INTERVAL_MS = 2000;

/** Poll every 2 seconds while the run is RUNNING; any other status (or no data yet) ends the polling. */
export function workflowCopyRefetchInterval(run: { status: WorkflowCopyRunStatus } | undefined): number | false {
  return run?.status === 'RUNNING' ? POLL_INTERVAL_MS : false;
}

/**
 * Query of the runs of one source. It reloads on every mount (reopened tab) despite the global staleTime, and polls
 * while a listed run is RUNNING, so status and counts arrive even after the copy dialog was closed.
 */
export function workflowCopyListOptions(sourceInstanceId: string, limit: number) {
  return {
    queryKey: ['workflowCopies', sourceInstanceId, limit],
    queryFn: () => listWorkflowCopies({ sourceInstanceId, limit }),
    refetchOnMount: 'always' as const,
    refetchInterval: (query: { state: { data?: WorkflowCopyRunListEntry[] } }) =>
      workflowCopyRefetchInterval(query.state.data?.find(run => run.status === 'RUNNING')),
  };
}

/** Starts a copy and reloads the runs of the source, also if the dialog is closed before the response arrives. */
export function workflowCopyStartOptions(
  queryClient: QueryClient, sourceInstanceId: string, start: () => Promise<WorkflowCopyStart>,
) {
  return {
    mutationFn: () => start(),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['workflowCopies', sourceInstanceId] }); },
  };
}

/** UUID generated in the browser; falls back for insecure contexts where randomUUID is missing. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Start function for one dry-run result: the Idempotency-Key is generated on the first click and reused on every
 * further click, so a repeated click returns the existing run instead of starting a second one.
 */
export function createCopyStarter(request: WorkflowCopyPlanRequest, deps: {
  start?: (request: WorkflowCopyPlanRequest, idempotencyKey: string) => Promise<WorkflowCopyStart>;
  generateKey?: () => string;
} = {}): () => Promise<WorkflowCopyStart> {
  const start = deps.start ?? startWorkflowCopy;
  const generateKey = deps.generateKey ?? newIdempotencyKey;
  let key: string | null = null;
  return () => {
    key ??= generateKey();
    return start(request, key);
  };
}

export const STATUS_LABELS: Record<WorkflowCopyRunStatus, string> = {
  RUNNING: 'Läuft',
  COMPLETED: 'Abgeschlossen',
  COMPLETED_WITH_ERRORS: 'Abgeschlossen mit Fehlern',
  FAILED: 'Fehlgeschlagen',
};

export const RESULT_LABELS: Record<WorkflowCopyItemResult, string> = {
  CREATED: 'Angelegt',
  UPDATED: 'Aktualisiert',
  MAPPED: 'Zugeordnet',
  EXISTS: 'Vorhanden',
  SKIPPED: 'Übersprungen',
  FAILED: 'Fehlgeschlagen',
};

const KINDS: { kind: WorkflowCopyItemKind; title: string }[] = [
  { kind: 'WORKFLOW', title: 'Workflows' },
  { kind: 'CREDENTIAL', title: 'Zugangsdaten' },
  { kind: 'TAG', title: 'Tags' },
  { kind: 'FOLDER', title: 'Ordner' },
  { kind: 'COMMUNITY_PACKAGE', title: 'Community-Pakete' },
];

function statusClass(status: WorkflowCopyRunStatus) {
  if (status === 'FAILED') return 'text-danger';
  if (status === 'COMPLETED_WITH_ERRORS') return 'text-warning';
  return 'text-foreground';
}

/** Counts per result, in the order of RESULT_LABELS. */
export function countResults(items: WorkflowCopyItem[]): Record<WorkflowCopyItemResult, number> {
  const counts = { CREATED: 0, UPDATED: 0, MAPPED: 0, EXISTS: 0, SKIPPED: 0, FAILED: 0 };
  for (const item of items) if (item.result in counts) counts[item.result] += 1;
  return counts;
}

type Highlight = 'failed' | 'placeholder' | null;

/** FAILED items and newly created credentials (empty placeholders to fill in on the target) stand out. */
export function itemHighlight(item: WorkflowCopyItem): Highlight {
  if (item.result === 'FAILED') return 'failed';
  if (item.kind === 'CREDENTIAL' && item.result === 'CREATED') return 'placeholder';
  return null;
}

/** Only http(s) base URLs become links. */
function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatTime(value: string | null) {
  if (!value) return '–';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('de-DE');
}

function ItemTable({ title, items }: { title: string; items: WorkflowCopyItem[] }) {
  return (
    <section>
      <h4 className="mb-1 text-sm font-semibold">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th scope="col" className="p-2 font-medium">Name</th>
              <th scope="col" className="p-2 font-medium">Ergebnis</th>
              <th scope="col" className="p-2 font-medium">Meldung</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((item, index) => {
              const highlight = itemHighlight(item);
              const showMessage = item.result === 'FAILED' || Boolean(item.code);
              const rowClass = highlight === 'failed' ? 'bg-danger/10 text-danger font-medium'
                : highlight === 'placeholder' ? 'bg-warning/10 font-medium' : '';
              return (
                <tr key={`${item.sourceId ?? item.name}-${index}`} data-highlight={highlight ?? undefined} className={`align-top ${rowClass}`}>
                  <td className="p-2">{item.name}</td>
                  <td className="p-2">
                    {RESULT_LABELS[item.result] ?? item.result}
                    {highlight === 'placeholder' && <span className="block text-xs font-normal">Platzhalter, auf dem Ziel ausfüllen</span>}
                  </td>
                  <td className="p-2">
                    {showMessage && (
                      <>
                        {item.message ?? ''}
                        {item.code && <span className="block text-xs text-muted">{item.code}</span>}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function NextSteps({ run, targetBaseUrl }: { run: WorkflowCopyRun; targetBaseUrl?: string | null }) {
  const placeholders = run.items.filter(item => item.kind === 'CREDENTIAL' && item.result === 'CREATED').length;
  const url = safeUrl(targetBaseUrl);
  const packagesBlocked = run.items.some(item => item.code === 'COMMUNITY_PACKAGE_NOT_ALLOWED' || item.code === 'COMMUNITY_PACKAGE_INSTALL_FAILED');
  return (
    <section>
      <h4 className="mb-1 text-sm font-semibold">Nächste Schritte</h4>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {placeholders > 0 && (
          <li>
            Zugangsdaten auf dem Ziel ausfüllen: {placeholders} {placeholders === 1 ? 'Platzhalter wurde' : 'Platzhalter wurden'} angelegt.
          </li>
        )}
        {packagesBlocked && <li>Community-Pakete auf dem Ziel freigeben</li>}
        <li>Workflows auf dem Ziel prüfen und aktivieren. Kopierte Workflows sind inaktiv.</li>
        {url && (
          <li>
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline">Zielinstanz öffnen</a>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Report of a run: summary with counts per result, one table per kind and, after the end, the next steps. */
export function WorkflowCopyReport({ run, targetBaseUrl }: { run: WorkflowCopyRun; targetBaseUrl?: string | null }) {
  const counts = countResults(run.items);
  const running = run.status === 'RUNNING';
  const known = new Set<string>(KINDS.map(entry => entry.kind));
  const groups = [
    ...KINDS,
    ...Array.from(new Set(run.items.map(item => item.kind).filter(kind => !known.has(kind))))
      .map(kind => ({ kind, title: kind as string })),
  ];
  return (
    <div className="space-y-5">
      <section>
        <h4 className="mb-1 text-sm font-semibold">Zusammenfassung</h4>
        <p className={`text-sm ${statusClass(run.status)}`} role={running ? 'status' : undefined}>
          Status: <span className="font-medium">{STATUS_LABELS[run.status] ?? run.status}</span>
          {running && ' – der Stand wird alle 2 Sekunden aktualisiert.'}
        </p>
        {run.errorMessage && <p role="alert" className="mt-1 text-sm text-danger">{run.errorMessage}</p>}
        <p className="mt-1 text-xs text-muted">
          Gestartet {formatTime(run.startedAt)}{run.startedBy ? ` von ${run.startedBy}` : ''}
          {run.finishedAt ? `, beendet ${formatTime(run.finishedAt)}` : ''}
        </p>
        <dl className="mt-2 flex flex-wrap gap-2 text-sm">
          {(Object.keys(RESULT_LABELS) as WorkflowCopyItemResult[]).map(result => (
            <div key={result} data-result={result}
              className={`rounded-lg border border-border px-3 py-1 ${result === 'FAILED' && counts.FAILED > 0 ? 'border-danger text-danger font-semibold' : ''}`}>
              <dt className="inline">{RESULT_LABELS[result]}: </dt>
              <dd className="inline font-medium">{counts[result]}</dd>
            </div>
          ))}
        </dl>
      </section>
      {run.items.length === 0 && <p className="text-sm text-muted">{running ? 'Noch keine Einträge.' : 'Keine Einträge.'}</p>}
      {groups.map(({ kind, title }) => {
        const items = run.items.filter(item => item.kind === kind);
        return items.length > 0 ? <ItemTable key={kind} title={title} items={items} /> : null;
      })}
      {!running && <NextSteps run={run} targetBaseUrl={targetBaseUrl} />}
    </div>
  );
}

/** Loads a run and polls it every 2 seconds while it is RUNNING. */
export function WorkflowCopyRunView({ runId, targetBaseUrl }: { runId: string; targetBaseUrl?: string | null }) {
  const run = useQuery({
    queryKey: ['workflowCopyRun', runId],
    queryFn: () => getWorkflowCopy(runId),
    refetchInterval: query => workflowCopyRefetchInterval(query.state.data),
  });
  return (
    <>
      {run.isLoading && <p role="status" className="text-sm text-muted">Bericht wird geladen…</p>}
      {run.error && <WorkflowCopyError error={run.error} />}
      {run.data && <WorkflowCopyReport run={run.data} targetBaseUrl={targetBaseUrl} />}
    </>
  );
}

/** Table of earlier runs; a click on a row opens the report. */
export function WorkflowCopyHistoryList({ runs, instanceNames, onOpen }: {
  runs: WorkflowCopyRunListEntry[];
  instanceNames: Record<string, string>;
  onOpen: (run: WorkflowCopyRunListEntry) => void;
}) {
  if (runs.length === 0) return <p className="text-sm text-muted">Aus dieser Instanz wurde noch nichts kopiert.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="p-2 font-medium">Ziel</th>
            <th scope="col" className="p-2 font-medium">Zeitpunkt</th>
            <th scope="col" className="p-2 font-medium">Status</th>
            <th scope="col" className="p-2 font-medium">Angelegt</th>
            <th scope="col" className="p-2 font-medium">Aktualisiert</th>
            <th scope="col" className="p-2 font-medium">Übersprungen</th>
            <th scope="col" className="p-2 font-medium">Fehlgeschlagen</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {runs.map(run => (
            <tr key={run.id} className="align-top">
              <td className="p-2">
                <button type="button" onClick={() => onOpen(run)} className="text-left text-primary underline">
                  {instanceNames[run.targetInstanceId] ?? run.targetInstanceId}
                </button>
              </td>
              <td className="p-2">{formatTime(run.startedAt)}</td>
              <td className={`p-2 ${statusClass(run.status)}`}>{STATUS_LABELS[run.status] ?? run.status}</td>
              <td className="p-2">{run.created}</td>
              <td className="p-2">{run.updated}</td>
              <td className="p-2">{run.skipped}</td>
              <td className={`p-2 ${run.failed > 0 ? 'font-semibold text-danger' : ''}`}>{run.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Dialog with the report of one earlier run. */
export function WorkflowCopyReportDialog({ runId, targetBaseUrl, onClose }: {
  runId: string;
  targetBaseUrl?: string | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-modal="true"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/50">
      <h2 id={`${id}-title`} className="mb-4 text-xl font-semibold">Bericht: Kopiervorgang</h2>
      <WorkflowCopyRunView runId={runId} targetBaseUrl={targetBaseUrl} />
      <div className="mt-6 flex justify-end">
        <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2">Schließen</button>
      </div>
    </dialog>
  );
}

/** Section "Kopien aus dieser Instanz" (feature key workflow.copy). Renders nothing, and loads nothing, without the key. */
export function WorkflowCopyHistory({ sourceInstanceId, limit = 10 }: { sourceInstanceId: string; limit?: number }) {
  const { isFeatureEnabled } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.WORKFLOW_COPY);
  const [openRun, setOpenRun] = useState<WorkflowCopyRunListEntry | null>(null);
  const runs = useQuery({ ...workflowCopyListOptions(sourceInstanceId, limit), enabled });
  const instances = useQuery({ queryKey: ['workflowCopyTargets'], queryFn: () => getInstances(), enabled });
  if (!enabled) return null;
  const known = instances.data ?? [];
  const names = Object.fromEntries(known.map(instance => [instance.id, instance.name]));
  return (
    <section className="border-t border-border p-4">
      <h3 className="mb-2 text-lg font-medium text-foreground">Kopien aus dieser Instanz</h3>
      {runs.isLoading && <p role="status" className="text-sm text-muted">Kopiervorgänge werden geladen…</p>}
      {runs.error && <WorkflowCopyError error={runs.error} />}
      {runs.data && <WorkflowCopyHistoryList runs={runs.data} instanceNames={names} onOpen={setOpenRun} />}
      {openRun && (
        <WorkflowCopyReportDialog runId={openRun.id}
          targetBaseUrl={known.find(instance => instance.id === openRun.targetInstanceId)?.baseUrl}
          onClose={() => setOpenRun(null)} />
      )}
    </section>
  );
}
