import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import { ServicesSection } from '@/components/services/ServicesSection';
import { FEATURES } from '@/lib/license/features';
import InstanceDetailPage from './page';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'test-instance' }) }));
vi.mock('@/components/companion', () => ({ CompanionIndicator: () => null, CompanionSection: () => null }));
vi.mock('@/components/diagnostics/DiagnosticsSection', () => ({ DiagnosticsSection: () => null }));
vi.mock('@/components/diagnostics/DiagnosticSnapshotDialog', () => ({ DiagnosticSnapshotDialog: () => null }));
vi.mock('@/components/services/ServicesSection', () => ({ ServicesSection: vi.fn(() => null) }));

function features(keys: string[], isPremium = false) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading: false, error: false, isPremium, showLockedFeatures: true, maxInstances: 3,
    isFeatureEnabled: key => keys.includes(key),
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(['instance', 'test-instance'], {
    id: 'test-instance', name: 'Testinstanz', baseUrl: 'https://n8n.example.com', status: 'online',
    version: '1.0.0', lastSeenAt: '2026-11-14T12:00:00Z', createdAt: '2026-11-01T12:00:00Z',
  });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(InstanceDetailPage)));
}

beforeEach(() => {
  vi.clearAllMocks();
  features([]);
});

describe('service catalog tab feature gate', () => {
  it.each([false, true])('hides the tab without the feature key (premium: %s)', premium => {
    features([FEATURES.DIAGNOSTICS_REPORT], premium);
    expect(renderPage()).not.toMatch(/<button[^>]*>Dienste<\/button>/);
    expect(ServicesSection).not.toHaveBeenCalled();
  });

  it.each([false, true])('shows the tab with the feature key (premium: %s)', premium => {
    features([FEATURES.SERVICES_CATALOG], premium);
    expect(renderPage()).toMatch(/<button[^>]*>Dienste<\/button>/);
  });

  it('does not mount the catalog while the overview tab is active', () => {
    features([FEATURES.SERVICES_CATALOG]);
    expect(renderPage()).toContain('Basis-Informationen');
    expect(ServicesSection).not.toHaveBeenCalled();
  });
});
