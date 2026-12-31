// Result of the n8n API key check, shown in the setup wizard and the instance forms.
import { defineMessages } from '..';

export const apiKeyCheck = defineMessages({
  de: {
    invalid: 'Der Schlüssel ist ungültig.',
    scopesUnknown: 'Diese n8n-Version meldet ihre Scopes nicht; Controla kann sie nicht prüfen.',
    complete: 'Der Schlüssel hat alle Scopes, die Controla nutzt.',
    warning: 'Warnung:',
    note: 'Hinweis:',
    broken: 'funktioniert nicht',
    limited: 'ist eingeschränkt',
    missingScopes: '– fehlende Scopes:',
  },
  en: {
    invalid: 'The key is invalid.',
    scopesUnknown: 'This n8n version does not report its scopes; Controla cannot check them.',
    complete: 'The key has all scopes Controla uses.',
    warning: 'Warning:',
    note: 'Note:',
    broken: 'does not work',
    limited: 'is limited',
    missingScopes: '– missing scopes:',
  },
});
