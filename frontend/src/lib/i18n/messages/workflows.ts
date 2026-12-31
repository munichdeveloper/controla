// Workflow table of the instance page.
import { defineMessages } from '..';

export const workflows = defineMessages({
  de: {
    activeTooltip: 'In n8n aktiviert: Trigger sind scharf. Sagt nichts darüber, ob der Workflow schon gelaufen ist.',
    neverRanTooltip: 'Keine gespeicherte Ausführung in n8n gefunden (n8n speichert je nach Einstellung nicht jede Ausführung).',
    statsUnknownTooltip: 'Die Ausführungen konnten nicht aus n8n geladen werden.',
    archived: 'Archiviert',
    showArchived: 'Archivierte anzeigen',
    name: 'Name',
    status: 'Status',
    lastRun: 'Letzter Lauf',
    lastError: 'Letzter Fehler',
    otherGroup: 'Sonstige',
    active: 'Aktiv',
    inactive: 'Inaktiv',
    unknown: 'unbekannt',
    never: 'Nie',
    noError: 'Kein Fehler',
  },
  en: {
    activeTooltip: 'Activated in n8n: triggers are live. Says nothing about whether the workflow has run yet.',
    neverRanTooltip: 'No saved execution found in n8n (depending on its settings, n8n does not save every execution).',
    statsUnknownTooltip: 'The executions could not be loaded from n8n.',
    archived: 'Archived',
    showArchived: 'Show archived',
    name: 'Name',
    status: 'Status',
    lastRun: 'Last run',
    lastError: 'Last error',
    otherGroup: 'Other',
    active: 'Active',
    inactive: 'Inactive',
    unknown: 'unknown',
    never: 'Never',
    noError: 'No error',
  },
});
