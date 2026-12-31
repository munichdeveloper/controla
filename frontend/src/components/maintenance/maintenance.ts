import { useQuery } from '@tanstack/react-query';
import { getCurrentMaintenance, type CurrentMaintenance } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { getLocale, messagesFor } from '@/lib/i18n';
import { formatDateTime, formatTime } from '@/lib/i18n/format';
import { maintenance } from '@/lib/i18n/messages/maintenance';

const dateTimeFormat: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };

// German keeps its format with a comma between date and time.
function formatFull(date: Date): string {
  return getLocale() === 'de' ? date.toLocaleString('de-DE', dateTimeFormat) : formatDateTime(date);
}

/** Local time of day, with the date added when it is not today. */
export function formatMaintenanceUntil(until: string): string {
  const date = new Date(until);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay ? formatTime(date) : formatFull(date);
}

export function formatWindowDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatFull(date);
}

/** Tooltip / detail text of an active maintenance. */
export function maintenanceDetail(m: CurrentMaintenance): string {
  const t = messagesFor(maintenance);
  if (m.source === 'UPDATE') return t.updateRunning;
  const until = m.until ? formatMaintenanceUntil(m.until) : '';
  const base = until ? t.until(until) : t.badge;
  return m.reason ? `${base} – ${m.reason}` : base;
}

const WINDOW_STATE_KEYS = { PLANNED: 'statePlanned', ACTIVE: 'stateActive', ENDED: 'stateEnded' } as const;

/** Label of a window state; unknown values are shown unchanged. */
export function windowStateLabel(state: string): string {
  const key = WINDOW_STATE_KEYS[state as keyof typeof WINDOW_STATE_KEYS];
  return key ? messagesFor(maintenance)[key] : state;
}

/** Converts a datetime-local value (local time) to an ISO-8601 UTC string. */
export function localInputToIso(value: string): string | null {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

/** Active maintenances keyed by instance externalId. Does nothing without the feature key. */
export function useCurrentMaintenance(): Record<string, CurrentMaintenance> {
  const { isFeatureEnabled } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.MAINTENANCE_WINDOWS);
  const { data } = useQuery({
    queryKey: ['maintenanceCurrent'],
    queryFn: getCurrentMaintenance,
    enabled,
    refetchInterval: 60_000,
  });
  const map: Record<string, CurrentMaintenance> = {};
  if (enabled) for (const m of data ?? []) map[m.instanceId] = m;
  return map;
}
