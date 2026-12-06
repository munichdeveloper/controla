'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { ApiError } from '@/lib/api';
import { FEATURES } from '@/lib/license/features';
import { authErrorMessage, MFA_EXPIRED_MESSAGE, MFA_LIFETIME_MS } from '@/lib/auth/errors';
import { useLicense } from '@/lib/license/LicenseContext';
import { editionLabel } from '@/lib/license/edition';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { Skeleton } from '@/components/Skeleton';
import { ApiConnectionToast } from '@/components/ApiConnectionToast';

export default function LoginPage() {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<{ token: string; expiresAt: number } | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const { login, loginTwoFactor } = useAuth();
  const { license, isPremium, loading: licenseLoading } = useLicense();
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
  };

  useEffect(() => {
    if (!challenge) return;
    const timer = setTimeout(() => {
      setChallenge(null);
      setPassword('');
      setCode('');
      setRecovery(false);
      setError(MFA_EXPIRED_MESSAGE);
    }, Math.max(0, challenge.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [challenge]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !licenseReady) return;

    setError('');
    setLoading(true);

    try {
      if (challenge) {
        if (Date.now() >= challenge.expiresAt) {
          resetChallenge();
          setError(MFA_EXPIRED_MESSAGE);
          return;
        }
        await loginTwoFactor(challenge.token, code.trim());
        resetChallenge();
      } else {
        const startedAt = Date.now();
        const response = await login(username, password);
        setPassword('');
        if (response?.mfaRequired) {
          if (license?.features[FEATURES.TWO_FACTOR] !== true) {
            setError('Die Zwei-Faktor-Anmeldung ist mit diesem Server noch nicht verfügbar.');
            return;
          }
          setCode('');
          setRecovery(false);
          setChallenge({ token: response.mfaToken, expiresAt: startedAt + MFA_LIFETIME_MS });
          return;
        }
      }
      router.push('/');
    } catch (err: unknown) {
      if (challenge && (Date.now() >= challenge.expiresAt || (err instanceof ApiError && err.code === 'mfa_expired'))) {
        resetChallenge();
        setError(MFA_EXPIRED_MESSAGE);
      } else {
        setError(authErrorMessage(err, challenge ? 'code' : 'login'));
      }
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
            <h3 className="text-lg font-medium text-foreground">{challenge ? 'Zwei-Faktor-Anmeldung' : 'Anmelden'}</h3>
          </div>

          <FormContainer method={licenseReady ? 'post' : undefined} onSubmit={handleSubmit}>
            <fieldset className="space-y-6" disabled={!licenseReady || loading}>
              {error && (
                <div role="alert" className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}

              {challenge ? <>
                <p className="text-sm text-muted">
                  {recovery ? 'Gib einen deiner unbenutzten Recovery-Codes ein.' : 'Gib den sechsstelligen Code aus deiner Authenticator-App ein.'}
                </p>
                <div>
                  <label htmlFor="mfa-code" className="block text-sm font-medium text-muted mb-1">
                    {recovery ? 'Recovery-Code' : '6-stelliger Code'}
                  </label>
                  <input key={recovery ? 'recovery' : 'totp'} id="mfa-code" name="code" type="text" required autoFocus
                    autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'}
                    pattern={recovery ? '[0-9a-f]{32}' : '[0-9]{6}'} maxLength={recovery ? 32 : 6}
                    value={code} onChange={e => setCode(e.target.value)} spellCheck={false} autoCapitalize="none"
                    className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40" />
                </div>
                <a href="#mfa-code" className="block text-sm text-primary" onClick={e => {
                  e.preventDefault();
                  if (loading) return;
                  setRecovery(!recovery);
                  setCode('');
                  setError('');
                }}>{recovery ? 'Authenticator-Code verwenden' : 'Recovery-Code verwenden'}</a>
                <button type="button" className="text-sm text-primary" onClick={() => { resetChallenge(); setError(''); }}>
                  Zurück zur Anmeldung
                </button>
              </> : <>
                <div>
                  <label htmlFor="username" className="block text-sm font-medium text-muted mb-1">
                    {licenseLoading ? <Skeleton className="h-4 w-24" /> : (isPremium ? 'E-Mail' : 'Benutzername')}
                  </label>
                  <input
                    id="username"
                    name="username"
                    type={isPremium ? 'email' : 'text'}
                    required
                    disabled={!isPremium || licenseLoading}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={`mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm ${!isPremium && !licenseLoading ? ' text-muted cursor-not-allowed' : ''}`}
                    placeholder={licenseLoading ? '' : (isPremium ? 'name@example.com' : 'admin')}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="password" className="block text-sm font-medium text-muted">
                      Passwort
                    </label>
                    <Link
                      href="/forgot-password"
                      className="text-xs text-primary hover:text-primary transition-colors"
                    >
                      Passwort vergessen?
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

              <button
                type={licenseReady ? 'submit' : 'button'}
                disabled={loading || !licenseReady}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? 'Lade...' : challenge ? 'Code bestätigen' : 'Anmelden'}
              </button>
            </fieldset>
          </FormContainer>
        </div>
      </div>
    </div>
  );
}
