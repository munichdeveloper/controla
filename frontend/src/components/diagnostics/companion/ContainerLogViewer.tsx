'use client';

import { useMessages } from '@/lib/i18n';
import { diagnostics } from '@/lib/i18n/messages/diagnostics';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { downloadCompanionLogs, getCompanionLogs, saveBlob } from '@/lib/api';
import { BUTTON_SECONDARY, CARD, CARD_TITLE, SELECT } from '@/lib/diagnostics/format';

const TAILS = [200, 500, 1000, 5000];
const RANGES = ['15m', '1h', '6h', '24h', '7d'] as const;

interface Props {
  externalId: string;
  service: string;
}

export function ContainerLogViewer({ externalId, service }: Props) {
  const t = useMessages(diagnostics);
  const rangeLabel: Record<(typeof RANGES)[number], string> = {
    '15m': t.minutes(15), '1h': t.hours(1), '6h': t.hours(6), '24h': t.hours(24), '7d': t.days(7),
  };
  const [tail, setTail] = useState(500);
  const [since, setSince] = useState('1h');
  const [filter, setFilter] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['companionLogs', externalId, service, tail, since],
    queryFn: () => getCompanionLogs(externalId, { service, tail, since }),
  });

  const findingsByLine = useMemo(() => {
    const map = new Map<number, string>();
    (data?.findings ?? []).forEach((f) => map.set(f.line, `${f.title}: ${f.hint}`));
    return map;
  }, [data]);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (data?.lines ?? [])
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => !needle || line.message.toLowerCase().includes(needle));
  }, [data, filter]);

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      saveBlob(await downloadCompanionLogs(externalId, { service, tail, since }), `${externalId}-${service}.log`);
    } catch (err) {
      setDownloadError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 className={`${CARD_TITLE} mb-0`}>Logs: {service}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <select value={since} onChange={(e) => setSince(e.target.value)} className={SELECT} aria-label={t.period}>
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {rangeLabel[r]}
              </option>
            ))}
          </select>
          <select value={tail} onChange={(e) => setTail(Number(e.target.value))} className={SELECT} aria-label={t.linesLabel}>
            {TAILS.map((count) => (
              <option key={count} value={count}>
                {t.lines(count)}
              </option>
            ))}
          </select>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t.filterPlaceholder}
            aria-label={t.filterLabel}
            className={`${SELECT} w-40`}
          />
          <button onClick={() => refetch()} disabled={isFetching} className={BUTTON_SECONDARY}>
            {isFetching ? t.loading : t.refresh}
          </button>
          <button onClick={download} disabled={downloading} className={BUTTON_SECONDARY}>
            {downloading ? t.loading : t.download}
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-danger mb-2">{t.logsFailed} {(error as Error).message}</p>}
      {downloadError && <p className="text-sm text-danger mb-2">{downloadError}</p>}

      {data && data.findings.length > 0 && (
        <div className="mb-3 space-y-2">
          {data.findings.slice(0, 5).map((f) => (
            <div key={`${f.patternId}-${f.line}`} className={`p-3 rounded text-sm ${f.severity === 'FAIL' ? 'bg-danger/5 text-danger' : 'bg-warning/5 text-warning'}`}>
              <span className="font-semibold">{f.title}</span> – {f.hint}
            </div>
          ))}
        </div>
      )}

      <div className="bg-terminal text-terminal-fg rounded-lg p-3 font-mono text-xs max-h-[28rem] overflow-auto">
        {data && visible.length === 0 && <p className="text-terminal-muted">{t.noLogsShown(filter)}</p>}
        {visible.map(({ line, index }) => (
          <div
            key={index}
            title={findingsByLine.get(index)}
            className={`whitespace-pre-wrap ${findingsByLine.has(index) ? 'bg-terminal-err/15 text-terminal-err' : line.stream === 'stderr' ? 'text-terminal-warn' : 'text-terminal-fg'}`}
          >
            <span className="text-terminal-muted">{line.ts ? line.ts.replace('T', ' ').slice(0, 23) : ''} </span>
            {line.message}
          </div>
        ))}
      </div>
      {data && (
        <p className="text-xs text-muted mt-2">
          {t.lines(data.lines.length)}{data.truncated ? t.truncated : ''}
          {data.redacted ? (
            t.redacted
          ) : (
            <span className="text-warning">{t.notRedacted}</span>
          )}
        </p>
      )}
    </div>
  );
}
