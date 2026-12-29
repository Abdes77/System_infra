// The list of one's kept conversations, over `list` and `remove` of `useAsk()`. The server's pages
// are shown as they come: newest first, the next one behind `nextCursor`. When an answer arrives or
// a conversation closes, the first page is read again and the pages already shown stay behind it.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type BlockDataError,
  type ConversationItem,
  type ConversationPage,
  useAsk,
} from '../../hooks.ts';
import { codeOf, NOT_STORED } from './conversation.ts';
import type { ConversationView } from './useConversation.ts';

interface Listed {
  status: 'loading' | 'error' | 'ready';
  items: ConversationItem[];
  nextCursor: string | null;
}

export interface ConversationsView extends Listed {
  /** The first page could not be read: reads it again. */
  retry(): void;
  /** Reads the first page again; what is shown stays until it is there. */
  readAgain(): void;
  /**
   * Reads the page after those shown, or the first one anew when the server refuses the cursor;
   * resolves with what it added.
   */
  loadMore(): Promise<ConversationItem[]>;
  loadingMore: boolean;
  moreFailed: boolean;
  /** `done` also when it was deleted already. */
  remove(id: string): Promise<'done' | 'failed' | 'notKept'>;
}

/** The server does not take the cursor any more: only the first page can be read. */
const cursorRefused = (error: unknown) =>
  (error as Partial<BlockDataError> | null)?.issues?.some((i) => i.code === 'invalid_cursor') ??
  false;

/** The first page read again, with what was shown behind it kept; no entry twice. */
function withFirstPage(old: Listed, page: ConversationPage): Listed {
  const fresh: Listed = { status: 'ready', ...page };
  const last = page.items.at(-1);
  if (old.status !== 'ready' || page.nextCursor === null || !last) return fresh;
  const ids = new Set(page.items.map((i) => i.id));
  // Nothing in common that stayed in its place: more is new than one page holds, and there would be
  // a gap. An old entry that moved up with a new answer does not close it.
  const placed = new Map(old.items.map((i) => [i.id, i.updatedAt]));
  if (!page.items.some((i) => placed.get(i.id) === i.updatedAt)) return fresh;
  // What the page covers and does not hold was deleted; what is older stays.
  const tail = old.items.filter((i) => !ids.has(i.id) && i.updatedAt <= last.updatedAt);
  if (tail.length === 0) return fresh;
  return { status: 'ready', items: [...page.items, ...tail], nextCursor: old.nextCursor };
}

export function useConversations({
  id,
  state,
  changed,
  notKept,
}: ConversationView): ConversationsView {
  const runner = useAsk();
  const runnerNow = useRef(runner);
  runnerNow.current = runner;
  const [listed, setListed] = useState<Listed>({
    status: 'loading',
    items: [],
    nextCursor: null,
  });
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const reads = useRef(0);
  const applied = useRef(0);
  const more = useRef(false);

  /** Reads the first page; `anew` drops the pages shown behind it. */
  const readFirst = useCallback(async (anew: boolean) => {
    reads.current += 1;
    const order = reads.current;
    const page = await runnerNow.current?.list?.();
    if (!page || order < applied.current) return [];
    applied.current = order;
    setListed((old) => (anew ? { status: 'ready', ...page } : withFirstPage(old, page)));
    return page.items;
  }, []);

  const read = useCallback(async () => {
    const order = reads.current + 1;
    try {
      await readFirst(false);
    } catch (error) {
      if (codeOf(error) === NOT_STORED) return notKept();
      // A failed reading leaves what is shown.
      if (order !== reads.current) return;
      setListed((old) => (old.status === 'ready' ? old : { ...old, status: 'error' }));
    }
  }, [notKept, readFirst]);

  useEffect(() => {
    void read();
  }, [read, changed]);

  const drop = useCallback((gone: string) => setDeleted((old) => new Set(old).add(gone)), []);

  // What the open conversation turned out to be, its entry is too, on whatever page it stands.
  useEffect(() => {
    if (id === null) return;
    if (state === 'gone') drop(id);
    if (state !== 'closed') return;
    setListed((old) => ({
      ...old,
      items: old.items.map((i) => (i.id === id ? { ...i, closed: true } : i)),
    }));
  }, [id, state, drop]);

  return {
    ...listed,
    // One found gone leaves at once, with the conversation's input, so that the focus is not lost.
    items: listed.items.filter((i) => !deleted.has(i.id) && !(state === 'gone' && i.id === id)),
    loadingMore,
    moreFailed,
    readAgain: read,
    retry() {
      setListed((old) => ({ ...old, status: 'loading' }));
      void read();
    },
    async loadMore() {
      const cursor = listed.nextCursor;
      const list = runnerNow.current?.list;
      if (cursor === null || !list || more.current) return [];
      more.current = true;
      setLoadingMore(true);
      setMoreFailed(false);
      const shown = new Set(listed.items.map((i) => i.id));
      const readMore = async () => {
        let page: ConversationPage;
        try {
          page = await list(cursor);
        } catch (error) {
          if (!cursorRefused(error)) throw error;
          return readFirst(true);
        }
        setListed((old) => {
          // The list was started again meanwhile: this page does not follow it.
          if (old.nextCursor !== cursor) return old;
          const ids = new Set(old.items.map((i) => i.id));
          return {
            ...old,
            items: [...old.items, ...page.items.filter((i) => !ids.has(i.id))],
            nextCursor: page.nextCursor,
          };
        });
        return page.items;
      };
      try {
        return (await readMore()).filter((i) => !shown.has(i.id));
      } catch (error) {
        if (codeOf(error) === NOT_STORED) notKept();
        else setMoreFailed(true);
        return [];
      } finally {
        more.current = false;
        setLoadingMore(false);
      }
    },
    async remove(gone) {
      try {
        await runnerNow.current?.remove?.(gone);
      } catch (error) {
        if (codeOf(error) === NOT_STORED) {
          notKept();
          return 'notKept';
        }
        if (codeOf(error) !== 'NOT_FOUND') return 'failed';
      }
      drop(gone);
      return 'done';
    },
  };
}
