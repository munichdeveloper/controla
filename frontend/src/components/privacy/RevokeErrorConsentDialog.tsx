'use client';

import { useEffect, useId, useRef } from 'react';
import { useMessages } from '@/lib/i18n';
import { privacy } from '@/lib/i18n/messages/privacy';

export function RevokeErrorConsentDialog({ storedErrors, pending, error, onCancel, onConfirm }: {
  storedErrors: number;
  pending: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useMessages(privacy);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => { dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} aria-modal="true" aria-labelledby={titleId} aria-describedby={textId}
      onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }}
      className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-left text-foreground shadow-2xl backdrop:bg-black/50">
      <h2 id={titleId} className="mb-4 text-xl font-semibold">{t.dialogTitle}</h2>
      <p id={textId} className="text-sm text-muted">
        {t.dialogText(storedErrors)}
      </p>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{t.revokeFailed(error)}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" disabled={pending} onClick={onCancel}
          className="rounded-lg border border-border px-4 py-2 disabled:opacity-50">{t.cancel}</button>
        <button type="button" disabled={pending} onClick={onConfirm}
          className="rounded-lg bg-danger px-4 py-2 text-on-primary disabled:opacity-50">
          {pending ? t.deleting : t.revokeAndDelete}
        </button>
      </div>
    </dialog>
  );
}
