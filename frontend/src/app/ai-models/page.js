'use client';

import { useMessages } from '@/lib/i18n';
import { aiModels } from '@/lib/i18n/messages/aiModels';
import { PageHeader } from '@/components/PageHeader';
import { ModelShutdownOverview } from '@/components/ai-models/ModelShutdownOverview';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

export default function AiModelsPage() {
  const t = useMessages(aiModels);
  const { isFeatureEnabled, loading } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.ALERT_MODEL_SHUTDOWN);

  return (
    <div>
      <PageHeader
        eyebrow={t.eyebrow}
        title={t.title}
        description={t.description}
      />
      {loading && <p role="status" className="text-muted">{t.loading}</p>}
      {!loading && !enabled && (
        <p className="text-muted">{t.unavailable}</p>
      )}
      {!loading && enabled && <ModelShutdownOverview />}
    </div>
  );
}
