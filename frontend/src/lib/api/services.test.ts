import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServiceProbe, deleteServiceProbe, getInstanceServices, getServiceProbeTypes } from './index';

afterEach(() => vi.unstubAllGlobals());

describe('service catalog API', () => {
  it('reads the catalog and bypasses the backend cache only on explicit refresh', async () => {
    const catalog = { instanceId: 'test-instance', scannedAt: '2026-11-14T12:00:00Z', workflowCount: 0, services: [] };
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(catalog)));
    vi.stubGlobal('fetch', fetch);

    await expect(getInstanceServices('test-instance')).resolves.toEqual(catalog);
    await getInstanceServices('test-instance', true);
    await getInstanceServices('test-instance');

    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/instances/test-instance/services',
      '/api/instances/test-instance/services?refresh=true',
      '/api/instances/test-instance/services',
    ]);
    expect(fetch).toHaveBeenCalledWith('/api/instances/test-instance/services', expect.objectContaining({ credentials: 'include' }));
  });

  it('encodes the instance ID as a path segment', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetch);
    await getInstanceServices('test/instance');
    expect(fetch).toHaveBeenCalledWith('/api/instances/test%2Finstance/services', expect.anything());
  });

  it.each([
    [{ error: 'n8n ist nicht erreichbar.' }, 'n8n ist nicht erreichbar.'],
    [{ message: 'Der Katalog ist nicht verfügbar.' }, 'Der Katalog ist nicht verfügbar.'],
  ])('preserves the response error message', async (body, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 502 })));
    await expect(getInstanceServices('test-instance')).rejects.toMatchObject({ status: 502, message });
  });

  it('preserves plain-text error responses from older endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Dienst nicht verfügbar', { status: 502 })));
    await expect(getInstanceServices('test-instance')).rejects.toMatchObject({ status: 502, message: 'Dienst nicht verfügbar' });
  });
});

describe('premium service probes API', () => {
  it('loads the supported credential types', async () => {
    const types = [{ credentialType: 'smtp', label: 'SMTP', description: 'Sendet eine Testmail.' }];
    const fetch = vi.fn().mockResolvedValue(Response.json(types));
    vi.stubGlobal('fetch', fetch);
    await expect(getServiceProbeTypes()).resolves.toEqual(types);
    expect(fetch).toHaveBeenCalledWith('/api/premium/services/probe-types', expect.objectContaining({ credentials: 'include' }));
  });

  it.each([undefined, 'test@example.com'])('creates a probe with recipient %s', async recipient => {
    const result = { probeWorkflowId: 'test-probe', state: 'PENDING' };
    const fetch = vi.fn().mockResolvedValue(Response.json(result, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const body = { serviceKey: 'EMAIL:smtp:test-service', intervalMinutes: 60 as const, ...(recipient ? { recipient } : {}) };
    await expect(createServiceProbe('test/instance', body)).resolves.toEqual(result);
    expect(fetch).toHaveBeenCalledWith('/api/premium/instances/test%2Finstance/services/probes', expect.objectContaining({
      method: 'POST', body: JSON.stringify(body), credentials: 'include',
    }));
  });

  it('URL-encodes the service key for removal and accepts an empty 204 response', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    await expect(deleteServiceProbe('test/instance', 'EMAIL:smtp:test/service')).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith('/api/premium/instances/test%2Finstance/services/probes/EMAIL%3Asmtp%3Atest%2Fservice',
      expect.objectContaining({ method: 'DELETE', credentials: 'include' }));
  });
});
