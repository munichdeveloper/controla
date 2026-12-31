// @vitest-environment jsdom
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadOnLocaleChange } from '@/components/AppShell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { apiFetch } from '@/lib/api';
import { authErrorMessage } from '@/lib/auth/errors';
import { submitLoginStep } from '@/lib/auth/flows';
import { defineMessages, getLocale, LOCALE_STORAGE_KEY, setLocale, useRevealPage } from '.';
import { LOCALE_BOOT_SCRIPT, LOCALE_PENDING_ATTRIBUTE, LOCALE_PENDING_TIMEOUT_MS } from './boot';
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
});
const storage = memoryStorage();

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  setLocale('de'); // also forgets a choice that could not be stored
  vi.unstubAllGlobals();
});

function browser(...languages: string[]) {
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

const DETECTED = [['de-DE', 'de'], ['de-AT', 'de'], ['en-US', 'en'], ['fr-FR', 'en']] as const;

/** Runs the script of app/layout.js and returns the language it decided on. */
function boot() {
  const root = document.documentElement;
  root.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
  root.lang = 'de';
  new Function(LOCALE_BOOT_SCRIPT)();
  expect(root.hasAttribute(LOCALE_PENDING_ATTRIBUTE)).toBe(root.lang === 'en');
  return root.lang;
}

describe('getLocale', () => {
  it.each(DETECTED)('follows the browser language %s without a stored value', (language, expected) => {
    browser(language);
    expect(getLocale()).toBe(expected);
    expect(boot()).toBe(expected);
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('only looks at the first preferred language', () => {
    browser('fr-FR', 'de-DE');
    expect(getLocale()).toBe('en');
  });

  it.each(['', 'fr', 'EN', 'en-US'])('ignores the invalid value "%s"', (value) => {
    storage.setItem(LOCALE_STORAGE_KEY, value);
    browser('de-DE');
    expect(getLocale()).toBe('de');
    browser('en-US');
    expect(getLocale()).toBe('en');
  });

  it('follows the browser when storage is blocked, and still allows a choice for this page view', () => {
    block();
    browser('en-US');
    expect(getLocale()).toBe('en');
    expect(boot()).toBe('en');
    setLocale('de');
    expect(getLocale()).toBe('de');
  });

  it.each(['de', 'en'] as const)('prefers the stored choice %s over the browser', (stored) => {
    storage.setItem(LOCALE_STORAGE_KEY, stored);
    for (const [language] of DETECTED) {
      browser(language);
      expect(getLocale()).toBe(stored);
      expect(boot()).toBe(stored);
    }
  });
});

describe('the page hidden before first paint', () => {
  it('is shown once it is rendered in English', async () => {
    const Page = () => { useRevealPage(); return createElement(ThemeToggle); };
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(createElement(Page));
    browser('en-US');
    boot();
    await act(async () => {
      const root = hydrateRoot(container, createElement(Page));
      cleanup = () => { act(() => root.unmount()); container.remove(); };
    });
    expect(title()).toBe('Light / dark');
    expect(document.documentElement.hasAttribute(LOCALE_PENDING_ATTRIBUTE)).toBe(false);
  });

  it('is shown after a timeout if the app never takes over', () => {
    vi.useFakeTimers();
    browser('en-US');
    boot();
    vi.advanceTimersByTime(LOCALE_PENDING_TIMEOUT_MS);
    expect(document.documentElement.hasAttribute(LOCALE_PENDING_ATTRIBUTE)).toBe(false);
    vi.useRealTimers();
  });
});

describe('queries with backend texts', () => {
  it('are reloaded when the language changes, others are not', async () => {
    const client = new QueryClient();
    const load = vi.fn(async () => getLocale());
    const other = vi.fn(async () => getLocale());
    const report = new QueryObserver(client, { queryKey: ['diagnostics', 'demo'], queryFn: load });
    const settings = new QueryObserver(client, { queryKey: ['alertSettings'], queryFn: other });
    const unsubscribe = [report.subscribe(() => {}), settings.subscribe(() => {}), reloadOnLocaleChange(client)];
    // Switched while the first load is still in flight.
    setLocale('en');
    await vi.waitFor(() => expect(report.getCurrentResult().data).toBe('en'));
    setLocale('de');
    await vi.waitFor(() => expect(report.getCurrentResult().data).toBe('de'));
    expect(load).toHaveBeenCalledTimes(3);
    expect(other).toHaveBeenCalledTimes(1);
    unsubscribe.forEach((stop) => stop());
    client.clear();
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
