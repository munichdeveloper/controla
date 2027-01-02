'use client';

import { useQuery } from '@tanstack/react-query';
import { getTeamSecurity } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { security } from '@/lib/i18n/messages/security';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

function Notice() {
  const t = useMessages(security);
  const { data } = useQuery({
    queryKey: ['team', 'security'], queryFn: getTeamSecurity, retry: false, refetchOnMount: 'always',
  });
  if (data?.mfaRequired !== true) return null;
  return <p role="alert" className="text-danger">{t.teamRequiresDisableNotice}</p>;
}

/** Warns before disabling the own 2FA. Without security.mfa-enforce there is no request. */
export function TeamRequiresMfaNotice() {
  const { isFeatureEnabled } = useLicense();
  return isFeatureEnabled(FEATURES.MFA_ENFORCE) ? <Notice /> : null;
}
