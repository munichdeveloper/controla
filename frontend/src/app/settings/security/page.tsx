'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/lib/auth/AuthContext';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { TwoFactorSettings } from '@/components/auth/TwoFactorSettings';

export default function SecuritySettingsPage() {
  const { logoutAll } = useAuth();
  const { isFeatureEnabled, loading } = useLicense();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = isFeatureEnabled(FEATURES.SESSION_REVOCATION);

  const handleLogoutAll = async () => {
    if (pending || !enabled || !window.confirm('Auf allen Geräten abmelden? Du musst dich danach erneut anmelden.')) return;
    setPending(true);
    setError(null);
    try {
      await logoutAll();
    } catch {
      setError('Abmelden fehlgeschlagen. Bitte versuche es erneut.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Einstellungen" title="Sicherheit" description="Verwalte die Sicherheit deines Kontos." />
      {loading ? <p className="mb-6 text-muted">Zwei-Faktor-Einstellungen werden geladen…</p>
        : isFeatureEnabled(FEATURES.TWO_FACTOR) ? <TwoFactorSettings />
        : <p className="mb-6 text-muted">Die Zwei-Faktor-Anmeldung ist mit diesem Server noch nicht verfügbar.</p>}
      <section className="max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="sessions-title">
        <h2 id="sessions-title" className="text-lg font-semibold">Sitzungen</h2>
        {loading ? <p className="mt-2 text-muted">Einstellungen werden geladen…</p> : enabled ? <>
          <p className="mt-2 text-muted">Beende deine Sitzungen auf allen Geräten, einschließlich dieses Geräts.</p>
          {error && <p role="alert" className="mt-4 text-danger">{error}</p>}
          <button type="button" onClick={handleLogoutAll} disabled={pending}
            className="mt-6 rounded-lg border border-danger px-4 py-2 font-medium text-danger hover:bg-danger/5 disabled:opacity-50">
            {pending ? 'Wird abgemeldet…' : 'Auf allen Geräten abmelden'}
          </button>
        </> : <p className="mt-2 text-muted">Das Abmelden auf allen Geräten ist mit diesem Server noch nicht verfügbar.</p>}
      </section>
    </div>
  );
}
