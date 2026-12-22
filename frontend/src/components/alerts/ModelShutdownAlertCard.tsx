'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getModelShutdownAlertSettings, updateModelShutdownAlertSettings } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

/**
 * Alert for AI models with a shutdown date (Premium).
 * Rendered only when the backend reports FEATURES.ALERT_MODEL_SHUTDOWN.
 * Notifications use the channels configured above.
 */
export function ModelShutdownAlertCard() {
  const { isFeatureEnabled } = useLicense();
  const featureEnabled = isFeatureEnabled(FEATURES.ALERT_MODEL_SHUTDOWN);
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [saved, setSaved] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery({
    queryKey: ['modelShutdownAlertSettings'],
    queryFn: getModelShutdownAlertSettings,
    enabled: featureEnabled,
  });
  useEffect(() => {
    if (data) setEnabled(data.enabled);
  }, [data]);

  const mutation = useMutation({
    mutationFn: updateModelShutdownAlertSettings,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['modelShutdownAlertSettings'] });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
  });

  if (!featureEnabled) return null;

  return (
    <div className="mt-8 bg-card rounded-xl border border-border p-8">
      <h3 className="text-lg font-semibold text-foreground mb-1">Modellabschaltungen</h3>
      <p className="text-sm text-muted mb-6">
        Benachrichtigt wird über die oben eingerichteten Kanäle, wenn ein KI-Modell in einem Workflow abgeschaltet wird.
      </p>
      {loadError && (
        <div className="mb-4 text-sm text-danger">
          Einstellungen konnten nicht geladen werden: {(loadError as Error).message}{' '}
          <button onClick={() => refetch()} className="underline">
            Erneut versuchen
          </button>
        </div>
      )}
      {isLoading && <p className="mb-4 text-sm text-muted">Lädt…</p>}
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!data}
          onChange={(e) => setEnabled(e.target.checked)}
          className="mt-1 h-4 w-4 text-primary rounded border-border focus:ring-primary"
        />
        <span>
          <span className="block text-sm font-medium text-foreground">Bei Modellabschaltungen benachrichtigen</span>
          <span className="block text-sm text-muted">
            Du wirst 30, 14 und 3 Tage vor dem Abschalttermin benachrichtigt, solange ein Workflow das Modell noch verwendet.
          </span>
        </span>
      </label>
      {mutation.error && <p className="mt-4 text-sm text-danger">{(mutation.error as Error).message}</p>}
      <div className="mt-6 flex justify-end items-center gap-3">
        {saved && <span className="text-sm text-primary">Gespeichert</span>}
        <button
          onClick={() => mutation.mutate({ enabled })}
          disabled={!data || mutation.isPending}
          className="py-2 px-6 rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover disabled:opacity-50"
        >
          {mutation.isPending ? 'Speichere...' : 'Speichern'}
        </button>
      </div>
    </div>
  );
}
