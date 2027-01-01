'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getContainerAlertSettings, updateContainerAlertSettings } from '@/lib/api';
import type { ContainerAlertSettings } from '@/lib/types';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { useMessages } from '@/lib/i18n';
import { alerts } from '@/lib/i18n/messages/alerts';

const OPTIONS = [
  { key: 'containerOom', label: 'oom', description: 'oomDescription' },
  { key: 'containerCrashLoop', label: 'crashLoop', description: 'crashLoopDescription' },
  { key: 'containerUnhealthy', label: 'unhealthy', description: 'unhealthyDescription' },
] as const;

/**
 * Alerts for container events detected via the n8n companion (Premium).
 * Rendered only when the backend reports FEATURES.ALERT_CONTAINER_EVENTS.
 * Notifications use the channels configured above.
 */
export function ContainerAlertSettingsCard() {
  const t = useMessages(alerts);
  const { isFeatureEnabled } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.ALERT_CONTAINER_EVENTS);
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ContainerAlertSettings>({ containerOom: false, containerCrashLoop: false, containerUnhealthy: false });
  const [saved, setSaved] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery({
    queryKey: ['containerAlertSettings'],
    queryFn: getContainerAlertSettings,
    enabled,
  });
  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const mutation = useMutation({
    mutationFn: updateContainerAlertSettings,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['containerAlertSettings'] });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
  });

  if (!enabled) return null;

  return (
    <div className="mt-8 bg-card rounded-xl border border-border p-8">
      <h3 className="text-lg font-semibold text-foreground mb-1">{t.containerTitle}</h3>
      <p className="text-sm text-muted mb-6">
        {t.containerIntro}
      </p>
      {loadError && (
        <div className="mb-4 text-sm text-danger">
          {t.loadFailed} {(loadError as Error).message}{' '}
          <button onClick={() => refetch()} className="underline">
            {t.retry}
          </button>
        </div>
      )}
      {isLoading && <p className="mb-4 text-sm text-muted">{t.loading}</p>}
      <div className="space-y-4">
        {OPTIONS.map((option) => (
          <label key={option.key} className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form[option.key]}
              disabled={!data}
              onChange={(e) => setForm((prev) => ({ ...prev, [option.key]: e.target.checked }))}
              className="mt-1 h-4 w-4 text-primary rounded border-border focus:ring-primary"
            />
            <span>
              <span className="block text-sm font-medium text-foreground">{t[option.label]}</span>
              <span className="block text-sm text-muted">{t[option.description]}</span>
            </span>
          </label>
        ))}
      </div>
      {mutation.error && <p className="mt-4 text-sm text-danger">{(mutation.error as Error).message}</p>}
      <div className="mt-6 flex justify-end items-center gap-3">
        {saved && <span className="text-sm text-primary">{t.savedShort}</span>}
        <button
          onClick={() => mutation.mutate(form)}
          disabled={!data || mutation.isPending}
          className="py-2 px-6 rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover disabled:opacity-50"
        >
          {mutation.isPending ? t.saving : t.save}
        </button>
      </div>
    </div>
  );
}
