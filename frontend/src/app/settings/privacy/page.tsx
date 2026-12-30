'use client';

import { PageHeader } from '@/components/PageHeader';
import { ErrorConsentChoice } from '@/components/privacy/ErrorConsentChoice';
import { RevokeErrorConsentDialog } from '@/components/privacy/RevokeErrorConsentDialog';
import { useErrorConsent, useErrorConsentDecision } from '@/components/privacy/useErrorConsent';
import { useLicense } from '@/lib/license/LicenseContext';
import type { ErrorConsentStatus } from '@/lib/types';

const STATUS_LABELS: Record<ErrorConsentStatus, string> = {
  UNDECIDED: 'Noch nicht entschieden',
  GRANTED: 'Zugestimmt',
  DECLINED: 'Abgelehnt',
};

export default function PrivacySettingsPage() {
  const { loading } = useLicense();
  const { data, enabled, error, refetch } = useErrorConsent();
  const decision = useErrorConsentDecision(data);

  if (loading) return <p role="status" className="text-muted">Wird geladen…</p>;
  if (!enabled) return null;

  return (
    <div>
      <PageHeader eyebrow="Einstellungen" title="Datenschutz" description="Entscheide, welche Daten Controla speichert." />
      {decision.revoked && (
        <p role="status" className="mb-6 text-primary">Zustimmung widerrufen. Die gespeicherten Fehler wurden gelöscht.</p>
      )}
      {!data && !error && <p role="status" className="text-muted">Wird geladen…</p>}
      {!data && error && (
        <p role="alert" className="text-danger">
          Einstellungen konnten nicht geladen werden: {error.message}{' '}
          <button type="button" onClick={() => refetch()} className="underline">Erneut versuchen</button>
        </p>
      )}
      {data && (
        <section className="max-w-2xl rounded-xl border border-border bg-card p-6">
          <ErrorConsentChoice status={data.status} disabled={decision.pending} onChoose={decision.choose} />
          {!decision.confirming && decision.error && (
            <p role="alert" className="mt-4 text-sm text-danger">Speichern fehlgeschlagen: {decision.error}</p>
          )}
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-border pt-4 text-sm">
            <dt className="text-muted">Aktueller Stand</dt>
            <dd>{STATUS_LABELS[data.status]}</dd>
            <dt className="text-muted">Entschieden am</dt>
            <dd>{data.decidedAt
              ? new Date(data.decidedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
              : '–'}</dd>
            <dt className="text-muted">Gespeicherte Fehler</dt>
            <dd>{data.storedErrors}</dd>
          </dl>
        </section>
      )}
      {data && decision.confirming && (
        <RevokeErrorConsentDialog storedErrors={data.storedErrors} pending={decision.pending}
          error={decision.error} onCancel={decision.cancel} onConfirm={decision.confirm} />
      )}
    </div>
  );
}
