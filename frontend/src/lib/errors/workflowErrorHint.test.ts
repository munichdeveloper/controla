import { describe, expect, it } from 'vitest';
import { workflowErrorHint } from './workflowErrorHint';

const cases = [
  {
    name: 'not found',
    category: 'OTHER',
    hint: 'Die angefragte Ressource wurde nicht gefunden. Prüfe im Workflow die Adresse oder ID, die der Node abfragt.',
    messages: [
      'The resource you are requesting could not be found',
      'Request failed with status code 404',
      'status 404',
    ],
  },
  {
    name: 'access denied',
    category: 'CREDENTIALS',
    hint: 'Der angebundene Dienst hat den Zugriff abgelehnt. Prüfe die Zugangsdaten und Berechtigungen in n8n.',
    messages: [
      'Authorization failed - please check your credentials',
      'Forbidden - perhaps check your credentials?',
      'Request failed with status code 401',
      'status 403',
    ],
  },
  {
    name: 'timeout',
    category: 'API_UNREACHABLE',
    hint: 'Der angebundene Dienst hat nicht rechtzeitig geantwortet.',
    messages: [
      'Gateway timed out',
      'The connection timed out',
      'connect ETIMEDOUT 192.0.2.1:443',
      'ESOCKETTIMEDOUT',
      'status code 408',
      'status 504',
    ],
  },
  {
    name: 'too many requests',
    category: 'API_UNREACHABLE',
    hint: 'Der angebundene Dienst begrenzt die Zahl der Anfragen. Führe den Workflow seltener aus oder baue Pausen ein.',
    messages: ['The service is receiving too many requests from you', 'Request failed with status code 429'],
  },
  {
    name: 'unreachable',
    category: 'API_UNREACHABLE',
    hint: 'Der angebundene Dienst ist nicht erreichbar. Prüfe die Adresse und ob der Dienst läuft.',
    messages: [
      'connect ECONNREFUSED 127.0.0.1:5678',
      'getaddrinfo ENOTFOUND example.invalid',
      'read ECONNRESET',
      'EHOSTUNREACH',
      'getaddrinfo EAI_AGAIN example.invalid',
      'The service refused the connection',
      'The connection cannot be established',
      'The connection to the server was closed unexpectedly',
      'The host is unreachable',
      'The DNS server returned an error',
      'Bad gateway',
      'Service unavailable',
      'status code 502',
      'status 503',
    ],
  },
];

describe('workflowErrorHint', () => {
  it.each(cases)('recognises $name, ignoring case', ({ category, hint, messages }) => {
    for (const message of messages) {
      for (const variant of [message, message.toUpperCase(), message.toLowerCase()]) {
        expect(workflowErrorHint(variant), variant).toEqual({ category, hint });
      }
    }
  });

  it.each(['Something went wrong', 'Order 404 is invalid', 'status code 4040', '', null, undefined])(
    'returns null for %j',
    (message) => {
      expect(workflowErrorHint(message)).toBeNull();
    },
  );
});
