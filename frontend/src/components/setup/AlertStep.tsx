'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAlertSettings, updateAlertSettings } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import { buildSetupAlertPayload, visibleAlertEvents, type AlertEventKey, type StoredAlertSettings } from '@/lib/setup/alerts';
import type { AlertSettings } from '@/lib/types';
import { errorClass, inputClass, primaryButtonClass, secondaryButtonClass } from './styles';

export function AlertStep({ onDone }: { onDone: () => void }) {
  const t = useMessages(setup);
  const { data, error, isFetchedAfterMount } = useQuery({
    queryKey: ['alertSettings'],
    queryFn: getAlertSettings,
    refetchOnMount: 'always',
  });

  if (!isFetchedAfterMount) return <p role="status" className="text-muted">{t.loading}</p>;
  if (!data) {
    return (
      <div className="space-y-4">
        <div role="alert" className={errorClass}>{t.alertsLoadFailed(error?.message ?? '')}</div>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>{t.skip}</button>
      </div>
    );
  }
  return <AlertForm settings={data as unknown as StoredAlertSettings} onDone={onDone} />;
}

function AlertForm({ settings, onDone }: { settings: StoredAlertSettings; onDone: () => void }) {
  const t = useMessages(setup);
  const { user } = useAuth();
  const { isFeatureEnabled } = useLicense();
  const queryClient = useQueryClient();
  const events = visibleAlertEvents(isFeatureEnabled);
  const [email, setEmail] = useState(() => (settings.channels?.email ?? settings.pausedEmail)?.address || user?.email || '');
  // Every offered event is preselected.
  const [selection, setSelection] = useState<Record<AlertEventKey, boolean>>({
    instanceOffline: true, workflowError: true, invalidApiKey: true,
  });

  const mutation = useMutation({
    mutationFn: () => {
      const payload = buildSetupAlertPayload(settings, email, selection, events.map((event) => event.key));
      return updateAlertSettings(payload as unknown as AlertSettings);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['alertSettings'], saved);
      onDone();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!mutation.isPending) mutation.mutate();
  };

  return (
    <form method="post" onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted">{t.alertsIntro}</p>
      <div>
        <label htmlFor="setup-email" className="mb-1 block text-sm font-medium text-muted">{t.alertEmail}</label>
        <input id="setup-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          className={inputClass} placeholder="alerts@example.com" />
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium text-foreground">{t.events}</legend>
        {events.map((event) => (
          <div key={event.key} className="flex items-start gap-3 text-sm">
            <input id={`setup-${event.key}`} type="checkbox" checked={selection[event.key]}
              onChange={(e) => setSelection((old) => ({ ...old, [event.key]: e.target.checked }))}
              aria-describedby={`setup-${event.key}-description`} className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary" />
            <div className="min-w-0">
              <label htmlFor={`setup-${event.key}`} className="font-medium text-foreground">{event.label}</label>
              <p id={`setup-${event.key}-description`} className="text-muted">{event.description}</p>
            </div>
          </div>
        ))}
      </fieldset>

      {mutation.isError && (
        <div role="alert" className={errorClass}>{t.saveFailed(mutation.error.message)}</div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <button type="submit" disabled={mutation.isPending} className={primaryButtonClass}>
          {mutation.isPending ? t.saving : t.saveAndContinue}
        </button>
        <button type="button" disabled={mutation.isPending} onClick={onDone} className={secondaryButtonClass}>{t.skip}</button>
      </div>
    </form>
  );
}
