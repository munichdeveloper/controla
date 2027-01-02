'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  getInstance,
  getInstanceWorkflows,
  getInstanceEvents,
  getInstanceErrorPatterns,
  exportInstanceWorkflows,
  getInstanceLastBackup,
  getInstanceIncidents,
  getInstanceUptimeStats,
  importWorkflow,
} from '@/lib/api';
import { getInstanceStatus } from '@/lib/instanceStatus';
import { formatDate, formatRelativeTime, getStatusColor, getSeverityColor, getVersionUpdateState, isHttpUrl } from '@/lib/utils';
import { workflowErrorHint } from '@/lib/errors/workflowErrorHint';
import { useState, useMemo, Fragment, useRef } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { ScrollableTabBar } from '@/components/ScrollableTabBar';
import { useParams } from 'next/navigation';
import { useLicense } from '@/lib/license/LicenseContext';
import { Skeleton } from '@/components/Skeleton';
import { CompanionSection, CompanionIndicator } from '@/components/companion';
import { DiagnosticsSection } from '@/components/diagnostics/DiagnosticsSection';
import { ServicesSection } from '@/components/services/ServicesSection';
import { WorkflowCopyAction } from '@/components/workflows/WorkflowCopyDialog';
import { WorkflowTable, ArchivedFilter, supportsArchived, filterWorkflows, groupWorkflows } from '@/components/workflows/WorkflowTable';
import { WorkflowCopyHistory } from '@/components/workflows/WorkflowCopyReport';
import { ServicesTab } from '@/components/services/ServicesTab';
import { DiagnosticSnapshotDialog } from '@/components/diagnostics/DiagnosticSnapshotDialog';
import { FEATURES, INSTANCES_INCIDENTS, INSTANCES_UPTIME } from '@/lib/license/features';
import { useAuth } from '@/lib/auth/AuthContext';
import { usePermissions } from '@/lib/auth/permissions';
import { MaintenanceWindows } from '@/components/maintenance/MaintenanceWindows';
import { useCurrentMaintenance, maintenanceDetail } from '@/components/maintenance/maintenance';
import { messagesFor, useMessages } from '@/lib/i18n';
import { formatDistance } from '@/lib/i18n/format';
import { instances as messages } from '@/lib/i18n/messages/instances';
import { maintenance as maintenanceMessages } from '@/lib/i18n/messages/maintenance';
import { workflows as workflowMessages } from '@/lib/i18n/messages/workflows';

function VersionBadge({ version, latestVersion }) {
  const t = useMessages(messages);
  const updateState = getVersionUpdateState(version, latestVersion);

  if (updateState === 'up-to-date') {
    return (
      <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary">
        {t.upToDate}
      </span>
    );
  }

  if (updateState !== 'update-available') {
    return null;
  }

  return (
    <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-medium bg-warning/10 text-warning">
      {t.updateAvailable(latestVersion)}
    </span>
  );
}

function ErrorHint({ message }) {
  useMessages(messages);
  const errorHint = workflowErrorHint(message);
  if (!errorHint) return null;
  return <p className="mb-2 font-sans text-sm font-normal text-foreground">{errorHint.hint}</p>;
}

function LockedState() {
  const t = useMessages(messages);
  return (
    <div className="p-12 text-center">
      <div className="inline-flex items-center justify-center p-4 bg-warning/5 rounded-full mb-4">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-8 h-8 text-warning">
          <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
        </svg>
      </div>
      <h3 className="text-lg font-medium text-foreground mb-2">{t.lockedTitle}</h3>
      <p className="text-muted max-w-md mx-auto">
        {t.lockedNoData}
      </p>
    </div>
  );
}

function LoadError({ title, error, onRetry, retrying }) {
  const t = useMessages(messages);
  return (
    <div className="p-6" role="alert">
      <div className="bg-danger/5 border border-danger/20 rounded-lg p-4">
        <h4 className="text-danger font-semibold mb-1">{title}</h4>
        <p className="text-danger text-sm mb-3">
          {error?.message || t.unreachable}
        </p>
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="px-3 py-1.5 text-sm rounded-lg border border-danger/30 text-danger hover:bg-danger/10 disabled:opacity-50"
        >
          {retrying ? t.loadingShort : t.retry}
        </button>
      </div>
    </div>
  );
}

function isNotFoundError(error) {
  if (!error) return false;
  if (error instanceof ApiError) return error.status === 404;
  if (typeof error === 'object' && error !== null && 'status' in error) {
    return error.status === 404;
  }
  if (error instanceof Error) {
    return error.message.includes('404');
  }
  return false;
}

function formatDowntime(seconds) {
  if (!seconds || seconds <= 0) return '0s';

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (secs || parts.length === 0) parts.push(`${secs}s`);

  return parts.join(' ');
}

function formatPercent(value) {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(numeric)) return '-';
  return `${numeric.toFixed(2)}%`;
}

const uptimeFields = [
  { key: 'last24Hours' },
  { key: 'last7Days' },
  { key: 'last30Days' },
  { key: 'last3Months' },
  { key: 'last6Months' },
  { key: 'last12Months' },
];

export default function InstanceDetailPage() {
  const t = useMessages(messages);
  const tMaintenance = useMessages(maintenanceMessages);
  const tWorkflows = useMessages(workflowMessages);
  const [activeTab, setActiveTab] = useState('overview');
  const [patternRange, setPatternRange] = useState('14d');
  const [workflowFilter, setWorkflowFilter] = useState('active'); // 'active', 'inactive', 'all'
  const [showArchived, setShowArchived] = useState(true);
  const [selectedWorkflows, setSelectedWorkflows] = useState([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const { id: instanceId } = useParams();
  const { isFeatureEnabled } = useLicense();
  const { write, diagnostics: companionAllowed } = usePermissions();
  const importEnabled = write && isFeatureEnabled(FEATURES.WORKFLOW_IMPORT);
  const backupsEnabled = isFeatureEnabled(FEATURES.BACKUP_SCHEDULED);
  const companionEnabled = companionAllowed && isFeatureEnabled(FEATURES.COMPANION_MANAGE);
  const diagnosticsEnabled = isFeatureEnabled(FEATURES.DIAGNOSTICS_REPORT);
  const servicesEnabled = isFeatureEnabled(FEATURES.SERVICES_CATALOG);
  // instances.incidents / instances.uptime: GET /api/premium/instances/{externalId}/incidents and /uptime (Premium backend).
  const incidentsEnabled = isFeatureEnabled(INSTANCES_INCIDENTS);
  const uptimeEnabled = isFeatureEnabled(INSTANCES_UPTIME);
  const snapshotsEnabled = companionAllowed && isFeatureEnabled(FEATURES.COMPANION_DIAG_SNAPSHOTS);
  const [openSnapshotId, setOpenSnapshotId] = useState(null);
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canEdit = !!user && write;
  const maintenance = useCurrentMaintenance()[instanceId];
  const fileInputRef = useRef(null);

  const { data: instance, isLoading: instanceLoading, error: instanceError } = useQuery({
    queryKey: ['instance', instanceId],
    queryFn: () => getInstance(instanceId),
  });

  const { data: lastBackupData } = useQuery({
    queryKey: ['instanceBackup', instanceId],
    queryFn: () => getInstanceLastBackup(instanceId),
    enabled: backupsEnabled && !!instanceId,
  });

  const { data: workflows, isLoading: workflowsLoading, error: workflowsError, refetch: refetchWorkflows, isFetching: workflowsFetching } = useQuery({
    queryKey: ['workflows', instanceId],
    queryFn: () => getInstanceWorkflows(instanceId),
    enabled: activeTab === 'workflows',
  });

  const { data: incidents, isLoading: incidentsLoading, error: incidentsError } = useQuery({
    queryKey: ['instanceIncidents', instanceId],
    queryFn: () => getInstanceIncidents(instanceId),
    enabled: incidentsEnabled && activeTab === 'incidents' && !!instanceId,
  });

  const { data: uptimeStats, isLoading: uptimeLoading, error: uptimeError } = useQuery({
    queryKey: ['instanceUptime', instanceId],
    queryFn: () => getInstanceUptimeStats(instanceId),
    enabled: uptimeEnabled && activeTab === 'uptime' && !!instanceId,
  });

  const archivedSupported = supportsArchived(workflows);
  const filteredWorkflows = filterWorkflows(workflows, workflowFilter, showArchived);

  const groupedWorkflows = useMemo(() => groupWorkflows(filteredWorkflows), [filteredWorkflows]);

  const sortedIncidents = useMemo(() => {
    if (!incidents) return [];
    return [...incidents].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  }, [incidents]);

  const toggleGroup = (groupKey) => {
    setCollapsedGroups(prev => ({
      ...prev,
      [groupKey]: !prev[groupKey]
    }));
  };

  const handleSelectAll = (checked) => {
    if (checked && filteredWorkflows) {
      setSelectedWorkflows(filteredWorkflows.map(wf => wf.id));
    } else {
      setSelectedWorkflows([]);
    }
  };

  const handleSelectWorkflow = (id) => {
    setSelectedWorkflows(prev => {
      if (prev.includes(id)) {
        return prev.filter(wfId => wfId !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const handleExportSelected = async () => {
    if (selectedWorkflows.length === 0) return;
    setIsExporting(true);
    try {
      const blob = await exportInstanceWorkflows(instanceId, selectedWorkflows);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `workflows-${instanceId}-selected.zip`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      setSelectedWorkflows([]);
    } catch (err) {
      console.error(err);
      const texts = messagesFor(messages);
      alert(err instanceof ApiError ? texts.exportFailedDetail(err.message) : texts.exportFailed);
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      await importWorkflow(instanceId, json);
      alert(messagesFor(messages).importSuccess);
      queryClient.invalidateQueries(['workflows', instanceId]);
    } catch (err) {
      console.error(err);
      alert(messagesFor(messages).importFailed(err.message));
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const { data: events, isLoading: eventsLoading, error: eventsError, refetch: refetchEvents, isFetching: eventsFetching } = useQuery({
    queryKey: ['events', instanceId],
    queryFn: () => getInstanceEvents(instanceId, { type: 'WORKFLOW_ERROR', limit: 50 }),
    enabled: activeTab === 'errors',
  });

  const { data: patterns, isLoading: patternsLoading, error: patternsError, refetch: refetchPatterns, isFetching: patternsFetching } = useQuery({
    queryKey: ['patterns', instanceId, patternRange],
    queryFn: () => getInstanceErrorPatterns(instanceId, patternRange),
    enabled: activeTab === 'patterns',
  });

  if (instanceLoading) {
    return (
      <div>
        <div className="mb-8">
          <Skeleton className="h-4 w-32 mb-4" />
          <div className="flex flex-wrap gap-3 justify-between items-start">
            <div>
              <Skeleton className="h-8 w-64 mb-2" />
              <Skeleton className="h-4 w-48" />
            </div>
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>
        <div className="border-b border-border mb-8">
          <div className="flex space-x-8">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10 w-24" />
            ))}
          </div>
        </div>
        <div className="bg-card rounded-xl border border-border p-8">
          <Skeleton className="h-6 w-48 mb-6" />
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i}>
                <Skeleton className="h-4 w-24 mb-2" />
                <Skeleton className="h-6 w-48" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!instance) {
    return (
      <div className="bg-danger/5 border border-danger/20 rounded-lg p-4">
        <h3 className="text-danger font-semibold">{t.notFound}</h3>
      </div>
    );
  }

  const instanceNotFound = isNotFoundError(instanceError);
  const premiumNotFound = (incidentsEnabled && isNotFoundError(incidentsError)) || (uptimeEnabled && isNotFoundError(uptimeError));

  if (instanceNotFound || premiumNotFound) {
    return (
      <div className="bg-danger/5 border border-danger/20 rounded-lg p-4">
        <h3 className="text-danger font-semibold">{t.notFound}</h3>
      </div>
    );
  }

  return (
    <div>
       {/* Header */}
      <PageHeader
        back={{ href: '/', label: t.allInstances }}
        eyebrow={t.eyebrow}
        title={
          <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-3">
            <span className="min-w-0 break-all">{instance.name}</span>
            <CompanionIndicator externalId={instanceId} />
          </span>
        }
        description={<span className="block min-w-0 break-all font-mono text-sm">{instance.baseUrl}</span>}
        actions={
          maintenance && instance.status !== 'locked' ? (
            <span title={maintenanceDetail(maintenance)} className="inline-flex items-center gap-2 rounded-full border border-warning/30 bg-warning/10 px-3 py-1.5 text-sm font-medium text-warning">
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {tMaintenance.badge}
            </span>
          ) : (
            <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium ${getStatusColor(instance.status)}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {getInstanceStatus(instance.status).label}
            </span>
          )
        }
      />

      {maintenance && instance.status !== 'locked' && (
        <p role="status" className="mb-4 text-sm text-warning">{maintenanceDetail(maintenance)}</p>
      )}

      {instance.status === 'locked' && (
        <div className="mb-6 bg-warning/5 border border-warning/20 rounded-xl p-4 flex items-center">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5 text-warning mr-3">
            <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
          </svg>
          <div>
            <p className="text-warning font-medium">{t.lockedTitle}</p>
            <p className="text-warning text-sm">
              {t.lockedText}
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <ScrollableTabBar label={t.detailsNav} activeKey={activeTab}>
          <button
            onClick={() => setActiveTab('overview')}
            aria-current={activeTab === 'overview' ? 'true' : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === 'overview'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-foreground hover:border-border'
            }`}
          >
            {t.tabOverview}
          </button>
          <button
            onClick={() => setActiveTab('workflows')}
            aria-current={activeTab === 'workflows' ? 'true' : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === 'workflows'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-foreground hover:border-border'
            }`}
          >
            {t.tabWorkflows}
          </button>
          <button
            onClick={() => setActiveTab('errors')}
            aria-current={activeTab === 'errors' ? 'true' : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === 'errors'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-foreground hover:border-border'
            }`}
          >
            {t.tabErrors}
          </button>
          <button
            onClick={() => setActiveTab('patterns')}
            aria-current={activeTab === 'patterns' ? 'true' : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === 'patterns'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-foreground hover:border-border'
            }`}
          >
            {t.tabPatterns}
          </button>
          <ServicesTab active={activeTab === 'services'} onClick={() => setActiveTab('services')} />
          {diagnosticsEnabled && (
            <button
              onClick={() => setActiveTab('diagnostics')}
              aria-current={activeTab === 'diagnostics' ? 'true' : undefined}
              className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                activeTab === 'diagnostics'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted hover:text-foreground hover:border-border'
              }`}
            >
              {t.tabDiagnostics}
            </button>
          )}
               {companionEnabled && <button
                 onClick={() => setActiveTab('companion')}
                 aria-current={activeTab === 'companion' ? 'true' : undefined}
                 className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                   activeTab === 'companion'
                     ? 'border-primary text-primary'
                     : 'border-transparent text-muted hover:text-foreground hover:border-border'
                 }`}
               >
                 {t.tabCompanion}
               </button>}
               {incidentsEnabled && <button
                 onClick={() => setActiveTab('incidents')}
                 aria-current={activeTab === 'incidents' ? 'true' : undefined}
                 className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                   activeTab === 'incidents'
                     ? 'border-primary text-primary'
                     : 'border-transparent text-muted hover:text-foreground hover:border-border'
                 }`}
               >
                 {t.tabIncidents}
               </button>}
               {uptimeEnabled && <button
                 onClick={() => setActiveTab('uptime')}
                 aria-current={activeTab === 'uptime' ? 'true' : undefined}
                 className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                   activeTab === 'uptime'
                     ? 'border-primary text-primary'
                     : 'border-transparent text-muted hover:text-foreground hover:border-border'
                 }`}
               >
                 {t.tabUptime}
               </button>}
      </ScrollableTabBar>

      {/* Content */}
      {activeTab === 'overview' && (
        <div className="bg-card rounded-xl border border-border p-8">
          <h3 className="text-lg font-semibold text-foreground mb-6">{t.basics}</h3>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <span className="font-mono text-xs text-muted uppercase tracking-wide">Version</span>
              <div className="flex flex-wrap items-center mt-1">
                <p className="text-foreground font-medium text-lg">{instance.version}</p>
                <VersionBadge
                  version={instance.version}
                  latestVersion={instance.latestVersion}
                />
              </div>
            </div>
            <div>
              <span className="font-mono text-xs text-muted uppercase tracking-wide">{t.columnStatus}</span>
              <div className="mt-1">
                <span className={`px-2.5 py-0.5 rounded-full text-sm font-medium border ${getStatusColor(instance.status)}`}>
                  {getInstanceStatus(instance.status).label}
                </span>
              </div>
            </div>
            <div>
              <span className="font-mono text-xs text-muted uppercase tracking-wide">URL</span>
              {isHttpUrl(instance.baseUrl) ? (
                <a
                  href={instance.baseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary font-medium text-lg mt-1 hover:underline block break-all"
                >
                  {instance.baseUrl}
                </a>
              ) : (
                <p className="text-foreground font-medium text-lg mt-1 break-all">{instance.baseUrl}</p>
              )}
            </div>
            <div>
              <span className="font-mono text-xs text-muted uppercase tracking-wide">{t.lastSeen}</span>
              <p className="text-foreground font-medium text-lg mt-1">{instance.lastSeenAt ? formatRelativeTime(instance.lastSeenAt) : t.neverSeen}</p>
              {instance.lastSeenAt && <p className="text-xs text-muted mt-0.5">{formatDate(instance.lastSeenAt)}</p>}
            </div>
            <div>
              <span className="font-mono text-xs text-muted uppercase tracking-wide">{t.createdAt}</span>
              <p className="text-foreground font-medium text-lg mt-1">{formatDate(instance.createdAt)}</p>
            </div>
            {backupsEnabled && (
              <div>
                <span className="font-mono text-xs text-muted uppercase tracking-wide">{t.lastBackup}</span>
                <p className="text-foreground font-medium text-lg mt-1">
                  {lastBackupData?.lastBackupAt ? (
                    formatDistance(new Date(lastBackupData.lastBackupAt))
                  ) : (
                    t.never
                  )}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'workflows' && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="p-4 border-b border-border flex flex-wrap gap-3 justify-between items-center bg-background/50">
            <div className="flex items-center space-x-3">
              <h3 className="text-lg font-medium text-foreground">{t.tabWorkflows}</h3>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".json"
                className="hidden"
              />
              {importEnabled && (
                <button
                  onClick={handleImportClick}
                  disabled={isImporting}
                  title={t.importWorkflow}
                  className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-soft transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isImporting ? (
                    <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                    </svg>
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              {selectedWorkflows.length > 0 && (
                <button
                  onClick={handleExportSelected}
                  disabled={isExporting}
                  className="bg-primary text-on-primary px-3 py-1.5 text-xs font-medium rounded-full hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed flex items-center transition-colors"
                >
                  {isExporting ? t.exporting : t.exportSelected(selectedWorkflows.length)}
                </button>
              )}
              <WorkflowCopyAction sourceInstanceId={instanceId} workflowIds={selectedWorkflows} />
              <div className="flex space-x-2">
                <button
                  onClick={() => setWorkflowFilter('active')}
                  title={tWorkflows.activeTooltip}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all ${
                    workflowFilter === 'active'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-soft text-muted hover:bg-soft'
                  }`}
                >
                  {t.filterActive}
                </button>
                <button
                  onClick={() => setWorkflowFilter('inactive')}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all ${
                    workflowFilter === 'inactive'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-soft text-muted hover:bg-soft'
                  }`}
                >
                  {t.filterInactive}
                </button>
                <button
                  onClick={() => setWorkflowFilter('all')}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all ${
                    workflowFilter === 'all'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-soft text-muted hover:bg-soft'
                  }`}
                >
                  {t.filterAll}
                </button>
                {archivedSupported && <ArchivedFilter showArchived={showArchived} onChange={setShowArchived} />}
              </div>
            </div>
          </div>

          {workflowsLoading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center space-x-4">
                  <Skeleton className="h-4 w-4" />
                  <div className="flex-1">
                    <Skeleton className="h-4 w-48 mb-1" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-6 w-16 rounded-full" />
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-32" />
                </div>
              ))}
            </div>
          ) : instance.status === 'locked' ? (
            <LockedState />
          ) : workflowsError ? (
            <LoadError title={t.workflowsFailed} error={workflowsError} onRetry={() => refetchWorkflows()} retrying={workflowsFetching} />
          ) : !filteredWorkflows || filteredWorkflows.length === 0 ? (
            <div className="p-12 text-center text-muted">{t.workflowsEmpty}</div>
          ) : (
            <WorkflowTable
              workflows={filteredWorkflows}
              groups={groupedWorkflows}
              baseUrl={instance.baseUrl}
              selectedIds={selectedWorkflows}
              onSelectAll={handleSelectAll}
              onSelect={handleSelectWorkflow}
              collapsedGroups={collapsedGroups}
              onToggleGroup={toggleGroup}
              showArchivedBadge={archivedSupported}
            />
          )}
          <WorkflowCopyHistory sourceInstanceId={instanceId} />
        </div>
      )}

      {activeTab === 'errors' && (
        <div className="bg-card rounded-xl border border-border overflow-x-auto">
          {eventsLoading ? (
            <div className="divide-y divide-border">
              {[1, 2, 3].map((i) => (
                <div key={i} className="p-6">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex-1">
                      <div className="flex items-center space-x-2 mb-1">
                        <Skeleton className="h-5 w-16 rounded" />
                        <Skeleton className="h-4 w-24" />
                      </div>
                      <Skeleton className="h-5 w-64 mt-2" />
                    </div>
                  </div>
                  <Skeleton className="h-16 w-full rounded mt-2" />
                </div>
              ))}
            </div>
          ) : instance.status === 'locked' ? (
            <LockedState />
          ) : eventsError ? (
            <LoadError title={t.errorsFailed} error={eventsError} onRetry={() => refetchEvents()} retrying={eventsFetching} />
          ) : !events || events.length === 0 ? (
            <div className="p-12 text-center text-muted">{t.errorsEmpty}</div>
          ) : (
            <div className="divide-y divide-border">
              {events.map((event) => (
                <div key={event.id} className="p-6 hover:bg-background transition-colors">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex-1">
                      <div className="flex items-center space-x-2 mb-1">
                        <span className={`px-2 py-0.5 text-xs font-medium rounded border ${getSeverityColor(event.severity)}`}>
                          {event.severity}
                        </span>
                        <span className="text-sm text-muted">{formatRelativeTime(event.occurredAt)}</span>
                      </div>
                      <h4 className="text-sm font-semibold text-foreground">
                        {event.payload?.workflowName && isHttpUrl(instance.baseUrl) ? (
                          <a
                            href={`${instance.baseUrl.replace(/\/$/, '')}/workflow/${event.payload.workflowId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-primary hover:underline"
                          >
                            {event.payload.workflowName}
                          </a>
                        ) : (
                          event.payload?.workflowName || t.unknownWorkflow
                        )}
                      </h4>
                    </div>
                  </div>
                  <ErrorHint message={event.payload?.errorMessage} />
                  <p className="text-sm text-muted mb-2 font-mono bg-background p-2 rounded border border-border">
                    {event.payload?.errorMessage || t.noErrorMessage}
                  </p>
                  {event.payload?.node && (
                    <p className="text-xs text-muted">
                      Node: <span className="font-medium text-muted">{event.payload.node}</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'patterns' && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="p-4 border-b border-border flex flex-wrap gap-3 justify-between items-center bg-background/50">
            <h3 className="text-lg font-medium text-foreground">{t.patternsTitle}</h3>
            <div className="flex space-x-2">
              {['1d', '14d', '1m', '6m', '12m'].map((range) => (
                <button
                  key={range}
                  onClick={() => setPatternRange(range)}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all ${
                    patternRange === range
                      ? 'bg-primary/10 text-primary'
                      : 'bg-soft text-muted hover:bg-soft'
                  }`}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>

          {patternsLoading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center space-x-4 py-2">
                  <div className="flex-1">
                    <Skeleton className="h-4 w-full mb-2" />
                    <Skeleton className="h-4 w-3/4" />
                  </div>
                  <Skeleton className="h-6 w-12 rounded-full" />
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-16 w-48 rounded" />
                </div>
              ))}
            </div>
          ) : instance.status === 'locked' ? (
            <LockedState />
          ) : patternsError ? (
            <LoadError title={t.patternsFailed} error={patternsError} onRetry={() => refetchPatterns()} retrying={patternsFetching} />
          ) : !patterns || patterns.length === 0 ? (
            <div className="p-12 text-center text-muted">{t.patternsEmpty}</div>
          ) : (
            <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-background">
                <tr>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">
                    {t.columnErrorMessage}
                  </th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">
                    {t.columnCount}
                  </th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">
                    {t.columnLastOccurred}
                  </th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">
                    {t.columnAffected}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-card divide-y divide-border">
                {patterns.map((pattern, idx) => (
                  <tr key={idx} className="hover:bg-background transition-colors">
                    <td className="px-6 py-4 text-sm text-foreground font-medium font-mono">
                      <ErrorHint message={pattern.errorMessage} />
                      {pattern.errorMessage}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-muted">
                      <span className="px-2.5 py-0.5 bg-danger/10 text-danger rounded-full text-xs font-semibold border border-danger/20">
                        {pattern.count}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-muted">
                      {formatRelativeTime(pattern.lastOccurred)}
                    </td>
                    <td className="px-6 py-4 text-sm text-muted">
                      <div className="flex flex-wrap gap-1">
                        {pattern.affectedWorkflows.slice(0, 3).map((wf, i) => (
                          <span key={i} className="px-2 py-0.5 bg-soft rounded text-xs border border-border">
                            {wf}
                          </span>
                        ))}
                        {pattern.affectedWorkflows.length > 3 && (
                          <span className="px-2 py-0.5 bg-soft rounded text-xs text-muted border border-border">
                            {t.moreWorkflows(pattern.affectedWorkflows.length - 3)}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}

      {incidentsEnabled && activeTab === 'incidents' && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="p-4 border-b border-border bg-background/50">
            <h3 className="text-lg font-medium text-foreground">{t.tabIncidents}</h3>
          </div>

          {incidentsLoading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="grid grid-cols-5 gap-4 items-center">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                  <Skeleton className="h-4 w-full" />
                </div>
              ))}
            </div>
          ) : instance.status === 'locked' ? (
            <LockedState />
          ) : incidentsError ? (
            <div className="p-6">
              <div className="bg-danger/5 border border-danger/20 rounded-lg p-4">
                <h4 className="text-danger font-semibold mb-1">{t.incidentsFailed}</h4>
                <p className="text-danger text-sm">{incidentsError.message || t.tryAgain}</p>
              </div>
            </div>
          ) : sortedIncidents.length === 0 ? (
            <div className="p-12 text-center text-muted">{t.incidentsEmpty}</div>
          ) : (
            <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-background">
                <tr>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnStart}</th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnEnd}</th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnDuration}</th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnStatus}</th>
                  <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnMessage}</th>
                  {snapshotsEnabled && (
                    <th className="px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide">{t.columnDiagnostics}</th>
                  )}
                </tr>
              </thead>
              <tbody className="bg-card divide-y divide-border">
                {sortedIncidents.map((incident) => {
                  const isOpen = !incident.resolved && !incident.resolvedAt;

                  return (
                    <tr key={incident.id} className="hover:bg-background transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-foreground">{formatDate(incident.startedAt)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-muted">
                        {incident.resolvedAt ? formatDate(incident.resolvedAt) : t.ongoing}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-muted">{formatDowntime(incident.downtimeSeconds)}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full border ${
                          isOpen
                            ? 'bg-warning/5 text-warning border-warning/20'
                            : 'bg-primary/5 text-primary border-primary/20'
                        }`}>
                          {isOpen ? t.incidentOpen : t.incidentResolved}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-muted">{incident.message || '-'}</td>
                      {snapshotsEnabled && (
                        <td className="px-6 py-4 whitespace-nowrap text-sm">
                          {incident.diagnosticSnapshotId ? (
                            <button
                              onClick={() => setOpenSnapshotId(incident.diagnosticSnapshotId)}
                              className="text-primary hover:underline"
                            >
                              {t.showSnapshot}
                            </button>
                          ) : (
                            <span className="text-muted">–</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}

       {uptimeEnabled && activeTab === 'uptime' && (
         <div className="bg-card rounded-xl border border-border overflow-hidden">
           <div className="p-4 border-b border-border bg-background/50">
             <h3 className="text-lg font-medium text-foreground">{t.tabUptime}</h3>
           </div>

           {uptimeLoading ? (
             <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
               {uptimeFields.map((field) => (
                 <div key={field.key} className="rounded-lg border border-border p-4">
                   <Skeleton className="h-4 w-28 mb-2" />
                   <Skeleton className="h-7 w-20" />
                 </div>
               ))}
             </div>
           ) : instance.status === 'locked' ? (
             <LockedState />
           ) : uptimeError ? (
             <div className="p-6">
               <div className="bg-danger/5 border border-danger/20 rounded-lg p-4">
                 <h4 className="text-danger font-semibold mb-1">{t.uptimeFailed}</h4>
                 <p className="text-danger text-sm">{uptimeError.message || t.tryAgain}</p>
               </div>
             </div>
           ) : !uptimeStats ? (
             <div className="p-12 text-center text-muted">{t.uptimeEmpty}</div>
           ) : (
             <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
               {uptimeFields.map((field) => (
                 <div key={field.key} className="rounded-xl border border-border p-4 bg-background">
                   <p className="font-mono text-[10px] uppercase tracking-wide text-muted sm:text-xs">{t[field.key]}</p>
                   <p className="mt-2 font-display text-3xl font-semibold text-foreground">{formatPercent(uptimeStats[field.key])}</p>
                 </div>
               ))}
             </div>
           )}
         </div>
       )}

       {activeTab === 'overview' && (
         <MaintenanceWindows externalId={instanceId} canEdit={canEdit} />
       )}

       {companionEnabled && activeTab === 'companion' && (
         <CompanionSection externalId={instanceId} />
       )}

       {servicesEnabled && activeTab === 'services' && (
         <ServicesSection instanceId={instanceId} baseUrl={instance.baseUrl} />
       )}

       {diagnosticsEnabled && activeTab === 'diagnostics' && (
         <DiagnosticsSection
           externalId={instanceId}
           baseUrl={instance.baseUrl}
           onOpenCompanionTab={companionEnabled ? () => setActiveTab('companion') : undefined}
         />
       )}

       {snapshotsEnabled && openSnapshotId !== null && (
         <DiagnosticSnapshotDialog
           externalId={instanceId}
           snapshotId={openSnapshotId}
           onClose={() => setOpenSnapshotId(null)}
         />
       )}
    </div>
  );
}

