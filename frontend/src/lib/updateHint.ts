import type { SystemVersionInfo } from '@/lib/types';

const KEY_PREFIX = 'controla.updateHint.dismissed.';

export function isHintVisible(info: SystemVersionInfo | undefined | null, role: string | undefined, dismissed: boolean): boolean {
  return role === 'ADMIN'
    && !!info
    && info.checkEnabled !== false
    && info.updateAvailable === true
    && !!info.latestVersion
    && !dismissed;
}

export function isDismissed(latestVersion: string | null | undefined): boolean {
  if (!latestVersion || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(KEY_PREFIX + latestVersion) === '1';
  } catch {
    return false;
  }
}

export function rememberDismissal(latestVersion: string): void {
  try {
    window.localStorage.setItem(KEY_PREFIX + latestVersion, '1');
  } catch {
    // localStorage nicht verfügbar – Hinweis nur für diese Sitzung ausblenden
  }
}

/** Nur http(s)-Links als releaseUrl zulassen. */
export function safeReleaseUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}
