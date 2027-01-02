import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { MFA_EXPIRED_MESSAGE, MFA_LIFETIME_MS } from './errors';
import { recoveryCodesText, submitLoginStep, submitTenantStep, submitTwoFactorAction } from './flows';

const base = { challenge: null, username: 'admin', password: 'not-a-real-password', code: '', twoFactorAvailable: true };
const deps = () => ({ login: vi.fn().mockResolvedValue(undefined), loginTwoFactor: vi.fn().mockResolvedValue(undefined) });

describe('two-factor deactivation errors', () => {
  it('reads HTTP 400 like HTTP 401', async () => {
    const rejected = () => Promise.reject(new ApiError('test-error', 400));
    const result = await submitTwoFactorAction({ mode: 'disable', code: '123456', password: 'not-a-real-password' },
      { enable: rejected, regenerate: rejected, disable: rejected });
    expect(result.kind === 'error' && result.message).toContain('Passwort oder Code ist ungültig');
  });
});

describe('login step', () => {
  it('signs in directly when the backend does not require MFA', async () => {
    const d = deps();
    expect(await submitLoginStep(base, d)).toEqual({ kind: 'done' });
    expect(d.login).toHaveBeenCalledWith('admin', 'not-a-real-password');
    expect(d.loginTwoFactor).not.toHaveBeenCalled();
  });

  it('opens the second step with an expiring challenge when mfaRequired is returned', async () => {
    const d = deps();
    d.login.mockResolvedValue({ mfaRequired: true, mfaToken: 'test-mfa-token' });
    const result = await submitLoginStep({ ...base, now: () => 1_000 }, d);
    expect(result).toEqual({ kind: 'challenge', challenge: { token: 'test-mfa-token', expiresAt: 1_000 + MFA_LIFETIME_MS } });
    expect(d.loginTwoFactor).not.toHaveBeenCalled();
  });

  it('does not offer the second step when the server does not advertise two-factor support', async () => {
    const d = deps();
    d.login.mockResolvedValue({ mfaRequired: true, mfaToken: 'test-mfa-token' });
    const result = await submitLoginStep({ ...base, twoFactorAvailable: false }, d);
    expect(result).toMatchObject({ kind: 'error', clearPassword: true });
    expect(result.kind === 'error' && result.message).toContain('noch nicht verfügbar');
  });

  it('sends the trimmed authenticator or recovery code with the token', async () => {
    const d = deps();
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    expect(await submitLoginStep({ ...base, challenge, code: ' 123456 ', now: () => 0 }, d)).toEqual({ kind: 'done' });
    expect(d.loginTwoFactor).toHaveBeenCalledWith('test-mfa-token', '123456');
    expect(d.login).not.toHaveBeenCalled();
  });

  it('returns to the first step once the token has expired, without calling the backend', async () => {
    const d = deps();
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    expect(await submitLoginStep({ ...base, challenge, code: '123456', now: () => 10_000 }, d)).toEqual({ kind: 'expired' });
    expect(d.loginTwoFactor).not.toHaveBeenCalled();
    expect(MFA_EXPIRED_MESSAGE).toContain('abgelaufen');
  });

  it('returns to the first step when the backend rejects an expired token', async () => {
    const d = deps();
    d.loginTwoFactor.mockRejectedValue(new ApiError('Invalid or expired MFA login', 401, 'mfa_expired'));
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    expect(await submitLoginStep({ ...base, challenge, code: '123456', now: () => 0 }, d)).toEqual({ kind: 'expired' });
  });

  it.each([
    [400, 'Der Code ist ungültig'],
    [401, 'Der Code ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('shows a readable message for HTTP %i in the second step', async (status, text) => {
    const d = deps();
    d.loginTwoFactor.mockRejectedValue(new ApiError('test-error', status));
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    const result = await submitLoginStep({ ...base, challenge, code: '123456', now: () => 0 }, d);
    expect(result.kind === 'error' && result.message).toContain(text);
  });

  it.each([
    [401, 'Benutzername oder Passwort ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('shows a readable message for HTTP %i in the password step', async (status, text) => {
    const d = deps();
    d.login.mockRejectedValue(new ApiError('test-error', status));
    const result = await submitLoginStep(base, d);
    expect(result.kind === 'error' && result.message).toContain(text);
  });

  it('keeps the expiry message when a 400 arrives after the challenge has expired', async () => {
    const d = deps();
    d.loginTwoFactor.mockRejectedValue(new ApiError('test-error', 400));
    const now = vi.fn().mockReturnValueOnce(0).mockReturnValue(10_000);
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    expect(await submitLoginStep({ ...base, challenge, code: '123456', now }, d)).toEqual({ kind: 'expired' });
  });

  it('keeps the wait time of a throttled login in the password step', async () => {
    const d = deps();
    d.login.mockRejectedValue(new ApiError('Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.', 429));
    const result = await submitLoginStep(base, d);
    expect(result.kind === 'error' && result.message).toBe('Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.');
  });

  it('reports network failures in the password step', async () => {
    const d = deps();
    d.login.mockRejectedValue(new TypeError('Failed to fetch'));
    const result = await submitLoginStep(base, d);
    expect(result.kind === 'error' && result.message).toContain('Verbindung zum Server');
  });
});

describe('two-factor settings actions', () => {
  const recoveryCodes = Array.from({ length: 10 }, (_, i) => `test-recovery-code-${i}`);
  const actionDeps = () => ({
    enable: vi.fn().mockResolvedValue({ recoveryCodes }),
    regenerate: vi.fn().mockResolvedValue({ recoveryCodes }),
    disable: vi.fn().mockResolvedValue(undefined),
  });

  it('activates with the trimmed code and returns the ten recovery codes', async () => {
    const d = actionDeps();
    const result = await submitTwoFactorAction({ mode: 'enable', code: ' 123456 ', password: '' }, d);
    expect(d.enable).toHaveBeenCalledWith('123456');
    expect(result).toEqual({ kind: 'enabled', recoveryCodes });
    expect(result.kind === 'enabled' && result.recoveryCodes).toHaveLength(10);
  });

  it('regenerates recovery codes with a code only', async () => {
    const d = actionDeps();
    expect(await submitTwoFactorAction({ mode: 'regenerate', code: '123456', password: 'ignored' }, d))
      .toEqual({ kind: 'regenerated', recoveryCodes });
    expect(d.regenerate).toHaveBeenCalledWith('123456');
  });

  it('deactivates with password and code', async () => {
    const d = actionDeps();
    expect(await submitTwoFactorAction({ mode: 'disable', code: '123456', password: 'not-a-real-password' }, d))
      .toEqual({ kind: 'disabled' });
    expect(d.disable).toHaveBeenCalledWith('not-a-real-password', '123456');
  });

  it.each([
    [400, 'Der Code ist ungültig'],
    [401, 'Der Code ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('maps activation errors (HTTP %i) without returning recovery codes', async (status, text) => {
    const d = actionDeps();
    d.enable.mockRejectedValue(new ApiError('test-error', status));
    const result = await submitTwoFactorAction({ mode: 'enable', code: '123456', password: '' }, d);
    expect(result.kind).toBe('error');
    expect(result.kind === 'error' && result.message).toContain(text);
    expect(result).not.toHaveProperty('recoveryCodes');
  });

  it('maps wrong credentials when deactivating', async () => {
    const d = actionDeps();
    d.disable.mockRejectedValue(new ApiError('test-error', 401));
    const result = await submitTwoFactorAction({ mode: 'disable', code: '123456', password: 'wrong' }, d);
    expect(result.kind === 'error' && result.message).toContain('Passwort oder Code ist ungültig');
  });

  it('formats recovery codes as one code per line for copy and download', () => {
    expect(recoveryCodesText(recoveryCodes)).toBe(recoveryCodes.join('\n') + '\n');
  });
});

const tenantAnswer = {
  requiresTenantSelection: true as const,
  tenants: [{ id: 'test-own', name: 'Own' }, { id: 'test-team', name: 'Team' }],
  selectionToken: 'test-selection-token',
};
const selection = { token: 'test-selection-token', tenants: tenantAnswer.tenants };

describe('tenant selection', () => {
  it('follows the password', async () => {
    const d = deps();
    d.login.mockResolvedValue(tenantAnswer);
    // Not tied to the two-factor feature flag.
    expect(await submitLoginStep({ ...base, twoFactorAvailable: false }, d)).toEqual({ kind: 'tenants', selection });
  });

  it('follows the second factor', async () => {
    const d = deps();
    d.loginTwoFactor.mockResolvedValue(tenantAnswer);
    const challenge = { token: 'test-mfa-token', expiresAt: 10_000 };
    expect(await submitLoginStep({ ...base, challenge, code: '123456', now: () => 0 }, d))
      .toEqual({ kind: 'tenants', selection });
  });

  it('signs in with the chosen tenant', async () => {
    const loginTenant = vi.fn().mockResolvedValue(undefined);
    expect(await submitTenantStep({ selection, tenantId: 'test-team' }, { loginTenant })).toEqual({ kind: 'done' });
    expect(loginTenant).toHaveBeenCalledWith('test-selection-token', 'test-team');
  });

  it.each([
    ['expired', new ApiError('selection_expired', 401, 'selection_expired'), 'Die Auswahl ist abgelaufen. Bitte melde dich erneut an.'],
    ['error', new ApiError('test-error', 403), 'Auf diesen Mandanten kannst du gerade nicht zugreifen. Wähle einen anderen.'],
    ['error', new TypeError('Failed to fetch'), 'Die Verbindung zum Server ist fehlgeschlagen.'],
  ])('answers with %s for %s', async (kind, error, message) => {
    const result = await submitTenantStep({ selection, tenantId: 'test-team' },
      { loginTenant: vi.fn().mockRejectedValue(error) });
    expect(result.kind).toBe(kind);
    expect(result.kind !== 'done' && result.localize()).toContain(message);
  });
});
