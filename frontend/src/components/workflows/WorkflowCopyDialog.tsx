'use client';

import { messagesFor, useLocale, useMessages } from '@/lib/i18n';
import { workflowCopy } from '@/lib/i18n/messages/workflowCopy';
import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, getInstances, planWorkflowCopy, preflightWorkflowCopy } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { usePermissions } from '@/lib/auth/permissions';
import { FEATURES } from '@/lib/license/features';
import { WorkflowCopyRunView, createCopyStarter, workflowCopyStartOptions } from './WorkflowCopyReport';
import {
  INITIAL_COPY_PLAN, NO_SELECTION, copyPlanReducer, isIncomplete, isOutdated, shownCredential, shownWorkflowAction, toOverrides,
} from './workflowCopyOverrides';
import type { CopyPlanEvent, CopyPlanState, CopySelection } from './workflowCopyOverrides';
import type {
  InstanceSummary, WorkflowCopyPlanPackage, WorkflowCopyCheck, WorkflowCopyCheckStatus, WorkflowCopyPlan, WorkflowCopyPreflight, WorkflowCopyStart,
} from '@/lib/types';

/** Possible copy targets: every instance of the tenant except the source and archived ones. */
export function copyTargets(instances: InstanceSummary[], sourceInstanceId: string): InstanceSummary[] {
  return instances.filter(instance => instance.id !== sourceInstanceId && !instance.archivedAt);
}

const CHECK_STATUS: Record<WorkflowCopyCheckStatus, { icon: string; className: string }> = {
  OK: { icon: '✓', className: 'text-primary' },
  WARN: { icon: '⚠', className: 'text-warning' },
  BLOCK: { icon: '✕', className: 'text-danger' },
};

/** Known backend codes get a label in the chosen language; unknown codes are shown as delivered. */
function label(code: string) {
  return messagesFor(workflowCopy).code(code);
}

function errorMessage(error: Error) {
  const t = messagesFor(workflowCopy);
  if (error instanceof ApiError) {
    if (error.code === 'RUN_IN_PROGRESS') {
      return error.message && error.message !== error.code
        ? error.message : t.runInProgress;
    }
    if (error.status >= 500) return t.serverError;
    if (error.code || error.status === 409 || error.status === 422) return error.message;
  }
  return t.requestFailed;
}

/** Preflight result carried by a 409 PREFLIGHT_BLOCKED response, if any. */
function blockedPreflight(error: Error): WorkflowCopyPreflight | null {
  if (!(error instanceof ApiError) || error.code !== 'PREFLIGHT_BLOCKED') return null;
  const body = error.details as { preflight?: WorkflowCopyPreflight; checks?: unknown } | undefined;
  const candidate = body?.preflight ?? (Array.isArray(body?.checks) ? body as unknown as WorkflowCopyPreflight : null);
  return candidate && Array.isArray(candidate.checks) ? candidate : null;
}

export function WorkflowCopyError({ error }: { error: Error }) {
  useLocale();
  const blocked = blockedPreflight(error);
  return (
    <div role="alert" className="mt-4 text-sm text-danger">
      <p>{errorMessage(error)}</p>
      {blocked && <PreflightChecks preflight={blocked} />}
    </div>
  );
}

export function TargetList({ instances, selectedId, disabled, onSelect }: {
  instances: InstanceSummary[];
  selectedId: string | null;
  disabled?: boolean;
  onSelect: (id: string) => void;
}) {
  const name = useId();
  const t = useMessages(workflowCopy);
  if (instances.length === 0) {
    return <p className="text-sm text-muted">{t.noTargets}</p>;
  }
  return (
    <ul className="space-y-2">
      {instances.map(instance => (
        <li key={instance.id}>
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-2 text-sm">
            <input type="radio" name={name} value={instance.id} checked={selectedId === instance.id} disabled={disabled}
              onChange={() => onSelect(instance.id)} />
            <span className="font-medium">{instance.name}</span>
            <span className="text-xs text-muted">n8n {instance.version || t.unknownVersion}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

const STATUS_ORDER: Record<WorkflowCopyCheckStatus, number> = { BLOCK: 0, WARN: 1, OK: 2 };

/** Groups checks by scope (source, target, comparison). Within a group: BLOCK, then WARN, then OK; order otherwise kept. */
export function groupPreflightChecks(checks: WorkflowCopyCheck[]) {
  const byStatus = (a: WorkflowCopyCheck, b: WorkflowCopyCheck) =>
    (STATUS_ORDER[a.status] ?? STATUS_ORDER.WARN) - (STATUS_ORDER[b.status] ?? STATUS_ORDER.WARN);
  const sorted = (scope: WorkflowCopyCheck['scope']) =>
    checks.filter(check => (check.scope ?? 'BOTH') === scope).sort(byStatus);
  return { source: sorted('SOURCE'), target: sorted('TARGET'), both: sorted('BOTH') };
}

function CheckList({ checks }: { checks: WorkflowCopyCheck[] }) {
  const t = useMessages(workflowCopy);
  return (
    <ul className="space-y-1">
      {checks.map(check => {
        const status = CHECK_STATUS[check.status] ?? CHECK_STATUS.WARN;
        return (
          <li key={check.key} className="flex items-start gap-2">
            <span role="img" aria-label={t.checkStatus(check.status)} className={`font-bold ${status.className}`}>{status.icon}</span>
            <span>{check.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Version as shown in the preflight header; missing or unparsable versions read as unknown. */
function versionText(version: string | null | undefined) {
  return version && version !== 'unknown' ? version : messagesFor(workflowCopy).unknownVersion;
}

export function PreflightChecks({ preflight }: { preflight: WorkflowCopyPreflight }) {
  const t = useMessages(workflowCopy);
  const header = (
    <p className="text-xs text-muted">
      {preflight.source.name} (n8n {versionText(preflight.source.version)}) → {preflight.target.name} (n8n {versionText(preflight.target.version)})
      {typeof preflight.target.workflowCount === 'number' && t.workflowsOnTarget(preflight.target.workflowCount)}
    </p>
  );
  // Without any scope (older backend) the checks stay one plain list.
  if (!preflight.checks.some(check => check.scope)) {
    return (
      <div className="space-y-2 text-sm text-foreground">
        {header}
        <CheckList checks={preflight.checks} />
      </div>
    );
  }
  const groups = groupPreflightChecks(preflight.checks);
  const section = (key: string, title: string, checks: WorkflowCopyCheck[]) => checks.length > 0 && (
    <section key={key} className="space-y-1">
      <h4 className="text-xs font-semibold text-muted">{title}</h4>
      <CheckList checks={checks} />
    </section>
  );
  // Source left, target right (stacked on narrow screens); the comparison of both spans the full width below.
  return (
    <div className="space-y-3 text-sm text-foreground">
      {header}
      <div className="grid gap-3 sm:grid-cols-2">
        {section('source', t.source(preflight.source.name), groups.source)}
        {section('target', t.target(preflight.target.name), groups.target)}
      </div>
      {section('both', t.comparison, groups.both)}
    </div>
  );
}

/** Preflight result, the dependency switch and the gate to the dry run. */
export function PreflightStep({ preflight, includeDependencies, pending, onIncludeDependencies, onPlan }: {
  preflight: WorkflowCopyPreflight;
  includeDependencies: boolean;
  pending: boolean;
  onIncludeDependencies: (value: boolean) => void;
  onPlan: () => void;
}) {
  const t = useMessages(workflowCopy);
  return (
    <div className="space-y-4">
      <PreflightChecks preflight={preflight} />
      {!preflight.ok && (
        <p role="alert" className="text-sm text-danger">{t.preflightFailed}</p>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={includeDependencies} disabled={pending}
          onChange={event => onIncludeDependencies(event.target.checked)} />
        {t.includeDependencies}
      </label>
      <button type="button" disabled={!preflight.ok || pending} onClick={onPlan}
        className="rounded-lg bg-primary px-4 py-2 text-sm text-on-primary disabled:opacity-50">
        {pending ? t.dryRunRunning : t.startDryRun}
      </button>
    </div>
  );
}

/** Starts the copy. Locked while the preflight reports ok: false. */
export function CopyButton({ ok, pending, onCopy }: { ok: boolean; pending: boolean; onCopy: () => void }) {
  const t = useMessages(workflowCopy);
  return (
    <button type="button" disabled={!ok || pending} onClick={onCopy}
      className="rounded-lg bg-primary px-4 py-2 text-sm text-on-primary disabled:opacity-50">
      {pending ? t.copying : t.copy}
    </button>
  );
}

const MAX_LISTED_WORKFLOWS = 3;

/** "Used by" cell: the first three workflow names, then the number of others; the full list is in the title. */
export function UsedBy({ workflows }: { workflows?: WorkflowCopyPlanPackage['workflows'] }) {
  const t = useMessages(workflowCopy);
  if (!workflows || workflows.length === 0) return null;
  const names = workflows.map(workflow => workflow.name);
  const shown = names.slice(0, MAX_LISTED_WORKFLOWS).join(', ');
  const rest = names.length - MAX_LISTED_WORKFLOWS;
  return <span title={names.join(', ')}>{rest > 0 ? t.andMore(shown, rest) : shown}</span>;
}

/** Notice above "Kopieren" when packages are NOT_ALLOWED on the target: names the affected workflows, split by their plan action. */
export function NotAllowedNotice({ plan }: { plan: WorkflowCopyPlan }) {
  const t = useMessages(workflowCopy);
  const blocked = (plan.communityPackages ?? []).filter(pkg => pkg.action === 'NOT_ALLOWED');
  if (blocked.length === 0) return null;
  const actionBySourceId = new Map(plan.workflows.map(workflow => [workflow.sourceId, workflow.action]));
  const affected = new Map<string, string>();
  blocked.forEach(pkg => (pkg.workflows ?? []).forEach(workflow => affected.set(workflow.sourceId, workflow.name)));
  const skipped: string[] = [];
  const copied: string[] = [];
  affected.forEach((name, sourceId) => (actionBySourceId.get(sourceId) === 'SKIP' ? skipped : copied).push(name));
  const sentences = [
    skipped.length > 0 ? t.skippedWorkflows(skipped.join(', ')) : '',
    copied.length > 0 ? t.copiedWorkflows(copied.join(', ')) : '',
  ].filter(Boolean);
  return (
    <p role="alert" className="mb-2 text-sm text-warning">
      {t.notAllowed(blocked.map(pkg => pkg.name).join(', '))}
      {sentences.map(sentence => <span key={sentence}> {sentence}</span>)}
    </p>
  );
}

function ActionSelect({ label: ariaLabel, value, options, disabled, onChange }: {
  label: string;
  value: string;
  options: { value: string; text: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
      className="block rounded-lg border border-border bg-card p-1 text-sm text-foreground disabled:opacity-50">
      {options.map(option => <option key={option.value} value={option.value}>{option.text}</option>)}
    </select>
  );
}

/** Options for the allowed actions; a current value outside of them stays visible. */
function actionOptions(allowed: string[], current: string, text: (value: string) => string) {
  return (allowed.includes(current) ? allowed : [current, ...allowed])
    .map(value => ({ value, text: text(value) }));
}

/** Makes the action columns of the dry run editable. */
export interface PlanEditing {
  state: CopyPlanState;
  disabled: boolean;
  onChange: (event: CopyPlanEvent) => void;
}

function hasChoice(actions: string[] | undefined): actions is string[] {
  return (actions?.length ?? 0) > 1;
}

function workflowActionCell(workflow: WorkflowCopyPlan['workflows'][number], editing?: PlanEditing) {
  if (!editing || !hasChoice(workflow.allowedActions)) return label(workflow.action);
  const value = shownWorkflowAction(editing.state, workflow);
  return (
    <ActionSelect label={messagesFor(workflowCopy).actionFor(workflow.name)} value={value} disabled={editing.disabled}
      options={actionOptions(workflow.allowedActions, value, messagesFor(workflowCopy).workflowOption)}
      onChange={action => editing.onChange({ type: 'workflow', sourceId: workflow.sourceId, action })} />
  );
}

function credentialActionCell(credential: WorkflowCopyPlan['credentials'][number], editing?: PlanEditing) {
  const allowed = credential.allowedActions;
  if (!editing || !allowed) return label(credential.action);
  const { action, targetId } = shownCredential(editing.state, credential);
  const candidates = credential.mapCandidates ?? [];
  const chooseTarget = action === 'MAP' && candidates.length > 0 && (hasChoice(allowed) || candidates.length > 1);
  if (!hasChoice(allowed) && !chooseTarget) return label(credential.action);
  const change = (next: string, nextTarget?: string) =>
    editing.onChange({ type: 'credential', sourceId: credential.sourceId, action: next, targetId: nextTarget });
  return (
    <div className="space-y-1">
      {hasChoice(allowed) ? (
        <ActionSelect label={messagesFor(workflowCopy).actionFor(credential.name)} value={action} disabled={editing.disabled}
          options={actionOptions(allowed, action, messagesFor(workflowCopy).credentialOption)} onChange={next => change(next)} />
      ) : label(action)}
      {chooseTarget && (
        <ActionSelect label={messagesFor(workflowCopy).mappingFor(credential.name)} value={targetId ?? ''} disabled={editing.disabled}
          options={[{ value: '', text: messagesFor(workflowCopy).choose }, ...candidates.map(candidate => ({ value: candidate.id, text: candidate.name }))]}
          onChange={next => change('MAP', next)} />
      )}
    </div>
  );
}

/** Name cell, with a marker for rows the user changed. */
function changedMarker(changed: boolean) {
  return changed && <span data-changed="true" className="ml-2 rounded bg-warning/10 px-1 text-xs font-medium text-warning">{messagesFor(workflowCopy).changed}</span>;
}

function PlanSection({ title, empty, headers, rows, changed }: {
  title: string; empty: string; headers: string[]; rows: ReactNode[][]; changed?: boolean[];
}) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-muted">
                {headers.map(header => <th key={header} scope="col" className="p-2 font-medium">{header}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((cells, index) => (
                <tr key={index} className={changed?.[index] ? 'align-top bg-warning/10' : 'align-top'}>
                  {cells.map((cell, cellIndex) => <td key={cellIndex} className="p-2">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Dry-run result. Optional lists the backend does not deliver yet are omitted. */
export function PlanView({ plan, editing }: { plan: WorkflowCopyPlan; editing?: PlanEditing }) {
  const t = useMessages(workflowCopy);
  const { communityPackages, tags, folders } = plan;
  const selection: CopySelection = editing?.state.selection ?? NO_SELECTION;
  const workflowChanged = plan.workflows.map(workflow => selection.workflows[workflow.sourceId] !== undefined);
  const credentialChanged = plan.credentials.map(credential => selection.credentials[credential.sourceId] !== undefined);
  return (
    <div className="space-y-5">
      <PlanSection title="Workflows" empty={t.noWorkflows} headers={[t.name, t.reason, t.action]}
        changed={workflowChanged}
        rows={plan.workflows.map((workflow, index) => [
          <>
            <span className="font-medium">{workflow.name}</span>
            {changedMarker(workflowChanged[index])}
            {workflow.note && <span className="block text-xs text-muted">{workflow.note}</span>}
          </>,
          label(workflow.reason),
          workflowActionCell(workflow, editing),
        ])} />
      <PlanSection title={t.credentials} empty={t.noCredentials} headers={[t.name, t.type, t.action]}
        changed={credentialChanged}
        rows={plan.credentials.map((credential, index) => [
          <>{credential.name}{changedMarker(credentialChanged[index])}</>,
          credential.type,
          credentialActionCell(credential, editing),
        ])} />
      {communityPackages && (
        <PlanSection title={t.packages} empty={t.noPackages} headers={[t.package, t.sourceVersion, t.targetVersion, t.action, t.usedBy]}
          rows={communityPackages.map(pkg => [
            pkg.name, pkg.sourceVersion, pkg.targetVersion ?? '–',
            pkg.action === 'NOT_ALLOWED'
              ? <span className="font-medium text-warning"><span role="img" aria-label={t.warning}>⚠</span> {label(pkg.action)}</span>
              : label(pkg.action),
            <UsedBy key="used-by" workflows={pkg.workflows} />,
          ])} />
      )}
      {tags && (
        <PlanSection title="Tags" empty={t.noTags} headers={[t.name, t.action]}
          rows={tags.map(tag => [tag.name, label(tag.action)])} />
      )}
      {folders && (
        <PlanSection title={t.folders} empty={t.noFolders} headers={[t.path, t.action]}
          rows={folders.map(folder => [folder.path, label(folder.action)])} />
      )}
      <section>
        <h3 className="mb-1 text-sm font-semibold">{t.warnings}</h3>
        {plan.warnings.length === 0 ? <p className="text-sm text-muted">{t.noWarnings}</p> : (
          <ul className="space-y-1 text-sm">
            {plan.warnings.map((warning, index) => (
              <li key={index} className="flex items-start gap-2">
                <span role="img" aria-label={t.warning} className="font-bold text-warning">⚠</span>
                <span>{warning.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Premium dialog (feature key workflow.copy): choose a target, run the preflight, view the dry run, copy and follow the run. */
export function WorkflowCopyDialog({ sourceInstanceId, workflowIds, onClose }: {
  sourceInstanceId: string;
  workflowIds: string[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const t = useMessages(workflowCopy);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [includeDependencies, setIncludeDependencies] = useState(true);

  const instances = useQuery({ queryKey: ['workflowCopyTargets'], queryFn: () => getInstances() });
  const preflight = useQuery({
    queryKey: ['workflowCopyPreflight', sourceInstanceId, targetId],
    queryFn: () => preflightWorkflowCopy(sourceInstanceId, targetId as string),
    enabled: targetId !== null,
    retry: false,
    gcTime: 0,
  });
  const [planState, dispatch] = useReducer(copyPlanReducer, INITIAL_COPY_PLAN);
  const request = (selection: CopySelection) => {
    const overrides = toOverrides(selection);
    return {
      sourceInstanceId, targetInstanceId: targetId as string, workflowIds, includeDependencies,
      ...(overrides && { overrides }),
    };
  };
  const plan = useMutation({
    mutationFn: (selection: CopySelection) => planWorkflowCopy(request(selection)),
    onSuccess: (data, selection) => {
      dispatch({ type: 'planned', plan: data, selection });
      copy.reset();
    },
  });
  const result = planState.result;
  const outdated = isOutdated(planState);
  // One starter per dry-run result: its Idempotency-Key is created once and reused on every further click.
  const starter = useMemo(() => result && targetId !== null ? createCopyStarter(request(result.selection)) : null,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [result]);
  const queryClient = useQueryClient();
  const copy = useMutation(workflowCopyStartOptions(queryClient, sourceInstanceId,
    starter as () => Promise<WorkflowCopyStart>));

  useEffect(() => { dialog.current?.showModal(); }, []);

  const targets = copyTargets(instances.data ?? [], sourceInstanceId);
  const discardPlan = () => { dispatch({ type: 'reset' }); plan.reset(); copy.reset(); };

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-modal="true"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/50">
      <h2 id={`${id}-title`} className="mb-2 text-xl font-semibold">{t.dialogTitle}</h2>
      <p className="mb-4 text-sm text-muted">
        {t.intro(workflowIds.length)}
      </p>

      <h3 className="mb-2 text-sm font-semibold">{t.stepTarget}</h3>
      {instances.isLoading && <p role="status" className="text-sm text-muted">{t.loadingInstances}</p>}
      {instances.error && <WorkflowCopyError error={instances.error} />}
      {instances.data && (
        <TargetList instances={targets} selectedId={targetId} disabled={plan.isPending}
          onSelect={selected => { setTargetId(selected); discardPlan(); }} />
      )}

      {targetId !== null && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">{t.stepPreflight}</h3>
          {preflight.isLoading && <p role="status" className="text-sm text-muted">{t.preflightRunning}</p>}
          {preflight.error && <WorkflowCopyError error={preflight.error} />}
          {preflight.data && (
            <PreflightStep preflight={preflight.data} includeDependencies={includeDependencies} pending={plan.isPending}
              onIncludeDependencies={value => { setIncludeDependencies(value); discardPlan(); }}
              onPlan={() => { discardPlan(); plan.mutate(NO_SELECTION); }} />
          )}
        </div>
      )}

      {plan.error && !result && <WorkflowCopyError error={plan.error} />}
      {result && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">{t.stepDryRun}</h3>
          <PlanView plan={result.plan} editing={{
            state: planState,
            disabled: plan.isPending || copy.isPending,
            // A change also discards the error of an earlier recalculation.
            onChange: event => { dispatch(event); plan.reset(); },
          }} />
          {outdated && (
            <button type="button" disabled={plan.isPending || isIncomplete(planState.selection)}
              onClick={() => plan.mutate(planState.selection)}
              className="mt-3 rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50">
              {plan.isPending ? t.calculating : t.recalculate}
            </button>
          )}
          {isIncomplete(planState.selection) && (
            <p className="mt-1 text-xs text-muted">{t.chooseMapping}</p>
          )}
          {plan.error && <WorkflowCopyError error={plan.error} />}
        </div>
      )}

      {result && preflight.data && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">{t.stepCopy}</h3>
          <NotAllowedNotice plan={result.plan} />
          {outdated && (
            <p role="status" className="mb-2 text-sm text-warning">
              {t.outdated}
            </p>
          )}
          <CopyButton ok={preflight.data.ok && !outdated} pending={copy.isPending} onCopy={() => copy.mutate()} />
          {copy.error && <WorkflowCopyError error={copy.error} />}
          {copy.data && (
            <div className="mt-4">
              <WorkflowCopyRunView runId={copy.data.id}
                targetBaseUrl={targets.find(target => target.id === targetId)?.baseUrl} />
            </div>
          )}
        </div>
      )}

      <div className="mt-6 flex justify-end">
        <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2">{t.close}</button>
      </div>
    </dialog>
  );
}

/** Toolbar button for the workflow tab. Renders nothing, and loads nothing, without workflow.copy or a selection. */
export function WorkflowCopyAction({ sourceInstanceId, workflowIds }: { sourceInstanceId: string; workflowIds: string[] }) {
  const t = useMessages(workflowCopy);
  const { isFeatureEnabled } = useLicense();
  const [open, setOpen] = useState(false);
  const { write } = usePermissions();
  if (!write || !isFeatureEnabled(FEATURES.WORKFLOW_COPY) || workflowIds.length === 0) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="bg-primary text-on-primary px-3 py-1.5 text-xs font-medium rounded-full hover:bg-primary-hover flex items-center transition-colors">
        {t.openDialog(workflowIds.length)}
      </button>
      {open && <WorkflowCopyDialog sourceInstanceId={sourceInstanceId} workflowIds={workflowIds} onClose={() => setOpen(false)} />}
    </>
  );
}
