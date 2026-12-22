import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, disableTwoFactor, enableTwoFactor, login, loginTwoFactor, regenerateRecoveryCodes, setupTwoFactor } from './index';

const user = { username: 'admin', email: 'admin@example.com', role: 'ADMIN', twoFactorEnabled: true };
const recoveryCodes = Array.from({ length: 10 }, (_, i) => `test-recovery-code-${i}`);
let fetch: ReturnType<typeof vi.fn>;
const location = { pathname: '/settings/security', href: '/settings/security' };

beforeEach(() => {
  location.href = '/settings/security';
  fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('document', { cookie: 'XSRF-TOKEN=test-csrf-token' });
  vi.stubGlobal('window', { location });
});
afterEach(() => vi.unstubAllGlobals());

describe('two-factor authentication API', () => {
  it('returns the challenge without treating it as an authenticated user', async () => {
    const challenge = { mfaRequired: true, mfaToken: 'test-mfa-token' };
    fetch.mockResolvedValue(Response.json(challenge));
    expect(await login('admin', 'not-a-real-password')).toEqual(challenge);
    expect(fetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      credentials: 'include',
      body: JSON.stringify({ username: 'admin', password: 'not-a-real-password' }),
      headers: expect.objectContaining({ 'X-Controla-Session-Cookie': 'true', 'X-XSRF-TOKEN': 'test-csrf-token' }),
    }));
  });

  it('completes the challenge using cookies and CSRF, without an Authorization header', async () => {
    fetch.mockResolvedValue(Response.json(user));
    expect(await loginTwoFactor('test-mfa-token', '123456')).toEqual(user);
    expect(fetch).toHaveBeenCalledWith('/api/auth/login/2fa', expect.objectContaining({
      method: 'POST', credentials: 'include', cache: 'no-store',
      body: JSON.stringify({ mfaToken: 'test-mfa-token', code: '123456' }),
      headers: { 'Content-Type': 'application/json', 'X-Controla-Session-Cookie': 'true', 'X-XSRF-TOKEN': 'test-csrf-token' },
    }));
  });

  it('enrolls, regenerates and disables using the existing cookie CSRF contract', async () => {
    const setup = { secret: 'test-secret', otpauthUri: 'test-provisioning-uri' };
    fetch.mockResolvedValueOnce(Response.json(setup))
      .mockResolvedValueOnce(Response.json({ recoveryCodes }))
      .mockResolvedValueOnce(Response.json({ recoveryCodes }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await setupTwoFactor()).toEqual(setup);
    expect(await enableTwoFactor('123456')).toEqual({ recoveryCodes });
    expect(await regenerateRecoveryCodes('654321')).toEqual({ recoveryCodes });
    await disableTwoFactor('not-a-real-password', '654321');
    expect(fetch.mock.calls.map(([url, init]) => [url, init.body])).toEqual([
      ['/api/auth/2fa/setup', undefined],
      ['/api/auth/2fa/enable', JSON.stringify({ code: '123456' })],
      ['/api/auth/2fa/recovery-codes', JSON.stringify({ code: '654321' })],
      ['/api/auth/2fa/disable', JSON.stringify({ password: 'not-a-real-password', code: '654321' })],
    ]);
    for (const [, init] of fetch.mock.calls) {
      expect(init.credentials).toBe('include');
      expect(init.headers['X-XSRF-TOKEN']).toBe('test-csrf-token');
      expect(init.headers).not.toHaveProperty('Authorization');
    }
  });

  it.each([401, 429, 503])('preserves HTTP %i for inline errors instead of redirecting', async status => {
    fetch.mockResolvedValue(Response.json({ message: 'test-auth-error' }, { status }));
    await expect(enableTwoFactor('123456')).rejects.toMatchObject({ status, message: 'test-auth-error' });
    expect(location.href).toBe('/settings/security');
  });

  it.each([
    { detail: 'Invalid or expired MFA login' },
    { message: 'Unauthorized', detail: 'Invalid or expired MFA login' },
    { code: 'mfa_expired', message: 'test-expired-challenge' },
  ])('recognizes an expired challenge from a problem response: %j', async body => {
    fetch.mockResolvedValue(Response.json(body, { status: 401 }));
    await expect(loginTwoFactor('test-mfa-token', '123456')).rejects.toEqual(
      expect.objectContaining({ status: 401, code: 'mfa_expired' }),
    );
  });

  it('recognizes an expired challenge from a plain-text response', async () => {
    fetch.mockResolvedValue(new Response('Invalid or expired MFA login', { status: 401 }));
    await expect(loginTwoFactor('test-mfa-token', '123456')).rejects.toMatchObject({
      status: 401, code: 'mfa_expired',
    });
  });

  it('keeps plain text login errors and their HTTP status', async () => {
    fetch.mockResolvedValue(new Response('Ungültige Anmeldedaten', { status: 401 }));
    await expect(login('admin', 'not-a-real-password')).rejects.toEqual(
      new ApiError('Ungültige Anmeldedaten', 401),
    );
  });
});
