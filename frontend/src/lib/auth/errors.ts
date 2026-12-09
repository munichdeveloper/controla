import { ApiError } from '@/lib/api';

export const MFA_LIFETIME_MS = 5 * 60 * 1000;
export const MFA_EXPIRED_MESSAGE = 'Die Anmeldung ist abgelaufen. Bitte melde dich erneut mit deinem Passwort an.';

const THROTTLED_PREFIX = 'Zu viele Versuche.';

export function authErrorMessage(error: unknown, context: 'login' | 'code' | 'disable' | 'setup'): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      // The API layer builds "Zu viele Versuche. Bitte in X Minuten erneut versuchen." from Retry-After.
      if (error.message.startsWith(THROTTLED_PREFIX)) return error.message;
      return 'Zu viele Anmeldeversuche. Bitte warte einige Minuten und versuche es dann erneut.';
    }
    if (error.code === 'mfa_expired') return MFA_EXPIRED_MESSAGE;
    if (error.status === 400) return 'Bitte prüfe deine Eingaben und verwende einen gültigen Code.';
    if (error.status === 403) return 'Die Sicherheitsprüfung ist fehlgeschlagen. Bitte lade die Seite neu und versuche es erneut.';
    if (error.status === 401) {
      if (context === 'login') return 'Benutzername oder Passwort ist ungültig.';
      if (context === 'setup') return 'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.';
      return context === 'disable'
        ? 'Passwort oder Code ist ungültig. Bitte prüfe deine Eingaben.'
        : 'Der Code ist ungültig oder wurde bereits verwendet. Bitte versuche einen neuen Code.';
    }
    if (error.status === 409) return 'Der 2FA-Status wurde geändert. Bitte lade die Seite neu.';
    if (error.status >= 500) return 'Die Anmeldung oder Zwei-Faktor-Einstellung ist gerade nicht verfügbar. Bitte versuche es später erneut.';
  }
  if (error instanceof TypeError) return 'Die Verbindung zum Server ist fehlgeschlagen. Bitte prüfe deine Verbindung und versuche es erneut.';
  return error instanceof Error ? error.message : 'Ein Fehler ist aufgetreten. Bitte versuche es erneut.';
}
