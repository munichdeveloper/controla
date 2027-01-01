import { messagesFor } from '@/lib/i18n';
import { instances } from '@/lib/i18n/messages/instances';

// Bezeichnung und Farbe des Instanzstatus, gemeinsam für Übersicht und Detailseite.
const STATUS = {
  online: { labelKey: 'statusOnline', tone: 'text-primary', dot: 'bg-primary' },
  offline: { labelKey: 'statusOffline', tone: 'text-danger', dot: 'bg-danger' },
  error: { labelKey: 'statusError', tone: 'text-danger', dot: 'bg-danger' },
  locked: { labelKey: 'statusLocked', tone: 'text-warning', dot: 'bg-warning' },
  unknown: { labelKey: 'statusUnknown', tone: 'text-muted', dot: 'bg-muted' },
} as const;

/** Nicht vorgesehene Werte erscheinen unverändert, damit „Unbekannt“ allein „noch nicht geprüft“ bedeutet. */
export function getInstanceStatus(status: string | null | undefined) {
  const known = STATUS[status as keyof typeof STATUS];
  if (!known) return { label: status || '–', tone: 'text-muted', dot: 'bg-muted' };
  const { labelKey, tone, dot } = known;
  return { label: messagesFor(instances)[labelKey], tone, dot };
}

export function isDisruptedStatus(status: string | null | undefined): boolean {
  return status === 'offline' || status === 'error';
}
