'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { apiFetch } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

const API_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || '/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  // Stored as a function so that a shown message follows a language change.
  const [error, setError] = useState<((texts: typeof auth.de) => string) | null>(null);
  const t = useMessages(auth);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/request-password-reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      });

      if (response.ok) {
        setSuccess(true);
      } else {
        const errorText = await response.text();
        setError(() => (texts: typeof auth.de) => errorText || texts.genericError);
      }
    } catch (err: any) {
      setError(() => (texts: typeof auth.de) => texts.networkError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8 transition-colors duration-200">
      <div className="max-w-md w-full space-y-8">
        <div>
          <div className="flex justify-center">
            <Brand className="text-2xl" />
          </div>
          <h2 className="mt-6 text-center text-3xl font-semibold text-foreground tracking-tight">
            {t.forgotTitle}
          </h2>
          <p className="mt-2 text-center text-sm text-muted">
            {t.forgotIntro}
          </p>
        </div>

        <div className="bg-card shadow-panel border border-border rounded-2xl p-8">
          {success ? (
            <div className="space-y-4">
              <div className="bg-primary/5 border border-primary/20 text-primary px-4 py-3 rounded-lg">
                <p className="font-medium">{t.emailSent}</p>
                <p className="text-sm mt-1">
                  {t.emailSentDetail}
                </p>
              </div>
              <Link
                href="/login"
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors"
              >
                {t.backToLogin}
              </Link>
            </div>
          ) : (
            <form className="space-y-6" onSubmit={handleSubmit}>
              {error && (
                <div className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg text-sm">
                  {error(t)}
                </div>
              )}

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-muted mb-1">
                  {t.emailAddress}
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm"
                  placeholder="name@example.com"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? t.sending : t.resetPassword}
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

