// More people are in the workspace than its next offer allows (TOF1S09c): both numbers, and for whoever
// manages the members the people and the open invitations, each with the button that takes one away. The
// words and the questions are those of the page of the members. Both calls also work while the
// workspace is read-only.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { problemOf } from '@erp/ui/problem';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { type api, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { Question } from '../question';

type Listing = Awaited<ReturnType<typeof api.members.list>>;
type Member = Listing['members'][number];

const KEY = ['members'] as const;
const PROBLEMS = {
  NOT_FOUND: 'notFound',
  FORBIDDEN: 'forbidden',
  'VALIDATION:self': 'self',
  'VALIDATION:last_admin': 'lastAdmin',
  'VALIDATION:exceeds_own_rights': 'exceeds',
} as const;

export function MakeRoom({
  used,
  limit,
  mayManage,
  userId,
  onChanged,
}: {
  /** The members and the open invitations. */
  used: number;
  limit: number;
  mayManage: boolean;
  userId: string | undefined;
  /** Reads the status anew: with enough room the next offer fits. */
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation(['billing', 'shell']);
  const [work] = useState(ownWork);
  const listing = useQuery(
    { queryKey: KEY, queryFn: () => work.api.members.list(), enabled: mayManage },
    queryClient,
  );
  const [removing, setRemoving] = useState<Member>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const sending = useRef(false);
  const numbers = useRef<HTMLParagraphElement>(null);
  const nameOf = (member: Member) => member.name || member.email;

  const change = async (run: () => Promise<unknown>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await run();
    } catch (error) {
      if (work.cache.mine()) setProblem(problemOf(error, PROBLEMS).key);
    } finally {
      setRemoving(undefined);
      await Promise.all([work.cache.invalidateQueries({ queryKey: KEY }), onChanged()]);
      sending.current = false;
      setBusy(false);
      // The row is gone with its button; with enough room the button to go on takes the focus.
      const active = document.activeElement;
      if (!active?.isConnected || active === document.body) numbers.current?.focus();
    }
  };

  const data = listing.data;
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-3" data-slot="make-room">
      <p ref={numbers} tabIndex={-1} role="status" className="m-0 font-medium outline-none">
        {t('next.tooMany', { used, limit })}
      </p>
      {mayManage ? (
        <p className="m-0">{t('next.makeRoom')}</p>
      ) : (
        <p className="m-0">{t('next.askManager')}</p>
      )}
      {problem ? (
        <p role="alert" className="m-0 text-destructive">
          {t(`shell:members.errors.${problem}`)}
        </p>
      ) : null}
      {mayManage && !data ? (
        <p role="status" className="m-0 text-muted-foreground">
          {t(listing.isError ? 'shell:members.loadFailed' : 'shell:members.loading')}
        </p>
      ) : null}
      {mayManage && listing.isError ? (
        <Button type="button" variant="outline" onClick={() => void listing.refetch()}>
          {t('page.tryAgain')}
        </Button>
      ) : null}
      {data ? (
        <>
          <ul
            className="m-0 flex w-full list-none flex-col gap-2 p-0"
            aria-label={t('shell:members.membersHeading')}
          >
            {data.members.map((member) => (
              <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {nameOf(member)}
                  {member.userId === userId ? ` (${t('shell:members.you')})` : ''}
                </span>
                {member.userId === userId ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="max-md:min-h-11 aria-disabled:opacity-50"
                    aria-disabled={busy || undefined}
                    aria-label={t('next.removeOne', { name: nameOf(member) })}
                    onClick={() => (busy ? null : setRemoving(member))}
                  >
                    {t('shell:members.remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {data.invitations.length > 0 ? (
            <ul
              className="m-0 flex w-full list-none flex-col gap-2 p-0"
              aria-label={t('shell:members.invitationsHeading')}
            >
              {data.invitations.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="min-w-0 break-words">
                    {t('next.invited', { email: invitation.email })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="max-md:min-h-11 aria-disabled:opacity-50"
                    aria-disabled={busy || undefined}
                    aria-label={t('next.revokeOne', { email: invitation.email })}
                    onClick={() =>
                      void change(() =>
                        work.api.members.revokeInvitation({ invitationId: invitation.id }),
                      )
                    }
                  >
                    {t('shell:members.revoke')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      {removing ? (
        <Question
          title={t('shell:members.removeTitle', { name: nameOf(removing) })}
          text={t('shell:members.removeText', { name: nameOf(removing) })}
          confirm={t('shell:members.remove')}
          busy={busy}
          onConfirm={() => void change(() => work.api.members.remove({ userId: removing.userId }))}
          onClose={() => setRemoving(undefined)}
          opener={() => numbers.current}
        />
      ) : null}
    </div>
  );
}
