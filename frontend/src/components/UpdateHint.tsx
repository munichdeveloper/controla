'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getSystemVersion } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { useLicense } from '@/lib/license/LicenseContext';
import { SYSTEM_UPDATE_CHECK } from '@/lib/license/features';
import { useMessages } from '@/lib/i18n';
import { shell } from '@/lib/i18n/messages/shell';
import { isDismissed, isHintVisible, rememberDismissal, safeReleaseUrl } from '@/lib/updateHint';
import type { SystemVersionInfo } from '@/lib/types';

const ONE_HOUR = 60 * 60 * 1000;

/** Lädt die Systemversion, nur wenn der Feature-Key aktiv und der Nutzer angemeldet ist. */
export function useSystemVersion(): SystemVersionInfo | undefined {
  const { isAuthenticated, user } = useAuth();
  const { isFeatureEnabled } = useLicense();
  // While 2FA has to be set up, the backend rejects this request.
  const enabled = isAuthenticated && !user?.mfaSetupRequired && isFeatureEnabled(SYSTEM_UPDATE_CHECK);
  const { data } = useQuery({
    queryKey: ['system-version'],
    queryFn: getSystemVersion,
    enabled,
    staleTime: ONE_HOUR,
    gcTime: ONE_HOUR,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return enabled ? data : undefined;
}

export function UpdateHintView({ info, onDismiss }: { info: SystemVersionInfo; onDismiss: () => void }) {
  const url = safeReleaseUrl(info.releaseUrl);
  const t = useMessages(shell);
  return (
    <div
      role="status"
      className="border-b border-primary/30 bg-primary/10 text-sm text-primary"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-2 sm:px-8">
        <span>
          {t.updateAvailable(info.latestVersion)}
          {info.currentVersion ? t.updateInstalled(info.currentVersion) : ''}
          {url && (
            <>
              {' · '}
              <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
                {t.releaseNotes}
              </a>
            </>
          )}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.dismissHint}
          className="rounded px-2 py-0.5 hover:bg-primary/20"
        >
          ×
        </button>
      </div>
    </div>
  );
}

export function UpdateHint() {
  const { user } = useAuth();
  const info = useSystemVersion();
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!mounted || !info) return null;
  const dismissed = dismissedVersion === info.latestVersion || isDismissed(info.latestVersion);
  if (!isHintVisible(info, user?.role, dismissed)) return null;

  return (
    <UpdateHintView
      info={info}
      onDismiss={() => {
        rememberDismissal(info.latestVersion as string);
        setDismissedVersion(info.latestVersion);
      }}
    />
  );
}
