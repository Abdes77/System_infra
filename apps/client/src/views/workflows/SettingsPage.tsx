// `/settings/workflows`: the published workflows, how often they ran and failed in seven days, what
// is used of the plan's limits, and "cancel all open runs" of one workflow
// (autobuild/archive/TUI04/steps/TUI04S12.md). Who may open it stands in `data-in-access.ts`; everyone else gets
// the not-found page and no call is made. What it reads and does stands apart from what it draws.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, ownWork, sameUser } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { canOpenBuilder } from '../builder-access';
import { NotFound } from '../not-found';
import { pageAllowed, workflowsPage } from '../settings/data-in-access';
import { usePhone } from '../settings/parts/controls';
import { PageFrame, PageStateView } from '../settings/parts/PageFrame';
import { Addresses, addressesHref } from './Addresses';
import { type WorkflowProblem, workflowProblem } from './errors';
import { AppLink } from './parts';
import { Usage } from './Usage';

type Workflow = Awaited<ReturnType<typeof api.workflows.list>>['items'][number];

const LIST_KEY = ['workflows'] as const;

const listQuery = () => ({ queryKey: LIST_KEY, queryFn: () => api.workflows.list() });

/** The route's data loader: the list before the page shows, for who may open it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.locked || !pageAllowed(workflowsPage, me)) return;
  await loadFresh(LIST_KEY, () => client.prefetchQuery(listQuery()));
}

/** The published workflows and what they used; read again whenever the tab is seen again. */
function useWorkflows() {
  return useQuery(
    {
      ...listQuery(),
      // The loader has just read it, or left its error here for the page.
      refetchOnMount: false,
      retryOnMount: false,
      refetchOnWindowFocus: 'always',
    },
    queryClient,
  );
}

/**
 * Cancels every open run of one workflow. The workflow stays `busy` until the list has been read
 * again. Nothing is sent in the name of another person who has signed in since, and after an answer
 * nothing is said or read for him.
 */
function useCancelAll(
  work: OwnWork,
  userId: string,
  said: (workflow: Workflow, cancelled: number) => void,
) {
  // Drops a second press at once, before the menu is drawn as busy.
  const running = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState<ReadonlyMap<string, WorkflowProblem>>(new Map());

  const problemOf = (id: string, problem: WorkflowProblem | null) =>
    setProblems((before) => {
      const next = new Map(before);
      if (problem) next.set(id, problem);
      else next.delete(id);
      return next;
    });

  /** The list, and the number of approvals at the menu: those of a cancelled run are gone too. */
  const readAgain = () => {
    void work.cache.invalidateQueries({ queryKey: meQuery().queryKey, exact: true });
    return work.cache.invalidateQueries({ queryKey: LIST_KEY, exact: true });
  };

  const cancel = async (workflow: Workflow) => {
    const { id } = workflow;
    if (running.current.has(id)) return;
    running.current.add(id);
    setBusy(new Set(running.current));
    problemOf(id, null);
    try {
      if (!(await sameUser(work, userId))) return;
      const { cancelled } = await work.api.workflows.cancel({ workflowId: id });
      if (!work.cache.mine()) return;
      said(workflow, cancelled);
      await readAgain();
    } catch (error) {
      if (!work.cache.mine()) return;
      problemOf(id, workflowProblem(error));
      // Some of the runs may have been cancelled before it failed: what stands now is read.
      await readAgain();
    }
    running.current.delete(id);
    setBusy(new Set(running.current));
  };

  return { cancel, busy, problems };
}

const runsHref = (id: string, failed = false) =>
  `/settings/workflows/runs?workflow=${encodeURIComponent(id)}${failed ? '&status=failed' : ''}`;

interface RowProps {
  workflow: Workflow;
  busy: boolean;
  problem: WorkflowProblem | undefined;
  /** The button of the row's menu, which gets the focus back after the question. */
  menu: (button: HTMLButtonElement | null) => void;
  onAsk: () => void;
}

const nameOf = (workflow: Workflow) => workflow.name || workflow.key;

function RowMenu({ workflow, busy, menu, onAsk }: Omit<RowProps, 'problem'>) {
  const { t } = useTranslation('workflows');
  const off = busy || workflow.open === 0;
  const router = useRouter();
  // The question, or the drawer, takes the focus: the menu must not take it back while it opens.
  const asking = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={menu}
          type="button"
          variant="ghost"
          size="icon"
          data-slot="workflow-menu"
          className="shrink-0 max-sm:size-11"
          aria-label={t('settings.actions', { name: nameOf(workflow) })}
        >
          <span aria-hidden="true">⋯</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (asking.current) event.preventDefault();
          asking.current = false;
        }}
      >
        {workflow.triggerKind === 'webhook' ? (
          <DropdownMenuItem
            data-action="addresses"
            className="max-sm:min-h-11"
            onSelect={() => {
              asking.current = true;
              router.history.push(addressesHref(workflow.id));
            }}
          >
            {t('addresses.action')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          data-action="cancel-all"
          className="max-sm:min-h-11"
          aria-disabled={off || undefined}
          onSelect={(event) => {
            if (off) {
              event.preventDefault();
              return;
            }
            asking.current = true;
            onAsk();
          }}
        >
          {t('settings.cancel.action')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What became of "cancel all", at the workflow it was asked for, and brought into sight. */
function Said({ busy, problem }: Pick<RowProps, 'busy' | 'problem'>) {
  const { t } = useTranslation('workflows');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem) box.current?.scrollIntoView({ block: 'nearest' });
  }, [problem]);
  return (
    <>
      <span role="status" className="block text-[13px] text-muted-foreground">
        {busy ? t('settings.cancel.busy') : ''}
      </span>
      {problem ? (
        <div ref={box} data-slot="problem" className="scroll-mt-20">
          <Alert variant="destructive">
            <AlertDescription>{t(`callErrors.${problem}`)}</AlertDescription>
          </Alert>
        </div>
      ) : null}
    </>
  );
}

function useWords() {
  const { t, i18n } = useTranslation('workflows');
  const format = new Intl.NumberFormat(i18n.language);
  return {
    t,
    number: (value: number) => format.format(value),
    trigger: (workflow: Workflow) => t(`settings.trigger.${workflow.triggerKind}`),
    state: (workflow: Workflow) => (
      <Badge variant={workflow.enabled ? 'default' : 'outline'}>
        {t(workflow.enabled ? 'settings.on' : 'settings.off')}
      </Badge>
    ),
  };
}

function Card(props: RowProps) {
  const { t, number, trigger, state } = useWords();
  const { workflow } = props;
  const name = nameOf(workflow);
  const said = { name, number: number(workflow.runs7d) };
  const failed = { name, number: number(workflow.failed7d) };
  return (
    <li
      data-workflow={workflow.id}
      className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-sm font-bold wrap-anywhere">{name}</h3>
        {state(workflow)}
      </div>
      <p className="text-sm text-muted-foreground">
        {t('settings.columns.trigger')}: {trigger(workflow)}
      </p>
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col items-start text-sm">
          <AppLink href={runsHref(workflow.id)}>{t('settings.card.runs', said)}</AppLink>
          <AppLink href={runsHref(workflow.id, true)}>{t('settings.card.failed', failed)}</AppLink>
          <span>{t('settings.card.open', { number: number(workflow.open) })}</span>
        </div>
        <RowMenu {...props} />
      </div>
      <Said busy={props.busy} problem={props.problem} />
    </li>
  );
}

function Row(props: RowProps) {
  const { t, number, trigger, state } = useWords();
  const { workflow } = props;
  const name = nameOf(workflow);
  return (
    <TableRow data-workflow={workflow.id}>
      <th scope="row" className="min-w-40 p-3 text-start align-middle text-sm wrap-anywhere">
        <span className="font-semibold">{name}</span>
        <Said busy={props.busy} problem={props.problem} />
      </th>
      <TableCell className="p-3 whitespace-normal">{trigger(workflow)}</TableCell>
      <TableCell className="p-3">{state(workflow)}</TableCell>
      <TableCell className="p-3">
        <AppLink
          href={runsHref(workflow.id)}
          label={t('settings.card.runsOf', { name, number: number(workflow.runs7d) })}
        >
          {number(workflow.runs7d)}
        </AppLink>
      </TableCell>
      <TableCell className="p-3">
        <AppLink
          href={runsHref(workflow.id, true)}
          label={t('settings.card.failedOf', { name, number: number(workflow.failed7d) })}
        >
          {number(workflow.failed7d)}
        </AppLink>
      </TableCell>
      <TableCell className="p-3">{number(workflow.open)}</TableCell>
      <TableCell className="p-3 text-end">
        <RowMenu {...props} />
      </TableCell>
    </TableRow>
  );
}

const COLUMNS = ['name', 'trigger', 'state', 'runs', 'failed', 'open', 'actions'] as const;

function List({
  workflows,
  work,
  userId,
}: {
  workflows: Workflow[];
  work: OwnWork;
  userId: string;
}) {
  const { t, number } = useWords();
  const phone = usePhone();
  const title = useId();
  const menus = useRef(new Map<string, HTMLButtonElement>());
  const [asking, setAsking] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  const { cancel, busy, problems } = useCancelAll(work, userId, (workflow, cancelled) => {
    toast.success(
      cancelled === 0
        ? t('settings.cancel.none', { name: nameOf(workflow) })
        : t('settings.cancel.done', {
            count: cancelled,
            number: number(cancelled),
            name: nameOf(workflow),
          }),
    );
  });
  const question = workflows.find((w) => w.id === asking);
  // The workflow was unpublished while the question stood: it is not asked again if it returns.
  useEffect(() => {
    if (asking !== null && !question) setAsking(null);
  }, [asking, question]);

  const row = (workflow: Workflow): RowProps => ({
    workflow,
    busy: busy.has(workflow.id),
    problem: problems.get(workflow.id),
    menu: (button) => {
      if (button) menus.current.set(workflow.id, button);
      else menus.current.delete(workflow.id);
    },
    onAsk: () => {
      asked.current = workflow.id;
      setAsking(workflow.id);
    },
  });

  return (
    <section aria-labelledby={title} className="flex flex-col gap-3">
      <h2 id={title} className="text-base font-bold">
        {t('settings.list.title')}
      </h2>
      <PageStateView
        state={
          workflows.length === 0
            ? { kind: 'empty', text: t('settings.list.empty') }
            : { kind: 'ready' }
        }
      >
        {phone ? (
          <ul className="flex flex-col gap-3">
            {workflows.map((workflow) => (
              <Card key={workflow.id} {...row(workflow)} />
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border bg-card p-6 text-card-foreground">
            <Table aria-labelledby={title}>
              <TableHeader>
                <TableRow>
                  {COLUMNS.map((column) => (
                    <TableHead key={column} className={TABLE_HEAD_CLASS}>
                      {column === 'actions' ? (
                        <span className="sr-only">{t('settings.columns.actions')}</span>
                      ) : (
                        t(`settings.columns.${column}`)
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {workflows.map((workflow) => (
                  <Row key={workflow.id} {...row(workflow)} />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PageStateView>
      <Question
        workflow={question}
        number={number}
        onClose={() => setAsking(null)}
        onReturn={() => {
          const button = menus.current.get(asked.current ?? '');
          if (button) button.focus();
          else focusTitle();
        }}
        onConfirm={(workflow) => {
          setAsking(null);
          void cancel(workflow);
        }}
      />
    </section>
  );
}

function Question({
  workflow,
  number,
  onClose,
  onReturn,
  onConfirm,
}: {
  workflow: Workflow | undefined;
  number: (value: number) => string;
  onClose: () => void;
  onReturn: () => void;
  onConfirm: (workflow: Workflow) => void;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  const button = 'h-11 sm:h-9';
  return (
    <Dialog
      open={workflow !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('common:close')}
        className="bg-card"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturn();
        }}
      >
        {workflow ? (
          <>
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">
                {t('settings.cancel.title', { name: nameOf(workflow) })}
              </DialogTitle>
              <DialogDescription>
                {t('settings.cancel.text', {
                  count: workflow.open,
                  number: number(workflow.open),
                })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" className={button} onClick={onClose}>
                {t('settings.cancel.keep')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-action="confirm-cancel"
                className={button}
                onClick={() => onConfirm(workflow)}
              >
                {t('settings.cancel.action')}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const focusTitle = () =>
  document.querySelector<HTMLElement>('[data-slot="workflows-title"]')?.focus();

/** The list could not be read again: what stands here may be old. */
function Stale({ waiting, onRetry }: { waiting: boolean; onRetry: () => void }) {
  const { t } = useTranslation(['workflows', 'common']);
  const button = useRef<HTMLButtonElement>(null);
  // It goes once the list is read, and the pressed button with it: the title takes the focus.
  useLayoutEffect(() => {
    const own = button.current;
    return () => {
      if (own !== null && document.activeElement === own) focusTitle();
    };
  }, []);
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant="destructive">
        <AlertDescription>{t('settings.stale')}</AlertDescription>
      </Alert>
      <Button
        ref={button}
        type="button"
        variant="outline"
        className="h-11 sm:h-9"
        aria-disabled={waiting || undefined}
        onClick={() => {
          if (!waiting) onRetry();
        }}
      >
        {t('common:tryAgain')}
      </Button>
    </div>
  );
}

function Workflows({ me }: { me: PageMe }) {
  const { t } = useTranslation('workflows');
  const [work] = useState(ownWork);
  const list = useWorkflows();
  // The module or the right is gone since `me` was read: nothing of the workflows is named.
  const code = errorCode(list.error);
  if (code === 'NOT_FOUND' || code === 'FORBIDDEN') return <NotFound />;
  const data = list.data;
  return (
    <div data-slot="workflows-page">
      <PageFrame
        title={t('settings.title')}
        titleSlot="workflows-title"
        help={t('settings.help')}
        action={
          me.features.includes('builder') && canOpenBuilder(me.grants) ? (
            <AppLink href="/builder">{t('settings.builder')}</AppLink>
          ) : null
        }
        state={
          data
            ? { kind: 'ready' }
            : list.isError && !list.isFetching
              ? { kind: 'error', onRetry: () => void list.refetch() }
              : { kind: 'loading' }
        }
      >
        {data ? (
          <div className="flex flex-col gap-6">
            {list.isRefetchError ? (
              <Stale waiting={list.isFetching} onRetry={() => void list.refetch()} />
            ) : null}
            <Usage usage={data.usage} enabled={data.items.filter((w) => w.enabled).length} />
            <List workflows={data.items} work={work} userId={me.user.id} />
            <Addresses
              workflows={data.items}
              enabled={me.features.includes('workflows.incoming')}
              work={work}
              userId={me.user.id}
            />
          </div>
        ) : null}
      </PageFrame>
    </div>
  );
}

export function SettingsPage() {
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) return null;
  if (!pageAllowed(workflowsPage, me.data)) return <NotFound />;
  return <Workflows me={me.data} />;
}
