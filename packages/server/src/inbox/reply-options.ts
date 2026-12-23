// What a member can answer with in one conversation (TUI17S01; autobuild/SPEC.md QU17.1): the read
// behind `inbox.conversations.replyOptions`. It adds no rule of its own: the send right is
// `mayCreateAny` as `queueOutbound` asks it, the window `windowVerdict` as `inbox.messages.send`
// asks it, the AI's state `aiStateIn` and `leadPausedUntil` as a takeover reads the holds, and a
// template's parameters the reading `checkTemplateParams` uses. It writes nothing.
//
// What the caller may not learn stays out: the window's end gives away when the customer last
// wrote, so it is null for a caller without the read right on messages; templates are answered
// only to a caller who may send, without the channel's id, Meta's id, category or refusal reason.
import type { TenantReadTx } from '@erp/db';
import type { AccessPolicy } from '@erp/records';
import { type AiState, aiStateIn, type InboxCaller } from './ai/drafts.ts';
import { readAiSettings } from './ai/settings.ts';
import type { InboxBindings } from './binding.ts';
import { leadPausedUntil } from './handoff/locks.ts';
import { readableConversation } from './leads.ts';
import { mayCreateAny } from './outbound.ts';
import { hasWindow, readWindowThread, windowVerdict } from './send/window.ts';
import { bodyOf, positionalVariables, templateVariables } from './whatsapp/templates.ts';

/** The most templates of a channel that are read. */
export const REPLY_TEMPLATES_MAX = 200;

/** An approved template as a member fills it in. */
export interface ReplyTemplate {
  name: string;
  language: string;
  body: string | null;
  positional: boolean;
  params: { key: string }[];
}

export interface ReplyOptions {
  maySend: boolean;
  window: { state: 'none' | 'open' | 'closed'; closesAt: string | null };
  ai: { state: AiState; pausedUntil: string | null } | null;
  templates: ReplyTemplate[];
  templatesCut: boolean;
  templatesUnbound: boolean;
}

/** The parts of a member's request used here (a `TenantContext` is one). */
export type ReplyOptionsCaller = Pick<InboxCaller, 'db' | 'store' | 'policy'> & {
  features: readonly string[];
};

/** Whether `policy` lets its holder read records of `typeId` at all (a condition aside). */
function mayReadAny(policy: AccessPolicy, typeId: string): boolean {
  const rule = policy.types[typeId] ?? policy.all;
  return rule?.read?.allow === true;
}

/** Whether the binding has the message fields a template send is recorded in. */
function templatesBound(b: InboxBindings): boolean {
  const f = b.inbox_message.fields;
  return Boolean(f.template_name && f.template_language && f.template_params);
}

/** The window for a member's free text now; its end only when `mayRead` messages. */
function windowOf(
  thread: NonNullable<Awaited<ReturnType<typeof readWindowThread>>>,
  mayRead: boolean,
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
  return { state: 'open', closesAt: mayRead ? verdict.window.closesAt : null };
}

/** A template with its parameters; null when its positions are not 1 to n: no send fits it. */
function replyTemplate(row: {
  name: string;
  language: string;
  components: unknown;
}): ReplyTemplate | null {
  const body = bodyOf(Array.isArray(row.components) ? row.components : []);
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
  const withAi = features.includes('inbox.ai.reply');
  const aiEnabled = withAi && (await readAiSettings(db)).settings.enabled;
  const { ai, templates } = await db.read(async (tx) => {
    const state = withAi ? await aiStateIn(tx, conversation.id, aiEnabled) : null;
    const pausedUntil = state === 'paused' ? await leadPausedUntil(tx, conversation.id) : null;
    return {
      ai: state === null ? null : { state, pausedUntil },
      templates: withTemplates && bound ? await channelTemplates(tx, conversation.id) : {},
    };
  });
  return {
    maySend,
    window: windowOf(thread, mayReadAny(policy, messageType)),
    ai,
    ...none,
    ...templates,
    templatesUnbound: withTemplates && !bound,
  };
}
