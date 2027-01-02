import { ApiError } from '@/lib/api';
import type { Translation } from '@/lib/i18n';
import { team } from '@/lib/i18n/messages/team';
import type { TeamInvitation, TeamMember, TeamRole } from '@/lib/types';

type Texts = Translation<(typeof team)['de']>;

export const ROLES: readonly TeamRole[] = ['OWNER', 'ADMIN', 'MEMBER'];

export const ROLE_HINTS = { OWNER: 'ownerHint', ADMIN: 'adminHint', MEMBER: 'memberHint' } as const;

const ERRORS = {
  role_forbidden: 'errorRoleForbidden',
  team_forbidden: 'errorTeamForbidden',
  last_owner: 'errorLastOwner',
  already_member: 'errorAlreadyMember',
  invitation_exists: 'errorInvitationExists',
  member_not_found: 'errorMemberNotFound',
  invitation_not_found: 'errorInvitationNotFound',
  invalid_request: 'errorInvalidRequest',
  team_unavailable: 'errorTeamUnavailable',
} as const;

/** The `error` value of a failed team request. */
export function teamErrorCode(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const value = error.code ?? (error.details as { error?: unknown } | undefined)?.error;
  return typeof value === 'string' ? value : undefined;
}

export function teamErrorText(t: Texts, code: string | undefined, fallback: string): string {
  return code && Object.prototype.hasOwnProperty.call(ERRORS, code) ? t[ERRORS[code as keyof typeof ERRORS]] : fallback;
}

export function memberName(member: TeamMember): string {
  return [member.firstName, member.lastName].filter(Boolean).join(' ') || member.username;
}

export function isExpired(invitation: TeamInvitation): boolean {
  return invitation.status === 'EXPIRED' || Date.parse(invitation.expiresAt) <= Date.now();
}
