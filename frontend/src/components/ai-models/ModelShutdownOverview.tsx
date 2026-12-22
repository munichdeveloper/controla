'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getModelShutdownOverview } from '@/lib/api';
import type { ModelShutdownFinding, ModelShutdownHint, ModelShutdownOverview as Overview, ModelShutdownUnreadable } from '@/lib/types';
import { formatRelativeTime } from '@/lib/utils';
import { Deadline, formatDay, isRerouted, LevelBadge, sortFindings } from '@/components/services/AiModelsSection';

export const UNREADABLE_REASONS: Record<ModelShutdownUnreadable['reason'], string> = {
  OFFLINE: 'Nicht erreichbar',
  UNREADABLE: 'Workflows nicht lesbar',
};

export function filterByInstance(findings: ModelShutdownFinding[], instanceId: string): ModelShutdownFinding[] {
  return instanceId ? findings.filter(f => f.instanceId === instanceId) : findings;
}

/** Distinct instances of the findings, by name. */
export function instanceOptions(findings: ModelShutdownFinding[]): Array<{ id: string; name: string }> {
  const byId = new Map<string, string>();
  findings.forEach(f => byId.set(f.instanceId, f.instanceName));
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Like the instance tab: rerouted models are counted apart, they do not stop the workflow. */
export function summarize(findings: ModelShutdownFinding[]) {
  const shutdowns = findings.filter(f => !isRerouted(f));
  const rerouted = findings.filter(isRerouted);
  const workflows = (list: ModelShutdownFinding[]) => new Set(list.map(f => `${f.instanceId}/${f.workflowId}`)).size;
  const nextShutdown = shutdowns
    .filter(f => f.shutdownDate && (f.daysUntilShutdown == null || f.daysUntilShutdown >= 0))
    .map(f => f.shutdownDate as string)
    .sort()[0] ?? null;
  return {
    workflows: workflows(shutdowns),
    instances: new Set(shutdowns.map(f => f.instanceId)).size,
    reroutedWorkflows: workflows(rerouted),
    nextShutdown,
  };
}

function InstanceLink({ id, name }: { id: string; name: string }) {
  return <Link href={`/instances/${encodeURIComponent(id)}`} className="font-medium text-primary hover:underline">{name}</Link>;
}

function Hints({ hints }: { hints: ModelShutdownHint[] }) {
  return (
    <div className="mt-1 text-xs text-muted">
      <p>Möglich wären:</p>
      <ul className="list-disc pl-4">
        {hints.map((h, i) => (
          <li key={`${h.provider ?? ''}-${h.model ?? ''}-${i}`}>
            {h.model ?? 'Modell unbekannt'}{h.provider ? ` (${h.provider})` : ''}
            {h.shutdownDate
              ? isRerouted(h) ? `, umgeleitet ab ${formatDay(h.shutdownDate)}` : `, Abschaltung ${formatDay(h.shutdownDate)}${h.daysUntilShutdown != null && h.daysUntilShutdown >= 0 ? ` (noch ${h.daysUntilShutdown} ${h.daysUntilShutdown === 1 ? 'Tag' : 'Tage'})` : ''}`
              : ', kein Termin bekannt'}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UnreadableInstances({ unreadable }: { unreadable: ModelShutdownUnreadable[] }) {
  if (unreadable.length === 0) return null;
  return (
    <div role="alert" className="mb-4 rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm" data-testid="model-shutdown-unreadable">
      <p className="font-medium text-warning">
        ⚠ {unreadable.length} {unreadable.length === 1 ? 'Instanz konnte' : 'Instanzen konnten'} nicht geprüft werden
      </p>
      <p className="mt-1 text-muted">Für diese Instanzen ist unbekannt, ob Modelle abgeschaltet werden. Das ist nicht unbedenklich.</p>
      <ul className="mt-2 list-disc pl-5 text-foreground">
        {unreadable.map(u => (
          <li key={u.instanceId}>
            <InstanceLink id={u.instanceId} name={u.instanceName} />
            {' – '}{UNREADABLE_REASONS[u.reason] ?? UNREADABLE_REASONS.UNREADABLE}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Table, summary and filter for already loaded data. */
export function ModelShutdownContent({ data, initialInstance = '' }: { data: Overview; initialInstance?: string }) {
  const [instanceFilter, setInstanceFilter] = useState(initialInstance);
  const findings = data.findings ?? [];
  const unreadable = data.unreadable ?? [];
  const summary = summarize(findings);
  const options = instanceOptions(findings);
  const visible = sortFindings(filterByInstance(findings, instanceFilter));
  const checked = formatRelativeTime(data.generatedAt);

  return (
    <>
      <UnreadableInstances unreadable={unreadable} />
      {findings.length === 0 ? (
        <p className="text-sm text-muted" data-testid="model-shutdown-empty">
          {unreadable.length > 0
            ? 'Auf den lesbaren Instanzen wurden keine KI-Modelle mit bekannter Abschaltung gefunden.'
            : 'Es wurden keine KI-Modelle mit bekannter Abschaltung gefunden.'}
          {' '}Geprüft: {checked}.
        </p>
      ) : (
        <>
          <dl className="mb-4 grid gap-4 sm:grid-cols-3" data-testid="model-shutdown-summary">
            <div className="rounded-lg border border-border p-4">
              <dt className="text-xs text-muted">{summary.workflows === 1 ? 'Workflow betroffen' : 'Workflows betroffen'}</dt>
              <dd className="text-2xl font-semibold text-foreground">{summary.workflows}</dd>
              {summary.reroutedWorkflows > 0 && (
                <dd className="text-xs text-muted">
                  zusätzlich {summary.reroutedWorkflows} {summary.reroutedWorkflows === 1 ? 'Workflow umgeleitet' : 'Workflows umgeleitet'}
                </dd>
              )}
            </div>
            <div className="rounded-lg border border-border p-4">
              <dt className="text-xs text-muted">{summary.instances === 1 ? 'Instanz betroffen' : 'Instanzen betroffen'}</dt>
              <dd className="text-2xl font-semibold text-foreground">{summary.instances}</dd>
            </div>
            <div className="rounded-lg border border-border p-4">
              <dt className="text-xs text-muted">Nächster Abschalttermin</dt>
              <dd className="text-2xl font-semibold text-foreground">{summary.nextShutdown ? formatDay(summary.nextShutdown) : 'Kein Termin bekannt'}</dd>
            </div>
          </dl>
          <p className="mb-4 text-xs text-muted">Geprüft: {checked}</p>

          <div className="mb-4 flex items-center gap-2">
            <label htmlFor="model-shutdown-instance" className="text-sm text-muted">Instanz</label>
            <select
              id="model-shutdown-instance"
              value={instanceFilter}
              onChange={(e) => setInstanceFilter(e.target.value)}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground"
            >
              <option value="">Alle Instanzen</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>

          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-left">
              <thead className="bg-background text-xs text-muted">
                <tr>
                  <th scope="col" className="p-3 font-medium">Instanz</th>
                  <th scope="col" className="p-3 font-medium">Workflow</th>
                  <th scope="col" className="p-3 font-medium">Knoten</th>
                  <th scope="col" className="p-3 font-medium">Modell</th>
                  <th scope="col" className="p-3 font-medium">Termin</th>
                  <th scope="col" className="p-3 font-medium">Ersatz</th>
                  <th scope="col" className="p-3 font-medium">Stufe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((f, i) => (
                  <tr key={`${f.instanceId}-${f.workflowId}-${f.nodeName}-${f.model ?? ''}-${i}`} className="align-top">
                    <td className="p-3 text-sm"><InstanceLink id={f.instanceId} name={f.instanceName} /></td>
                    <td className="p-3 text-sm font-medium text-foreground">
                      {f.workflowName}
                      {!f.workflowActive && (
                        <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted">inaktiv</span>
                      )}
                    </td>
                    <td className="p-3 text-sm text-muted">{f.nodeName}</td>
                    <td className="p-3 text-sm text-foreground">
                      {f.model ?? 'Modell unbekannt'}
                      {f.provider && <span className="block text-xs text-muted">{f.provider}</span>}
                      {f.level === 'CHECK' && f.hints && f.hints.length > 0 && <Hints hints={f.hints} />}
                    </td>
                    <td className="p-3"><Deadline finding={f} /></td>
                    <td className="p-3 text-sm text-muted">
                      {f.replacements && f.replacements.length > 0 ? f.replacements.join(', ') : 'Kein Ersatz genannt'}
                    </td>
                    <td className="p-3"><LevelBadge level={f.level} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/** Tenant-wide overview of AI models with shutdown date (Premium, feature key alert.model_shutdown). */
export function ModelShutdownOverview() {
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['modelShutdowns'],
    queryFn: getModelShutdownOverview,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  return (
    <section aria-label="KI-Modelle" className="bg-card p-6 rounded-xl border border-border" aria-busy={isFetching}>
      {error && (
        <div role="alert" className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
          Die KI-Modelle konnten nicht geladen werden: {(error as Error).message}{' '}
          <button type="button" onClick={() => refetch()} className="underline">Erneut versuchen</button>
        </div>
      )}
      {!data && isFetching && <p role="status" className="text-sm text-muted">KI-Modelle werden geprüft…</p>}
      {data && <ModelShutdownContent data={data} />}
    </section>
  );
}
