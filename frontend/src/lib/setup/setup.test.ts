import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSetupAlertPayload, visibleAlertEvents } from './alerts';
import { needsSetup, resolveSetupStep, visibleSetupSteps } from './steps';

const editions = {
  community: { 'instances.apiKeyCheck': true, 'alert.workflow_error': false, 'alert.invalid_api_key': false },
  hosted: { 'alert.workflow_error': true, 'alert.invalid_api_key': true },
} as Record<string, Record<string, boolean>>;
const enabled = (edition: string) => (key: string) => editions[edition][key] === true;

describe('visibleSetupSteps', () => {
  it.each(Object.keys(editions))('lists instance, alerts and done for %s, with and without an instance', (edition) => {
    for (const hasInstance of [false, true]) {
      expect(visibleSetupSteps({ isFeatureEnabled: enabled(edition), hasInstance, errorConsentOpen: false }))
        .toEqual(['instance', 'alerts', 'done']);
    }
  });
});

describe('privacy step', () => {
  const withErrors = (key: string) => key === 'history.errors';
  const open = (isFeatureEnabled: (key: string) => boolean, errorConsentOpen: boolean) =>
    visibleSetupSteps({ isFeatureEnabled, hasInstance: true, errorConsentOpen });

  it('sits between instance and alerts, only with the key and an open consent', () => {
    expect(open(withErrors, true)).toEqual(['instance', 'privacy', 'alerts', 'done']);
    expect(open(() => false, true)).toEqual(['instance', 'alerts', 'done']);
    expect(open(withErrors, false)).toEqual(['instance', 'alerts', 'done']);
  });
});

describe('resolveSetupStep', () => {
  const steps = visibleSetupSteps({ isFeatureEnabled: enabled('community'), hasInstance: false, errorConsentOpen: false });
  const none = { total: 0, active: 0 };
  const one = { total: 1, active: 1 };

  it('starts at the first step without an instance', () => {
    for (const requested of [null, 'instance', 'alerts', 'done', 'unknown']) {
      expect(resolveSetupStep(requested, steps, none)).toBe('instance');
    }
  });

  it('sends users with instances to the overview unless a step is running', () => {
    expect(resolveSetupStep(null, steps, one)).toBe('overview');
    expect(resolveSetupStep(null, steps, { total: 1, active: 0 })).toBe('overview');
    expect(resolveSetupStep('alerts', steps, one)).toBe('alerts');
    expect(resolveSetupStep('done', steps, one)).toBe('done');
  });

  it('never offers creation again once an instance exists', () => {
    expect(resolveSetupStep('instance', steps, one)).toBe('alerts');
    expect(resolveSetupStep('unknown', steps, one)).toBe('alerts');
  });
});

describe('needsSetup', () => {
  const base = { instanceCount: 0, maxInstances: 3, dismissed: false };

  it('requires an empty list, a free slot and no dismissal', () => {
    expect(needsSetup(base)).toBe(true);
    expect(needsSetup({ ...base, maxInstances: -1 })).toBe(true);
    expect(needsSetup({ ...base, maxInstances: 0 })).toBe(false);
    expect(needsSetup({ ...base, instanceCount: 1 })).toBe(false);
    expect(needsSetup({ ...base, dismissed: true })).toBe(false);
  });
});

describe('alert payload', () => {
  const selection = { instanceOffline: true, workflowError: true, invalidApiKey: true };

  it('keeps the stored value of events that are not shown', () => {
    const shown = visibleAlertEvents(enabled('community')).map((event) => event.key);
    expect(shown).toEqual(['instanceOffline']);
    const payload = buildSetupAlertPayload({ events: { workflowError: true } }, 'alerts@example.com', selection, shown);
    expect(payload).toEqual({
      events: { instanceOffline: true, workflowError: true, invalidApiKey: false },
      channels: { email: { address: 'alerts@example.com' } },
    });
  });

  it('uses the selection for every shown event', () => {
    const shown = visibleAlertEvents(enabled('hosted')).map((event) => event.key);
    expect(shown).toEqual(['instanceOffline', 'workflowError', 'invalidApiKey']);
    const payload = buildSetupAlertPayload({ events: { workflowError: true } }, 'alerts@example.com',
      { ...selection, workflowError: false }, shown);
    expect(payload.events).toEqual({ instanceOffline: true, workflowError: false, invalidApiKey: true });
  });
});

describe('dismissal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('is remembered per user in sessionStorage', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    } });
    const { dismissSetup, isSetupDismissed } = await import('./dismissal');
    dismissSetup('first');
    expect(isSetupDismissed('first')).toBe(true);
    expect(isSetupDismissed('second')).toBe(false);
    vi.resetModules(); // a reload keeps only the storage
    expect((await import('./dismissal')).isSetupDismissed('first')).toBe(true);
  });

  it('still holds without a usable storage', async () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('window', { sessionStorage: { getItem: blocked, setItem: blocked } });
    const { dismissSetup, isSetupDismissed } = await import('./dismissal');
    expect(isSetupDismissed('first')).toBe(false);
    dismissSetup('first');
    expect(isSetupDismissed('first')).toBe(true);
  });
});
