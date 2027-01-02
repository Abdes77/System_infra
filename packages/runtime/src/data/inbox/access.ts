// What the members of `inbox` do (TUI17, `../inbox.ts`), in a chunk of its own: the hooks here, the
// writes in `sending.ts`, `drafts.ts` and `changes.ts`. The pages are those of `pages.ts`; polling,
// ids and what is kept in memory those of `../live/`. The cache keys are not under `records`: the
// device copy never stores customers' messages.
import {
  type InboxAccess,
  type InboxAttempt,
  type InboxConversationItem,
  type InboxDraft,
  type InboxFile,
  type InboxLeadFilter,
  type InboxLeadItem,
  type InboxMessageItem,
  type InboxReplyOptions,
  keyedType,
  usePageScope,
} from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { type QueryKey, type UseQueryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { AheadInput } from '../ahead.ts';
import type { OwnCache } from '../cache.ts';
import { feedPolling } from '../cache.ts';
import { RuntimeDataError } from '../errors.ts';
import type { FeedAnswer } from '../feed.ts';
import type { InboxApi } from '../inbox.ts';
import {
  inboxFilesKey,
  inboxLeadKey,
  inboxLeadsKey,
  inboxPrefix,
  inboxReplyKey,
  inboxTimelineKey,
} from '../keys.ts';
import { asked, type Refusal, toRefusal } from '../live/attempts.ts';
import { useFileChecks } from '../live/checking.ts';
import { ATTEMPTS, DRAFT } from '../live/leaving.ts';
import { memoryOf, useMemory } from '../live/memory.ts';
import { feedNames, orForget, QUIET, useFeedChange } from '../live/newest-page.ts';
import { askFor } from '../own.ts';
import { createChanges } from './changes.ts';
import { createDrafts } from './drafts.ts';
import { createLayer, INBOX_TIMELINE_PAGE, type InboxTypes, NO_DRAFT } from './layer.ts';
import { type Page, type Pages, readPagesAhead, usePages } from './pages.ts';
import { createSending } from './sending.ts';

/** Every member that does something; `createInboxAccess` offers those the tenant has. */
type InboxMembers = Required<Omit<InboxAccess, 'ai' | 'files' | 'mayCustomize'>> & {
  /** Reads the list as the member left it ahead of its drawing; never rejects. */
  readLeads(staleTime: number): Promise<void>;
};

/** Rows of a page of the list, and of the conversations (the store's most). */
const INBOX_LEADS_PAGE = 25;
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

const NO_TYPES: InboxTypes = { lead: null, conversation: null, message: null };
const MESSAGE_FIELDS = [
  ...['sent_at', 'direction', 'body', 'author_user'],
  ...['template_name', 'template_language', 'attachments'],
];

function usePageTypes(): InboxTypes {
  const { recordTypes } = usePageScope();
  return useMemo(
    () => ({
      lead: keyedType(recordTypes, 'lead', [], ['assignee']),
      conversation: keyedType(recordTypes, 'inbox_conversation', [], ['lead', 'last_message_at']),
      message: keyedType(recordTypes, 'inbox_message', [], MESSAGE_FIELDS),
    }),
    [recordTypes],
  );
}

/** True when the newest page has a message, or a version of one, that was not loaded before. */
function showsChange(page: Page<InboxMessageItem>, before: Pages<InboxMessageItem>): boolean {
  const known = new Map(before.items.map((i) => [i.row.id, i.row.version]));
  return page.items.some((i) => known.get(i.row.id) !== i.row.version);
}

export function createInboxMembers(
  input: AheadInput & { inbox: InboxApi; cache: OwnCache },
): InboxMembers {
  const { api, client, tenantId, userId, inbox } = input;
  const files = api.files;
  /** What a press or a picture asks for: for this member, and for nobody after them. */
  const ask = askFor(input.cache);
  const memory = memoryOf(client, tenantId, userId);
  let types = NO_TYPES;
  const useTypes = (): InboxTypes => {
    types = usePageTypes();
    return types;
  };
  const layer = createLayer({ ...input, memory, types: () => types });

  /**
   * A read that is never polled: on opening, when the feed `names` it, and when the layer
   * invalidates it. Null for `read`: there is nothing to read.
   */
  function useQuiet<T>(
    queryKey: QueryKey,
    read: (() => Promise<T>) | null,
    names: (answer: FeedAnswer, data: T | undefined) => boolean,
    /** When it is read anew by itself; by default at each opening and when the device is back. */
    own: Pick<UseQueryOptions<T>, 'staleTime' | 'refetchOnReconnect'> = { staleTime: 0 },
  ) {
    const query = useQuery<T>({
      queryKey,
      queryFn: ({ signal }) =>
        orForget(client, [queryKey], signal, () => asked(read as () => Promise<T>)),
      enabled: read !== null,
      ...own,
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

  /**
   * Whether a cached list shows the lead as unread; the list read last decides. One that was read
   * before the customer wrote at `inboundAt` (milliseconds) cannot tell that nothing is.
   */
  const unreadOf = (leadId: string, inboundAt: number): boolean | null => {
    let found: InboxLeadItem | undefined;
    let at = 0;
    const lists = client
      .getQueryCache()
      .findAll({ queryKey: [...inboxPrefix(tenantId, userId), 'leads'] });
    for (const { queryKey, state } of lists) {
      if (queryKey.at(-1) !== 'pages' || state.dataUpdatedAt < at) continue;
      const items = (state.data as Pages<InboxLeadItem> | undefined)?.items;
      const item = items?.find((i) => i.row.id === leadId);
      if (!item) continue;
      found = item;
      at = state.dataUpdatedAt;
    }
    if (!found || found.unreadCount > 0) return found ? true : null;
    const { lastInboundAt } = found;
    return inboundAt > (lastInboundAt === null ? 0 : Date.parse(lastInboundAt)) ? null : false;
  };
  const onCache = (listener: () => void) => client.getQueryCache().subscribe(listener);

  /** The files of a message as the API names them; null when the member may not see the field. */
  const filesOf = (messageId: string, { message }: InboxTypes) => {
    const fieldId = message?.field('attachments');
    return message && fieldId ? { typeId: message.typeId, recordId: messageId, fieldId } : null;
  };

  const leadsOf = (filter: InboxLeadFilter) => ({
    key: inboxLeadsKey(tenantId, userId, filter),
    read: (cursor: string | undefined): Promise<Page<InboxLeadItem>> =>
      inbox.leads.list({
        filter: filter as Parameters<InboxApi['leads']['list']>[0]['filter'],
        limit: INBOX_LEADS_PAGE,
        ...(cursor ? { cursor } : {}),
      }),
    at: (item: InboxLeadItem) => item.lastMessageAt ?? '',
    // The unread list is read from the leads' inbox state, whose order is its own.
    ties: filter.unreadOnly ? ('desc' as const) : ('asc' as const),
  });

  return {
    readLeads: (staleTime) =>
      readPagesAhead(client, leadsOf((memory.get<ListView>(LIST) ?? FIRST_VIEW).filter), staleTime),

    useLeads() {
      const types = useTypes();
      const view = useMemory<ListView>(memory, LIST) ?? FIRST_VIEW;
      const { filter, depth } = view;
      const { count, ...list } = usePages<InboxLeadItem>({
        tenantId,
        ...leadsOf(filter),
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
        [...inboxLeadKey(tenantId, userId, leadId), 'row'],
        typeId ? () => api.records.get({ typeId, id: leadId }) : null,
        (answer) => feedNames(answer, typeId, [leadId]),
      );
      return { ...state, row: data ?? null };
    },

    useTimeline(leadId) {
      const types = useTypes();
      const sentAt = types.message?.field('sent_at') ?? '';
      const direction = types.message?.field('direction') ?? '';
      const attempts = useMemory<InboxAttempt[]>(memory, ATTEMPTS + leadId) ?? NO_ITEMS;
      const { items, count, hasMore, loadingMore, loadMore, ...state } = usePages<InboxMessageItem>(
        {
          tenantId,
          key: inboxTimelineKey(tenantId, userId, leadId),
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
            void client.invalidateQueries({ queryKey: inboxLeadKey(tenantId, userId, leadId) });
            void client.invalidateQueries({ queryKey: inboxReplyKey(tenantId, userId) });
          },
        },
      );
      const shown = useMemo(() => {
        const at = ({ row }: InboxMessageItem): string => String(row.values[sentAt] ?? '');
        // WhatsApp gives whole seconds, and of equal times the pages have the smaller id first.
        // Ids grow with time: the message that came last stands last.
        const messages = [...items].sort((a, b) => {
          const [x, y] = at(a) === at(b) ? [a.row.id, b.row.id] : [at(a), at(b)];
          return x < y ? -1 : x > y ? 1 : 0;
        });
        const inbound = messages.findLast(
          (i) => (i.deliveryState?.direction ?? i.row.values[direction]) === 'in',
        );
        return {
          messages,
          newestInbound: inbound
            ? { conversationId: inbound.conversationId, messageId: inbound.row.id }
            : null,
          inboundAt: inbound ? Date.parse(at(inbound)) : 0,
        };
      }, [items, direction, sentAt]);
      const { inboundAt, messages, newestInbound } = shown;
      const unread = useSyncExternalStore(onCache, () => unreadOf(leadId, inboundAt));
      return {
        ...state,
        messages,
        newestInbound,
        attempts,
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
        [...inboxLeadKey(tenantId, userId, leadId), 'conversations'],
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
        [...inboxReplyKey(tenantId, userId), conversationId],
        conversationId !== null
          ? () => inbox.conversations.replyOptions({ id: conversationId })
          : null,
        (answer) => feedNames(answer, typeId, [conversationId ?? '']),
      );
      return { ...state, options: data ?? null };
    },

    useDraft(leadId) {
      const draft = useMemory<InboxDraft>(memory, DRAFT + leadId) ?? NO_DRAFT;
      const patch = useCallback(
        (change: Partial<InboxDraft>) => layer.patchDraft(leadId, change),
        [leadId, layer],
      );
      return [draft, patch];
    },

    ...createSending(layer),
    ...createChanges(layer),
    ...createDrafts(layer),

    useFiles(messageId) {
      const known = useTypes();
      const input = messageId === null ? null : filesOf(messageId, known);
      const { data, ...state } = useQuiet<InboxFile[]>(
        inboxFilesKey(tenantId, userId, messageId),
        files && input ? async () => (await files.info(input)).files : null,
        () => false,
        {
          // One that is still being stored or checked changes by itself; the others do not.
          staleTime: ({ state }) =>
            state.data?.every((f) => f.status !== 'uploading' && f.status !== 'scanning')
              ? Number.POSITIVE_INFINITY
              : 0,
          // What was read before is left to `useFileChecks`, whose reads are counted.
          refetchOnReconnect: ({ state }) => state.data === undefined,
        },
      );
      useFileChecks(client, tenantId, userId, files && input ? messageId : null);
      return { ...state, files: data ?? NO_ITEMS };
    },

    async fileLink(messageId, fileId, inline) {
      const input = filesOf(messageId, types);
      if (!files || !input) {
        throw toRefusal(new RuntimeDataError('NOT_FOUND', 'The files of a message are hidden'));
      }
      const { url } = await asked(() =>
        ask(() => files.download({ ...input, fileId, ...(inline ? { inline } : {}) })),
      );
      return { url };
    },
  };
}
