'use client';

import { Suspense } from 'react';
import { AuditLog } from '@/components/audit/AuditLog';
import { PageHeader } from '@/components/PageHeader';
import { useMessages } from '@/lib/i18n';
import { audit } from '@/lib/i18n/messages/audit';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

export default function AuditLogPage() {
  const t = useMessages(audit);
  const { loading, isFeatureEnabled } = useLicense();

  // Without the key there is no content and no request, also on a direct visit.
  if (loading || !isFeatureEnabled(FEATURES.AUDIT_LOG)) return null;

  return (
    <div>
      <PageHeader eyebrow={t.eyebrow} title={t.title} description={t.retention}
        back={{ href: '/settings/security', label: t.back }} />
      {/* useSearchParams needs a boundary for the static build. */}
      <Suspense fallback={<p role="status" className="text-muted">{t.loading}</p>}>
        <AuditLog />
      </Suspense>
    </div>
  );
}
