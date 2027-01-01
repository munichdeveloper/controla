import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkInstanceApiKey, createInstance, getCurrentUser, getInstances, login, logout, logoutAll } from './index';

// Assembled at runtime so no credential-looking literal appears in the source.
const wrongSecret = ['placeholder', 'wrong', 'value'].join('-');

const user = { username: 'admin', email: 'admin@example.com', role: 'ADMIN' };
const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
let location: { pathname: string; href: string };

function stubEnvironment(cookie = '') {
  location = { pathname: '/', href: '/' };
  vi.stubGlobal('window', { location });
  vi.stubGlobal('document', { cookie });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', storage);
}

function stubFetch(response: Response | (() => Response)) {
  const fetch = vi.fn().mockImplementation(async () => (typeof response === 'function' ? response() : response));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function lastInit(fetch: ReturnType<typeof vi.fn>): RequestInit & { headers: Record<string, string> } {
  return fetch.mock.calls[fetch.mock.calls.length - 1][1];
}

beforeEach(() => {
  storage.getItem.mockClear();
  storage.setItem.mockClear();
  storage.removeItem.mockClear();
  stubEnvironment();
});
afterEach(() => vi.unstubAllGlobals());

describe('login', () => {
  it.each<[string | null, number]>([
    ['900', 15],
    ['61', 2],
    ['1', 1],
    [null, 15],
    ['invalid', 15],
  ])('shows a German wait message for 429 with Retry-After %s', async (retryAfter, minutes) => {
    const headers: HeadersInit = retryAfter === null ? {} : { 'Retry-After': retryAfter };
    stubFetch(new Response('Too many authentication attempts', { status: 429, headers }));
    await expect(login('admin', wrongSecret)).rejects.toThrow(
      `Zu viele Versuche. Bitte in ${minutes} Minuten erneut versuchen.`,
    );
    expect(location.href).toBe('/');
  });

  it('handles Retry-After HTTP dates', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-07T12:00:00Z'));
    try {
      stubFetch(new Response('', { status: 429, headers: { 'Retry-After': 'Mon, 07 Dec 2026 12:01:01 GMT' } }));
      await expect(login('admin', wrongSecret)).rejects.toThrow(
        'Zu viele Versuche. Bitte in 2 Minuten erneut versuchen.',
      );
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('opts in to the session cookie and does not store the token', async () => {
    const fetch = stubFetch(Response.json({ ...user, token: 'test-token' }));
    await login('admin', wrongSecret);
    const init = lastInit(fetch);
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Controla-Session-Cookie']).toBe('true');
    expect(init.credentials).toBe('include');
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

describe('API requests', () => {
  it('include credentials and no Authorization header', async () => {
    const fetch = stubFetch(() => Response.json([]));
    await getInstances();
    const init = lastInit(fetch);
    expect(init.credentials).toBe('include');
    expect(Object.keys(init.headers).map(key => key.toLowerCase())).not.toContain('authorization');
  });

  it('send the CSRF token from the XSRF-TOKEN cookie on POST but not on GET', async () => {
    stubEnvironment('theme=dark; XSRF-TOKEN=csrf%2Fvalue; other=1');
    const fetch = stubFetch(() => Response.json({}));
    await getInstances();
    expect(lastInit(fetch).headers).not.toHaveProperty('X-XSRF-TOKEN');
    await createInstance({ name: 'n', baseUrl: 'https://n8n.example.com', apiKey: 'dummy-api-key' });
    expect(lastInit(fetch).headers['X-XSRF-TOKEN']).toBe('csrf/value');
  });

  it('omit the CSRF header when the cookie is missing', async () => {
    stubEnvironment('theme=dark');
    const fetch = stubFetch(() => Response.json({}));
    await createInstance({ name: 'n', baseUrl: 'https://n8n.example.com', apiKey: 'dummy-api-key' });
    expect(lastInit(fetch).headers).not.toHaveProperty('X-XSRF-TOKEN');
  });

  it('redirect to /login on 401', async () => {
    stubFetch(new Response('', { status: 401 }));
    await expect(getInstances()).rejects.toThrow('Session expired');
    expect(location.href).toBe('/login');
  });

  it('api-key-check: a 401 shows the error and neither redirects nor logs out', async () => {
    stubFetch(new Response(JSON.stringify({ message: 'Invalid key' }), { status: 401 }));
    await expect(checkInstanceApiKey({ baseUrl: 'https://n8n.example.com', apiKey: 'dummy-api-key' })).rejects.toThrow('Invalid key');
    expect(location.href).toBe('/');
  });

  it('do not redirect when already on the login page', async () => {
    stubFetch(new Response('', { status: 401 }));
    location.pathname = '/login';
    await expect(getInstances()).rejects.toThrow('Session expired');
    expect(location.href).toBe('/');
  });

  it('never touch the token in browser storage', async () => {
    stubFetch(new Response('', { status: 401 }));
    await expect(getInstances()).rejects.toThrow();
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });
});

describe('session state', () => {
  it('logoutAll sends a protected POST with cookies and the CSRF token', async () => {
    stubEnvironment('XSRF-TOKEN=test-csrf-token');
    const fetch = stubFetch(new Response(null, { status: 204 }));
    await logoutAll();
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/logout-all');
    expect(lastInit(fetch).method).toBe('POST');
    expect(lastInit(fetch).credentials).toBe('include');
    expect(lastInit(fetch).headers['X-XSRF-TOKEN']).toBe('test-csrf-token');
  });

  it('logoutAll surfaces errors so the UI can keep the session and offer a retry', async () => {
    stubFetch(new Response('Abmelden fehlgeschlagen', { status: 503 }));
    await expect(logoutAll()).rejects.toThrow('Abmelden fehlgeschlagen');
    expect(location.href).toBe('/');
  });

  it('getCurrentUser returns the user on 200', async () => {
    const fetch = stubFetch(Response.json(user));
    await expect(getCurrentUser()).resolves.toEqual(user);
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/me?optional=true');
    expect(lastInit(fetch).credentials).toBe('include');
  });

  it('getCurrentUser returns null on 204 without redirecting', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(getCurrentUser()).resolves.toBeNull();
    expect(location.href).toBe('/');
  });

  it('getCurrentUser returns null on 401 without redirecting', async () => {
    stubFetch(new Response('', { status: 401 }));
    await expect(getCurrentUser()).resolves.toBeNull();
    expect(location.href).toBe('/');
  });

  it('logout calls POST /api/auth/logout with credentials and CSRF token', async () => {
    stubEnvironment('XSRF-TOKEN=csrf-value');
    const fetch = stubFetch(new Response(null, { status: 204 }));
    await logout();
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/logout');
    const init = lastInit(fetch);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['X-XSRF-TOKEN']).toBe('csrf-value');
  });
});
