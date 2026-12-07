// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, disableTwoFactor, enableTwoFactor, regenerateRecoveryCodes, setupTwoFactor } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { TwoFactorSettings } from './TwoFactorSettings';

vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('@/lib/api', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/api')>(),
  disableTwoFactor: vi.fn(), enableTwoFactor: vi.fn(), regenerateRecoveryCodes: vi.fn(), setupTwoFactor: vi.fn(),
}));

const recoveryCodes = Array.from({ length: 10 }, (_, i) => `test-recovery-code-${i}`);
const secret = 'A'.repeat(32);
const setup = {
  secret,
  otpauthUri: ['otpauth:', '//totp/test-user?secret=', secret, '&issuer=Controla&algorithm=SHA1&digits=6&period=30'].join(''),
};
const logout = vi.fn();
const writeText = vi.fn();

function auth(enabled = false) {
  vi.mocked(useAuth).mockReturnValue({
    user: { username: 'admin', email: 'admin@example.com', role: 'ADMIN', twoFactorEnabled: enabled },
    isAuthenticated: true, isLoading: false, logout, login: vi.fn(), loginTwoFactor: vi.fn(), register: vi.fn(), logoutAll: vi.fn(),
  });
}

async function startSetup() {
  render(createElement(TwoFactorSettings));
  fireEvent.click(screen.getByRole('button', { name: 'Einrichten' }));
  return screen.findByLabelText('6-stelliger Code');
}

async function enable() {
  const input = await startSetup();
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aktivieren', exact: true }));
  return screen.findByRole('list', { name: 'Recovery-Codes' });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth();
  vi.mocked(setupTwoFactor).mockResolvedValue(setup);
  vi.mocked(enableTwoFactor).mockResolvedValue({ recoveryCodes });
  vi.mocked(regenerateRecoveryCodes).mockResolvedValue({ recoveryCodes });
  vi.mocked(disableTwoFactor).mockResolvedValue(undefined);
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('two-factor security settings', () => {
  it('shows the inactive status and renders the URI as a local QR matrix plus the manual secret', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const input = await startSetup();
    expect(screen.getByRole('status').textContent).toBe('Zwei-Faktor-Anmeldung inaktiv');
    expect(screen.getByRole('img', { name: 'QR-Code für die Authenticator-App' }).tagName.toLowerCase()).toBe('svg');
    expect(screen.getByText(secret)).toBeTruthy();
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('pattern')).toBe('[0-9]{6}');
    expect(document.querySelector('img')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: 'Recovery-Codes' })).toBeNull();
  });

  it('shows all ten recovery codes once, copies them, and waits for acknowledgement before re-login', async () => {
    const list = await enable();
    expect(enableTwoFactor).toHaveBeenCalledWith('123456');
    expect(list.children).toHaveLength(10);
    for (const code of recoveryCodes) expect(list.textContent).toContain(code);
    expect(screen.getByText(/nicht noch einmal angezeigt/)).toBeTruthy();
    expect(screen.getByText('Zwei-Faktor-Anmeldung aktiv')).toBeTruthy();
    expect(screen.queryByLabelText('6-stelliger Code')).toBeNull();
    expect(screen.queryByText(secret)).toBeNull();
    expect(logout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Kopieren', exact: true }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(recoveryCodes.join('\n') + '\n'));
    expect(await screen.findByText('Recovery-Codes kopiert.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Codes gespeichert – erneut anmelden' }));
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('list', { name: 'Recovery-Codes' })).toBeNull();
  });

  it('downloads the same codes as a text file and releases the object URL', async () => {
    await enable();
    const createObjectURL = vi.fn().mockReturnValue('blob:test-download');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    let filename = '';
    let href = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
      href = this.href;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Als Textdatei herunterladen' }));
    expect(filename).toBe('controla-recovery-codes.txt');
    expect(href).toBe('blob:test-download');
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('text/plain;charset=utf-8');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    expect(text).toBe(recoveryCodes.join('\n') + '\n');
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:test-download'));
  });

  it('keeps the codes available when clipboard access fails', async () => {
    await enable();
    fireEvent.click(screen.getByRole('button', { name: 'Kopieren', exact: true }));
    expect(await screen.findByText('Recovery-Codes kopiert.')).toBeTruthy();
    writeText.mockRejectedValue(new Error('test-clipboard-unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Kopieren', exact: true }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kopieren fehlgeschlagen');
    expect(screen.queryByText('Recovery-Codes kopiert.')).toBeNull();
    expect(screen.getByRole('list', { name: 'Recovery-Codes' }).children).toHaveLength(10);
    expect(logout).not.toHaveBeenCalled();
  });

  it('does not retain codes across unmounting and returning to the page', async () => {
    await enable();
    cleanup();
    auth(true);
    render(createElement(TwoFactorSettings));
    expect(screen.queryByRole('list', { name: 'Recovery-Codes' })).toBeNull();
    expect(screen.queryByText(recoveryCodes[0])).toBeNull();
    expect(screen.getByRole('button', { name: 'Neue Recovery-Codes erzeugen' })).toBeTruthy();
  });

  it('requires a code before regenerating and displays the replacement codes once', async () => {
    auth(true);
    render(createElement(TwoFactorSettings));
    fireEvent.click(screen.getByRole('button', { name: 'Neue Recovery-Codes erzeugen' }));
    expect(regenerateRecoveryCodes).not.toHaveBeenCalled();
    expect(screen.getByText(/ersetzen alle bisherigen Codes/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code (Authenticator oder Recovery-Code)'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Neue Recovery-Codes erzeugen' }));
    await screen.findByRole('list', { name: 'Recovery-Codes' });
    expect(regenerateRecoveryCodes).toHaveBeenCalledWith('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Codes gespeichert – schließen' }));
    expect(screen.queryByRole('list', { name: 'Recovery-Codes' })).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });

  it('requires password and code to disable, then asks for re-login', async () => {
    auth(true);
    render(createElement(TwoFactorSettings));
    fireEvent.click(screen.getByRole('button', { name: 'Deaktivieren', exact: true }));
    expect(disableTwoFactor).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'not-a-real-password' } });
    fireEvent.change(screen.getByLabelText('Code (Authenticator oder Recovery-Code)'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Deaktivieren', exact: true }));
    await screen.findByRole('button', { name: 'Erneut anmelden' });
    expect(disableTwoFactor).toHaveBeenCalledWith('not-a-real-password', '123456');
    expect(screen.getByText('Zwei-Faktor-Anmeldung inaktiv')).toBeTruthy();
    expect(screen.queryByLabelText('Passwort')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Erneut anmelden' }));
    expect(logout).toHaveBeenCalledOnce();
  });

  it.each([
    [401, 'Der Code ist ungültig'],
    [429, 'Zu viele Anmeldeversuche'],
    [503, 'gerade nicht verfügbar'],
  ])('shows activation HTTP %i without displaying recovery codes', async (status, text) => {
    vi.mocked(enableTwoFactor).mockRejectedValue(new ApiError('test-error', status as number));
    const input = await startSetup();
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aktivieren', exact: true }));
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(screen.queryByRole('list', { name: 'Recovery-Codes' })).toBeNull();
    expect(screen.getByText('Zwei-Faktor-Anmeldung inaktiv')).toBeTruthy();
  });

  it('shows setup errors and allows a retry', async () => {
    vi.mocked(setupTwoFactor).mockRejectedValueOnce(new ApiError('test-error', 503));
    render(createElement(TwoFactorSettings));
    fireEvent.click(screen.getByRole('button', { name: 'Einrichten' }));
    expect((await screen.findByRole('alert')).textContent).toContain('gerade nicht verfügbar');
    fireEvent.click(screen.getByRole('button', { name: 'Einrichten' }));
    expect(await screen.findByLabelText('6-stelliger Code')).toBeTruthy();
  });

  it('keeps enabled status after incorrect disable credentials', async () => {
    auth(true);
    vi.mocked(disableTwoFactor).mockRejectedValueOnce(new ApiError('test-error', 401));
    render(createElement(TwoFactorSettings));
    fireEvent.click(screen.getByRole('button', { name: 'Deaktivieren', exact: true }));
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'not-a-real-password' } });
    fireEvent.change(screen.getByLabelText('Code (Authenticator oder Recovery-Code)'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Deaktivieren', exact: true }));
    expect((await screen.findByRole('alert')).textContent).toContain('Passwort oder Code ist ungültig');
    expect(screen.getByText('Zwei-Faktor-Anmeldung aktiv')).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
  });
});
