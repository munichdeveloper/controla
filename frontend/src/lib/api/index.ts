// API Client für Backend-Kommunikation
import {
  InstanceSummary,
  ApiKeyCheckRequest,
  ApiKeyCheckResult,
  InstanceDetail,
  Workflow,
  Event,
  MetricsResponse,
  AlertSettings,
  AuditEventsPage,
  AuditFilters,
  AlertEmailConfirmation,
  BackupSettings,
  LicenseInfo,
  InstanceIncidentDto,
  InstanceUptimeStatsDto,
  CompanionConfig,
  CompanionStatus,
  CompanionVersions,
  CompanionUpdateSettings,
  CompanionUpdateHistory,
  CompanionUpdateResponse,
  DiagnosticReport,
  CompanionServices,
  CompanionContainer,
  CompanionLogs,
  CompanionStats,
  CompanionHost,
  CompanionEvents,
  DiagnosticSnapshot,
  DiagnosticSnapshotSummary,
  ContainerAlertSettings,
  ErrorConsent,
  ErrorConsentDecision,
  LoginHistoryEntry,
  ModelShutdownAlertSettings,
  ModelShutdownOverview,
  SystemVersionInfo,
  TeamInvitation,
  TeamMember,
  TeamMemberChange,
  TeamRole,
  WorkflowCopyPreflight,
  WorkflowCopyPlan,
  WorkflowCopyPlanRequest,
  WorkflowCopyRun,
  WorkflowCopyRunListEntry,
  WorkflowCopyStart,
} from '../types';
import { getLocale, messagesFor } from '../i18n';
import { formatTime } from '../i18n/format';
import { api } from '../i18n/messages/api';
import type { Permissions } from '../auth/permissions';

const API_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || '/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  availableAt?: string;
  /** Parsed error body, for endpoints whose errors carry more than code and message. */
  details?: unknown;

  constructor(message: string, status: number, code?: string, availableAt?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.availableAt = availableAt;
    this.details = details;
  }
}

/** ApiError code of a throttled login; `details.retryAfterMinutes` holds the wait time. */
export const LOGIN_THROTTLED = 'client_login_throttled';

const CSRF_COOKIE = 'XSRF-TOKEN';
const CSRF_HEADER = 'X-XSRF-TOKEN';
const STATE_CHANGING_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return undefined;
  for (const part of document.cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try { return decodeURIComponent(value); } catch { return value; }
  }
  return undefined;
}

function getCsrfHeader(method?: string): Record<string, string> {
  if (!STATE_CHANGING_METHODS.includes((method || 'GET').toUpperCase())) return {};
  const token = readCookie(CSRF_COOKIE);
  return token ? { [CSRF_HEADER]: token } : {};
}

// The interface language only exists for a rendered page; a header set by the caller wins.
function getLanguageHeader(headers: Record<string, string> | undefined): Record<string, string> {
  if (typeof document === 'undefined' || !document.documentElement) return {};
  if (Object.keys(headers ?? {}).some((name) => name.toLowerCase() === 'accept-language')) return {};
  return { 'Accept-Language': getLocale() };
}

/**
 * fetch against the API: the session lives in an HttpOnly cookie, so cookies are always
 * sent and state-changing requests carry the CSRF token read from the XSRF-TOKEN cookie.
 * The interface language is sent as Accept-Language.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = init.headers as Record<string, string> | undefined;
  const response = await fetch(input, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...getLanguageHeader(headers), ...getCsrfHeader(init.method) },
  });
  if (response.status === 403) await reportMfaSetupRequired(response);
  return response;
}

/** `error` of a 403 while the team requires 2FA and the user has not set it up yet. */
export const MFA_SETUP_REQUIRED = 'mfa_setup_required';

const mfaSetupRequiredListeners = new Set<() => void>();

export function subscribeMfaSetupRequired(listener: () => void): () => void {
  mfaSetupRequiredListeners.add(listener);
  return () => { mfaSetupRequiredListeners.delete(listener); };
}

// Any endpoint may answer like this, so it is detected here. The caller still reads the body.
async function reportMfaSetupRequired(response: Response): Promise<void> {
  let body: { error?: unknown } | null | undefined;
  try { body = await response.clone().json(); } catch { return; }
  if (body?.error === MFA_SETUP_REQUIRED) mfaSetupRequiredListeners.forEach((listener) => listener());
}

function redirectToLogin(): void {
  if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
    window.location.href = '/login';
  }
}

/** ApiError code of a request the role of the user does not allow. */
export const ROLE_FORBIDDEN = 'role_forbidden';

const roleForbiddenListeners = new Set<() => void>();

export function subscribeRoleForbidden(listener: () => void): () => void {
  roleForbiddenListeners.add(listener);
  return () => { roleForbiddenListeners.delete(listener); };
}

/** The error for a 403 `{"error":"role_forbidden"}`, otherwise null. The session stays valid. */
function roleForbiddenError(status: number, body: unknown): ApiError | null {
  if (status !== 403 || (body as { error?: unknown } | null | undefined)?.error !== ROLE_FORBIDDEN) return null;
  roleForbiddenListeners.forEach((listener) => listener());
  return new ApiError(messagesFor(api).roleForbidden, status, ROLE_FORBIDDEN);
}

async function fetchApi<T>(path: string, options?: RequestInit, redirectOnUnauthorized = true): Promise<T> {
  const response = await apiFetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers as Record<string, string> | undefined),
    },
  });

  if (response.status === 401 && redirectOnUnauthorized) {
    redirectToLogin();
    throw new Error('Session expired');
  }

  if (!response.ok) {
    const errorText = await response.text();
    let errorBody;
    try { errorBody = JSON.parse(errorText); } catch { /* Older endpoints return plain text. */ }
    const forbidden = roleForbiddenError(response.status, errorBody);
    if (forbidden) throw forbidden;
    if (errorBody?.code) {
      const hint = errorBody.availableAt
        ? ` ${messagesFor(api).slotFreeFrom(formatTime(new Date(errorBody.availableAt)))}`
        : '';
      throw new ApiError((errorBody.message || errorBody.code) + hint, response.status, errorBody.code, errorBody.availableAt, errorBody);
    }
    const message = typeof errorBody?.message === 'string' ? errorBody.message
      : typeof errorBody?.error === 'string' ? errorBody.error : errorText;
    const parsed = errorBody && typeof errorBody === 'object' ? errorBody : undefined;
    throw new ApiError(message || `API error: ${response.status} ${response.statusText}`, response.status, undefined, undefined, parsed);
  }

  if (response.status === 204) return undefined as T;
  return response.json();
}

// Auth API
export interface LoginResponse {
  token?: string;
  username: string;
  email: string;
  role: string;
  twoFactorEnabled?: boolean;
  /** Only from /auth/me of backends with roles. */
  permissions?: Partial<Permissions>;
  /** Only from /auth/me of backends with security.mfa-enforce: the team requires 2FA and it is not set up. */
  mfaSetupRequired?: boolean;
}

export interface MfaRequired {
  mfaRequired: true;
  mfaToken: string;
}

export interface Tenant {
  id: string;
  name?: string | null;
}

/** Only from Managed Hosting, for users who belong to several tenants. There is no session yet. */
export interface TenantSelectionRequired {
  requiresTenantSelection: true;
  tenants: Tenant[];
  selectionToken: string;
}

export type LoginResult = LoginResponse | MfaRequired | TenantSelectionRequired;

/** ApiError code of a tenant selection whose token is expired or invalid. */
export const SELECTION_EXPIRED = 'selection_expired';

export interface TwoFactorSetup {
  secret: string;
  otpauthUri: string;
}

export interface RecoveryCodes {
  recoveryCodes: string[];
}

/** Wait time from a Retry-After header (seconds or date) in whole minutes, if the header is usable. */
function retryAfterMinutes(response: Response): number | undefined {
  const retryAfter = response.headers.get('Retry-After');
  const seconds = retryAfter && /^\d+$/.test(retryAfter)
    ? Number(retryAfter)
    : retryAfter ? (Date.parse(retryAfter) - Date.now()) / 1000 : NaN;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds / 60)) : undefined;
}

// Authentication failures (including a wrong second factor) belong in the form;
// unlike fetchApi, these requests must not redirect on every 401.
async function authRequest<T>(path: string, body?: object, cookieLogin = false): Promise<T> {
  const response = await apiFetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieLogin ? { 'X-Controla-Session-Cookie': 'true' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    if (cookieLogin && response.status === 429) {
      const minutes = retryAfterMinutes(response) ?? 15;
      throw new ApiError(messagesFor(api).tooManyAttempts(minutes), 429, LOGIN_THROTTLED, undefined, { retryAfterMinutes: minutes });
    }
    const text = await response.text();
    let json: { message?: unknown; detail?: unknown; error?: unknown; code?: unknown } | undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed !== null && typeof parsed === 'object') json = parsed;
    } catch { /* Older endpoints return plain text. */ }
    const messages = [json?.message, json?.detail, json?.error]
      .filter((value): value is string => typeof value === 'string' && value.length > 0);
    const message = messages[0] || text || messagesFor(api).loginFailed(response.status);
    // A problem response may also carry a generic message such as "Unauthorized".
    // Inspect its detail too, so an expired challenge always returns to password entry.
    const expired = path === '/auth/login/2fa' && response.status === 401
      && [...messages, text].some(value => /invalid or expired mfa login/i.test(value));
    const selectionExpired = path === '/auth/login/tenant' && response.status === 401
      && json?.error === SELECTION_EXPIRED;
    const code = expired ? 'mfa_expired' : selectionExpired ? SELECTION_EXPIRED : typeof json?.code === 'string' ? json.code : undefined;
    throw new ApiError(message, response.status, code);
  }

  if (response.status === 204) return undefined as T;
  try {
    return await response.json();
  } catch {
    throw new Error(messagesFor(api).invalidServerResponse);
  }
}

export async function login(username: string, password: string): Promise<LoginResult> {
  return authRequest<LoginResult>('/auth/login', { username, password }, true);
}

export async function loginTwoFactor(mfaToken: string, code: string): Promise<LoginResponse | TenantSelectionRequired> {
  return authRequest<LoginResponse | TenantSelectionRequired>('/auth/login/2fa', { mfaToken, code }, true);
}

export async function loginTenant(selectionToken: string, tenantId: string): Promise<LoginResponse> {
  return authRequest<LoginResponse>('/auth/login/tenant', { selectionToken, tenantId }, true);
}

export async function setupTwoFactor(): Promise<TwoFactorSetup> {
  return authRequest<TwoFactorSetup>('/auth/2fa/setup');
}

export async function enableTwoFactor(code: string): Promise<RecoveryCodes> {
  return authRequest<RecoveryCodes>('/auth/2fa/enable', { code });
}

export async function regenerateRecoveryCodes(code: string): Promise<RecoveryCodes> {
  return authRequest<RecoveryCodes>('/auth/2fa/recovery-codes', { code });
}

export async function disableTwoFactor(password: string, code: string): Promise<void> {
  return authRequest<void>('/auth/2fa/disable', { password, code });
}

export async function register(username: string, password: string, email: string): Promise<string> {
  const response = await apiFetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username, password, email }),
  });

  if (!response.ok) {
    let errorMessage = messagesFor(api).registrationFailed;
    try {
      // Clone the response so we can read it multiple times if needed
      const clonedResponse = response.clone();
      const text = await clonedResponse.text();

      if (text && text.trim().length > 0) {
        // Check if it's JSON by trying to parse it
        try {
          const json = JSON.parse(text);
          errorMessage = json.message || json.error || text;
        } catch {
          // Not JSON, use as plain text
          errorMessage = text;
        }
      } else {
        errorMessage = messagesFor(api).registrationFailedStatus(response.status, response.statusText);
      }
    } catch (e) {
      // Fallback if response body cannot be read
      errorMessage = messagesFor(api).registrationFailedStatus(response.status, response.statusText);
    }
    throw new Error(errorMessage);
  }

  return response.text();
}

export interface AcceptInviteRequest {
  token: string;
  password?: string;
  firstName?: string;
  lastName?: string;
}

/**
 * Accepts a team invitation, without a session; it does not create one either. Failures are an
 * ApiError whose code is the `error` of the body; for 429, `details.retryAfterMinutes` may hold the wait.
 */
export async function acceptInvite(request: AcceptInviteRequest): Promise<void> {
  const response = await apiFetch(`${API_BASE_URL}/auth/accept-invite`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (response.ok) return;
  const body: { error?: unknown } | null = await response.json().catch(() => null);
  const code = typeof body?.error === 'string' ? body.error : undefined;
  throw new ApiError(`API error: ${response.status}`, response.status, code, undefined,
    { retryAfterMinutes: retryAfterMinutes(response) });
}

/**
 * Resolves the session from the cookie: the user when signed in, otherwise null.
 * `optional` asks for 204 instead of 401, which the browser would log as a console error.
 * Backends that ignore it still answer 401.
 */
export async function getCurrentUser(): Promise<LoginResponse | null> {
  const response = await apiFetch(`${API_BASE_URL}/auth/me?optional=true`);
  if (response.status === 204 || response.status === 401) return null;
  if (!response.ok) throw new ApiError(`API error: ${response.status} ${response.statusText}`, response.status);
  return response.json();
}

export async function logout(): Promise<void> {
  const response = await apiFetch(`${API_BASE_URL}/auth/logout`, { method: 'POST' });
  if (!response.ok && response.status !== 401) {
    throw new ApiError(`Logout failed: ${response.status}`, response.status);
  }
}

/** Revokes every versioned session and clears the current HttpOnly cookie. */
export async function logoutAll(): Promise<void> {
  return fetchApi<void>('/auth/logout-all', { method: 'POST' });
}

// Instance API
export async function getInstances(includeArchived = false): Promise<InstanceSummary[]> {
  return fetchApi<InstanceSummary[]>(`/instances${includeArchived === true ? '?includeArchived=true' : ''}`);
}

export async function archiveInstance(id: string): Promise<InstanceSummary> {
  return fetchApi<InstanceSummary>(`/instances/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export async function restoreInstance(id: string): Promise<InstanceSummary> {
  return fetchApi<InstanceSummary>(`/instances/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

export async function deleteInstance(id: string, deleteExternalData = false): Promise<void> {
  return fetchApi<void>(`/instances/${encodeURIComponent(id)}`, {
    method: 'DELETE', body: JSON.stringify({ deleteExternalData }),
  });
}

export interface CreateInstanceRequest {
  name: string;
  baseUrl: string;
  apiKey: string;
}

export async function createInstance(data: CreateInstanceRequest): Promise<InstanceSummary> {
  return fetchApi<InstanceSummary>('/instances', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

/** Community (feature key instances.apiKeyCheck): checks which Controla features lack n8n API key scopes. */
export async function checkInstanceApiKey(data: ApiKeyCheckRequest): Promise<ApiKeyCheckResult> {
  return fetchApi<ApiKeyCheckResult>('/instances/api-key-check', {
    method: 'POST',
    body: JSON.stringify(data),
  }, false); // a 401 here is a rejected n8n key, not an expired Controla session
}

export async function updateInstance(id: string, data: Partial<CreateInstanceRequest>): Promise<InstanceSummary> {
  return fetchApi<InstanceSummary>(`/instances/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function getInstance(id: string): Promise<InstanceDetail> {
  return fetchApi<InstanceDetail>(`/instances/${id}`);
}

export async function getInstanceWorkflows(id: string): Promise<Workflow[]> {
  return fetchApi<Workflow[]>(`/instances/${id}/workflows`);
}

export type ServiceCategory = 'EMAIL' | 'DATABASE' | 'GOOGLE' | 'MESSAGING' | 'AI' | 'PAYMENT' | 'SAAS' | 'HTTP' | 'OTHER';

export interface ServiceProbe {
  state: 'OK' | 'FAILING' | 'STALE' | 'PENDING';
  lastCheckedAt: string | null;
  message: string | null;
  probeWorkflowId?: string | null;
}

export interface ServiceUsage {
  workflowId: string;
  workflowName: string;
  workflowActive: boolean;
  nodeNames: string[];
}

export interface ServiceCatalogEntry {
  key: string;
  category: ServiceCategory;
  label: string;
  credentialType: string | null;
  credentialId: string | null;
  credentialName: string | null;
  host: string | null;
  dynamicTargets: boolean;
  usedBy: ServiceUsage[];
  probe: ServiceProbe | null;
}

export interface ServiceCatalog {
  instanceId: string;
  scannedAt: string;
  workflowCount: number;
  services: ServiceCatalogEntry[];
}

export async function getInstanceServices(id: string, refresh = false): Promise<ServiceCatalog> {
  return fetchApi<ServiceCatalog>(`/instances/${encodeURIComponent(id)}/services${refresh ? '?refresh=true' : ''}`);
}

export type AiModelLevel = 'CERTAIN' | 'LIKELY' | 'CHECK' | 'OBSERVED';

export interface AiModelFinding {
  workflowId: string;
  workflowName: string;
  workflowActive: boolean;
  nodeName: string;
  nodeType: string;
  provider: string | null;
  model: string | null;
  level: AiModelLevel;
  reason: string | null;
  shutdownDate: string | null;
  daysUntilShutdown: number | null;
  effect: string | null;
  replacements: string[] | null;
  observedAt: string | null;
}

export interface AiModels {
  instanceId: string;
  scannedAt: string;
  listUpdatedAt: string | null;
  summary: { total: number; workflows: number; nextShutdownDate: string | null };
  findings: AiModelFinding[];
}

export async function getInstanceAiModels(id: string, refresh = false): Promise<AiModels> {
  return fetchApi<AiModels>(`/instances/${encodeURIComponent(id)}/ai-models${refresh ? '?refresh=true' : ''}`);
}

export interface ServiceProbeType {
  credentialType: string;
  label: string;
  description: string;
}

export interface CreateServiceProbeRequest {
  serviceKey: string;
  intervalMinutes: 15 | 60 | 240;
  recipient?: string;
}

export interface CreateServiceProbeResponse {
  probeWorkflowId: string;
  state: 'PENDING';
}

export async function getServiceProbeTypes(): Promise<ServiceProbeType[]> {
  return fetchApi<ServiceProbeType[]>('/premium/services/probe-types');
}

export async function createServiceProbe(id: string, data: CreateServiceProbeRequest): Promise<CreateServiceProbeResponse> {
  return fetchApi<CreateServiceProbeResponse>(`/premium/instances/${encodeURIComponent(id)}/services/probes`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteServiceProbe(id: string, serviceKey: string): Promise<void> {
  return fetchApi<void>(`/premium/instances/${encodeURIComponent(id)}/services/probes/${encodeURIComponent(serviceKey)}`, {
    method: 'DELETE',
  });
}

export type {
  WorkflowCopyCheck, WorkflowCopyCheckStatus, WorkflowCopyPlan, WorkflowCopyPlanRequest, WorkflowCopyPreflight,
  WorkflowCopyRun, WorkflowCopyRunListEntry, WorkflowCopyStart,
} from '../types';

/** Premium (feature key workflow.copy): checks whether workflows can be copied between two instances. */
export async function preflightWorkflowCopy(sourceInstanceId: string, targetInstanceId: string): Promise<WorkflowCopyPreflight> {
  return fetchApi<WorkflowCopyPreflight>('/premium/workflow-copies/preflight', {
    method: 'POST',
    body: JSON.stringify({ sourceInstanceId, targetInstanceId }),
  });
}

/** Premium (feature key workflow.copy): dry run, creates nothing on the target. */
export async function planWorkflowCopy(request: WorkflowCopyPlanRequest): Promise<WorkflowCopyPlan> {
  return fetchApi<WorkflowCopyPlan>('/premium/workflow-copies/plan', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/** Premium (feature key workflow.copy): starts the copy. A repeated start with the same key returns the existing run. */
export async function startWorkflowCopy(request: WorkflowCopyPlanRequest, idempotencyKey: string): Promise<WorkflowCopyStart> {
  return fetchApi<WorkflowCopyStart>('/premium/workflow-copies', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  });
}

/** Premium (feature key workflow.copy): one run with its items. */
export async function getWorkflowCopy(id: string): Promise<WorkflowCopyRun> {
  return fetchApi<WorkflowCopyRun>(`/premium/workflow-copies/${encodeURIComponent(id)}`);
}

/** Premium (feature key workflow.copy): earlier runs without items, newest first. */
export async function listWorkflowCopies(
  filter: { sourceInstanceId?: string; targetInstanceId?: string; limit?: number } = {},
): Promise<WorkflowCopyRunListEntry[]> {
  const params = new URLSearchParams();
  if (filter.sourceInstanceId) params.set('sourceInstanceId', filter.sourceInstanceId);
  if (filter.targetInstanceId) params.set('targetInstanceId', filter.targetInstanceId);
  if (filter.limit !== undefined) params.set('limit', String(filter.limit));
  const query = params.toString();
  return fetchApi<WorkflowCopyRunListEntry[]>(`/premium/workflow-copies${query ? `?${query}` : ''}`);
}

export type MaintenanceWindowState = 'PLANNED' | 'ACTIVE' | 'ENDED';

export interface MaintenanceWindow {
  id: number | string;
  startsAt: string;
  endsAt: string;
  reason?: string | null;
  state: MaintenanceWindowState;
}

export interface CreateMaintenanceWindowRequest {
  startsAt: string;
  endsAt: string;
  reason?: string;
}

export interface CurrentMaintenance {
  instanceId: string;
  source: 'WINDOW' | 'UPDATE';
  until?: string | null;
  reason?: string | null;
}

export async function getMaintenanceWindows(externalId: string): Promise<MaintenanceWindow[]> {
  return fetchApi<MaintenanceWindow[]>(`/premium/instances/${encodeURIComponent(externalId)}/maintenance-windows`);
}

/** Texts for rejected windows, used when the backend sends no "message" field. */
const MAINTENANCE_REJECTION_TEXTS = {
  400: 'maintenanceInvalidRange',
  409: 'maintenanceOverlap',
} as const;

export async function createMaintenanceWindow(externalId: string, data: CreateMaintenanceWindowRequest): Promise<MaintenanceWindow> {
  try {
    return await fetchApi<MaintenanceWindow>(`/premium/instances/${encodeURIComponent(externalId)}/maintenance-windows`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  } catch (error) {
    // A JSON error body without "message" (e.g. only status, error, path) would show the bare reason phrase.
    if (error instanceof ApiError) {
      const key = MAINTENANCE_REJECTION_TEXTS[error.status as keyof typeof MAINTENANCE_REJECTION_TEXTS];
      const body = error.details;
      if (key && body && typeof body === 'object' && typeof (body as { message?: unknown }).message !== 'string') {
        throw new ApiError(messagesFor(api)[key], error.status, error.code, error.availableAt, body);
      }
    }
    throw error;
  }
}

export async function deleteMaintenanceWindow(externalId: string, id: number | string): Promise<void> {
  return fetchApi<void>(`/premium/instances/${encodeURIComponent(externalId)}/maintenance-windows/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
  });
}

export async function getCurrentMaintenance(): Promise<CurrentMaintenance[]> {
  return fetchApi<CurrentMaintenance[]>('/premium/maintenance/current');
}

export interface GetEventsParams {
  type?: string;
  limit?: number;
}

export async function getInstanceEvents(
  id: string,
  params?: { type?: string; limit?: number }
): Promise<Event[]> {
  const query = new URLSearchParams();
  if (params?.type) query.append('type', params.type);
  if (params?.limit) query.append('limit', params.limit.toString());
  return fetchApi<Event[]>(`/instances/${id}/events?${query.toString()}`);
}

export interface ErrorPattern {
  errorMessage: string;
  count: number;
  lastOccurred: string;
  affectedWorkflows: string[];
}

export async function getInstanceErrorPatterns(
  id: string,
  range: string = '14d'
): Promise<ErrorPattern[]> {
  return fetchApi<ErrorPattern[]>(`/instances/${id}/error-patterns?range=${range}`);
}

export interface GetMetricsParams {
  type?: string;
  range?: string;
}

export async function getInstanceMetrics(
  id: string,
  params: GetMetricsParams = {}
): Promise<MetricsResponse> {
  const searchParams = new URLSearchParams();
  if (params.type) searchParams.set('type', params.type);
  if (params.range) searchParams.set('range', params.range);

  const query = searchParams.toString();
  return fetchApi<MetricsResponse>(`/instances/${id}/metrics${query ? `?${query}` : ''}`);
}

// Alert Settings API
export async function getAlertSettings(): Promise<AlertSettings> {
  return fetchApi<AlertSettings>('/alerts/settings');
}

export async function updateAlertSettings(settings: AlertSettings): Promise<AlertSettings> {
  return fetchApi<AlertSettings>('/alerts/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function resendAlertEmailVerification(): Promise<void> {
  await fetchApi<unknown>('/alerts/email/resend', { method: 'POST' });
}

export async function confirmAlertEmail(token: string): Promise<AlertEmailConfirmation> {
  return fetchApi<AlertEmailConfirmation>('/alerts/email/confirm', {
    method: 'POST',
    body: JSON.stringify({ token }),
  }, false); // public page: a 401 must not redirect to the login
}

// Backup API
export async function getBackupSettings(): Promise<BackupSettings> {
  return fetchApi<BackupSettings>('/backups/settings');
}

export async function updateBackupSettings(settings: BackupSettings): Promise<BackupSettings> {
  return fetchApi<BackupSettings>('/backups/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function getAllLastBackups(): Promise<Record<string, string>> {
  return fetchApi<Record<string, string>>('/premium/instances/backups');
}

export async function getInstanceLastBackup(id: string): Promise<{ lastBackupAt: string }> {
  return fetchApi<{ lastBackupAt: string }>(`/premium/instances/${id}/backup`);
}

export async function getInstanceIncidents(externalId: string): Promise<InstanceIncidentDto[]> {
  return fetchApi<InstanceIncidentDto[]>(`/premium/instances/${externalId}/incidents`);
}

export async function getInstanceUptimeStats(externalId: string): Promise<InstanceUptimeStatsDto> {
  return fetchApi<InstanceUptimeStatsDto>(`/premium/instances/${externalId}/uptime`);
}

// The session cookie (if any) decides whether tenant entitlements are returned.
export async function getLicenseInfo(signal?: AbortSignal): Promise<LicenseInfo> {
  const response = await apiFetch(`${API_BASE_URL}/license`, {
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new ApiError(messagesFor(api).apiUnreachable, response.status);
  }

  const license = await response.json();
  if (typeof license?.edition !== 'string') {
    throw new Error(messagesFor(api).invalidApiResponse);
  }
  return license;
}

export async function exportInstanceWorkflows(id: string, workflowIds?: string[]): Promise<Blob> {
  const query = new URLSearchParams();
  if (workflowIds && workflowIds.length > 0) {
    query.append('ids', workflowIds.join(','));
  }

  const response = await apiFetch(`${API_BASE_URL}/instances/${id}/export?${query.toString()}`, {
    method: 'GET',
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const forbidden = roleForbiddenError(response.status, body);
    if (forbidden) throw forbidden;
    throw new ApiError(body?.message || messagesFor(api).exportFailed, response.status, body?.code);
  }

  return response.blob();
}

export async function importWorkflow(instanceId: string, workflowJson: any): Promise<void> {
  const response = await apiFetch(`${API_BASE_URL}/premium/instances/${instanceId}/import`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(workflowJson),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let body: unknown;
    try { body = JSON.parse(errorText); } catch { /* plain text */ }
    const forbidden = roleForbiddenError(response.status, body);
    if (forbidden) throw forbidden;
    throw new Error(errorText || `Import failed: ${response.statusText}`);
  }
}

export interface VersionInfo {
  version: string;
}

export async function getVersion(): Promise<VersionInfo> {
  return fetchApi<VersionInfo>('/version');
}

export async function getSystemVersion(): Promise<SystemVersionInfo> {
  return fetchApi<SystemVersionInfo>('/system/version');
}

// Companion API (Premium)
export async function getCompanionConfig(externalId: string): Promise<CompanionConfig> {
  return fetchApi<CompanionConfig>(`/premium/companion/${externalId}/config`);
}

export async function updateCompanionConfig(externalId: string, config: CompanionConfig): Promise<CompanionConfig> {
  return fetchApi<CompanionConfig>(`/premium/companion/${externalId}/config`, {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export async function deleteCompanionConfig(externalId: string): Promise<void> {
  return fetchApi<void>(`/premium/companion/${externalId}/config`, {
    method: 'DELETE',
  });
}

export async function getCompanionStatus(externalId: string): Promise<CompanionStatus> {
  return fetchApi<CompanionStatus>(`/premium/companion/${externalId}/status`);
}

export async function getCompanionVersions(externalId: string): Promise<CompanionVersions> {
  return fetchApi<CompanionVersions>(`/premium/companion/${externalId}/versions`);
}

export async function getCompanionUpdateSettings(externalId: string): Promise<CompanionUpdateSettings> {
  return fetchApi<CompanionUpdateSettings>(`/premium/companion/${externalId}/update-settings`);
}

export async function updateCompanionUpdateSettings(externalId: string, settings: CompanionUpdateSettings): Promise<CompanionUpdateSettings> {
  return fetchApi<CompanionUpdateSettings>(`/premium/companion/${externalId}/update-settings`, {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function startCompanionUpdate(externalId: string, targetVersion?: string): Promise<CompanionUpdateResponse> {
  return fetchApi<CompanionUpdateResponse>(`/premium/companion/${externalId}/update`, {
    method: 'POST',
    body: JSON.stringify(targetVersion ? { version: targetVersion } : {}),
  });
}

export async function scheduleCompanionUpdate(externalId: string, scheduledAt: string): Promise<{ message: string }> {
  return fetchApi<{ message: string }>(`/premium/companion/${externalId}/update/schedule`, {
    method: 'POST',
    body: JSON.stringify({ scheduledAt }),
  });
}

export async function cancelScheduledUpdate(externalId: string): Promise<void> {
  return fetchApi<void>(`/premium/companion/${externalId}/update/schedule`, {
    method: 'DELETE',
  });
}

export async function getCompanionUpdateHistory(externalId: string, page: number = 0, size: number = 20): Promise<CompanionUpdateHistory[]> {
  return fetchApi<CompanionUpdateHistory[]>(`/premium/companion/${externalId}/update/history?page=${page}&size=${size}`);
}

export async function startCompanionContainer(externalId: string): Promise<{ success: boolean; output: string }> {
  return fetchApi<{ success: boolean; output: string }>(`/premium/companion/${externalId}/start`, {
    method: 'POST',
  });
}

export async function stopCompanionContainer(externalId: string): Promise<{ success: boolean; output: string }> {
  return fetchApi<{ success: boolean; output: string }>(`/premium/companion/${externalId}/stop`, {
    method: 'POST',
  });
}

export async function pullCompanionImage(externalId: string): Promise<{ success: boolean; output: string }> {
  return fetchApi<{ success: boolean; output: string }>(`/premium/companion/${externalId}/pull`, {
    method: 'POST',
  });
}

export async function pinCompanionVersion(externalId: string, version: string): Promise<{ success: boolean; output: string }> {
  return fetchApi<{ success: boolean; output: string }>(`/premium/companion/${externalId}/version`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}


// Diagnostics (Community: report; Premium: companion diagnostics)
export async function getInstanceDiagnostics(id: string): Promise<DiagnosticReport> {
  return fetchApi<DiagnosticReport>(`/instances/${id}/diagnostics`);
}

function diagnosticsQuery(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.append(key, String(value));
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

async function fetchBlob(path: string, fallbackError: string): Promise<Blob> {
  const response = await apiFetch(`${API_BASE_URL}${path}`);
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let body: unknown;
    try { body = JSON.parse(text); } catch { /* plain text */ }
    const forbidden = roleForbiddenError(response.status, body);
    if (forbidden) throw forbidden;
    throw new ApiError(text || fallbackError, response.status);
  }
  return response.blob();
}

export async function getCompanionDiagnosticServices(externalId: string): Promise<CompanionServices> {
  return fetchApi<CompanionServices>(`/premium/companion/${externalId}/diagnostics/services`);
}

export async function getCompanionContainer(externalId: string, service: string): Promise<CompanionContainer> {
  return fetchApi<CompanionContainer>(`/premium/companion/${externalId}/diagnostics/container${diagnosticsQuery({ service })}`);
}

export interface CompanionLogParams {
  service: string;
  tail?: number;
  since?: string;
}

export async function getCompanionLogs(externalId: string, params: CompanionLogParams): Promise<CompanionLogs> {
  return fetchApi<CompanionLogs>(`/premium/companion/${externalId}/diagnostics/logs${diagnosticsQuery({ ...params })}`);
}

export async function downloadCompanionLogs(externalId: string, params: CompanionLogParams): Promise<Blob> {
  return fetchBlob(`/premium/companion/${externalId}/diagnostics/logs/download${diagnosticsQuery({ ...params })}`, messagesFor(api).downloadFailed);
}

export async function getCompanionStats(externalId: string, service: string): Promise<CompanionStats> {
  return fetchApi<CompanionStats>(`/premium/companion/${externalId}/diagnostics/stats${diagnosticsQuery({ service })}`);
}

export async function getCompanionHost(externalId: string): Promise<CompanionHost> {
  return fetchApi<CompanionHost>(`/premium/companion/${externalId}/diagnostics/host`);
}

export async function getCompanionEvents(externalId: string, service: string, since: string): Promise<CompanionEvents> {
  return fetchApi<CompanionEvents>(`/premium/companion/${externalId}/diagnostics/events${diagnosticsQuery({ service, since })}`);
}

export async function downloadCompanionSupportBundle(externalId: string): Promise<Blob> {
  return fetchBlob(`/premium/companion/${externalId}/diagnostics/bundle`, messagesFor(api).supportBundleFailed);
}

export async function getDiagnosticSnapshots(externalId: string): Promise<DiagnosticSnapshotSummary[]> {
  return fetchApi<DiagnosticSnapshotSummary[]>(`/premium/instances/${externalId}/diagnostics/snapshots`);
}

export async function getDiagnosticSnapshot(externalId: string, snapshotId: number): Promise<DiagnosticSnapshot> {
  return fetchApi<DiagnosticSnapshot>(`/premium/instances/${externalId}/diagnostics/snapshots/${snapshotId}`);
}

export async function getContainerAlertSettings(): Promise<ContainerAlertSettings> {
  return fetchApi<ContainerAlertSettings>('/premium/alerts/container-settings');
}

export async function updateContainerAlertSettings(settings: ContainerAlertSettings): Promise<ContainerAlertSettings> {
  return fetchApi<ContainerAlertSettings>('/premium/alerts/container-settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

/** Premium (feature key security.login-history): own latest sign-ins, newest first. */
export async function getMyLogins(): Promise<LoginHistoryEntry[]> {
  return fetchApi<LoginHistoryEntry[]>('/premium/audit/my-logins');
}

function auditQuery(filters: AuditFilters, paging: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  for (const key of ['from', 'to', 'user', 'action', 'instanceId'] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  for (const [key, value] of Object.entries(paging)) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** Premium (feature key security.audit-log): one page of the audit log; page starts at 0. */
export async function getAuditEvents(filters: AuditFilters, page: number, size: number): Promise<AuditEventsPage> {
  return fetchApi<AuditEventsPage>(`/premium/audit/events${auditQuery(filters, { page: String(page), size: String(size) })}`);
}

/** Premium (feature key security.audit-log): link to the CSV download; the session cookie authenticates it. */
export function auditEventsCsvUrl(filters: AuditFilters): string {
  return `${API_BASE_URL}/premium/audit/events.csv${auditQuery(filters)}`;
}

/** Premium (feature key history.errors): consent to store workflow errors. */
export async function getErrorConsent(): Promise<ErrorConsent> {
  return fetchApi<ErrorConsent>('/premium/history/error-consent');
}

/** Premium (feature key history.errors): granted=false deletes the stored errors immediately. */
export async function updateErrorConsent(decision: ErrorConsentDecision): Promise<ErrorConsent> {
  return fetchApi<ErrorConsent>('/premium/history/error-consent', {
    method: 'PUT',
    body: JSON.stringify(decision),
  });
}

export async function getModelShutdownOverview(): Promise<ModelShutdownOverview> {
  return fetchApi<ModelShutdownOverview>('/premium/model-shutdowns');
}

export async function getModelShutdownAlertSettings(): Promise<ModelShutdownAlertSettings> {
  return fetchApi<ModelShutdownAlertSettings>('/premium/alerts/model-shutdown-settings');
}

export async function updateModelShutdownAlertSettings(settings: ModelShutdownAlertSettings): Promise<ModelShutdownAlertSettings> {
  return fetchApi<ModelShutdownAlertSettings>('/premium/alerts/model-shutdown-settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

/** Saves a Blob as a file in the browser. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

// Team security, Premium (feature key security.mfa-enforce).
export interface TeamSecurity {
  mfaRequired: boolean;
}

export async function getTeamSecurity(): Promise<TeamSecurity> {
  return fetchApi<TeamSecurity>('/premium/team/security');
}

/** Owners only. Switching it on without own 2FA fails with `error` = `own_mfa_required`. */
export async function updateTeamSecurity(mfaRequired: boolean): Promise<void> {
  await fetchApi<unknown>('/premium/team/security', { method: 'PUT', body: JSON.stringify({ mfaRequired }) });
}

// Team API, Premium (feature key security.roles). Failures carry their value in `error` of the body.
export async function getTeamMembers(): Promise<TeamMember[]> {
  return fetchApi<TeamMember[]>('/premium/team/members');
}

/** Ends the sessions of the changed person at once. */
export async function updateTeamMember(userId: string, change: TeamMemberChange): Promise<TeamMember> {
  return fetchApi<TeamMember>(`/premium/team/members/${encodeURIComponent(userId)}`, {
    method: 'PUT', body: JSON.stringify(change),
  });
}

export async function getTeamInvitations(): Promise<TeamInvitation[]> {
  return fetchApi<TeamInvitation[]>('/premium/team/invitations');
}

export async function createTeamInvitation(email: string, role: TeamRole): Promise<TeamInvitation> {
  return fetchApi<TeamInvitation>('/premium/team/invitations', {
    method: 'POST', body: JSON.stringify({ email, role }),
  });
}

export async function revokeTeamInvitation(id: string): Promise<void> {
  return fetchApi<void>(`/premium/team/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
