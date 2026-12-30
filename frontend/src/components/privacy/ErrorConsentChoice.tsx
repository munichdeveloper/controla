'use client';

import { useId } from 'react';
import type { ErrorConsentStatus } from '@/lib/types';

/** Version of the consent text below; sent with every decision. Change it together with the text. */
export const ERROR_CONSENT_TEXT_VERSION = '2026-12-30';

// Both answers share one style: neither may look like the recommended one.
const BUTTON = 'w-full rounded-lg border border-primary px-4 py-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Explanation and choice for storing workflow errors. Presentation only: the caller saves the
 * answer (see useErrorConsentDecision). Nothing is preselected.
 */
export function ErrorConsentChoice({ status = 'UNDECIDED', disabled = false, onChoose }: {
  /** Current decision: UNDECIDED offers both answers, otherwise only the change is offered. */
  status?: ErrorConsentStatus;
  disabled?: boolean;
  onChoose: (granted: boolean) => void;
}) {
  const titleId = useId();
  const textId = useId();
  const answers = [
    { granted: true, label: status === 'UNDECIDED' ? 'Ja, Fehler speichern' : 'Zustimmen', shown: status !== 'GRANTED' },
    { granted: false, label: status === 'UNDECIDED' ? 'Nein, nicht speichern' : 'Zustimmung widerrufen', shown: status !== 'DECLINED' },
  ].filter((answer) => answer.shown);

  return (
    <div role="group" aria-labelledby={titleId} aria-describedby={textId}>
      <h2 id={titleId} className="text-lg font-semibold text-foreground">Workflow-Fehler speichern?</h2>
      <p id={textId} className="mt-2 text-sm text-muted">
        Controla speichert Fehlermeldung, Fehlertyp, Knoten und Zeitpunkt fehlgeschlagener Workflows. So bleiben Fehler nachvollziehbar, auch wenn n8n alte Läufe löscht. Zugangsdaten und E-Mail-Adressen werden vorher entfernt. Fehlermeldungen können trotzdem personenbezogene Daten enthalten. Du kannst deine Entscheidung jederzeit unter Einstellungen, Datenschutz ändern. Beim Widerruf werden die gespeicherten Fehler gelöscht.
      </p>
      <div className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2">
        {answers.map((answer) => (
          <button key={String(answer.granted)} type="button" disabled={disabled}
            onClick={() => onChoose(answer.granted)} className={BUTTON}>
            {answer.label}
          </button>
        ))}
      </div>
    </div>
  );
}
