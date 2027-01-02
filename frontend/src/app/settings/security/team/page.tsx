'use client';

import { PageHeader } from '@/components/PageHeader';
import { TeamManagement } from '@/components/team/TeamManagement';
import { TeamMfaRequirement } from '@/components/team/TeamMfaRequirement';
import { useMessages } from '@/lib/i18n';
import { team } from '@/lib/i18n/messages/team';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';

export default function TeamPage() {
  const t = useMessages(team);
  const { loading, isFeatureEnabled } = useLicense();

  // Without the key there is no content and no request, also on a direct visit.
  if (loading || !isFeatureEnabled(FEATURES.TEAM_ROLES)) return null;

  return (
    <div>
      <PageHeader eyebrow={t.eyebrow} title={t.title} description={t.description}
        back={{ href: '/settings/security', label: t.back }} />
      {isFeatureEnabled(FEATURES.MFA_ENFORCE) && <TeamMfaRequirement />}
      <TeamManagement />
    </div>
  );
}
