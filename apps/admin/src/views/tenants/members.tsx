// The members of a tenant. "Sign in as" asks for a reason, then starts a support session: the
// staff API returns a one-time link into the workspace as that user, which opens in a new tab.
// The request names the staff member who opened the form and typed the reason. Should another one
// have signed in in another tab since, the API refuses it; `me` is then read again, which draws the
// pages anew without anything typed (`staff-session.ts`).
// "Remove authenticator" (right `tenants.write`) helps a person who lost their phone and backup
// codes. The list does not say who has one, so the button does not either; the answer does.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { sameSession } from '../../staff-session';
import { ConfirmDialog, issueText, REFUSALS, useMay } from '../page-parts';
import { useSameStaff } from '../same-staff';
import { EmptyState } from '../shell';

type Member = TenantDetail['members'][number];

export function MembersTab({
  tenant,
  canSignInAs,
  staffId,
}: {
  tenant: TenantDetail;
  canSignInAs: boolean;
  /** Who is signed in to the console, as the page knows it. */
  staffId: string | null;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  /** The member of the open form, and the staff member who opened it. */
  const [target, setTarget] = useState<{ member: Member; staffId: string } | null>(null);
  const [reason, setReason] = useState('');
  const start = useMutation({
    mutationFn: (form: { member: Member; staffId: string }) =>
      api.support.start({
        tenantId: tenant.id,
        userId: form.member.userId,
        reason: reason.trim(),
        staffId: form.staffId,
      }),
    onMutate: sameSession,
    onError: (error) => {
      if (errorCode(error) === 'CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
      }
    },
    onSuccess: async ({ url }, form, isMine) => {
      // Answered after somebody else signed in, here or in another tab: the link is the first
      // one's, not theirs to open. So who is signed in is asked again, not read from the page.
      if (!isMine()) return;
      const now = await queryClient.fetchQuery({ ...meQuery(), staleTime: 0 });
      if (now.staffId !== form.staffId) return;
      window.open(url, '_blank', 'noopener');
      show(null);
    },
  });

  const mayRemove = useMay('tenants.write');
  /** The member of the open question about their authenticator. */
  const [removing, setRemoving] = useState<Member | null>(null);
  const [problem, setProblem] = useState<string>();
  /** What the last removal answered. */
  const [said, setSaid] = useState('');
  const sameStaff = useSameStaff(removing !== null);
  const nameOf = (member: Member) => member.name || member.email;

  async function removeAuthenticator(member: Member): Promise<void> {
    setProblem(undefined);
    const isMine = sameSession();
    try {
      await sameStaff();
      const { removed } = await api.signin.authenticatorRemove({
        tenantId: tenant.id,
        userId: member.userId,
      });
      if (!isMine()) return;
      setRemoving(null);
      setSaid(
        t(removed ? 'members.removeAuthDone' : 'members.removeAuthNone', { name: nameOf(member) }),
      );
    } catch (error) {
      // Without a refusal the answer was lost, and it may have been removed all the same.
      const words = REFUSALS.has(errorCode(error) ?? '')
        ? issueText('members', error).problem
        : null;
      setProblem(t(words ?? 'members.removeAuthUnsure'));
    }
  }

  /** Opens the form of a member, or closes it; what was typed before is gone either way. */
  function show(next: typeof target) {
    setTarget(next);
    setReason('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (target && reason.trim() !== '') start.mutate(target);
  }

  if (tenant.members.length === 0) return <EmptyState title={t('members.none')} />;
  return (
    <>
      <p role="status" className={said ? 'm-0 text-sm' : 'sr-only'}>
        {said}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('members.name')}</TableHead>
            <TableHead>{t('members.email')}</TableHead>
            <TableHead>{t('members.joined')}</TableHead>
            {canSignInAs || mayRemove ? <TableHead /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tenant.members.map((member) => (
            <TableRow key={member.userId} data-member={member.email}>
              <TableCell>{member.name}</TableCell>
              <TableCell>{member.email}</TableCell>
              <TableCell>{new Date(member.joinedAt).toLocaleDateString(i18n.language)}</TableCell>
              {canSignInAs || mayRemove ? (
                <TableCell className="text-end">
                  <div className="flex flex-wrap justify-end gap-2">
                    {canSignInAs ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-md:min-h-11"
                        disabled={staffId === null}
                        onClick={() => {
                          start.reset();
                          if (staffId !== null) show({ member, staffId });
                        }}
                      >
                        {t('members.signInAs')}
                      </Button>
                    ) : null}
                    {mayRemove ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-md:min-h-11"
                        aria-label={t('members.removeAuthFor', { name: nameOf(member) })}
                        onClick={() => {
                          setProblem(undefined);
                          setSaid('');
                          setRemoving(member);
                        }}
                      >
                        {t('members.removeAuth')}
                      </Button>
                    ) : null}
                  </div>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={target !== null} onOpenChange={(open) => (open ? null : show(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t('members.signInTitle', { email: target?.member.email })}</DialogTitle>
              <DialogDescription>{t('members.signInDescription')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="support-reason">{t('members.reason')}</Label>
              <Input
                id="support-reason"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            {start.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {t('members.signInFailed')}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={start.isPending || reason.trim() === ''}>
                {t('members.signInSubmit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        title={t('members.removeAuthTitle', { name: removing ? nameOf(removing) : '' })}
        text={t('members.removeAuthText', {
          name: removing ? nameOf(removing) : '',
          email: removing?.email ?? '',
          workspace: tenant.name,
        })}
        confirm={t('members.removeAuth')}
        destructive
        problem={problem}
        onConfirm={() => (removing ? removeAuthenticator(removing) : undefined)}
        onClose={() => setRemoving(null)}
      />
    </>
  );
}
