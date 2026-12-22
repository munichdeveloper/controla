import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getModelShutdownAlertSettings, updateModelShutdownAlertSettings } from '@/lib/api';
import { ModelShutdownAlertCard } from './ModelShutdownAlertCard';

const state = vi.hoisted(() => ({
  feature: true,
  query: { data: undefined as undefined | { enabled: boolean }, error: null as Error | null, isLoading: false, refetch: vi.fn() },
  mutation: { error: null as Error | null, isPending: false, mutate: vi.fn() },
  queryOptions: undefined as undefined | { enabled: boolean; queryFn: unknown },
  mutationOptions: undefined as undefined | { mutationFn: unknown; onSuccess: () => void },
  invalidate: vi.fn(),
}));

vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ isFeatureEnabled: (key: string) => key === 'alert.model_shutdown' && state.feature }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { enabled: boolean; queryFn: unknown }) => { state.queryOptions = options; return state.query; },
  useMutation: (options: { mutationFn: unknown; onSuccess: () => void }) => { state.mutationOptions = options; return state.mutation; },
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
}));

const render = () => renderToStaticMarkup(createElement(ModelShutdownAlertCard));

beforeEach(() => {
  vi.clearAllMocks();
  state.feature = true;
  state.query = { data: { enabled: false }, error: null, isLoading: false, refetch: vi.fn() };
  state.mutation = { error: null, isPending: false, mutate: vi.fn() };
});

describe('ModelShutdownAlertCard', () => {
  it('renders nothing and does not load without the feature key', () => {
    state.feature = false;
    expect(render()).toBe('');
    expect(state.queryOptions?.enabled).toBe(false);
  });

  it('explains the three points in time', () => {
    const html = render();
    expect(state.queryOptions?.enabled).toBe(true);
    expect(html).toContain('Modellabschaltungen');
    expect(html).toContain('30, 14 und 3 Tage');
    expect(html).toContain('type="checkbox"');
  });

  it('enables the controls once loaded and keeps them disabled while loading', () => {
    expect(render()).not.toContain('disabled=""');
    state.query = { data: undefined, error: null, isLoading: true, refetch: vi.fn() };
    const html = render();
    expect(html).toContain('Lädt…');
    expect((html.match(/disabled/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('shows a load error with retry', () => {
    state.query = { data: undefined, error: new Error('Boom'), isLoading: false, refetch: vi.fn() };
    const html = render();
    expect(html).toContain('Einstellungen konnten nicht geladen werden: Boom');
    expect(html).toContain('Erneut versuchen');
  });

  it('shows save progress and save errors', () => {
    state.mutation.isPending = true;
    expect(render()).toContain('Speichere...');
    state.mutation = { error: new Error('Speichern fehlgeschlagen'), isPending: false, mutate: vi.fn() };
    expect(render()).toContain('Speichern fehlgeschlagen');
  });

  it('loads and saves via the premium settings endpoint', async () => {
    render();
    expect(state.queryOptions?.queryFn).toBe(getModelShutdownAlertSettings);
    expect(state.mutationOptions?.mutationFn).toBe(updateModelShutdownAlertSettings);
    state.mutationOptions?.onSuccess();
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['modelShutdownAlertSettings'] });
  });
});

describe('model shutdown settings API', () => {
  it('reads and writes {enabled}', async () => {
    const fetch = vi.fn().mockImplementation(async () => Response.json({ enabled: true }));
    vi.stubGlobal('fetch', fetch);
    await expect(getModelShutdownAlertSettings()).resolves.toEqual({ enabled: true });
    await updateModelShutdownAlertSettings({ enabled: true });
    expect(fetch.mock.calls[0][0]).toBe('/api/premium/alerts/model-shutdown-settings');
    expect(fetch.mock.calls[1][0]).toBe('/api/premium/alerts/model-shutdown-settings');
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: '{"enabled":true}' });
    vi.unstubAllGlobals();
  });
});
