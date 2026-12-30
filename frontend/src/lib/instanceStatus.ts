// Bezeichnung und Farbe des Instanzstatus, gemeinsam für Übersicht und Detailseite.
const STATUS = {
  online: { label: 'Online', tone: 'text-primary', dot: 'bg-primary' },
  offline: { label: 'Nicht erreichbar', tone: 'text-danger', dot: 'bg-danger' },
  error: { label: 'Störung', tone: 'text-danger', dot: 'bg-danger' },
  locked: { label: 'Gesperrt', tone: 'text-warning', dot: 'bg-warning' },
  unknown: { label: 'Unbekannt', tone: 'text-muted', dot: 'bg-muted' },
};

/** Nicht vorgesehene Werte erscheinen unverändert, damit „Unbekannt“ allein „noch nicht geprüft“ bedeutet. */
export function getInstanceStatus(status: string | null | undefined) {
  return STATUS[status as keyof typeof STATUS] ?? { label: status || '–', tone: 'text-muted', dot: 'bg-muted' };
}

export function isDisruptedStatus(status: string | null | undefined): boolean {
  return status === 'offline' || status === 'error';
}
