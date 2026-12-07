// @vitest-environment jsdom
import { createElement, type ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getCurrentUser, login, loginTwoFactor } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { MFA_LIFETIME_MS } from '@/lib/auth/errors';
import { useLicense } from '@/lib/license/LicenseContext';
import LoginPage from './page';

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace }) }));
vi.mock('next/link', () => ({
  default: ({ children, ...props }: ComponentProps<'a'>) => createElement('a', props, children),
}));
vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));
vi.mock('@/lib/api', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/api')>(),
  getCurrentUser: vi.fn(), login: vi.fn(), loginTwoFactor: vi.fn(),
}));

const user = { username: 'admin', email: 'admin@example.com', role: 'ADMIN', twoFactorEnabled: true, token: 'test-token' };
const licenseState = {
  license: { edition: 'Community Edition', maxInstances: 3, features: { 'auth.two_factor': true } },
  loading: false, error: false, isPremium: false, showLockedFeatures: true, maxInstances: 3,
  isFeatureEnabled: (key: string) => key === 'auth.two_factor',
};

function AuthState() {
  const { user, isAuthenticated } = useAuth();
  return createElement('output', { 'data-testid': 'auth-state' }, isAuthenticated ? user?.username : 'signed out');
}

function openLogin() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['private'], 'previous session');
  render(createElement(QueryClientProvider, { client }, createElement(AuthProvider, null,
    createElement(LoginPage), createElement(AuthState))));
  return client;
}

async function passwordStep() {
  await waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'not-a-real-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Anmelden', exact: true }));
}

async function challengeStep() {
  vi.mocked(login).mockResolvedValue({ mfaRequired: true, mfaToken: 'test-mfa-token' });
  const client = openLogin();
  await passwordStep();
  await screen.findByLabelText('6-stelliger Code');
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(null);
  vi.mocked(login).mockResolvedValue(user);
  vi.mocked(loginTwoFactor).mockResolvedValue(user);
  vi.mocked(useLicense).mockReturnValue(licenseState);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('login and MFA interaction', () => {
  it('signs in directly without mfaRequired and clears private cached data', async () => {
    const client = openLogin();
    await passwordStep();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'));
    expect(screen.getByTestId('auth-state').textContent).toBe('admin');
    expect(client.getQueryData(['private'])).toBeUndefined();
    expect(loginTwoFactor).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('stays signed out until the numeric second step succeeds', async () => {
    const client = await challengeStep();
    const input = screen.getByLabelText('6-stelliger Code');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(screen.queryByLabelText('Passwort')).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-state').textContent).toBe('signed out');
    expect(client.getQueryData(['private'])).toBe('previous session');
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'));
    expect(loginTwoFactor).toHaveBeenCalledWith('test-mfa-token', '123456');
    expect(screen.getByTestId('auth-state').textContent).toBe('admin');
    expect(client.getQueryData(['private'])).toBeUndefined();
    expect(localStorage.getItem('token')).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('offers a recovery code and clears it when switching back', async () => {
    await challengeStep();
    fireEvent.click(screen.getByRole('link', { name: 'Recovery-Code verwenden' }));
    const code = 'a'.repeat(32);
    fireEvent.change(screen.getByLabelText('Recovery-Code'), { target: { value: code } });
    fireEvent.click(screen.getByRole('link', { name: 'Authenticator-Code verwenden' }));
    expect((screen.getByLabelText('6-stelliger Code') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('link', { name: 'Recovery-Code verwenden' }));
    fireEvent.change(screen.getByLabelText('Recovery-Code'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    await waitFor(() => expect(loginTwoFactor).toHaveBeenCalledWith('test-mfa-token', code));
  });

  it.each([
    [401, 'Der Code ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('shows HTTP %i in the second step and allows another attempt', async (status, text) => {
    await challengeStep();
    vi.mocked(loginTwoFactor).mockRejectedValueOnce(new ApiError('test-error', status as number));
    fireEvent.change(screen.getByLabelText('6-stelliger Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(screen.getByLabelText('6-stelliger Code')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-state').textContent).toBe('signed out');
    fireEvent.change(screen.getByLabelText('6-stelliger Code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    [401, 'Benutzername oder Passwort ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('shows HTTP %i on the password step', async (status, text) => {
    vi.mocked(login).mockRejectedValue(new ApiError('test-error', status as number));
    openLogin();
    await passwordStep();
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(screen.getByTestId('auth-state').textContent).toBe('signed out');
    expect(push).not.toHaveBeenCalled();
  });

  it('returns to password entry when the backend rejects an expired MFA token', async () => {
    await challengeStep();
    vi.mocked(loginTwoFactor).mockRejectedValue(new ApiError('Invalid or expired MFA login', 401, 'mfa_expired'));
    fireEvent.change(screen.getByLabelText('6-stelliger Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Anmeldung ist abgelaufen');
    expect((screen.getByLabelText('Passwort') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('6-stelliger Code')).toBeNull();
  });

  it('expires the opaque token after five minutes without another request', async () => {
    await challengeStep();
    vi.useFakeTimers();
    // Re-enter the challenge so its timer is registered with the fake clock.
    fireEvent.click(screen.getByRole('button', { name: 'Zurück zur Anmeldung' }));
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'not-a-real-password' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Anmelden', exact: true })); });
    act(() => { vi.advanceTimersByTime(MFA_LIFETIME_MS); });
    expect(screen.getByRole('alert').textContent).toContain('Anmeldung ist abgelaufen');
    expect(screen.getByLabelText('Passwort')).toBeTruthy();
    expect(loginTwoFactor).not.toHaveBeenCalled();
  });

  it('hides the second-step controls when the backend does not advertise the feature', async () => {
    vi.mocked(useLicense).mockReturnValue({ ...licenseState, license: { edition: 'Community Edition', maxInstances: 3, features: {} }, isFeatureEnabled: () => false });
    vi.mocked(login).mockResolvedValue({ mfaRequired: true, mfaToken: 'test-mfa-token' });
    openLogin();
    await passwordStep();
    expect((await screen.findByRole('alert')).textContent).toContain('noch nicht verfügbar');
    expect(screen.queryByLabelText('6-stelliger Code')).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});
