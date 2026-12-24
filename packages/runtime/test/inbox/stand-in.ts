// An inbox in memory behind the client shape of `RuntimeApi` (TUI17), for the tests of the data
// layer and of the blocks: leads, conversations on every kind of channel, messages, messaging
// windows, templates, AI drafts, holds and files, with the ids of `templates/crm`. It answers as
// the server does (`packages/server/src/inbox/leads.ts`, `reply-options.ts`, `ai/drafts.ts`):
// order, cursors, codes and what a known `commandId` gives. The levers make it lose answers,
// refuse, or change under the member's hands.
import type {
  InboxChannelKind,
  InboxConversationItem,
  InboxFile,
  InboxLeadItem,
  InboxMessageItem,
  InboxReplyOptions,
} from '@erp/blocks';
import type { FieldValue, RecordRow, Values } from '@erp/records/model';
import type { QueryClient } from '@tanstack/react-query';
import { createFeedAnswers, type FeedAnswer } from '../../src/data/feed.ts';
import type { RuntimeApi } from '../../src/index.ts';
import { deferred, FakeApiError, meOf } from '../data/helpers.tsx';
import { fieldIdOf, typeIdOf } from '../mount-block.tsx';

export const TENANT = 't1';
/** The signed-in member of `meOf`, and a colleague. */
export const MEMBER = 'u1';
export const COLLEAGUE = 'u2';
export const LEAD_TYPE = typeIdOf('lead');
export const CONVERSATION_TYPE = typeIdOf('inbox_conversation');
export const MESSAGE_TYPE = typeIdOf('inbox_message');
export const ALL_FEATURES = [
  'core',
  'inbox.core',
  'inbox.ai.reply',
  'inbox.whatsapp',
  'files.attachments',
] as const;

const HOUR = 3_600_000;
const TEXT_MAX = 20_000;
/** The largest page of the list of leads. */
const LEADS_MAX = 50;
/** Channels with a messaging window, and its length. */
const WINDOW: Partial<Record<InboxChannelKind, number>> = {
  whatsapp: 24 * HOUR,
  messenger: 7 * 24 * HOUR,
  instagram: 24 * HOUR,
};

/** The procedures of the stand-in, as the levers and the counter name them. */
export type Procedure =
  | 'records.get'
  | 'records.update'
  | 'inbox.leads.list'
  | 'inbox.leads.timeline'
  | 'inbox.leads.markRead'
  | 'inbox.conversations.list'
  | 'inbox.conversations.get'
  | 'inbox.conversations.replyOptions'
  | 'inbox.conversations.setStatus'
  | 'inbox.conversations.assign'
  | 'inbox.conversations.takeOver'
  | 'inbox.conversations.release'
  | 'inbox.messages.send'
  | 'inbox.messages.retry'
  | 'inbox.messages.approveDraft'
  | 'inbox.messages.discardDraft'
  | 'files.info'
  | 'files.download';

type Template = InboxReplyOptions['templates'][number];
interface Thread {
  kind: InboxChannelKind;
  leadId: string;
  state: 'open' | 'closed';
  /** When the customer last wrote; null before. */
  inboundAt: number | null;
  /** Set by `closeWindow`: closed whatever the time. */
  shut: boolean;
  templates: Template[];
}
interface Message {
  row: RecordRow;
  leadId: string;
  conversationId: string;
  delivery: NonNullable<InboxMessageItem['deliveryState']>;
  files: InboxFile[];
  /** Undefined: the answer does not have the member, as before the column exists. */
  senderProven: boolean | null | undefined;
}
interface Lead {
  row: RecordRow;
  unread: number;
  inboundAt: string | null;
  /** The hold of the AI: its end, or null until released; undefined: none. */
  hold?: string | null;
  /** The member may not read it. */
  hidden: boolean;
}

const refuse = (code: string, data?: unknown): never => {
  throw new FakeApiError(code, data);
};
const invalid = (path: string, code: string): never =>
  refuse('VALIDATION', { issues: [{ path, code }] });
const iso = (at: number): string => `${new Date(at).toISOString().slice(0, -1)}000Z`;

const f = {
  lead: (key: string) => fieldIdOf('lead', key),
  conversation: (key: string) => fieldIdOf('inbox_conversation', key),
  message: (key: string) => fieldIdOf('inbox_message', key),
};

/** An answer of the change feed that names these changes. */
export const feedAnswer = (over: Partial<FeedAnswer> = {}): FeedAnswer => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [],
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
  ...over,
});
/** One type of a feed answer, with the ids of its changed rows. */
export const changed = (typeId: string, ...ids: string[]): FeedAnswer['types'][number] => ({
  typeId,
  ids,
  partial: false,
});

export interface StandInOptions {
  /** The features `me` answers; `ALL_FEATURES` by default. With `changes.feed` the feed runs. */
  features?: readonly string[];
  grants?: Record<string, boolean>;
  /** Rows of a page of `conversations.list`, below what is asked; for a lead with many. */
  conversationsPage?: number;
  /** Rows of a page of `leads.timeline`, whatever is asked: hundreds of messages in one answer. */
  timelinePage?: number;
  /** How many unread leads the server looks through for one page (its `UNREAD_SCAN_MAX`). */
  unreadScan?: number;
}

export function createStandIn(options: StandInOptions = {}) {
  const features = [...(options.features ?? ALL_FEATURES)];
  const me = { version: 1, grants: options.grants ?? {} };
  const leads = new Map<string, Lead>();
  const conversations = new Map<string, { row: RecordRow; thread: Thread | null }>();
  const messages = new Map<string, Message>();
  /** What a send answered, by its `commandId`: the first attempt, for ever. */
  const commands = new Map<string, string>();
  /** The `commandId`s of the record updates that were done. */
  const updates = new Set<string>();
  const calls: { procedure: Procedure; input: unknown; at: number }[] = [];
  /** The rights the server decides by. */
  const rights = { send: true, update: true };

  let last = 0;
  const id = (kind: string): string =>
    `0190a2c4-0000-7000-8000-${kind}${(++last).toString(16).padStart(10, '0')}`;

  // ---------- rows ----------

  const newRow = (typeId: string, rowId: string, values: Values): RecordRow => {
    const now = iso(Date.now());
    return {
      id: rowId,
      typeId,
      ownerId: null,
      createdAt: now,
      createdBy: null,
      updatedAt: now,
      updatedBy: null,
      version: 1,
      values,
    };
  };
  const changeRow = (row: RecordRow, values: Record<string, FieldValue | null>): RecordRow => {
    const next: Record<string, FieldValue> = { ...row.values };
    for (const [key, value] of Object.entries(values)) {
      if (value === null) delete next[key];
      else next[key] = value;
    }
    return { ...row, version: row.version + 1, updatedAt: iso(Date.now()), values: next };
  };
  const leadOf = (leadId: string): Lead => {
    const lead = leads.get(leadId);
    return lead && !lead.hidden ? lead : refuse('NOT_FOUND');
  };
  const conversationOf = (conversationId: string) => {
    const found = conversations.get(conversationId);
    if (!found || leads.get(String(found.row.values[f.conversation('lead')]))?.hidden) {
      return refuse('NOT_FOUND');
    }
    return found;
  };
  const messageOf = (messageId: string): Message => messages.get(messageId) ?? refuse('NOT_FOUND');
  const ofLead = (leadId: string) =>
    [...conversations.values()].filter((c) => c.row.values[f.conversation('lead')] === leadId);

  // ---------- items ----------

  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  const leadItem = (lead: Lead): InboxLeadItem => ({
    row: lead.row,
    channels: (lead.row.values[f.lead('channels')] as string[] | undefined) ?? [],
    lastMessagePreview: text(lead.row.values[f.lead('last_message_preview')]),
    lastChannel: text(lead.row.values[f.lead('last_channel')]),
    lastMessageAt: text(lead.row.values[f.lead('last_message_at')]),
    unreadCount: lead.unread,
    lastInboundAt: lead.inboundAt,
  });
  const conversationItem = (conversationId: string): InboxConversationItem => {
    const { row, thread } = conversationOf(conversationId);
    return { row, channelKind: thread?.kind ?? null, state: thread?.state ?? null };
  };
  const messageItem = (m: Message): InboxMessageItem => ({
    row: m.row,
    conversationId: m.conversationId,
    channel: conversations.get(m.conversationId)?.thread?.kind ?? null,
    deliveryState: { ...m.delivery },
    ...(m.senderProven === undefined ? {} : { senderProven: m.senderProven }),
  });

  // ---------- the state's own changes ----------

  const windowOf = (thread: Thread): InboxReplyOptions['window'] => {
    const length = WINDOW[thread.kind];
    if (length === undefined) return { state: 'none', closesAt: null };
    const end = (thread.inboundAt ?? 0) + length;
    return thread.shut || end <= Date.now()
      ? { state: 'closed', closesAt: null }
      : { state: 'open', closesAt: iso(end) };
  };
  const held = (lead: Lead): boolean =>
    lead.hold === null || (lead.hold !== undefined && Date.parse(lead.hold) > Date.now());
  const hold = (leadId: string, until: string | null): void => {
    const lead = leads.get(leadId);
    if (!lead) throw new Error(`the stand-in has no lead ${leadId}`);
    lead.hold = until;
    for (const c of ofLead(leadId)) {
      c.row = changeRow(c.row, { [f.conversation('ai_state')]: 'paused' });
    }
  };

  interface NewMessage {
    direction: 'in' | 'out';
    author: 'customer' | 'member' | 'ai' | 'system';
    body: string;
    state: string;
    /** When it was sent; now by default. */
    at?: number;
    template?: { name: string; language: string };
    files?: InboxFile[];
    /** Whether the address of an incoming e-mail was confirmed. */
    senderProven?: boolean | null;
  }
  const addMessage = (conversationId: string, m: NewMessage): Message => {
    const conversation = conversations.get(conversationId);
    if (!conversation) throw new Error(`the stand-in has no conversation ${conversationId}`);
    const leadId = String(conversation.row.values[f.conversation('lead')]);
    const lead = leads.get(leadId) as Lead;
    const at = m.at ?? Date.now();
    const files = m.files ?? [];
    const message: Message = {
      row: newRow(MESSAGE_TYPE, id('c0'), {
        [f.message('conversation')]: conversationId,
        [f.message('direction')]: m.direction,
        [f.message('author')]: m.author,
        ...(m.author === 'member' ? { [f.message('author_user')]: MEMBER } : {}),
        [f.message('body')]: m.body,
        [f.message('sent_at')]: iso(at),
        [f.message('kind')]: 'text',
        ...(m.template
          ? {
              [f.message('template_name')]: m.template.name,
              [f.message('template_language')]: m.template.language,
            }
          : {}),
        ...(files.length > 0 ? { [f.message('attachments')]: files.map((x) => x.id) } : {}),
      }),
      leadId,
      conversationId,
      delivery: {
        direction: m.direction,
        state: m.state,
        errorCode: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        failedAt: null,
      },
      files,
      senderProven: m.senderProven,
    };
    messages.set(message.row.id, message);
    // A draft is not a message of the conversation yet.
    if (m.state === 'draft') return message;
    if (iso(at) >= String(lead.row.values[f.lead('last_message_at')] ?? '')) {
      const kind = conversation.thread?.kind ?? 'test';
      const channels = (lead.row.values[f.lead('channels')] as string[] | undefined) ?? [];
      lead.row = changeRow(lead.row, {
        [f.lead('last_message_at')]: iso(at),
        [f.lead('last_message_preview')]: m.body.slice(0, 100),
        [f.lead('last_channel')]: kind,
        [f.lead('channels')]: [...new Set([...channels, kind])],
      });
    }
    if (iso(at) >= String(conversation.row.values[f.conversation('last_message_at')] ?? '')) {
      conversation.row = changeRow(conversation.row, {
        [f.conversation('last_message_at')]: iso(at),
        [f.conversation('last_message_preview')]: m.body.slice(0, 100),
      });
    }
    if (m.direction === 'in') {
      lead.unread += 1;
      lead.inboundAt = iso(at);
      if (conversation.thread) {
        conversation.thread.inboundAt = Math.max(conversation.thread.inboundAt ?? 0, at);
        conversation.thread.shut = false;
      }
    }
    return message;
  };

  // ---------- the levers of an answer ----------

  type Lever =
    | { do: 'lose' }
    | { do: 'fail' }
    | { do: 'refuse'; code: string; data: unknown }
    | { do: 'hold'; until: Promise<void> };
  const levers = new Map<Procedure, Lever[]>();
  const pull = (procedure: Procedure, lever: Lever): void =>
    void levers.set(procedure, [...(levers.get(procedure) ?? []), lever]);

  /** A procedure of the client: counted, and under its next lever. */
  const procedure =
    <I, O>(name: Procedure, run: (input: I) => O) =>
    async (input: I): Promise<O> => {
      calls.push({ procedure: name, input: structuredClone(input), at: Date.now() });
      const [lever, ...rest] = levers.get(name) ?? [];
      levers.set(name, rest);
      if (lever?.do === 'refuse') return refuse(lever.code, lever.data);
      if (lever?.do === 'hold') await lever.until;
      const answer = structuredClone(run(input));
      // The effect stands; only its answer is gone.
      if (lever?.do === 'lose') throw new TypeError('Failed to fetch');
      if (lever?.do === 'fail') return refuse('INTERNAL_SERVER_ERROR');
      return answer;
    };

  // ---------- reads ----------

  /**
   * A page of rows in the server's order, after the row the cursor names; `down`: equal times by
   * the larger id first.
   */
  function page<T>(
    rows: readonly T[],
    keyOf: (row: T) => { at: string; id: string },
    of: string,
    input: { cursor?: string | undefined; limit?: number | undefined },
    max: number,
    down = false,
  ): { items: T[]; nextCursor: string | null } {
    const sorted = [...rows].sort((a, b) => {
      const [x, y] = [keyOf(a), keyOf(b)];
      return x.at === y.at ? (x.id < y.id !== down ? -1 : 1) : x.at < y.at ? 1 : -1;
    });
    let from = 0;
    if (input.cursor !== undefined) {
      const after = JSON.parse(input.cursor) as { of: string; at: string; id: string };
      if (after.of !== of) return invalid('cursor', 'invalid_cursor');
      const next = sorted.findIndex((row) => {
        const key = keyOf(row);
        if (key.at !== after.at) return key.at < after.at;
        return down ? key.id < after.id : key.id > after.id;
      });
      from = next === -1 ? sorted.length : next;
    }
    const items = sorted.slice(from, from + Math.min(input.limit ?? max, max));
    const end = items.at(-1);
    const more = from + items.length < sorted.length && end !== undefined;
    return { items, nextCursor: more ? JSON.stringify({ of, ...keyOf(end) }) : null };
  }

  interface ListInput {
    filter?: { channel?: string; assignee?: string | null; unreadOnly?: boolean };
    cursor?: string;
    limit?: number;
  }
  const listLeads = (input: ListInput) => {
    const { channel, assignee, unreadOnly } = input.filter ?? {};
    const meets = ({ row }: Lead): boolean => {
      const channels = (row.values[f.lead('channels')] as string[] | undefined) ?? [];
      if (channel !== undefined && !channels.includes(channel)) return false;
      const who = row.values[f.lead('assignee')];
      return assignee === undefined || (assignee === null ? who === undefined : who === assignee);
    };
    const keyOf = (l: Lead) => ({
      at: String(l.row.values[f.lead('last_message_at')] ?? ''),
      id: l.row.id,
    });
    const of = JSON.stringify([channel, assignee, unreadOnly]);
    if (!unreadOnly) {
      const rows = [...leads.values()].filter((l) => !l.hidden && meets(l));
      const { items, nextCursor } = page(rows, keyOf, of, input, LEADS_MAX);
      return { items: items.map(leadItem), nextCursor };
    }
    // Read from the leads' state: it looks on until the page is full, no lead is left, or it has
    // looked through so many. The cursor names only a lead the member may read.
    const limit = Math.min(input.limit ?? LEADS_MAX, LEADS_MAX);
    const scan = options.unreadScan ?? 1_000;
    const unread = [...leads.values()].filter((l) => l.unread > 0);
    const seen = page(unread, keyOf, of, { ...input, limit: scan }, scan, true);
    const full = seen.items.filter((l) => !l.hidden && meets(l))[limit - 1];
    const read = full ? seen.items.slice(0, seen.items.indexOf(full) + 1) : seen.items;
    const anchor = read.findLast((l) => !l.hidden);
    const more = read.length < seen.items.length || seen.nextCursor !== null;
    return {
      items: read.filter((l) => !l.hidden && meets(l)).map(leadItem),
      nextCursor: more && anchor ? JSON.stringify({ of, ...keyOf(anchor) }) : null,
    };
  };
  const timeline = (input: { leadId: string; cursor?: string; limit?: number }) => {
    leadOf(input.leadId);
    const threads = ofLead(input.leadId).map((c) => c.row.id);
    const { items, nextCursor } = page(
      [...messages.values()].filter((m) => threads.includes(m.conversationId)),
      (m) => ({ at: String(m.row.values[f.message('sent_at')]), id: m.row.id }),
      threads.sort().join(),
      options.timelinePage ? { ...input, limit: options.timelinePage } : input,
      options.timelinePage ?? 100,
    );
    return { items: items.map(messageItem), nextCursor };
  };
  const listConversations = (input: { filter?: unknown; cursor?: string; limit?: number }) => {
    const root = (input.filter as { root?: { op?: string; right?: { value?: string } } })?.root;
    if (root?.op !== 'eq') throw new Error('the stand-in lists the conversations of one lead');
    const { items, nextCursor } = page(
      ofLead(root.right?.value ?? ''),
      (c) => ({ at: String(c.row.values[f.conversation('last_message_at')] ?? ''), id: c.row.id }),
      JSON.stringify(input.filter),
      { ...input, limit: Math.min(input.limit ?? 50, options.conversationsPage ?? 200) },
      200,
    );
    return { items: items.map((c) => conversationItem(c.row.id)), nextCursor };
  };
  /** What the AI does on every channel, where the server says it. */
  let aiMode: 'draft' | 'auto' | undefined;
  const replyOptions = (input: { id: string }): InboxReplyOptions => {
    const { row, thread } = conversationOf(input.id);
    const none = { templates: [], templatesCut: false, templatesUnbound: false };
    if (!thread) {
      return { maySend: false, window: { state: 'none', closesAt: null }, ai: null, ...none };
    }
    const lead = leadOf(String(row.values[f.conversation('lead')]));
    return {
      maySend: rights.send,
      window: windowOf(thread),
      ai: !features.includes('inbox.ai.reply')
        ? null
        : held(lead)
          ? { state: 'paused', pausedUntil: lead.hold ?? null }
          : { state: 'on', pausedUntil: null, ...(aiMode ? { mode: aiMode } : {}) },
      ...none,
      templates: rights.send && thread.kind === 'whatsapp' ? thread.templates : [],
    };
  };

  // ---------- writes ----------

  interface SendInput {
    leadId: string;
    conversationId?: string;
    text?: string;
    template?: { name: string; language: string; params?: string[] | Record<string, string> };
    commandId: string;
  }
  const checkTemplate = (thread: Thread, sent: NonNullable<SendInput['template']>): string => {
    if (thread.kind !== 'whatsapp') return invalid('template', 'inbox_template_channel');
    const known = thread.templates.find(
      (t) => t.name === sent.name && t.language === sent.language,
    );
    if (!known) return invalid('template', 'inbox_template_not_approved');
    const params = sent.params ?? [];
    const filled = known.params.every(({ key }, i) => {
      const value = Array.isArray(params) ? params[i] : params[key];
      return typeof value === 'string' && value.trim() !== '';
    });
    const count = Array.isArray(params) ? params.length : Object.keys(params).length;
    if (
      !filled ||
      count !== known.params.length ||
      (count > 0 && Array.isArray(params) !== known.positional)
    ) {
      return invalid('template', 'inbox_template_params');
    }
    return known.body ?? known.name;
  };
  // In the server's order (`procedures/inbox.ts`, `queueOutbound`): the id is looked for last, so a
  // repeat of a message that is queued already may be refused.
  const send = (input: SendInput): InboxMessageItem => {
    const lead = leadOf(input.leadId);
    if (input.conversationId === undefined) return invalid('conversationId', 'inbox_no_channel');
    const { row, thread } = conversationOf(input.conversationId);
    if (row.values[f.conversation('lead')] !== input.leadId) return refuse('NOT_FOUND');
    if (!input.template && thread && windowOf(thread).state === 'closed') {
      return invalid('text', 'inbox_window_closed');
    }
    let body = (input.text ?? '').trim();
    if (input.template && body !== '') return invalid('text', 'inbox_text_with_template');
    if (!input.template && body === '') return invalid('text', 'required');
    if (!input.template && body.length > TEXT_MAX) return invalid('text', 'too_long');
    if (!thread) return invalid('conversationId', 'inbox_no_channel');
    if (!rights.send) return refuse('FORBIDDEN');
    if (input.template) body = checkTemplate(thread, input.template);
    const first = commands.get(input.commandId);
    if (first !== undefined) return messageItem(messageOf(first));
    const message = addMessage(input.conversationId, {
      direction: 'out',
      author: 'member',
      body,
      state: 'queued',
      ...(input.template ? { template: input.template } : {}),
    });
    commands.set(input.commandId, message.row.id);
    lead.unread = 0;
    if (features.includes('inbox.ai.reply')) {
      hold(input.leadId, lead.hold === null ? null : iso(Date.now() + 24 * HOUR));
    }
    return messageItem(message);
  };
  const mayUpdate = (): void => {
    if (!rights.update) refuse('FORBIDDEN');
  };
  const changeConversation = (
    input: { id: string; expectedVersion: number },
    values: Record<string, FieldValue | null>,
  ): InboxConversationItem => {
    const found = conversationOf(input.id);
    mayUpdate();
    if (found.row.version !== input.expectedVersion) {
      return refuse('CONFLICT', { current: found.row });
    }
    found.row = changeRow(found.row, values);
    return conversationItem(input.id);
  };
  const draftOf = (messageId: string): Message => {
    const message = messageOf(messageId);
    mayUpdate();
    if (message.delivery.state !== 'draft') return invalid('messageId', 'inbox_not_draft');
    return message;
  };

  const api = {
    me: {
      get: async () => ({ ...meOf(), features, grants: me.grants, permissionsVersion: me.version }),
    },
    records: {
      get: procedure('records.get', (input: { typeId: string; id: string }): RecordRow | null => {
        if (input.typeId === LEAD_TYPE) {
          const lead = leads.get(input.id);
          return lead && !lead.hidden ? lead.row : null;
        }
        return conversations.get(input.id)?.row ?? messages.get(input.id)?.row ?? null;
      }),
      update: procedure(
        'records.update',
        (input: {
          id: string;
          expectedVersion: number;
          values: Record<string, FieldValue | null>;
          commandId?: string;
        }) => {
          const lead = leadOf(input.id);
          // A known id answers the record of the first call, before anything is checked.
          if (input.commandId && updates.has(input.commandId)) return lead.row;
          mayUpdate();
          if (lead.row.version !== input.expectedVersion) {
            return refuse('CONFLICT', { current: lead.row });
          }
          lead.row = changeRow(lead.row, input.values);
          if (input.commandId) updates.add(input.commandId);
          return lead.row;
        },
      ),
      list: async () => ({ rows: [], nextCursor: null }),
      totals: async () => ({ groups: [], truncated: false }),
      labels: async () => ({}),
    },
    people: {
      list: async (input: { ids?: string[]; query?: string }) => ({
        people: [
          { id: MEMBER, name: 'A' },
          { id: COLLEAGUE, name: 'Bea' },
        ].filter((p) =>
          input.ids
            ? input.ids.includes(p.id)
            : p.name.toLowerCase().startsWith((input.query ?? '').toLowerCase()),
        ),
      }),
    },
    // The feed of the provider finds nothing; a change comes by the lever `feed`.
    changes: { since: async () => feedAnswer({ permissionsVersion: me.version }) },
    inbox: {
      leads: {
        list: procedure('inbox.leads.list', listLeads),
        timeline: procedure('inbox.leads.timeline', timeline),
        markRead: procedure('inbox.leads.markRead', (input: { leadId: string }) => {
          leadOf(input.leadId).unread = 0;
          return {};
        }),
      },
      conversations: {
        list: procedure('inbox.conversations.list', listConversations),
        get: procedure('inbox.conversations.get', (input: { id: string }) =>
          conversationItem(input.id),
        ),
        replyOptions: procedure('inbox.conversations.replyOptions', replyOptions),
        setStatus: procedure(
          'inbox.conversations.setStatus',
          (input: { id: string; expectedVersion: number; status: string }) =>
            changeConversation(input, { [f.conversation('status')]: input.status }),
        ),
        assign: procedure(
          'inbox.conversations.assign',
          (input: { id: string; expectedVersion: number; userId: string | null }) =>
            changeConversation(input, { [f.conversation('assignee')]: input.userId }),
        ),
        takeOver: procedure(
          'inbox.conversations.takeOver',
          (input: { id: string; until?: 'released' }) => {
            const { row } = conversationOf(input.id);
            mayUpdate();
            const until = input.until ? null : iso(Date.now() + 24 * HOUR);
            hold(String(row.values[f.conversation('lead')]), until);
            return { id: input.id, aiState: 'paused', pausedUntil: until };
          },
        ),
        release: procedure('inbox.conversations.release', (input: { id: string }) => {
          const { row } = conversationOf(input.id);
          mayUpdate();
          const lead = leadOf(String(row.values[f.conversation('lead')]));
          if (!stuck.has(lead.row.id)) delete lead.hold;
          return { id: input.id, aiState: held(lead) ? 'paused' : 'on' };
        }),
      },
      messages: {
        send: procedure('inbox.messages.send', send),
        retry: procedure('inbox.messages.retry', (input: { messageId: string }) => {
          const { delivery } = messageOf(input.messageId);
          if (delivery.direction !== 'out' || delivery.state !== 'failed') {
            return invalid('messageId', 'inbox_not_failed');
          }
          Object.assign(delivery, { state: 'queued', errorCode: null, failedAt: null });
          return { state: 'queued' };
        }),
        approveDraft: procedure(
          'inbox.messages.approveDraft',
          (input: { messageId: string; text?: string }) => {
            const draft = draftOf(input.messageId);
            if (input.text !== undefined && input.text.trim() === '') {
              return invalid('text', 'required');
            }
            if ((input.text?.length ?? 0) > TEXT_MAX) return invalid('text', 'too_long');
            const edited = input.text !== undefined && input.text !== bodyOf(draft.row);
            draft.row = changeRow(draft.row, {
              [f.message('author_user')]: MEMBER,
              ...(edited && input.text !== undefined
                ? { [f.message('author')]: 'member', [f.message('body')]: input.text }
                : {}),
            });
            draft.delivery.state = 'queued';
            return { messageId: input.messageId, state: 'queued' };
          },
        ),
        discardDraft: procedure('inbox.messages.discardDraft', (input: { messageId: string }) => {
          messages.delete(draftOf(input.messageId).row.id);
          return {};
        }),
      },
    },
    files: {
      info: procedure('files.info', (input: { recordId: string; fieldId: string }) => {
        if (input.fieldId !== f.message('attachments')) return refuse('NOT_FOUND');
        return { files: messageOf(input.recordId).files };
      }),
      download: procedure('files.download', (input: { recordId: string; fileId: string }) => {
        const file = messageOf(input.recordId).files.find((x) => x.id === input.fileId);
        if (!file) return refuse('NOT_FOUND');
        if (file.status === 'scanning') return refuse('CONFLICT', { reason: 'file_not_ready' });
        if (file.status !== 'clean') return refuse('CONFLICT', { reason: 'file_blocked' });
        return {
          url: `https://files.example.test/${file.id}?n=${calls.length}`,
          expiresAt: iso(Date.now() + 60_000),
        };
      }),
    },
  };
  /** Leads whose hold the member cannot reach: `release` leaves it. */
  const stuck = new Set<string>();

  const feeds = new WeakMap<QueryClient, ReturnType<typeof createFeedAnswers>>();

  return {
    api: api as unknown as RuntimeApi,
    features,
    calls,
    rights,
    /** Calls of `procedure`, or of all, since the last `forget`. */
    count: (name?: Procedure): number =>
      name ? calls.filter((c) => c.procedure === name).length : calls.length,
    /** The calls by procedure. */
    counts: (): Partial<Record<Procedure, number>> => {
      const found: Partial<Record<Procedure, number>> = {};
      for (const c of calls) found[c.procedure] = (found[c.procedure] ?? 0) + 1;
      return found;
    },
    forget: (): void => void calls.splice(0),

    // What is there.
    addLead(name: string, over: { assignee?: string; hidden?: boolean } = {}): string {
      const leadId = id('a0');
      leads.set(leadId, {
        row: newRow(LEAD_TYPE, leadId, {
          [f.lead('name')]: name,
          ...(over.assignee ? { [f.lead('assignee')]: over.assignee } : {}),
        }),
        unread: 0,
        inboundAt: null,
        hidden: over.hidden ?? false,
      });
      return leadId;
    },
    /** `thread` false: a conversation nobody can answer. */
    addConversation(
      leadId: string,
      kind: InboxChannelKind,
      over: { thread?: boolean; templates?: Template[] } = {},
    ): string {
      const conversationId = id('b0');
      conversations.set(conversationId, {
        row: newRow(CONVERSATION_TYPE, conversationId, {
          [f.conversation('subject')]: `Conversation on ${kind}`,
          [f.conversation('channel')]: kind,
          [f.conversation('status')]: 'open',
          [f.conversation('lead')]: leadId,
        }),
        thread:
          over.thread === false
            ? null
            : {
                kind,
                leadId,
                state: 'open',
                inboundAt: null,
                shut: false,
                templates: over.templates ?? [],
              },
      });
      return conversationId;
    },
    /** A message with everything the server stores; answers its id. */
    addMessage: (conversationId: string, message: Partial<NewMessage> = {}): string =>
      addMessage(conversationId, {
        direction: 'in',
        author: 'customer',
        body: 'Hello',
        state: 'stored',
        ...message,
      }).row.id,
    /** An AI draft in the conversation. */
    addDraft: (conversationId: string, body: string): string =>
      addMessage(conversationId, { direction: 'out', author: 'ai', body, state: 'draft' }).row.id,

    // What the server holds.
    lead: (leadId: string) => leads.get(leadId),
    conversation: (conversationId: string) => conversations.get(conversationId),
    message: (messageId: string) => messages.get(messageId),
    messagesOf: (leadId: string) => [...messages.values()].filter((m) => m.leadId === leadId),

    // The levers of an answer.
    /** The next call takes effect and its answer never comes. */
    loseNext: (name: Procedure): void => pull(name, { do: 'lose' }),
    /** The next call takes effect and is answered 500. */
    failNext: (name: Procedure): void => pull(name, { do: 'fail' }),
    /** The next call is refused, without effect. */
    refuseNext: (name: Procedure, code: string, data?: unknown): void =>
      pull(name, { do: 'refuse', code, data }),
    /** The same for a `VALIDATION` with one issue. */
    invalidNext: (name: Procedure, path: string, code: string): void =>
      pull(name, { do: 'refuse', code: 'VALIDATION', data: { issues: [{ path, code }] } }),
    /** The next call is answered when the function given back is called. */
    holdNext(name: Procedure): () => void {
      const gate = deferred<void>();
      pull(name, { do: 'hold', until: gate.promise });
      return () => gate.resolve();
    },

    // What others do.
    /** The customer writes; answers the message's id. */
    customerWrites: (conversationId: string, body = 'Hello'): string =>
      addMessage(conversationId, { direction: 'in', author: 'customer', body, state: 'stored' }).row
        .id,
    setDelivery(messageId: string, state: string, errorCode: string | null = null): void {
      const at = iso(Date.now());
      Object.assign(messageOf(messageId).delivery, {
        state,
        errorCode,
        ...(state === 'sent' ? { sentAt: at } : {}),
        ...(state === 'delivered' ? { deliveredAt: at } : {}),
        ...(state === 'read' ? { readAt: at } : {}),
        ...(state === 'failed' ? { failedAt: at } : {}),
      });
    },
    /** The scanner has answered for a file of a message, or something else happened to it. */
    setFile(messageId: string, fileId: string, status: InboxFile['status']): void {
      const message = messageOf(messageId);
      message.files = message.files.map((x) => (x.id === fileId ? { ...x, status } : x));
    },
    closeWindow(conversationId: string): void {
      const thread = conversations.get(conversationId)?.thread;
      if (thread) thread.shut = true;
    },
    /** A colleague holds the AI for the lead; `stays`: the member's `release` does not reach it. */
    /** The AI answers by itself (`auto`) or writes drafts, and the options say which. */
    setAiMode(mode: 'draft' | 'auto'): void {
      aiMode = mode;
    },
    colleagueHolds(leadId: string, until: string | null = null, stays = false): void {
      hold(leadId, until);
      if (stays) stuck.add(leadId);
      else stuck.delete(leadId);
    },
    colleagueDiscards: (messageId: string): void => void messages.delete(messageId),
    /** A colleague changes a lead, a conversation or a message: its version moves on. */
    colleagueChanges(rowId: string, values: Record<string, FieldValue | null> = {}): void {
      const holder = leads.get(rowId) ?? conversations.get(rowId) ?? messages.get(rowId);
      if (!holder) throw new Error(`the stand-in has no row ${rowId}`);
      holder.row = changeRow(holder.row, values);
    },
    /** The member may not read the lead any more. */
    hideLead(leadId: string): void {
      const lead = leads.get(leadId);
      if (lead) lead.hidden = true;
    },
    /** The member's rights changed: `me` answers another `permissionsVersion`. */
    newRights(): void {
      me.version += 1;
    },

    /**
     * An answer of the change feed arrives in `client`, as the provider's own feed applies one.
     * Without `over` it names nothing.
     */
    feed(client: QueryClient, over: Partial<FeedAnswer> = {}): void {
      let answers = feeds.get(client);
      if (!answers) {
        answers = createFeedAnswers({ client, tenantId: TENANT, onVersions() {} });
        feeds.set(client, answers);
      }
      answers.handle(feedAnswer({ permissionsVersion: me.version, ...over }));
    },
  };
}
export type StandIn = ReturnType<typeof createStandIn>;

const bodyOf = (row: RecordRow): unknown => row.values[f.message('body')];
