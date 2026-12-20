import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import { Footer } from './AppShell';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn(), LicenseProvider: () => null }));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true }), AuthProvider: () => null }));
vi.mock('@/lib/theme/ThemeContext', () => ({ ThemeProvider: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('@/lib/api', () => ({ getVersion: vi.fn(() => new Promise(() => {})) }));

function render(keys: string[], isPremium: boolean) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading: false, error: false, isPremium, showLockedFeatures: true, maxInstances: 3,
    isFeatureEnabled: (k: string) => keys.includes(k),
  });
  return renderToStaticMarkup(createElement(Footer));
}

describe('footer by feature key (system.version: GET /api/version, Premium)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the hosted display with system.version, regardless of edition name', () => {
    for (const premium of [true, false]) {
      const html = render(['system.version'], premium);
      expect(html).toContain('Controla ·');
      expect(html).toContain('animate-pulse');
    }
  });

  it('shows no footer without system.version, even for the hosted edition', () => {
    expect(render([], true)).toBe('');
    expect(render([], false)).toBe('');
  });
});
