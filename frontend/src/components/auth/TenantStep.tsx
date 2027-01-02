import type { Tenant } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { auth } from '@/lib/i18n/messages/auth';

// Last login step of Managed Hosting: choose the tenant to work in.
export function TenantStep({ tenants, onSelect, onBack }: {
  tenants: Tenant[];
  onSelect: (tenantId: string) => void;
  onBack: () => void;
}) {
  const t = useMessages(auth);
  return <>
    <ul className="space-y-3">
      {tenants.map((tenant) => (
        <li key={tenant.id}>
          <button type="button" onClick={() => onSelect(tenant.id)}
            className="w-full py-2.5 px-4 border border-border rounded-lg text-sm font-medium text-foreground break-words hover:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
            {tenant.name || tenant.id}
          </button>
        </li>
      ))}
    </ul>
    <button type="button" className="text-sm text-primary" onClick={onBack}>{t.backToLogin}</button>
  </>;
}
