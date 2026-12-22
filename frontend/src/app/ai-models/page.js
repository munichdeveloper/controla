'use client';

import { PageHeader } from '@/components/PageHeader';
import { ModelShutdownOverview } from '@/components/ai-models/ModelShutdownOverview';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

export default function AiModelsPage() {
  const { isFeatureEnabled, loading } = useLicense();
  const enabled = isFeatureEnabled(FEATURES.ALERT_MODEL_SHUTDOWN);

  return (
    <div>
      <PageHeader
        eyebrow="Übersicht"
        title="KI-Modelle"
        description="Workflows aller Instanzen, die KI-Modelle mit bekanntem Abschalttermin verwenden."
      />
      {loading && <p role="status" className="text-muted">Wird geladen…</p>}
      {!loading && !enabled && (
        <p className="text-muted">Die Übersicht der KI-Modelle ist mit diesem Server nicht verfügbar.</p>
      )}
      {!loading && enabled && <ModelShutdownOverview />}
    </div>
  );
}
