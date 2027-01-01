import { messagesFor } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import type { AlertEmailChannel } from '@/lib/types';

/** Response of GET /api/alerts/settings (see app/settings/alerts/page.js). */
export interface StoredAlertSettings {
  events?: Partial<Record<AlertEventKey, boolean>>;
  channels?: { email?: AlertEmailChannel };
  pausedEmail?: AlertEmailChannel;
}

export type AlertEventKey = 'instanceOffline' | 'workflowError' | 'invalidApiKey';

/** The events with their texts in the current language; call it while rendering. */
export function setupAlertEvents(): { key: AlertEventKey; label: string; description: string; feature?: string }[] {
  const t = messagesFor(setup);
  return [
    { key: 'instanceOffline', label: t.eventInstanceOffline, description: t.eventInstanceOfflineDescription },
    { key: 'workflowError', label: t.eventWorkflowError, description: t.eventWorkflowErrorDescription, feature: 'alert.workflow_error' },
    { key: 'invalidApiKey', label: t.eventInvalidApiKey, description: t.eventInvalidApiKeyDescription, feature: 'alert.invalid_api_key' },
  ];
}

export function visibleAlertEvents(isFeatureEnabled: (key: string) => boolean) {
  return setupAlertEvents().filter((event) => !event.feature || isFeatureEnabled(event.feature));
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
