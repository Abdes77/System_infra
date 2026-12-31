// `/settings/audit-log`: who did what in the workspace, newest first (QU02.10;
// autobuild/steps/TUI02S14.md). Only with the feature `audit.log` and the grant `manageMembers`.
// The rows, what they show and what is masked are the server's (`audit.list`); the page adds the
// names of the members on it and the words for the codes. The filters are in the address.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
} from '@erp/ui';
import { useReturnFocus } from '@erp/ui/page-parts';
import { type Issue, issuesOf } from '@erp/ui/problem';
import {
  infiniteQueryOptions,
  type QueryClient,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from '@tanstack/react-query';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../api';
import { chunkPending, type PageMe } from '../page-chunk';
import { loadFresh } from '../page-data';
import { AuditDetail } from '../views/access/AuditDetail';
import {
  AuditExport,
  AuditFilters,
  type FilterErrors,
  type Filters,
  filtersOf,
  isFiltered,
  isPeriodOnly,
  NO_FILTERS,
  queryOf,
  searchOf,
  useCodeText,
} from '../views/access/AuditFilters';
import { NotFound } from '../views/not-found';
import { PageFrame, PageStateView } from '../views/settings/parts/PageFrame';

export const Pending = chunkPending('access', 'audit.loading');

const PATH = '/settings/audit-log';
const PAGE = 50;

const allows = (me: PageMe) =>
  me.features.includes('audit.log') && me.grants.manageMembers === true;

const listQuery = (filters: Filters) => {
  const input = { limit: PAGE, ...queryOf(filters) };
  return infiniteQueryOptions({
    queryKey: ['audit', 'list', input] as const,
    queryFn: ({ pageParam }) => api.audit.list(pageParam ? { ...input, cursor: pageParam } : input),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 10_000,
  });
};

export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!allows(me)) return;
  const options = listQuery(filtersOf(window.location.search));
  await loadFresh(options.queryKey, () => client.prefetchInfiniteQuery(options));
}

export default function AuditLogPage() {
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) return null;
  if (!allows(me.data)) return <NotFound />;
  return <Log />;
}

/** The refusal of a page asked with a cursor the server no longer reads. */
const isCursorRefusal = (error: unknown) =>
  issuesOf(error).some((i) => i.path === 'cursor' && i.code === 'invalid_cursor');

const problemKey = (code: string) =>
  `audit.problem.${
    code === 'invalid_date' || code === 'invalid_id' || code === 'invalid_value' ? code : 'other'
  }` as const;

const FILTER_OF: Readonly<Record<string, keyof FilterErrors>> = {
  from: 'from',
  to: 'to',
  actorUserId: 'who',
  action: 'action',
  objectKind: 'object',
};

function Log() {
  const { t } = useTranslation(['access', 'common']);
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const filters = filtersOf(search);
  const phone = useIsMobile();
  const [drawer, setDrawer] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [started, setStarted] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  const returnFocus = useReturnFocus();
  const body = useRef<HTMLDivElement>(null);

  const change = (next: Filters) => {
    setStarted(false);
    setIssues([]);
    router.history.push(`${PATH}${searchOf(next)}`);
  };

  const errors: FilterErrors = {};
  for (const issue of issues) {
    const at = FILTER_OF[issue.path];
    if (!at) continue;
    errors[at] = t(problemKey(issue.code));
  }

  const form = <AuditFilters filters={filters} errors={errors} onChange={change} />;

  return (
    <PageFrame
      title={t('audit.title')}
      help={t('audit.help')}
      action={
        <Button
          type="button"
          onClick={() => {
            setStarted(false);
            setExporting(true);
          }}
        >
          {t('audit.export.open')}
        </Button>
      }
    >
      <div ref={body} className="flex min-w-0 flex-col gap-4">
        {phone ? (
          <>
            <div>
              <Button type="button" variant="outline" onClick={() => setDrawer(true)}>
                {t('audit.filter')}
              </Button>
            </div>
            <Sheet open={drawer} onOpenChange={setDrawer}>
              <SheetContent
                closeLabel={t('common:close')}
                className="w-full gap-0 overflow-y-auto bg-card text-card-foreground"
                onOpenAutoFocus={returnFocus.onOpenAutoFocus}
                onCloseAutoFocus={returnFocus.onCloseAutoFocus}
              >
                <SheetHeader className="pe-12">
                  <SheetTitle>{t('audit.filters')}</SheetTitle>
                  <SheetDescription>{t('audit.filtersHint')}</SheetDescription>
                </SheetHeader>
                <div className="p-4 pt-0">{form}</div>
              </SheetContent>
            </Sheet>
          </>
        ) : (
          form
        )}
        <p role="status" className="text-sm empty:hidden">
          {started ? t('audit.export.started') : null}
        </p>
        <Entries
          key={JSON.stringify(queryOf(filters))}
          filters={filters}
          phone={phone}
          onClear={() => {
            change(NO_FILTERS);
            // The button goes away with the filters: the focus goes on at the first filter, on a
            // phone at the button that opens them.
            body.current?.querySelector<HTMLElement>('input, select, button')?.focus();
          }}
          onIssues={setIssues}
        />
      </div>
      <AuditExport
        filters={filters}
        open={exporting}
        onOpenChange={setExporting}
        onStarted={() => setStarted(true)}
      />
    </PageFrame>
  );
}

function Entries({
  filters,
  phone,
  onClear,
  onIssues,
}: {
  filters: Filters;
  phone: boolean;
  onClear: () => void;
  onIssues: (issues: Issue[]) => void;
}) {
  const { t, i18n } = useTranslation('access');
  const words = useCodeText();
  const id = useId();
  const options = listQuery(filters);
  const list = useInfiniteQuery(
    {
      ...options,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
      retryOnMount: false,
    },
    queryClient,
  );
  /** Whether the log was already read again because of a cursor, with no page more since. */
  const restarted = useRef(false);
  const [added, setAdded] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const restarting = isCursorRefusal(list.error) && !restarted.current;
  const failed = list.isError && !restarting;

  // Once for each new error, however often the page draws.
  useEffect(() => {
    onIssues(issuesOf(list.error));
    if (!isCursorRefusal(list.error) || restarted.current) return;
    restarted.current = true;
    setAdded(null);
    void queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
  }, [list.errorUpdatedAt]);

  // A row that moved between two readings is shown once.
  const items = [
    ...new Map(list.data?.pages.flatMap((p) => p.items).map((i) => [i.id, i])).values(),
  ];

  // One call for the members of each page; pages with the same members share it.
  const pages = new Map(
    (list.data?.pages ?? []).map((page) => {
      const ids = [...new Set(page.items.flatMap((i) => i.actorUserId ?? []))].sort();
      return [ids.join(), ids] as const;
    }),
  );
  const lookups = useQueries(
    {
      queries: [...pages.values()].map((ids) => ({
        queryKey: ['audit', 'people', ids],
        queryFn: () => api.people.list({ ids }),
        enabled: ids.length > 0,
      })),
    },
    queryClient,
  );
  const names = new Map(lookups.flatMap((q) => q.data?.people ?? []).map((p) => [p.id, p.name]));
  const namesPending = lookups.some((q) => q.isLoading);
  const namesFailed = lookups.some((q) => q.isError);

  const code = errorCode(list.error);
  if (code === 'NOT_FOUND' || code === 'FORBIDDEN') return <NotFound />;

  // A member who signed up by email may have no name; only one who is not there has left.
  const member = (userId: string) => {
    const name = names.get(userId);
    if (name !== undefined) return name || t('audit.by.member');
    return t(namesPending ? 'audit.by.unknown' : namesFailed ? 'audit.by.member' : 'audit.by.left');
  };
  const who = (item: (typeof items)[number]) => {
    if (item.actorStaffId && item.actorUserId) {
      return t('audit.by.supportAs', { name: member(item.actorUserId) });
    }
    if (item.actorStaffId) {
      return item.staffName
        ? t('audit.by.supportNamed', { name: item.staffName })
        : t('audit.by.support');
    }
    return item.actorUserId ? member(item.actorUserId) : t('audit.by.system');
  };

  const short = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const exact = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full', timeStyle: 'long' });
  const time = (at: string) => (
    <time dateTime={at} title={exact.format(new Date(at))}>
      {short.format(new Date(at))}
    </time>
  );

  const toggle = (item: (typeof items)[number]) => {
    const shown = open.has(item.id);
    return (
      <Button
        type="button"
        variant="outline"
        className="h-9"
        aria-expanded={shown}
        aria-controls={shown ? `${id}-${item.id}` : undefined}
        aria-label={t('audit.show', {
          what: words.action(item.action),
          time: short.format(new Date(item.at)),
        })}
        onClick={() =>
          setOpen((now) => {
            const next = new Set(now);
            if (!next.delete(item.id)) next.add(item.id);
            return next;
          })
        }
      >
        {t('audit.details')}
      </Button>
    );
  };

  const more = async () => {
    if (list.isFetchingNextPage) return;
    setAdded(null);
    const result = await list.fetchNextPage();
    if (result.isError || !result.data) return;
    restarted.current = false;
    setAdded(result.data.pages.at(-1)?.items.length ?? 0);
    // The last page takes the button with it: the focus goes on at the list.
    if (!result.hasNextPage) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) box.current?.focus();
      });
    }
  };

  const retry = () => {
    const refused = isCursorRefusal(list.error);
    restarted.current = false;
    if (refused) void queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
    else if (list.isFetchNextPageError) void more();
    else void list.refetch();
  };

  // A refusal of a filter is said here too: on a phone the filters are in the drawer.
  const refused = issuesOf(list.error).flatMap((issue) => {
    const at = FILTER_OF[issue.path];
    if (!at) return [];
    const label = t(at === 'action' ? 'audit.actionFilter' : `audit.${at}`);
    return [`${label}: ${t(problemKey(issue.code))}`];
  });
  const errorText = refused.length > 0 ? refused.join(' ') : t('audit.loadFailed');

  if (!list.data) {
    return (
      <PageStateView
        state={failed ? { kind: 'error', text: errorText, onRetry: retry } : { kind: 'loading' }}
      />
    );
  }
  if (items.length === 0) {
    return (
      <PageStateView
        state={
          isFiltered(filters)
            ? {
                kind: 'empty',
                text: t(isPeriodOnly(filters) ? 'audit.nonePeriod' : 'audit.noneFiltered'),
                action: (
                  <Button type="button" variant="outline" onClick={onClear}>
                    {t('audit.clear')}
                  </Button>
                ),
              }
            : { kind: 'empty', text: t('audit.none') }
        }
      />
    );
  }

  return (
    <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col gap-4 outline-none">
      {phone ? (
        <ul aria-label={t('audit.caption')} className="flex flex-col gap-3">
          {items.map((item) => (
            <li
              key={item.id}
              data-audit={item.id}
              className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm"
            >
              <p className="text-muted-foreground">
                {time(item.at)} · <bdi>{who(item)}</bdi>
              </p>
              <p className="wrap-anywhere">
                <span className="font-semibold">{words.action(item.action)}</span>
                {' · '}
                {words.kind(item.objectKind)}
              </p>
              <div>{toggle(item)}</div>
              {open.has(item.id) ? (
                <div id={`${id}-${item.id}`} className="min-w-0">
                  <AuditDetail objectKind={item.objectKind} detail={item.detail} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableCaption className="sr-only">{t('audit.caption')}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t('audit.time')}</TableHead>
                <TableHead>{t('audit.person')}</TableHead>
                <TableHead>{t('audit.what')}</TableHead>
                <TableHead>{t('audit.thing')}</TableHead>
                <TableHead>{t('audit.details')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <Fragment key={item.id}>
                  <TableRow data-audit={item.id}>
                    <TableCell>{time(item.at)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <bdi>{who(item)}</bdi>
                    </TableCell>
                    <TableCell className="whitespace-normal wrap-anywhere">
                      {words.action(item.action)}
                    </TableCell>
                    <TableCell className="whitespace-normal wrap-anywhere">
                      {words.kind(item.objectKind)}
                    </TableCell>
                    <TableCell>{toggle(item)}</TableCell>
                  </TableRow>
                  {open.has(item.id) ? (
                    <TableRow id={`${id}-${item.id}`}>
                      <TableCell colSpan={5} className="whitespace-normal">
                        <AuditDetail objectKind={item.objectKind} detail={item.detail} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {failed ? (
        <div className="flex flex-col items-start gap-3">
          <Alert variant="destructive">
            <AlertDescription>{errorText}</AlertDescription>
          </Alert>
          <Button type="button" variant="outline" onClick={retry}>
            {t('common:tryAgain')}
          </Button>
        </div>
      ) : null}
      {list.hasNextPage && !failed ? (
        <div>
          <Button
            type="button"
            variant="outline"
            aria-disabled={list.isFetchingNextPage || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => void more()}
          >
            {list.isFetchingNextPage ? t('audit.loadingMore') : t('audit.loadMore')}
          </Button>
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {list.isFetchingNextPage
          ? t('audit.loadingMore')
          : added === null
            ? null
            : t('audit.added', { count: added })}
      </p>
    </div>
  );
}
