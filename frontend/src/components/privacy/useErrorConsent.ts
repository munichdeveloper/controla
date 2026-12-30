'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorConsent, updateErrorConsent } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import type { ErrorConsent } from '@/lib/types';
import { ERROR_CONSENT_TEXT_VERSION } from './ErrorConsentChoice';

/** Shared cache entry: the setup wizard and the overview card read the same consent. */
export const QUERY_KEY = ['errorConsent'];

/** Current consent. Loads nothing without the feature key or while `active` is false. */
export function useErrorConsent(active = true) {
  const { isFeatureEnabled } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.HISTORY_ERRORS) && active;
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: getErrorConsent, enabled });
  return { ...query, enabled };
}

/**
 * Saves an answer. Declining asks for confirmation first when it revokes a consent or
 * deletes stored errors. The shown state only changes once the backend has confirmed it.
 */
export function useErrorConsentDecision(consent: ErrorConsent | undefined) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const mutation = useMutation({
    mutationFn: (granted: boolean) => updateErrorConsent({ granted, textVersion: ERROR_CONSENT_TEXT_VERSION }),
    onSuccess: (saved, granted) => {
      queryClient.setQueryData(QUERY_KEY, saved);
      if (!granted && confirming) setRevoked(true);
      setConfirming(false);
    },
  });

  const choose = (granted: boolean) => {
    if (!consent || mutation.isPending) return;
    mutation.reset();
    setRevoked(false);
    if (!granted && (consent.status === 'GRANTED' || consent.storedErrors > 0)) setConfirming(true);
    else mutation.mutate(granted);
  };

  return {
    choose,
    pending: mutation.isPending,
    error: mutation.error?.message,
    revoked,
    confirming,
    confirm: () => { if (!mutation.isPending) mutation.mutate(false); },
    cancel: () => { mutation.reset(); setConfirming(false); },
  };
}
