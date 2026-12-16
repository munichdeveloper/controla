'use client';

import { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { confirmAlertEmail } from '@/lib/api';

function ConfirmAlertEmail() {
  const token = useSearchParams().get('token');
  const started = useRef(false);
  const [state, setState] = useState<{ status: 'loading' | 'success' | 'error'; text: string }>(
    token ? { status: 'loading', text: '' } : { status: 'error', text: 'Kein Token gefunden' },
  );

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    confirmAlertEmail(token)
      .then((result) => setState({ status: 'success', text: result.address }))
      .catch((err) => setState({ status: 'error', text: err?.message || 'Die Bestätigung ist fehlgeschlagen' }));
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="max-w-md w-full space-y-6 text-center">
        <Brand />
        <h1 className="text-2xl font-semibold text-foreground">Alarm-E-Mail bestätigen</h1>
        {state.status === 'loading' && <p className="text-muted">Bestätige...</p>}
        {state.status === 'success' && (
          <div className="space-y-4">
            <p role="status" className="text-foreground">
              Die Adresse {state.text} ist bestätigt. Sie bekommt ab jetzt Controla-Alarme.
            </p>
            <Link href="/" className="text-sm text-primary hover:underline">Zur Startseite</Link>
          </div>
        )}
        {state.status === 'error' && (
          <div className="space-y-4">
            <p role="alert" className="text-danger">{state.text}</p>
            <p className="text-sm text-muted">
              Fordere in den Alarm-Einstellungen eine neue Bestätigungsmail an.
            </p>
            <Link href="/settings/alerts" className="text-sm text-primary hover:underline">Zu den Alarm-Einstellungen</Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ConfirmAlertEmailPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-muted">Lade...</p>}>
      <ConfirmAlertEmail />
    </Suspense>
  );
}
