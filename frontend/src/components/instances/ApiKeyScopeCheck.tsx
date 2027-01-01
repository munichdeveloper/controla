'use client';

import { useEffect, useRef, useState } from 'react';
import { checkInstanceApiKey } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { useMessages } from '@/lib/i18n';
import { instances as messages } from '@/lib/i18n/messages/instances';
import type { ApiKeyCheckRequest, ApiKeyCheckResult } from '@/lib/types';

/** Builds the request; without a new key the stored one is checked via instanceId. */
export function buildApiKeyCheckRequest(baseUrl: string, apiKey: string, instanceId?: string): ApiKeyCheckRequest | null {
  const url = baseUrl.trim();
  if (!url) return null;
  if (apiKey) return { baseUrl: url, apiKey, ...(instanceId ? { instanceId } : {}) };
  if (instanceId) return { baseUrl: url, apiKey: '', instanceId };
  return null;
}

/** Calls the endpoint only if the feature key instances.apiKeyCheck is enabled. */
export async function runApiKeyCheck(enabled: boolean, request: ApiKeyCheckRequest | null): Promise<ApiKeyCheckResult | null> {
  if (!enabled || !request) return null;
  return checkInstanceApiKey(request);
}

export function ApiKeyCheckResultView({ result }: { result: ApiKeyCheckResult }) {
  const t = useMessages(messages);
  if (!result.keyValid) {
    return (
      <div role="alert" data-testid="api-key-check-invalid" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
        {t.keyInvalid}{result.error ? ` ${result.error}` : ''}
      </div>
    );
  }
  if (!result.scopesKnown) {
    return (
      <div data-testid="api-key-check-unknown" className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted">
        {t.keyScopesUnknown}
      </div>
    );
  }
  if (result.missing.length === 0) {
    return (
      <div data-testid="api-key-check-ok" className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
        {t.keyComplete}
      </div>
    );
  }
  return (
    <ul data-testid="api-key-check-missing" className="space-y-1">
      {result.missing.map(item => {
        const required = item.impact === 'REQUIRED';
        return (
          <li
            key={item.key}
            data-impact={item.impact}
            role={required ? 'alert' : undefined}
            className={`rounded-lg border px-3 py-2 text-sm ${required ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-border bg-background text-muted'}`}
          >
            <span className="font-medium">{required ? t.keyWarning : t.keyNote}{item.label}</span>
            {required ? t.keyBroken : t.keyLimited}
            {t.keyMissingScopes}
            <span className="font-mono text-xs">{item.missingScopes.join(', ')}</span>
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  baseUrl: string;
  apiKey: string;
  instanceId?: string;
  /** Increment to trigger a check (e.g. when the key field loses focus). */
  trigger?: number;
}

export function ApiKeyScopeCheck({ baseUrl, apiKey, instanceId, trigger = 0 }: Props) {
  const t = useMessages(messages);
  const { isFeatureEnabled } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.INSTANCES_API_KEY_CHECK);
  const [result, setResult] = useState<ApiKeyCheckResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<{ message?: string } | null>(null);
  const seq = useRef(0);

  const run = async () => {
    const request = buildApiKeyCheckRequest(baseUrl, apiKey, instanceId);
    const id = ++seq.current;
    setFailed(null);
    setLoading(true);
    try {
      const res = await runApiKeyCheck(enabled, request);
      if (id === seq.current) setResult(res);
    } catch (e) {
      if (id === seq.current) {
        setResult(null);
        setFailed({ message: e instanceof Error ? e.message : undefined });
      }
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (trigger > 0) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);

  if (!enabled) return null;
  const canCheck = buildApiKeyCheckRequest(baseUrl, apiKey, instanceId) !== null;

  return (
    <div className="space-y-2" data-testid="api-key-scope-check">
      <button
        type="button"
        onClick={() => void run()}
        disabled={loading || !canCheck}
        className="px-3 py-1.5 text-sm border border-border rounded-lg text-muted hover:bg-background transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? t.keyChecking : t.keyCheck}
      </button>
      {failed && (
        <div role="alert" data-testid="api-key-check-failed" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {t.keyCheckFailed} {failed.message || t.keyCheckFailed}
        </div>
      )}
      {result && <ApiKeyCheckResultView result={result} />}
    </div>
  );
}
