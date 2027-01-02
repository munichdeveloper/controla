'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { FEATURES, AUTH_EMAIL_LOGIN } from '@/lib/license/features';
import { mfaExpiredMessage } from '@/lib/auth/errors';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';
import { submitLoginStep, submitTenantStep, type MfaChallenge, type TenantSelection } from '@/lib/auth/flows';
import { useLicense } from '@/lib/license/LicenseContext';
import { editionLabel } from '@/lib/license/edition';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { MfaCodeStep } from '@/components/auth/MfaCodeStep';
import { TenantStep } from '@/components/auth/TenantStep';
import { Skeleton } from '@/components/Skeleton';
import { ApiConnectionToast } from '@/components/ApiConnectionToast';

export default function LoginPage() {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  // Stored as a function so that a shown message follows a language change.
  const [error, setError] = useState<(() => string) | null>(null);
  const t = useMessages(auth);
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [selection, setSelection] = useState<TenantSelection | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // A new object moves the focus to the heading once the step is rendered.
  const [headingFocus, setHeadingFocus] = useState<object | null>(null);
  const { login, loginTwoFactor, loginTenant } = useAuth();
  const { license, isPremium, isFeatureEnabled, loading: licenseLoading } = useLicense();
  // auth.emailLogin (Premium, behaviour only): login with e-mail instead of user name.
  const emailLogin = isFeatureEnabled(AUTH_EMAIL_LOGIN);
  const router = useRouter();
  const licenseReady = !licenseLoading && !!license;
  // Before hydration, React cannot prevent native form submissions.
  // Only attach the controls to a form once the license has loaded.
  const FormContainer = licenseReady ? 'form' : 'div';

  const resetChallenge = () => {
    setChallenge(null);
    setPassword('');
    setCode('');
    setRecovery(false);
    setSelection(null);
  };

  useEffect(() => {
    if (headingFocus) headingRef.current?.focus();
  }, [headingFocus]);

  useEffect(() => {
    if (!challenge) return;
    const timer = setTimeout(() => {
      setChallenge(null);
      setPassword('');
      setCode('');
      setRecovery(false);
      setError(() => mfaExpiredMessage);
    }, Math.max(0, challenge.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [challenge]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !licenseReady || selection) return;

    setError(null);
    setLoading(true);
    try {
      const result = await submitLoginStep({
        challenge, username, password, code,
        twoFactorAvailable: license?.features[FEATURES.TWO_FACTOR] === true,
      }, { login, loginTwoFactor });
      switch (result.kind) {
        case 'done':
          resetChallenge();
          router.push('/');
          break;
        case 'tenants':
          resetChallenge();
          setSelection(result.selection);
          setHeadingFocus({});
          break;
        case 'challenge':
          setPassword('');
          setCode('');
          setRecovery(false);
          setChallenge(result.challenge);
          break;
        case 'expired':
          resetChallenge();
          setError(() => mfaExpiredMessage);
          break;
        case 'error':
          if (result.clearPassword) setPassword('');
          setError(() => result.localize);
          break;
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTenant = async (tenantId: string) => {
    if (loading || !selection) return;

    setError(null);
    setLoading(true);
    try {
      const result = await submitTenantStep({ selection, tenantId }, { loginTenant });
      if (result.kind === 'done') {
        // The selection stays visible until the navigation, like the other steps.
        router.push('/');
        return;
      }
      if (result.kind === 'expired') resetChallenge();
      setError(() => result.localize);
      // The disabled buttons have lost the focus.
      setHeadingFocus({});
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8 transition-colors duration-200">
      <ApiConnectionToast />
      <div className="max-w-md w-full space-y-8">
        <div>
          <div className="flex justify-center">
            <Brand className="text-2xl" />
          </div>
          <div className="mt-2 text-center text-sm text-muted flex justify-center">
            {licenseLoading ? (
              <Skeleton className="h-5 w-32" />
            ) : isPremium ? (
              <span className="font-semibold text-primary">
                {editionLabel(license, isPremium)}
              </span>
            ) : (
              license?.edition || 'Community Edition'
            )}
          </div>
        </div>
        <div className="bg-card shadow-panel border border-border rounded-2xl p-8">
          <div className="mb-6 text-center">
            <h3 ref={headingRef} tabIndex={-1} className="text-lg font-medium text-foreground">
              {selection ? t.chooseTenant : challenge ? t.twoFactorSignIn : t.signIn}
            </h3>
          </div>

          <FormContainer method={licenseReady ? 'post' : undefined} onSubmit={handleSubmit}>
            <fieldset className="space-y-6" disabled={!licenseReady || loading}>
              {error && (
                <div role="alert" className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg text-sm">
                  {error()}
                </div>
              )}

              {selection ? <TenantStep tenants={selection.tenants} onSelect={handleSelectTenant}
                onBack={() => { resetChallenge(); setError(null); setHeadingFocus({}); }} />
              : challenge ? <MfaCodeStep recovery={recovery} code={code} disabled={loading}
                onCodeChange={setCode} onBack={() => { resetChallenge(); setError(null); }}
                onToggleRecovery={() => { setRecovery(!recovery); setCode(''); setError(null); }} />
              : <>
                <div>
                  <label htmlFor="username" className="block text-sm font-medium text-muted mb-1">
                    {licenseLoading ? <Skeleton className="h-4 w-24" /> : (emailLogin ? t.email : t.username)}
                  </label>
                  <input
                    id="username"
                    name="username"
                    type={emailLogin ? 'email' : 'text'}
                    required
                    disabled={!emailLogin || licenseLoading}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={`mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm ${!emailLogin && !licenseLoading ? ' text-muted cursor-not-allowed' : ''}`}
                    placeholder={licenseLoading ? '' : (emailLogin ? 'name@example.com' : 'admin')}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="password" className="block text-sm font-medium text-muted">
                      {t.password}
                    </label>
                    <Link
                      href="/forgot-password"
                      className="text-xs text-primary hover:text-primary transition-colors"
                    >
                      {t.forgotPasswordLink}
                    </Link>
                  </div>
                  <input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm"
                  />
                </div>
              </>}

              {!selection && <button
                type={licenseReady ? 'submit' : 'button'}
                disabled={loading || !licenseReady}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? t.loading : challenge ? t.confirmCode : t.signIn}
              </button>}
            </fieldset>
          </FormContainer>
        </div>
      </div>
    </div>
  );
}
