'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { checkInstanceApiKey, createInstance } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import { FEATURES } from '@/lib/license/features';
import { ApiKeyCheckResultView } from '@/components/instances/ApiKeyScopeCheck';
import type { ApiKeyCheckResult, InstanceSummary } from '@/lib/types';
import { errorClass, inputClass, primaryButtonClass, secondaryButtonClass } from './styles';

type Problem =
  | { kind: 'rejected' }
  | { kind: 'unreachable'; detail: string }
  | { kind: 'checkFailed'; detail?: string }
  | { kind: 'scopes'; result: ApiKeyCheckResult }
  | { kind: 'createFailed'; detail?: string };

// Without a message the fallback is chosen while rendering, so it follows the language.
const message = (error: unknown) => (error instanceof Error && error.message ? error.message : undefined);

export function InstanceStep({ onLater }: { onLater: () => void }) {
  const t = useMessages(setup);
  const { isFeatureEnabled } = useLicense();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Synchronous lock: a double click must not create two instances.
  const locked = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const exclusively = async (action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const create = async () => {
    let created: InstanceSummary;
    try {
      created = await createInstance({ name, baseUrl, apiKey });
    } catch (error) {
      setProblem({ kind: 'createFailed', detail: message(error) });
      return;
    }
    // Put the instance into the cache right away: the wizard moves on as soon as it sees one.
    queryClient.setQueriesData<InstanceSummary[]>({ queryKey: ['instances'] }, (old) => (old ? [...old, created] : old));
    void queryClient.invalidateQueries({ queryKey: ['instances'] });
  };

  const checkAndCreate = async () => {
    if (!isFeatureEnabled(FEATURES.INSTANCES_API_KEY_CHECK)) return create();
    let result: ApiKeyCheckResult;
    try {
      result = await checkInstanceApiKey({ baseUrl: baseUrl.trim(), apiKey });
    } catch (error) {
      setProblem({ kind: 'checkFailed', detail: message(error) });
      return;
    }
    // Do not create anything if the user left the step during the check.
    if (!mounted.current) return;
    if (!result.keyValid) {
      setProblem(result.error ? { kind: 'unreachable', detail: result.error } : { kind: 'rejected' });
    } else if (result.missing.length > 0) {
      setProblem({ kind: 'scopes', result });
    } else {
      await create();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void exclusively(checkAndCreate);
  };

  const createAnyway = () => {
    if (form.current?.reportValidity()) void exclusively(create);
  };

  // A check result only applies to the address and key it was made with.
  const changeChecked = (set: (value: string) => void) => (value: string) => {
    set(value);
    setProblem(null);
  };

  return (
    <>
      <div className="mb-6 space-y-2 break-words text-sm text-muted">
        <p>{t.apiKeyHowTo}</p>
        <p>
          {t.scopesIntro}{' '}
          <code>workflow:list</code>, <code>workflow:read</code>, <code>execution:list</code> {t.scopesAnd} <code>user:list</code>.{' '}
          {t.scopesOutro}
        </p>
        <p>{t.trialNoApi}</p>
      </div>

      <form ref={form} method="post" onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="setup-name" className="mb-1 block text-sm font-medium text-muted">{t.name}</label>
          <input id="setup-name" type="text" required readOnly={busy} value={name}
            onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Production n8n" />
        </div>
        <div>
          <label htmlFor="setup-url" className="mb-1 block text-sm font-medium text-muted">{t.address}</label>
          <input id="setup-url" type="url" required readOnly={busy} value={baseUrl}
            onChange={(e) => changeChecked(setBaseUrl)(e.target.value)} className={inputClass} placeholder="https://n8n.example.com" />
        </div>
        <div>
          <label htmlFor="setup-key" className="mb-1 block text-sm font-medium text-muted">{t.apiKey}</label>
          <input id="setup-key" type="password" autoComplete="off" required readOnly={busy} value={apiKey}
            onChange={(e) => changeChecked(setApiKey)(e.target.value)} className={inputClass} />
        </div>

        {problem?.kind === 'rejected' && (
          <div role="alert" className={errorClass}>{t.keyRejected}</div>
        )}
        {problem?.kind === 'unreachable' && (
          <div role="alert" className={errorClass}>{t.unreachable(problem.detail)}</div>
        )}
        {problem?.kind === 'checkFailed' && (
          <div role="alert" className={errorClass}>{t.checkFailed(problem.detail ?? t.unknownError)}</div>
        )}
        {problem?.kind === 'createFailed' && (
          <div role="alert" className={errorClass}>{problem.detail ?? t.unknownError}</div>
        )}
        {problem?.kind === 'scopes' && (
          <div className="break-words"><ApiKeyCheckResultView result={problem.result} /></div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button type="submit" disabled={busy} className={primaryButtonClass}>
            {busy ? t.connecting : t.connect}
          </button>
          {(problem?.kind === 'unreachable' || problem?.kind === 'checkFailed') && (
            <button type="button" disabled={busy} onClick={createAnyway} className={secondaryButtonClass}>{t.saveAnyway}</button>
          )}
          {problem?.kind === 'scopes' && (
            <button type="button" disabled={busy} onClick={createAnyway} className={secondaryButtonClass}>{t.continueWithKey}</button>
          )}
          <button type="button" disabled={busy} onClick={onLater} className="ml-auto text-sm font-medium text-primary hover:underline disabled:opacity-50">
            {t.setUpLater}
          </button>
        </div>
      </form>
    </>
  );
}
