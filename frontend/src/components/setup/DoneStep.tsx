'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getAlertSettings } from '@/lib/api';
import { useErrorConsent } from '@/components/privacy/useErrorConsent';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { SETUP_ALERT_EVENTS, type StoredAlertSettings } from '@/lib/setup/alerts';
import type { InstanceSummary } from '@/lib/types';
import { errorClass, primaryButtonClass } from './styles';

const CONSENT_TEXT = {
  GRANTED: 'Workflow-Fehler werden gespeichert',
  DECLINED: 'Workflow-Fehler werden nicht gespeichert',
  UNDECIDED: 'Workflow-Fehler: noch nicht entschieden',
} as const;

const NEXT_LINKS = [
  { href: '/settings/backups', label: 'Backups einrichten', feature: FEATURES.BACKUP_SCHEDULED },
  { href: '/settings/security', label: 'Zwei-Faktor-Anmeldung aktivieren', feature: FEATURES.TWO_FACTOR },
];

export function DoneStep({ instances }: { instances: InstanceSummary[] }) {
  const { isFeatureEnabled } = useLicense();
  const consent = useErrorConsent();
  // The summary shows what the backend has stored, not what was clicked.
  const { data, isFetchedAfterMount } = useQuery({
    queryKey: ['alertSettings'],
    queryFn: getAlertSettings,
    refetchOnMount: 'always',
  });

  if (!isFetchedAfterMount) return <p role="status" className="text-muted">Wird geladen…</p>;

  const settings = data as unknown as StoredAlertSettings | undefined;
  const email = settings?.channels?.email;
  const activeEvents = SETUP_ALERT_EVENTS.filter((event) => settings?.events?.[event.key]).map((event) => event.label);
  const links = NEXT_LINKS.filter((link) => isFeatureEnabled(link.feature));

  return (
    <div className="space-y-6 break-words">
      <dl className="space-y-4 text-sm">
        <div>
          <dt className="font-medium text-foreground">n8n-Instanz verbunden</dt>
          {instances.map((instance) => (
            <dd key={instance.id} className="mt-1 text-muted">{instance.name} ({instance.baseUrl})</dd>
          ))}
        </div>
        {settings && (
          <div>
            <dt className="font-medium text-foreground">{email ? 'Alarm-E-Mail eingerichtet' : 'Alarm-E-Mail übersprungen'}</dt>
            <dd className="mt-1 text-muted">
              {email
                ? `${email.address} – ${activeEvents.length ? activeEvents.join(', ') : 'keine Ereignisse ausgewählt'}`
                : 'Noch nicht eingerichtet. Du kannst das jederzeit unter Alerts nachholen.'}
            </dd>
          </div>
        )}
      </dl>

      {!settings && <div role="alert" className={errorClass}>Der Stand der Alarme konnte nicht geladen werden.</div>}

      {email?.verified === false && (
        <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          {email.verificationSentAt
            ? 'Wir haben dir eine Bestätigungsmail geschickt. Alarme kommen erst nach der Bestätigung.'
            : 'Die Bestätigungsmail konnte nicht gesendet werden. Du kannst sie unter Alerts erneut anfordern.'}
        </p>
      )}

      {links.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-foreground">Als Nächstes</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="font-medium text-primary hover:underline">{link.label}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {consent.enabled && (
        <p className="text-sm text-muted">
          {CONSENT_TEXT[consent.data?.status ?? 'UNDECIDED']}.{' '}
          <Link href="/settings/privacy" className="font-medium text-primary hover:underline">Datenschutz-Einstellungen</Link>
        </p>
      )}

      <Link href="/" className={`inline-block ${primaryButtonClass}`}>Zur Instanzübersicht</Link>
    </div>
  );
}
