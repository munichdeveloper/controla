'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { getInstances } from '@/lib/api';
import { useErrorConsent } from '@/components/privacy/useErrorConsent';
import { useAuth } from '@/lib/auth/AuthContext';
import { usePermissions } from '@/lib/auth/permissions';
import { useLicense } from '@/lib/license/LicenseContext';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';
import { FEATURES } from '@/lib/license/features';
import { dismissSetup } from '@/lib/setup/dismissal';
import { resolveSetupStep, visibleSetupSteps, type SetupStepId } from '@/lib/setup/steps';
import { AlertStep } from '@/components/setup/AlertStep';
import { DoneStep } from '@/components/setup/DoneStep';
import { InstanceStep } from '@/components/setup/InstanceStep';
import { PrivacyStep } from '@/components/setup/PrivacyStep';
import { StepFrame } from '@/components/setup/StepFrame';
import { errorClass } from '@/components/setup/styles';

const TITLES = {
  instance: 'titleInstance',
  privacy: 'titlePrivacy',
  alerts: 'titleAlerts',
  done: 'titleDone',
} as const satisfies Record<SetupStepId, string>;

function Loading() {
  const t = useMessages(setup);
  return <p role="status" className="text-muted">{t.loading}</p>;
}

function LoadError({ message }: { message: string }) {
  const t = useMessages(setup);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div role="alert" className={errorClass}>{message}</div>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">{t.toOverview}</Link>
    </div>
  );
}

function SetupFlow() {
  const t = useMessages(setup);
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

  // Without the key the consent endpoint is never called (the query stays disabled).
  const errorConsent = useErrorConsent();
  const consentOpenNow = errorConsent.enabled && (errorConsent.isError || errorConsent.data?.status === 'UNDECIDED');
  // Only the first load holds the wizard back. A refetch after a failed load is pending again;
  // waiting for it would unmount the step, whose next mount would refetch, endlessly.
  const consentLoading = errorConsent.enabled && !errorConsent.isFetched;
  // Once shown, the step keeps its place in the count, even after the answer.
  const [consentShown, setConsentShown] = useState(false);
  if (consentOpenNow && !consentShown) setConsentShown(true);

  const instances = isFetchedAfterMount ? data : undefined;
  const active = instances?.filter((instance) => !instance.archivedAt) ?? [];
  const steps = visibleSetupSteps({
    isFeatureEnabled,
    hasInstance: active.length > 0,
    errorConsentOpen: consentOpenNow || consentShown,
  });
  const target = instances && !consentLoading
    ? resolveSetupStep(requested, steps, { total: instances.length, active: active.length })
    : null;

  const nextAfterPrivacy = useCallback(() => router.push('/setup?step=alerts'), [router]);

  // The address always names the step shown, so reload and back work.
  useEffect(() => {
    if (target === 'overview') router.replace('/');
    else if (target && target !== requested) router.replace(`/setup?step=${target}`);
  }, [target, requested, router]);

  if (isFetchedAfterMount && !data) return <LoadError message={t.instancesLoadFailed(error?.message ?? '')} />;
  if (!target || target === 'overview' || target !== requested) return <Loading />;

  const later = () => {
    if (user) dismissSetup(user.username);
    router.push('/');
  };

  return (
    <StepFrame key={target} position={steps.indexOf(target) + 1} total={steps.length} title={t[TITLES[target]]}>
      {target === 'instance' && <InstanceStep onLater={later} />}
      {target === 'privacy' && <PrivacyStep onDone={nextAfterPrivacy} onLater={nextAfterPrivacy} />}
      {target === 'alerts' && <AlertStep onDone={() => router.push('/setup?step=done')} />}
      {target === 'done' && <DoneStep instances={active} />}
    </StepFrame>
  );
}

function SetupGate() {
  const t = useMessages(setup);
  const { license, loading: licenseLoading } = useLicense();
  const router = useRouter();
  const { write } = usePermissions();
  // Every step changes something: read-only users go back to the overview.
  useEffect(() => {
    if (!write) router.replace('/');
  }, [write, router]);
  if (!write) return <Loading />;
  // The instance list depends on the license (archived instances), so wait for it.
  if (licenseLoading) return <Loading />;
  if (!license) return <LoadError message={t.licenseLoadFailed} />;
  return <SetupFlow />;
}

export default function SetupPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SetupGate />
    </Suspense>
  );
}
