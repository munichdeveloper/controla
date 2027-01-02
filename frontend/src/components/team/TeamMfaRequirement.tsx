'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getTeamMembers, getTeamSecurity, updateTeamSecurity } from '@/lib/api';
import { usePermissions } from '@/lib/auth/permissions';
import { useMessages } from '@/lib/i18n';
import { team } from '@/lib/i18n/messages/team';
import { TeamDialog } from './TeamDialog';
import { teamErrorCode, teamErrorText } from './teamTexts';

const BUTTON = 'rounded-lg border border-border px-4 py-2 font-medium hover:bg-soft disabled:opacity-50';

/** "Require 2FA for everyone". Render only with security.mfa-enforce. */
export function TeamMfaRequirement() {
  const t = useMessages(team);
  const { team: canManage } = usePermissions();
  const queryClient = useQueryClient();
  const setting = useQuery({ queryKey: ['team', 'security'], queryFn: getTeamSecurity, retry: false });
  // Same query as the member list; only owners need it, for the number in the dialog.
  const members = useQuery({ queryKey: ['team', 'members'], queryFn: getTeamMembers, retry: false, enabled: canManage });
  /** The value to be confirmed, null without an open dialog. */
  const [next, setNext] = useState<boolean | null>(null);
  const [failure, setFailure] = useState<{ code?: string } | null>(null);
  const [pending, setPending] = useState(false);

  const required = setting.data?.mfaRequired;
  // A backend without the field offers nothing to show or change.
  if (setting.data && typeof required !== 'boolean') return null;

  const without = members.data?.filter((member) => member.status === 'ACTIVE' && member.twoFactorEnabled !== true).length;

  const save = async () => {
    if (next === null || pending) return;
    setPending(true);
    setFailure(null);
    try {
      await updateTeamSecurity(next);
      queryClient.setQueryData(['team', 'security'], { mfaRequired: next });
    } catch (error) {
      setFailure({ code: teamErrorCode(error) });
    } finally {
      setPending(false);
      setNext(null);
    }
  };

  return (
    <section className="mb-8" aria-labelledby="team-mfa-title">
      <h2 id="team-mfa-title" className="mb-3 text-lg font-semibold">{t.mfaTitle}</h2>
      {failure && (failure.code === 'own_mfa_required' ? (
        <p role="alert" className="mb-3 text-danger">
          {t.errorOwnMfaRequired}{' '}
          <Link href="/settings/security" className="font-medium underline">{t.mfaOwnSetup}</Link>
        </p>
      ) : <p role="alert" className="mb-3 text-danger">{teamErrorText(t, failure.code, t.actionFailed)}</p>)}
      {setting.data ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 text-sm">
          <div className="min-w-0">
            <p className="text-muted">{t.mfaDescription}</p>
            <p className="mt-1 font-medium">{required ? t.mfaRequired : t.mfaOptional}</p>
          </div>
          {canManage && (
            <button type="button" role="switch" aria-checked={required} aria-labelledby="team-mfa-title"
              // Enabling waits for the members, whose number the confirmation names.
              disabled={pending || (!required && without === undefined)}
              onClick={() => { setFailure(null); setNext(!required); }}
              className={`relative h-6 w-11 shrink-0 rounded-full border border-border transition-colors disabled:opacity-50 ${
                required ? 'bg-primary' : 'bg-soft'
              }`}>
              <span aria-hidden="true" className={`absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-card shadow transition-transform ${
                required ? 'translate-x-5' : ''
              }`} />
            </button>
          )}
        </div>
      ) : setting.isError ? (
        <div>
          <p role="alert" className="text-danger">{teamErrorText(t, teamErrorCode(setting.error), t.mfaFailed)}</p>
          <button type="button" disabled={setting.isFetching} onClick={() => void setting.refetch()}
            className={`mt-3 ${BUTTON}`}>{t.retry}</button>
        </div>
      ) : <p role="status" className="text-muted">{t.mfaLoading}</p>}
      {next !== null && (
        <TeamDialog title={next ? t.mfaEnableTitle : t.mfaDisableTitle}
          text={next ? t.mfaEnableText(without ?? 0) : t.mfaDisableText}
          cancelLabel={t.cancel} pending={pending}
          confirmLabel={pending ? t.saving : next ? t.mfaEnable : t.mfaDisable}
          onCancel={() => setNext(null)} onConfirm={() => void save()} />
      )}
    </section>
  );
}
