'use client';

import { useMessages } from '@/lib/i18n';
import { formatDay } from '@/lib/i18n/format';
import { team } from '@/lib/i18n/messages/team';
import type { TeamMember, TeamRole } from '@/lib/types';
import { memberName, ROLES } from './teamTexts';

// Cards on small screens, a table from lg on. The roles keep the table semantics in both layouts.
export function TeamMembers({ members, ownUsername, canManage, pending, onRole, onDeactivate, onReactivate }: {
  members: TeamMember[];
  ownUsername?: string;
  canManage: boolean;
  pending: boolean;
  onRole: (member: TeamMember, role: TeamRole) => void;
  onDeactivate: (member: TeamMember) => void;
  onReactivate: (member: TeamMember) => void;
}) {
  const t = useMessages(team);
  const cell = 'flex min-w-0 items-center justify-between gap-4 py-1 [overflow-wrap:anywhere] lg:table-cell lg:px-3 lg:py-3';
  const label = (text: string) => <span aria-hidden="true" className="shrink-0 text-muted lg:hidden">{text}</span>;
  const head = [t.member, t.role, t.status, t.twoFactor, t.since, ...(canManage ? [t.actions] : [])];

  return (
    <table role="table" className="block w-full text-sm lg:table">
      <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
        <tr role="row" className="text-left text-muted">
          {head.map((text) => <th key={text} role="columnheader" scope="col" className="px-3 py-2 font-medium">{text}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block space-y-3 lg:table-row-group">
        {members.map((member) => {
          const name = memberName(member);
          const known = member.twoFactorEnabled !== null;
          return (
            <tr key={member.id} role="row"
              className="block rounded-xl border border-border bg-card p-4 align-middle lg:table-row lg:rounded-none lg:border-x-0 lg:border-b-0">
              <td role="cell" className="block min-w-0 pb-2 [overflow-wrap:anywhere] lg:table-cell lg:px-3 lg:py-3">
                <span className="font-medium">{name}</span>
                {member.username === ownUsername && (
                  <span className="ml-2 inline-block rounded-full border border-primary/30 px-2 text-xs text-primary">{t.you}</span>
                )}
                <span className="block text-muted">{member.email}</span>
              </td>
              <td role="cell" className={cell}>
                {label(t.role)}
                {canManage ? (
                  // Stays on the stored role until the list is reloaded, so cancelling changes nothing.
                  <select aria-label={t.roleOf(name)} value={member.role} disabled={pending}
                    onChange={(event) => onRole(member, event.target.value as TeamRole)}
                    className="min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-foreground disabled:opacity-50">
                    {ROLES.map((role) => <option key={role} value={role}>{t[role]}</option>)}
                  </select>
                ) : <span>{t[member.role]}</span>}
              </td>
              <td role="cell" className={cell}>{label(t.status)}<span>{t[member.status]}</span></td>
              <td role="cell" className={known ? cell : 'hidden lg:table-cell'}>
                {known && <>{label(t.twoFactor)}<span>{member.twoFactorEnabled ? t.twoFactorOn : t.twoFactorOff}</span></>}
              </td>
              <td role="cell" className={cell}>
                {label(t.since)}<span>{member.joinedAt ? formatDay(new Date(member.joinedAt)) : '–'}</span>
              </td>
              {canManage && (
                <td role="cell" className="block pt-2 lg:table-cell lg:px-3 lg:py-3">
                  <button type="button" disabled={pending}
                    onClick={() => (member.status === 'ACTIVE' ? onDeactivate(member) : onReactivate(member))}
                    className="rounded-lg border border-border px-3 py-2 font-medium hover:bg-soft disabled:opacity-50">
                    {member.status === 'ACTIVE' ? t.deactivate : t.reactivate}
                  </button>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
