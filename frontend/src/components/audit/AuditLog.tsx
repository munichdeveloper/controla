'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ApiError, auditEventsCsvUrl, getAuditEvents, getInstances } from '@/lib/api';
import { useMessages } from '@/lib/i18n';
import { formatDateTimeMedium } from '@/lib/i18n/format';
import { audit } from '@/lib/i18n/messages/audit';
import { useLicense } from '@/lib/license/LicenseContext';
import { FEATURES } from '@/lib/license/features';
import type { AuditEvent, AuditFilters, InstanceSummary } from '@/lib/types';
import {
  actionLabel, AUDIT_ACTIONS, AuditView, CSV_LIMIT, daysAgo, isDefaultFilter, PAGE_SIZE, periodOf, Range, readView,
  resultLabel, toDay, viewQuery,
} from './auditLog';

const FIELD = 'mt-1 block w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-foreground';
const BUTTON = 'rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft disabled:opacity-50';
const RANGES = [['7d', 'last7'], ['30d', 'last30'], ['90d', 'last90'], ['365d', 'last365'], ['custom', 'custom']] as const;

// The label does not wrap the select, so the options do not become part of its name.
function SelectField({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0 text-sm text-muted">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={FIELD} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  );
}

/** A day input; keeps partial input and reports only cleared or complete days. */
function DayField({ label, value, onCommit }: { label: string; value: string; onCommit: (day: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <label className="min-w-0 text-sm text-muted">
      {label}
      <input type="date" className={FIELD} value={draft} onChange={(event) => {
        const day = event.target.value;
        setDraft(day);
        // Typing a year passes through 0002, 0020 and 0202; those are not meant yet.
        if (day === '' || /^[1-9]\d{3}-/.test(day)) onCommit(day);
      }} />
    </label>
  );
}

/** Applied with Enter, the button or when leaving the field, not on every key. */
function UserFilter({ value, onCommit }: { value: string; onCommit: (user: string) => void }) {
  const t = useMessages(audit);
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commit = () => { if (draft.trim() !== value) onCommit(draft.trim()); };
  return (
    <form className="flex min-w-0 items-end gap-2" onSubmit={(event) => { event.preventDefault(); commit(); }}>
      <label className="min-w-0 flex-1 text-sm text-muted">
        {t.user}
        <input type="text" className={FIELD} value={draft} placeholder={t.userPlaceholder} autoComplete="off"
          onChange={(event) => setDraft(event.target.value)} onBlur={commit} />
      </label>
      <button type="submit" className={BUTTON}>{t.apply}</button>
    </form>
  );
}

function Filters({ view, instances, onChange }: {
  view: AuditView; instances: InstanceSummary[]; onChange: (changes: Partial<AuditView>) => void;
}) {
  const t = useMessages(audit);
  const selectRange = (range: Range) => onChange(range === 'custom'
    ? { range, start: toDay(daysAgo(30)), end: toDay(new Date()) }
    : { range, start: '', end: '' });
  // A value from the address stays selected even if the list does not contain it.
  const unknownAction = view.action && !(AUDIT_ACTIONS as readonly string[]).includes(view.action);
  const unknownInstance = view.instanceId && !instances.some((instance) => instance.id === view.instanceId);

  return (
    <section aria-label={t.filters} className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <SelectField label={t.range} value={view.range} onChange={(range) => selectRange(range as Range)}>
        {RANGES.map(([value, label]) => <option key={value} value={value}>{t[label]}</option>)}
      </SelectField>
      <UserFilter value={view.user} onCommit={(user) => onChange({ user })} />
      <SelectField label={t.event} value={view.action} onChange={(action) => onChange({ action })}>
        <option value="">{t.allEvents}</option>
        {AUDIT_ACTIONS.map((action) => <option key={action} value={action}>{t[action]}</option>)}
        {unknownAction && <option value={view.action}>{view.action}</option>}
      </SelectField>
      <SelectField label={t.instance} value={view.instanceId} onChange={(instanceId) => onChange({ instanceId })}>
        <option value="">{t.allInstances}</option>
        {instances.map((instance) => <option key={instance.id} value={instance.id}>{instance.name}</option>)}
        {unknownInstance && <option value={view.instanceId}>{view.instanceId}</option>}
      </SelectField>
      {view.range === 'custom' && <>
        <DayField label={t.start} value={view.start} onCommit={(start) => onChange({ start })} />
        <DayField label={t.end} value={view.end} onCommit={(end) => onChange({ end })} />
      </>}
    </section>
  );
}

// Cards on small screens, a table from lg on. The roles keep the table semantics in both layouts.
function Events({ events, instances }: { events: AuditEvent[]; instances: InstanceSummary[] }) {
  const t = useMessages(audit);
  const cell = 'flex min-w-0 justify-between gap-4 py-1 [overflow-wrap:anywhere] lg:table-cell lg:px-3 lg:py-3';
  const label = (text: string) => <span aria-hidden="true" className="shrink-0 text-muted lg:hidden">{text}</span>;
  const head = [t.time, t.user, t.event, t.target, t.result, t.ip];

  return (
    <table role="table" className="block w-full text-sm lg:table">
      <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
        <tr role="row" className="text-left text-muted">
          {head.map((text) => <th key={text} role="columnheader" scope="col" className="px-3 py-2 font-medium">{text}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block space-y-3 lg:table-row-group">
        {events.map((entry, index) => {
          const instance = instances.find((item) => item.id === entry.targetId);
          return (
            <tr key={index} role="row"
              className="block rounded-xl border border-border bg-card p-4 align-top lg:table-row lg:rounded-none lg:border-x-0 lg:border-b-0">
              <td role="cell" className={cell}>{label(t.time)}<span>{formatDateTimeMedium(new Date(entry.occurredAt))}</span></td>
              <td role="cell" className={cell}>{label(t.user)}<span>{entry.userName || entry.subject || '–'}</span></td>
              <td role="cell" className={cell}>
                {label(t.event)}
                <span className="min-w-0 text-right lg:text-left">
                  <span className="block">{actionLabel(t, entry.action)}</span>
                  {entry.detail && <span className="block text-muted">{entry.detail}</span>}
                </span>
              </td>
              <td role="cell" className={cell}>
                {label(t.target)}
                {instance
                  ? <Link href={`/instances/${encodeURIComponent(instance.id)}`} className="text-primary hover:underline">{instance.name}</Link>
                  : <span>{entry.targetId || '–'}</span>}
              </td>
              <td role="cell" className={cell}>
                {label(t.result)}
                <span className={entry.result === 'SUCCESS' ? undefined : 'font-medium text-danger'}>{resultLabel(t, entry.result)}</span>
              </td>
              <td role="cell" className={cell}>{label(t.ip)}<span className="font-mono">{entry.ip || '–'}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Audit log of the tenant. Render only with security.audit-log. */
export function AuditLog() {
  const t = useMessages(audit);
  const router = useRouter();
  const pathname = usePathname();
  const view = readView(useSearchParams());
  const { isFeatureEnabled } = useLicense();
  const includeArchived = isFeatureEnabled(FEATURES.INSTANCES_ARCHIVE) || isFeatureEnabled(FEATURES.INSTANCES_DELETE);

  // Fixed per filter, so that paging does not move a relative period.
  const period = useMemo(() => periodOf(view.range, view.start, view.end), [view.range, view.start, view.end]);
  const filters: AuditFilters = { ...period, user: view.user, action: view.action, instanceId: view.instanceId };
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['auditEvents', filters, view.page],
    queryFn: () => getAuditEvents(filters, view.page - 1, PAGE_SIZE),
    retry: false,
  });
  const { data: instances = [] } = useQuery({
    queryKey: ['instances', { includeArchived }],
    queryFn: () => getInstances(includeArchived),
  });

  const show = (next: AuditView) => {
    const query = viewQuery(next);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  if (error instanceof ApiError && error.status === 403) {
    return <p role="alert" className="text-danger">{t.forbidden}</p>;
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <Filters view={view} instances={instances} onChange={(changes) => show({ ...view, ...changes, page: 1 })} />
      {error ? (
        <div>
          <p role="alert" className="text-danger">{t.failed}</p>
          <button type="button" onClick={() => void refetch()} disabled={isFetching} className={`mt-3 ${BUTTON}`}>{t.retry}</button>
        </div>
      ) : !data ? <p role="status" className="text-muted">{t.loading}</p> : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted">{t.total(data.total)}</p>
            <div className="flex flex-wrap items-center gap-3">
              {data.total > CSV_LIMIT && <p className="text-sm text-muted">{t.csvLimit}</p>}
              <a href={auditEventsCsvUrl(filters)} download className={BUTTON}>{t.download}</a>
            </div>
          </div>
          {data.total === 0 ? <p className="text-muted">{isDefaultFilter(view) ? t.empty : t.noMatches}</p> : (
            <>
              <Events events={data.events} instances={instances} />
              <nav aria-label={t.pagination} className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <button type="button" className={BUTTON} disabled={view.page <= 1}
                  onClick={() => show({ ...view, page: Math.min(view.page - 1, pages) })}>{t.previous}</button>
                <span className="text-sm text-muted">{t.pageOf(view.page, pages)}</span>
                <button type="button" className={BUTTON} disabled={view.page >= pages}
                  onClick={() => show({ ...view, page: view.page + 1 })}>{t.next}</button>
              </nav>
            </>
          )}
        </>
      )}
    </>
  );
}
