import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLicense } from '@/lib/license/LicenseContext';
import { checkInstanceApiKey } from '@/lib/api';
import { ApiKeyCheckResultView, ApiKeyScopeCheck, buildApiKeyCheckRequest, runApiKeyCheck } from './ApiKeyScopeCheck';
import type { ApiKeyCheckResult } from '@/lib/types';

vi.mock('@/lib/license/LicenseContext', () => ({ useLicense: vi.fn() }));
vi.mock('@/lib/api', () => ({ checkInstanceApiKey: vi.fn() }));

const secret = 'dummy-api-key';
const base: ApiKeyCheckResult = { keyValid: true, scopesKnown: true, scopes: ['workflow:list'], missing: [], error: null };

function features(keys: string[]) {
  vi.mocked(useLicense).mockReturnValue({
    license: null, loading: false, error: false, isPremium: false, showLockedFeatures: true, maxInstances: 3,
    isFeatureEnabled: key => keys.includes(key),
  });
}
const view = (r: ApiKeyCheckResult) => renderToStaticMarkup(createElement(ApiKeyCheckResultView, { result: r }));

beforeEach(() => { vi.clearAllMocks(); features([]); });

describe('ApiKeyScopeCheck', () => {
  it('renders nothing and does not call the endpoint without the feature key', async () => {
    expect(renderToStaticMarkup(createElement(ApiKeyScopeCheck, { baseUrl: 'https://n8n.example.com', apiKey: secret }))).toBe('');
    await runApiKeyCheck(false, { baseUrl: 'https://n8n.example.com', apiKey: secret });
    expect(checkInstanceApiKey).not.toHaveBeenCalled();
  });

  it('shows the button with the feature key', () => {
    features(['instances.apiKeyCheck']);
    const html = renderToStaticMarkup(createElement(ApiKeyScopeCheck, { baseUrl: 'https://n8n.example.com', apiKey: secret }));
    expect(html).toContain('Schlüssel prüfen');
    expect(html).not.toContain(secret);
  });

  it('shows all four cases', () => {
    expect(view(base)).toContain('Der Schlüssel hat alle Scopes, die Controla nutzt.');
    expect(view({ ...base, scopesKnown: false })).toContain('Diese n8n-Version meldet ihre Scopes nicht; Controla kann sie nicht prüfen.');
    expect(view({ ...base, keyValid: false, error: 'Unauthorized' })).toContain('Unauthorized');
    const missing = view({ ...base, missing: [{ key: 'monitoring.executions', label: 'Monitoring der Ausführungen', impact: 'REQUIRED', missingScopes: ['execution:list'] }] });
    expect(missing).toContain('Monitoring der Ausführungen');
    expect(missing).toContain('execution:list');
  });

  it('renders REQUIRED and OPTIONAL differently', () => {
    const html = view({ ...base, missing: [
      { key: 'a', label: 'Funktion A', impact: 'REQUIRED', missingScopes: ['x:y'] },
      { key: 'b', label: 'Funktion B', impact: 'OPTIONAL', missingScopes: ['z:w'] },
    ] });
    expect(html).toContain('Warnung: Funktion A');
    expect(html).toContain('Hinweis: Funktion B');
    expect(html).toContain('data-impact="REQUIRED"');
    expect(html).toContain('data-impact="OPTIONAL"');
  });

  it('sends instanceId with empty apiKey when editing without a new key', async () => {
    vi.mocked(checkInstanceApiKey).mockResolvedValue(base);
    const req = buildApiKeyCheckRequest('https://n8n.example.com', '', 'inst_a');
    expect(req).toEqual({ baseUrl: 'https://n8n.example.com', apiKey: '', instanceId: 'inst_a' });
    await runApiKeyCheck(true, req);
    expect(checkInstanceApiKey).toHaveBeenCalledWith({ baseUrl: 'https://n8n.example.com', apiKey: '', instanceId: 'inst_a' });
  });

  it('does not build a request without a key or instance', () => {
    expect(buildApiKeyCheckRequest('https://n8n.example.com', '')).toBeNull();
  });

  it('never renders the key', () => {
    expect(view({ ...base, error: null, keyValid: false })).not.toContain(secret);
  });
});

describe('invalid key', () => {
  it('shows the error notice with the backend error and keeps the page', () => {
    const html = view({ ...base, keyValid: false, scopesKnown: false, scopes: [], error: 'Key rejected' });
    expect(html).toContain('api-key-check-invalid');
    expect(html).toContain('Key rejected');
  });
});
