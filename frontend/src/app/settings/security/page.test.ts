import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import SecuritySettingsPage from './page';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ logoutAll: vi.fn() }) }));

function render(enabled: boolean, loading = false, twoFactor = false) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading, error: false,
    isFeatureEnabled: key => (enabled && key === FEATURES.SESSION_REVOCATION) || (twoFactor && key === FEATURES.TWO_FACTOR),
    isPremium: false, showLockedFeatures: true, maxInstances: 3,
  });
  return renderToStaticMarkup(createElement(SecuritySettingsPage));
}

describe('security settings feature contract', () => {
  it('shows the action when the backend advertises session revocation', () => {
    const html = render(true);
    expect(html).toContain('Sicherheit');
    expect(html).toContain('Auf allen Geräten abmelden');
    expect(html).toContain('einschließlich dieses Geräts');
  });

  it('hides the action on older backends even when locked features are shown', () => {
    expect(render(false)).not.toContain('<button');
    expect(render(false)).toContain('noch nicht verfügbar');
  });

  it('does not offer the action while the license is loading', () => {
    expect(render(true, true)).not.toContain('<button');
  });

  it('offers two-factor settings independently of session revocation', () => {
    const html = render(false, false, true);
    expect(html).toContain('Zwei-Faktor-Anmeldung inaktiv');
    expect(html).toContain('Einrichten');
    expect(html).not.toContain('Auf allen Geräten abmelden</button>');
  });

  it('does not offer two-factor enrollment while the license is loading', () => {
    expect(render(false, true, true)).not.toContain('Einrichten');
  });
});
