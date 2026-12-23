// The context and the decision of one reply turn (TINB3S06, QINB.46, QINB.53; docs/design/part-36.md
// D12, 13 L6). Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/pipeline/src/reply/generate.ts`, owner's own
// code). Changes: the source's history and facts loaders and its engine are not ported
// (docs/DECISIONS.md "TINB3 (15 December 2026)"): the lead and its last messages across all its
// conversations are read with `leadTimeline` of `../../leads.ts` through the inbox's system store
// (`inboxRecords`); the turn is one `inboxModelTurn` (the AI SDK runs the steps) checked by
// `guardReply`; the after-hours directive and the turn's purpose are `describeSituation`'s;
// attachments and enrichers are left out (the message record has text only).
//
// No transaction is open while the model runs: every read here is done before the call, and the
// turn's writes are `commit.ts`'s, after it. No id reaches the model, and nothing the model
// returns names a conversation: the turn's conversation is the claim's.
//
// TSCH2S05b: the turn's tools are the kept ones and those of the tool providers
// (`../tools/providers.ts`), which get the conversation and lead read here, the claim's mode and the
// features of the run's runtime row. What a tool did is taken back when the guard refuses the reply.
import type { TenantDb } from '@erp/db';
import type { RecordRow } from '@erp/records';
import type { AiRoute } from '../../../adapters/model.ts';
import type { InboxBindings } from '../../binding.ts';
import { CHANNEL_CAPABILITIES, CHANNEL_KINDS, type ChannelKind } from '../../channels/contract.ts';
import { leadTimeline, TIMELINE_LIMIT_MAX } from '../../leads.ts';
import type { LeadKey } from '../../leads-resolve.ts';
import type { InboxRecords } from '../../records.ts';
import { inboxText } from '../../text.ts';
import {
  TURN_AUTHORS,
  type TurnAction,
  type TurnAuthor,
  type TurnHistoryItem,
  type TurnInput,
} from '../contract.ts';
import { GUARD_CODES, type GuardCode, guardReply } from '../guard/guard.ts';
import { InboxAiLimitError, inboxModelTurn } from '../model.ts';
import { buildTurnPrompt } from '../prompt/build.ts';
import { describeSituation } from '../prompt/situation.ts';
import type { InboxAiSettings } from '../settings.ts';
import { turnTools } from '../tools/definitions.ts';
import { type ProvidedTurn, providedForTurn, type TurnLeadRecord } from '../tools/providers.ts';
import { replyHooks } from './claim.ts';

/** The delivery states of an outbound message the context keeps (no draft, skipped or failed). */
const KEPT_OUT_STATES: ReadonlySet<string> = new Set([
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
]);

/** What a turn is built from, read through the system store before the model is asked. */
export interface ReplyContext {
  input: TurnInput;
  conversationId: string;
  lead: TurnLeadRecord;
  /** The lead's proven keys (its email and phone), for the guard's private-data rule. */
  leadKeys: LeadKey[];
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function isChannelKind(value: unknown): value is ChannelKind {
  return typeof value === 'string' && (CHANNEL_KINDS as readonly string[]).includes(value);
}

/** One message record of the timeline as the turn sees it; null when it cannot be shown. */
function historyItem(
  b: InboxBindings,
  row: RecordRow,
  channel: ChannelKind | null,
  fallback: ChannelKind,
): TurnHistoryItem | null {
  const f = b.inbox_message.fields;
  const direction = row.values[f.direction];
  if (direction !== 'in' && direction !== 'out') return null;
  const authorValue = row.values[f.author];
  const author: TurnAuthor = (TURN_AUTHORS as readonly unknown[]).includes(authorValue)
    ? (authorValue as TurnAuthor)
    : direction === 'in'
      ? 'customer'
      : 'system';
  const at = str(row.values[f.sent_at]) ?? row.createdAt;
  return {
    direction,
    author,
    channel: channel ?? fallback,
    at: new Date(at).toISOString(),
    text: str(row.values[f.body]) ?? '',
  };
}

/**
 * Step 4: the turn's context, with no transaction open. The conversation record and its lead,
 * the lead's messages across its conversations (`leadTimeline`, the lead's own conversations
 * only), keeping customer messages and outbound ones that are queued or sent (no draft, skipped
 * or failed one); this conversation's `unanswered` newest customer messages; the channel's kind
 * and capabilities. Null when the conversation or its lead cannot be read.
 */
export async function readContext(
  db: TenantDb,
  records: InboxRecords,
  input: {
    conversationId: string;
    channelKind: ChannelKind;
    unanswered: number;
    settings: InboxAiSettings;
  },
): Promise<ReplyContext | null> {
  const { store, bindings: b } = records;
  const conversation = await store.get(b.inbox_conversation.typeId, input.conversationId);
  if (!conversation) return null;
  const leadId = str(conversation.values[b.inbox_conversation.fields.lead]);
  if (!leadId) return null;
  const lead = await store.get(b.lead.typeId, leadId);
  if (!lead) return null;

  const page = await leadTimeline(db, store, b, { leadId: lead.id, limit: TIMELINE_LIMIT_MAX });
  const conversationField = b.inbox_message.fields.conversation;
  /** Newest first, as the timeline gives them. */
  const kept: { item: TurnHistoryItem; conversationId: string }[] = [];
  for (const entry of page.items) {
    const item = historyItem(b, entry.row, entry.channel, input.channelKind);
    if (!item) continue;
    if (item.direction === 'out' && !KEPT_OUT_STATES.has(entry.deliveryState?.state ?? '')) {
      continue;
    }
    kept.push({ item, conversationId: String(entry.row.values[conversationField] ?? '') });
  }
  // The newest customer messages of this conversation are the ones this turn answers.
  const unansweredAt = new Set<number>();
  for (const [index, entry] of kept.entries()) {
    if (unansweredAt.size >= input.unanswered) break;
    if (entry.conversationId === input.conversationId && entry.item.direction === 'in') {
      unansweredAt.add(index);
    }
  }
  const unanswered = kept
    .filter((_, index) => unansweredAt.has(index))
    .map((entry) => entry.item)
    .reverse();
  const history = kept
    .filter((_, index) => !unansweredAt.has(index))
    .map((entry) => entry.item)
    .reverse()
    .slice(-input.settings.conversation.historyMessages);
  const firstReply = !kept.some(
    (entry) =>
      entry.conversationId === input.conversationId &&
      entry.item.direction === 'out' &&
      (entry.item.author === 'ai' || entry.item.author === 'member'),
  );

  const lf = b.lead.fields;
  const channels = lead.values[lf.channels];
  const leadKeys: LeadKey[] = [];
  const email = str(lead.values[lf.email]);
  const phone = str(lead.values[lf.phone]);
  if (email) leadKeys.push({ kind: 'email', value: email } as LeadKey);
  if (phone) leadKeys.push({ kind: 'phone', value: phone } as LeadKey);
  const name = str(lead.values[lf.name]);
  return {
    conversationId: conversation.id,
    lead: { id: lead.id, name, email, phone },
    input: {
      trigger: 'inbound_message',
      now: replyHooks.now().toISOString(),
      channel: {
        kind: input.channelKind,
        capabilities: CHANNEL_CAPABILITIES[input.channelKind],
      },
      lead: {
        name,
        channels: Array.isArray(channels) ? channels.filter(isChannelKind) : [],
      },
      history,
      unanswered,
      settings: input.settings,
      firstReply,
    },
    leadKeys,
  };
}

/** The outcomes of `inbox_ai_turns` a reply turn records. */
export type TurnOutcome =
  | 'replied'
  | 'drafted'
  | 'after_hours'
  | 'handoff'
  | 'ended'
  | 'not_a_fit'
  | 'silent'
  | 'limit'
  | 'failed';

/** What one turn came to, before it is committed. */
export interface TurnDecision {
  outcome: TurnOutcome;
  /** The text to queue or draft; null for none. */
  text: string | null;
  /** Who the text is by: the AI, or the inbox itself (the handover notice). */
  author: 'ai' | 'system';
  /** Codes of `GUARD_CODES` only. */
  codes: GuardCode[];
  tokens: number;
  model: string | null;
  promptVersion: string | null;
  /** Whether the turn answers through its `seq` (`handled_through_seq` moves); false: stays. */
  advance: boolean;
  /** Whether the AI hands the conversation over (`handOver`). */
  handOver: boolean;
}

/** A decision without a model call. */
export function plainDecision(
  outcome: TurnOutcome,
  rest: Partial<Omit<TurnDecision, 'outcome'>> = {},
): TurnDecision {
  return {
    outcome,
    text: null,
    author: 'ai',
    codes: [],
    tokens: 0,
    model: null,
    promptVersion: null,
    advance: true,
    handOver: false,
    ...rest,
  };
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
const PROMPT_VERSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** The codes the turn row may hold: members of `GUARD_CODES` only, each once. */
export function guardCodesOnly(codes: readonly string[]): GuardCode[] {
  return [...new Set(codes)].filter((c): c is GuardCode =>
    (GUARD_CODES as readonly string[]).includes(c),
  );
}

/** Messages of a passed guard as one outbound text: the messages, then the options as lines. */
function replyText(messages: readonly string[], quickReplies: readonly string[]): string {
  const text = messages
    .map((m) => m.trim())
    .filter(Boolean)
    .join('\n\n');
  if (quickReplies.length === 0) return text;
  return `${text}\n\n${quickReplies.map((option) => `• ${option}`).join('\n')}`;
}

/**
 * Steps 5 and 6: what the turn does. Without a model call: nothing to answer (`silent`); after
 * hours with `stay_silent` (`silent`, `handled_through_seq` left as it is) or `send_message` (the
 * after-hours message as written, `after_hours`). Otherwise one model turn with the kept tools and
 * the providers', then the guard: `no_reply` is `silent`; `after_hours_message` the after-hours
 * message; a failed guard hands over with its codes (in `auto` mode with the catalog's notice to
 * the customer), after what the turn's tools did is taken back; past the daily limit `limit`. Any
 * other failure of the model call, and an unexpected one of a provider's tool, is thrown. `reach`:
 * the job's connection and the features of the runtime row the run read.
 */
export async function decideTurn(
  tenantId: string,
  context: ReplyContext,
  mode: 'draft' | 'auto',
  signal: AbortSignal,
  route: AiRoute,
  reach: Pick<ProvidedTurn, 'db' | 'features'>,
): Promise<TurnDecision> {
  const { input } = context;
  const situation = describeSituation(input);
  if (situation.purpose === 'none') return plainDecision('silent');
  if (situation.afterHours === 'stay_silent') {
    return plainDecision('silent', { advance: false });
  }
  if (situation.afterHours === 'send_message') {
    return plainDecision('after_hours', { text: situation.afterHoursMessage });
  }

  const actions: TurnAction[] = [];
  const turn: ProvidedTurn = {
    tenantId,
    db: reach.db,
    features: reach.features,
    conversationId: context.conversationId,
    lead: context.lead,
    mode,
    now: new Date(input.now),
    onReplyRefused: [],
    failures: [],
  };
  const provided = await providedForTurn(turn);
  const tools = turnTools(actions, provided.tools);
  // The prompt says what the providers that gave tools ask it to; its version names those parts.
  const prompt = buildTurnPrompt(input, { situation, parts: provided.parts });
  const promptVersion = PROMPT_VERSION_ID.test(prompt.promptVersion) ? prompt.promptVersion : null;
  let result: Awaited<ReturnType<typeof inboxModelTurn>>;
  try {
    result = await inboxModelTurn({
      tenantId,
      task: 'inbox.reply',
      system: prompt.system,
      messages: prompt.messages,
      tools,
      signal,
      route,
    });
  } catch (error) {
    if (error instanceof InboxAiLimitError) return plainDecision('limit', { promptVersion });
    throw error;
  }
  const spent = {
    tokens: Math.max(0, Math.round(result.tokens)),
    model: MODEL_ID.test(result.modelId) ? result.modelId : null,
    promptVersion,
  };

  const guard = guardReply(result.text, {
    input,
    situation,
    parts: provided.parts,
    leadKeys: context.leadKeys,
  });
  const handoff = actions.some((a) => a.type === 'handoff_to_human');
  const notAFit = actions.some((a) => a.type === 'mark_not_a_fit');
  const end = actions.find((a) => a.type === 'end_conversation');
  const stop = end?.type === 'end_conversation' && end.disposition === 'stop_replying';

  if (!guard.ok) {
    const notice = [inboxText('ai.handoff.customerNotice')];
    for (const takeBack of turn.onReplyRefused) {
      const said = await takeBack();
      if (said !== null) notice.push(said);
    }
    return plainDecision('handoff', {
      ...spent,
      codes: guardCodesOnly(guard.codes),
      handOver: true,
      ...(mode === 'auto' ? { text: notice.join(' '), author: 'system' as const } : {}),
    });
  }
  if (turn.failures.length > 0) throw turn.failures[0];
  let text: string | null = null;
  let outcome: TurnOutcome;
  if (guard.reply.kind === 'messages') {
    text = replyText(guard.reply.messages, guard.reply.quickReplies) || null;
  } else if (guard.reply.kind === 'after_hours_message') {
    text = situation.afterHoursMessage;
  }
  if (handoff) outcome = 'handoff';
  else if (notAFit) outcome = 'not_a_fit';
  else if (end) outcome = 'ended';
  else if (guard.reply.kind === 'after_hours_message') outcome = 'after_hours';
  else if (text === null) outcome = 'silent';
  else outcome = mode === 'auto' ? 'replied' : 'drafted';
  return plainDecision(outcome, {
    ...spent,
    text,
    codes: guardCodesOnly(guard.codes),
    handOver: handoff || notAFit || stop,
  });
}
