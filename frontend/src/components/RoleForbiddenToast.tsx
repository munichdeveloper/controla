'use client';

import { useEffect, useState } from 'react';
import { subscribeRoleForbidden } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { api } from '@/lib/i18n/messages/api';
import { common } from '@/lib/i18n/messages/common';

/** Shown for every request the backend rejects because of the role, also where a page has its own error text. */
export function RoleForbiddenToast() {
  const t = useMessages(api);
  const commonTexts = useMessages(common);
  const [visible, setVisible] = useState(false);

  useEffect(() => subscribeRoleForbidden(() => setVisible(true)), []);

  if (!visible) return null;
  return (
    <div role="alert" data-testid="role-forbidden"
      className="fixed bottom-4 left-4 right-4 z-50 flex items-start gap-3 rounded-lg border border-danger/20 bg-card px-4 py-3 text-sm text-danger shadow-lg sm:left-auto sm:max-w-sm">
      <p>{t.roleForbidden}</p>
      <button type="button" onClick={() => setVisible(false)} aria-label={commonTexts.close}
        className="shrink-0 rounded px-1 font-semibold hover:bg-danger/10">
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
