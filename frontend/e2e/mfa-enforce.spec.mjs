import { test, expect, mockApi, password } from './fixtures.mjs';

// Values assembled at runtime; none of them is a real credential.
const secret = 'A'.repeat(32);
const otpauthUri = ['otpauth:', '//totp/member?secret=', secret, '&issuer=Controla&algorithm=SHA1&digits=6&period=30'].join('');
const code = '0'.repeat(6);

test('a member without 2FA sets it up, signs in with a code and sees the instances', async ({ page }) => {
  await mockApi(page, {
    edition: 'Hosted Ops',
    features: { 'auth.two_factor': true, 'security.mfa-enforce': true },
  });
  let enabled = false;
  const calls = [];
  const signedIn = request => /controla_session=/.test(request.headers().cookie || '');
  const startSession = url => page.context().addCookies([{ name: 'controla_session', value: 'admin', url: url.origin }]);
  // Managed Hosting answers the sign-in without the profile.
  const session = { token: 'test-token', tenantId: 'test-tenant', readOnly: true };

  // Registered after the fixtures, so it answers first and hands the rest on.
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(path);
    if (path === '/license' || path === '/auth/logout') return route.fallback();
    if (path === '/auth/login') {
      if (enabled) return route.fulfill({ json: { mfaRequired: true, mfaToken: 'test-mfa-token' } });
      await startSession(url);
      return route.fulfill({ json: session });
    }
    if (path === '/auth/login/2fa') {
      expect(request.postDataJSON()).toEqual({ mfaToken: 'test-mfa-token', code });
      await startSession(url);
      return route.fulfill({ json: session });
    }
    if (!signedIn(request)) return route.fallback();
    if (path === '/auth/me') {
      return route.fulfill({ json: {
        username: 'admin', email: 'member@example.com', role: 'MEMBER', twoFactorEnabled: enabled,
        permissions: { write: false, diagnostics: false, billing: false, team: false },
        mfaSetupRequired: !enabled,
      } });
    }
    if (path === '/auth/2fa/setup') return route.fulfill({ json: { secret, otpauthUri } });
    if (path === '/auth/2fa/enable') {
      enabled = true;
      // Enabling ends all sessions.
      await page.context().clearCookies({ name: 'controla_session' });
      return route.fulfill({ json: { recoveryCodes: ['test-recovery-code'] } });
    }
    if (!enabled) return route.fulfill({ status: 403, json: { error: 'mfa_setup_required' } });
    return route.fallback();
  });

  const signIn = async () => {
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  };

  await page.goto('/login');
  await signIn();
  await expect(page.getByRole('heading', { name: 'Dein Team verlangt 2FA' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.goto('/settings/alerts');
  await expect(page.getByRole('heading', { name: 'Dein Team verlangt 2FA' })).toBeVisible();
  expect(calls.filter(path => /^\/(instances|alerts)/.test(path))).toEqual([]);

  await page.getByRole('button', { name: 'Einrichten' }).click();
  await page.getByLabel('6-stelliger Code').fill(code);
  await page.getByRole('button', { name: 'Aktivieren' }).click();
  await page.getByRole('button', { name: 'Codes gespeichert – erneut anmelden' }).click();

  await expect(page).toHaveURL('/login');
  await signIn();
  await page.getByLabel('6-stelliger Code').fill(code);
  await page.getByRole('button', { name: 'Code bestätigen' }).click();
  await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Production n8n' }).first()).toBeVisible();
});
