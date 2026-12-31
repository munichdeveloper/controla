import type { BackupSettings, BackupFailedInstance } from '@/lib/types';
import { messagesFor } from '@/lib/i18n';
import { backups } from '@/lib/i18n/messages/backups';

export type BackupRunTone = 'ok' | 'warning' | 'error';

export interface BackupRunView {
  tone: BackupRunTone;
  title: string;
  /** What went wrong and what to do, in customer terms. */
  hint?: string;
  /** Raw message from the backend, for support. */
  detail?: string;
  attemptAt?: string;
  failedInstances: BackupFailedInstance[];
}

const CATEGORY_HINTS = {
  FOLDER_NOT_FOUND: 'hintFolderNotFound',
  ACCESS_DENIED: 'hintAccessDenied',
  QUOTA_EXCEEDED: 'hintQuotaExceeded',
  DRIVE_NOT_CONFIGURED: 'hintDriveNotConfigured',
  TARGET_NOT_CONFIGURED: 'hintTargetNotConfigured',
  EXPORT_FAILED: 'hintExportFailed',
  UNKNOWN: 'hintUnknown',
} as const;

/** Hint for an error category from the backend; unknown values fall back to the generic text. */
export function backupErrorHint(category?: string | null, targetType?: string | null): string | undefined {
  if (!category) return undefined;
  const t = messagesFor(backups);
  if (targetType === 'S3') {
    if (category === 'TARGET_NOT_CONFIGURED' || category === 'DRIVE_NOT_CONFIGURED') {
      return t.hintS3NotConfigured;
    }
    if (category === 'ACCESS_DENIED') return t.hintS3AccessDenied;
  }
  return t[CATEGORY_HINTS[category as keyof typeof CATEGORY_HINTS] ?? CATEGORY_HINTS.UNKNOWN];
}

/**
 * Describes the most recent scheduled export. Returns null when the backend does not report run results
 * (older Premium versions and the Community Edition), so the page shows nothing new there.
 */
export function describeBackupRun(settings?: BackupSettings | null): BackupRunView | null {
  if (!settings?.lastStatus) return null;
  const failedInstances = settings.failedInstances ?? [];
  const base = {
    attemptAt: settings.lastAttemptAt ?? undefined,
    failedInstances,
  };
  const t = messagesFor(backups);
  switch (settings.lastStatus) {
    case 'SUCCESS':
      return { ...base, tone: 'ok', title: t.runSuccess };
    case 'PARTIAL':
      return {
        ...base,
        tone: 'warning',
        title: t.runPartial(failedInstances.length),
        hint: backupErrorHint(settings.lastErrorCategory, settings.targetType),
        detail: settings.lastErrorMessage ?? undefined,
      };
    default:
      return {
        ...base,
        tone: 'error',
        title: t.runFailed,
        hint: backupErrorHint(settings.lastErrorCategory, settings.targetType),
        detail: settings.lastErrorMessage ?? undefined,
      };
  }
}
