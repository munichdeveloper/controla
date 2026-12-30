'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { getInstances } from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { dismissSetup } from '@/lib/setup/dismissal';
import { resolveSetupStep, visibleSetupSteps, type SetupStepId } from '@/lib/setup/steps';
import { AlertStep } from '@/components/setup/AlertStep';
import { DoneStep } from '@/components/setup/DoneStep';
import { InstanceStep } from '@/components/setup/InstanceStep';
import { StepFrame } from '@/components/setup/StepFrame';
import { errorClass } from '@/components/setup/styles';

const TITLES: Record<SetupStepId, string> = {
  instance: 'Instanz verbinden',
  alerts: 'Alarme einrichten',
  done: 'Einrichtung abgeschlossen',
};

const loading = <p role="status" className="text-muted">Wird geladen…</p>;

function LoadError({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div role="alert" className={errorClass}>{message}</div>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">Zur Instanzübersicht</Link>
    </div>
  );
}

function SetupFlow() {
  const router = useRouter();
  const requested = useSearchParams().get('step');
  const { user } = useAuth();
  const { isFeatureEnabled } = useLicense();
  const includeArchived = isFeatureEnabled(FEATURES.INSTANCES_ARCHIVE) || isFeatureEnabled(FEATURES.INSTANCES_DELETE);
  const { data, error, isFetchedAfterMount } = useQuery({
    queryKey: ['instances', { includeArchived }],
    queryFn: () => getInstances(includeArchived),
    refetchOnMount: 'always',
  });

  const instances = isFetchedAfterMount ? data : undefined;
  const active = instances?.filter((instance) => !instance.archivedAt) ?? [];
  const steps = visibleSetupSteps({ isFeatureEnabled, hasInstance: active.length > 0 });
  const target = instances
    ? resolveSetupStep(requested, steps, { total: instances.length, active: active.length })
    : null;

  // The address always names the step shown, so reload and back work.
  useEffect(() => {
    if (target === 'overview') router.replace('/');
    else if (target && target !== requested) router.replace(`/setup?step=${target}`);
  }, [target, requested, router]);

  if (isFetchedAfterMount && !data) return <LoadError message={`Instanzen konnten nicht geladen werden. ${error?.message ?? ''}`} />;
  if (!target || target === 'overview' || target !== requested) return loading;

  const later = () => {
    if (user) dismissSetup(user.username);
    router.push('/');
  };

  return (
    <StepFrame key={target} position={steps.indexOf(target) + 1} total={steps.length} title={TITLES[target]}>
      {target === 'instance' && <InstanceStep onLater={later} />}
      {target === 'alerts' && <AlertStep onDone={() => router.push('/setup?step=done')} />}
      {target === 'done' && <DoneStep instances={active} />}
    </StepFrame>
  );
}

function SetupGate() {
  const { license, loading: licenseLoading } = useLicense();
  // The instance list depends on the license (archived instances), so wait for it.
  if (licenseLoading) return loading;
  if (!license) return <LoadError message="Lizenz konnte nicht geladen werden. Bitte Seite neu laden." />;
  return <SetupFlow />;
}

export default function SetupPage() {
  return (
    <Suspense fallback={loading}>
      <SetupGate />
    </Suspense>
  );
}
