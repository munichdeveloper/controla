// Fixed texts of the API client. Texts sent by the backend are shown unchanged.
import { defineMessages } from '..';

export const api = defineMessages({
  de: {
    slotFreeFrom: (time: string) => `Platz wieder frei ab ${time}.`,
    tooManyAttempts: (minutes: number) => `Zu viele Versuche. Bitte in ${minutes} Minuten erneut versuchen.`,
    loginFailed: (status: number) => `Anmeldung fehlgeschlagen (${status})`,
    invalidServerResponse: 'Ungültige Antwort vom Server erhalten',
    registrationFailed: 'Registrierung fehlgeschlagen',
    registrationFailedStatus: (status: number, statusText: string) => `Registrierung fehlgeschlagen (${status} ${statusText})`,
    maintenanceInvalidRange: 'Ungültiger Zeitraum: Das Ende muss nach dem Start liegen und darf nicht in der Vergangenheit liegen.',
    maintenanceOverlap: 'Der Zeitraum überschneidet sich mit einem anderen Wartungsfenster.',
    roleForbidden: 'Dafür fehlt dir die Berechtigung.',
    apiUnreachable: 'API nicht erreichbar',
    invalidApiResponse: 'Ungültige Antwort von der API',
    exportFailed: 'Export fehlgeschlagen',
    downloadFailed: 'Download fehlgeschlagen',
    supportBundleFailed: 'Support-Bundle konnte nicht erstellt werden',
  },
  en: {
    slotFreeFrom: (time) => `The slot is available again from ${time}.`,
    tooManyAttempts: (minutes) => `Too many attempts. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
    loginFailed: (status) => `Sign-in failed (${status})`,
    invalidServerResponse: 'Received an invalid response from the server',
    registrationFailed: 'Registration failed',
    registrationFailedStatus: (status, statusText) => `Registration failed (${status} ${statusText})`,
    maintenanceInvalidRange: 'Invalid time range: the end must be after the start and must not be in the past.',
    maintenanceOverlap: 'The time range overlaps another maintenance window.',
    roleForbidden: 'You do not have permission to do this.',
    apiUnreachable: 'API unreachable',
    invalidApiResponse: 'Invalid response from the API',
    exportFailed: 'Export failed',
    downloadFailed: 'Download failed',
    supportBundleFailed: 'Could not create the support bundle',
  },
});
