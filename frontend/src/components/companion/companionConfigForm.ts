import { messagesFor } from '@/lib/i18n';
import { companion } from '@/lib/i18n/messages/companion';
import type { CompanionConfig } from '@/lib/types';

export interface CompanionFormState {
  baseUrl: string;
  apiKey: string;
  apiKeyChanged: boolean;
}

export const EMPTY_COMPANION_FORM: CompanionFormState = {
  baseUrl: '',
  apiKey: '',
  apiKeyChanged: false,
};

/** German wording, for tests. The interface takes the texts of the chosen language from the functions below. */
export const COMPANION_URL_HINT = companion.de.urlHint;
export const COMPANION_SAVE_ERROR = companion.de.saveError;

export function formFromConfig(config: CompanionConfig): CompanionFormState {
  return { baseUrl: config.baseUrl ?? '', apiKey: '', apiKeyChanged: false };
}

export function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/$/, '');
}

/** Returns the request body, or an error hint when the URL is invalid. */
export function buildCompanionPayload(
  form: CompanionFormState,
): { payload: CompanionConfig } | { hint: string } {
  const baseUrl = normalizeBaseUrl(form.baseUrl);
  if (!/^https?:\/\//.test(baseUrl)) {
    return { hint: messagesFor(companion).urlHint };
  }
  const payload: CompanionConfig = { baseUrl, apiKeyChanged: form.apiKeyChanged };
  if (form.apiKeyChanged) {
    payload.apiKey = form.apiKey;
  }
  return { payload };
}

export function saveErrorMessage(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  const message = (err as { message?: unknown } | null)?.message;
  if (typeof status === 'number' && typeof message === 'string' && message.trim()) {
    return message;
  }
  return messagesFor(companion).saveError;
}
