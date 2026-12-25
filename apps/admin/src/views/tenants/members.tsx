// The members of a tenant. "Sign in as" asks for a reason, then starts a support session: the
// staff API returns a one-time link into the workspace as that user, which opens in a new tab.
// The request names the staff member who opened the form and typed the reason. Should another one
// have signed in in another tab since, the API refuses it; `me` is then read again, which draws the
// pages anew without anything typed (`staff-session.ts`).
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
    onSuccess: ({ url }, _form, isMine) => {
      // Answered after somebody else signed in: the link is the first one's, not theirs to open.
      if (!isMine()) return;
      window.open(url, '_blank', 'noopener');
      setTarget(null);
      setReason('');
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (target && reason.trim() !== '') start.mutate(target);
  }

  if (tenant.members.length === 0) return <EmptyState title={t('members.none')} />;
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('members.name')}</TableHead>
            <TableHead>{t('members.email')}</TableHead>
            <TableHead>{t('members.joined')}</TableHead>
            {canSignInAs ? <TableHead /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tenant.members.map((member) => (
            <TableRow key={member.userId} data-member={member.email}>
              <TableCell>{member.name}</TableCell>
              <TableCell>{member.email}</TableCell>
              <TableCell>{new Date(member.joinedAt).toLocaleDateString(i18n.language)}</TableCell>
              {canSignInAs ? (
                <TableCell className="text-end">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      start.reset();
                      if (staffId !== null) setTarget({ member, staffId });
                    }}
                  >
                    {t('members.signInAs')}
                  </Button>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={target !== null} onOpenChange={(open) => (open ? null : setTarget(null))}>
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
    </>
  );
}
