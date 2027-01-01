'use client';

import { messagesFor, useMessages } from '@/lib/i18n';
import { companion } from '@/lib/i18n/messages/companion';
import { useState, useEffect, useCallback } from 'react';
import { getCompanionUpdateHistory } from '@/lib/api';
import { CompanionUpdateHistory } from '@/lib/types';

interface UpdateHistoryTableProps {
  externalId: string;
}

export function UpdateHistoryTable({ externalId }: UpdateHistoryTableProps) {
  const t = useMessages(companion);
  const [history, setHistory] = useState<CompanionUpdateHistory[]>([]);
  const [loading, setLoading] = useState(true);
  // Kept as a function so that the message follows a language change.
  const [error, setError] = useState<{ text: () => string } | null>(null);
  const [expandedError, setExpandedError] = useState<number | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await getCompanionUpdateHistory(externalId);
      setHistory(data);
    } catch (err) {
      setError({ text: () => messagesFor(companion).historyError });
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [externalId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  if (loading) {
    return <div className="p-4">{t.loading}</div>;
  }

  if (error) {
    return (
      <div className="p-4 bg-danger/5 text-danger rounded">
        {error.text()}
      </div>
    );
  }

  if (history.length === 0) {
    return (
      <div className="p-4 text-center text-muted">
        {t.noUpdates}
      </div>
    );
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'SUCCESS':
        return 'bg-primary/10 text-primary';
      case 'FAILED':
        return 'bg-danger/10 text-danger';
      case 'IN_PROGRESS':
        return 'bg-warning/10 text-warning';
      default:
        return 'bg-soft text-foreground';
    }
  };

  const getTriggerColor = (trigger: string) => {
    switch (trigger) {
      case 'AUTO':
        return 'bg-soft text-foreground';
      case 'MANUAL':
        return 'bg-soft text-foreground';
      case 'SCHEDULED':
        return 'bg-soft text-foreground';
      default:
        return 'bg-soft text-foreground';
    }
  };

  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <table className="w-full">
        <thead className="bg-background border-b border-border">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted">{t.date}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted">{t.from}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted">{t.to}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted">{t.status}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted">{t.trigger}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {history.map((entry) => (
            <tr key={entry.id} className="hover:bg-background">
              <td className="px-4 py-3 text-sm text-foreground">
                {t.dateTime(new Date(entry.executedAt))}
              </td>
              <td className="px-4 py-3 text-sm font-mono text-muted">
                {entry.fromVersion}
              </td>
              <td className="px-4 py-3 text-sm font-mono text-muted">
                {entry.toVersion}
              </td>
              <td className="px-4 py-3 text-sm">
                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${getStatusColor(entry.status)}`}>
                  {entry.status === 'SUCCESS' ? '✓' : entry.status === 'FAILED' ? '✗' : '⟳'} {entry.status}
                </span>
              </td>
              <td className="px-4 py-3 text-sm">
                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${getTriggerColor(entry.triggerType)}`}>
                  {entry.triggerType}
                </span>
              </td>
              {entry.status === 'FAILED' && entry.errorMessage && (
                <td className="px-4 py-3 text-center">
                  <button
                    onClick={() => setExpandedError(expandedError === entry.id ? null : entry.id)}
                    className="text-xs text-muted hover:text-muted"
                  >
                    {expandedError === entry.id ? '▼' : '▶'}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Error Details (expandable) */}
      {expandedError !== null && (
        <div className="border-t border-border bg-danger/5 p-4">
          <p className="text-xs text-muted font-semibold mb-1">{t.errorMessage}</p>
          <p className="text-xs text-danger font-mono">
            {history.find((h) => h.id === expandedError)?.errorMessage}
          </p>
        </div>
      )}
    </div>
  );
}

