'use client';

import { messagesFor, useLocale, useMessages } from '@/lib/i18n';
import { services } from '@/lib/i18n/messages/services';
import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, createServiceProbe, deleteServiceProbe } from '@/lib/api';
import type { CreateServiceProbeRequest, ServiceCatalog, ServiceCatalogEntry, ServiceProbeType } from '@/lib/api';

export type ProbeAction =
  | { mode: 'create'; service: ServiceCatalogEntry; probeType: ServiceProbeType }
  | { mode: 'remove'; service: ServiceCatalogEntry };

function errorMessage(error: Error) {
  const t = messagesFor(services);
  if (error instanceof ApiError) {
    if (error.status === 409) return t.probeExists;
    if (error.status === 422) return error.message;
    if (error.status >= 500) return t.serverError;
  }
  return t.changeFailed;
}

export function ServiceProbeError({ error }: { error: Error }) {
  useLocale();
  return <p role="alert" className="mt-4 text-sm text-danger">{errorMessage(error)}</p>;
}

/** Premium controls, mounted only with services.probes. */
export function ServiceProbeDialog({ instanceId, action, onClose }: {
  instanceId: string;
  action: ProbeAction;
  onClose: () => void;
}) {
  const t = useMessages(services);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const queryClient = useQueryClient();
  const [intervalMinutes, setIntervalMinutes] = useState<CreateServiceProbeRequest['intervalMinutes']>(60);
  const [recipient, setRecipient] = useState('');
  const [invalidRecipient, setInvalidRecipient] = useState(false);
  const { service } = action;
  const removing = action.mode === 'remove';
  const title = removing ? t.stopMonitoring : t.setUpMonitoring;
  const needsRecipient = !removing && service.category === 'EMAIL' && service.credentialType === 'smtp';
  const mutation = useMutation({
    mutationFn: async () => {
      if (removing) {
        await deleteServiceProbe(instanceId, service.key);
        return;
      }
      return createServiceProbe(instanceId, {
        serviceKey: service.key,
        intervalMinutes,
        ...(needsRecipient && recipient.trim() ? { recipient: recipient.trim() } : {}),
      });
    },
    onSuccess: (result) => {
      const queryKey = ['instanceServices', instanceId];
      queryClient.setQueryData<ServiceCatalog>(queryKey, catalog => catalog && ({
        ...catalog,
        services: catalog.services.map(entry => entry.key === service.key ? {
          ...entry,
          probe: result ? { ...result, lastCheckedAt: null, message: null } : null,
        } : entry),
      }));
      void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });

  useEffect(() => { dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-modal="true"
      onCancel={event => { event.preventDefault(); if (!mutation.isPending) onClose(); }}
      className="w-full max-w-lg rounded-xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/50">
      <form noValidate onSubmit={event => {
        event.preventDefault();
        if (mutation.isPending) return;
        if (needsRecipient && recipient.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.trim())) {
          setInvalidRecipient(true);
          return;
        }
        setInvalidRecipient(false);
        mutation.mutate();
      }}>
        <h2 id={`${id}-title`} className="mb-2 text-xl font-semibold">{title}</h2>
        <p className="mb-4 font-medium">{service.label}</p>
        {action.mode === 'remove' ? (
          <p className="text-sm text-muted">{t.removeExplanation}</p>
        ) : (
          <div className="space-y-4 text-sm">
            <p>{t.createExplanation}</p>
            <p><span className="font-medium">{action.probeType.label}: </span>{action.probeType.description}</p>
            <label className="block" htmlFor={`${id}-interval`}>{t.interval}</label>
            <select id={`${id}-interval`} value={intervalMinutes} disabled={mutation.isPending}
              onChange={event => setIntervalMinutes(Number(event.target.value) as CreateServiceProbeRequest['intervalMinutes'])}
              className="w-full rounded-lg border border-border bg-card p-2">
              <option value={15}>{t.minutes(15)}</option>
              <option value={60}>{t.minutes(60)}</option>
              <option value={240}>{t.minutes(240)}</option>
            </select>
            {needsRecipient && <div>
              <label htmlFor={`${id}-recipient`} className="block mb-1">{t.recipient}</label>
              <input id={`${id}-recipient`} type="email" value={recipient} disabled={mutation.isPending}
                aria-describedby={`${id}-recipient-hint`} aria-invalid={invalidRecipient}
                onChange={event => { setRecipient(event.target.value); setInvalidRecipient(false); }}
                className="w-full rounded-lg border border-border bg-card p-2" />
              <p id={`${id}-recipient-hint`} className="mt-1 text-xs text-muted">{t.recipientHint}</p>
            </div>}
          </div>
        )}
        {invalidRecipient ? (
          <p role="alert" className="mt-4 text-sm text-danger">{t.invalidEmail}</p>
        ) : mutation.error && <ServiceProbeError error={mutation.error} />}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" disabled={mutation.isPending} onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 disabled:opacity-50">{t.cancel}</button>
          <button type="submit" disabled={mutation.isPending}
            className="rounded-lg bg-primary px-4 py-2 text-on-primary disabled:opacity-50">
            {mutation.isPending ? t.saving : title}
          </button>
        </div>
      </form>
    </dialog>
  );
}
