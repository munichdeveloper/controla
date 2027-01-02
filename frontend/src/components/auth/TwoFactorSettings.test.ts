import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/lib/auth/AuthContext';
import { encodeQr } from '@/lib/qr';
import { MfaCodeStep } from './MfaCodeStep';
import { OtpQrCode, RecoveryCodesDisplay, TwoFactorSettings } from './TwoFactorSettings';

vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: vi.fn() }));

const secret = 'A'.repeat(32);
const uri = ['otpauth:', '//totp/test-user?secret=', secret, '&issuer=Controla&algorithm=SHA1&digits=6&period=30'].join('');
const recoveryCodes = Array.from({ length: 10 }, (_, i) => `test-recovery-code-${i}`);

function settings(enabled: boolean) {
  vi.mocked(useAuth).mockReturnValue({
    user: { username: 'admin', email: 'admin@example.com', role: 'ADMIN', twoFactorEnabled: enabled },
    isAuthenticated: true, isLoading: false, logout: vi.fn(), login: vi.fn(), loginTwoFactor: vi.fn(), loginTenant: vi.fn(),
    register: vi.fn(), logoutAll: vi.fn(),
  });
  return renderToStaticMarkup(createElement(TwoFactorSettings));
}

beforeEach(() => vi.clearAllMocks());

describe('two-factor settings status', () => {
  it('shows inactive with a setup button', () => {
    const html = settings(false);
    expect(html).toContain('Zwei-Faktor-Anmeldung inaktiv');
    expect(html).toContain('>Einrichten<');
    expect(html).not.toContain('Deaktivieren');
    expect(html).not.toContain('<form');
  });

  it('shows active with regenerate and deactivate actions', () => {
    const html = settings(true);
    expect(html).toContain('Zwei-Faktor-Anmeldung aktiv');
    expect(html).toContain('>Neue Recovery-Codes erzeugen<');
    expect(html).toContain('>Deaktivieren<');
    expect(html).not.toContain('>Einrichten<');
  });
});

describe('QR code', () => {
  it('is an inline SVG built locally, never an image URL', () => {
    const html = renderToStaticMarkup(createElement(OtpQrCode, { uri }));
    expect(html).toContain('<svg');
    expect(html).toContain('aria-label="QR-Code für die Authenticator-App"');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('http');
    expect(html).not.toContain(secret);
    const size = encodeQr(uri).length + 8;
    expect(html).toContain(`viewBox="0 0 ${size} ${size}"`);
  });

  it('points to manual entry when the URI cannot be encoded', () => {
    const html = renderToStaticMarkup(createElement(OtpQrCode, { uri: 'x'.repeat(5000) }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Secret manuell');
    expect(html).not.toContain('<svg');
  });
});

describe('recovery codes display', () => {
  const render = (requiresLogin: boolean) => renderToStaticMarkup(createElement(RecoveryCodesDisplay, {
    codes: recoveryCodes, requiresLogin, onDone: vi.fn(),
  }));

  it('lists all ten codes once with copy and download actions and the one-time hint', () => {
    const html = render(true);
    expect(html.match(/<li /g)).toHaveLength(10);
    for (const code of recoveryCodes) expect(html).toContain(code);
    expect(html).toContain('nicht noch einmal angezeigt');
    expect(html).toContain('>Kopieren<');
    expect(html).toContain('>Als Textdatei herunterladen<');
    expect(html).toContain('Codes gespeichert – erneut anmelden');
  });

  it('only closes after regenerating, since sessions stay valid', () => {
    const html = render(false);
    expect(html).toContain('Codes gespeichert – schließen');
    expect(html).not.toContain('erneut anmelden');
  });
});

describe('login second step', () => {
  const render = (recovery: boolean) => renderToStaticMarkup(createElement(MfaCodeStep, {
    recovery, code: '', disabled: false, onCodeChange: vi.fn(), onToggleRecovery: vi.fn(), onBack: vi.fn(),
  }));

  it('asks for a six-digit code with a numeric keypad and offers the recovery code link', () => {
    const html = render(false);
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('>6-stelliger Code<');
    expect(html).toContain('>Recovery-Code verwenden<');
    expect(html).toContain('Zurück zur Anmeldung');
  });

  it('switches to a text field for recovery codes', () => {
    const html = render(true);
    expect(html).toContain('inputMode="text"');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('>Recovery-Code<');
    expect(html).toContain('>Authenticator-Code verwenden<');
  });
});
