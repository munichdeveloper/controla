'use client';

import { usePermissions } from '@/lib/auth/permissions';
import { useMessages } from '@/lib/i18n';
import { common } from '@/lib/i18n/messages/common';

/** Explains locked settings to users who may only read. */
export function ReadOnlyNotice() {
  const t = useMessages(common);
  const { write } = usePermissions();
  if (write) return null;
  return (
    <p role="note" className="mb-6 max-w-2xl rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-foreground">
      {t.readOnlyNotice}
    </p>
  );
}
