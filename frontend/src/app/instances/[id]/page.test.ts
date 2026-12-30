import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import InstancePage from './page';

const instance = vi.hoisted(() => ({ baseUrl: 'http://x', status: 'online' }));
vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ user: 'u' }) }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'i1' }) }));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('@/lib/api', () => ({
  ApiError: class extends Error {},
  getInstance: vi.fn(), getInstanceWorkflows: vi.fn(), getInstanceEvents: vi.fn(),
  getInstanceErrorPatterns: vi.fn(), exportInstanceWorkflows: vi.fn(), getInstanceLastBackup: vi.fn(),
  getInstanceIncidents: vi.fn(), getInstanceUptimeStats: vi.fn(), importWorkflow: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === 'instance'
      ? { name: 'n8n', status: instance.status, version: '1.0.0', baseUrl: instance.baseUrl, lastSeenAt: null }
      : undefined,
    isLoading: false, error: null, refetch: vi.fn(),
  }),
  useQueryClient: () => ({}),
}));
vi.mock('@/components/PageHeader', () => ({ PageHeader: () => null }));
vi.mock('@/components/companion', () => ({ CompanionSection: () => null, CompanionIndicator: () => null }));
vi.mock('@/components/diagnostics/DiagnosticsSection', () => ({ DiagnosticsSection: () => null }));
vi.mock('@/components/services/ServicesSection', () => ({ ServicesSection: () => null }));
vi.mock('@/components/services/ServicesTab', () => ({ ServicesTab: () => null }));
vi.mock('@/components/workflows/WorkflowCopyDialog', () => ({ WorkflowCopyAction: () => null }));
vi.mock('@/components/workflows/WorkflowCopyReport', () => ({ WorkflowCopyHistory: () => null }));
vi.mock('@/components/diagnostics/DiagnosticSnapshotDialog', () => ({ DiagnosticSnapshotDialog: () => null }));
vi.mock('@/components/maintenance/MaintenanceWindows', () => ({ MaintenanceWindows: () => null }));
vi.mock('@/components/maintenance/maintenance', () => ({
  useCurrentMaintenance: () => ({}), maintenanceDetail: () => '',
}));

function render(keys: string[], isPremium: boolean) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading: false, error: false, isPremium, showLockedFeatures: true, maxInstances: 3,
    isFeatureEnabled: (k: string) => keys.includes(k),
  });
  return renderToStaticMarkup(createElement(InstancePage));
}

describe('instance page tabs by feature key', () => {
  it('shows Incidents with instances.incidents (GET /api/premium/instances/{id}/incidents), regardless of edition', () => {
    for (const premium of [true, false]) {
      const html = render(['instances.incidents'], premium);
      expect(html).toContain('>Incidents<');
      expect(html).not.toContain('>Uptime<');
    }
  });

  it('shows Uptime with instances.uptime (GET /api/premium/instances/{id}/uptime), regardless of edition', () => {
    for (const premium of [true, false]) {
      const html = render(['instances.uptime'], premium);
      expect(html).toContain('>Uptime<');
      expect(html).not.toContain('>Incidents<');
    }
  });

  it('hides both without keys, even for the hosted edition', () => {
    const html = render([], true);
    expect(html).not.toContain('>Incidents<');
    expect(html).not.toContain('>Uptime<');
  });
});

describe('instance page URL', () => {
  it('links http(s) base URLs', () => {
    instance.baseUrl = 'https://n8n.example.com';
    expect(render([], false)).toContain('href="https://n8n.example.com"');
  });

  it('shows other stored base URLs as plain text', () => {
    for (const url of ['javascript:alert(1)//', 'data:text/html,x', 'file:///etc/passwd', 'n8n.example.com']) {
      instance.baseUrl = url;
      const html = render([], false);
      expect(html).toContain(url);
      expect(html).not.toContain('<a ');
    }
  });
});

describe('instance page status', () => {
  it('shows error as Störung in the header and under Basis-Informationen', () => {
    instance.status = 'error';
    const html = render([], false);
    expect(html).toContain('>Störung</span>');
    expect(html).not.toMatch(/>error</i);
  });
});
