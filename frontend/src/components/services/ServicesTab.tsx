'use client';

import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import { useMessages } from '@/lib/i18n';
import { instances as messages } from '@/lib/i18n/messages/instances';

export function ServicesTab({ active, onClick }: { active: boolean; onClick: () => void }) {
  const t = useMessages(messages);
  const { isFeatureEnabled } = useLicense();
  if (!isFeatureEnabled(FEATURES.SERVICES_CATALOG)) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={`-mb-px shrink-0 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
        active
          ? 'border-primary text-primary'
          : 'border-transparent text-muted hover:text-foreground hover:border-border'
      }`}
    >
      {t.tabServices}
    </button>
  );
}
