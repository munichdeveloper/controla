/**
 * Steps of the setup wizard (/setup). Pure functions: a new step only needs an
 * entry in SETUP_STEPS and a component in components/setup.
 */
import { FEATURES } from '@/lib/license/features';

export type SetupStepId = 'instance' | 'privacy' | 'alerts' | 'done';

export interface SetupContext {
  isFeatureEnabled: (key: string) => boolean;
  /** At least one instance that is not archived. */
  hasInstance: boolean;
  /** Workflow-error consent is undecided (or could not be loaded) and the step is still part of this run. */
  errorConsentOpen: boolean;
}

interface SetupStep {
  id: SetupStepId;
  isVisible: (context: SetupContext) => boolean;
}

const always = () => true;

const SETUP_STEPS: SetupStep[] = [
  { id: 'instance', isVisible: always },
  { id: 'privacy', isVisible: ({ isFeatureEnabled, errorConsentOpen }) => isFeatureEnabled(FEATURES.HISTORY_ERRORS) && errorConsentOpen },
  { id: 'alerts', isVisible: always },
  { id: 'done', isVisible: always },
];

/** Visible steps in order; also the basis of the progress display. */
export function visibleSetupSteps(context: SetupContext): SetupStepId[] {
  return SETUP_STEPS.filter((step) => step.isVisible(context)).map((step) => step.id);
}

/**
 * The step to show for the `step` query parameter, or 'overview' if the wizard has nothing to do.
 * The first step creates the instance, every later step needs one.
 */
export function resolveSetupStep(
  requested: string | null,
  steps: SetupStepId[],
  instances: { total: number; active: number },
): SetupStepId | 'overview' {
  if (requested === null && instances.total > 0) return 'overview';
  const index = Math.max(0, steps.findIndex((step) => step === requested));
  if (instances.active === 0) return steps[0];
  // Never offer creation again once an instance exists (back button, unknown step).
  return steps[Math.max(1, index)];
}

/**
 * Whether the instance overview sends a new user to the wizard. Call it only with an
 * instance list that was loaded without error and with a loaded license.
 */
export function needsSetup({ instanceCount, maxInstances, dismissed }: {
  /** All instances the backend returns, archived ones included. */
  instanceCount: number;
  maxInstances: number;
  dismissed: boolean;
}): boolean {
  return instanceCount === 0 && !dismissed && (maxInstances === -1 || maxInstances > 0);
}
