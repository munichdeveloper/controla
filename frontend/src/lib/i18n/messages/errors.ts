// Explanations for common n8n error messages.
import { defineMessages } from '..';

export const errors = defineMessages({
  de: {
    notFound: 'Die angefragte Ressource wurde nicht gefunden. Prüfe im Workflow die Adresse oder ID, die der Node abfragt.',
    accessDenied: 'Der angebundene Dienst hat den Zugriff abgelehnt. Prüfe die Zugangsdaten und Berechtigungen in n8n.',
    timeout: 'Der angebundene Dienst hat nicht rechtzeitig geantwortet.',
    rateLimited: 'Der angebundene Dienst begrenzt die Zahl der Anfragen. Führe den Workflow seltener aus oder baue Pausen ein.',
    unreachable: 'Der angebundene Dienst ist nicht erreichbar. Prüfe die Adresse und ob der Dienst läuft.',
  },
  en: {
    notFound: 'The requested resource was not found. Check the address or ID the node requests in the workflow.',
    accessDenied: 'The connected service denied access. Check the credentials and permissions in n8n.',
    timeout: 'The connected service did not respond in time.',
    rateLimited: 'The connected service limits the number of requests. Run the workflow less often or add pauses.',
    unreachable: 'The connected service is unreachable. Check the address and whether the service is running.',
  },
});
