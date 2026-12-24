// What the members of `inbox` do (TUI17, `../inbox.ts`), in a chunk of its own. The pages are those
// of `pages.ts`; polling, ids and what is kept in memory those of `../live/`. The cache keys are
// not under `records`: the device copy never stores customers' messages.
import {
  type InboxAccess,
  type InboxConversationItem,
  type InboxLeadFilter,
  type InboxLeadItem,
  type InboxMessageItem,
  type InboxReplyOptions,
  type KeyedType,
  keyedType,
  usePageScope,
} from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { type QueryKey, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { feedPolling } from '../cache.ts';
import { RuntimeDataError } from '../errors.ts';
import type { FeedAnswer } from '../feed.ts';
import type { InboxAccessInput, InboxApi } from '../inbox.ts';
import {
  inboxLeadKey,
  inboxLeadsKey,
  inboxPrefix,
  inboxReplyKey,
  inboxTimelineKey,
} from '../keys.ts';
import { asked, type Refusal, toRefusal } from '../live/attempts.ts';
import { memoryOf, useMemory } from '../live/memory.ts';
import { feedNames, QUIET, useFeedChange } from '../live/newest-page.ts';
import { orForget, type Page, type Pages, usePages } from './pages.ts';

/** Every member that does something; `createInboxAccess` offers those the tenant has. */
type InboxMembers = Required<Omit<InboxAccess, 'ai' | 'files' | 'mayCustomize'>>;

/** Rows of a page of the list, of the timeline, and of the conversations (the store's most). */
export const INBOX_LEADS_PAGE = 25;
export const INBOX_TIMELINE_PAGE = 50;
const CONVERSATIONS_PAGE = 200;

/** The filter and the depth of the list, as they are kept in memory. */
interface ListView {
  filter: InboxLeadFilter;
  /** The pages the member asked for. */
  depth: number;
}
const LIST = 'inbox.leads';
const FIRST_VIEW: ListView = { filter: {}, depth: 1 };
const NO_ITEMS: never[] = [];

const UNDER_WAY: ReadonlySet<string | undefined> = new Set(['staged', 'queued', 'sending']);
const underWay = ({ deliveryState: d }: InboxMessageItem): boolean =>
  d?.direction === 'out' && UNDER_WAY.has(d.state);

/** The filter as the API takes it: only what narrows the list, so that equal ones share a key. */
const asSent = ({ channel, assignee, unreadOnly }: InboxLeadFilter): InboxLeadFilter => ({
  ...(channel ? { channel } : {}),
  ...(assignee !== undefined ? { assignee } : {}),
  ...(unreadOnly ? { unreadOnly } : {}),
});

/** The record types of the inbox as the open page has them; a hidden type or field is absent. */
function useTypes(): Record<'lead' | 'conversation' | 'message', KeyedType | null> {
  const { recordTypes } = usePageScope();
  return useMemo(
    () => ({
      lead: keyedType(recordTypes, 'lead', [], []),
      conversation: keyedType(recordTypes, 'inbox_conversation', [], ['lead', 'last_message_at']),
      message: keyedType(recordTypes, 'inbox_message', [], ['sent_at', 'direction']),
    }),
    [recordTypes],
  );
}

/** True when the newest page has a message, or a version of one, that was not loaded before. */
function showsChange(page: Page<InboxMessageItem>, before: Pages<InboxMessageItem>): boolean {
  const known = new Map(before.items.map((i) => [i.row.id, i.row.version]));
  return page.items.some((i) => known.get(i.row.id) !== i.row.version);
}

export function createInboxMembers(input: InboxAccessInput & { inbox: InboxApi }): InboxMembers {
  const { api, client, tenantId, userId, inbox } = input;
  const memory = memoryOf(client, tenantId, userId);

  /**
   * A read that is never polled: on opening, when the feed `names` it, and when the layer
   * invalidates it. Null for `read`: there is nothing to read.
   */
  function useQuiet<T>(
    queryKey: QueryKey,
    read: (() => Promise<T>) | null,
    names: (answer: FeedAnswer, data: T | undefined) => boolean,
  ) {
    const query = useQuery<T>({
      queryKey,
      queryFn: ({ signal }) =>
        orForget(client, [queryKey], signal, () => asked(read as () => Promise<T>)),
      enabled: read !== null,
      ...QUIET,
    });
    const { status, refetch } = query;
    const error = query.error as Refusal | null;
    const data = read === null ? undefined : query.data;
    useFeedChange(
      tenantId,
      (answer) => read !== null && names(answer, data),
      () => void refetch(),
    );
    return {
      status: read === null || data !== undefined ? ('success' as const) : status,
      data,
      error,
      refetch: () => {
        if (read !== null) void refetch({ cancelRefetch: false });
      },
    };
  }

  /** Whether a cached list shows the lead as unread; the list read last decides. */
  const unreadOf = (leadId: string): boolean | null => {
    let found: InboxLeadItem | undefined;
    let at = 0;
    const lists = client.getQueryCache().findAll({ queryKey: [...inboxPrefix(tenantId), 'leads'] });
    for (const { queryKey, state } of lists) {
      if (queryKey.at(-1) !== 'pages' || state.dataUpdatedAt < at) continue;
      const items = (state.data as Pages<InboxLeadItem> | undefined)?.items;
      const item = items?.find((i) => i.row.id === leadId);
      if (!item) continue;
      found = item;
      at = state.dataUpdatedAt;
    }
    return found ? found.unreadCount > 0 : null;
  };
  const onCache = (listener: () => void) => client.getQueryCache().subscribe(listener);

  // The writes, the drafts and the files are TUI17S03b's.
  const notBuilt = (): never => {
    throw toRefusal(new RuntimeDataError('not_built', 'This part of the inbox is not built yet'));
  };
  const rejects = async (): Promise<never> => notBuilt();

  return {
    useLeads() {
      const types = useTypes();
      const view = useMemory<ListView>(memory, LIST) ?? FIRST_VIEW;
      const { filter, depth } = view;
      const { count, ...list } = usePages<InboxLeadItem>({
        tenantId,
        key: inboxLeadsKey(tenantId, filter),
        read: (cursor) =>
          inbox.leads.list({
            filter: filter as Parameters<InboxApi['leads']['list']>[0]['filter'],
            limit: INBOX_LEADS_PAGE,
            ...(cursor ? { cursor } : {}),
          }),
        at: (item) => item.lastMessageAt ?? '',
        // The unread list is read from the leads' inbox state, whose order is its own.
        ties: filter.unreadOnly ? 'desc' : 'asc',
        typeIds: [types.lead?.typeId, types.conversation?.typeId, types.message?.typeId],
      });
      const { hasMore, loadingMore, loadMore, error } = list;
      // The depth of before, when the pages left the cache meanwhile or started again.
      const isShort = count > 0 && count < depth && hasMore && !loadingMore && !error;
      useEffect(() => {
        if (isShort) loadMore();
      });
      return {
        ...list,
        filter,
        setFilter: (next) => memory.set(LIST, { filter: asSent(next), depth: 1 }),
        loadMore: () => {
          if (!hasMore || loadingMore) return;
          memory.set(LIST, { filter, depth: count + 1 });
          loadMore();
        },
      };
    },

    useLead(leadId) {
      const typeId = useTypes().lead?.typeId;
      const { data, ...state } = useQuiet<RecordRow | null>(
        [...inboxLeadKey(tenantId, leadId), 'row'],
        typeId ? () => api.records.get({ typeId, id: leadId }) : null,
        (answer) => feedNames(answer, typeId, [leadId]),
      );
      return { ...state, row: data ?? null };
    },

    useTimeline(leadId) {
      const types = useTypes();
      const sentAt = types.message?.field('sent_at') ?? '';
      const direction = types.message?.field('direction') ?? '';
      const { items, count, hasMore, loadingMore, loadMore, ...state } = usePages<InboxMessageItem>(
        {
          tenantId,
          key: inboxTimelineKey(tenantId, leadId),
          read: (cursor) =>
            inbox.leads.timeline({
              leadId,
              limit: INBOX_TIMELINE_PAGE,
              ...(cursor ? { cursor } : {}),
            }),
          at: ({ row }) => String(row.values[sentAt] ?? ''),
          ties: 'asc',
          typeIds: [types.lead?.typeId, types.conversation?.typeId, types.message?.typeId],
          underWay,
          onNewest(page, before) {
            // With the feed the changed rows are named, and each of these reads itself again.
            if (feedPolling(client) || !showsChange(page, before)) return;
            void client.invalidateQueries({ queryKey: inboxLeadKey(tenantId, leadId) });
            void client.invalidateQueries({ queryKey: inboxReplyKey(tenantId) });
          },
        },
      );
      const shown = useMemo(() => {
        const inbound = items.find(
          (i) => (i.deliveryState?.direction ?? i.row.values[direction]) === 'in',
        );
        return {
          messages: [...items].reverse(),
          newestInbound: inbound
            ? { conversationId: inbound.conversationId, messageId: inbound.row.id }
            : null,
        };
      }, [items, direction]);
      const unread = useSyncExternalStore(onCache, () => unreadOf(leadId));
      return {
        ...state,
        ...shown,
        attempts: NO_ITEMS,
        hasOlder: hasMore,
        loadingOlder: loadingMore,
        loadOlder: loadMore,
        unread,
      };
    },

    useConversations(leadId) {
      const types = useTypes();
      const lead = types.conversation?.field('lead');
      const last = types.conversation?.field('last_message_at');
      const { data, ...state } = useQuiet<InboxConversationItem[]>(
        [...inboxLeadKey(tenantId, leadId), 'conversations'],
        lead
          ? async () => {
              const items: InboxConversationItem[] = [];
              let cursor: string | null = null;
              do {
                const page: Page<InboxConversationItem> = await inbox.conversations.list({
                  filter: {
                    v: 1,
                    root: { op: 'eq', left: { field: lead }, right: { value: leadId } },
                  },
                  ...(last ? { sort: [{ field: last, dir: 'desc' }] } : {}),
                  limit: CONVERSATIONS_PAGE,
                  ...(cursor ? { cursor } : {}),
                });
                items.push(...page.items);
                cursor = page.nextCursor;
              } while (cursor !== null);
              return items;
            }
          : null,
        (answer, items) =>
          // A new conversation is not among the rows shown, but it changes the lead.
          feedNames(answer, types.lead?.typeId, [leadId]) ||
          feedNames(
            answer,
            types.conversation?.typeId,
            items?.map((i) => i.row.id),
          ),
      );
      return { ...state, items: data ?? NO_ITEMS };
    },

    useReplyOptions(conversationId) {
      const typeId = useTypes().conversation?.typeId;
      const { data, ...state } = useQuiet<InboxReplyOptions>(
        [...inboxReplyKey(tenantId), conversationId],
        conversationId !== null
          ? () => inbox.conversations.replyOptions({ id: conversationId })
          : null,
        (answer) => feedNames(answer, typeId, [conversationId ?? '']),
      );
      return { ...state, options: data ?? null };
    },

    useDraft: notBuilt,
    send: rejects,
    repeat: rejects,
    retry: rejects,
    markRead: rejects,
    setStatus: rejects,
    assign: rejects,
    assignLead: rejects,
    takeOver: rejects,
    release: rejects,
    approveDraft: rejects,
    discardDraft: rejects,
    useFiles: notBuilt,
    fileLink: rejects,
  };
}
