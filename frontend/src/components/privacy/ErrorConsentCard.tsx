'use client';

import { useMessages } from '@/lib/i18n';
import { privacy } from '@/lib/i18n/messages/privacy';
import { usePermissions } from '@/lib/auth/permissions';
import { ErrorConsentChoice } from './ErrorConsentChoice';
import { RevokeErrorConsentDialog } from './RevokeErrorConsentDialog';
import { useErrorConsent, useErrorConsentDecision } from './useErrorConsent';

/** Asks existing customers who have not decided yet (Premium, feature key history.errors). */
export function ErrorConsentCard({ hasInstances }: { hasInstances: boolean }) {
  const t = useMessages(privacy);
  const { write } = usePermissions();
  const { data, enabled } = useErrorConsent(hasInstances && write);
  const decision = useErrorConsentDecision(data);

  if (!enabled || data?.status !== 'UNDECIDED') return null;

  return (
    <section aria-label={t.title} className="mb-6 rounded-xl border border-border bg-card p-6">
      <ErrorConsentChoice disabled={decision.pending} onChoose={decision.choose} />
      {!decision.confirming && decision.error && (
        <p role="alert" className="mt-4 text-sm text-danger">{t.saveFailed(decision.error)}</p>
      )}
      {decision.confirming && (
        <RevokeErrorConsentDialog storedErrors={data.storedErrors} pending={decision.pending}
          error={decision.error} onCancel={decision.cancel} onConfirm={decision.confirm} />
      )}
    </section>
  );
}
