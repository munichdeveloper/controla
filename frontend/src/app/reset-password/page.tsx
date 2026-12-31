'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { apiFetch } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

const API_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || '/api';

const MIN_PASSWORD_LENGTH = 6;

function ResetPasswordForm() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [success, setSuccess] = useState(false);
  // Stored as a function so that a shown message follows a language change.
  const [error, setError] = useState<((texts: typeof auth.de) => string) | null>(null);
  const t = useMessages(auth);
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  useEffect(() => {
    if (!token) {
      setError(() => (texts: typeof auth.de) => texts.noToken);
      setValidating(false);
      return;
    }

    // Validiere Token
    apiFetch(`${API_BASE_URL}/auth/validate-reset-token?token=${token}`)
      .then((response) => {
        if (response.ok) {
          setTokenValid(true);
        } else {
          setError(() => (texts: typeof auth.de) => texts.linkInvalid);
        }
      })
      .catch(() => {
        setError(() => (texts: typeof auth.de) => texts.tokenValidationFailed);
      })
      .finally(() => {
        setValidating(false);
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError(() => (texts: typeof auth.de) => texts.passwordMismatch);
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(() => (texts: typeof auth.de) => texts.passwordTooShort(MIN_PASSWORD_LENGTH));
      return;
    }

    setLoading(true);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token, newPassword: password }),
      });

      if (response.ok) {
        setSuccess(true);
        setTimeout(() => {
          router.push('/login');
        }, 3000);
      } else {
        const errorText = await response.text();
        setError(() => (texts: typeof auth.de) => errorText || texts.resetFailed);
      }
    } catch (err: any) {
      setError(() => (texts: typeof auth.de) => texts.networkError);
    } finally {
      setLoading(false);
    }
  };

  if (validating) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted">{t.validatingToken}</p>
        </div>
      </div>
    );
  }

  if (!tokenValid) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4">
        <div className="max-w-md w-full">
          <div className="bg-card shadow-panel border border-border rounded-2xl p-8">
            <div className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg mb-4">
              {error?.(t)}
            </div>
            <Link
              href="/forgot-password"
              className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover transition-colors"
            >
              {t.requestNewLink}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8 transition-colors duration-200">
      <div className="max-w-md w-full space-y-8">
        <div>
          <div className="flex justify-center">
            <Brand className="text-2xl" />
          </div>
          <h2 className="mt-6 text-center text-3xl font-semibold text-foreground tracking-tight">
            {t.newPasswordTitle}
          </h2>
          <p className="mt-2 text-center text-sm text-muted">
            {t.newPasswordIntro}
          </p>
        </div>

        <div className="bg-card shadow-panel border border-border rounded-2xl p-8">
          {success ? (
            <div className="space-y-4">
              <div className="bg-primary/5 border border-primary/20 text-primary px-4 py-3 rounded-lg">
                <p className="font-medium">{t.resetDone}</p>
                <p className="text-sm mt-1">
                  {t.redirecting}
                </p>
              </div>
            </div>
          ) : (
            <form className="space-y-6" onSubmit={handleSubmit}>
              {error && (
                <div className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg text-sm">
                  {error(t)}
                </div>
              )}

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-muted mb-1">
                  {t.newPassword}
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm"
                  placeholder={t.minLength(MIN_PASSWORD_LENGTH)}
                />
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-muted mb-1">
                  {t.confirmPassword}
                </label>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm"
                  placeholder={t.repeatPassword}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? t.settingPassword : t.resetPassword}
              </button>

              <div className="text-center">
                <Link
                  href="/login"
                  className="text-sm text-primary hover:text-primary transition-colors"
                >
                  ← {t.backToLogin}
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  const t = useMessages(auth);
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted">{t.loading}</p>
        </div>
      </div>
    }>
      <ResetPasswordForm />
    </Suspense>
  );
}

