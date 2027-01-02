'use client';

import { PageHeader } from '@/components/PageHeader';
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice';
import { usePermissions } from '@/lib/auth/permissions';
import { ErrorConsentChoice } from '@/components/privacy/ErrorConsentChoice';
import { RevokeErrorConsentDialog } from '@/components/privacy/RevokeErrorConsentDialog';
import { useErrorConsent, useErrorConsentDecision } from '@/components/privacy/useErrorConsent';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { privacy } from '@/lib/i18n/messages/privacy';
import { formatDateTimeMedium } from '@/lib/i18n/format';
import type { ErrorConsentStatus } from '@/lib/types';

const STATUS_LABELS = {
  UNDECIDED: 'statusUndecided',
  GRANTED: 'statusGranted',
  DECLINED: 'statusDeclined',
} as const satisfies Record<ErrorConsentStatus, string>;

export default function PrivacySettingsPage() {
  const t = useMessages(privacy);
  const { loading } = useLicense();
  const { write } = usePermissions();
  const { data, enabled, error, refetch } = useErrorConsent();
  const decision = useErrorConsentDecision(data);

  if (loading) return <p role="status" className="text-muted">{t.loading}</p>;
  if (!enabled) return null;

  return (
    <div>
      <PageHeader eyebrow={t.eyebrow} title={t.title} description={t.description} />
      <ReadOnlyNotice />
      {decision.revoked && (
        <p role="status" className="mb-6 text-primary">{t.revoked}</p>
      )}
      {!data && !error && <p role="status" className="text-muted">{t.loading}</p>}
      {!data && error && (
        <p role="alert" className="text-danger">
          {t.loadFailed} {error.message}{' '}
          <button type="button" onClick={() => refetch()} className="underline">{t.retry}</button>
        </p>
      )}
      {data && (
        <section className="max-w-2xl rounded-xl border border-border bg-card p-6">
          <ErrorConsentChoice status={data.status} disabled={!write || decision.pending} onChoose={decision.choose} />
          {!decision.confirming && decision.error && (
            <p role="alert" className="mt-4 text-sm text-danger">{t.saveFailed(decision.error)}</p>
          )}
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-border pt-4 text-sm">
            <dt className="text-muted">{t.statusLabel}</dt>
            <dd>{t[STATUS_LABELS[data.status]]}</dd>
            <dt className="text-muted">{t.decidedAt}</dt>
            <dd>{data.decidedAt
              ? formatDateTimeMedium(new Date(data.decidedAt))
              : '–'}</dd>
            <dt className="text-muted">{t.storedErrors}</dt>
            <dd>{data.storedErrors}</dd>
            {typeof data.retentionDays === 'number' && <>
              <dt className="text-muted">{t.retention}</dt>
              <dd>{t.retentionDays(data.retentionDays)}</dd>
            </>}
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
