import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportInstanceWorkflows } from './index';

afterEach(() => vi.unstubAllGlobals());

describe('exportInstanceWorkflows', () => {
  it('reports the cause sent by the backend', async () => {
    const message = 'n8n ist nicht erreichbar. Bitte die Adresse der Instanz prüfen.';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'n8n_unavailable', message }), { status: 502 }),
    ));

    await expect(exportInstanceWorkflows('i1')).rejects.toMatchObject({ message, status: 502, code: 'n8n_unavailable' });
  });

  it('keeps a generic message for an empty error body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));

    await expect(exportInstanceWorkflows('i1')).rejects.toThrow('Export fehlgeschlagen');
  });
});
