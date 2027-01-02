// Filter state of the audit log: kept in the address, translated into the backend query.
import { audit } from '@/lib/i18n/messages/audit';
import type { Translation } from '@/lib/i18n';
import type { AuditFilters, AuditResult } from '@/lib/types';

export const PAGE_SIZE = 50;
export const CSV_LIMIT = 50_000;

/** Actions the frontend has a label for, in the order of the event filter. */
export const AUDIT_ACTIONS = [
  'LOGIN', 'LOGIN_2FA', 'TWO_FACTOR_ENABLED', 'TWO_FACTOR_DISABLED', 'RECOVERY_CODES_RENEWED', 'LOGOUT', 'LOGOUT_ALL',
  'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET', 'INSTANCE_CREATED', 'INSTANCE_UPDATED', 'INSTANCE_API_KEY_CHANGED',
  'INSTANCE_ARCHIVED', 'INSTANCE_RESTORED', 'INSTANCE_DELETED', 'WORKFLOW_IMPORTED', 'WORKFLOW_COPY_STARTED',
  'ALERT_SETTINGS_UPDATED', 'ALERT_EMAIL_VERIFICATION_RESENT', 'CONTAINER_ALERT_SETTINGS_UPDATED',
  'MODEL_SHUTDOWN_SETTINGS_UPDATED', 'SILENT_FAILURE_SETTINGS_UPDATED', 'SILENT_FAILURE_WORKFLOW_UPDATED',
  'BACKUP_SETTINGS_UPDATED', 'COMPANION_CONFIG_UPDATED', 'COMPANION_CONFIG_DELETED', 'COMPANION_UPDATE_TRIGGERED',
  'COMPANION_UPDATE_SCHEDULED', 'COMPANION_UPDATE_UNSCHEDULED', 'COMPANION_UPDATE_SETTINGS_UPDATED',
  'COMPANION_STARTED', 'COMPANION_STOPPED', 'COMPANION_IMAGE_PULLED', 'COMPANION_VERSION_CHANGED',
  'MAINTENANCE_WINDOW_CREATED', 'MAINTENANCE_WINDOW_DELETED', 'SERVICE_PROBE_CREATED', 'SERVICE_PROBE_DELETED',
  'ERROR_CONSENT_CHANGED', 'TENANT_EXPORTED', 'DIAGNOSTICS_BUNDLE', 'DIAGNOSTICS_CONTAINER_VIEW',
  'DIAGNOSTICS_LOGS_DOWNLOAD', 'DIAGNOSTICS_LOGS_VIEW', 'DIAGNOSTICS_SNAPSHOT_VIEW', 'TEAM_MEMBER_UPDATED',
  'TEAM_INVITATION_CREATED', 'TEAM_INVITATION_REVOKED', 'MFA_ENFORCEMENT_CHANGED',
] as const;

type Texts = Translation<(typeof audit)['de']>;

/** Label of an action; unknown values are shown unchanged. */
export function actionLabel(t: Texts, action: string): string {
  return (AUDIT_ACTIONS as readonly string[]).includes(action) ? t[action as (typeof AUDIT_ACTIONS)[number]] : action;
}

export function resultLabel(t: Texts, result: AuditResult): string {
  return { SUCCESS: t.success, FAILURE: t.failure, BLOCKED: t.blocked }[result] ?? result;
}

export const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 } as const;
export type Range = keyof typeof RANGE_DAYS | 'custom';
const DEFAULT_RANGE: Range = '30d';

export interface AuditView {
  range: Range;
  /** Days of the custom period as YYYY-MM-DD, otherwise empty. */
  start: string;
  end: string;
  user: string;
  action: string;
  instanceId: string;
  /** Starting at 1, as shown. */
  page: number;
}

/** Local midnight of a YYYY-MM-DD day, or null if it is not a real day. */
function parseDay(day: string): Date | null {
  const match = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = match.slice(1).map(Number);
  const result = new Date(year, month - 1, date);
  return result.getMonth() === month - 1 && result.getDate() === date ? result : null;
}

export function toDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysAgo(days: number, now = new Date()): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function readView(params: { get(name: string): string | null }): AuditView {
  const requested = params.get('range') ?? '';
  const range: Range = requested === 'custom' || Object.prototype.hasOwnProperty.call(RANGE_DAYS, requested)
    ? requested as Range : DEFAULT_RANGE;
  const day = (name: string) => {
    const value = params.get(name) ?? '';
    return range === 'custom' && parseDay(value) ? value : '';
  };
  const page = Number(params.get('page'));
  return {
    range,
    start: day('start'),
    end: day('end'),
    user: params.get('user') ?? '',
    action: params.get('action') ?? '',
    instanceId: params.get('instanceId') ?? '',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Query string of the page address; defaults are left out. */
export function viewQuery(view: AuditView): string {
  const params = new URLSearchParams();
  if (view.range !== DEFAULT_RANGE) params.set('range', view.range);
  for (const name of ['start', 'end', 'user', 'action', 'instanceId'] as const) {
    if (view[name] && (view.range === 'custom' || (name !== 'start' && name !== 'end'))) params.set(name, view[name]);
  }
  if (view.page > 1) params.set('page', String(view.page));
  return params.toString();
}

export function isDefaultFilter(view: AuditView): boolean {
  return view.range === DEFAULT_RANGE && !view.user && !view.action && !view.instanceId;
}

/** A custom period covers its first and last day completely in the time zone of the browser. */
export function periodOf(range: Range, start: string, end: string, now = new Date()): Pick<AuditFilters, 'from' | 'to'> {
  if (range !== 'custom') return { from: daysAgo(RANGE_DAYS[range], now).toISOString() };
  const first = parseDay(start);
  const last = parseDay(end);
  last?.setHours(23, 59, 59, 999);
  return { from: first?.toISOString(), to: last?.toISOString() };
}
