'use client';

import { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { confirmAlertEmail } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

function ConfirmAlertEmail() {
  const token = useSearchParams().get('token');
  const started = useRef(false);
  const t = useMessages(auth);
  // `text` is the confirmed address or a backend message; fixed texts are chosen while rendering.
  const [state, setState] = useState<{ status: 'loading' | 'success' | 'error'; text: string }>(
    token ? { status: 'loading', text: '' } : { status: 'error', text: '' },
  );

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    confirmAlertEmail(token)
      .then((result) => setState({ status: 'success', text: result.address }))
      .catch((err) => setState({ status: 'error', text: err?.message || '' }));
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="max-w-md w-full space-y-6 text-center">
        <Brand />
        <h1 className="text-2xl font-semibold text-foreground">{t.alertEmailTitle}</h1>
        {state.status === 'loading' && <p className="text-muted">{t.confirming}</p>}
        {state.status === 'success' && (
          <div className="space-y-4">
            <p role="status" className="text-foreground">
              {t.alertEmailConfirmed(state.text)}
            </p>
            <Link href="/" className="text-sm text-primary hover:underline">{t.toHome}</Link>
          </div>
        )}
        {state.status === 'error' && (
          <div className="space-y-4">
            <p role="alert" className="text-danger">{state.text || (token ? t.confirmationFailed : t.noToken)}</p>
            <p className="text-sm text-muted">
              {t.requestNewConfirmation}
            </p>
            <Link href="/settings/alerts" className="text-sm text-primary hover:underline">{t.toAlertSettings}</Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ConfirmAlertEmailPage() {
  const t = useMessages(auth);
  return (
    <Suspense fallback={<p className="p-8 text-center text-muted">{t.loading}</p>}>
      <ConfirmAlertEmail />
    </Suspense>
  );
}
