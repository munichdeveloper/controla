'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createMaintenanceWindow, deleteMaintenanceWindow, getMaintenanceWindows, type MaintenanceWindow,
} from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { WINDOW_STATE_LABELS, formatWindowDateTime, localInputToIso } from './maintenance';

export function MaintenanceWindowsView({ windows, loading, canEdit, error, pending, onCreate, onDelete }: {
  windows: MaintenanceWindow[] | undefined;
  loading?: boolean;
  canEdit: boolean;
  error?: string;
  pending?: boolean;
  onCreate?: (values: { startsAt: string; endsAt: string; reason?: string }) => Promise<unknown> | void;
  onDelete?: (window: MaintenanceWindow) => void;
}) {
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const start = localInputToIso(startsAt);
    const end = localInputToIso(endsAt);
    if (!start || !end) { setFormError('Bitte Start und Ende angeben.'); return; }
    if (new Date(end) <= new Date(start)) { setFormError('Das Ende muss nach dem Start liegen.'); return; }
    setFormError('');
    // Keep the input when the backend rejects it (400/409), so it can be corrected.
    Promise.resolve(onCreate?.({ startsAt: start, endsAt: end, reason: reason.trim() || undefined }))
      .then(() => { setStartsAt(''); setEndsAt(''); setReason(''); }, () => {});
  };

  const shownError = formError || error;

  return (
    <section aria-label="Wartungsfenster" className="bg-card border border-border rounded-xl p-6">
      <h2 className="text-lg font-semibold mb-4">Wartungsfenster</h2>
      {shownError && <p role="alert" className="mb-4 text-sm text-danger">{shownError}</p>}
      {loading ? (
        <p role="status" className="text-sm text-muted">Wartungsfenster werden geladen…</p>
      ) : !windows || windows.length === 0 ? (
        <p className="text-sm text-muted">Keine Wartungsfenster geplant.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-2 pr-4 font-normal">Start</th>
              <th scope="col" className="py-2 pr-4 font-normal">Ende</th>
              <th scope="col" className="py-2 pr-4 font-normal">Grund</th>
              <th scope="col" className="py-2 pr-4 font-normal">Zustand</th>
              {canEdit && <th scope="col" className="py-2 font-normal"><span className="sr-only">Aktionen</span></th>}
            </tr>
          </thead>
          <tbody>
            {windows.map((w) => (
              <tr key={w.id} className="border-t border-border">
                <td className="py-2 pr-4">{formatWindowDateTime(w.startsAt)}</td>
                <td className="py-2 pr-4">{formatWindowDateTime(w.endsAt)}</td>
                <td className="py-2 pr-4">{w.reason || '–'}</td>
                <td className="py-2 pr-4">{WINDOW_STATE_LABELS[w.state] ?? w.state}</td>
                {canEdit && (
                  <td className="py-2 text-right">
                    <button type="button" disabled={pending} onClick={() => onDelete?.(w)}
                      className="text-danger hover:underline disabled:opacity-50">
                      {w.state === 'ACTIVE' ? 'Beenden' : 'Löschen'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canEdit && (
        <form onSubmit={submit} className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="Wartungsfenster anlegen">
          <label className="text-sm">Start
            <input type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
          </label>
          <label className="text-sm">Ende
            <input type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
          </label>
          <label className="text-sm sm:col-span-2">Grund (optional)
            <input type="text" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={pending}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              Wartungsfenster anlegen
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Without the feature key nothing is rendered and no endpoint is called. */
export function MaintenanceWindows({ externalId, canEdit }: { externalId: string; canEdit: boolean }) {
  const { isFeatureEnabled } = useLicense();
  if (!isFeatureEnabled(FEATURES.MAINTENANCE_WINDOWS)) return null;
  return <MaintenanceWindowsLoader externalId={externalId} canEdit={canEdit} />;
}

function MaintenanceWindowsLoader({ externalId, canEdit }: { externalId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['maintenanceWindows', externalId],
    queryFn: () => getMaintenanceWindows(externalId),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['maintenanceWindows', externalId] });
    queryClient.invalidateQueries({ queryKey: ['maintenanceCurrent'] });
  };
  const create = useMutation({
    mutationFn: (values: { startsAt: string; endsAt: string; reason?: string }) => createMaintenanceWindow(externalId, values),
    onSuccess: () => { setError(''); refresh(); },
    onError: (e: Error) => setError(e.message),
  });
  const remove = useMutation({
    mutationFn: (w: MaintenanceWindow) => deleteMaintenanceWindow(externalId, w.id),
    onSuccess: () => { setError(''); refresh(); },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <MaintenanceWindowsView
      windows={data} loading={isLoading} canEdit={canEdit} error={error}
      pending={create.isPending || remove.isPending}
      onCreate={(values) => { setError(''); return create.mutateAsync(values); }}
      onDelete={(w) => {
        const text = w.state === 'ACTIVE' ? 'Aktives Wartungsfenster jetzt beenden?' : 'Wartungsfenster wirklich löschen?';
        if (window.confirm(text)) { setError(''); remove.mutate(w); }
      }}
    />
  );
}
