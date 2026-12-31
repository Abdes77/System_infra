// One run in a drawer over the runs (`&run=<id>`): its steps in order with what each did, "cancel"
// while it goes on and "try again" when it failed (autobuild/steps/TUI04S14.md). What it reads and
// sends stands apart from what it draws.
//
// NOT FROM BLOCKS: module data and operations reach blocks with part 60.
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  toast,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import type { OwnWork } from '../../own-api';
import { type PageState, PageStateView } from '../settings/parts/PageFrame';
import { useReturnFocus } from '../settings/parts/return-focus';
import { type WorkflowProblem, workflowProblem } from './errors';
import { Duration, RecordLink, StatusBadge, When } from './parts';
import {
  ErrorWords,
  isOpen,
  type Run,
  StartedBy,
  type Step,
  StepName,
  stepWords,
} from './run-words';

export type RecordOfRun = NonNullable<Run['record']>;

export const RUNS_KEY = ['workflowRuns'] as const;
const runKey = (id: string) => ['workflowRun', id] as const;

/** A run that is not there, or no id of one. */
const isGone = (error: unknown): boolean =>
  errorCode(error) === 'NOT_FOUND' || errorCode(error) === 'VALIDATION';

/** The run the address names, with its steps. */
export function useRun(id: string | undefined) {
  const query = useQuery(
    {
      queryKey: runKey(id ?? ''),
      queryFn: () => api.workflows.runGet({ runId: id ?? '' }),
      enabled: id !== undefined,
      refetchOnMount: 'always',
      retry: false,
    },
    queryClient,
  );
  const gone = isGone(query.error);
  return { id, query, gone, data: gone ? undefined : query.data };
}

/** Whether the person of this page is still the one the server knows. */
export async function sameUser(work: OwnWork, userId: string): Promise<boolean> {
  const me = await work.ask(() => queryClient.fetchQuery({ ...meQuery(), staleTime: 0 }));
  return me.user.id === userId && work.cache.mine();
}

type Said = { kind: 'done' | 'over' | 'again' } | { kind: 'problem'; problem: WorkflowProblem };

/**
 * "Cancel" and "try again". One at a time, until the list and the run have been read again; after an
 * answer nothing is said or read once another person is signed in, and nothing is sent in their name.
 */
function useRunActions(work: OwnWork, userId: string, runId: string) {
  const { t } = useTranslation('workflows');
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  // False once the drawer is gone: what became of it is then said in a toast.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const textOf = (what: Said): string =>
    what.kind === 'problem'
      ? t(`callErrors.${what.problem}`)
      : t(`runs.said.${what.kind}` as const);

  /** The runs, this run, the counts of the settings page and the number at the menu. */
  const readAgain = () =>
    Promise.all([
      work.cache.invalidateQueries({ queryKey: RUNS_KEY }),
      work.cache.invalidateQueries({ queryKey: runKey(runId), exact: true }),
      work.cache.invalidateQueries({ queryKey: ['workflows'], exact: true }),
      work.cache.invalidateQueries({ queryKey: meQuery().queryKey, exact: true }),
    ]);

  const send = async (call: () => Promise<Said>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setSaid(null);
    let answer: Said;
    try {
      if (!(await sameUser(work, userId))) return;
      answer = await call();
    } catch (error) {
      answer = { kind: 'problem', problem: workflowProblem(error) };
    }
    if (!work.cache.mine()) return;
    setSaid(answer);
    if (!open.current) {
      if (answer.kind === 'problem') toast.error(textOf(answer));
      else toast.success(textOf(answer));
    }
    await readAgain();
    running.current = false;
    setBusy(false);
  };

  return {
    cancel: () =>
      void send(async () => {
        const { cancelled } = await work.api.workflows.cancel({ runId });
        return { kind: cancelled === 0 ? 'over' : 'done' };
      }),
    retry: () =>
      void send(async () => {
        await work.api.workflows.retry({ runId });
        return { kind: 'again' };
      }),
    busy,
    /** The run that was started again has ended: "it goes on" is not true any more. */
    ended: () => setSaid((now) => (now?.kind === 'again' ? null : now)),
    said: said ? { problem: said.kind === 'problem', text: textOf(said) } : null,
  };
}

function Question({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { t } = useTranslation(['workflows', 'common']);
  const focus = useReturnFocus();
  const button = 'h-11 sm:h-9';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent closeLabel={t('common:close')} className="bg-card" {...focus}>
        <DialogHeader>
          <DialogTitle>{t('runs.cancel.title')}</DialogTitle>
          <DialogDescription>{t('runs.cancel.text')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" className={button} onClick={onClose}>
            {t('runs.cancel.keep')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-action="confirm-cancel"
            className={button}
            onClick={onConfirm}
          >
            {t('runs.cancel.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 text-sm font-semibold wrap-anywhere">{children}</dd>
    </div>
  );
}

function StepItem({ step, record }: { step: Step; record: RecordOfRun | undefined }) {
  const { t } = useTranslation(['workflows', 'workflowEditor']);
  return (
    <li
      data-step={step.id}
      className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="m-0 min-w-0 text-sm font-bold wrap-anywhere">
          <StepName step={step} />
        </h3>
        <StatusBadge status={step.status} />
      </div>
      {step.startedAt ? (
        <p className="m-0 text-[13px] text-muted-foreground">
          {t('workflows:runs.columns.started')} <When iso={step.startedAt} />
          {step.finishedAt ? (
            <>
              {' · '}
              <Duration from={step.startedAt} to={step.finishedAt} />
            </>
          ) : null}
        </p>
      ) : null}
      {step.status === 'waiting' && step.waitUntil ? (
        <p data-slot="wakes" className="m-0 text-[13px] text-muted-foreground">
          {t('workflows:runs.wakes')} <When iso={step.waitUntil} />
        </p>
      ) : null}
      {stepWords(step).map((line) => (
        <p key={line.key} data-slot="output" className="m-0 text-sm">
          {t(line.key as 'workflows:runs.output.ai', { ...line.values })}
        </p>
      ))}
      {record ? (
        <p className="m-0 text-sm">
          <RecordLink record={record} />
        </p>
      ) : null}
      {step.errorCode ? (
        <p className="m-0 text-sm">
          <ErrorWords code={step.errorCode} />
        </p>
      ) : null}
    </li>
  );
}

function Details({ run, steps, records }: DetailsProps) {
  const { t } = useTranslation('workflows');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={run.status} />
        {run.status === 'paused' ? <span className="text-sm">{t('runs.paused')}</span> : null}
      </div>
      <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Fact label={t('runs.columns.startedBy')}>
          <StartedBy run={run} />
        </Fact>
        {run.record ? (
          <Fact label={t('runs.columns.record')}>
            <RecordLink record={run.record} />
          </Fact>
        ) : null}
        <Fact label={t('runs.columns.started')}>
          <When iso={run.startedAt} />
        </Fact>
        {run.finishedAt ? (
          <Fact label={t('runs.columns.duration')}>
            <Duration from={run.startedAt} to={run.finishedAt} />
          </Fact>
        ) : null}
      </dl>
      {run.errorCode ? (
        <p className="m-0 text-sm" data-slot="run-error">
          <ErrorWords code={run.errorCode} />
        </p>
      ) : null}
      <h2 className="m-0 text-base font-bold">{t('runs.steps')}</h2>
      {steps.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('runs.noSteps')}</p>
      ) : (
        <ol aria-label={t('runs.steps')} className="m-0 flex list-none flex-col gap-3 p-0">
          {steps.map((step) => {
            const written = step.output.recordId;
            return (
              <StepItem
                key={step.id}
                step={step}
                record={typeof written === 'string' ? records.get(written) : undefined}
              />
            );
          })}
        </ol>
      )}
    </>
  );
}

interface DetailsProps {
  run: Run;
  steps: Step[];
  /** The records the page knows, by id: what says the type of a record a step wrote. */
  records: ReadonlyMap<string, RecordOfRun>;
}

/** The body and the foot of the drawer of one run. */
function Content({
  loaded,
  records,
  work,
  userId,
}: {
  loaded: ReturnType<typeof useRun> & { id: string };
  records: ReadonlyMap<string, RecordOfRun>;
  work: OwnWork;
  userId: string;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  const { query, gone, data } = loaded;
  const { cancel, retry, busy, said, ended } = useRunActions(work, userId, loaded.id);
  const [asking, setAsking] = useState(false);
  const message = useRef<HTMLDivElement>(null);
  const status = data?.run.status;
  const open = status !== undefined && isOpen(status);
  const failed = status === 'failed';
  // Over meanwhile: the question is not asked any more.
  useEffect(() => {
    if (asking && !open) setAsking(false);
  }, [asking, open]);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) ended();
    wasOpen.current = open;
  });
  // The button that was pressed goes with the new status, and would take the focus with it.
  useEffect(() => {
    if (!said) return;
    message.current?.scrollIntoView({ block: 'nearest' });
    const active = document.activeElement;
    if (
      !busy &&
      (active === document.body || active?.getAttribute('data-slot') === 'sheet-content')
    ) {
      message.current?.focus();
    }
  }, [said, busy]);

  const state: PageState = gone
    ? { kind: 'empty', text: t('runs.gone') }
    : query.isError
      ? {
          kind: 'error',
          onRetry: () => void query.refetch(),
          ...(data ? { text: t('runs.stale') } : {}),
        }
      : data
        ? { kind: 'ready' }
        : { kind: 'loading' };

  const run = data?.run;
  // The record of the run itself is known as well as those of the list.
  const known = run?.record ? new Map(records).set(run.record.recordId, run.record) : records;
  const button = 'h-11 sm:h-9 aria-disabled:opacity-50';
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className={state.kind !== 'ready' && data ? 'mb-4' : undefined}>
          <PageStateView state={state} />
        </div>
        {/* What was read before stays in sight, and in place, while it cannot be read again. */}
        {data ? (
          <div className="flex flex-col gap-4">
            <Details run={data.run} steps={data.steps} records={known} />
          </div>
        ) : null}
      </div>
      {open || failed || busy || said ? (
        <SheetFooter className="gap-3 border-t p-6">
          <div ref={message} tabIndex={-1} data-slot="said" className="outline-none">
            <span role="status" className="block text-sm">
              {busy ? t('runs.working') : said && !said.problem ? said.text : ''}
            </span>
            {said?.problem ? (
              <Alert variant="destructive">
                <AlertDescription>{said.text}</AlertDescription>
              </Alert>
            ) : null}
          </div>
          {failed ? (
            <p className="m-0 text-[13px] text-muted-foreground">
              {t(run?.errorCode === 'account_waited' ? 'runs.retry.textSends' : 'runs.retry.text')}
            </p>
          ) : null}
          {open || failed ? (
            <div className="flex flex-wrap justify-end gap-2">
              {open ? (
                <Button
                  type="button"
                  variant="outline"
                  data-action="cancel-run"
                  className={button}
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) setAsking(true);
                  }}
                >
                  {t('runs.cancel.action')}
                </Button>
              ) : null}
              {failed ? (
                <Button
                  type="button"
                  data-action="retry"
                  className={button}
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) retry();
                  }}
                >
                  {t('common:tryAgain')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </SheetFooter>
      ) : null}
      {asking && open ? (
        <Question
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            cancel();
          }}
        />
      ) : null}
    </>
  );
}

export function RunDrawer({
  loaded,
  name,
  records,
  work,
  userId,
  onClose,
  onReturn,
}: {
  loaded: ReturnType<typeof useRun>;
  /** What the run's workflow is called, once the run or the list has been read. */
  name: string | undefined;
  records: ReadonlyMap<string, RecordOfRun>;
  work: OwnWork;
  userId: string;
  onClose: () => void;
  /** Gives the focus back to what opened the run. */
  onReturn: (runId: string) => void;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  const last = useRef('');
  const { id } = loaded;
  if (id !== undefined) last.current = id;
  return (
    <Sheet
      open={id !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="end"
        closeLabel={t('common:close')}
        className="w-full gap-0 sm:max-w-[480px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturn(last.current);
        }}
      >
        {/* The sheet keeps its own slot, by which others know a drawer. */}
        <div data-slot="run-drawer" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SheetHeader className="border-b p-6 pe-12">
            <SheetTitle className="text-lg font-bold wrap-anywhere">
              {name ? t('runs.one', { name }) : t('runs.oneUnnamed')}
            </SheetTitle>
            <SheetDescription>{t('runs.oneHelp')}</SheetDescription>
          </SheetHeader>
          {id !== undefined ? (
            <Content
              key={id}
              loaded={{ ...loaded, id }}
              records={records}
              work={work}
              userId={userId}
            />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
