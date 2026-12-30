// The list of the member's notifications, and what a change does to it and to the number in the
// menu before the server's next answer is there. The number is the one of `me` (`me.inbox` and
// `me.shell.numbers`), so it is changed there, and `me` is read anew after the write.
import { type InfiniteData, infiniteQueryOptions } from '@tanstack/react-query';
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

/** Puts the number after `change` in `me`; answers it, or undefined without an inbox. */
function patchNumber(change: Change): number | undefined {
  const { queryKey } = meQuery();
  const me = queryClient.getQueryData(queryKey);
  if (!me?.inbox) return undefined;
  const unread = moved(me.inbox.unread, change);
  const others = me.shell?.numbers.filter((n) => n.key !== ENTRY) ?? [];
  queryClient.setQueryData(queryKey, {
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
  return unread;
}

const send = (change: Change) => {
  if (change.do === 'readAll') return api.notifications.markRead({ all: true, read: true });
  if (change.do === 'archive') return api.notifications.archive({ ids: [change.id] });
  return api.notifications.markRead({ ids: [change.id], read: change.do === 'read' });
};

/**
 * Shows `change` at once, in the lists and in the menu, then writes it. `shown` hears the number
 * the page now stands for. False when the write failed: then both are read anew.
 */
export async function apply(change: Change, shown: (unread: number) => void): Promise<boolean> {
  // An answer that is under way was asked before the change and would undo it on screen.
  void queryClient.cancelQueries({ queryKey: KEY });
  const unread = patchNumber(change);
  if (unread !== undefined) shown(unread);
  const now = new Date().toISOString();
  queryClient.setQueriesData<Data>({ queryKey: KEY }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.flatMap((item) => after(item, change, now) ?? []),
          })),
        }
      : data,
  );
  let written = true;
  try {
    await send(change);
  } catch {
    written = false;
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
  void queryClient.invalidateQueries({ queryKey: meQuery().queryKey, exact: true });
  return written;
}
