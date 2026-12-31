'use client';

import { Fragment, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getInstanceDiagnostics } from '@/lib/api';
import type { DiagnosticResult } from '@/lib/types';
import { BUTTON_SECONDARY, CARD, CARD_TITLE, CATEGORY_LABEL, STATUS_BADGE, STATUS_LABEL } from '@/lib/diagnostics/format';
import { buildShareReport } from '@/lib/diagnostics/shareReport';
import { formatDate } from '@/lib/utils';
import { ShareReportDialog } from './ShareReportDialog';

function StatusBadge({ status, incomplete }: { status: DiagnosticResult['status']; incomplete?: boolean }) {
  const badge = incomplete ? STATUS_BADGE.WARN : STATUS_BADGE[status];
  return (
    <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full border whitespace-nowrap ${badge}`}>
      {incomplete ? 'Unvollständig' : STATUS_LABEL[status]}
    </span>
  );
}

/**
 * Generic rendering of GET /instances/{id}/diagnostics. Renders every check
 * and conclusion of the connected edition; checks contributed by Premium need
 * no UI of their own.
 */
export function DiagnosticReportPanel({ externalId, baseUrl }: { externalId: string; baseUrl?: string }) {
  const queryClient = useQueryClient();
  const shareButton = useRef<HTMLButtonElement>(null);
  const [shareText, setShareText] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { data: report, isFetching, error } = useQuery({
    queryKey: ['diagnostics', externalId],
    queryFn: () => getInstanceDiagnostics(externalId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const grouped = (report?.checks ?? []).reduce<Record<string, DiagnosticResult[]>>((acc, check) => {
    (acc[check.category] ??= []).push(check);
    return acc;
  }, {});

  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div>
          <h3 className={`${CARD_TITLE} mb-1`}>Diagnosebericht</h3>
          {report && (
            <p className="text-xs text-muted">
              Erstellt {formatDate(report.generatedAt)} · {report.checks.length} Prüfungen · {report.durationMs} ms
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {report && <StatusBadge status={report.overallStatus} />}
          <button
            onClick={() => queryClient.invalidateQueries({ queryKey: ['diagnostics', externalId] })}
            disabled={isFetching}
            className={BUTTON_SECONDARY}
          >
            {isFetching ? 'Prüft…' : 'Diagnose ausführen'}
          </button>
          {report && (
            <button
              ref={shareButton}
              onClick={() => setShareText(buildShareReport(report, baseUrl))}
              disabled={isFetching}
              className={BUTTON_SECONDARY}
            >
              Bericht teilen
            </button>
          )}
        </div>
      </div>

      {shareText !== null && (
        <ShareReportDialog
          initialText={shareText}
          onClose={() => {
            setShareText(null);
            shareButton.current?.focus();
          }}
        />
      )}

      {error && (
        <div className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
          Der Diagnosebericht konnte nicht erstellt werden: {(error as Error).message}
        </div>
      )}

      {!report && isFetching && <p className="text-sm text-muted">Prüfungen laufen…</p>}

      {report?.incomplete && (
        <div className="mb-4 p-3 bg-warning/5 text-warning rounded text-sm">
          {report.incompleteChecks ?? 1} Prüfung(en) nicht abgeschlossen – der Gesamtstatus berücksichtigt nur die abgeschlossenen Prüfungen.
        </div>
      )}

      {report && report.conclusions.length > 0 && (
        <div className="mb-6 space-y-3">
          {report.conclusions.map((conclusion) => (
            <div
              key={conclusion.id}
              className={`p-4 rounded-lg border ${STATUS_BADGE[conclusion.severity]}`}
            >
              <p className="font-semibold text-sm">{conclusion.title}</p>
              <p className="text-sm mt-1">{conclusion.explanation}</p>
            </div>
          ))}
        </div>
      )}

      {report && (
        <div className="space-y-6">
          {Object.entries(grouped).map(([category, checks]) => (
            <div key={category}>
              <h4 className="font-mono text-[10px] uppercase tracking-wide text-muted mb-2">
                {CATEGORY_LABEL[category] ?? category}
              </h4>
              <div className="divide-y divide-border border border-border rounded-lg">
                {checks.map((check) => {
                  const hasDetails = Object.keys(check.details ?? {}).length > 0;
                  const isOpen = !!expanded[check.id];
                  return (
                    <Fragment key={check.id}>
                      <div className="p-3 flex items-start gap-3">
                        <StatusBadge status={check.status} incomplete={check.incomplete} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground">{check.title}</p>
                          <p className="text-sm text-muted">{check.summary}</p>
                          {check.hint && <p className="text-xs text-muted mt-1">{check.hint}</p>}
                        </div>
                        {hasDetails && (
                          <button
                            onClick={() => setExpanded((prev) => ({ ...prev, [check.id]: !isOpen }))}
                            className="text-xs text-primary hover:underline whitespace-nowrap"
                          >
                            {isOpen ? 'Details ausblenden' : 'Details'}
                          </button>
                        )}
                      </div>
                      {hasDetails && isOpen && (
                        <pre className="mx-3 mb-3 p-3 bg-background rounded text-xs font-mono overflow-auto text-muted">
                          {JSON.stringify(check.details, null, 2)}
                        </pre>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
