import type { CurrentMaintenance } from '@/lib/api';
import { maintenanceDetail } from './maintenance';

export function MaintenanceBadge({ maintenance }: { maintenance: CurrentMaintenance }) {
  const detail = maintenanceDetail(maintenance);
  return (
    <span title={detail} aria-label={`Wartung: ${detail}`}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-warning">
      <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
      Wartung
    </span>
  );
}
