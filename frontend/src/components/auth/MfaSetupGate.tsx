'use client';

import { useAuth } from '@/lib/auth/AuthContext';
import { useMessages } from '@/lib/i18n';
import { security } from '@/lib/i18n/messages/security';
import { TwoFactorSettings } from './TwoFactorSettings';

/** Replaces every protected page while the team requires 2FA that the user has not set up. */
export function MfaSetupGate() {
  const t = useMessages(security);
  const { logout } = useAuth();
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">{t.teamRequiresTitle}</h1>
      <p className="mb-6 text-muted">{t.teamRequiresDescription}</p>
      <TwoFactorSettings />
      <button type="button" onClick={() => void logout()}
        className="rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft">
        {t.signOut}
      </button>
    </div>
  );
}
