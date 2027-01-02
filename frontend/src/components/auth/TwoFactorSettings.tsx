'use client';

import { useState } from 'react';
import { disableTwoFactor, enableTwoFactor, regenerateRecoveryCodes, setupTwoFactor, type TwoFactorSetup } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { TeamRequiresMfaNotice } from './TeamRequiresMfaNotice';
import { authErrorMessage } from '@/lib/auth/errors';
import { recoveryCodesText, submitTwoFactorAction } from '@/lib/auth/flows';
import { useMessages } from '@/lib/i18n';
import { security } from '@/lib/i18n/messages/security';
import { encodeQr } from '@/lib/qr';

const buttonClass = 'rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft disabled:opacity-50';
const inputClass = 'mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/40';

// Encode locally and render an SVG matrix. The provisioning URI never becomes
// an image URL or a request to a QR service; the white quiet zone aids scanning.
export function OtpQrCode({ uri }: { uri: string }) {
  const t = useMessages(security);
  let qr: { size: number; path: string } | null = null;
  try {
    const modules = encodeQr(uri);
    const path: string[] = [];
    modules.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) path.push(`M${x + 4} ${y + 4}h1v1h-1z`);
    }));
    qr = { size: modules.length + 8, path: path.join('') };
  } catch { /* Manual enrollment remains available if QR encoding fails. */ }

  if (!qr) return <p role="alert">{t.qrFailed}</p>;
  return <svg role="img" aria-label={t.qrLabel} viewBox={`0 0 ${qr.size} ${qr.size}`}
    className="h-auto w-64 max-w-full" shapeRendering="crispEdges">
    <rect width="100%" height="100%" fill="white" />
    <path d={qr.path} fill="black" />
  </svg>;
}

export function RecoveryCodesDisplay({ codes, requiresLogin, onDone }: {
  codes: string[];
  requiresLogin: boolean;
  onDone: () => void;
}) {
  const t = useMessages(security);
  // Keys instead of texts, so the notices follow the language.
  const [message, setMessage] = useState<'codesCopied' | null>(null);
  const [error, setError] = useState<'copyFailed' | 'downloadFailed' | null>(null);
  const text = recoveryCodesText(codes);

  const copy = async () => {
    setError(null);
    setMessage(null);
    try {
      await navigator.clipboard.writeText(text);
      setMessage('codesCopied');
    } catch {
      setError('copyFailed');
    }
  };

  const download = () => {
    setError(null);
    setMessage(null);
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'controla-recovery-codes.txt';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setError('downloadFailed');
    }
  };

  return <div className="mt-4 space-y-4" aria-labelledby="recovery-title">
    <h3 id="recovery-title" className="font-semibold">{t.saveCodes}</h3>
    <p>{t.codesOnce}</p>
    <ul aria-label={t.recoveryCodes} className="space-y-1 font-mono text-sm">
      {codes.map(code => <li key={code} className="break-all select-all">{code}</li>)}
    </ul>
    {error && <p role="alert" className="text-danger">{t[error]}</p>}
    {message && <p role="status">{t[message]}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className={buttonClass} onClick={copy}>{t.copy}</button>
      <button type="button" className={buttonClass} onClick={download}>{t.download}</button>
    </div>
    {requiresLogin && <p>{t.enabledSignedOut}</p>}
    <button type="button" className={buttonClass} onClick={onDone}>
      {requiresLogin ? t.codesSavedSignIn : t.codesSavedClose}
    </button>
  </div>;
}

export function TwoFactorSettings() {
  const t = useMessages(security);
  const { user, logout } = useAuth();
  const [enabledOverride, setEnabledOverride] = useState<boolean | null>(null);
  const enabled = enabledOverride ?? user?.twoFactorEnabled ?? false;
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [action, setAction] = useState<'regenerate' | 'disable' | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [pending, setPending] = useState(false);
  // A function that builds the message, so it follows the language.
  const [error, setError] = useState<(() => string) | null>(null);

  const clearForm = () => {
    setSetup(null);
    setAction(null);
    setCode('');
    setPassword('');
    setError(null);
  };

  const startSetup = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      setSetup(await setupTwoFactor());
    } catch (err) {
      setError(() => () => authErrorMessage(err, 'setup'));
    } finally {
      setPending(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const mode = setup ? 'enable' : action;
    if (!mode) { setPending(false); return; }
    // Keeps the thrown error, from which the message can be rebuilt in another language.
    let cause: unknown;
    const keep = <T,>(request: Promise<T>) => request.catch((err: unknown) => { cause = err; throw err; });
    const result = await submitTwoFactorAction({ mode, code, password }, {
      enable: (value) => keep(enableTwoFactor(value)),
      regenerate: (value) => keep(regenerateRecoveryCodes(value)),
      disable: (secret, value) => keep(disableTwoFactor(secret, value)),
    });
    if (result.kind === 'error') {
      setError(() => () => authErrorMessage(cause, mode === 'disable' ? 'disable' : 'code'));
    } else {
      if (result.kind === 'enabled') setEnabledOverride(true);
      if (result.kind === 'disabled') setEnabledOverride(false);
      if (result.kind !== 'regenerated') setRequiresLogin(true);
      if (result.kind !== 'disabled') setCodes(result.recoveryCodes);
      clearForm();
    }
    setPending(false);
  };

  return <section className="mb-6 max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="two-factor-title">
    <h2 id="two-factor-title" className="text-lg font-semibold">{t.twoFactorTitle}</h2>
    <p className="mt-2 font-medium" role="status">{t.twoFactorStatus(enabled)}</p>
    {error && <p role="alert" className="mt-4 text-danger">{error()}</p>}
    {codes ? <RecoveryCodesDisplay codes={codes} requiresLogin={requiresLogin} onDone={() => {
      setCodes(null);
      if (requiresLogin) void logout();
    }} /> : requiresLogin ? <div className="mt-4 space-y-4">
      <p role="status">{t.changedSignInAgain(enabled)}</p>
      <button type="button" className={buttonClass} onClick={() => void logout()}>{t.signInAgain}</button>
    </div> : setup || action ? <form method="post" onSubmit={submit} className="mt-4">
      <fieldset disabled={pending} className="space-y-4">
        {setup && <>
          <p>{t.scan}</p>
          <OtpQrCode uri={setup.otpauthUri} />
          <p>{t.secret} <code className="break-all select-all">{setup.secret}</code></p>
          <p>{t.activationNotice}</p>
        </>}
        {action === 'regenerate' && <p>{t.regenerateNotice}</p>}
        {action === 'disable' && <>
          <p>{t.disableNotice}</p>
          <TeamRequiresMfaNotice />
          <div>
            <label htmlFor="two-factor-password">{t.password}</label>
            <input id="two-factor-password" type="password" autoComplete="current-password" required maxLength={1024}
              className={inputClass} value={password} onChange={e => setPassword(e.target.value)} />
          </div>
        </>}
        <div>
          <label htmlFor="two-factor-code">{setup ? t.sixDigitCode : t.anyCode}</label>
          <input id="two-factor-code" type="text" autoComplete="one-time-code" inputMode={setup ? 'numeric' : 'text'} required
            pattern={setup ? '[0-9]{6}' : '([0-9]{6}|[0-9a-f]{32})'} maxLength={setup ? 6 : 32}
            className={inputClass} value={code} onChange={e => setCode(e.target.value)} spellCheck={false} autoCapitalize="none" />
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={buttonClass}>
            {pending ? t.saving : setup ? t.activate : action === 'regenerate' ? t.regenerate : t.deactivate}
          </button>
          <button type="button" className={buttonClass} onClick={clearForm}>{t.cancel}</button>
        </div>
      </fieldset>
    </form> : <div className="mt-4 flex flex-wrap gap-3">
      {enabled ? <>
        <button type="button" className={buttonClass} onClick={() => { clearForm(); setAction('regenerate'); }}>{t.regenerate}</button>
        <button type="button" className={buttonClass} onClick={() => { clearForm(); setAction('disable'); }}>{t.deactivate}</button>
      </> : <button type="button" className={buttonClass} disabled={pending} onClick={startSetup}>
        {pending ? t.loading : t.setUp}
      </button>}
    </div>}
  </section>;
}
