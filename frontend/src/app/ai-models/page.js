'use client';

import { PageHeader } from '@/components/PageHeader';
import { ModelShutdownsPage } from '@/components/services/ModelShutdowns';

export default function AiModelsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Übersicht"
        title="KI-Modelle"
        description="Workflows aller Instanzen, die KI-Modelle mit bekannter Abschaltung nutzen."
      />
      <ModelShutdownsPage />
    </div>
  );
}
