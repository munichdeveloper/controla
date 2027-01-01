import { messagesFor } from '../i18n';
import { diagnostics } from '../i18n/messages/diagnostics';
import type { DiagnosticStatus } from '../types';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '–';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

/** Label of a check status in the chosen language. */
export function statusLabel(status: DiagnosticStatus): string {
  return messagesFor(diagnostics).status(status);
}

export const STATUS_BADGE: Record<DiagnosticStatus, string> = {
  OK: 'bg-primary/5 text-primary border-primary/20',
  WARN: 'bg-warning/5 text-warning border-warning/20',
  FAIL: 'bg-danger/5 text-danger border-danger/20',
  ERROR: 'bg-danger/5 text-danger border-danger/20',
  SKIPPED: 'bg-background text-muted border-border',
};

/** Label of a check category in the chosen language; unknown categories are shown as delivered. */
export function categoryLabel(category: string): string {
  return messagesFor(diagnostics).category(category);
}

export const CARD = 'bg-card p-6 rounded-xl border border-border';
export const CARD_TITLE = 'text-lg font-semibold mb-4 text-foreground';
export const BUTTON_SECONDARY =
  'px-3 py-1.5 text-sm rounded-md border border-border text-muted hover:bg-background disabled:opacity-50 disabled:cursor-not-allowed';
export const SELECT =
  'px-2 py-1.5 text-sm border border-border rounded-md focus:outline-none focus:ring-primary focus:border-primary';
