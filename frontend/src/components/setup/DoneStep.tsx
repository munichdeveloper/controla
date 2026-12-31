'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getAlertSettings } from '@/lib/api';
import { useErrorConsent } from '@/components/privacy/useErrorConsent';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import { FEATURES } from '@/lib/license/features';
import { setupAlertEvents, type StoredAlertSettings } from '@/lib/setup/alerts';
import type { InstanceSummary } from '@/lib/types';
import { errorClass, primaryButtonClass } from './styles';

const CONSENT_TEXT = {
  GRANTED: 'consentGranted',
  DECLINED: 'consentDeclined',
  UNDECIDED: 'consentUndecided',
} as const;

const NEXT_LINKS = [
  { href: '/settings/backups', label: 'setUpBackups' as const, feature: FEATURES.BACKUP_SCHEDULED },
  { href: '/settings/security', label: 'enableTwoFactor' as const, feature: FEATURES.TWO_FACTOR },
];

export function DoneStep({ instances }: { instances: InstanceSummary[] }) {
  const t = useMessages(setup);
  const { isFeatureEnabled } = useLicense();
  const consent = useErrorConsent();
  // The summary shows what the backend has stored, not what was clicked.
  const { data, isFetchedAfterMount } = useQuery({
    queryKey: ['alertSettings'],
    queryFn: getAlertSettings,
    refetchOnMount: 'always',
  });

  if (!isFetchedAfterMount) return <p role="status" className="text-muted">{t.loading}</p>;

  const settings = data as unknown as StoredAlertSettings | undefined;
  const email = settings?.channels?.email;
  const activeEvents = setupAlertEvents().filter((event) => settings?.events?.[event.key]).map((event) => event.label);
  const links = NEXT_LINKS.filter((link) => isFeatureEnabled(link.feature));

  return (
    <div className="space-y-6 break-words">
      <dl className="space-y-4 text-sm">
        <div>
          <dt className="font-medium text-foreground">{t.instanceConnected}</dt>
          {instances.map((instance) => (
            <dd key={instance.id} className="mt-1 text-muted">{instance.name} ({instance.baseUrl})</dd>
          ))}
        </div>
        {settings && (
          <div>
            <dt className="font-medium text-foreground">{email ? t.alertEmailSetUp : t.alertEmailSkipped}</dt>
            <dd className="mt-1 text-muted">
              {email
                ? `${email.address} – ${activeEvents.length ? activeEvents.join(', ') : t.noEventsSelected}`
                : t.alertsNotSetUp}
            </dd>
          </div>
        )}
      </dl>

      {!settings && <div role="alert" className={errorClass}>{t.alertStateLoadFailed}</div>}

      {email?.verified === false && (
        <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          {email.verificationSentAt
            ? t.verificationSent
            : t.verificationNotSent}
        </p>
      )}

      {links.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t.next}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="font-medium text-primary hover:underline">{t[link.label]}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {consent.enabled && (
        <p className="text-sm text-muted">
          {t[CONSENT_TEXT[consent.data?.status ?? 'UNDECIDED']]}.{' '}
          <Link href="/settings/privacy" className="font-medium text-primary hover:underline">{t.privacySettings}</Link>
        </p>
      )}

      <Link href="/" className={`inline-block ${primaryButtonClass}`}>{t.toOverview}</Link>
    </div>
  );
}
