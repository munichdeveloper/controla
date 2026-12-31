'use client';

import { useMessages, type Translation } from '@/lib/i18n';
import { diagnostics } from '@/lib/i18n/messages/diagnostics';
import type { CompanionSectionState } from '@/lib/diagnostics/gating';
import { MIN_DIAGNOSTICS_COMPANION_VERSION } from '@/lib/diagnostics/gating';
import { CARD } from '@/lib/diagnostics/format';

type Texts = (typeof diagnostics)['de'];

interface Props {
  state: CompanionSectionState;
  companionVersion?: string | null;
  /** Only passed when the Companion tab is rendered, so the link never points nowhere. */
  onOpenCompanionTab?: () => void;
}

function noticeText(state: CompanionSectionState, t: Translation<Texts>, version?: string | null) {
  switch (state) {
    case 'loading':
      return { title: t.noticeLoadingTitle, body: t.noticeLoading };
    case 'needs-setup':
      return { title: t.setupTitle, body: t.setupBody };
    case 'unreachable':
      return { title: t.unreachableTitle, body: t.unreachableBody };
    case 'needs-update':
      return { title: t.updateTitle, body: t.updateBody(version, MIN_DIAGNOSTICS_COMPANION_VERSION) };
    default:
      return null;
  }
}

/** Explains why companion diagnostics are unavailable – never a control that calls a missing endpoint. */
export function CompanionPrerequisiteNotice({ state, companionVersion, onOpenCompanionTab }: Props) {
  const t = useMessages(diagnostics);
  const text = noticeText(state, t, companionVersion);
  if (!text) return null;
  return (
    <div className={CARD}>
      <h3 className="text-base font-semibold text-foreground mb-1">{text.title}</h3>
      <p className="text-sm text-muted">{text.body}</p>
      {onOpenCompanionTab && (state === 'needs-setup' || state === 'unreachable') && (
        <button onClick={onOpenCompanionTab} className="mt-3 text-sm text-primary hover:underline">
          {t.toCompanionTab}
        </button>
      )}
    </div>
  );
}
