import type {
  WorkflowCopyCredentialOverride, WorkflowCopyOverrides, WorkflowCopyPlan, WorkflowCopyPlanCredential, WorkflowCopyPlanWorkflow,
} from '@/lib/types';

/** Actions the user chose, keyed by sourceId. Only choices that differ from the proposal are kept. */
export interface CopySelection {
  workflows: Record<string, string>;
  credentials: Record<string, Omit<WorkflowCopyCredentialOverride, 'sourceId'>>;
}

export const NO_SELECTION: CopySelection = { workflows: {}, credentials: {} };

export interface CopyPlanState {
  /** Last successful dry run and the choices it was calculated with. */
  result: { plan: WorkflowCopyPlan; selection: CopySelection } | null;
  /** Dry run without choices: the backend's proposal. */
  proposal: WorkflowCopyPlan | null;
  /** Current choices of the dropdowns. */
  selection: CopySelection;
}

export const INITIAL_COPY_PLAN: CopyPlanState = { result: null, proposal: null, selection: NO_SELECTION };

export type CopyPlanEvent =
  | { type: 'reset' }
  | { type: 'planned'; plan: WorkflowCopyPlan; selection: CopySelection }
  | { type: 'workflow'; sourceId: string; action: string }
  | { type: 'credential'; sourceId: string; action: string; targetId?: string };

function isEmpty(selection: CopySelection) {
  return Object.keys(selection.workflows).length === 0 && Object.keys(selection.credentials).length === 0;
}

/** Wire format of the choices; undefined without choices, so the request stays as before. */
export function toOverrides(selection: CopySelection): WorkflowCopyOverrides | undefined {
  if (isEmpty(selection)) return undefined;
  const sorted = <T>(record: Record<string, T>) => Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
  return {
    workflows: sorted(selection.workflows).map(([sourceId, action]) => ({ sourceId, action })),
    credentials: sorted(selection.credentials).map(([sourceId, choice]) => ({ sourceId, ...choice })),
  };
}

/** True when the dropdowns differ from what the shown dry run was calculated with. */
export function isOutdated(state: CopyPlanState): boolean {
  return state.result !== null
    && JSON.stringify(toOverrides(state.selection)) !== JSON.stringify(toOverrides(state.result.selection));
}

/** "Vorhandene zuordnen" without a chosen target cannot be sent. */
export function isIncomplete(selection: CopySelection): boolean {
  return Object.values(selection.credentials).some(choice => choice.action === 'MAP' && !choice.targetId);
}

/** Row values the dropdowns show: the choice, else the proposal if the dry run still carries a withdrawn choice. */
export function shownWorkflowAction(state: CopyPlanState, workflow: WorkflowCopyPlanWorkflow): string {
  const id = workflow.sourceId;
  const withdrawn = state.result?.selection.workflows[id] !== undefined
    ? state.proposal?.workflows.find(row => row.sourceId === id) : undefined;
  return state.selection.workflows[id] ?? withdrawn?.action ?? workflow.action;
}

export function shownCredential(state: CopyPlanState, credential: WorkflowCopyPlanCredential) {
  const id = credential.sourceId;
  const withdrawn = state.result?.selection.credentials[id] !== undefined
    ? state.proposal?.credentials.find(row => row.sourceId === id) : undefined;
  const source = state.selection.credentials[id] ?? withdrawn ?? credential;
  return { action: source.action, targetId: source.targetId ?? undefined };
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/** Drops choices for rows the new dry run no longer lists; the backend would reject them. */
function prune(selection: CopySelection, plan: WorkflowCopyPlan): CopySelection {
  const keep = <T>(record: Record<string, T>, rows: { sourceId: string }[]) =>
    Object.fromEntries(Object.entries(record).filter(([id]) => rows.some(row => row.sourceId === id)));
  return { workflows: keep(selection.workflows, plan.workflows), credentials: keep(selection.credentials, plan.credentials) };
}

export function copyPlanReducer(state: CopyPlanState, event: CopyPlanEvent): CopyPlanState {
  switch (event.type) {
    case 'reset':
      return INITIAL_COPY_PLAN;
    case 'planned': {
      const selection = prune(event.selection, event.plan);
      return {
        result: { plan: event.plan, selection },
        proposal: isEmpty(event.selection) ? event.plan : state.proposal,
        selection,
      };
    }
    case 'workflow': {
      const { sourceId, action } = event;
      const proposed = state.proposal?.workflows.find(row => row.sourceId === sourceId);
      const workflows = proposed?.action === action
        ? without(state.selection.workflows, sourceId)
        : { ...state.selection.workflows, [sourceId]: action };
      return { ...state, selection: { ...state.selection, workflows } };
    }
    case 'credential': {
      const { sourceId, action } = event;
      const proposed = state.proposal?.credentials.find(row => row.sourceId === sourceId);
      let targetId: string | undefined;
      if (action === 'MAP') {
        const candidates = state.result?.plan.credentials.find(row => row.sourceId === sourceId)?.mapCandidates ?? [];
        targetId = event.targetId !== undefined ? event.targetId || undefined
          : candidates.find(candidate => candidate.id === proposed?.targetId)?.id;
      }
      const isProposal = proposed?.action === action && (action !== 'MAP' || (proposed.targetId ?? undefined) === targetId);
      const credentials = isProposal
        ? without(state.selection.credentials, sourceId)
        : { ...state.selection.credentials, [sourceId]: targetId ? { action, targetId } : { action } };
      return { ...state, selection: { ...state.selection, credentials } };
    }
  }
}
