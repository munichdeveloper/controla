'use client';

import { useMessages } from '@/lib/i18n';
import { services as texts } from '@/lib/i18n/messages/services';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getInstanceServices, getServiceProbeTypes } from '@/lib/api';
import type { ServiceCategory, ServiceProbe } from '@/lib/api';
import { useLicense } from '@/lib/license/LicenseContext';
import { usePermissions } from '@/lib/auth/permissions';
import { FEATURES } from '@/lib/license/features';
import { formatDate, formatRelativeTime } from '@/lib/utils';
import { AiModelsSection } from './AiModelsSection';
import { ServiceProbeDialog } from './ServiceProbeDialog';
import type { ProbeAction } from './ServiceProbeDialog';

const CATEGORIES: ServiceCategory[] = ['EMAIL', 'DATABASE', 'GOOGLE', 'MESSAGING', 'AI', 'PAYMENT', 'SAAS', 'HTTP', 'OTHER'];

const PROBE_STATE_CLASSES: Record<ServiceProbe['state'], string> = {
  OK: 'bg-primary/5 text-primary border-primary/20',
  FAILING: 'bg-danger/5 text-danger border-danger/20',
  STALE: 'bg-warning/5 text-warning border-warning/20',
  PENDING: 'bg-background text-muted border-border',
};

function ProbeStatus({ probe }: { probe: ServiceProbe | null }) {
  const t = useMessages(texts);
  if (!probe) return <span className="text-sm text-muted">{t.notMonitored}</span>;

  return (
    <div className="space-y-1">
      <span className={`inline-block px-2.5 py-0.5 text-xs font-medium rounded-full border ${PROBE_STATE_CLASSES[probe.state]}`}>
        {t.probeState(probe.state)}
      </span>
      <p className="text-xs text-muted">
        {t.lastChecked} <span title={formatDate(probe.lastCheckedAt)}>{formatRelativeTime(probe.lastCheckedAt)}</span>
      </p>
      {probe.message && <p className="text-xs text-muted break-words">{probe.message}</p>}
    </div>
  );
}

/** Mounted only while the feature-gated Dienste tab is active. */
export function ServicesSection({ instanceId, baseUrl }: { instanceId: string; baseUrl?: string }) {
  const t = useMessages(texts);
  const { isFeatureEnabled } = useLicense();
  const modelsEnabled = isFeatureEnabled(FEATURES.SERVICES_MODELS);
  const { write } = usePermissions();
  const probesEnabled = write && isFeatureEnabled(FEATURES.SERVICES_PROBES);
  const [probeAction, setProbeAction] = useState<ProbeAction | null>(null);
  const queryClient = useQueryClient();
  const { data: probeTypes, error: probeTypesError } = useQuery({
    queryKey: ['serviceProbeTypes'],
    queryFn: getServiceProbeTypes,
    enabled: probesEnabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const queryKey = ['instanceServices', instanceId];
  const { data: catalog, isFetching, error: loadError } = useQuery({
    queryKey,
    queryFn: () => getInstanceServices(instanceId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => getInstanceServices(instanceId, true),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  });
  const busy = isFetching || refresh.isPending;
  const error = refresh.error ?? loadError;

  return (
    <div className="space-y-6">
      <div className="bg-card p-6 rounded-xl border border-border" aria-busy={busy}>
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h3 className="text-lg font-semibold text-foreground">{t.title}</h3>
            {catalog && (
              <p className="text-xs text-muted mt-1">
                {t.lastScanned} <span title={formatDate(catalog.scannedAt)}>{formatRelativeTime(catalog.scannedAt)}</span>
                {' · '}{t.workflowsRead(catalog.workflowCount)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={busy}
            className="px-3 py-1.5 text-sm rounded-md border border-border text-muted hover:bg-background disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? t.scanning : t.rescan}
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-4 bg-danger/5 text-danger rounded text-sm">
            {t.catalogFailed} {error.message}
          </div>
        )}
        {probesEnabled && probeTypesError && (
          <p role="alert" className="mb-4 text-sm text-danger">{t.probeTypesFailed}</p>
        )}
        {!catalog && busy && <p role="status" className="text-sm text-muted">{t.scanningServices}</p>}
        {catalog?.services.length === 0 && (
          <p className="text-sm text-muted">{t.empty}</p>
        )}

        {catalog && (
          <div className="space-y-6">
            {CATEGORIES.map(category => {
              const label = t.category(category);
              const services = catalog.services.filter(service => service.category === category);
              if (services.length === 0) return null;
              return (
                <section key={category} aria-label={label}>
                  <h4 className="font-mono text-xs uppercase tracking-wide text-muted mb-2">{label}</h4>
                  <div className="overflow-x-auto border border-border rounded-lg">
                    <table className="w-full text-left">
                      <thead className="bg-background text-xs text-muted">
                        <tr>
                          <th scope="col" className="p-3 font-medium">{t.service}</th>
                          <th scope="col" className="p-3 font-medium">{t.usage}</th>
                          <th scope="col" className="p-3 font-medium">{t.status}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {services.map(service => {
                          const activeCount = service.usedBy.filter(workflow => workflow.workflowActive).length;
                          const probeType = probeTypes?.find(type => type.credentialType === service.credentialType);
                          return (
                            <tr key={service.key} className="align-top">
                              <td className="p-3">
                                <p className="text-sm font-medium text-foreground">{service.label}</p>
                                {service.host && <p className="text-xs font-mono text-muted break-all mt-1">{service.host}</p>}
                                {service.dynamicTargets && <p className="text-xs text-muted mt-1">{t.dynamicTargets}</p>}
                              </td>
                              <td className="p-3 text-sm text-muted">
                                <details>
                                  <summary className="cursor-pointer hover:text-foreground">
                                    {t.usedBy(service.usedBy.length, activeCount)}
                                  </summary>
                                  <ul className="mt-2 space-y-2">
                                    {service.usedBy.map(workflow => (
                                      <li key={workflow.workflowId}>
                                        <p className="font-medium text-foreground">
                                          {workflow.workflowName} <span className="text-xs font-normal text-muted">({workflow.workflowActive ? t.active : t.inactive})</span>
                                        </p>
                                        <p className="text-xs">{t.nodes(workflow.nodeNames.join(', '))}</p>
                                      </li>
                                    ))}
                                  </ul>
                                </details>
                              </td>
                              <td className="p-3">
                                <ProbeStatus probe={service.probe} />
                                {probesEnabled && (
                                  <div className="mt-2">
                                    {service.probe ? (
                                      <details>
                                        <summary className="cursor-pointer text-sm text-muted hover:text-foreground">{t.monitoring}</summary>
                                        <button type="button" onClick={() => setProbeAction({ mode: 'remove', service })}
                                          className="mt-2 rounded-md border border-border px-3 py-1.5 text-sm text-danger hover:bg-danger/5">
                                          {t.stopMonitoring}
                                        </button>
                                      </details>
                                    ) : probeType ? (
                                      <button type="button" onClick={() => setProbeAction({ mode: 'create', service, probeType })}
                                        className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background">
                                        {t.monitor}
                                      </button>
                                    ) : probeTypes ? (
                                      <p className="text-xs text-muted">{t.probeUnavailable}</p>
                                    ) : null}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        )}
        {probesEnabled && probeAction && (
          <ServiceProbeDialog instanceId={instanceId} action={probeAction} onClose={() => setProbeAction(null)} />
        )}
      </div>
      {modelsEnabled && <AiModelsSection instanceId={instanceId} baseUrl={baseUrl} />}
    </div>
  );
}
