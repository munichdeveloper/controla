import type { BackupSettings, BackupTargetType } from '@/lib/types';
import { messagesFor } from '@/lib/i18n';
import { backups } from '@/lib/i18n/messages/backups';

export const SECRET_FIELDS = ['s3SecretAccessKey', 'clientSecret', 'refreshToken', 'serviceAccountJson'] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

const CONFIGURED_FLAG: Record<SecretField, keyof BackupSettings> = {
  s3SecretAccessKey: 's3SecretConfigured',
  clientSecret: 'clientSecretConfigured',
  refreshToken: 'refreshTokenConfigured',
  serviceAccountJson: 'serviceAccountConfigured',
};

export interface BackupFormData {
  enabled: boolean;
  googleDriveFolderId: string;
  intervalHours: number;
  retentionCount: string;
  targetType: BackupTargetType;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3Prefix: string;
  s3PathStyle: boolean;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  clientSecret: string;
  refreshToken: string;
  serviceAccountJson: string;
}

export const EMPTY_FORM: BackupFormData = {
  enabled: false,
  googleDriveFolderId: '',
  intervalHours: 24,
  retentionCount: '',
  targetType: 'GOOGLE_DRIVE',
  s3Endpoint: '',
  s3Region: '',
  s3Bucket: '',
  s3Prefix: '',
  s3PathStyle: false,
  s3AccessKeyId: '',
  s3SecretAccessKey: '',
  clientSecret: '',
  refreshToken: '',
  serviceAccountJson: '',
};

/** True when the backend reports the newer fields (retention, S3 target). Older backends only know Drive. */
export function supportsExtendedBackup(settings?: BackupSettings | null): boolean {
  return !!settings && (settings.targetType !== undefined || settings.retentionCount !== undefined);
}

/** Builds the form state from the backend response. Secrets are never prefilled. */
export function formFromSettings(settings: BackupSettings): BackupFormData {
  return {
    ...EMPTY_FORM,
    enabled: settings.enabled,
    googleDriveFolderId: settings.googleDriveFolderId || '',
    intervalHours: settings.intervalHours || 24,
    retentionCount: settings.retentionCount != null ? String(settings.retentionCount) : '',
    targetType: settings.targetType === 'S3' ? 'S3' : 'GOOGLE_DRIVE',
    s3Endpoint: settings.s3Endpoint || '',
    s3Region: settings.s3Region || '',
    s3Bucket: settings.s3Bucket || '',
    s3Prefix: settings.s3Prefix || '',
    s3PathStyle: !!settings.s3PathStyle,
    s3AccessKeyId: settings.s3AccessKeyId || '',
  };
}

/** Whether a secret is stored on the backend (shown as placeholder, never as value). */
export function isSecretConfigured(settings: BackupSettings | null | undefined, field: SecretField): boolean {
  return settings?.[CONFIGURED_FLAG[field]] === true;
}

export function secretPlaceholder(): string {
  return messagesFor(backups).secretStored;
}

/** Validates the retention input; empty keeps everything, otherwise an integer from 1 to 365. */
export function validateRetention(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return messagesFor(backups).retentionNotInteger;
  const n = Number(trimmed);
  if (n < 1 || n > 365) return messagesFor(backups).retentionOutOfRange;
  return null;
}

export function parseRetention(value: string): number | null {
  return value.trim() === '' ? null : Number(value.trim());
}

/** Builds the PUT body. Empty secrets become null (= keep); extended fields are omitted for older backends. */
export function buildPayload(form: BackupFormData, extended: boolean): BackupSettings {
  const base: BackupSettings = {
    enabled: form.enabled,
    googleDriveFolderId: form.googleDriveFolderId,
    intervalHours: form.intervalHours,
  };
  if (!extended) return base;
  const secret = (v: string) => (v.trim() === '' ? null : v);
  return {
    ...base,
    retentionCount: parseRetention(form.retentionCount),
    targetType: form.targetType,
    s3Endpoint: form.s3Endpoint,
    s3Region: form.s3Region,
    s3Bucket: form.s3Bucket,
    s3Prefix: form.s3Prefix,
    s3PathStyle: form.s3PathStyle,
    s3AccessKeyId: form.s3AccessKeyId,
    s3SecretAccessKey: secret(form.s3SecretAccessKey),
    clientSecret: secret(form.clientSecret),
    refreshToken: secret(form.refreshToken),
    serviceAccountJson: secret(form.serviceAccountJson),
  };
}

/** German text of the fallback; describeSaveError returns it in the current language. */
export const GENERIC_SAVE_ERROR = backups.de.saveRejected;

export interface SaveError {
  field: 'retentionCount' | 's3Endpoint' | 'form';
  message: string;
}

/** The text the backend wrote itself; status names like "Bad Request" and HTML error pages do not count. */
function backendMessage(error: { message?: string; details?: unknown }): string {
  const body = error.details as { message?: unknown; detail?: unknown } | undefined;
  // Without a parsed body the error message is the plain text response (or the API client's fallback).
  const text = body ? [body.message, body.detail].find((v) => typeof v === 'string' && v.trim() !== '') : error.message;
  const trimmed = typeof text === 'string' ? text.trim() : '';
  return /^(bad request$|api error:|<)/i.test(trimmed) ? '' : trimmed;
}

/**
 * Decides where a rejected save (400) is shown. A field gets the error only if the backend text names it
 * and the field is visible; everything else is a message for the whole form.
 */
export function describeSaveError(
  error: { message?: string; details?: unknown },
  visible: { retentionCount: boolean; s3Endpoint: boolean },
): SaveError {
  const message = backendMessage(error);
  if (visible.retentionCount && /retention|aufbewahr/i.test(message)) return { field: 'retentionCount', message };
  if (visible.s3Endpoint && /endpoint/i.test(message)) return { field: 's3Endpoint', message };
  return { field: 'form', message: message || messagesFor(backups).saveRejected };
}
