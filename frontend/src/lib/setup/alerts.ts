import { FEATURES } from '@/lib/license/features';
import type { AlertEmailChannel } from '@/lib/types';

/** Response of GET /api/alerts/settings (see app/settings/alerts/page.js). */
export interface StoredAlertSettings {
  events?: Partial<Record<AlertEventKey, boolean>>;
  channels?: { email?: AlertEmailChannel };
  pausedEmail?: AlertEmailChannel;
}

export type AlertEventKey = 'instanceOffline' | 'workflowError' | 'invalidApiKey';

export const SETUP_ALERT_EVENTS: { key: AlertEventKey; label: string; description: string; feature?: string }[] = [
  { key: 'instanceOffline', label: 'Instanz offline', description: 'Eine Instanz ist nicht mehr erreichbar.' },
  { key: 'workflowError', label: 'Workflow-Fehler', description: 'Eine Workflow-Ausführung ist fehlgeschlagen.', feature: 'alert.workflow_error' },
  { key: 'invalidApiKey', label: 'API-Schlüssel ungültig', description: 'n8n lehnt den API-Schlüssel einer Instanz ab.', feature: 'alert.invalid_api_key' },
];

export function visibleAlertEvents(isFeatureEnabled: (key: string) => boolean) {
  return SETUP_ALERT_EVENTS.filter((event) => !event.feature || isFeatureEnabled(event.feature));
}

/** Same format as the alerts page; events that are not shown keep their stored value. */
export function buildSetupAlertPayload(
  settings: StoredAlertSettings,
  email: string,
  selection: Partial<Record<AlertEventKey, boolean>>,
  shown: AlertEventKey[],
) {
  const value = (key: AlertEventKey) => Boolean(shown.includes(key) ? selection[key] : settings.events?.[key]);
  return {
    events: {
      instanceOffline: value('instanceOffline'),
      workflowError: value('workflowError'),
      invalidApiKey: value('invalidApiKey'),
    },
    channels: { email: { address: email } },
  };
}
