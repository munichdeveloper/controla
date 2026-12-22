'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getModelShutdowns } from '@/lib/api';
import type { ModelShutdownFinding, ModelShutdowns } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { formatRelativeTime } from '@/lib/utils';
import { Deadline, LevelBadge, ReplacementText, formatDay, sortFindings, summarizeFindings } from './aiModelFindings';

export interface ModelShutdownFilter {
  instanceId: string;
  hideInactive: boolean;
}

export const NO_FILTER: ModelShutdownFilter = { instanceId: '', hideInactive: false };

/** Empty `instanceId` means all instances. */
export function filterFindings(findings: ModelShutdownFinding[], filter: ModelShutdownFilter): ModelShutdownFinding[] {
  return findings.filter((f) => (!filter.instanceId || f.instanceId === filter.instanceId)
    && (!filter.hideInactive || f.workflowActive));
}

/** Gate: without the feature key nothing is requested and only a hint is shown. */
export function ModelShutdownsPage() {
  const { isFeatureEnabled, loading } = useLicense();
  if (loading) return <p role="status" className="text-sm text-muted">Lädt…</p>;
  if (!isFeatureEnabled(FEATURES.ALERT_MODEL_SHUTDOWN)) {
    return (
      <div role="note" className="bg-card p-6 rounded-xl border border-border text-sm text-muted">
        Die Übersicht der KI-Modell-Abschaltungen steht in dieser Edition nicht zur Verfügung.
      </div>
    );
  }
  return <ModelShutdownsLoader />;
}

function ModelShutdownsLoader() {
  const [filter, setFilter] = useState<ModelShutdownFilter>(NO_FILTER);
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['modelShutdowns'],
    queryFn: getModelShutdowns,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return (
    <ModelShutdownsView
      data={data ?? null}
      loading={isLoading}
      refreshing={isFetching}
      error={error as Error | null}
      filter={filter}
      onFilterChange={setFilter}
      onRetry={() => refetch()}
    />
  );
}

export function ModelShutdownsView({
  data, loading = false, refreshing = false, error = null, filter, onFilterChange, onRetry,
}: {
  data: ModelShutdowns | null;
  loading?: boolean;
  refreshing?: boolean;
  error?: Error | null;
  filter: ModelShutdownFilter;
  onFilterChange: (filter: ModelShutdownFilter) => void;
  onRetry?: () => void;
}) {
  const findings = data ? sortFindings(filterFindings(data.findings, filter)) : [];
  const unreadable = data?.unreadable ?? [];
  const offline = unreadable.filter((u) => u.reason === 'OFFLINE');
  const unreadableOnly = unreadable.filter((u) => u.reason !== 'OFFLINE');

  const instances = new Map<string, string>();
  data?.findings.forEach((f) => instances.set(f.instanceId, f.instanceName));
  unreadable.forEach((u) => instances.set(u.instanceId, u.instanceName));
  const options = [...instances].sort((a, b) => a[1].localeCompare(b[1], 'de'));

  return (
    <section aria-label="KI-Modelle aller Instanzen" className="bg-card p-6 rounded-xl border border-border" aria-busy={loading || refreshing}>
      {error && (
        <div role="alert" className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
          Die KI-Modelle konnten nicht geladen werden: {error.message}{' '}
          {onRetry && <button type="button" onClick={onRetry} className="underline">Erneut versuchen</button>}
        </div>
      )}
      {loading && <p role="status" className="text-sm text-muted">KI-Modelle werden eingelesen…</p>}

      {data && (
        <>
          <p className="text-xs text-muted mb-4">Zuletzt ermittelt: {formatRelativeTime(data.generatedAt)}</p>

          {offline.length > 0 && (
            <UnreadableNotice
              title="Nicht erreichbar"
              text="Diese Instanzen waren nicht erreichbar. Ihre Workflows wurden nicht geprüft."
              items={offline}
            />
          )}
          {unreadableOnly.length > 0 && (
            <UnreadableNotice
              title="Nicht lesbar"
              text="Die Workflows dieser Instanzen ließen sich nicht lesen, zum Beispiel wegen eines fehlenden oder ungültigen API-Keys. Sie wurden nicht geprüft."
              items={unreadableOnly}
            />
          )}

          <div className="flex flex-wrap items-center gap-4 mb-4">
            <label className="flex items-center gap-2 text-sm text-foreground">
              Instanz
              <select
                value={filter.instanceId}
                onChange={(e) => onFilterChange({ ...filter, instanceId: e.target.value })}
                className="rounded-md border border-border bg-card px-2 py-1 text-sm"
              >
                <option value="">Alle Instanzen</option>
                {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={filter.hideInactive}
                onChange={(e) => onFilterChange({ ...filter, hideInactive: e.target.checked })}
                className="h-4 w-4 text-primary rounded border-border focus:ring-primary"
              />
              Inaktive Workflows ausblenden
            </label>
          </div>

          {data.findings.length === 0 && (
            <p className="text-sm text-muted">
              {unreadable.length > 0
                ? 'In den lesbaren Instanzen wurden keine KI-Modelle mit bekannter Abschaltung gefunden. Die oben genannten Instanzen wurden nicht geprüft.'
                : 'Es wurden keine KI-Modelle mit bekannter Abschaltung gefunden.'}
            </p>
          )}
          {data.findings.length > 0 && findings.length === 0 && (
            <p className="text-sm text-muted">Keine Funde für die gewählten Filter.</p>
          )}

          {findings.length > 0 && (
            <>
              <p className="text-sm text-foreground mb-4" data-testid="model-shutdowns-summary">
                {summarizeFindings(findings, (f) => `${f.instanceId}/${f.workflowId}`)}
              </p>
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
                    {findings.map((f, i) => (
                      <tr key={`${f.instanceId}-${f.workflowId}-${f.nodeName}-${f.model ?? ''}-${i}`} className="align-top">
                        <td className="p-3 text-sm">
                          <Link href={`/instances/${encodeURIComponent(f.instanceId)}`} className="font-medium text-primary hover:underline">
                            {f.instanceName}
                          </Link>
                        </td>
                        <td className="p-3 text-sm">
                          <span className="font-medium text-foreground">{f.workflowName}</span>
                          {!f.workflowActive && (
                            <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted">inaktiv</span>
                          )}
                        </td>
                        <td className="p-3 text-sm text-muted">{f.nodeName}</td>
                        <td className="p-3 text-sm text-foreground">
                          {f.model || 'Modell unbekannt'}
                          {f.provider && <span className="block text-xs text-muted">{f.provider}</span>}
                          {!f.model && f.hints && f.hints.length > 0 && (
                            <ul className="mt-1 text-xs text-muted">
                              {f.hints.map((h, j) => (
                                <li key={j}>
                                  Möglich: {[h.provider, h.model].filter(Boolean).join(' ')}
                                  {h.shutdownDate && ` (${h.effect === 'rerouted' ? 'umgeleitet' : 'abgeschaltet'} am ${formatDay(h.shutdownDate)})`}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="p-3"><Deadline finding={f} /></td>
                        <td className="p-3 text-sm text-muted"><ReplacementText finding={f} /></td>
                        <td className="p-3"><LevelBadge level={f.level} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function UnreadableNotice({ title, text, items }: {
  title: string;
  text: string;
  items: Array<{ instanceId: string; instanceName: string }>;
}) {
  return (
    <div role="alert" className="mb-4 p-4 bg-warning/5 border border-warning/20 rounded text-sm">
      <p className="font-medium text-warning">⚠ {title}</p>
      <p className="text-foreground">{text}</p>
      <ul className="mt-2 list-disc pl-5 text-foreground">
        {items.map((u) => (
          <li key={u.instanceId}>
            <Link href={`/instances/${encodeURIComponent(u.instanceId)}`} className="text-primary hover:underline">{u.instanceName}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
