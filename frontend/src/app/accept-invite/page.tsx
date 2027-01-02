'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Brand } from '@/components/Brand';
import { acceptInvite, ApiError, type AcceptInviteRequest } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 100;

type Step = 'loading' | 'confirm' | 'register' | 'joined' | 'created' | 'invalid';
// Stored as a function so that a shown message follows a language change.
type Message = (texts: typeof auth.de) => string;

const inputClass = 'mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors sm:text-sm';
const buttonClass = 'w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg text-sm font-medium text-on-primary bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

function requestFailure(error: unknown): Message {
  if (error instanceof ApiError && error.status === 429) {
    const minutes = (error.details as { retryAfterMinutes?: number }).retryAfterMinutes;
    return (texts) => (minutes ? texts.inviteThrottledFor(minutes) : texts.inviteThrottled);
  }
  if (error instanceof ApiError && error.status === 502) return (texts) => texts.inviteUnavailable;
  return (texts) => texts.inviteFailed;
}

function Field({ id, label, value, onChange, type = 'text', autoComplete }: {
  id: string; label: string; value: string; onChange: (value: string) => void; type?: string; autoComplete: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-muted mb-1">{label}</label>
      <input
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        required={type === 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </div>
  );
}

// Nothing is sent before a click: mail programs fetch links in advance.
export default function AcceptInvitePage() {
  const t = useMessages(auth);
  const router = useRouter();
  const { isAuthenticated, isLoading, logout } = useAuth();
  // Only held in memory; undefined until the address has been read.
  const token = useRef<string | null | undefined>(undefined);
  const [step, setStep] = useState<Step>('loading');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ message: Message; retry: boolean } | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (token.current === undefined) token.current = url.searchParams.get('token');
    setStep((current) => (current !== 'loading' ? current : token.current ? 'confirm' : 'invalid'));
    if (!url.searchParams.has('token')) return;
    url.searchParams.delete('token');
    // Deferred: on the first load, the Next.js router takes over history only after this effect.
    // Replacing earlier would leave the token in the router, which could write it back.
    const timer = setTimeout(() => window.history.replaceState(null, '', url.pathname + url.search + url.hash));
    return () => clearTimeout(timer);
  }, []);

  const send = async (data: Omit<AcceptInviteRequest, 'token'>) => {
    if (!token.current) return;
    setSending(true);
    setError(null);
    try {
      await acceptInvite({ token: token.current, ...data });
      setStep(data.password === undefined ? 'joined' : 'created');
    } catch (err) {
      const code = err instanceof ApiError && err.status === 400 ? err.code : undefined;
      if (code === 'password_required') setStep('register');
      else if (code === 'invite_invalid') setStep('invalid');
      else setError({ message: requestFailure(err), retry: true });
    } finally {
      setSending(false);
    }
  };

  const register = (event: React.FormEvent) => {
    event.preventDefault();
    const invalid: Message | null = password.length < MIN_PASSWORD_LENGTH
      ? (texts) => texts.passwordTooShort(MIN_PASSWORD_LENGTH)
      : password.length > MAX_PASSWORD_LENGTH ? (texts) => texts.passwordTooLong(MAX_PASSWORD_LENGTH)
        : password !== confirmPassword ? (texts) => texts.passwordMismatch : null;
    if (invalid) {
      setError({ message: invalid, retry: false });
      return;
    }
    void send({ password, firstName: firstName.trim() || undefined, lastName: lastName.trim() || undefined });
  };

  // A running session would not know the new membership, so it ends first (logout leads to /login).
  const toSignIn = () => {
    if (isAuthenticated) void logout();
    else router.push('/login');
  };

  const errorBox = error && (
    <div role="alert" className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg text-sm">
      {error.message(t)}
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8 transition-colors duration-200">
      <div className="max-w-md w-full space-y-8">
        <div>
          <div className="flex justify-center">
            <Brand className="text-2xl" />
          </div>
          <h1 className="mt-6 text-center text-3xl font-semibold text-foreground tracking-tight">
            {t.inviteTitle}
          </h1>
        </div>

        <div className="bg-card shadow-panel border border-border rounded-2xl p-8">
          {step === 'loading' && <p role="status" className="text-center text-muted">{t.loading}</p>}

          {step === 'invalid' && (
            <div role="alert" className="bg-danger/5 border border-danger/20 text-danger px-4 py-3 rounded-lg">
              {t.inviteInvalid}
            </div>
          )}

          {step === 'confirm' && (
            <div className="space-y-6">
              <p className="text-center text-foreground">{t.inviteIntro}</p>
              {errorBox}
              <button type="button" disabled={sending} onClick={() => void send({})} className={buttonClass}>
                {sending ? t.acceptingInvite : error?.retry ? t.retry : t.acceptInvite}
              </button>
            </div>
          )}

          {step === 'register' && (
            <form className="space-y-6" onSubmit={register} noValidate>
              <p className="text-sm text-muted">{t.inviteNewAccount}</p>
              {errorBox}
              <Field id="firstName" label={t.firstName} value={firstName} onChange={setFirstName} autoComplete="given-name" />
              <Field id="lastName" label={t.lastName} value={lastName} onChange={setLastName} autoComplete="family-name" />
              <Field id="password" label={t.invitePassword} value={password} onChange={setPassword} type="password" autoComplete="new-password" />
              <Field id="confirmPassword" label={t.invitePasswordRepeat} value={confirmPassword} onChange={setConfirmPassword} type="password" autoComplete="new-password" />
              <button type="submit" disabled={sending} className={buttonClass}>
                {sending ? t.acceptingInvite : error?.retry ? t.retry : t.createAccount}
              </button>
            </form>
          )}

          {(step === 'joined' || step === 'created') && (
            <div className="space-y-6">
              <p role="status" className="bg-primary/5 border border-primary/20 text-primary px-4 py-3 rounded-lg">
                {step === 'joined' ? t.inviteJoined : t.inviteAccountCreated}
              </p>
              {/* Until the session check has answered, it is unknown whether to sign out. */}
              <button type="button" disabled={isLoading} onClick={toSignIn} className={buttonClass}>
                {t.toSignIn}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
