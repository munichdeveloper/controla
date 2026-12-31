'use client';

import { useId } from 'react';
import type { ErrorConsentStatus } from '@/lib/types';
import { useMessages } from '@/lib/i18n';
import { privacy } from '@/lib/i18n/messages/privacy';

/** Version of the consent text (lib/i18n/messages/privacy.ts); sent with every decision. Change it together with the text. */
export const ERROR_CONSENT_TEXT_VERSION = '2026-12-30';

// Both answers share one style: neither may look like the recommended one.
const BUTTON = 'w-full rounded-lg border border-primary px-4 py-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Explanation and choice for storing workflow errors. Presentation only: the caller saves the
 * answer (see useErrorConsentDecision). Nothing is preselected.
 */
export function ErrorConsentChoice({ status = 'UNDECIDED', disabled = false, onChoose }: {
  /** Current decision: UNDECIDED offers both answers, otherwise only the change is offered. */
  status?: ErrorConsentStatus;
  disabled?: boolean;
  onChoose: (granted: boolean) => void;
}) {
  const t = useMessages(privacy);
  const titleId = useId();
  const textId = useId();
  const answers = [
    { granted: true, label: status === 'UNDECIDED' ? t.accept : t.grant, shown: status !== 'GRANTED' },
    { granted: false, label: status === 'UNDECIDED' ? t.decline : t.revoke, shown: status !== 'DECLINED' },
  ].filter((answer) => answer.shown);

  return (
    <div role="group" aria-labelledby={titleId} aria-describedby={textId}>
      <h2 id={titleId} className="text-lg font-semibold text-foreground">{t.question}</h2>
      <p id={textId} className="mt-2 text-sm text-muted">
        {t.consentText}
      </p>
      <div className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2">
        {answers.map((answer) => (
          <button key={String(answer.granted)} type="button" disabled={disabled}
            onClick={() => onChoose(answer.granted)} className={BUTTON}>
            {answer.label}
          </button>
        ))}
      </div>
    </div>
  );
}
