// The list of the member's notifications, and what a change does to it and to the number in the
// menu before the server's next answer is there. The number is the one of `me` (`me.inbox` and
// `me.shell.numbers`), so it is changed there, and `me` is read anew after the write.
import { type InfiniteData, infiniteQueryOptions, type QueryKey } from '@tanstack/react-query';
import { api, meQuery, queryClient } from '../../api';

/** The entry of the menu that carries the number (the server's shell entry). */
const ENTRY = 'notifications';
const PAGE_SIZE = 25;
/** As `NOTIFICATIONS_UNREAD_MAX` of the contract, whose values stay out of the client's chunks. */
const NOTIFICATIONS_UNREAD_MAX = 100;
const KEY = ['notifications'] as const;

export type Filter = 'all' | 'unread';
type Page = Awaited<ReturnType<typeof api.notifications.list>>;
export type NotificationItem = Page['items'][number];
type Data = InfiniteData<Page, string>;

export const listQuery = (filter: Filter) =>
  infiniteQueryOptions({
    queryKey: [...KEY, filter],
    queryFn: ({ pageParam }) =>
      api.notifications.list({
        filter,
        limit: PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export type Change =
  | { do: 'read' | 'unread' | 'archive'; id: string }
  /** Every listed notification read. */
  | { do: 'readAll' };

/** `item` after `change`, or null when it leaves the list. */
function after(item: NotificationItem, change: Change, now: string): NotificationItem | null {
  if (change.do === 'readAll') return item.readAt ? item : { ...item, readAt: now };
  if (item.id !== change.id) return item;
  if (change.do === 'archive') return null;
  if (change.do === 'unread') return { ...item, readAt: null };
  return item.readAt ? item : { ...item, readAt: now };
}

/** The line of `id` as any of the loaded lists has it. */
function held(id: string): NotificationItem | undefined {
  for (const [, data] of queryClient.getQueriesData<Data>({ queryKey: KEY })) {
    const found = data?.pages.flatMap((p) => p.items).find((item) => item.id === id);
    if (found) return found;
  }
  return undefined;
}

/** By how much `change` moves the number of unread ones; `all` empties it. */
function moved(count: number, change: Change): number {
  if (change.do === 'readAll') return 0;
  // The server counts no further than this: what one line changes is not known there.
  if (count >= NOTIFICATIONS_UNREAD_MAX) return count;
  const item = held(change.id);
  if (!item) return count;
  if (change.do === 'unread') return item.readAt ? count + 1 : count;
  return item.readAt ? count : Math.max(0, count - 1);
}

/** What was put in place of an answer: how it is taken back when the write fails. */
type Undo = () => void;

/**
 * Puts `next` in place of what `queryKey` holds. It is no reading, so the time of the last one
 * stays. The way back is closed once something else was put or read there.
 */
function put<T>(queryKey: QueryKey, next: T): Undo {
  const was = queryClient.getQueryState(queryKey);
  const updatedAt = was?.dataUpdatedAt;
  const now = queryClient.setQueryData<unknown>(queryKey, next, { updatedAt });
  return () => {
    if (queryClient.getQueryData(queryKey) !== now) return;
    queryClient.setQueryData<unknown>(queryKey, was?.data, { updatedAt });
  };
}

/** Puts the number after `change` in `me`, when there is an inbox, and tells `shown`. */
function patchNumber(change: Change, shown: (unread: number) => void): Undo | undefined {
  const { queryKey } = meQuery();
  const me = queryClient.getQueryData(queryKey);
  if (!me?.inbox) return undefined;
  // As for the lists: an older answer would bring the old number back.
  void queryClient.cancelQueries({ queryKey, exact: true });
  const before = me.inbox.unread;
  const unread = moved(before, change);
  const others = me.shell?.numbers.filter((n) => n.key !== ENTRY) ?? [];
  const undo = put(queryKey, {
    ...me,
    inbox: { unread },
    ...(me.shell
      ? {
          shell: {
            ...me.shell,
            numbers:
              unread > 0
                ? [...others, { key: ENTRY, count: unread, textKey: 'notifications:unread' }]
                : others,
          },
        }
      : {}),
  });
  shown(unread);
  return () => {
    undo();
    if (queryClient.getQueryData(queryKey)?.inbox?.unread === before) shown(before);
  };
}

/** `change` in every list that was read. */
function patchLists(change: Change): Undo[] {
  const now = new Date().toISOString();
  return queryClient.getQueriesData<Data>({ queryKey: KEY }).flatMap(([queryKey, data]) =>
    data
      ? put<Data>(queryKey, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.flatMap((item) => after(item, change, now) ?? []),
          })),
        })
      : [],
  );
}

const send = (change: Change) => {
  if (change.do === 'readAll') return api.notifications.markRead({ all: true, read: true });
  if (change.do === 'archive') return api.notifications.archive({ ids: [change.id] });
  return api.notifications.markRead({ ids: [change.id], read: change.do === 'read' });
};

/** Whether a list is being read, or waits for the connection to be; one page more does not count. */
const reading = () =>
  queryClient
    .getQueryCache()
    .findAll({ queryKey: KEY })
    .some(({ state }) => state.fetchStatus !== 'idle' && !state.fetchMeta?.fetchMore);

/** The writes under way, and whether the lists are to be read again after the last of them. */
let writing = 0;
let readAfter = false;

/**
 * Shows `change` at once, in the lists and in the menu, then writes it. `shown` hears the number
 * the page now stands for. False when the write failed: then it is taken back. After the last
 * write under way (an answer before it would not know of the others) the number is read anew, and
 * the lists when a write failed or crossed a reading of them.
 */
export async function apply(change: Change, shown: (unread: number) => void): Promise<boolean> {
  // An answer that is under way was asked before the change and would undo it on screen.
  if (reading()) readAfter = true;
  void queryClient.cancelQueries({ queryKey: KEY });
  const undoNumber = patchNumber(change, shown);
  const undoLists = patchLists(change);
  let written = true;
  writing += 1;
  try {
    await send(change);
  } catch {
    written = false;
    readAfter = true;
    undoNumber?.();
    for (const undo of undoLists) undo();
  }
  writing -= 1;
  if (writing === 0) {
    if (readAfter || reading()) void queryClient.invalidateQueries({ queryKey: KEY });
    readAfter = false;
    void queryClient.invalidateQueries({ queryKey: meQuery().queryKey, exact: true });
  }
  return written;
}
