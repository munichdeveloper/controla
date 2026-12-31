'use client';

import { useMessages } from '@/lib/i18n';
import { diagnostics } from '@/lib/i18n/messages/diagnostics';
import { useQuery } from '@tanstack/react-query';
import { getDiagnosticSnapshot } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { formatBytes } from '@/lib/diagnostics/format';

interface Props {
  externalId: string;
  snapshotId: number;
  onClose: () => void;
}

/** Diagnostic snapshot captured when an incident started (Premium). */
export function DiagnosticSnapshotDialog({ externalId, snapshotId, onClose }: Props) {
  const t = useMessages(diagnostics);
  const { data, error, isLoading } = useQuery({
    queryKey: ['diagnosticSnapshot', externalId, snapshotId],
    queryFn: () => getDiagnosticSnapshot(externalId, snapshotId),
  });
  const payload = data?.payload;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="bg-card rounded-xl border border-border max-w-4xl w-full max-h-[90vh] overflow-auto p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="diagnostic-snapshot-title"
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 id="diagnostic-snapshot-title" className="text-lg font-semibold text-foreground">
              {t.snapshotTitle}
            </h3>
            {data && (
              <p className="text-xs text-muted">
                {t.captured(formatDate(data.capturedAt))}
                {data.companionVersion ? ` · Companion ${data.companionVersion}` : ''}
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-sm text-muted hover:text-foreground">
            {t.close}
          </button>
        </div>

        {isLoading && <p className="text-sm text-muted">{t.loading}</p>}
        {error && <p className="text-sm text-danger">{t.snapshotFailed} {(error as Error).message}</p>}
        {data?.error && (
          <div className="mb-4 p-3 rounded bg-warning/5 text-warning text-sm">
            {t.snapshotCompanionError(data.error)}
          </div>
        )}

        {payload?.container && (
          <div className="mb-4 text-sm">
            <h4 className="font-semibold text-muted mb-1">{t.container(payload.container.name)}</h4>
            <p className="text-muted">
              {t.snapshotState(
                payload.container.state.status ?? t.unknown,
                String(payload.container.state.exitCode ?? '–'),
                payload.container.state.oomKilled ? t.yes : t.no,
                payload.container.restartCount,
                payload.container.limits.memoryBytes ? formatBytes(payload.container.limits.memoryBytes) : t.limitNone,
              )}
            </p>
          </div>
        )}

        {payload?.events && payload.events.events.length > 0 && (
          <div className="mb-4">
            <h4 className="text-sm font-semibold text-muted mb-1">{t.dockerEvents}</h4>
            <ul className="text-xs font-mono text-muted space-y-0.5">
              {payload.events.events.map((e, i) => (
                <li key={i}>
                  {e.time} {e.action}
                  {e.exitCode !== null ? ` exit=${e.exitCode}` : ''}
                  {e.healthStatus ? ` ${e.healthStatus}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        {payload?.logs && (
          <div>
            <h4 className="text-sm font-semibold text-muted mb-1">{t.lastLogLines}</h4>
            <pre className="bg-terminal text-terminal-fg rounded-lg p-3 text-xs font-mono max-h-80 overflow-auto whitespace-pre-wrap">
              {payload.logs.lines.map((l) => `${l.ts ?? ''} ${l.message}`).join('\n') || t.noLogLines}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
