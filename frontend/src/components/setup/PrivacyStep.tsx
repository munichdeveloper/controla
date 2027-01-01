'use client';

import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateErrorConsent } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import { ERROR_CONSENT_TEXT_VERSION, ErrorConsentChoice } from '@/components/privacy/ErrorConsentChoice';
import { QUERY_KEY, useErrorConsent } from '@/components/privacy/useErrorConsent';
import { errorClass, primaryButtonClass, secondaryButtonClass } from './styles';

/** Asks for the workflow-error consent during setup. Text and choice come from components/privacy. */
export function PrivacyStep({ onDone, onLater }: { onDone: () => void; onLater: () => void }) {
  const t = useMessages(setup);
  const consent = useErrorConsent();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (granted: boolean) => updateErrorConsent({ granted, textVersion: ERROR_CONSENT_TEXT_VERSION }),
    // The cache takes the saved state so the overview card and settings page do not ask again.
    onSuccess: (saved) => queryClient.setQueryData(QUERY_KEY, saved),
  });

  const status = consent.data?.status;
  // Decided already (after a save, or in another tab): nothing to ask here, move on.
  useEffect(() => {
    if (status && status !== 'UNDECIDED') onDone();
  }, [status, onDone]);

  if (consent.isError && !consent.data) {
    return (
      <div className="space-y-4">
        <div role="alert" className={errorClass}>
          {t.consentLoadFailed(consent.error?.message ?? '')}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={primaryButtonClass} onClick={() => void consent.refetch()}>{t.retry}</button>
          <button type="button" className={secondaryButtonClass} onClick={onLater}>{t.decideLater}</button>
        </div>
      </div>
    );
  }

  if (status !== 'UNDECIDED') return <p role="status" className="text-muted">{t.loading}</p>;

  return (
    <div className="space-y-4">
      <ErrorConsentChoice disabled={save.isPending} onChoose={(granted) => save.mutate(granted)} />
      {save.isError && (
        <div className="space-y-4">
          <div role="alert" className={errorClass}>{t.consentSaveFailed(save.error.message)}</div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primaryButtonClass} disabled={save.isPending}
              onClick={() => { if (save.variables !== undefined) save.mutate(save.variables); }}>{t.retry}</button>
            <button type="button" className={secondaryButtonClass} disabled={save.isPending} onClick={onLater}>{t.decideLater}</button>
          </div>
        </div>
      )}
    </div>
  );
}
