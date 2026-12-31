// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '@/components/ThemeToggle';
import { apiFetch } from '@/lib/api';
import { authErrorMessage } from '@/lib/auth/errors';
import { submitLoginStep } from '@/lib/auth/flows';
import { defineMessages, getLocale, LOCALE_STORAGE_KEY, setLocale } from '.';
import { auth } from './messages/auth';

vi.mock('@/lib/theme/ThemeContext', () => ({ useTheme: () => ({ toggleTheme: () => {} }) }));

const title = () => document.querySelector('button')?.title;
let cleanup: (() => void) | undefined;

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  } as Storage;
}

function block() {
  const blocked = () => { throw new DOMException('blocked', 'SecurityError'); };
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(blocked);
}

async function mount() {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  cleanup = () => { act(() => root.unmount()); container.remove(); };
  await act(async () => root.render(createElement(ThemeToggle)));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.defineProperty(window, 'localStorage', { configurable: true, get: () => storage });
  storage.clear();
  document.documentElement.lang = 'de';
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US', 'en']);
});
const storage = memoryStorage();

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  setLocale('de'); // also forgets a choice that could not be stored
  vi.unstubAllGlobals();
});

describe('getLocale', () => {
  it('is de without a stored value, even in an English browser', () => {
    expect(getLocale()).toBe('de');
  });

  it.each(['', 'fr', 'EN', 'en-US'])('is de for the invalid value "%s"', (value) => {
    storage.setItem(LOCALE_STORAGE_KEY, value);
    expect(getLocale()).toBe('de');
  });

  it('is de when storage is blocked, and still allows a choice for this page view', () => {
    block();
    expect(getLocale()).toBe('de');
    setLocale('en');
    expect(getLocale()).toBe('en');
  });

  it('uses a valid stored value', () => {
    storage.setItem(LOCALE_STORAGE_KEY, 'en');
    expect(getLocale()).toBe('en');
  });
});

describe('components', () => {
  it('update on setLocale without a reload and keep the html lang in step', async () => {
    await mount();
    expect(title()).toBe('Hell / Dunkel');
    await act(async () => setLocale('en'));
    expect(title()).toBe('Light / dark');
    expect(document.documentElement.lang).toBe('en');
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    await act(async () => setLocale('de'));
    expect(title()).toBe('Hell / Dunkel');
    expect(document.documentElement.lang).toBe('de');
  });

  it('follow a change made in another tab', async () => {
    await mount();
    await act(async () => {
      storage.setItem(LOCALE_STORAGE_KEY, 'en');
      window.dispatchEvent(new StorageEvent('storage', { key: LOCALE_STORAGE_KEY }));
    });
    expect(title()).toBe('Light / dark');
    expect(document.documentElement.lang).toBe('en');
  });

  it('hydrate German server markup without errors and then show the stored language', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(createElement(ThemeToggle));
    storage.setItem(LOCALE_STORAGE_KEY, 'en');
    const errors = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(errors);
    await act(async () => {
      const root = hydrateRoot(container, createElement(ThemeToggle), { onRecoverableError: errors });
      cleanup = () => { act(() => root.unmount()); container.remove(); };
    });
    expect(errors).not.toHaveBeenCalled();
    expect(title()).toBe('Light / dark');
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('apiFetch', () => {
  const sentHeaders = async (init?: RequestInit) => {
    const fetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal('fetch', fetch);
    await apiFetch('/api/test', init);
    return fetch.mock.calls[0][1].headers as Record<string, string>;
  };

  it('sends the chosen language as Accept-Language', async () => {
    expect((await sentHeaders())['Accept-Language']).toBe('de');
    setLocale('en');
    expect((await sentHeaders())['Accept-Language']).toBe('en');
  });

  it.each(['Accept-Language', 'accept-language'])('keeps a %s header set by the caller', async (name) => {
    setLocale('en');
    expect(await sentHeaders({ headers: { [name]: 'fr' } })).toEqual({ [name]: 'fr' });
  });
});

describe('texts from helpers', () => {
  it('follow the language chosen at the time of the call', async () => {
    const login = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const result = await submitLoginStep(
      { challenge: null, username: 'admin', password: 'not-a-real-password', code: '', twoFactorAvailable: true },
      { login, loginTwoFactor: vi.fn() },
    );
    if (result.kind !== 'error') throw new Error('expected an error');
    expect(result.localize()).toBe(auth.de.connectionFailed);
    setLocale('en');
    expect(result.localize()).toBe(auth.en.connectionFailed);
  });

  it('translates a throttled login, whatever the language was when it happened', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': '60' } })));
    const { login } = await import('@/lib/api');
    const error = await login('admin', 'not-a-real-password').catch((e: unknown) => e);
    expect(authErrorMessage(error, 'login')).toBe('Zu viele Versuche. Bitte in 1 Minuten erneut versuchen.');
    setLocale('en');
    expect(authErrorMessage(error, 'login')).toBe('Too many attempts. Please try again in 1 minute.');
  });
});

// Checked by `npm run typecheck`: an unused @ts-expect-error fails it.
export function typeChecks() {
  const de = { title: 'Titel', count: (n: number) => `${n} Stück` };
  // @ts-expect-error missing key
  defineMessages({ de, en: { title: 'Title' } });
  // @ts-expect-error text instead of function
  defineMessages({ de, en: { title: 'Title', count: 'items' } });
  // @ts-expect-error function instead of text
  defineMessages({ de, en: { title: () => 'Title', count: (n) => `${n} items` } });
  // @ts-expect-error different parameter type
  defineMessages({ de, en: { title: 'Title', count: (n: string) => n } });
  // @ts-expect-error unknown key
  defineMessages({ de, en: { title: 'Title', count: (n) => `${n} items`, extra: 'x' } });
}
