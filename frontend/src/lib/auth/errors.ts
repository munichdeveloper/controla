import { ApiError, LOGIN_THROTTLED } from '@/lib/api';
import { messagesFor } from '@/lib/i18n';
import { api } from '@/lib/i18n/messages/api';
import { auth } from '@/lib/i18n/messages/auth';

export const MFA_LIFETIME_MS = 5 * 60 * 1000;
/** German text of the expiry notice; show `mfaExpiredMessage()` in the interface. */
export const MFA_EXPIRED_MESSAGE = auth.de.mfaExpired;

export function mfaExpiredMessage(): string {
  return messagesFor(auth).mfaExpired;
}

// A German message that already names the wait time is passed through as it is.
const WAIT_TIME_PREFIX = 'Zu viele Versuche.';

export function authErrorMessage(error: unknown, context: 'login' | 'code' | 'disable' | 'setup'): string {
  const t = messagesFor(auth);
  if (error instanceof ApiError) {
    if (error.status === 429) {
      if (error.code === LOGIN_THROTTLED) {
        const { retryAfterMinutes } = error.details as { retryAfterMinutes: number };
        return messagesFor(api).tooManyAttempts(retryAfterMinutes);
      }
      if (error.message.startsWith(WAIT_TIME_PREFIX)) return error.message;
      return t.tooManyLoginAttempts;
    }
    if (error.code === 'mfa_expired') return t.mfaExpired;
    // Managed hosting answers a wrong code with 400, the Community backend with 401.
    if (error.status === 400 && context === 'code') return t.invalidCode;
    if (error.status === 400 && context === 'disable') return t.invalidPasswordOrCode;
    if (error.status === 400) return t.invalidInput;
    if (error.status === 403) return t.securityCheckFailed;
    if (error.status === 401) {
      if (context === 'login') return t.invalidCredentials;
      if (context === 'setup') return t.sessionExpired;
      return context === 'disable' ? t.invalidPasswordOrCode : t.invalidCode;
    }
    if (error.status === 409) return t.twoFactorStatusChanged;
    if (error.status >= 500) return t.unavailable;
  }
  if (error instanceof TypeError) return t.connectionFailed;
  return error instanceof Error ? error.message : t.unknownError;
}
