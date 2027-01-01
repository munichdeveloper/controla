import type { CurrentMaintenance } from '@/lib/api';
import { maintenanceDetail } from './maintenance';
import { useMessages } from '@/lib/i18n';
import { maintenance as messages } from '@/lib/i18n/messages/maintenance';

export function MaintenanceBadge({ maintenance }: { maintenance: CurrentMaintenance }) {
  const t = useMessages(messages);
  const detail = maintenanceDetail(maintenance);
  return (
    <span title={detail} aria-label={t.badgeLabel(detail)}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-warning">
      <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
      {t.badge}
    </span>
  );
}
