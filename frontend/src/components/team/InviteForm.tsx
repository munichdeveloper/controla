'use client';

import { useId, useState, type FormEvent } from 'react';
import { useMessages } from '@/lib/i18n';
import { team } from '@/lib/i18n/messages/team';
import type { TeamRole } from '@/lib/types';
import { ROLE_HINTS, ROLES } from './teamTexts';

const FIELD = 'mt-1 block w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-foreground';

export function InviteForm({ pending, onInvite }: {
  pending: boolean;
  /** Resolves to true once the invitation is sent; the form is then cleared. */
  onInvite: (email: string, role: TeamRole) => Promise<boolean>;
}) {
  const t = useMessages(team);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('MEMBER');
  const [sending, setSending] = useState(false);
  const emailId = useId();
  const roleId = useId();
  const hintId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    const sent = await onInvite(email.trim(), role);
    setSending(false);
    if (!sent) return;
    setEmail('');
    setRole('MEMBER');
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
      <div className="min-w-0 text-sm text-muted">
        <label htmlFor={emailId}>{t.email}</label>
        <input id={emailId} type="email" required autoComplete="off" value={email}
          onChange={(event) => setEmail(event.target.value)} className={FIELD} />
      </div>
      <div className="min-w-0 text-sm text-muted">
        <label htmlFor={roleId}>{t.role}</label>
        <select id={roleId} aria-describedby={hintId} value={role}
          onChange={(event) => setRole(event.target.value as TeamRole)} className={FIELD}>
          {ROLES.map((value) => <option key={value} value={value}>{t[value]}</option>)}
        </select>
      </div>
      <button type="submit" disabled={pending}
        className="rounded-lg bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50">
        {sending ? t.sending : t.sendInvitation}
      </button>
      <p id={hintId} className="text-sm text-muted sm:col-span-3">{t[ROLE_HINTS[role]]}</p>
    </form>
  );
}
