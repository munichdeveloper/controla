// TypeScript Types für API-Responses

export interface InstanceSummary {
  id: string;
  name: string;
  baseUrl: string;
  status: 'online' | 'offline' | 'error' | 'locked' | 'unknown';
  version: string;
  latestVersion?: string;
  lastSeenAt: string;
  archivedAt?: string | null;
  slotAvailableAt?: string | null;
}

export interface InstanceDetail {
  id: string;
  name: string;
  baseUrl: string;
  status: 'online' | 'offline' | 'error' | 'locked' | 'unknown';
  version: string;
  latestVersion?: string;
  lastSeenAt: string;
  createdAt: string;
  archivedAt?: string | null;
  slotAvailableAt?: string | null;
}

export interface Workflow {
  id: string;
  name: string;
  active: boolean;
  lastErrorAt: string | null;
  lastRunAt: string | null;
  /** false: executions could not be loaded, lastRunAt/lastErrorAt are unknown. Missing means available. */
  runStatsAvailable?: boolean;
}

export interface Event {
  id: string;
  eventType: string;
  severity: string;
  occurredAt: string;
  payload: {
    workflowId?: string;
    workflowName?: string;
    errorMessage?: string;
    node?: string;
    [key: string]: any;
  };
}

export interface MetricPoint {
  value: number;
  measuredAt: string;
}

export interface MetricsResponse {
  metricType: string;
  unit: string;
  points: MetricPoint[];
}

export interface AlertEmailChannel {
  address: string;
  verified?: boolean;
  verificationSentAt?: string | null;
}

export interface AlertEmailConfirmation {
  address: string;
}

export interface AlertSettings {
  email: string;
  enabled: boolean;
  notifyOnInstanceOffline: boolean;
  notifyOnWorkflowError: boolean;
  notifyOnInvalidApiKey: boolean;
  channels?: { email?: AlertEmailChannel };
  /** Response only: stored address while notifications are disabled. */
  pausedEmail?: AlertEmailChannel;
}

export interface BackupFailedInstance {
  externalId: string;
  name: string;
  errorCategory: string;
  errorMessage?: string | null;
  lastAttemptAt?: string | null;
}

export type BackupTargetType = 'GOOGLE_DRIVE' | 'S3';

export interface BackupSettings {
  enabled: boolean;
  googleDriveFolderId: string;
  intervalHours: number;
  /** Keep the last N backups per instance (1-365); null keeps all. Only sent by newer Premium backends. */
  retentionCount?: number | null;
  targetType?: BackupTargetType;
  s3Endpoint?: string | null;
  s3Region?: string | null;
  s3Bucket?: string | null;
  s3Prefix?: string | null;
  s3PathStyle?: boolean;
  s3AccessKeyId?: string | null;
  /** Secrets are write-only: null on save keeps the stored value, the backend never returns them. */
  s3SecretAccessKey?: string | null;
  clientSecret?: string | null;
  refreshToken?: string | null;
  serviceAccountJson?: string | null;
  s3SecretConfigured?: boolean;
  clientSecretConfigured?: boolean;
  refreshTokenConfigured?: boolean;
  serviceAccountConfigured?: boolean;
  lastBackupAt?: string;
  /** Result of the most recent scheduled run; only sent by Premium backends that record it. */
  lastAttemptAt?: string | null;
  lastStatus?: 'SUCCESS' | 'PARTIAL' | 'FAILED' | null;
  lastErrorCategory?: string | null;
  lastErrorMessage?: string | null;
  failedInstances?: BackupFailedInstance[];
}

export type TeamRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export type TeamMemberStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface TeamMember {
  id: string;
  userId: string;
  username: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: TeamRole;
  status: TeamMemberStatus;
  joinedAt: string;
  /** null if the caller must not see it. */
  twoFactorEnabled: boolean | null;
}

export interface TeamMemberChange {
  role?: TeamRole;
  status?: 'ACTIVE' | 'INACTIVE';
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: TeamRole;
  status: string;
  invitedByUsername: string;
  invitedAt: string;
  expiresAt: string;
}

export interface LicenseInfo {
  /** Modern hosted bootstrap describes capabilities, not tenant permissions. */
  tenantBound?: boolean;
  plan?: string;
  edition: string;
  maxInstances: number;
  features: {
    [key: string]: boolean;
  };
}

export interface InstanceIncidentDto {
  id: number;
  startedAt: string;
  resolvedAt: string | null;
  resolved: boolean;
  downtimeSeconds: number;
  message: string;
  /** Diagnostic snapshot captured when the incident started (Premium). */
  diagnosticSnapshotId?: number | null;
}

export interface InstanceUptimeStatsDto {
  last24Hours: number;
  last7Days: number;
  last30Days: number;
  last3Months: number;
  last6Months: number;
  last12Months: number;
}

export interface VersionInfo {
  version: string;
}

export interface SystemVersionInfo {
  currentVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  checkedAt: string | null;
  checkEnabled: boolean | null;
}

// Companion API Types
export interface CompanionConfig {
  baseUrl: string;
  /** Read-only, returned by the backend. */
  host?: string;
  /** Read-only, returned by the backend. */
  port?: number;
  apiKey?: string;
  apiKeyChanged?: boolean;
}

export interface CompanionStatus {
  configured: boolean;
  connected: boolean;
  containerStatus: 'running' | 'exited' | 'stopped' | 'unknown';
  pinnedVersion: string;
  runningVersion: string;
  updating: boolean;
  updatePhase?: 'PULLING' | 'RESTARTING' | 'VERIFYING' | null;
  /** Version of the companion itself; null for companions older than 0.2.0. */
  companionVersion?: string | null;
  /** Capabilities reported by the companion; empty for companions older than 0.2.0. */
  capabilities?: string[];
}

export interface CompanionVersions {
  versions: string[];
}

export interface CompanionUpdateSettings {
  autoUpdateEnabled: boolean;
  scheduledUpdateAt?: string | null;
}

export interface CompanionUpdateHistory {
  id: number;
  executedAt: string;
  fromVersion: string;
  toVersion: string;
  status: 'SUCCESS' | 'FAILED' | 'IN_PROGRESS';
  triggerType: 'AUTO' | 'MANUAL' | 'SCHEDULED';
  errorMessage?: string | null;
}

export interface CompanionUpdateResponse {
  message: string;
  targetVersion: string;
}

// Diagnostics
export type DiagnosticStatus = 'OK' | 'WARN' | 'FAIL' | 'SKIPPED' | 'ERROR';
export type DiagnosticCategory = 'CONNECTIVITY' | 'N8N' | 'WORKFLOWS' | 'CONTAINER' | 'HOST' | 'LOGS';

export interface DiagnosticResult {
  id: string;
  category: DiagnosticCategory;
  status: DiagnosticStatus;
  title: string;
  summary: string;
  hint: string | null;
  details: Record<string, unknown>;
  durationMs: number;
  incomplete?: boolean;
}

export interface DiagnosticConclusion {
  id: string;
  severity: DiagnosticStatus;
  title: string;
  explanation: string;
  relatedCheckIds: string[];
}

export interface DiagnosticReport {
  instanceId: string;
  generatedAt: string;
  durationMs: number;
  overallStatus: DiagnosticStatus;
  incomplete?: boolean;
  incompleteChecks?: number;
  conclusions: DiagnosticConclusion[];
  checks: DiagnosticResult[];
}

export interface CompanionServiceSummary {
  service: string;
  container: string | null;
  state: string | null;
  status: string | null;
  health: string | null;
  image: string | null;
  exitCode: number | null;
}

export interface CompanionServices {
  project: string;
  services: CompanionServiceSummary[];
}

export interface CompanionEnvEntry {
  key: string;
  value: string | null;
  masked: boolean;
}

export interface CompanionContainer {
  service: string;
  id: string;
  name: string;
  image: string | null;
  imageId: string | null;
  createdAt: string | null;
  command: string[];
  state: {
    status: string | null;
    running: boolean;
    restarting: boolean;
    oomKilled: boolean;
    dead: boolean;
    exitCode: number | null;
    error: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    health: {
      status: string;
      failingStreak: number;
      lastChecks: Array<{ start: string | null; exitCode: number | null; output: string }>;
    } | null;
  };
  restartCount: number;
  restartPolicy: string | null;
  limits: { memoryBytes: number | null; cpus: number | null };
  mounts: Array<{ type: string | null; source: string | null; destination: string | null; rw: boolean }>;
  ports: Array<{ containerPort: string; hostIp: string | null; hostPort: string | null }>;
  networks: string[];
  env: CompanionEnvEntry[];
}

export interface CompanionLogLine {
  ts: string | null;
  stream: 'stdout' | 'stderr';
  message: string;
}

export interface CompanionLogFinding {
  line: number;
  patternId: string;
  title: string;
  hint: string;
  severity: 'WARN' | 'FAIL';
}

export interface CompanionLogs {
  service: string;
  lines: CompanionLogLine[];
  truncated: boolean;
  redacted: boolean;
  findings: CompanionLogFinding[];
}

export interface CompanionStats {
  service: string;
  cpuPercent: number | null;
  memUsageBytes: number | null;
  memLimitBytes: number | null;
  memPercent: number | null;
  netRxBytes: number | null;
  netTxBytes: number | null;
  blockReadBytes: number | null;
  blockWriteBytes: number | null;
  pids: number | null;
  sampledAt: string;
}

export interface CompanionHost {
  docker: {
    serverVersion: string | null;
    os: string | null;
    kernel: string | null;
    architecture: string | null;
    cpus: number | null;
    memTotalBytes: number | null;
    storageDriver: string | null;
  } | null;
  compose: { version: string | null };
  diskUsage: Array<{ type: string; totalCount: number | null; active: number | null; size: string | null; reclaimable: string | null }>;
  filesystems: Array<{ label: string; path: string; totalBytes: number; freeBytes: number }>;
  warnings: string[];
}

export interface CompanionContainerEvent {
  time: string;
  action: string;
  exitCode: number | null;
  signal: string | null;
  healthStatus: string | null;
}

export interface CompanionEvents {
  service: string;
  since: string;
  events: CompanionContainerEvent[];
}

export interface DiagnosticSnapshotSummary {
  id: number;
  incidentId: number | null;
  trigger: 'INCIDENT' | 'MANUAL';
  capturedAt: string;
  companionVersion: string | null;
  error: string | null;
}

export interface DiagnosticSnapshot extends DiagnosticSnapshotSummary {
  payload: {
    container?: CompanionContainer | null;
    logs?: CompanionLogs | null;
    events?: CompanionEvents | null;
    stats?: CompanionStats | null;
    n8nHealth?: unknown;
    errors?: Record<string, string>;
  } | null;
}

export interface ContainerAlertSettings {
  containerOom: boolean;
  containerCrashLoop: boolean;
  containerUnhealthy: boolean;
}

/** Premium (feature key alert.model_shutdown): GET/PUT /api/premium/alerts/model-shutdown-settings. */
export interface ModelShutdownAlertSettings {
  enabled: boolean;
}

/** Possible model of a CHECK finding, when the node's model could not be determined. */
export interface ModelShutdownHint {
  provider: string | null;
  model: string | null;
  shutdownDate: string | null;
  daysUntilShutdown: number | null;
  effect: string | null;
}

/** One affected node of GET /api/premium/model-shutdowns. model, shutdownDate and daysUntilShutdown may be empty. */
export interface ModelShutdownFinding {
  /** External instance ID, as used in /instances/{id}. */
  instanceId: string;
  instanceName: string;
  workflowId: string;
  workflowName: string;
  workflowActive: boolean;
  nodeName: string;
  provider: string | null;
  model: string | null;
  level: 'CERTAIN' | 'LIKELY' | 'CHECK' | 'OBSERVED';
  reason: string | null;
  shutdownDate: string | null;
  daysUntilShutdown: number | null;
  effect: string | null;
  replacements: string[] | null;
  hints: ModelShutdownHint[] | null;
}

/** Instance whose workflows could not be checked. Never equivalent to "no findings". */
export interface ModelShutdownUnreadable {
  instanceId: string;
  instanceName: string;
  reason: 'OFFLINE' | 'UNREADABLE';
}

export interface ModelShutdownOverview {
  generatedAt: string;
  findings: ModelShutdownFinding[];
  unreadable: ModelShutdownUnreadable[];
}

// Workflow copy (Premium, feature key workflow.copy): POST /api/premium/workflow-copies/{preflight,plan}
export type WorkflowCopyCheckStatus = 'OK' | 'WARN' | 'BLOCK';

export interface WorkflowCopyCheck {
  key: string;
  status: WorkflowCopyCheckStatus;
  message: string;
  /** Which side the check concerns. Optional: older backends do not deliver it. */
  scope?: 'SOURCE' | 'TARGET' | 'BOTH';
}

export interface WorkflowCopyPreflight {
  ok: boolean;
  source: { instanceId: string; name: string; version: string };
  target: { instanceId: string; name: string; version: string; workflowCount: number };
  checks: WorkflowCopyCheck[];
}

export interface WorkflowCopyPlanRequest {
  sourceInstanceId: string;
  targetInstanceId: string;
  workflowIds: string[];
  includeDependencies: boolean;
  /** Actions changed by the user; missing when the proposal is kept. */
  overrides?: WorkflowCopyOverrides;
}

export interface WorkflowCopyOverrides {
  workflows: WorkflowCopyWorkflowOverride[];
  credentials: WorkflowCopyCredentialOverride[];
}

export interface WorkflowCopyWorkflowOverride {
  sourceId: string;
  action: string;
}

export interface WorkflowCopyCredentialOverride {
  sourceId: string;
  action: string;
  /** Credential on the target, only for MAP. */
  targetId?: string;
}

export interface WorkflowCopyPlanWorkflow {
  sourceId: string;
  name: string;
  active: boolean;
  action: string;
  reason: string;
  note: string | null;
  /** CREATE, CREATE_AS_NEW, UPDATE, CREATE_ARCHIVED, SKIP; missing with older backends. */
  allowedActions?: string[];
  targetId?: string | null;
}

export interface WorkflowCopyPlanCredential {
  sourceId: string;
  name: string;
  type: string;
  action: string;
  targetId: string | null;
  /** PLACEHOLDER, MAP, EXISTS; missing with older backends. */
  allowedActions?: string[];
  mapCandidates?: { id: string; name: string }[];
}

export interface WorkflowCopyPlanPackage {
  name: string;
  sourceVersion: string;
  targetVersion: string | null;
  /** INSTALL, UPGRADE, EXISTS, ..., NOT_ALLOWED, UNKNOWN_PERMISSION; unknown values are shown raw. */
  action: string;
  /** Workflows using the package; may be missing. */
  workflows?: WorkflowCopyPlanPackageWorkflow[];
}

export interface WorkflowCopyPlanPackageWorkflow {
  sourceId: string;
  name: string;
}

export interface WorkflowCopyPlanTag {
  name: string;
  action: string;
}

export interface WorkflowCopyPlanFolder {
  path: string;
  action: string;
}

export interface WorkflowCopyPlanWarning {
  code: string;
  message: string;
  workflowId?: string | null;
}

/** communityPackages, tags and folders may be missing while the backend does not deliver them yet. */
export interface WorkflowCopyPlan {
  workflows: WorkflowCopyPlanWorkflow[];
  credentials: WorkflowCopyPlanCredential[];
  communityPackages?: WorkflowCopyPlanPackage[];
  tags?: WorkflowCopyPlanTag[];
  folders?: WorkflowCopyPlanFolder[];
  warnings: WorkflowCopyPlanWarning[];
}

// Workflow copy run (Premium, feature key workflow.copy): POST/GET /api/premium/workflow-copies
export type WorkflowCopyRunStatus = 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
export type WorkflowCopyItemKind = 'WORKFLOW' | 'CREDENTIAL' | 'TAG' | 'FOLDER' | 'COMMUNITY_PACKAGE';
export type WorkflowCopyItemResult = 'CREATED' | 'UPDATED' | 'MAPPED' | 'EXISTS' | 'SKIPPED' | 'FAILED';

/** Response of the start: 202 for a new run, 200 when a run for the same Idempotency-Key exists. */
export interface WorkflowCopyStart {
  id: string;
  status: WorkflowCopyRunStatus;
}

export interface WorkflowCopyItem {
  kind: WorkflowCopyItemKind;
  sourceId: string | null;
  targetId: string | null;
  name: string;
  result: WorkflowCopyItemResult;
  code: string | null;
  message: string | null;
}

export interface WorkflowCopyRunSummary {
  id: string;
  sourceInstanceId: string;
  targetInstanceId: string;
  status: WorkflowCopyRunStatus;
  startedBy: string | null;
  startedAt: string;
  finishedAt: string | null;
  errorMessage: string | null;
}

export interface WorkflowCopyRunListEntry extends WorkflowCopyRunSummary {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
}

export interface WorkflowCopyRun extends WorkflowCopyRunSummary {
  items: WorkflowCopyItem[];
}

export interface ApiKeyCheckRequest {
  baseUrl: string;
  apiKey: string;
  instanceId?: string;
}

export interface ApiKeyMissingFeature {
  key: string;
  label: string;
  impact: 'REQUIRED' | 'OPTIONAL';
  missingScopes: string[];
}

export interface ApiKeyCheckResult {
  keyValid: boolean;
  scopesKnown: boolean;
  scopes: string[];
  missing: ApiKeyMissingFeature[];
  error: string | null;
}

export type LoginResultStatus = 'SUCCESS' | 'FAILURE' | 'BLOCKED';

/** Premium (feature key security.login-history): one sign-in to the own account. */
export interface LoginHistoryEntry {
  occurredAt: string;
  ip: string | null;
  result: LoginResultStatus;
}

export type AuditResult = 'SUCCESS' | 'FAILURE' | 'BLOCKED';

/** Premium (feature key security.audit-log): one entry of the audit log. */
export interface AuditEvent {
  occurredAt: string;
  subject: string | null;
  userName: string | null;
  ip: string | null;
  /** Newer backends may report actions this frontend does not know. */
  action: string;
  targetType: string | null;
  targetId: string | null;
  result: AuditResult;
  detail: string | null;
}

export interface AuditEventsPage {
  events: AuditEvent[];
  page: number;
  size: number;
  total: number;
}

/** Optional filters; from and to are inclusive ISO timestamps. */
export interface AuditFilters {
  from?: string;
  to?: string;
  user?: string;
  action?: string;
  instanceId?: string;
}

export type ErrorConsentStatus = 'UNDECIDED' | 'GRANTED' | 'DECLINED';

/** Premium (feature key history.errors): consent to store workflow errors. */
export interface ErrorConsent {
  status: ErrorConsentStatus;
  decidedAt: string | null;
  storedErrors: number;
  /** null: nothing is deleted automatically. Older backends omit the field. */
  retentionDays?: number | null;
}

export interface ErrorConsentDecision {
  granted: boolean;
  textVersion: string;
}
