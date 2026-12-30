// `/approvals/$id`: one approval, what it is about, who was asked, and the decision
// (autobuild/SPEC.md section 4.2). The notices of an approval link here. An approval that does not
// ask this person is the not-found page, which names nothing.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
  toast,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { meQuery, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { NotFound } from '../not-found';
import { PageFrame } from '../settings/parts/PageFrame';
import { useReturnFocus } from '../settings/parts/return-focus';
import { approvalHref, DECIDED_STATE, Due } from './ApprovalList';
import {
  type Approval,
  COMMENT_MAX,
  type Decision,
  isGone,
  useApproval,
  useDecide,
} from './approvals-data';
import { RecordLink, StatusBadge, When } from './parts';

type Me = { id: string; name: string; email: string };

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-xl border bg-card p-6 text-card-foreground"
    >
      <h2 id={id} className="text-base font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm font-semibold">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** Why nothing is asked of this person any more, or what is still waited for. */
function Outcome({ approval }: { approval: Approval }) {
  const { t, i18n } = useTranslation('workflows');
  const { state, myDecision, assignees } = approval;
  let text: string | null = null;
  if (state === 'cancelled') text = t('approvals.stopped');
  else if (state === 'open') text = myDecision ? t('approvals.waiting') : null;
  else if (!myDecision) {
    const way: Decision = state === 'approved' ? 'approve' : 'reject';
    const names = assignees
      .filter((person) => person.decision === way)
      .map((person) => person.name || t('approvals.someone'));
    if (names.length > 0) {
      text = t('approvals.decidedBy', { names: new Intl.ListFormat(i18n.language).format(names) });
    }
  }
  return text ? (
    <p data-slot="outcome" className="text-sm">
      {text}
    </p>
  ) : null;
}

/**
 * The server gives no name for a member who has none and for one who has left: both are "Someone",
 * but the reader, who is called as in the user menu.
 */
function People({ approval, me }: { approval: Approval; me: Me | undefined }) {
  const { t } = useTranslation('workflows');
  return (
    <ul className="flex flex-col divide-y">
      {approval.assignees.map((person) => {
        const own = person.id === me?.id;
        const name =
          person.name || (own ? me?.name || me?.email : undefined) || t('approvals.someone');
        return (
          <li key={person.id} data-person={person.id} className="flex flex-col gap-0.5 py-2">
            <span className="text-sm font-semibold">
              {own ? t('approvals.you', { name }) : name}
            </span>
            <span className="text-sm text-muted-foreground">
              {person.decision
                ? t(`approvals.decision.${person.decision}`)
                : t(`approvals.decision.${approval.state === 'open' ? 'pending' : 'none'}`)}
              {person.decidedAt ? (
                <>
                  {' · '}
                  <When iso={person.decidedAt} />
                </>
              ) : null}
            </span>
            {person.comment ? (
              <p className="text-sm break-words whitespace-pre-wrap">{person.comment}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DecideForm({
  pending,
  onDecide,
}: {
  pending: boolean;
  onDecide: (decision: Decision, comment: string) => void;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  const id = useId();
  const [comment, setComment] = useState('');
  const [asking, setAsking] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const dialogFocus = useReturnFocus();
  // Characters as the server counts them: a pair of UTF-16 units is one.
  const used = [...comment].length;
  const over = used > COMMENT_MAX;

  /** True when a press may go on; a comment that is too long takes the focus instead. */
  const ready = () => {
    if (over) field.current?.focus();
    return !over && !pending;
  };
  const button = 'h-11 aria-disabled:opacity-50 sm:h-9';

  return (
    <div data-slot="decide" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id} className="text-sm font-semibold">
          {t('approvals.comment.label')}
        </Label>
        <Textarea
          ref={field}
          id={id}
          name="comment"
          value={comment}
          aria-invalid={over || undefined}
          aria-describedby={`${id}-hint ${id}-used${over ? ` ${id}-error` : ''}`}
          onChange={(event) => setComment(event.target.value)}
        />
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {t('approvals.comment.hint')}
        </p>
        <p id={`${id}-used`} data-slot="used" className="text-[13px] text-muted-foreground">
          {t('approvals.comment.used', { used, max: COMMENT_MAX })}
        </p>
        {over ? (
          <p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
            {t('callErrors.too_long')}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          data-action="approve"
          aria-disabled={pending || over || undefined}
          className={button}
          onClick={() => {
            if (ready()) onDecide('approve', comment);
          }}
        >
          {t('approvals.approve')}
        </Button>
        <Button
          type="button"
          variant="outline"
          data-action="reject"
          aria-disabled={pending || over || undefined}
          className={button}
          onClick={() => {
            if (ready()) setAsking(true);
          }}
        >
          {t('approvals.reject')}
        </Button>
        <span role="status" className="sr-only">
          {pending ? t('common:saving') : ''}
        </span>
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent closeLabel={t('common:close')} className="bg-card" {...dialogFocus}>
          <DialogHeader>
            <DialogTitle>{t('approvals.confirm.title')}</DialogTitle>
            <DialogDescription>{t('approvals.confirm.text')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className={button}
              onClick={() => setAsking(false)}
            >
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-action="confirm-reject"
              className={button}
              onClick={() => {
                setAsking(false);
                onDecide('reject', comment);
              }}
            >
              {t('approvals.reject')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function One({ id }: { id: string }) {
  const { t } = useTranslation('workflows');
  const router = useRouter();
  const [work] = useState(ownWork);
  const me = useQuery(meQuery(), queryClient);
  const approval = useApproval(id);
  const { decide, pending, problem, gone } = useDecide(id, work, (decision) => {
    toast.success(t(`approvals.done.${decision}`));
    // Whoever has gone on to another page meanwhile is not fetched back to the list.
    if (router.state.location.pathname === approvalHref(id)) {
      router.history.push('/approvals', DECIDED_STATE);
    }
  });

  const data = approval.data;
  const asks = data?.state === 'open' && data.myDecision === null;
  const said = useRef<HTMLDivElement>(null);

  // What was refused is said by the form, which may be under a long list of people and a long
  // comment: into sight with it.
  useEffect(() => {
    if (problem) said.current?.scrollIntoView({ block: 'nearest' });
  }, [problem]);

  // After a conflict the form goes, and the focus with it: on to what happened.
  useEffect(() => {
    if (!problem || asks) return;
    if (document.activeElement === null || document.activeElement === document.body)
      said.current?.focus();
  }, [problem, asks]);

  if (gone || isGone(approval.error)) return <NotFound />;
  return (
    <div data-slot="approval-page">
      <PageFrame
        title={data?.title || t('approvals.untitled')}
        action={data ? <StatusBadge status={data.state} /> : null}
        state={
          data
            ? { kind: 'ready' }
            : approval.isError && !approval.isFetching
              ? { kind: 'error', onRetry: () => void approval.refetch() }
              : { kind: 'loading' }
        }
      >
        {data ? (
          <div className="flex flex-col gap-6">
            <Outcome approval={data} />
            <Card title={t('approvals.about')}>
              <dl className="grid gap-4 sm:grid-cols-2">
                {data.workflowName ? (
                  <Fact label={t('approvals.columns.workflow')}>{data.workflowName}</Fact>
                ) : null}
                {data.record ? (
                  <Fact label={t('approvals.columns.record')}>
                    <RecordLink record={data.record} />
                  </Fact>
                ) : null}
                <Fact label={t('approvals.columns.asked')}>
                  <When iso={data.createdAt} />
                </Fact>
                {data.dueAt ? (
                  <Fact label={t('approvals.columns.due')}>
                    <Due item={data} />
                  </Fact>
                ) : null}
              </dl>
            </Card>
            <Card title={t('approvals.assignees')}>
              <People approval={data} me={me.data?.user} />
            </Card>
            {problem ? (
              <div
                ref={said}
                tabIndex={-1}
                data-slot="problem"
                className="scroll-mt-20 outline-none"
              >
                <Alert variant="destructive">
                  <AlertDescription>{t(`callErrors.${problem}`)}</AlertDescription>
                </Alert>
              </div>
            ) : null}
            {asks ? <DecideForm pending={pending} onDecide={decide} /> : null}
          </div>
        ) : null}
      </PageFrame>
    </div>
  );
}

export function ApprovalPage() {
  const { id = '' } = useParams({ strict: false }) as { id?: string };
  // Another approval is another page: nothing typed or said goes over to it.
  return <One key={id} id={id} />;
}
