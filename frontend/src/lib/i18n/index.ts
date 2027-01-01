// Interface language. See docs/I18N.md.
import { useEffect, useSyncExternalStore } from 'react';
import { LOCALE_PENDING_ATTRIBUTE, LOCALE_STORAGE_KEY } from './boot';

export { LOCALE_STORAGE_KEY };

export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
/** Language of the server markup. */
export const DEFAULT_LOCALE: Locale = 'de';

const listeners = new Set<() => void>();
// Choice that could not be persisted (storage blocked or full); valid until the page is left.
let unsaved: Locale | null = null;

function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

/** `de` if the first preferred browser language is German, else `en`. */
function browserLocale(): Locale {
  if (!window.navigator) return DEFAULT_LOCALE;
  const preferred = window.navigator.languages?.[0] || window.navigator.language || '';
  return preferred.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/**
 * The stored choice, else the browser language (never written to storage);
 * `de` on the server.
 */
export function getLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  if (unsaved) return unsaved;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : browserLocale();
  } catch {
    return browserLocale();
  }
}

function syncDocumentLanguage(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = getLocale();
}

function notify(): void {
  syncDocumentLanguage();
  listeners.forEach((listener) => listener());
}

export function setLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    unsaved = null;
  } catch {
    unsaved = locale;
  }
  notify();
}

/** Calls the listener after the language was chosen here or in another tab. */
export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  // Changes made in other tabs; key null means the storage was cleared.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return;
    unsaved = null;
    syncDocumentLanguage();
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** The chosen language for components; re-renders them when it changes. */
export function useLocale(): Locale {
  // The server snapshot also serves hydration, so server and client markup match.
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => DEFAULT_LOCALE);
  useEffect(syncDocumentLanguage, [locale]);
  return locale;
}

/** Shows the page hidden by LOCALE_BOOT_SCRIPT once it is rendered in the chosen language. */
export function useRevealPage(): void {
  const locale = useLocale();
  useEffect(() => {
    // Hydration still renders German; the render after it has the chosen language.
    if (locale === getLocale()) document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
  }, [locale]);
}

type Entry = string | ((...args: never[]) => string);

/** Shape every other language has to match: same keys, text stays text, function stays function. */
export type Translation<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => string ? (...args: A) => string : string;
};

export interface MessageBundle<T> {
  de: Translation<T>;
  en: Translation<T>;
}

export function defineMessages<T extends Record<string, Entry>>(bundle: { de: T; en: Translation<NoInfer<T>> }): MessageBundle<T> {
  return bundle as unknown as MessageBundle<T>;
}

/** Texts in the current language, for helpers. Call it when the text is needed, never at module level. */
export function messagesFor<T>(bundle: MessageBundle<T>): Translation<T> {
  return bundle[getLocale()];
}

/** Texts in the current language, for components. */
export function useMessages<T>(bundle: MessageBundle<T>): Translation<T> {
  return bundle[useLocale()];
}
