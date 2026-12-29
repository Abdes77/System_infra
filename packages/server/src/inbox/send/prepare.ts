// Step "prepare" of the send job `inbox.send` (docs/design/part-36.md D10, D11; autobuild/SPEC.md
// QINB.11): what one outbound message becomes before it leaves. Ported from the owner's repository
// (`packages/pipeline/src/send/prepare.ts`: `prepareSend`, `textToHtml`, `optionsAsText`; and
// `packages/channels/email/src/server/pipeline-parts.ts`: `createEmailComposer`, see
// THIRD_PARTY.md). The source's takeover and opt-out (`mayReachOptedOut`: TINB3) checks are not
// part of this step, nor its media messages. A WhatsApp template (TINB2S07) is read from the
// record's template fields and planned as one `template` part; the messaging window is checked by
// the job before each part (`window.ts`), not here.
//
// The message row is read again, and its record through the inbox's system store (the store
// answers only the bound types): the text and the author come from the record, never from the
// job's event. The recipient is the conversation's identity on the channel. A text is split by
// the channel's `maxTextLength` (`splitText`); an email is one part, composed as the business's
// reply in the customer's thread: `In-Reply-To` the customer's latest message, `References` the
// thread's message ids (RFC 5322 §3.6.4), the subject "Re: …" of what it answers. An address on
// the tenant's suppression list (T09C, `checkEmailSuppression`) ends the plan here, before any
// SMTP connection is opened. Nothing of a message's text reaches an error or a code.
// TINB3S07: the plan carries the record's `author_user` (a member who approved an AI draft), for
// the send-time withhold of `job.ts` (the takeover and opt-out checks the source made here).
import type { TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import { checkEmailSuppression, EmailLogRefused } from '../../email/log.ts';
import type { InboxBindings } from '../binding.ts';
import type {
  ChannelAdapter,
  ChannelKind,
  OutboundMessage,
  SendParts,
} from '../channels/contract.ts';
import { normalizeAddress } from '../email/addresses.ts';
import { normalizeMessageId, replyReferences, replySubject } from '../email/thread.ts';
import { storedTemplateMessage } from '../whatsapp/templates.ts';
import type { SendErrorCode } from './failures.ts';
import { splitText } from './split.ts';

/** The authors of an outbound message record. */
export type SendAuthor = 'member' | 'ai' | 'system';

/** The channel of a message, as the send needs it (its secret box is opened only in the job). */
export interface SendChannel {
  id: string;
  kind: ChannelKind;
  status: string;
  externalId: string;
  /** The connection the channel sends through (WhatsApp, Messenger, Instagram); else null. */
  connectionId: string | null;
  settings: unknown;
  secretBox: unknown;
}

/** Where a message goes, without the message itself (`SendParts` but `message`). */
export type SendTargetInfo = Omit<SendParts, 'message'>;

export type SendPlan =
  | { readonly kind: 'done'; readonly reason: string }
  | { readonly kind: 'fail'; readonly code: SendErrorCode }
  | {
      readonly kind: 'send';
      readonly channel: SendChannel;
      readonly adapter: ChannelAdapter;
      readonly conversationId: string;
      /** The lead of the conversation's identity; null when it has none (yet). */
      readonly leadId: string | null;
      readonly leadTypeId: string | null;
      readonly author: SendAuthor;
      /** The member the record names as its writer (`author_user`); null when none. */
      readonly authorUser: string | null;
      /** The whole text, for the conversation's and the lead's preview. */
      readonly text: string;
      /** When the message was queued (the paused channel's give-up time counts from it). */
      readonly queuedAt: string | null;
      readonly parts: readonly OutboundMessage[];
      readonly target: SendTargetInfo;
    };

/** Options as plain lines under the text (for a channel without tap-to-answer options). */
export function optionsAsText(text: string, options: readonly string[]): string {
  return `${text}\n\n${options.map((option) => `• ${option}`).join('\n')}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Plain text as minimal HTML paragraphs; `dir="auto"` lets the reader's program choose the
 * direction of each paragraph.
 */
export function textToHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => `<p dir="auto">${escapeHtml(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/** The threading of an email reply: what it answers and the thread's ids. */
export interface EmailThreading {
  inReplyTo: string | null;
  references: string[];
  subject: string;
}

/** What the composer is given. */
export interface ComposeRequest {
  readonly messageId: string;
  readonly conversationId: string;
  readonly author: SendAuthor;
  readonly text: string;
  readonly threading: EmailThreading;
}

/**
 * The business's email for a stored reply. The source's composer adds a greeting, a sign-off, a
 * quote of the customer's message and copies from the tenant's settings; the inbox has no such
 * settings yet, so the reply is sent as it was written (as the source sends a person's reply),
 * with the thread's subject and no copies. The sender's name is the channel's (`fromName`).
 */
export function createEmailComposer() {
  return {
    channel: 'email' as const,
    compose(input: ComposeRequest): Extract<OutboundMessage, { kind: 'email' }> {
      return {
        kind: 'email',
        subject: input.threading.subject,
        text: input.text,
        html: textToHtml(input.text),
        cc: [],
        fromName: null,
      };
    },
  };
}

const emailComposer = createEmailComposer();

/** The outbound row as the plan reads it. */
type MessageRow = {
  state: string;
  conversation_id: string;
  channel_id: string;
  queued_at: Date | null;
};

/**
 * Plans the send of `messageId` (claimed `sending` by this run): the parts and where they go, or
 * `fail` with a code, or `done` when there is nothing to do. `adapterOf` gives the adapter of a
 * channel kind (null when none is registered). Throws `InboxBindingError` when the binding is
 * stale (the run fails and is retried; the row stays as it is).
 */
export async function prepareSend(
  db: TenantDb,
  records: { store: RecordStore; bindings: InboxBindings },
  messageId: string,
  adapterOf: (kind: ChannelKind) => ChannelAdapter | null,
): Promise<SendPlan> {
  const { store, bindings } = records;
  const [message] = await db.read((tx) =>
    tx.query<MessageRow>(
      `select state, conversation_id, channel_id, queued_at from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'`,
      [tx.tenantId, messageId],
    ),
  );
  if (!message) return { kind: 'done', reason: 'not_found' };
  if (message.state !== 'sending') return { kind: 'done', reason: `state_${message.state}` };

  const channel = await readChannel(db, message.channel_id);
  if (!channel) return { kind: 'fail', code: 'channel_gone' };
  const adapter = adapterOf(channel.kind);
  if (!adapter) return { kind: 'fail', code: 'no_adapter' };

  const record = await store.get(bindings.inbox_message.typeId, messageId);
  if (!record) return { kind: 'fail', code: 'message_gone' };
  const f = bindings.inbox_message.fields;
  const body = record.values[f.body];
  const text = typeof body === 'string' ? body.trim() : '';
  const authorValue = record.values[f.author];
  const author: SendAuthor =
    authorValue === 'member' || authorValue === 'ai' ? authorValue : 'system';
  if (text.length === 0) return { kind: 'fail', code: 'empty' };
  const template = storedTemplateMessage(bindings, record.values);
  if (template === 'invalid') return { kind: 'fail', code: 'template_invalid' };
  const authorUserValue = record.values[f.author_user];
  const authorUser =
    typeof authorUserValue === 'string' && authorUserValue.length > 0 ? authorUserValue : null;

  const thread = await readThread(db, message.conversation_id);
  if (!thread) return { kind: 'fail', code: 'message_gone' };
  if (!thread.recipient) return { kind: 'fail', code: 'no_recipient' };

  let email: SendTargetInfo['email'] = null;
  let recipient = thread.recipient;
  let parts: OutboundMessage[];
  if (channel.kind === 'email') {
    const address = normalizeAddress(recipient);
    if (address === null) return { kind: 'fail', code: 'invalid_recipient' };
    recipient = address;
    // The suppression list first: a suppressed address gets no SMTP connection at all.
    try {
      if ((await checkEmailSuppression(db.tenantId, address)).suppressed) {
        return { kind: 'fail', code: 'suppressed' };
      }
    } catch (error) {
      if (error instanceof EmailLogRefused) return { kind: 'fail', code: 'invalid_recipient' };
      throw error;
    }
    const threading = await emailThreading(db, store, bindings, message.conversation_id);
    email = threading;
    parts = [
      emailComposer.compose({
        messageId,
        conversationId: message.conversation_id,
        author,
        text,
        threading,
      }),
    ];
  } else if (template !== null) {
    // The rendered body is the record's text (the preview); the template is what is sent.
    parts = [template];
  } else {
    parts = textParts(text, adapter);
    if (parts.length === 0) return { kind: 'fail', code: 'empty' };
  }

  return {
    kind: 'send',
    channel,
    adapter,
    conversationId: message.conversation_id,
    leadId: thread.leadId,
    leadTypeId: thread.leadTypeId,
    author,
    authorUser,
    text,
    queuedAt: message.queued_at ? new Date(message.queued_at).toISOString() : null,
    parts,
    target: {
      conversationId: message.conversation_id,
      recipientExternalId: recipient,
      externalThreadId: thread.externalThreadId,
      // Chat replies do not quote the customer's message; email threads by its id.
      replyToExternalMessageId: email?.inReplyTo ?? null,
      // The job sets the window of each part (`partWindow`) just before it is sent.
      window: { open: true, closesAt: null },
      email,
      sentByHuman: author === 'member',
    },
  };
}

/** A plain text as the parts the channel takes. */
const textParts = (text: string, adapter: ChannelAdapter): OutboundMessage[] =>
  splitText(text, adapter.capabilities.maxTextLength).map((chunk) => ({
    kind: 'text',
    text: chunk,
  }));

/** What the record of a message that went out in full takes (`markSent` of `job.ts`). */
export type SentTarget = Pick<
  Extract<SendPlan, { kind: 'send' }>,
  'conversationId' | 'leadId' | 'leadTypeId' | 'text'
> & { readonly channel: Pick<SendChannel, 'id' | 'kind'> };

/**
 * How many parts the message has and where its sending is recorded, whatever its state and
 * without asking whether it may still be sent (`unsent.ts`: the parts may have left before the
 * account was shut). Null when that cannot be told any more: its channel, record or thread is gone.
 */
export async function countParts(
  db: TenantDb,
  records: { store: RecordStore; bindings: InboxBindings },
  messageId: string,
  adapterOf: (kind: ChannelKind) => ChannelAdapter | null,
): Promise<{ readonly parts: number; readonly target: SentTarget } | null> {
  const { store, bindings } = records;
  const [message] = await db.read((tx) =>
    tx.query<{ conversation_id: string; channel_id: string }>(
      `select conversation_id, channel_id from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'`,
      [tx.tenantId, messageId],
    ),
  );
  if (!message) return null;
  const channel = await readChannel(db, message.channel_id);
  const adapter = channel ? adapterOf(channel.kind) : null;
  const record = await store.get(bindings.inbox_message.typeId, messageId);
  const thread = await readThread(db, message.conversation_id);
  if (!channel || !adapter || !record || !thread) return null;
  const body = record.values[bindings.inbox_message.fields.body];
  const text = typeof body === 'string' ? body.trim() : '';
  // As `prepareSend`: an email and a template are one part each.
  const whole = channel.kind === 'email' || storedTemplateMessage(bindings, record.values) !== null;
  return {
    parts: whole ? 1 : textParts(text, adapter).length,
    target: {
      conversationId: message.conversation_id,
      leadId: thread.leadId,
      leadTypeId: thread.leadTypeId,
      text,
      channel: { id: channel.id, kind: channel.kind },
    },
  };
}

/** The channel row of `channelId` in `db`'s tenant (also read by the reply job's presence). */
export async function readChannel(db: TenantDb, channelId: string): Promise<SendChannel | null> {
  const [row] = await db.read((tx) =>
    tx.query<{
      kind: ChannelKind;
      status: string;
      external_id: string;
      connection_id: string | null;
      settings: unknown;
      secret_box: unknown;
    }>(
      `select kind, status, external_id, connection_id, settings, secret_box
         from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channelId],
    ),
  );
  return row
    ? {
        id: channelId,
        kind: row.kind,
        status: row.status,
        externalId: row.external_id,
        connectionId: row.connection_id,
        settings: row.settings,
        secretBox: row.secret_box,
      }
    : null;
}

/** The conversation's thread: its identity's address on the channel and its lead. */
async function readThread(
  db: TenantDb,
  conversationId: string,
): Promise<{
  recipient: string | null;
  externalThreadId: string | null;
  leadId: string | null;
  leadTypeId: string | null;
} | null> {
  const [row] = await db.read((tx) =>
    tx.query<{
      external_thread_id: string | null;
      external_id: string | null;
      lead_id: string | null;
      lead_type_id: string | null;
    }>(
      `select t.external_thread_id, i.external_id, i.lead_id, i.lead_type_id
         from tenant.inbox_threads t
         left join tenant.inbox_identities i
           on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  if (!row) return null;
  return {
    recipient: row.external_id,
    externalThreadId: row.external_thread_id,
    leadId: row.lead_id,
    leadTypeId: row.lead_type_id,
  };
}

/** How many of the thread's latest ids before the answered message are read for References. */
const REFERENCE_WINDOW = 40;

/**
 * The threading of a reply in `conversationId`: `In-Reply-To` the customer's latest message,
 * `References` the thread's message ids up to it (oldest first, the first and the latest kept,
 * as `replyReferences` does), the subject of what it answers ("Re: …").
 */
async function emailThreading(
  db: TenantDb,
  store: RecordStore,
  bindings: InboxBindings,
  conversationId: string,
): Promise<EmailThreading> {
  const rows = await db.read(async (tx) => {
    const [parent] = await tx.query<{ message_id: string; external_id: string | null }>(
      `select message_id, external_id from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          and state = 'stored'
        order by created_at desc, message_id desc limit 1`,
      [tx.tenantId, conversationId],
    );
    if (!parent) return { parent: null, ids: [] as string[] };
    const ids = await tx.query<{ external_id: string }>(
      `select external_id from (
         (select external_id, created_at, message_id from tenant.inbox_messages
           where tenant_id = $1::uuid and conversation_id = $2::uuid and external_id is not null
             and state in ('stored', 'sent', 'delivered', 'read')
           order by created_at asc, message_id asc limit 1)
         union
         (select m.external_id, m.created_at, m.message_id from tenant.inbox_messages m
           join tenant.inbox_messages p on p.tenant_id = m.tenant_id and p.message_id = $3::uuid
           where m.tenant_id = $1::uuid and m.conversation_id = $2::uuid
             and m.external_id is not null and m.message_id <> p.message_id
             and m.state in ('stored', 'sent', 'delivered', 'read')
             and (m.created_at, m.message_id) < (p.created_at, p.message_id)
           order by m.created_at desc, m.message_id desc limit $4)
       ) chain
       order by created_at asc, message_id asc`,
      [tx.tenantId, conversationId, parent.message_id, REFERENCE_WINDOW],
    );
    return { parent, ids: ids.map((r) => r.external_id) };
  });

  const parentId = normalizeMessageId(rows.parent?.external_id ?? null);
  const earlier: string[] = [];
  for (const id of rows.ids) {
    const normal = normalizeMessageId(id);
    if (normal !== null && normal !== parentId && !earlier.includes(normal)) earlier.push(normal);
  }
  const references = replyReferences({ messageId: parentId, references: earlier, inReplyTo: null });

  // The subject of what the reply answers; else the conversation's.
  let subject: string | null = null;
  if (rows.parent) {
    const answered = await store.get(bindings.inbox_message.typeId, rows.parent.message_id);
    const value = answered?.values[bindings.inbox_message.fields.email_subject];
    if (typeof value === 'string' && value.trim()) subject = value;
  }
  if (subject === null) {
    const conversation = await store.get(bindings.inbox_conversation.typeId, conversationId);
    const value = conversation?.values[bindings.inbox_conversation.fields.subject];
    if (typeof value === 'string' && value.trim()) subject = value;
  }
  return { inReplyTo: parentId, references, subject: replySubject(subject) };
}
