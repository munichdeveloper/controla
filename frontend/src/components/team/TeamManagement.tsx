'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createTeamInvitation, getTeamInvitations, getTeamMembers, revokeTeamInvitation, updateTeamMember,
} from '@/lib/api';
import { useAuth } from '@/lib/auth/AuthContext';
import { usePermissions } from '@/lib/auth/permissions';
import { useMessages } from '@/lib/i18n';
import { formatDay } from '@/lib/i18n/format';
import { team } from '@/lib/i18n/messages/team';
import type { TeamInvitation, TeamMember, TeamMemberChange, TeamRole } from '@/lib/types';
import { InviteForm } from './InviteForm';
import { TeamDialog } from './TeamDialog';
import { TeamMembers } from './TeamMembers';
import { isExpired, memberName, ROLE_HINTS, ROLES, teamErrorCode, teamErrorText } from './teamTexts';

const SECTION = 'mb-8';
const HEADING = 'mb-3 text-lg font-semibold';
const BUTTON = 'rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft disabled:opacity-50';

type Area = 'members' | 'invite' | 'invitations';
type Confirmation =
  | { kind: 'role'; member: TeamMember; role: TeamRole }
  | { kind: 'deactivate'; member: TeamMember }
  | { kind: 'revoke'; invitation: TeamInvitation };

function LoadFailure({ message, retryLabel, busy, onRetry }: {
  message: string; retryLabel: string; busy: boolean; onRetry: () => void;
}) {
  return (
    <div className="mb-3">
      <p role="alert" className="text-danger">{message}</p>
      <button type="button" disabled={busy} onClick={onRetry} className={`mt-3 ${BUTTON}`}>{retryLabel}</button>
    </div>
  );
}

/** Team of the tenant. Render only with security.roles. */
export function TeamManagement() {
  const t = useMessages(team);
  const { user, logout } = useAuth();
  // `team`: owners. `write` without `team`: admins. Neither: read-only, who must not ask for invitations.
  const { team: canManage, write } = usePermissions();
  const showInvitations = canManage || write;
  const queryClient = useQueryClient();
  const members = useQuery({ queryKey: ['team', 'members'], queryFn: getTeamMembers, retry: false });
  const invitations = useQuery({
    queryKey: ['team', 'invitations'], queryFn: getTeamInvitations, retry: false, enabled: showInvitations,
  });
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [failure, setFailure] = useState<{ area: Area; code?: string } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const reload = () => queryClient.invalidateQueries({ queryKey: ['team'] });

  /** Runs one change at a time; a failure keeps the shown lists as they are. */
  const run = async (area: Area, action: () => Promise<void>) => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setFailure(null);
    setSentTo(null);
    try {
      await action();
      return true;
    } catch (error) {
      setFailure({ area, code: teamErrorCode(error) });
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const isSelf = (member: TeamMember) => member.username === user?.username;

  const change = (member: TeamMember, next: TeamMemberChange) => run('members', async () => {
    await updateTeamMember(member.userId, next);
    // The sessions of the changed person have ended, including this one.
    if (isSelf(member)) await logout();
    else await reload();
  });

  const invite = (email: string, role: TeamRole) => run('invite', async () => {
    const invitation = await createTeamInvitation(email, role);
    setSentTo(invitation.email || email);
    await reload();
  });

  const confirm = async () => {
    if (!confirmation) return;
    if (confirmation.kind === 'role') await change(confirmation.member, { role: confirmation.role });
    else if (confirmation.kind === 'deactivate') await change(confirmation.member, { status: 'INACTIVE' });
    else await run('invitations', async () => {
      await revokeTeamInvitation(confirmation.invitation.id);
      await reload();
    });
    setConfirmation(null);
  };

  const dialogTexts = () => {
    if (!confirmation) return null;
    if (confirmation.kind === 'revoke') {
      return { title: t.revokeDialogTitle, text: t.revokeDialogText(confirmation.invitation.email), confirmLabel: t.revoke };
    }
    const name = memberName(confirmation.member);
    const self = isSelf(confirmation.member);
    if (confirmation.kind === 'deactivate') {
      return {
        title: t.deactivateDialogTitle,
        text: self ? t.ownDeactivateDialogText(name) : t.deactivateDialogText(name),
        confirmLabel: t.deactivate,
      };
    }
    const role = t[confirmation.role];
    return {
      title: t.roleDialogTitle,
      text: self ? t.ownRoleDialogText(name, role) : t.roleDialogText(name, role),
      confirmLabel: t.changeRole,
    };
  };
  const dialog = dialogTexts();

  const actionError = (area: Area) => failure?.area === area && (
    <p role="alert" className="mb-3 text-danger">{teamErrorText(t, failure.code, t.actionFailed)}</p>
  );

  return (
    <>
      <section className={SECTION} aria-labelledby="team-roles-title">
        <h2 id="team-roles-title" className={HEADING}>{t.rolesTitle}</h2>
        <dl className="grid gap-2 text-sm">
          {ROLES.map((role) => (
            <div key={role} className="sm:flex sm:gap-3">
              <dt className="shrink-0 font-medium sm:w-24">{t[role]}</dt>
              <dd className="text-muted">{t[ROLE_HINTS[role]]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={SECTION} aria-labelledby="team-members-title">
        <h2 id="team-members-title" className={HEADING}>{t.members}</h2>
        {actionError('members')}
        {members.isError && (
          <LoadFailure message={teamErrorText(t, teamErrorCode(members.error), t.membersFailed)} retryLabel={t.retry}
            busy={members.isFetching} onRetry={() => void members.refetch()} />
        )}
        {members.data ? <>
          {members.data.length === 1 && <p className="mb-3 text-muted">{t.alone}</p>}
          <TeamMembers members={members.data} ownUsername={user?.username} canManage={canManage} pending={pending}
            onRole={(member, role) => setConfirmation({ kind: 'role', member, role })}
            onDeactivate={(member) => setConfirmation({ kind: 'deactivate', member })}
            onReactivate={(member) => void change(member, { status: 'ACTIVE' })} />
        </> : !members.isError && <p role="status" className="text-muted">{t.membersLoading}</p>}
      </section>

      {canManage && (
        <section className={SECTION} aria-labelledby="team-invite-title">
          <h2 id="team-invite-title" className={HEADING}>{t.invite}</h2>
          {actionError('invite')}
          <InviteForm pending={pending} onInvite={invite} />
          <p role="status" className="mt-3 text-primary [overflow-wrap:anywhere]">{sentTo && t.sent(sentTo)}</p>
        </section>
      )}

      {showInvitations && (
        <section className={SECTION} aria-labelledby="team-invitations-title">
          <h2 id="team-invitations-title" className={HEADING}>{t.invitations}</h2>
          {actionError('invitations')}
          {invitations.isError && (
            <LoadFailure message={teamErrorText(t, teamErrorCode(invitations.error), t.invitationsFailed)}
              retryLabel={t.retry} busy={invitations.isFetching} onRetry={() => void invitations.refetch()} />
          )}
          {invitations.data ? invitations.data.length === 0 ? <p className="text-muted">{t.noInvitations}</p> : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {invitations.data.map((invitation) => (
                <li key={invitation.id} className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{invitation.email}</span>
                    <span className="block text-muted">
                      {t[invitation.role]} · {t.validUntil(formatDay(new Date(invitation.expiresAt)))}
                    </span>
                    {isExpired(invitation) && <span className="block font-medium text-danger">{t.expired}</span>}
                  </div>
                  {canManage && (
                    <button type="button" disabled={pending} className={`self-start sm:self-auto ${BUTTON}`}
                      onClick={() => setConfirmation({ kind: 'revoke', invitation })}>{t.revoke}</button>
                  )}
                </li>
              ))}
            </ul>
          ) : !invitations.isError && <p role="status" className="text-muted">{t.invitationsLoading}</p>}
        </section>
      )}

      {dialog && (
        <TeamDialog title={dialog.title} text={dialog.text} cancelLabel={t.cancel} pending={pending}
          confirmLabel={pending ? t.saving : dialog.confirmLabel}
          onCancel={() => setConfirmation(null)} onConfirm={() => void confirm()} />
      )}
    </>
  );
}
