'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getInstanceAiModels } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';
import {
  Deadline, LevelBadge, ReplacementText, formatDay, isRerouted, sortFindings, summarizeFindings,
} from './aiModelFindings';

export { LEVELS, isRerouted, sortFindings } from './aiModelFindings';

export function AiModelsSection({ instanceId, baseUrl }: { instanceId: string; baseUrl?: string }) {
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
  const listDate = data?.listUpdatedAt ? formatDay(data.listUpdatedAt) : null;

  return (
    <section aria-label="KI-Modelle" className="bg-card p-6 rounded-xl border border-border" aria-busy={busy}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h3 className="text-lg font-semibold text-foreground">KI-Modelle</h3>
          {data && (
            <p className="text-xs text-muted mt-1">
              Zuletzt eingelesen: {formatRelativeTime(data.scannedAt)}
              {listDate && <>{' · '}Stand der Liste: {listDate}</>}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={busy}
          className="px-3 py-1.5 text-sm rounded-md border border-border text-muted hover:bg-background disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? 'Wird eingelesen…' : 'Neu einlesen'}
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
          Die KI-Modelle konnten nicht geladen werden: {error.message}
        </div>
      )}
      {!data && busy && <p role="status" className="text-sm text-muted">KI-Modelle werden eingelesen…</p>}

      {data && findings.length === 0 && (
        <p className="text-sm text-muted">
          Es wurden keine KI-Modelle mit bekannter Abschaltung gefunden{listDate ? ` (Stand der Liste: ${listDate})` : ''}.
        </p>
      )}

      {data && findings.length > 0 && (
        <>
          <p className="text-sm text-foreground mb-4" data-testid="ai-models-summary">
            {summarizeFindings(findings)}
          </p>
          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-left">
              <thead className="bg-background text-xs text-muted">
                <tr>
                  <th scope="col" className="p-3 font-medium">Workflow</th>
                  <th scope="col" className="p-3 font-medium">Knoten</th>
                  <th scope="col" className="p-3 font-medium">Modell</th>
                  <th scope="col" className="p-3 font-medium">Termin</th>
                  <th scope="col" className="p-3 font-medium">Ersatz</th>
                  <th scope="col" className="p-3 font-medium">Stufe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {findings.map((f, i) => {
                  return (
                    <tr key={`${f.workflowId}-${f.nodeName}-${f.model ?? ''}-${i}`} className="align-top">
                      <td className="p-3 text-sm">
                        {baseUrl ? (
                          <a href={`${baseUrl.replace(/\/$/, '')}/workflow/${f.workflowId}`} target="_blank"
                            rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                            {f.workflowName}
                          </a>
                        ) : <span className="font-medium text-foreground">{f.workflowName}</span>}
                        {!f.workflowActive && (
                          <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted">inaktiv</span>
                        )}
                      </td>
                      <td className="p-3 text-sm text-muted">{f.nodeName}</td>
                      <td className="p-3 text-sm text-foreground">
                        {f.model ?? 'Modell unbekannt'}
                        {f.provider && <span className="block text-xs text-muted">{f.provider}</span>}
                      </td>
                      <td className="p-3"><Deadline finding={f} /></td>
                      <td className="p-3 text-sm text-muted"><ReplacementText finding={f} /></td>
                      <td className="p-3"><LevelBadge level={f.level} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
