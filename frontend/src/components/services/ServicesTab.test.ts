import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import { featureEnabled } from '@/lib/license/entitlements';
import { FEATURES } from '@/lib/license/features';
import { ServicesTab } from './ServicesTab';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));

function features(keys: Record<string, boolean>, premium = false) {
  const license = { edition: premium ? 'Premium Edition' : 'Community Edition', maxInstances: 3, features: keys };
  vi.mocked(useLicense).mockReturnValue({
    license, loading: false, error: false, isPremium: premium, showLockedFeatures: true, maxInstances: 3,
    isFeatureEnabled: key => featureEnabled(license, key),
  });
}

function renderTab(active = false) {
  return renderToStaticMarkup(createElement(ServicesTab, { active, onClick: vi.fn() }));
}

beforeEach(() => vi.clearAllMocks());

describe('service catalog tab feature gate', () => {
  it.each([false, true])('hides the tab without the feature key (premium: %s)', premium => {
    features({ [FEATURES.DIAGNOSTICS_REPORT]: true }, premium);
    expect(renderTab()).toBe('');
    expect(renderTab(true)).toBe('');
  });

  it.each([false, true])('hides the tab when the feature is disabled (premium: %s)', premium => {
    features({ [FEATURES.SERVICES_CATALOG]: false }, premium);
    expect(renderTab()).toBe('');
  });

  it.each([false, true])('shows the tab with the feature key (premium: %s)', premium => {
    features({ [FEATURES.SERVICES_CATALOG]: true }, premium);
    expect(renderTab()).toMatch(/<button[^>]*>Dienste<\/button>/);
    expect(renderTab(true)).toContain('border-primary text-primary');
  });
});
