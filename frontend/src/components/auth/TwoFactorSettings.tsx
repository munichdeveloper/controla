'use client';

import { useState } from 'react';
import { create as createQrCode } from 'qrcode';
import { disableTwoFactor, enableTwoFactor, regenerateRecoveryCodes, setupTwoFactor, type TwoFactorSetup } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { authErrorMessage } from '@/lib/auth/errors';

const buttonClass = 'rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft disabled:opacity-50';
const inputClass = 'mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/40';

// Encode locally and render an SVG matrix. The provisioning URI never becomes
// an image URL or a request to a QR service; the white quiet zone aids scanning.
export function OtpQrCode({ uri }: { uri: string }) {
  let qr: { size: number; path: string } | null = null;
  try {
    const { modules } = createQrCode(uri, { errorCorrectionLevel: 'M' });
    const path: string[] = [];
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.data[y * modules.size + x]) path.push(`M${x + 4} ${y + 4}h1v1h-1z`);
      }
    }
    qr = { size: modules.size + 8, path: path.join('') };
  } catch { /* Manual enrollment remains available if QR encoding fails. */ }

  if (!qr) return <p role="alert">Der QR-Code konnte nicht erstellt werden. Bitte gib das Secret manuell in deiner Authenticator-App ein.</p>;
  return <svg role="img" aria-label="QR-Code für die Authenticator-App" viewBox={`0 0 ${qr.size} ${qr.size}`}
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
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const text = codes.join('\n') + '\n';

  const copy = async () => {
    setError('');
    setMessage('');
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Recovery-Codes kopiert.');
    } catch {
      setError('Kopieren fehlgeschlagen. Bitte markiere und kopiere die Codes manuell oder lade sie herunter.');
    }
  };

  const download = () => {
    setError('');
    setMessage('');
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
      setError('Herunterladen fehlgeschlagen. Bitte sichere die Codes manuell.');
    }
  };

  return <div className="mt-4 space-y-4" aria-labelledby="recovery-title">
    <h3 id="recovery-title" className="font-semibold">Recovery-Codes sichern</h3>
    <p>Diese 10 Recovery-Codes werden nur jetzt angezeigt und können nicht noch einmal angezeigt werden. Bewahre sie an einem sicheren Ort auf. Jeder Code kann nur einmal verwendet werden.</p>
    <ul aria-label="Recovery-Codes" className="space-y-1 font-mono text-sm">
      {codes.map(code => <li key={code} className="break-all select-all">{code}</li>)}
    </ul>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className={buttonClass} onClick={copy}>Kopieren</button>
      <button type="button" className={buttonClass} onClick={download}>Als Textdatei herunterladen</button>
    </div>
    {requiresLogin && <p>2FA wurde aktiviert. Alle Sitzungen wurden beendet. Sichere zuerst die Codes und melde dich danach erneut an.</p>}
    <button type="button" className={buttonClass} onClick={onDone}>
      {requiresLogin ? 'Codes gespeichert – erneut anmelden' : 'Codes gespeichert – schließen'}
    </button>
  </div>;
}

export function TwoFactorSettings() {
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
  const [error, setError] = useState('');

  const clearForm = () => {
    setSetup(null);
    setAction(null);
    setCode('');
    setPassword('');
    setError('');
  };

  const startSetup = async () => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      setSetup(await setupTwoFactor());
    } catch (err) {
      setError(authErrorMessage(err, 'setup'));
    } finally {
      setPending(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      if (setup) {
        const result = await enableTwoFactor(code.trim());
        setCodes(result.recoveryCodes);
        setEnabledOverride(true);
        setRequiresLogin(true);
      } else if (action === 'regenerate') {
        const result = await regenerateRecoveryCodes(code.trim());
        setCodes(result.recoveryCodes);
      } else if (action === 'disable') {
        await disableTwoFactor(password, code.trim());
        setEnabledOverride(false);
        setRequiresLogin(true);
      }
      clearForm();
    } catch (err) {
      setError(authErrorMessage(err, action === 'disable' ? 'disable' : 'code'));
    } finally {
      setPending(false);
    }
  };

  return <section className="mb-6 max-w-2xl rounded-xl border border-border bg-card p-6" aria-labelledby="two-factor-title">
    <h2 id="two-factor-title" className="text-lg font-semibold">Zwei-Faktor-Anmeldung</h2>
    <p className="mt-2 font-medium" role="status">Zwei-Faktor-Anmeldung {enabled ? 'aktiv' : 'inaktiv'}</p>
    {error && <p role="alert" className="mt-4 text-danger">{error}</p>}
    {codes ? <RecoveryCodesDisplay codes={codes} requiresLogin={requiresLogin} onDone={() => {
      setCodes(null);
      if (requiresLogin) void logout();
    }} /> : requiresLogin ? <div className="mt-4 space-y-4">
      <p role="status">2FA wurde {enabled ? 'aktiviert' : 'deaktiviert'}. Alle Sitzungen wurden beendet. Bitte melde dich erneut an.</p>
      <button type="button" className={buttonClass} onClick={() => void logout()}>Erneut anmelden</button>
    </div> : setup || action ? <form method="post" onSubmit={submit} className="mt-4">
      <fieldset disabled={pending} className="space-y-4">
        {setup && <>
          <p>Scanne den QR-Code mit deiner Authenticator-App oder gib das Secret manuell ein.</p>
          <OtpQrCode uri={setup.otpauthUri} />
          <p>Secret: <code className="break-all select-all">{setup.secret}</code></p>
          <p>Beim Aktivieren werden alle Sitzungen beendet. Anschließend erhältst du deine Recovery-Codes.</p>
        </>}
        {action === 'regenerate' && <p>Neue Recovery-Codes ersetzen alle bisherigen Codes. Bestätige mit einem aktuellen Authenticator-Code oder einem unbenutzten Recovery-Code.</p>}
        {action === 'disable' && <>
          <p>Beim Deaktivieren werden alle Sitzungen beendet. Bestätige mit deinem Passwort und einem Authenticator- oder Recovery-Code.</p>
          <div>
            <label htmlFor="two-factor-password">Passwort</label>
            <input id="two-factor-password" type="password" autoComplete="current-password" required maxLength={1024}
              className={inputClass} value={password} onChange={e => setPassword(e.target.value)} />
          </div>
        </>}
        <div>
          <label htmlFor="two-factor-code">{setup ? '6-stelliger Code' : 'Code (Authenticator oder Recovery-Code)'}</label>
          <input id="two-factor-code" type="text" autoComplete="one-time-code" inputMode={setup ? 'numeric' : 'text'} required
            pattern={setup ? '[0-9]{6}' : '([0-9]{6}|[0-9a-f]{32})'} maxLength={setup ? 6 : 32}
            className={inputClass} value={code} onChange={e => setCode(e.target.value)} spellCheck={false} autoCapitalize="none" />
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={buttonClass}>
            {pending ? 'Wird gespeichert…' : setup ? 'Aktivieren' : action === 'regenerate' ? 'Neue Recovery-Codes erzeugen' : 'Deaktivieren'}
          </button>
          <button type="button" className={buttonClass} onClick={clearForm}>Abbrechen</button>
        </div>
      </fieldset>
    </form> : <div className="mt-4 flex flex-wrap gap-3">
      {enabled ? <>
        <button type="button" className={buttonClass} onClick={() => { clearForm(); setAction('regenerate'); }}>Neue Recovery-Codes erzeugen</button>
        <button type="button" className={buttonClass} onClick={() => { clearForm(); setAction('disable'); }}>Deaktivieren</button>
      </> : <button type="button" className={buttonClass} disabled={pending} onClick={startSetup}>
        {pending ? 'Wird geladen…' : 'Einrichten'}
      </button>}
    </div>}
  </section>;
}
