'use client';

import { useMessages } from '@/lib/i18n';
import { diagnostics } from '@/lib/i18n/messages/diagnostics';
import { useEffect, useId, useRef, useState } from 'react';
import { BUTTON_SECONDARY } from '@/lib/diagnostics/format';

/** Editable, redacted report text for forums and tickets. Nothing is sent anywhere. */
export function ShareReportDialog({ initialText, onClose }: { initialText: string; onClose: () => void }) {
  const t = useMessages(diagnostics);
  const dialog = useRef<HTMLDialogElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const [text, setText] = useState(initialText);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  useEffect(() => {
    dialog.current?.showModal();
    textarea.current?.focus();
    textarea.current?.setSelectionRange(0, 0);
  }, []);

  // Closing the native dialog first lifts the modal state, so focus can return to the opener.
  const close = () => {
    dialog.current?.close();
    onClose();
  };

  const copy = async () => {
    try {
      // navigator.clipboard is missing without HTTPS.
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch {
      textarea.current?.focus();
      textarea.current?.select();
      setCopyState('manual');
    }
  };

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} aria-modal="true"
      onCancel={event => { event.preventDefault(); close(); }}
      className="w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-border bg-card p-4 sm:p-6 text-foreground shadow-2xl backdrop:bg-black/50">
      <h2 id={`${id}-title`} className="mb-2 text-xl font-semibold">{t.share}</h2>
      <p id={`${id}-hint`} className="mb-3 text-sm text-muted">
        {t.shareHint}
      </p>
      <textarea ref={textarea} value={text} rows={14} aria-labelledby={`${id}-title`}
        onChange={event => { setText(event.target.value); setCopyState('idle'); }}
        className="w-full rounded-lg border border-border bg-card p-3 font-mono text-xs" />
      <p role="status" className="mt-2 min-h-5 text-sm text-muted">
        {copyState === 'copied' && t.copied}
        {copyState === 'manual' && t.copyManually}
      </p>
      <div className="mt-4 flex justify-end gap-3">
        <button type="button" onClick={close} className={BUTTON_SECONDARY}>{t.close}</button>
        <button type="button" onClick={copy} className="rounded-md bg-primary px-4 py-1.5 text-sm text-on-primary">{t.copy}</button>
      </div>
    </dialog>
  );
}
