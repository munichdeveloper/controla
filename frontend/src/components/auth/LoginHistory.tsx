'use client';

import { useQuery } from '@tanstack/react-query';
import { getMyLogins } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { formatDateTimeMedium } from '@/lib/i18n/format';
import { security } from '@/lib/i18n/messages/security';
import type { LoginResultStatus } from '@/lib/types';

const RESULT_LABELS = {
  SUCCESS: 'loginSuccess',
  FAILURE: 'loginFailure',
  BLOCKED: 'loginBlocked',
} as const satisfies Record<LoginResultStatus, string>;

/** Own latest sign-ins in the order of the backend. Render only with security.login-history. */
export function LoginHistory() {
  const t = useMessages(security);
  const { data, isError, refetch } = useQuery({ queryKey: ['myLogins'], queryFn: getMyLogins });

  return (
    <section className="mt-6 max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="logins-title">
      <h2 id="logins-title" className="text-lg font-semibold">{t.loginsTitle}</h2>
      {data ? data.length === 0 ? <p className="mt-2 text-muted">{t.loginsEmpty}</p> : (
        <ul className="mt-2 divide-y divide-border">
          {data.map((entry, index) => (
            // Stacked on phones, one row per entry from sm on.
            <li key={index} className="py-3 text-sm">
              <dl className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <dt className="sr-only">{t.loginTime}</dt>
                  <dd>{formatDateTimeMedium(new Date(entry.occurredAt))}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="sr-only">{t.loginIp}</dt>
                  <dd className="break-all font-mono text-muted">{entry.ip || '–'}</dd>
                </div>
                <div className="min-w-0 sm:text-right">
                  <dt className="sr-only">{t.loginResult}</dt>
                  <dd className={entry.result === 'SUCCESS' ? undefined : 'font-medium text-danger'}>
                    {t[RESULT_LABELS[entry.result]]}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : isError ? (
        <div className="mt-2">
          <p role="alert" className="text-danger">{t.loginsFailed}</p>
          <button type="button" onClick={() => void refetch()}
            className="mt-3 rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft">
            {t.loginsRetry}
          </button>
        </div>
      ) : <p role="status" className="mt-2 text-muted">{t.loginsLoading}</p>}
      <p className="mt-4 border-t border-border pt-4 text-sm text-muted">{t.loginsUnknownHint}</p>
    </section>
  );
}
