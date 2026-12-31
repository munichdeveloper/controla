'use client';

import { getLocale, messagesFor, useMessages } from '@/lib/i18n';
import { formatDay as formatCalendarDay } from '@/lib/i18n/format';
import { aiModels } from '@/lib/i18n/messages/aiModels';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getInstanceAiModels } from '@/lib/api';
import type { AiModelFinding, AiModelLevel } from '@/lib/api';
import { formatRelativeTime, isHttpUrl } from '@/lib/utils';

/** The parts of a finding that decide stage, date and order; shared with the tenant-wide overview. */
export type DatedFinding = Pick<AiModelFinding, 'level' | 'shutdownDate' | 'daysUntilShutdown' | 'effect' | 'replacements'>;
export type SortableFinding = DatedFinding & Pick<AiModelFinding, 'workflowName' | 'nodeName'>;

/** Only an explicit `rerouted` is treated differently; missing or unknown effects count as shutdown. */
export function isRerouted(f: Pick<AiModelFinding, 'effect'>): boolean {
  return f.effect === 'rerouted';
}

/** Already shut down, then by date, then "Bitte prüfen" without date, then no known date, then rerouted. */
function rank(f: DatedFinding): number {
  if (isRerouted(f)) return 4;
  if (f.shutdownDate) return f.daysUntilShutdown != null && f.daysUntilShutdown < 0 ? 0 : 1;
  return f.level === 'CHECK' ? 2 : 3;
}

export function sortFindings<T extends SortableFinding>(findings: T[]): T[] {
  return [...findings].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (a.shutdownDate && b.shutdownDate && a.shutdownDate !== b.shutdownDate) {
      return a.shutdownDate < b.shutdownDate ? -1 : 1;
    }
    return a.workflowName.localeCompare(b.workflowName, getLocale()) || a.nodeName.localeCompare(b.nodeName, getLocale());
  });
}

export function formatDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  // Built from the parts: a calendar day must not move with the time zone.
  return formatCalendarDay(new Date(y, m - 1, d));
}

export function Deadline({ finding }: { finding: DatedFinding }) {
  const t = useMessages(aiModels);
  if (!finding.shutdownDate) {
    return <span className="text-sm text-warning">{t.noDate}</span>;
  }
  const days = finding.daysUntilShutdown;
  if (isRerouted(finding)) {
    const target = finding.replacements && finding.replacements.length > 0
      ? finding.replacements.join(', ') : t.aReplacement;
    const date = formatDay(finding.shutdownDate);
    const past = days != null && days <= 0;
    return (
      <div>
        <p className="text-sm text-foreground">
          {past ? t.reroutedSince(target, date) : t.reroutedOn(target, date)}
        </p>
        <p className="text-xs text-muted">
          {t.reroutedNote}
        </p>
      </div>
    );
  }
  let rest = '';
  let urgent = false;
  if (days != null) {
    urgent = days < 0 || days <= 30;
    if (days < 0) rest = t.shutDownSince(-days);
    else if (days === 0) rest = t.today;
    else rest = t.daysLeft(days);
  }
  return (
    <div>
      <p className="text-sm text-foreground">{formatDay(finding.shutdownDate)}</p>
      {rest && <p className={`text-xs ${urgent ? 'font-semibold text-danger' : 'text-muted'}`}>{urgent && '⚠ '}{rest}</p>}
    </div>
  );
}

/** Stage badge. "Bitte prüfen" carries a warning sign so it never relies on colour alone. */
export function LevelBadge({ level: key }: { level: AiModelLevel }) {
  const t = useMessages(aiModels);
  return (
    <>
      <span className={`inline-block px-2.5 py-0.5 text-xs font-medium rounded-full border ${
        key === 'CHECK' ? 'bg-warning/5 text-warning border-warning/20' : 'bg-background text-foreground border-border'
      }`}>
        {key === 'CHECK' && '⚠ '}{t.level(key)}
      </span>
      <p className="text-xs text-muted mt-1">{t.levelHint(key)}</p>
    </>
  );
}

function rowKey(f: AiModelFinding, i: number): string {
  return `${f.workflowId}-${f.nodeName}-${f.model ?? ''}-${i}`;
}

function modelText(f: AiModelFinding): string {
  return f.model ?? messagesFor(aiModels).unknownModel;
}

function replacementText(f: AiModelFinding): string {
  return f.replacements && f.replacements.length > 0 ? f.replacements.join(', ') : messagesFor(aiModels).noReplacement;
}

/** Workflow name as link to the n8n editor when the instance URL is valid, plus the inactive marker. */
function WorkflowLabel({ finding: f, baseUrl }: { finding: AiModelFinding; baseUrl?: string }) {
  const t = useMessages(aiModels);
  return (
    <>
      {isHttpUrl(baseUrl) ? (
        <a href={`${baseUrl.replace(/\/$/, '')}/workflow/${f.workflowId}`} target="_blank"
          rel="noopener noreferrer" className="font-medium text-primary hover:underline break-words">
          {f.workflowName}
        </a>
      ) : <span className="font-medium text-foreground break-words">{f.workflowName}</span>}
      {!f.workflowActive && (
        <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted">{t.inactive}</span>
      )}
    </>
  );
}

export function AiModelsSection({ instanceId, baseUrl }: { instanceId: string; baseUrl?: string }) {
  const t = useMessages(aiModels);
  const queryClient = useQueryClient();
  const queryKey = ['instanceAiModels', instanceId];
  const { data, isFetching, error: loadError } = useQuery({
    queryKey,
    queryFn: () => getInstanceAiModels(instanceId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => getInstanceAiModels(instanceId, true),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result),
  });
  const busy = isFetching || refresh.isPending;
  const error = refresh.error ?? loadError;
  const findings = data ? sortFindings(data.findings) : [];
  const shutdowns = findings.filter(f => !isRerouted(f));
  const reroutedWorkflows = new Set(findings.filter(isRerouted).map(f => f.workflowId)).size;
  const shutdownWorkflows = new Set(shutdowns.map(f => f.workflowId)).size;
  const nextShutdown = shutdowns
    .filter(f => f.shutdownDate && (f.daysUntilShutdown == null || f.daysUntilShutdown >= 0))
    .map(f => f.shutdownDate as string)
    .sort()[0] ?? null;
  const listDate = data?.listUpdatedAt ? formatDay(data.listUpdatedAt) : null;

  return (
    <section aria-label={t.title} className="bg-card p-6 rounded-xl border border-border" aria-busy={busy}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h3 className="text-lg font-semibold text-foreground">{t.title}</h3>
          {data && (
            <p className="text-xs text-muted mt-1">
              {t.lastScanned(formatRelativeTime(data.scannedAt))}
              {listDate && <>{' · '}{t.listDate(listDate)}</>}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={busy}
          className="px-3 py-1.5 text-sm rounded-md border border-border text-muted hover:bg-background disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? t.scanning : t.rescan}
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
          {t.loadFailed} {error.message}
        </div>
      )}
      {!data && busy && <p role="status" className="text-sm text-muted">{t.scanningModels}</p>}

      {data && findings.length === 0 && (
        <p className="text-sm text-muted">
          {t.none}{listDate ? ` (${t.listDate(listDate)})` : ''}.
        </p>
      )}

      {data && findings.length > 0 && (
        <>
          <p className="text-sm text-foreground mb-4" data-testid="ai-models-summary">
            {shutdownWorkflows} {t.workflowsAffectedLabel(shutdownWorkflows)}
            {' · '}
            {nextShutdown ? t.nextShutdown(formatDay(nextShutdown)) : t.noShutdownDate}
            {reroutedWorkflows > 0 && (
              <>{' · '}{t.workflowsRerouted(reroutedWorkflows)}</>
            )}
          </p>
          {/* Phones: one card per finding, so every value stays readable without sideways scrolling. */}
          <ul className="space-y-3 md:hidden" aria-label={t.perWorkflow}>
            {findings.map((f, i) => (
              <li key={rowKey(f, i)} className="rounded-lg border border-border p-4 space-y-3 break-words">
                <div>
                  <WorkflowLabel finding={f} baseUrl={baseUrl} />
                  <p className="text-xs text-muted mt-1">{t.nodeLabel(f.nodeName)}</p>
                </div>
                <dl className="space-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted">{t.model}</dt>
                    <dd className="text-foreground">
                      {modelText(f)}
                      {f.provider && <span className="block text-xs text-muted">{f.provider}</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t.date}</dt>
                    <dd><Deadline finding={f} /></dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t.replacement}</dt>
                    <dd className="text-muted">{replacementText(f)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t.stage}</dt>
                    <dd><LevelBadge level={f.level} /></dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-left">
              <thead className="bg-background text-xs text-muted">
                <tr>
                  <th scope="col" className="p-3 font-medium">{t.workflow}</th>
                  <th scope="col" className="p-3 font-medium">{t.node}</th>
                  <th scope="col" className="p-3 font-medium">{t.model}</th>
                  <th scope="col" className="p-3 font-medium">{t.date}</th>
                  <th scope="col" className="p-3 font-medium">{t.replacement}</th>
                  <th scope="col" className="p-3 font-medium">{t.stage}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {findings.map((f, i) => (
                  <tr key={rowKey(f, i)} className="align-top">
                    <td className="p-3 text-sm">
                      <WorkflowLabel finding={f} baseUrl={baseUrl} />
                    </td>
                    <td className="p-3 text-sm text-muted">{f.nodeName}</td>
                    <td className="p-3 text-sm text-foreground">
                      {modelText(f)}
                      {f.provider && <span className="block text-xs text-muted">{f.provider}</span>}
                    </td>
                    <td className="p-3"><Deadline finding={f} /></td>
                    <td className="p-3 text-sm text-muted">{replacementText(f)}</td>
                    <td className="p-3">
                      <LevelBadge level={f.level} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
