// Second login step: authenticator code (numeric keypad) or one-time recovery code.
export function MfaCodeStep({ recovery, code, disabled, onCodeChange, onToggleRecovery, onBack }: {
  recovery: boolean;
  code: string;
  disabled: boolean;
  onCodeChange: (code: string) => void;
  onToggleRecovery: () => void;
  onBack: () => void;
}) {
  return <>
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
        value={code} onChange={e => onCodeChange(e.target.value)} spellCheck={false} autoCapitalize="none"
        className="mt-1 block w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40" />
    </div>
    <a href="#mfa-code" className="block text-sm text-primary" onClick={e => {
      e.preventDefault();
      if (!disabled) onToggleRecovery();
    }}>{recovery ? 'Authenticator-Code verwenden' : 'Recovery-Code verwenden'}</a>
    <button type="button" className="text-sm text-primary" onClick={onBack}>Zurück zur Anmeldung</button>
  </>;
}
