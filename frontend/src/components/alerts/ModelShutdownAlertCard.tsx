'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getModelShutdownAlertSettings, updateModelShutdownAlertSettings } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

/**
 * Alert before AI models in use are shut down (Premium).
 * Rendered, and the endpoint queried, only when the backend reports FEATURES.ALERT_MODEL_SHUTDOWN.
 */
export function ModelShutdownAlertCard() {
  const { isFeatureEnabled } = useLicense();
  if (!isFeatureEnabled(FEATURES.ALERT_MODEL_SHUTDOWN)) return null;
  return <ModelShutdownAlertForm />;
}

function ModelShutdownAlertForm() {
  const queryClient = useQueryClient();
  // null = untouched, the switch shows the loaded value
  const [draft, setDraft] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery({
    queryKey: ['modelShutdownAlertSettings'],
    queryFn: getModelShutdownAlertSettings,
  });
  const checked = draft ?? data?.enabled ?? false;

  const mutation = useMutation({
    mutationFn: updateModelShutdownAlertSettings,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['modelShutdownAlertSettings'] });
      setDraft(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
  });

  return (
    <div className="mt-8 bg-card rounded-xl border border-border p-8">
      <h3 className="text-lg font-semibold text-foreground mb-1">KI-Modell-Abschaltungen</h3>
      <p className="text-sm text-muted mb-6">
        Warnt vor der Abschaltung von KI-Modellen, die deine Workflows nutzen: 30, 14 und 3 Tage vorher.
        Benachrichtigt wird über die oben eingerichteten Kanäle.
      </p>
      {loadError && (
        <div role="alert" className="mb-4 text-sm text-danger">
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
          checked={checked}
          disabled={!data}
          onChange={(e) => setDraft(e.target.checked)}
          className="mt-1 h-4 w-4 text-primary rounded border-border focus:ring-primary"
        />
        <span>
          <span className="block text-sm font-medium text-foreground">Vor Modell-Abschaltungen warnen</span>
          <span className="block text-sm text-muted">
            Eine Meldung 30, 14 und 3 Tage vor dem Abschalttermin eines genutzten Modells.
          </span>
        </span>
      </label>
      {mutation.error && <p role="alert" className="mt-4 text-sm text-danger">{(mutation.error as Error).message}</p>}
      <div className="mt-6 flex justify-end items-center gap-3">
        {saved && <span className="text-sm text-primary">Gespeichert</span>}
        <button
          onClick={() => mutation.mutate({ enabled: checked })}
          disabled={!data || mutation.isPending}
          className="py-2 px-6 rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover disabled:opacity-50"
        >
          {mutation.isPending ? 'Speichere...' : 'Speichern'}
        </button>
      </div>
    </div>
  );
}
