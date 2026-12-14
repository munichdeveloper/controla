import { useQuery } from '@tanstack/react-query';
import { getCurrentMaintenance, type CurrentMaintenance } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

const timeFormat: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
const dateTimeFormat: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };

/** Local time of day, with the date added when it is not today. */
export function formatMaintenanceUntil(until: string): string {
  const date = new Date(until);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay ? date.toLocaleTimeString('de-DE', timeFormat) : date.toLocaleString('de-DE', dateTimeFormat);
}

export function formatWindowDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('de-DE', dateTimeFormat);
}

/** Tooltip / detail text of an active maintenance. */
export function maintenanceDetail(m: CurrentMaintenance): string {
  if (m.source === 'UPDATE') return 'Update läuft';
  const until = m.until ? formatMaintenanceUntil(m.until) : '';
  const base = until ? `Wartung bis ${until}` : 'Wartung';
  return m.reason ? `${base} – ${m.reason}` : base;
}

export const WINDOW_STATE_LABELS: Record<string, string> = { PLANNED: 'geplant', ACTIVE: 'aktiv', ENDED: 'beendet' };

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
