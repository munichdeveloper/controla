import { Fragment } from 'react';
import { formatRelativeTime, isHttpUrl } from '@/lib/utils';

export interface WorkflowRow {
  id: string;
  name?: string;
  active?: boolean;
  /** Missing on older backends. */
  archived?: boolean;
  lastRunAt?: string | null;
  lastErrorAt?: string | null;
  /** false: executions could not be loaded, so lastRunAt/lastErrorAt are unknown. Missing means available. */
  runStatsAvailable?: boolean;
}

export const ACTIVE_TOOLTIP =
  'In n8n aktiviert: Trigger sind scharf. Sagt nichts darüber, ob der Workflow schon gelaufen ist.';
export const NEVER_RAN_TOOLTIP =
  'Keine gespeicherte Ausführung in n8n gefunden (n8n speichert je nach Einstellung nicht jede Ausführung).';
export const STATS_UNKNOWN_TOOLTIP = 'Die Ausführungen konnten nicht aus n8n geladen werden.';

export type WorkflowStatusFilter = 'active' | 'inactive' | 'all';

/** True when the backend reports `archived` at all (older backends omit it). */
export function supportsArchived(workflows: WorkflowRow[] | undefined | null): boolean {
  return !!workflows && workflows.some(wf => typeof wf.archived === 'boolean');
}

/** Applies the status filter and the "show archived" toggle (ignored without `archived` support). */
export function filterWorkflows(
  workflows: WorkflowRow[] | undefined | null,
  statusFilter: WorkflowStatusFilter,
  showArchived: boolean,
): WorkflowRow[] | undefined {
  if (!workflows) return undefined;
  const hideArchived = supportsArchived(workflows) && !showArchived;
  return workflows.filter(wf => {
    if (hideArchived && wf.archived) return false;
    if (statusFilter === 'active') return !!wf.active;
    if (statusFilter === 'inactive') return !wf.active;
    return true;
  });
}

export function groupWorkflows(workflows: WorkflowRow[] | undefined): Record<string, WorkflowRow[]> {
  if (!workflows) return {};
  const groups: Record<string, WorkflowRow[]> = {};
  workflows.forEach(wf => {
    const firstChar = wf.name ? wf.name.charAt(0).toUpperCase() : '#';
    const key = /^[A-Z]/.test(firstChar) ? firstChar : '#';
    (groups[key] ??= []).push(wf);
  });
  return Object.keys(groups).sort().reduce<Record<string, WorkflowRow[]>>((acc, key) => {
    acc[key] = groups[key];
    return acc;
  }, {});
}

export function ArchivedBadge() {
  return (
    <span className="ml-2 px-2 py-0.5 text-[10px] font-medium rounded-full border bg-soft text-muted border-border">
      Archiviert
    </span>
  );
}

export function ArchivedFilter({ showArchived, onChange }: { showArchived: boolean; onChange: (show: boolean) => void }) {
  return (
    <label className="flex items-center space-x-1.5 text-xs text-muted cursor-pointer">
      <input
        type="checkbox"
        className="rounded border-border text-primary focus:ring-primary/40"
        checked={showArchived}
        onChange={e => onChange(e.target.checked)}
      />
      <span>Archivierte anzeigen</span>
    </label>
  );
}

interface WorkflowTableProps {
  workflows: WorkflowRow[];
  groups: Record<string, WorkflowRow[]>;
  baseUrl: string;
  selectedIds: string[];
  onSelectAll: (checked: boolean) => void;
  onSelect: (id: string) => void;
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (key: string) => void;
  showArchivedBadge: boolean;
}

export function WorkflowTable({
  workflows, groups, baseUrl, selectedIds, onSelectAll, onSelect, collapsedGroups, onToggleGroup, showArchivedBadge,
}: WorkflowTableProps) {
  const th = 'px-4 xl:px-6 py-3 text-left font-mono text-[10px] font-normal text-muted uppercase tracking-wide';
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-border">
        <thead className="bg-background">
          <tr>
            <th className={`${th} w-10`}>
              <input
                type="checkbox"
                className="rounded border-border text-primary focus:ring-primary/40"
                checked={workflows.length > 0 && selectedIds.length === workflows.length}
                onChange={e => onSelectAll(e.target.checked)}
              />
            </th>
            <th className={th}>Name</th>
            <th className={th}>Status</th>
            <th className={th}>Letzter Lauf</th>
            <th className={th}>Letzter Fehler</th>
          </tr>
        </thead>
        <tbody className="bg-card divide-y divide-border">
          {Object.entries(groups).map(([groupKey, rows]) => (
            <Fragment key={groupKey}>
              <tr>
                <td colSpan={5} className="px-6 py-2 bg-background border-b border-border">
                  <button
                    onClick={() => onToggleGroup(groupKey)}
                    className="flex items-center text-left w-full focus:outline-none group"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className={`h-5 w-5 mr-2 text-muted group-hover:text-muted transition-transform duration-200 ${
                        collapsedGroups[groupKey] ? '' : 'rotate-90'
                      }`}
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span className="text-sm font-semibold text-muted">
                      {groupKey === '#' ? 'Sonstige' : groupKey}
                    </span>
                    <span className="ml-2 text-xs text-muted bg-card px-2 py-0.5 rounded-full border border-border">
                      {rows.length}
                    </span>
                  </button>
                </td>
              </tr>
              {!collapsedGroups[groupKey] && rows.map(workflow => {
                const archived = showArchivedBadge && workflow.archived === true;
                return (
                  <tr key={workflow.id} className="hover:bg-background transition-colors">
                    <td className="px-4 xl:px-6 py-4 whitespace-nowrap">
                      <input
                        type="checkbox"
                        className="rounded border-border text-primary focus:ring-primary/40"
                        checked={selectedIds.includes(workflow.id)}
                        onChange={() => onSelect(workflow.id)}
                      />
                    </td>
                    <td className="px-4 xl:px-6 py-4 min-w-0">
                      <div className="text-sm font-medium text-foreground">
                        {isHttpUrl(baseUrl) ? (
                          <a
                            href={`${baseUrl.replace(/\/$/, '')}/workflow/${workflow.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={archived ? 'text-muted hover:underline' : 'text-primary hover:underline'}
                          >
                            {workflow.name}
                          </a>
                        ) : (
                          <span className={archived ? 'text-muted' : 'text-foreground'}>{workflow.name}</span>
                        )}
                        {archived && <ArchivedBadge />}
                      </div>
                      <div className="text-xs text-muted font-mono mt-0.5 break-all">{workflow.id}</div>
                    </td>
                    <td className="px-4 xl:px-6 py-4 whitespace-nowrap">
                      <span title={workflow.active ? ACTIVE_TOOLTIP : undefined} className={`px-2.5 py-0.5 text-xs font-medium rounded-full border ${
                        workflow.active
                          ? 'bg-primary/5 text-primary border-primary/20'
                          : 'bg-background text-muted border-border'
                      }`}>
                        {workflow.active ? 'Aktiv' : 'Inaktiv'}
                      </span>
                    </td>
                    <td className="px-4 xl:px-6 py-4 text-sm text-muted">
                      {workflow.lastRunAt ? formatRelativeTime(workflow.lastRunAt) : workflow.runStatsAvailable === false ? (
                        <span title={STATS_UNKNOWN_TOOLTIP}>unbekannt</span>
                      ) : (
                        <span title={NEVER_RAN_TOOLTIP}>Nie</span>
                      )}
                    </td>
                    <td className="px-4 xl:px-6 py-4 text-sm text-muted">
                      {workflow.lastErrorAt ? formatRelativeTime(workflow.lastErrorAt) : workflow.runStatsAvailable === false ? (
                        <span title={STATS_UNKNOWN_TOOLTIP}>unbekannt</span>
                      ) : (
                        'Kein Fehler'
                      )}
                    </td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
