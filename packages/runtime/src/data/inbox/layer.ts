// What the parts of the inbox layer share (TUI17): the client, what is kept in memory for each
// lead, the record types of the page, and a lead's messages read beside the polling.
import type { InboxAttempt, InboxDraft, InboxMessageItem, KeyedType } from '@erp/blocks';
import { hashKey, type QueryKey } from '@tanstack/react-query';
import type { AheadInput } from '../ahead.ts';
import type { OwnCache } from '../cache.ts';
import type { InboxApi } from '../inbox.ts';
import { inboxPrefix, inboxReplyKey, inboxTimelineKey } from '../keys.ts';
import { asked } from '../live/attempts.ts';
import { ATTEMPTS, askBeforeLeaving, DRAFT } from '../live/leaving.ts';
import type { Memory } from '../live/memory.ts';
import { askedThrough, askFor } from '../own.ts';
import { type Order, type Page, type Pages, takeNewest } from './pages.ts';

/** Messages of a page of the timeline. */
export const INBOX_TIMELINE_PAGE = 50;

/** The record types of the inbox as the open page has them; a hidden type or field is absent. */
export type InboxTypes = Record<'lead' | 'conversation' | 'message', KeyedType | null>;

export const NO_DRAFT: InboxDraft = { text: '', conversationId: null, template: null, edits: {} };

interface InboxLayerInput extends AheadInput {
  inbox: InboxApi;
  /** What a late answer writes into: nothing once somebody else is signed in. */
  cache: OwnCache;
  memory: Memory;
  /** As the hook drawn last found them: a write is no hook and cannot ask the page. */
  types(): InboxTypes;
}

export type InboxLayer = ReturnType<typeof createLayer>;

export function createLayer(input: InboxLayerInput) {
  const { client, tenantId, userId, memory, types } = input;
  /**
   * What the writes ask, and what they look up after one: for this member, and for nobody after
   * them. The reads of the hooks end with the cache of the member instead.
   */
  const ask = askFor(input.cache);
  const inbox = askedThrough(input.inbox, ask);

  /** The value of a field of a message by the field's key; undefined when it is hidden. */
  const fieldOf = ({ row }: InboxMessageItem, key: string): unknown =>
    row.values[types().message?.field(key) ?? ''];
  const order: Order<InboxMessageItem> = {
    at: (item) => String(fieldOf(item, 'sent_at') ?? ''),
    ties: 'asc',
  };
  const draftOf = (leadId: string): InboxDraft =>
    memory.get<InboxDraft>(DRAFT + leadId) ?? NO_DRAFT;
  const attemptsOf = (leadId: string): readonly InboxAttempt[] =>
    memory.get<InboxAttempt[]>(ATTEMPTS + leadId) ?? [];

  return {
    ...input,
    inbox,
    ask,
    order,
    fieldOf,

    draftOf,
    patchDraft(leadId: string, patch: Partial<InboxDraft>): void {
      const next = { ...draftOf(leadId), ...patch };
      const { text, conversationId, template, edits, returned } = next;
      const isEmpty =
        !text &&
        !conversationId &&
        !template &&
        Object.keys(edits).length === 0 &&
        !returned?.length;
      memory.set(DRAFT + leadId, isEmpty ? undefined : next);
      askBeforeLeaving(client);
    },
    attemptsOf,
    setAttempts(leadId: string, attempts: InboxAttempt[]): void {
      memory.set(ATTEMPTS + leadId, attempts.length > 0 ? attempts : undefined);
      askBeforeLeaving(client);
    },

    /** The messages of a lead that are loaded, newest first. */
    loadedOf: (leadId: string): InboxMessageItem[] | undefined =>
      client.getQueryData<Pages<InboxMessageItem>>([
        ...inboxTimelineKey(tenantId, userId, leadId),
        'pages',
      ])?.items,

    /**
     * Reads a lead's messages from the top until one meets `isIt`, or they are older than `from`
     * (milliseconds); what is on screen takes the newest page. Rejects with a `Refusal`.
     */
    async search(
      leadId: string,
      isIt: (item: InboxMessageItem) => boolean,
      from: number,
    ): Promise<{ found: InboxMessageItem | undefined; read: InboxMessageItem[] }> {
      const read: InboxMessageItem[] = [];
      let cursor: string | null = null;
      do {
        const page: Page<InboxMessageItem> = await asked(() =>
          inbox.leads.timeline({
            leadId,
            limit: INBOX_TIMELINE_PAGE,
            ...(cursor ? { cursor } : {}),
          }),
        );
        if (cursor === null) {
          await takeNewest(client, inboxTimelineKey(tenantId, userId, leadId), page, order);
        }
        read.push(...page.items);
        const found = page.items.find(isIt);
        if (found) return { found, read };
        const last = page.items.at(-1);
        cursor = last && Date.parse(order.at(last)) < from ? null : page.nextCursor;
      } while (cursor !== null);
      return { found: undefined, read };
    },

    /** The reply options are read again: the window, the hold of the AI. */
    rereadOptions: (): void =>
      void client.invalidateQueries({ queryKey: inboxReplyKey(tenantId, userId) }),

    /**
     * The keys of the lists of leads, one per filter, that are loaded or on their way: one read
     * ahead has no rows yet, and its answer may know nothing of a write.
     */
    listKeys: (): QueryKey[] => {
      const keys = client
        .getQueryCache()
        .findAll({ queryKey: [...inboxPrefix(tenantId, userId), 'leads'] })
        .map(({ queryKey }) => queryKey.slice(0, -1));
      return [...new Map(keys.map((key) => [hashKey(key), key])).values()];
    },
  };
}
