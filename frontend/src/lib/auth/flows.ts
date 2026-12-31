import { ApiError, type MfaRequired } from '@/lib/api';
import { authErrorMessage, MFA_LIFETIME_MS } from '@/lib/auth/errors';
import { messagesFor } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

// Framework-free steps of the login and 2FA settings forms. The components only
// translate these results into state, which keeps the security-relevant branches
// (expiry, error mapping, what is sent to the backend) testable without a DOM.

export interface MfaChallenge { token: string; expiresAt: number }

export type LoginStepResult =
  | { kind: 'done' }
  | { kind: 'challenge'; challenge: MfaChallenge }
  | { kind: 'expired' }
  /** `localize` returns the message in the language chosen at the time of the call. */
  | { kind: 'error'; message: string; localize: () => string; clearPassword?: boolean };

export interface LoginStepInput {
  challenge: MfaChallenge | null;
  username: string;
  password: string;
  code: string;
  /** Whether the server advertises two-factor support (license feature flag). */
  twoFactorAvailable: boolean;
  now?: () => number;
}

export interface LoginStepDeps {
  login: (username: string, password: string) => Promise<MfaRequired | void>;
  loginTwoFactor: (mfaToken: string, code: string) => Promise<void>;
}

export async function submitLoginStep(input: LoginStepInput, deps: LoginStepDeps): Promise<LoginStepResult> {
  const now = input.now ?? Date.now;
  const { challenge } = input;
  try {
    if (challenge) {
      if (now() >= challenge.expiresAt) return { kind: 'expired' };
      await deps.loginTwoFactor(challenge.token, input.code.trim());
      return { kind: 'done' };
    }
    const startedAt = now();
    const response = await deps.login(input.username, input.password);
    if (response) {
      if (!input.twoFactorAvailable) {
        const localize = () => messagesFor(auth).twoFactorUnavailable;
        return { kind: 'error', clearPassword: true, message: localize(), localize };
      }
      return { kind: 'challenge', challenge: { token: response.mfaToken, expiresAt: startedAt + MFA_LIFETIME_MS } };
    }
    return { kind: 'done' };
  } catch (err) {
    if (challenge && (now() >= challenge.expiresAt || (err instanceof ApiError && err.code === 'mfa_expired'))) {
      return { kind: 'expired' };
    }
    const localize = () => authErrorMessage(err, challenge ? 'code' : 'login');
    return { kind: 'error', message: localize(), localize };
  }
}

export type TwoFactorActionResult =
  | { kind: 'enabled'; recoveryCodes: string[] }
  | { kind: 'regenerated'; recoveryCodes: string[] }
  | { kind: 'disabled' }
  | { kind: 'error'; message: string };

export interface TwoFactorActionDeps {
  enable: (code: string) => Promise<{ recoveryCodes: string[] }>;
  regenerate: (code: string) => Promise<{ recoveryCodes: string[] }>;
  disable: (password: string, code: string) => Promise<void>;
}

export async function submitTwoFactorAction(
  input: { mode: 'enable' | 'regenerate' | 'disable'; code: string; password: string },
  deps: TwoFactorActionDeps,
): Promise<TwoFactorActionResult> {
  const code = input.code.trim();
  try {
    if (input.mode === 'enable') return { kind: 'enabled', recoveryCodes: (await deps.enable(code)).recoveryCodes };
    if (input.mode === 'regenerate') return { kind: 'regenerated', recoveryCodes: (await deps.regenerate(code)).recoveryCodes };
    await deps.disable(input.password, code);
    return { kind: 'disabled' };
  } catch (err) {
    return { kind: 'error', message: authErrorMessage(err, input.mode === 'disable' ? 'disable' : 'code') };
  }
}

export function recoveryCodesText(codes: string[]): string {
  return codes.join('\n') + '\n';
}
