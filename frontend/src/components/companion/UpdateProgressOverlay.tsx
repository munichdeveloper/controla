'use client';

import { useMessages } from '@/lib/i18n';
import { companion } from '@/lib/i18n/messages/companion';

interface UpdateProgressOverlayProps {
  isVisible: boolean;
  updatePhase?: string | null;
}

export function UpdateProgressOverlay({ isVisible, updatePhase }: UpdateProgressOverlayProps) {
  const t = useMessages(companion);
  if (!isVisible) {
    return null;
  }

  const phaseText = t.phase(updatePhase ?? '');

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 rounded-lg">
      <div className="bg-card p-8 rounded-lg shadow-lg text-center">
        <div className="mb-4 flex justify-center">
          <div className="relative w-12 h-12">
            <div className="absolute inset-0 border-4 border-border rounded-full"></div>
            <div className="absolute inset-0 border-4 border-transparent border-t-emerald-500 rounded-full animate-spin"></div>
          </div>
        </div>
        <p className="text-lg font-semibold text-foreground">{phaseText}</p>
      </div>
    </div>
  );
}

