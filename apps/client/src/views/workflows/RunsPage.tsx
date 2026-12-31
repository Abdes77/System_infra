// `/settings/workflows/runs`: the runs of the workflows, newest first, filtered by the address
// (`?workflow=&status=`), with one of them in a drawer (`&run=`; autobuild/archive/TUI04/steps/TUI04S14.md). Who
// may open it is who may open Settings, Workflows. While a shown run goes on, what is shown is read
// again every ten seconds, as long as the tab is seen and the same person is signed in. What it
// reads stands apart from what it draws.
//
// NOT FROM BLOCKS: Workflow runs: runs are module data, "cancel" and "try again" its operations;
// they reach blocks with part 60. The block `list` reads records only.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, ownWork, sameUser } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { formatWhen } from '../settings/connections';
import { pageAllowed, workflowsPage } from '../settings/data-in-access';
import { SELECT_CLASS, usePhone } from '../settings/parts/controls';
import { PageFrame, type PageState, PageStateView } from '../settings/parts/PageFrame';
import { AppLink, Duration, RecordLink, StatusBadge, When } from './parts';
import { type RecordOfRun, RUNS_KEY, RunDrawer, useRun } from './RunDrawer';
import {
  ErrorWords,
  isOpen,
  RUN_STATUS_FILTER,
  type Run,
  type RunStatus,
  StartedBy,
} from './run-words';

const ADDRESS = '/settings/workflows/runs';
const REFRESH_MS = 10_000;

const LIST_KEY = ['workflows'] as const;
const listQuery = () => ({ queryKey: LIST_KEY, queryFn: () => api.workflows.list() });

/** The route's data loader: only what no filter changes, the workflows the filter offers. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.locked || !pageAllowed(workflowsPage, me)) return;
  await loadFresh(LIST_KEY, () => client.prefetchQuery(listQuery()));
}

/** What the address says is shown; a value that names nothing is as if it were not there. */
export interface Shown {
  workflow?: string | undefined;
  status?: RunStatus | undefined;
  run?: string | undefined;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const idOf = (value: unknown): string | undefined =>
  typeof value === 'string' && ID.test(value) ? value : undefined;

export function shownOf(search: Record<string, unknown>): Shown {
  return {
    workflow: idOf(search.workflow),
    status: RUN_STATUS_FILTER.find((status) => status === search.status),
    run: idOf(search.run),
  };
}

export function runsAddress({ workflow, status, run }: Shown): string {
  const query = new URLSearchParams();
  if (workflow) query.set('workflow', workflow);
  if (status) query.set('status', status);
  if (run) query.set('run', run);
  const text = query.toString();
  return text ? `${ADDRESS}?${text}` : ADDRESS;
}

function useRuns({ workflow, status }: Shown) {
  return useInfiniteQuery(
    {
      queryKey: [...RUNS_KEY, workflow ?? null, status ?? null],
      queryFn: ({ pageParam }) =>
        api.workflows.runs({
          ...(workflow ? { workflowId: workflow } : {}),
          ...(status ? { status } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
      initialPageParam: null as string | null,
      getNextPageParam: (last) => last.nextCursor,
      refetchOnMount: 'always',
    },
    queryClient,
  );
}

/**
 * Calls `refresh` every ten seconds while `active`, the tab is seen and the person who opened the
 * page is still the one signed in, which is asked before every time.
 */
function useRefresh(active: boolean, work: OwnWork, userId: string, refresh: () => unknown) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState === 'hidden' || !work.cache.mine()) return;
      busy = true;
      try {
        if ((await sameUser(work, userId)) && !stopped) await latest.current();
      } catch {
        // No answer now: the next time asks again.
      }
      busy = false;
    };
    const timer = setInterval(() => void tick(), REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active, work, userId]);
}

interface ViewProps {
  runs: Run[];
  open: (run: Run) => void;
  /** What the workflow of a run is called. */
  nameOf: (run: Run) => string;
}

/** The name of the workflow, as the button that opens the run. */
function Opener({ run, open, nameOf }: { run: Run } & Omit<ViewProps, 'runs'>) {
  const { t, i18n } = useTranslation('workflows');
  const name = nameOf(run);
  return (
    <button
      type="button"
      data-action="open-run"
      className="cursor-pointer rounded-xs text-start font-semibold underline underline-offset-4 outline-none wrap-anywhere focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-10"
      aria-label={t('runs.open', { name, time: formatWhen(run.startedAt, i18n.language) })}
      onClick={() => open(run)}
    >
      {name}
    </button>
  );
}

function Status({ run }: { run: Run }) {
  const { t } = useTranslation('workflows');
  return (
    <>
      <StatusBadge status={run.status} />
      {run.status === 'paused' ? (
        <span className="block text-[13px] text-muted-foreground">{t('runs.paused')}</span>
      ) : null}
    </>
  );
}

function Cards({ runs, open, nameOf }: ViewProps) {
  return (
    <ul className="flex flex-col gap-3">
      {runs.map((run) => (
        <li
          key={run.id}
          data-run={run.id}
          className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-4 text-card-foreground"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="m-0 min-w-0 text-sm">
              <Opener run={run} open={open} nameOf={nameOf} />
            </h2>
            <div className="text-end">
              <Status run={run} />
            </div>
          </div>
          <p className="m-0 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            <StartedBy run={run} />
            <When iso={run.startedAt} />
            <Duration from={run.startedAt} to={run.finishedAt} />
          </p>
          {run.record ? (
            <p className="m-0 text-sm">
              <RecordLink record={run.record} />
            </p>
          ) : null}
          {run.errorCode ? (
            <p className="m-0 text-sm">
              <ErrorWords code={run.errorCode} />
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const COLUMNS = [
  'workflow',
  'startedBy',
  'record',
  'status',
  'started',
  'duration',
  'error',
] as const;

function Rows({ runs, open, nameOf, labelledBy }: ViewProps & { labelledBy: string }) {
  const { t } = useTranslation('workflows');
  return (
    <div className="rounded-xl border bg-card p-6 text-card-foreground">
      <Table aria-labelledby={labelledBy}>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableHead key={column} className={TABLE_HEAD_CLASS}>
                {t(`runs.columns.${column}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => (
            <TableRow key={run.id} data-run={run.id}>
              <TableCell className="min-w-32 p-3 whitespace-normal">
                <Opener run={run} open={open} nameOf={nameOf} />
              </TableCell>
              <TableCell className="p-3 whitespace-normal">
                <StartedBy run={run} />
              </TableCell>
              <TableCell className="p-3 whitespace-normal">
                <RecordLink record={run.record} />
              </TableCell>
              <TableCell className="p-3 whitespace-normal">
                <Status run={run} />
              </TableCell>
              <TableCell className="p-3">
                <When iso={run.startedAt} />
              </TableCell>
              <TableCell className="p-3">
                <Duration from={run.startedAt} to={run.finishedAt} />
              </TableCell>
              <TableCell className="min-w-40 p-3 whitespace-normal">
                {run.errorCode ? <ErrorWords code={run.errorCode} /> : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Filters({
  shown,
  workflows,
  runs,
  onChange,
}: {
  shown: Shown;
  /** The published ones; undefined while they could not be read. */
  workflows: { id: string; key: string; name: string }[] | undefined;
  runs: Run[];
  onChange: (next: Shown) => void;
}) {
  const { t } = useTranslation('workflows');
  const id = useId();
  // A workflow that is no longer published stays chosen, under the name its runs carry.
  const gone = shown.workflow && !workflows?.some((w) => w.id === shown.workflow);
  const goneName = runs.find((run) => run.workflowId === shown.workflow)?.workflowName;
  const pill = (status: RunStatus | undefined, label: string) => (
    <Button
      key={status ?? 'all'}
      type="button"
      size="sm"
      variant={shown.status === status ? 'default' : 'outline'}
      aria-pressed={shown.status === status}
      data-filter={status ?? 'all'}
      className="rounded-full max-sm:h-10"
      onClick={() => onChange({ ...shown, status })}
    >
      {label}
    </Button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col items-start gap-1">
        <label htmlFor={id} className="text-sm font-semibold">
          {t('runs.filter.workflow')}
        </label>
        <select
          id={id}
          data-slot="workflow-filter"
          className={`${SELECT_CLASS} max-sm:h-11 sm:max-w-xs`}
          value={shown.workflow ?? ''}
          onChange={(event) => onChange({ ...shown, workflow: event.target.value || undefined })}
        >
          <option value="">{t('runs.filter.allWorkflows')}</option>
          {workflows?.map((workflow) => (
            <option key={workflow.id} value={workflow.id}>
              {workflow.name || workflow.key}
            </option>
          ))}
          {gone ? (
            <option value={shown.workflow}>
              {!workflows
                ? goneName || t('runs.filter.unknown')
                : goneName
                  ? t('runs.filter.goneNamed', { name: goneName })
                  : t('runs.filter.gone')}
            </option>
          ) : null}
        </select>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would need a legend in sight. */}
      <div role="group" aria-label={t('runs.filter.status')} className="flex flex-wrap gap-2">
        {pill(undefined, t('runs.filter.all'))}
        {RUN_STATUS_FILTER.map((status) => pill(status, t(`status.${status}`)))}
      </div>
    </div>
  );
}

/**
 * What stands over the runs when something could not be read. It stays in the page once that is
 * over, so that the focus of "Try again" is not lost with it.
 */
function Kept({ state }: { state: PageState }) {
  return (
    <div className={state.kind === 'ready' ? undefined : 'pb-4'}>
      <PageStateView state={state} />
    </div>
  );
}

const focusTitle = () => document.querySelector<HTMLElement>('[data-slot="runs-title"]')?.focus();

function Runs({ me }: { me: PageMe }) {
  const { t } = useTranslation('workflows');
  const router = useRouter();
  const phone = usePhone();
  const title = useId();
  const [work] = useState(ownWork);
  const shown = shownOf(useSearch({ strict: false }) as Record<string, unknown>);
  // Read by the loader, or its error left here; it only names the workflows.
  const published = useQuery(
    { ...listQuery(), refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const list = useRuns(shown);
  const loaded = useRun(shown.run);
  const runs = list.data?.pages.flatMap((page) => page.items) ?? [];
  const run = loaded.data?.run;
  useRefresh(
    runs.some((r) => isOpen(r.status)) || (run !== undefined && isOpen(run.status)),
    work,
    me.user.id,
    () =>
      Promise.all([
        // A page that is on its way ("load more") is not broken off.
        list.refetch({ cancelRefetch: false }),
        ...(shown.run ? [loaded.query.refetch({ cancelRefetch: false })] : []),
      ]),
  );

  const box = useRef<HTMLDivElement>(null);
  // Each choice of the filters is a list of its own: what is on its way for one is not the other's.
  const filters = runsAddress({ ...shown, run: undefined });
  /** The list "Load more" was pressed for last, and how many rows it had. */
  const pressed = useRef<{ filters: string; rows: number } | null>(null);
  // Drops a second press at once, before the button is drawn as busy: it would ask again.
  const loadingMore = useRef(new Set<string>());
  const loadMore = () => {
    if (loadingMore.current.has(filters)) return;
    loadingMore.current.add(filters);
    pressed.current = { filters, rows: runs.length };
    void list.fetchNextPage().finally(() => loadingMore.current.delete(filters));
  };
  // The button goes with the last page and would take the focus with it: on to the first new row.
  useEffect(() => {
    const before = pressed.current;
    if (before === null || (before.filters === filters && runs.length <= before.rows)) return;
    pressed.current = null;
    const first = runs[before.rows];
    if (before.filters !== filters || list.hasNextPage || !first) return;
    // Somebody who went on elsewhere meanwhile stays there.
    if (document.activeElement !== document.body) return;
    box.current?.querySelector<HTMLElement>(`[data-run="${first.id}"] button`)?.focus();
  });

  // The module or the right is gone since `me` was read: nothing of the runs is named.
  const code = errorCode(list.error);
  if (code === 'NOT_FOUND' || code === 'FORBIDDEN') return <NotFound />;

  const records = new Map<string, RecordOfRun>(
    runs.flatMap((r) => (r.record ? [[r.record.recordId, r.record] as const] : [])),
  );
  const workflows = published.data?.items;
  const nameOf = (r: Run): string => {
    if (r.workflowName) return r.workflowName;
    const one = workflows?.find((w) => w.id === r.workflowId);
    return one ? one.name || one.key : t(workflows ? 'runs.filter.gone' : 'runs.filter.unknown');
  };
  const inList = runs.find((r) => r.id === shown.run);
  const openRun = (r: Run) => router.history.push(runsAddress({ ...shown, run: r.id }));
  const filtered = shown.workflow !== undefined || shown.status !== undefined;

  return (
    <div data-slot="runs-page">
      <PageFrame
        title={t('runs.title')}
        titleSlot="runs-title"
        help={t('runs.help')}
        action={<AppLink href="/settings/workflows">{t('runs.back')}</AppLink>}
      >
        <div className="flex flex-col gap-4">
          <Filters
            shown={shown}
            workflows={workflows}
            runs={runs}
            onChange={(next) => router.history.replace(runsAddress({ ...next, run: undefined }))}
          />
          <div>
            <Kept
              state={
                published.data
                  ? { kind: 'ready' }
                  : published.isError && !published.isFetching
                    ? {
                        kind: 'error',
                        text: t('runs.filter.failed'),
                        onRetry: () => void published.refetch(),
                      }
                    : { kind: 'loading' }
              }
            />
            <Kept
              state={
                list.isRefetchError
                  ? { kind: 'error', text: t('runs.stale'), onRetry: () => void list.refetch() }
                  : { kind: 'ready' }
              }
            />
            <h2 id={title} className="sr-only">
              {t('runs.list')}
            </h2>
            <PageStateView
              state={
                !list.data
                  ? list.isError && !list.isFetching
                    ? { kind: 'error', onRetry: () => void list.refetch() }
                    : { kind: 'loading' }
                  : runs.length === 0 && !list.hasNextPage
                    ? { kind: 'empty', text: t(filtered ? 'runs.noneFiltered' : 'runs.none') }
                    : { kind: 'ready' }
              }
            >
              <div ref={box} className="flex flex-col items-start gap-4">
                <div className="w-full">
                  {phone ? (
                    <Cards runs={runs} open={openRun} nameOf={nameOf} />
                  ) : (
                    <Rows runs={runs} open={openRun} nameOf={nameOf} labelledBy={title} />
                  )}
                </div>
                {list.isFetchNextPageError ? (
                  <Alert variant="destructive">
                    <AlertDescription>{t('runs.loadMoreFailed')}</AlertDescription>
                  </Alert>
                ) : null}
                {list.hasNextPage ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="load-more"
                    aria-disabled={list.isFetchingNextPage || undefined}
                    className="max-sm:h-11 aria-disabled:opacity-50"
                    onClick={loadMore}
                  >
                    {t('runs.loadMore')}
                  </Button>
                ) : null}
              </div>
            </PageStateView>
          </div>
        </div>
      </PageFrame>
      <RunDrawer
        loaded={loaded}
        name={loaded.data ? nameOf(loaded.data.run) : inList && nameOf(inList)}
        records={records}
        work={work}
        userId={me.user.id}
        onClose={() => router.history.replace(runsAddress({ ...shown, run: undefined }))}
        onReturn={(id) => {
          const opener = document.querySelector<HTMLElement>(
            `[data-run="${CSS.escape(id)}"] [data-action="open-run"]`,
          );
          if (opener) opener.focus();
          else focusTitle();
        }}
      />
    </div>
  );
}

export function RunsPage() {
  // Asked again when the tab is seen again: somebody else may have signed in in another tab.
  const me = useQuery(
    { ...meQuery(), refetchOnMount: false, refetchOnWindowFocus: 'always' },
    queryClient,
  );
  if (!me.data) return null;
  if (!pageAllowed(workflowsPage, me.data)) return <NotFound />;
  return <Runs key={me.data.user.id} me={me.data} />;
}
