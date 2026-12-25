// What a member can answer with in one conversation (TUI17S01; autobuild/SPEC.md QU17.1): the read
// behind `inbox.conversations.replyOptions`. It adds no rule of its own: the send right is
// `mayCreateAny` as `queueOutbound` asks it, the window `windowVerdict` as `inbox.messages.send`
// asks it, the AI's state `aiReplyIn` and `leadPausedUntil` as a takeover reads the holds, and a
// template's parameters the reading `checkTemplateParams` uses. It writes nothing.
//
// What the caller may not learn stays out: the window's end gives away when the customer last
// wrote, so it is answered only to a caller who may read that message (`readsLastInbound`: never
// without the read right on messages, and under a condition only when their own store returns it);
// templates are answered only to a caller who may send, without the channel's id, Meta's id,
// category or refusal reason. Whether the AI answers by itself or writes drafts shows in its
// messages, so it is answered only to a caller who reads them all, with who wrote them. A
// member's answer holds the AI for a set time, so the end of a hold gives away when a colleague last
// answered: it is answered only to a caller who reads the time of the messages besides.
//
// A template is offered only when `messages.send`, which carries body values alone, can send it.
import { ForbiddenError, type TenantReadTx, ValidationError } from '@erp/db';
import type { RecordRow } from '@erp/records';
import { type AiState, aiReplyIn, type InboxCaller } from './ai/drafts.ts';
import { readAiSettings } from './ai/settings.ts';
import type { InboxBindings } from './binding.ts';
import { leadPausedUntil } from './handoff/locks.ts';
import { readableConversation } from './leads.ts';
import { mayCreateAny } from './outbound.ts';
import { hasWindow, readWindowThread, windowVerdict } from './send/window.ts';
import {
  bodyOf,
  plainFrame,
  positionalVariables,
  type TemplateFrame,
  templateVariables,
} from './whatsapp/templates.ts';

/** The most templates of a channel that are read. */
const REPLY_TEMPLATES_MAX = 200;

/** An approved template as a member fills it in. */
interface ReplyTemplate extends TemplateFrame {
  name: string;
  language: string;
  body: string | null;
  positional: boolean;
  params: { key: string }[];
}

export interface ReplyOptions {
  maySend: boolean;
  window: { state: 'none' | 'open' | 'closed'; closesAt: string | null };
  ai: { state: AiState; pausedUntil?: string | null; mode?: 'draft' | 'auto' } | null;
  templates: ReplyTemplate[];
  templatesCut: boolean;
  templatesUnbound: boolean;
}

/** The parts of a member's request used here (a `TenantContext` is one). */
type ReplyOptionsCaller = Pick<InboxCaller, 'db' | 'store' | 'policy'> & {
  features: readonly string[];
};

/**
 * Whether the caller can read when the customer last wrote (`at`, the thread's `last_inbound_at`),
 * which the end of an open window gives away. Never without the read right on messages. With it
 * and no condition: yes, unless the message's `sent_at` is hidden from them. Under a condition the
 * caller's own store decides, as it decides every read: only when it returns a customer's message
 * of the conversation sent at that time. A question the store refuses (a field of it is hidden
 * from the caller) is a no.
 */
async function readsLastInbound(
  caller: ReplyOptionsCaller,
  b: InboxBindings,
  conversationId: string,
  at: Date | null,
): Promise<boolean> {
  const typeId = b.inbox_message.typeId;
  const f = b.inbox_message.fields;
  const rule = caller.policy.types[typeId] ?? caller.policy.all;
  if (rule?.read?.allow !== true) return false;
  if (rule.read.when === undefined && rule.read.via === undefined) {
    return !(rule.hidden ?? []).includes(f.sent_at);
  }
  if (at === null) return false;
  let rows: RecordRow[];
  try {
    const page = await caller.store.list({
      typeId,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: f.conversation }, right: { value: conversationId } },
            { op: 'eq', left: { field: f.direction }, right: { value: 'in' } },
          ],
        },
      },
      sort: [{ field: f.sent_at, dir: 'desc' }],
      limit: 1,
    });
    rows = page.rows;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof ValidationError) return false;
    throw error;
  }
  const sentAt = rows[0]?.values[f.sent_at];
  return typeof sentAt === 'string' && Date.parse(sentAt) >= at.getTime();
}

/** Whether the binding has the message fields a template send is recorded in. */
function templatesBound(b: InboxBindings): boolean {
  const f = b.inbox_message.fields;
  return Boolean(f.template_name && f.template_language && f.template_params);
}

/** The window for a member's free text now, with its end. */
function windowOf(
  thread: NonNullable<Awaited<ReturnType<typeof readWindowThread>>>,
): ReplyOptions['window'] {
  if (!hasWindow(thread.kind)) return { state: 'none', closesAt: null };
  const verdict = windowVerdict({
    kind: thread.kind,
    lastInboundAt: thread.lastInboundAt,
    now: new Date(),
    author: 'member',
    message: 'text',
  });
  if (!verdict.ok) return { state: 'closed', closesAt: null };
  return { state: 'open', closesAt: verdict.window.closesAt };
}

/**
 * A template with its parameters; null when no send fits it: its positions are not 1 to n, or it
 * needs a value outside its body.
 */
function replyTemplate(row: {
  name: string;
  language: string;
  components: unknown;
}): ReplyTemplate | null {
  const components = Array.isArray(row.components) ? row.components : [];
  const frame = plainFrame(components);
  if (frame === null) return null;
  const body = bodyOf(components);
  const keys = templateVariables(body ?? '');
  const positional = positionalVariables(keys);
  if (positional) {
    keys.sort((a, b) => Number(a) - Number(b));
    if (keys.some((key, index) => key !== String(index + 1))) return null;
  }
  return {
    name: row.name,
    language: row.language,
    body,
    positional,
    params: keys.map((key) => ({ key })),
    ...frame,
  };
}

/** The approved templates of the conversation's own channel, by name and language. */
async function channelTemplates(
  tx: TenantReadTx,
  conversationId: string,
): Promise<Pick<ReplyOptions, 'templates' | 'templatesCut'>> {
  const rows = await tx.query<{ name: string; language: string; components: unknown }>(
    `select w.name, w.language, w.components
       from tenant.inbox_threads t
       join tenant.inbox_wa_templates w on w.tenant_id = t.tenant_id and w.channel_id = t.channel_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid and w.status = 'approved'
      order by w.name, w.language
      limit ${REPLY_TEMPLATES_MAX + 1}`,
    [tx.tenantId, conversationId],
  );
  return {
    templates: rows
      .slice(0, REPLY_TEMPLATES_MAX)
      .map(replyTemplate)
      .filter((template) => template !== null),
    templatesCut: rows.length > REPLY_TEMPLATES_MAX,
  };
}

/**
 * What the caller can answer with in the conversation `id`; `NotFoundError` unless their store
 * returns it. A conversation without a thread, or whose channel is gone, cannot be answered.
 */
export async function replyOptions(
  caller: ReplyOptionsCaller,
  b: InboxBindings,
  id: string,
): Promise<ReplyOptions> {
  const { db, policy, features } = caller;
  const conversation = await readableConversation(caller.store, b, id);
  const messageType = b.inbox_message.typeId;
  const none = { templates: [], templatesCut: false, templatesUnbound: false };
  const thread = await readWindowThread(db, conversation.id);
  if (!thread) {
    return { maySend: false, window: { state: 'none', closesAt: null }, ai: null, ...none };
  }
  const maySend = mayCreateAny(policy, messageType);
  const withTemplates =
    maySend && thread.kind === 'whatsapp' && features.includes('inbox.whatsapp');
  const bound = templatesBound(b);
  const rule = policy.types[messageType] ?? policy.all;
  const { author, sent_at: sentAt } = b.inbox_message.fields;
  const hidden = rule?.hidden ?? [];
  const seesAuthors =
    rule?.read?.allow === true &&
    rule.read.when === undefined &&
    rule.read.via === undefined &&
    !hidden.includes(author);
  const seesAnswers = seesAuthors && !hidden.includes(sentAt);
  const withAi = features.includes('inbox.ai.reply');
  const aiEnabled = withAi && (await readAiSettings(db)).settings.enabled;
  const { ai, templates } = await db.read(async (tx) => {
    const reply = withAi ? await aiReplyIn(tx, conversation.id, aiEnabled) : null;
    const held =
      reply?.state !== 'paused'
        ? { pausedUntil: null }
        : seesAnswers
          ? { pausedUntil: await leadPausedUntil(tx, conversation.id) }
          : {};
    const mode = seesAuthors ? reply?.mode : null;
    return {
      ai: reply && { state: reply.state, ...held, ...(mode ? { mode } : {}) },
      templates: withTemplates && bound ? await channelTemplates(tx, conversation.id) : {},
    };
  });
  const window = windowOf(thread);
  // The end only to a caller who may read the message it is counted from.
  const closesAt =
    window.closesAt !== null &&
    (await readsLastInbound(caller, b, conversation.id, thread.lastInboundAt))
      ? window.closesAt
      : null;
  return {
    maySend,
    window: { state: window.state, closesAt },
    ai,
    ...none,
    ...templates,
    templatesUnbound: withTemplates && !bound,
  };
}
