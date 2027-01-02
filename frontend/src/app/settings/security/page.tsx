'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/lib/auth/AuthContext';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { security } from '@/lib/i18n/messages/security';
import { audit } from '@/lib/i18n/messages/audit';
import { team } from '@/lib/i18n/messages/team';
import { FEATURES } from '@/lib/license/features';
import { TwoFactorSettings } from '@/components/auth/TwoFactorSettings';
import { LoginHistory } from '@/components/auth/LoginHistory';

export default function SecuritySettingsPage() {
  const t = useMessages(security);
  const auditTexts = useMessages(audit);
  const teamTexts = useMessages(team);
  const { logoutAll } = useAuth();
  const { isFeatureEnabled, loading } = useLicense();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const enabled = isFeatureEnabled(FEATURES.SESSION_REVOCATION);
  // With the login history the page has content, so it does not list what is missing.
  const historyEnabled = !loading && isFeatureEnabled(FEATURES.LOGIN_HISTORY);

  const auditEnabled = !loading && isFeatureEnabled(FEATURES.AUDIT_LOG);
  const teamEnabled = !loading && isFeatureEnabled(FEATURES.TEAM_ROLES);

  const handleLogoutAll = async () => {
    if (pending || !enabled || !window.confirm(t.confirmLogoutAll)) return;
    setPending(true);
    setFailed(false);
    try {
      await logoutAll();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow={t.eyebrow} title={t.title} description={t.description} />
      {loading ? <p className="mb-6 text-muted">{t.twoFactorLoading}</p>
        : isFeatureEnabled(FEATURES.TWO_FACTOR) ? <TwoFactorSettings />
        : !historyEnabled && <p className="mb-6 text-muted">{t.twoFactorUnavailable}</p>}
      {(enabled || !historyEnabled) && <section className="max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="sessions-title">
        <h2 id="sessions-title" className="text-lg font-semibold">{t.sessions}</h2>
        {loading ? <p className="mt-2 text-muted">{t.settingsLoading}</p> : enabled ? <>
          <p className="mt-2 text-muted">{t.sessionsDescription}</p>
          {failed && <p role="alert" className="mt-4 text-danger">{t.logoutAllFailed}</p>}
          <button type="button" onClick={handleLogoutAll} disabled={pending}
            className="mt-6 rounded-lg border border-danger px-4 py-2 font-medium text-danger hover:bg-danger/5 disabled:opacity-50">
            {pending ? t.loggingOut : t.logoutAll}
          </button>
        </> : <p className="mt-2 text-muted">{t.logoutAllUnavailable}</p>}
      </section>}
      {historyEnabled && <LoginHistory />}
      {teamEnabled && <section className="mt-6 max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="team-title">
        <h2 id="team-title" className="text-lg font-semibold">{teamTexts.title}</h2>
        <p className="mt-2 text-muted">{teamTexts.description}</p>
        <Link href="/settings/security/team"
          className="mt-4 inline-block rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft">
          {teamTexts.open}
        </Link>
      </section>}
      {auditEnabled && <section className="mt-6 max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="audit-title">
        <h2 id="audit-title" className="text-lg font-semibold">{auditTexts.title}</h2>
        <p className="mt-2 text-muted">{auditTexts.description}</p>
        <Link href="/settings/security/audit-log"
          className="mt-4 inline-block rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft">
          {auditTexts.open}
        </Link>
      </section>}
    </div>
  );
}
