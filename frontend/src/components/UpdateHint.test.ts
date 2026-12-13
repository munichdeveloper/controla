import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateHintView } from './UpdateHint';
import { isDismissed, isHintVisible, rememberDismissal } from '@/lib/updateHint';
import { SYSTEM_UPDATE_CHECK } from '@/lib/license/features';
import type { SystemVersionInfo } from '@/lib/types';

const info: SystemVersionInfo = {
  currentVersion: '1.5.0',
  latestVersion: '1.6.0',
  updateAvailable: true,
  releaseUrl: 'https://example.com/releases/v1.6.0',
  publishedAt: null,
  checkedAt: null,
  checkEnabled: true,
};

describe('isHintVisible', () => {
  it('shows for admin with update available', () => {
    expect(isHintVisible(info, 'ADMIN', false)).toBe(true);
  });
  it('hides for non-admin, no update, disabled check, missing data or dismissal', () => {
    expect(isHintVisible(info, 'USER', false)).toBe(false);
    expect(isHintVisible(info, undefined, false)).toBe(false);
    expect(isHintVisible({ ...info, updateAvailable: false }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible({ ...info, updateAvailable: null }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible({ ...info, checkEnabled: false }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible(undefined, 'ADMIN', false)).toBe(false);
    expect(isHintVisible(info, 'ADMIN', true)).toBe(false);
  });
});

describe('dismissal', () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  };
  afterEach(() => store.clear());

  it('is remembered per latestVersion', () => {
    expect(isDismissed('1.6.0')).toBe(false);
    rememberDismissal('1.6.0');
    expect(isDismissed('1.6.0')).toBe(true);
    expect(isDismissed('1.7.0')).toBe(false);
  });
});

describe('UpdateHintView', () => {
  it('shows both versions and the release link', () => {
    const html = renderToStaticMarkup(createElement(UpdateHintView, { info, onDismiss: () => {} }));
    expect(html).toContain('Neue Version verfügbar: v1.6.0');
    expect(html).toContain('installiert: v1.5.0');
    expect(html).toContain('href="https://example.com/releases/v1.6.0"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });
});

describe('useSystemVersion / UpdateHint gating', () => {
  const state = {
    isAuthenticated: true,
    role: 'ADMIN' as string | undefined,
    features: {} as Record<string, boolean>,
    queryData: undefined as SystemVersionInfo | undefined,
  };
  const useQueryMock = vi.fn();
  const getSystemVersionMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    useQueryMock.mockReset();
    getSystemVersionMock.mockReset();
    state.isAuthenticated = true;
    state.role = 'ADMIN';
    state.features = {};
    state.queryData = undefined;
    // Wie React Query: ohne enabled wird weder queryFn aufgerufen noch Daten geliefert.
    useQueryMock.mockImplementation((opts: { enabled: boolean; queryFn: () => unknown }) => {
      if (opts.enabled) void opts.queryFn();
      return { data: opts.enabled ? state.queryData : undefined };
    });
    vi.doMock('@tanstack/react-query', () => ({ useQuery: useQueryMock }));
    vi.doMock('@/lib/api', () => ({ getSystemVersion: getSystemVersionMock }));
    vi.doMock('@/lib/auth/AuthContext', () => ({
      useAuth: () => ({
        isAuthenticated: state.isAuthenticated,
        user: state.isAuthenticated ? { role: state.role } : null,
      }),
    }));
    vi.doMock('@/lib/license/LicenseContext', () => ({
      useLicense: () => ({ isFeatureEnabled: (k: string) => state.features[k] === true }),
    }));
  });

  afterEach(() => {
    vi.doUnmock('@tanstack/react-query');
    vi.doUnmock('@/lib/api');
    vi.doUnmock('@/lib/auth/AuthContext');
    vi.doUnmock('@/lib/license/LicenseContext');
  });

  async function renderHint(): Promise<string> {
    const mod = await import('./UpdateHint');
    return renderToStaticMarkup(createElement(mod.UpdateHint));
  }

  it('makes no request and renders nothing when the feature key is absent', async () => {
    state.queryData = info;
    expect(await renderHint()).toBe('');
    expect(useQueryMock).toHaveBeenCalled();
    for (const [opts] of useQueryMock.mock.calls) expect(opts.enabled).toBe(false);
    expect(getSystemVersionMock).not.toHaveBeenCalled();
  });

  it('makes no request and renders nothing when the feature key is false', async () => {
    state.features = { [SYSTEM_UPDATE_CHECK]: false };
    state.queryData = info;
    expect(await renderHint()).toBe('');
    for (const [opts] of useQueryMock.mock.calls) expect(opts.enabled).toBe(false);
    expect(getSystemVersionMock).not.toHaveBeenCalled();
  });

  it('requests the version only when the key is enabled and the user is signed in', async () => {
    state.features = { [SYSTEM_UPDATE_CHECK]: true };
    await renderHint();
    for (const [opts] of useQueryMock.mock.calls) {
      expect(opts.enabled).toBe(true);
      expect(opts.staleTime).toBe(60 * 60 * 1000);
    }
    expect(getSystemVersionMock).toHaveBeenCalled();

    useQueryMock.mockClear();
    getSystemVersionMock.mockClear();
    state.isAuthenticated = false;
    await renderHint();
    for (const [opts] of useQueryMock.mock.calls) expect(opts.enabled).toBe(false);
    expect(getSystemVersionMock).not.toHaveBeenCalled();
  });

  it('renders nothing and does not throw when the request failed (no data)', async () => {
    state.features = { [SYSTEM_UPDATE_CHECK]: true };
    state.queryData = undefined;
    expect(await renderHint()).toBe('');
  });
});
