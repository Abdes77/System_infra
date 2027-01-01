// `/inbox` and `/inbox?n=<id>`, the addresses in the emails and push messages: the member's own
// notifications, newest first. Not built from blocks: the list block reads record types only, and
// notifications are the member's own rows, built for them at reading.
import { useTranslation } from '@erp/i18n';
import { detailHref } from '@erp/runtime';
import { Alert, AlertDescription, Button, Skeleton } from '@erp/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { configQuery, errorCode, meQuery, queryClient } from '../../api';
import { safeNext } from '../../next-path';
import { Line } from './line';
import { apply, type Change, type Filter, listQuery, type NotificationItem } from './model';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Pages read to find the line the address names: the first and three more. */
const PAGES_SEARCHED = 4;
/** Readings begun for that line alone: a change made meanwhile stops one, so one is not enough. */
const REREADS_MAX = 3;
const MARK_MS = 2500;

export function NotificationsPage() {
  const { t, i18n } = useTranslation('notifications');
  const router = useRouter();
  const config = useQuery(configQuery(), queryClient);
  const unread = useQuery(meQuery(), queryClient).data?.inbox?.unread;
  const [filter, setFilter] = useState<Filter>('all');
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const [marked, setMarked] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Read when the page opens and when the window comes back; there is no live connection.
  const list = useInfiniteQuery(
    { ...listQuery(filter), refetchOnMount: 'always', refetchOnWindowFocus: 'always' },
    queryClient,
  );
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);

  // And when the number in the menu changes by something this page did not do.
  const shown = useRef(unread);
  const { refetch } = list;
  useEffect(() => {
    if (unread === undefined || shown.current === unread) return;
    const first = shown.current === undefined;
    shown.current = unread;
    if (!first) void refetch();
  }, [unread, refetch]);

  const change = async (next: Change) => {
    setFailed(false);
    const written = await apply(next, (n) => {
      shown.current = n;
    });
    if (!written) setFailed(true);
  };

  // `?n=<id>`: the line that was meant. It leaves the address once it was used.
  const search: { n?: unknown } = useRouterState({ select: (s) => s.location.search });
  const { n } = search;
  const wanted = typeof n === 'string' && UUID.test(n) ? n.toLowerCase() : null;
  const used = useRef<string | null>(null);
  const rereads = useRef(0);
  // Lines read before the address named this one may not have it yet.
  const asked = useMemo(() => ({ id: wanted, at: Date.now() }), [wanted]);
  useEffect(() => {
    if (wanted === null) {
      used.current = null;
      return;
    }
    rereads.current = 0;
    setGone(false);
    setFilter('all');
  }, [wanted]);

  const { isFetching, isError, hasNextPage, fetchNextPage, dataUpdatedAt } = list;
  const pagesRead = list.data?.pages.length ?? 0;
  useEffect(() => {
    if (wanted === null || used.current === wanted || filter !== 'all') return;
    if (pagesRead === 0 || isFetching || isError) return;
    const found = items.find((item) => item.id === wanted);
    if (!found) {
      if (dataUpdatedAt < asked.at && rereads.current < REREADS_MAX) {
        rereads.current += 1;
        void refetch();
        return;
      }
      if (hasNextPage && pagesRead < PAGES_SEARCHED) {
        void fetchNextPage();
        return;
      }
      setGone(true);
    } else {
      setMarked(found.id);
      if (found.readAt === null) void change({ do: 'read', id: found.id });
    }
    used.current = wanted;
    const { pathname, searchStr } = router.state.location;
    const rest = new URLSearchParams(searchStr);
    rest.delete('n');
    const query = rest.toString();
    router.history.replace(query ? `${pathname}?${query}` : pathname);
  }, [wanted, filter, items, pagesRead, isFetching, isError, hasNextPage, dataUpdatedAt]);

  useEffect(() => {
    if (marked === null) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-notification="${marked}"]`);
    row?.scrollIntoView?.({ block: 'center' });
    row?.focus({ preventScroll: true });
    const timer = setTimeout(() => setMarked(null), MARK_MS);
    return () => clearTimeout(timer);
  }, [marked]);

  const hrefOf = (item: NotificationItem): string | null => {
    const record =
      item.typeId && item.recordId
        ? detailHref(config.data?.config.pages ?? [], item.typeId, item.recordId)
        : null;
    return record ?? safeNext(item.link) ?? null;
  };

  const read = (item: NotificationItem) => {
    if (item.readAt === null) void change({ do: 'read', id: item.id });
  };

  const open = (item: NotificationItem) => {
    read(item);
    const href = hrefOf(item);
    if (href) router.history.push(href);
  };

  const archive = (item: NotificationItem) => {
    // The button goes with its line: the focus goes to the next one, or to the heading.
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const at = rows.findIndex((row) => row.dataset.notification === item.id);
    (rows[at + 1] ?? rows[at - 1] ?? headingRef.current)?.focus();
    void change({ do: 'archive', id: item.id });
  };

  const format = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  // An error without a code of ours is one of the connection; without a network nothing is asked.
  const away = list.fetchStatus === 'paused' || (isError && errorCode(list.error) === undefined);
  const filters: Filter[] = ['all', 'unread'];

  return (
    <section className="flex max-w-3xl flex-col gap-4" aria-labelledby="notifications-title">
      <h1 id="notifications-title" ref={headingRef} tabIndex={-1} className="text-xl font-semibold">
        {t('menu')}
      </h1>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <fieldset className="flex gap-1">
          <legend className="sr-only">{t('page.filter')}</legend>
          {filters.map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={filter === value ? 'default' : 'outline'}
              className="max-md:h-11"
              aria-pressed={filter === value}
              data-filter={value}
              onClick={() => {
                setFilter(value);
                setGone(false);
              }}
            >
              {t(`page.${value}`)}
            </Button>
          ))}
        </fieldset>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-md:h-11"
          data-action="read-all"
          disabled={!unread}
          onClick={() => void change({ do: 'readAll' })}
        >
          {t('page.markAll')}
        </Button>
      </div>

      {gone ? (
        <Alert role="status" data-slot="notification-gone">
          <AlertDescription>{t('page.gone')}</AlertDescription>
        </Alert>
      ) : null}
      {failed ? (
        <Alert variant="destructive" data-slot="notification-change-failed">
          <AlertDescription>{t('page.changeFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {away || isError ? (
        <Alert variant="destructive" data-slot="notifications-problem">
          <AlertDescription className="flex flex-col items-start gap-2">
            {away ? t('page.offline') : t('page.loadFailed')}
            <Button
              type="button"
              variant="outline"
              className="text-foreground"
              onClick={() => void refetch()}
            >
              {t('page.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {list.isPending && !isError && !away ? (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">{t('page.loading')}</span>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : null}
      {list.data && items.length === 0 && !hasNextPage ? (
        <p data-slot="notifications-empty" className="text-sm text-muted-foreground">
          {t(filter === 'all' ? 'page.none' : 'page.noneUnread')}
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul
          ref={listRef}
          aria-labelledby="notifications-title"
          className="divide-y overflow-hidden rounded-lg border bg-card text-card-foreground"
        >
          {items.map((item) => (
            <Line
              key={item.id}
              item={item}
              href={hrefOf(item)}
              marked={marked === item.id}
              when={format.format(new Date(item.createdAt))}
              onOpen={() => open(item)}
              onOpenApart={() => read(item)}
              onToggle={() =>
                void change({ do: item.readAt === null ? 'read' : 'unread', id: item.id })
              }
              onArchive={() => archive(item)}
            />
          ))}
        </ul>
      ) : null}
      {hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            className="max-md:h-11"
            data-action="more"
            disabled={list.isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {t('page.more')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
