import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getModelShutdownAlertSettings, updateModelShutdownAlertSettings } from '@/lib/api';
import { ModelShutdownAlertCard } from './ModelShutdownAlertCard';

const license = vi.hoisted(() => ({ enabled: true }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ isFeatureEnabled: (key: string) => key === 'alert.model_shutdown' && license.enabled }),
}));

const KEY = ['modelShutdownAlertSettings'];

function render(setup?: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  setup?.(qc);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(ModelShutdownAlertCard)));
  return { html, qc };
}

beforeEach(() => { license.enabled = true; });
afterEach(() => vi.unstubAllGlobals());

describe('ModelShutdownAlertCard', () => {
  it('renders nothing and creates no query without the feature key', () => {
    license.enabled = false;
    const { html, qc } = render();
    expect(html).toBe('');
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
  });

  it('describes the 30, 14 and 3 day notices and the configured channels', () => {
    const { html } = render();
    expect(html).toContain('KI-Modell-Abschaltungen');
    expect(html).toContain('30, 14 und 3 Tage vorher');
    expect(html).toContain('eingerichteten Kanäle');
  });

  it('shows the loading state with a disabled switch and save button', () => {
    const { html } = render();
    expect(html).toContain('Lädt…');
    expect(html).toMatch(/<input type="checkbox"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Speichern/);
  });

  it('reflects the loaded setting', () => {
    const on = render((qc) => qc.setQueryData(KEY, { enabled: true })).html;
    expect(on).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(on).not.toMatch(/<input type="checkbox"[^>]*disabled=""/);
    const off = render((qc) => qc.setQueryData(KEY, { enabled: false })).html;
    expect(off).not.toMatch(/<input type="checkbox"[^>]*checked=""/);
  });

  it('shows a load error with retry', () => {
    const { html } = render((qc) => {
      qc.setQueryDefaults(KEY, { retryOnMount: false });
      qc.getQueryCache().build(qc, { queryKey: KEY })
        .setState({ status: 'error', error: new Error('boom'), errorUpdateCount: 1, errorUpdatedAt: Date.now(), fetchStatus: 'idle' });
    });
    expect(html).toContain('Einstellungen konnten nicht geladen werden: boom');
    expect(html).toContain('Erneut versuchen');
  });
});

describe('model shutdown settings API', () => {
  it('reads and saves through the premium endpoint', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ enabled: true })));
    vi.stubGlobal('fetch', fetch);
    await getModelShutdownAlertSettings();
    await updateModelShutdownAlertSettings({ enabled: true });
    expect(String(fetch.mock.calls[0][0])).toMatch(/\/api\/premium\/alerts\/model-shutdown-settings$/);
    expect(String(fetch.mock.calls[1][0])).toMatch(/\/api\/premium\/alerts\/model-shutdown-settings$/);
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ enabled: true }) });
  });
});
