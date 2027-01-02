import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGuard } from './AppShell';

const state = vi.hoisted(() => ({ isAuthenticated: false, isLoading: false, pathname: '/' }));
const replace = vi.hoisted(() => vi.fn());

// Static rendering skips effects; run them immediately to observe the redirect.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: (effect: () => void) => effect(),
}));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => state, AuthProvider: () => null }));
vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn(), LicenseProvider: () => null }));
vi.mock('@/lib/theme/ThemeContext', () => ({ ThemeProvider: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname, useRouter: () => ({ replace }) }));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('@/lib/api', () => ({ getVersion: vi.fn() }));
vi.mock('@/components/UpdateHint', () => ({ UpdateHint: () => null, useSystemVersion: () => undefined }));

const protectedPaths = ['/', '/ai-models', '/settings/backups', '/settings/alerts', '/instances/demo'];
const publicPaths = ['/login', '/forgot-password', '/reset-password', '/accept-invite', '/settings/alerts/confirm'];

function render() {
  const Page = vi.fn(() => createElement('div', null, 'Seiteninhalt'));
  const html = renderToStaticMarkup(createElement(AuthGuard, null, createElement(Page)));
  return { html, Page };
}

describe('AuthGuard', () => {
  beforeEach(() => {
    replace.mockReset();
    Object.assign(state, { isAuthenticated: false, isLoading: false, pathname: '/' });
  });

  it.each(protectedPaths)('redirects %s to the login without a session', (pathname) => {
    state.pathname = pathname;
    const { html, Page } = render();
    expect(replace).toHaveBeenCalledWith('/login');
    expect(html).toContain('role="status"');
    expect(Page).not.toHaveBeenCalled();
  });

  it.each(protectedPaths)('holds back %s while the session is checked', (pathname) => {
    Object.assign(state, { pathname, isLoading: true });
    const { html, Page } = render();
    expect(replace).not.toHaveBeenCalled();
    expect(html).toContain('role="status"');
    expect(Page).not.toHaveBeenCalled();
  });

  it.each(protectedPaths)('renders %s for a signed-in user', (pathname) => {
    Object.assign(state, { pathname, isAuthenticated: true });
    expect(render().html).toBe('<div>Seiteninhalt</div>');
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(publicPaths)('renders the public page %s immediately', (pathname) => {
    for (const isLoading of [true, false]) {
      Object.assign(state, { pathname, isLoading });
      expect(render().html).toBe('<div>Seiteninhalt</div>');
    }
    expect(replace).not.toHaveBeenCalled();
  });
});
