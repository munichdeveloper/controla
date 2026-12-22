import type { AiModelLevel } from '@/lib/api';

/** Fields of a finding that the shared display and sorting need (per instance and across instances). */
export interface DisplayableFinding {
  workflowId: string;
  workflowName: string;
  nodeName: string;
  level: AiModelLevel;
  shutdownDate: string | null;
  daysUntilShutdown: number | null;
  effect: string | null;
  replacements: string[] | null;
}

export const LEVELS: Record<AiModelLevel, { label: string; hint: string }> = {
  CERTAIN: { label: 'Sicher', hint: 'Das Modell steht fest im Knoten.' },
  LIKELY: { label: 'Wahrscheinlich', hint: 'Das Modell ergibt sich aus dem Standard des Knotentyps.' },
  CHECK: { label: 'Bitte prüfen', hint: 'Das Modell ließ sich nicht bestimmen. Das ist nicht unbedenklich.' },
  OBSERVED: { label: 'Im Lauf beobachtet', hint: 'Das Modell wurde in einer Ausführung gesehen.' },
};

/** Only an explicit `rerouted` is treated differently; missing or unknown effects count as shutdown. */
export function isRerouted(f: Pick<DisplayableFinding, 'effect'>): boolean {
  return f.effect === 'rerouted';
}

/** Already shut down, then by date, then "Bitte prüfen" without date, then no known date, then rerouted. */
function rank(f: DisplayableFinding): number {
  if (isRerouted(f)) return 4;
  if (f.shutdownDate) return f.daysUntilShutdown != null && f.daysUntilShutdown < 0 ? 0 : 1;
  return f.level === 'CHECK' ? 2 : 3;
}

export function sortFindings<T extends DisplayableFinding>(findings: T[]): T[] {
  return [...findings].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (a.shutdownDate && b.shutdownDate && a.shutdownDate !== b.shutdownDate) {
      return a.shutdownDate < b.shutdownDate ? -1 : 1;
    }
    return a.workflowName.localeCompare(b.workflowName, 'de') || a.nodeName.localeCompare(b.nodeName, 'de');
  });
}

export function formatDay(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * One-line summary: affected workflows (shutdowns only), next shutdown date, rerouted workflows.
 * `workflowKey` identifies a workflow; across instances it must include the instance.
 */
export function summarizeFindings<T extends DisplayableFinding>(
  findings: T[],
  workflowKey: (f: T) => string = (f) => f.workflowId,
): string {
  const shutdowns = findings.filter((f) => !isRerouted(f));
  const rerouted = new Set(findings.filter(isRerouted).map(workflowKey)).size;
  const affected = new Set(shutdowns.map(workflowKey)).size;
  const next = shutdowns
    .filter((f) => f.shutdownDate && (f.daysUntilShutdown == null || f.daysUntilShutdown >= 0))
    .map((f) => f.shutdownDate as string)
    .sort()[0] ?? null;
  let text = `${affected} ${affected === 1 ? 'Workflow betroffen' : 'Workflows betroffen'}`
    + ` · ${next ? `Nächste Abschaltung: ${formatDay(next)}` : 'Kein Abschalttermin bekannt'}`;
  if (rerouted > 0) text += ` · ${rerouted} ${rerouted === 1 ? 'Workflow umgeleitet' : 'Workflows umgeleitet'}`;
  return text;
}

export function Deadline({ finding }: { finding: DisplayableFinding }) {
  if (!finding.shutdownDate) {
    return <span className="text-sm text-warning">Kein Termin bekannt – nicht als unbedenklich zu werten</span>;
  }
  const days = finding.daysUntilShutdown;
  if (isRerouted(finding)) {
    const target = finding.replacements && finding.replacements.length > 0
      ? finding.replacements.join(', ') : 'ein Ersatzmodell';
    const date = formatDay(finding.shutdownDate);
    const past = days != null && days <= 0;
    return (
      <div>
        <p className="text-sm text-foreground">
          {past ? `Umgeleitet auf ${target} seit ${date}` : `Wird am ${date} umgeleitet auf ${target}`}
        </p>
        <p className="text-xs text-muted">
          Der Workflow läuft weiter, Antworten und Preis können sich aber ändern.
        </p>
      </div>
    );
  }
  let rest = '';
  let urgent = false;
  if (days != null) {
    urgent = days < 0 || days <= 30;
    if (days < 0) rest = `Bereits abgeschaltet seit ${-days} ${-days === 1 ? 'Tag' : 'Tagen'}`;
    else if (days === 0) rest = 'Heute';
    else rest = `noch ${days} ${days === 1 ? 'Tag' : 'Tage'}`;
  }
  return (
    <div>
      <p className="text-sm text-foreground">{formatDay(finding.shutdownDate)}</p>
      {rest && <p className={`text-xs ${urgent ? 'font-semibold text-danger' : 'text-muted'}`}>{urgent && '⚠ '}{rest}</p>}
    </div>
  );
}

export function ReplacementText({ finding }: { finding: Pick<DisplayableFinding, 'replacements'> }) {
  return <>{finding.replacements && finding.replacements.length > 0 ? finding.replacements.join(', ') : 'Kein Ersatz genannt'}</>;
}

export function LevelBadge({ level }: { level: AiModelLevel }) {
  const info = LEVELS[level];
  return (
    <>
      <span className={`inline-block px-2.5 py-0.5 text-xs font-medium rounded-full border ${
        level === 'CHECK' ? 'bg-warning/5 text-warning border-warning/20' : 'bg-background text-foreground border-border'
      }`}>
        {level === 'CHECK' && '⚠ '}{info.label}
      </span>
      <p className="text-xs text-muted mt-1">{info.hint}</p>
    </>
  );
}
