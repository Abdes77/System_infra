// What the runtime gives the inbox blocks (TUI17): the types of `useInbox()`. The runtime's half is
// `packages/runtime/src/data/inbox.ts`. Blocks import no API contract, so the items are written out
// here; `packages/runtime/test/inbox/types.test.ts` ties them to the contract of `inbox.*` and
// `files.*`.
import type { RecordRow } from '@erp/records/model';
import { type BlockDataError, type LoadStatus, useBlockRuntime } from './hooks.ts';

/** A refused or failed call of the inbox, as a screen explains it. */
export interface InboxRefusal extends BlockDataError {
  /**
   * What a text is chosen by: the code of the first issue (`inbox_window_closed`), else the
   * `reason`, else the error's own code. The server's `message` is English and never shown.
   */
  refusal: string;
  /** Nobody knows whether the call took effect: no answer came, or one that names no cause. */
  noAnswer: boolean;
}

export type InboxChannelKind = 'email' | 'whatsapp' | 'messenger' | 'instagram' | 'widget' | 'test';
export type InboxConversationStatus = 'open' | 'pending' | 'closed';

/** A lead of the list (`inbox.leads.list`); `unreadCount` is shared by all members. */
export interface InboxLeadItem {
  row: RecordRow;
  channels: string[];
  lastMessagePreview: string | null;
  lastChannel: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  lastInboundAt: string | null;
}

/** Where an outgoing message is on its way, or how an incoming one was stored. */
export interface InboxDeliveryState {
  direction: 'in' | 'out';
  /**
   * `staged`, `stored`, `draft`, `queued`, `sending`, `sent`, `delivered`, `read`, `failed` or
   * `skipped`; more may come.
   */
  state: string;
  errorCode: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
}

/** A message of a lead's timeline (`inbox.leads.timeline`). */
export interface InboxMessageItem {
  row: RecordRow;
  conversationId: string;
  channel: InboxChannelKind | null;
  deliveryState: InboxDeliveryState | null;
}

/** A conversation of a lead (`inbox.conversations.list`). */
export interface InboxConversationItem {
  row: RecordRow;
  channelKind: InboxChannelKind | null;
  /** The thread's state; null for a conversation without a thread. */
  state: 'open' | 'closed' | null;
}

/** What the member can answer with in one conversation (`inbox.conversations.replyOptions`). */
export interface InboxReplyOptions {
  maySend: boolean;
  window: { state: 'none' | 'open' | 'closed'; closesAt: string | null };
  ai: InboxAiHold | null;
  templates: {
    name: string;
    language: string;
    body: string | null;
    /** The values are sent as a list, else by name. */
    positional: boolean;
    params: { key: string }[];
    /** What the customer sees around the body; absent where the template has none. */
    header?: string;
    footer?: string;
    /** The words on its buttons. */
    buttons?: string[];
  }[];
  templatesCut: boolean;
  templatesUnbound: boolean;
}
interface InboxAiHold {
  state: 'on' | 'paused' | 'off';
  /**
   * The end of the hold; null until a member gives the conversation back. Absent for a member who
   * may not know it (they do not read every message).
   */
  pausedUntil?: string | null;
  /** When `on`: the AI answers by itself, or writes drafts; absent where that is not known. */
  mode?: 'draft' | 'auto';
}

/** A file of a message (`files.info`). */
export interface InboxFile {
  id: string;
  name: string;
  size: number;
  contentType: string;
  status: 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed';
  createdAt: string;
}

/** What the list shows; a member left out does not narrow it. */
export interface InboxLeadFilter {
  channel?: string;
  /** The assignee of the lead (not of a conversation); null: the leads of nobody. */
  assignee?: string | null;
  unreadOnly?: boolean;
}

/** A WhatsApp template to send. `preview` is its text for the screen and is never sent. */
export interface InboxTemplate {
  name: string;
  language: string;
  params: string[] | Record<string, string>;
  preview: string | null;
}

/** What one press sends. */
export type InboxInput =
  | { conversationId: string; text: string }
  | { conversationId: string; template: InboxTemplate };

/** A press the server has not confirmed: under way, or `unknown` when no answer came. */
export interface InboxAttempt {
  commandId: string;
  input: InboxInput;
  /** When it was pressed (ISO, UTC). */
  at: string;
  state: 'sending' | 'unknown';
}

/** What a member typed for a lead and did not send; kept while the app is open. */
export interface InboxDraft {
  text: string;
  /** The conversation the member chose; null: none chosen. */
  conversationId: string | null;
  template: { name: string; language: string; values: Record<string, string> } | null;
  /** The edited texts of AI drafts, by message id. */
  edits: Record<string, string>;
  /** The AI's text each of them began with, which nobody typed: it is no loss. */
  editedFrom?: Record<string, string>;
  /** Templates that were refused after another one was chosen: their values are there again. */
  returned?: NonNullable<InboxDraft['template']>[];
}

export type InboxSendResult =
  | { result: 'sent' }
  | { result: 'refused'; error: InboxRefusal }
  | { result: 'unknown' };

export interface InboxAiState {
  aiState: InboxAiHold['state'];
  /** Null after `release`, whose answer has no time: the reply options are read again. */
  pausedUntil: string | null;
}

/** What became of an AI draft; `draft`: it is still there, unsent. */
export type InboxDraftResult =
  | { result: 'sent' | 'replaced' | 'discarded' | 'draft' }
  | { result: 'refused'; error: InboxRefusal };

/**
 * A read. `error` can stand beside data: a repeat of the read that failed keeps what is shown, and
 * `status` stays `success`. Only a refusal that takes the data away (`NOT_FOUND`, `FORBIDDEN`)
 * empties it, with `status` `error`.
 */
interface InboxRead {
  status: LoadStatus;
  error: InboxRefusal | null;
  /** Reads again; does nothing while a read is under way. */
  refetch(): void;
}

export interface InboxLeadsState extends InboxRead {
  items: InboxLeadItem[];
  filter: InboxLeadFilter;
  /** Replaces the filter; it is kept while the app is open. */
  setFilter(filter: InboxLeadFilter): void;
  hasMore: boolean;
  loadingMore: boolean;
  /** Loads the next page; does nothing when there is none. */
  loadMore(): void;
}

export interface InboxLeadState extends InboxRead {
  /** Null when the lead does not exist or the member may not read it. */
  row: RecordRow | null;
}

export interface InboxTimelineState extends InboxRead {
  /** Oldest first. */
  messages: InboxMessageItem[];
  /** The presses the server has not confirmed, oldest first. */
  attempts: InboxAttempt[];
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Loads the page before the oldest message; does nothing when there is none. */
  loadOlder(): void;
  /** The customer's newest message that is loaded. */
  newestInbound: { conversationId: string; messageId: string } | null;
  /** Whether the lead has unread messages; null when the list was not read lately. */
  unread: boolean | null;
}

export interface InboxConversationsState extends InboxRead {
  /** Newest message first. */
  items: InboxConversationItem[];
}

export interface InboxReplyOptionsState extends InboxRead {
  /** Null for no conversation, and until they are read. */
  options: InboxReplyOptions | null;
}

export interface InboxFilesState extends InboxRead {
  files: InboxFile[];
}

/**
 * The inbox. The `use...` members are hooks. A write that rejects does so with an `InboxRefusal`.
 */
export interface InboxAccess {
  /** The tenant has the AI replies (`inbox.ai.reply`). */
  readonly ai: boolean;
  /** Files of a message can be read (`files.attachments`, and a client that calls it). */
  readonly files: boolean;
  /**
   * The member may change the configuration. It only chooses a sentence or a link; the server
   * decides every right.
   */
  readonly mayCustomize: boolean;

  /** The leads by their newest message; the filter and the loaded depth are kept. */
  useLeads(): InboxLeadsState;
  useLead(leadId: string): InboxLeadState;
  /** A lead's messages across its conversations. */
  useTimeline(leadId: string): InboxTimelineState;
  /** All conversations of a lead the member may read. */
  useConversations(leadId: string): InboxConversationsState;
  useReplyOptions(conversationId: string | null): InboxReplyOptionsState;
  /** What the member typed for a lead, and the way to change parts of it. */
  useDraft(leadId: string): [InboxDraft, (patch: Partial<InboxDraft>) => void];

  /** Sends once per press, also when the answer is lost; never rejects. */
  send(leadId: string, input: InboxInput): Promise<InboxSendResult>;
  /** Repeats an `unknown` attempt as it was. */
  repeat(leadId: string, commandId: string): Promise<InboxSendResult>;
  /** Queues a failed message again. */
  retry(leadId: string, messageId: string): Promise<void>;
  markRead(leadId: string): Promise<void>;
  /** On `CONFLICT` it rejects with the conversation as it is now (`current`). */
  setStatus(
    item: InboxConversationItem,
    status: InboxConversationStatus,
  ): Promise<InboxConversationItem>;
  /** The assignee of the conversation, not of the lead; the errors of `setStatus`. */
  assign(item: InboxConversationItem, userId: string | null): Promise<InboxConversationItem>;
  assignLead(row: RecordRow, userId: string | null): Promise<RecordRow>;

  /** Holds the AI for the whole lead; absent without `ai`, as the next three. */
  takeOver?(leadId: string, conversationId: string, until?: 'released'): Promise<InboxAiState>;
  /** Gives the lead back to the AI; the answer may still be `paused`. */
  release?(leadId: string, conversationId: string): Promise<InboxAiState>;
  /** Sends an AI draft, with `text` in the member's own words. */
  approveDraft?(leadId: string, messageId: string, text?: string): Promise<InboxDraftResult>;
  discardDraft?(leadId: string, messageId: string): Promise<InboxDraftResult>;

  /** The files of a message; absent without `files`, as `fileLink`. */
  useFiles?(messageId: string | null): InboxFilesState;
  /** A link that works for 60 seconds; ask for a new one at each press. */
  fileLink?(messageId: string, fileId: string, inline?: boolean): Promise<{ url: string }>;
}

/** The inbox, or null without the feature `inbox.core` or a client that calls it. */
export function useInbox(): InboxAccess | null {
  return useBlockRuntime('useInbox').inbox ?? null;
}
