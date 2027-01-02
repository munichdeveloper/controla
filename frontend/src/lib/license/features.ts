/**
 * Feature keys reported by GET /api/license. A key is present only when the
 * connected backend contains the endpoints behind it (ADR-002); a missing key
 * means the UI must not render the control.
 */
export const FEATURES = {
  /** CE 1.5.0, containing V10 (#212): /api/auth/2fa/* and /api/auth/login/2fa.
   * Premium advertises this only after implementing the same authentication flow. */
  TWO_FACTOR: 'auth.two_factor',
  /** CE release containing V11: POST /api/auth/logout-all and /api/auth/change-password.
   * Premium advertises this only once its separate authentication chain supports revocation. */
  SESSION_REVOCATION: 'auth.session_revocation',
  /** Community: POST /instances/{id}/archive and /restore (CE release containing V9). */
  INSTANCES_ARCHIVE: 'instances.archive',
  /** Community: DELETE /instances/{id} (CE release containing V9). */
  INSTANCES_DELETE: 'instances.delete',
  /** Community: POST /api/instances/api-key-check (reports n8n API key scopes missing for Controla features). */
  INSTANCES_API_KEY_CHECK: 'instances.apiKeyCheck',
  WORKFLOW_IMPORT: 'workflow.import',
  BACKUP_SCHEDULED: 'backup.scheduled',
  COMPANION_MANAGE: 'companion.manage',
  /** Community: GET /instances/{id}/diagnostics */
  DIAGNOSTICS_REPORT: 'diagnostics.report',
  /** Community: GET /api/instances/{id}/services (since CE 1.4.0). */
  SERVICES_CATALOG: 'services.catalog',
  /** Community: GET /api/instances/{id}/ai-models (AI models with shutdown dates). */
  SERVICES_MODELS: 'services.models',
  /** Premium (release advertising this key): POST /api/premium/instances/{id}/services/probes,
   * DELETE /api/premium/instances/{id}/services/probes/{serviceKey}, GET /api/premium/services/probe-types. */
  SERVICES_PROBES: 'services.probes',
  /** Premium: companion diagnostics – services + container details */
  COMPANION_DIAG_CONTAINER: 'companion.diagnostics.container',
  /** Premium: companion diagnostics – logs + download */
  COMPANION_DIAG_LOGS: 'companion.diagnostics.logs',
  /** Premium: companion diagnostics – resources (stats, host) */
  COMPANION_DIAG_STATS: 'companion.diagnostics.stats',
  /** Premium: companion diagnostics – Docker events */
  COMPANION_DIAG_EVENTS: 'companion.diagnostics.events',
  /** Premium: companion diagnostics – support bundle */
  COMPANION_DIAG_BUNDLE: 'companion.diagnostics.bundle',
  /** Premium: diagnostic snapshots of incidents */
  COMPANION_DIAG_SNAPSHOTS: 'companion.diagnostics.snapshots',
  /** Premium: alerts for container events (OOM, crash loop, unhealthy) */
  ALERT_CONTAINER_EVENTS: 'alert.container_events',
  /** Premium: GET /api/premium/model-shutdowns (overview of AI models with shutdown date across all instances of the
   * tenant) and GET/PUT /api/premium/alerts/model-shutdown-settings. Gates the "KI-Modelle" page, its navigation
   * entry and the alert switch. CE never reports this key. */
  ALERT_MODEL_SHUTDOWN: 'alert.model_shutdown',
  /** Premium (Solo and up): GET/POST /api/premium/instances/{externalId}/maintenance-windows,
   * DELETE /api/premium/instances/{externalId}/maintenance-windows/{id},
   * GET /api/premium/maintenance/current. CE never reports this key. */
  MAINTENANCE_WINDOWS: 'maintenance.windows',
  /** Premium: POST /api/premium/workflow-copies/preflight and /plan (preflight and dry run of copying
   * workflows to another instance of the same tenant), POST /api/premium/workflow-copies (start, with
   * Idempotency-Key), GET /api/premium/workflow-copies and /{id} (earlier runs, report). Gates the
   * "Kopieren" button, the report and the list of earlier runs. CE never reports this key. */
  WORKFLOW_COPY: 'workflow.copy',
  /** Premium: stores workflow errors permanently, only with the customer's consent.
   * GET /api/premium/history/error-consent returns status (UNDECIDED, GRANTED, DECLINED), decidedAt and
   * storedErrors; PUT /api/premium/history/error-consent takes {granted, textVersion} (at most 50 characters),
   * answers like GET and, with granted=false, deletes the stored errors immediately. Gates the consent card on
   * the instance overview, the page /settings/privacy and its navigation entry. CE never reports this key. */
  HISTORY_ERRORS: 'history.errors',
  /** Premium: GET /api/premium/audit/my-logins (own latest sign-ins, at most 20, newest first). Gates the section
   * "Letzte Anmeldungen" on /settings/security and its navigation entry. CE never reports this key. */
  LOGIN_HISTORY: 'security.login-history',
  /** Premium (Agency): GET /api/premium/audit/events and /api/premium/audit/events.csv. Gates the page
   * /settings/security/audit-log and the section linking to it on /settings/security. CE never reports this key. */
  AUDIT_LOG: 'security.audit-log',
  /** Premium (Agency): GET /api/premium/team/members, PUT /api/premium/team/members/{userId}, GET and POST
   * /api/premium/team/invitations, DELETE /api/premium/team/invitations/{id}. Gates the page
   * /settings/security/team and the section linking to it on /settings/security. CE never reports this key. */
  TEAM_ROLES: 'security.roles',
  /** Premium (Agency): GET /api/premium/team/security (every role) and PUT /api/premium/team/security (owners).
   * Gates the section "2FA für alle verlangen" on /settings/security/team and the notice shown while disabling
   * the own 2FA. CE never reports this key. */
  MFA_ENFORCE: 'security.mfa-enforce',
} as const;

/** Community: GET /api/system/version (CE backend reports own + latest release version). */
export const SYSTEM_UPDATE_CHECK = 'system.update_check';

/** Premium (tier COMMUNITY): GET /api/premium/instances/{externalId}/incidents. Gates the "Incidents" tab
 * of the instance page. CE never reports this key. */
export const INSTANCES_INCIDENTS = 'instances.incidents';

/** Premium (tier COMMUNITY): GET /api/premium/instances/{externalId}/uptime. Gates the "Uptime" tab
 * of the instance page. CE never reports this key. */
export const INSTANCES_UPTIME = 'instances.uptime';

/** Premium (tier COMMUNITY): GET /api/version (version of the hosted edition). Gates the hosted footer
 * display in AppShell. CE never reports this key. */
export const SYSTEM_VERSION = 'system.version';

/** Premium (tier COMMUNITY): behaviour only, no endpoint. Login with e-mail instead of user name. */
export const AUTH_EMAIL_LOGIN = 'auth.emailLogin';

export type FeatureKey = (typeof FEATURES)[keyof typeof FEATURES];
