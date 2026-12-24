// The context and the decision of one reply turn (TINB3S06, QINB.46, QINB.53; docs/design/part-36.md
// D12, 13 L6). Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/pipeline/src/reply/generate.ts`, owner's own
// code). Changes: the source's history and facts loaders and its engine are not ported
// (docs/DECISIONS.md "TINB3 (15 December 2026)"): the lead and its last messages across all its
// conversations are read with `leadTimeline` of `../../leads.ts` through the inbox's system store
// (`inboxRecords`); the turn is one `inboxModelTurn` (the AI SDK runs the steps) checked by
// `guardReply`; the after-hours directive and the turn's purpose are `describeSituation`'s;
// attachments and enrichers are left out (the message record has text only). TINB4S06b: as in the
// source's `afterHoursResult`, a turn after hours asks the model too, and what the business set for
// that time is the result unless it is an emergency; the source's follow-up at opening time is not
// ported.
//
// No transaction is open while the model runs: every read here is done before the call, and the
// turn's writes are `commit.ts`'s, after it. No id reaches the model, and nothing the model
// returns names a conversation: the turn's conversation is the claim's.
import type { TenantDb } from '@erp/db';
import type { AiRoute } from '../../../adapters/model.ts';
import { CHANNEL_CAPABILITIES, CHANNEL_KINDS, type ChannelKind } from '../../channels/contract.ts';
import { leadScope } from '../../lead-scope.ts';
import { updateLeadFieldsTool } from '../../leads/fields.ts';
import { type InboxLeadSettings, parseLeadSettings } from '../../leads/settings.ts';
import { leadTimeline, TIMELINE_LIMIT_MAX } from '../../leads.ts';
import type { LeadKey } from '../../leads-resolve.ts';
import type { InboxRecords } from '../../records.ts';
import { inboxText } from '../../text.ts';
import type { NotAFitCategory, TurnAction, TurnHistoryItem, TurnInput } from '../contract.ts';
import { GUARD_CODES, type GuardCode, guardReply } from '../guard/guard.ts';
import { historyItem } from '../history.ts';
import { InboxAiLimitError, inboxModelTurn } from '../model.ts';
import { buildTurnPrompt } from '../prompt/build.ts';
import { describeSituation, type TurnSituation } from '../prompt/situation.ts';
import type { InboxAiSettings } from '../settings.ts';
import { turnTools } from '../tools/definitions.ts';
import type { CannotAnswerCause } from './cannot-answer.ts';
import { replyHooks } from './claim.ts';

/** What a turn is built from, read through the system store before the model is asked. */
export interface ReplyContext {
  input: TurnInput;
  /** What is worked out in code about the turn: its purpose, the office hours, the channel. */
  situation: TurnSituation;
  /** The keys of the conversation's scope (email, phone), for the guard's private-data rule. */
  leadKeys: LeadKey[];
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function isChannelKind(value: unknown): value is ChannelKind {
  return typeof value === 'string' && (CHANNEL_KINDS as readonly string[]).includes(value);
}

/**
 * Step 4: the turn's context, with no transaction open. The conversation record and its lead,
 * the lead's messages across the conversations of this one's scope (`leadScope`: those a proven
 * key joins to it, so a lead joined by what a website visitor typed gives nothing of the other
 * person, in either direction, no name, channel or key either), keeping customer messages and outbound ones that are queued or sent (no draft, skipped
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

  const scope = await leadScope(db, conversation.id, lead.id);
  if (!scope) return null;
  const page = await leadTimeline(db, store, b, {
    leadId: lead.id,
    limit: TIMELINE_LIMIT_MAX,
    among: scope.conversationIds,
  });
  const conversationField = b.inbox_message.fields.conversation;
  /** Newest first, as the timeline gives them. */
  const kept: { item: TurnHistoryItem; conversationId: string }[] = [];
  for (const entry of page.items) {
    const item = historyItem(b, entry, input.channelKind);
    if (!item) continue;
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

  // The lead's record is this person's only when the scope is the whole lead.
  const lf = b.lead.fields;
  const channels = scope.whole ? lead.values[lf.channels] : scope.channels;
  const leadKeys: LeadKey[] = scope.whole ? [] : scope.keys;
  const email = scope.whole ? str(lead.values[lf.email]) : null;
  const phone = scope.whole ? str(lead.values[lf.phone]) : null;
  if (email) leadKeys.push({ kind: 'email', value: email } as LeadKey);
  if (phone) leadKeys.push({ kind: 'phone', value: phone } as LeadKey);
  const turn: TurnInput = {
    trigger: 'inbound_message',
    now: replyHooks.now().toISOString(),
    channel: {
      kind: input.channelKind,
      capabilities: CHANNEL_CAPABILITIES[input.channelKind],
    },
    lead: {
      name: scope.whole ? str(lead.values[lf.name]) : scope.name,
      channels: Array.isArray(channels) ? channels.filter(isChannelKind) : [],
    },
    history,
    unanswered,
    settings: input.settings,
    firstReply,
  };
  return { input: turn, situation: describeSituation(turn), leadKeys };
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
  /** Whether the model noted that the customer gave facts of the lead (`update_lead_fields`). */
  leadFactsNoted: boolean;
  /** The category the model marked the customer with (`mark_not_a_fit`); null when it did not. */
  notAFit: NotAFitCategory | null;
  /** Why the model gave no answer (`cannot-answer.ts`); null when it was not needed or answered. */
  cannotAnswer: CannotAnswerCause | null;
  /** Whether `text` holds the fixed safety sentence (`withNotice`). */
  safetyNotice: boolean;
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
    leadFactsNoted: false,
    notAFit: null,
    cannotAnswer: null,
    safetyNotice: false,
    ...rest,
  };
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
const PROMPT_VERSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** What a model run cost, as a turn row may hold it: whole tokens, and the model's id when it is one. */
export const turnCost = (run: { tokens: number; modelId: string }) => ({
  tokens: Math.max(0, Math.round(run.tokens)),
  model: MODEL_ID.test(run.modelId) ? run.modelId : null,
});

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

/** What the business set for a turn after hours; null in office hours (or a mode that replies). */
function afterHoursDecision(
  situation: TurnSituation,
  spent: Partial<TurnDecision> = {},
): TurnDecision | null {
  switch (situation.afterHours) {
    case 'none':
      return null;
    case 'stay_silent':
      return plainDecision('silent', { ...spent, advance: false });
    case 'send_message':
      return plainDecision('after_hours', { ...spent, text: situation.afterHoursMessage });
  }
}

/** Whether the input of a `handoff_to_human` call says that this cannot wait: an emergency. */
const isUrgent = (input: unknown): boolean =>
  typeof input === 'object' && input !== null && 'urgency' in input && input.urgency === 'high';

/** A handover without a reply of the model: in `auto` mode the customer gets the catalog's notice. */
function handOverWithNotice(
  mode: 'draft' | 'auto',
  rest: Partial<Omit<TurnDecision, 'outcome'>>,
): TurnDecision {
  return plainDecision('handoff', {
    ...rest,
    handOver: true,
    ...(mode === 'auto'
      ? { text: inboxText('ai.handoff.customerNotice'), author: 'system' as const }
      : {}),
  });
}

/** What the job knows of the run and of earlier ones. */
export interface TurnRun {
  /** No later attempt follows: a failed model call after hours still gives the fixed result. */
  lastAttempt?: boolean;
  /** The model was asked about these messages before (`stayedSilent`): it is not asked again. */
  asked?: boolean;
  /** Called when the model names an emergency, whatever comes of its call after that. */
  onEmergency?: () => void;
}

/**
 * Steps 5 and 6: what the turn does. Nothing to answer is `silent`, without a model call. Otherwise
 * one model turn with the kept tools, then the guard: `no_reply` is `silent`; `after_hours_message`
 * the after-hours message; a failed guard hands over with its codes (in `auto` mode with the
 * catalog's notice to the customer); past the daily limit `limit`, the messages left unanswered.
 * Any other failure of the model call is thrown. `leadFacts`: the tenant's leads are assessed, so
 * the turn also has the tool `update_lead_fields` (`leadFactsNoted`), which names the facts
 * `leadSettings` use.
 *
 * After hours with `stay_silent` (`silent`, `handled_through_seq` left as it is) or `send_message`
 * (the after-hours message as written, `after_hours`) the model is asked only to find an emergency:
 * a `handoff_to_human` with urgency `high`. An emergency goes the way it goes in office hours;
 * without one the result is the fixed one and nothing the model wrote or called is used. The fixed
 * result also stands when it was asked about these messages before (`run.asked`), and when it cannot
 * be asked: past the daily limit or on a failure of the last attempt, where the messages stay
 * unanswered and `cannotAnswer` says why (the job adds the safety notice, `cannot-answer.ts`). An
 * emergency never ends without a word to the customer in `auto` mode: without a text of the model it
 * gets the handover's notice too.
 */
export async function decideTurn(
  tenantId: string,
  context: ReplyContext,
  mode: 'draft' | 'auto',
  signal: AbortSignal,
  route: AiRoute,
  leadFacts = false,
  leadSettings: InboxLeadSettings = parseLeadSettings({}),
  run: TurnRun = {},
): Promise<TurnDecision> {
  const { input, situation } = context;
  if (situation.purpose === 'none') return plainDecision('silent');
  const fixed = afterHoursDecision(situation);
  if (fixed && run.asked) return fixed;

  const actions: TurnAction[] = [];
  const noted = { value: false };
  const tools = turnTools(
    actions,
    leadFacts ? { update_lead_fields: updateLeadFieldsTool(noted, leadSettings) } : {},
  );
  // Every call that names an emergency is seen here, also a second one, which `actions` leaves out.
  const urgent = { value: false };
  const handoffTool = tools.handoff_to_human;
  if (handoffTool?.execute) {
    const execute = handoffTool.execute;
    tools.handoff_to_human = {
      ...handoffTool,
      execute: (call, options) => {
        if (isUrgent(call)) {
          urgent.value = true;
          run.onEmergency?.();
        }
        return execute(call, options);
      },
    };
  }
  let promptVersion: string | null = null;
  let result: Awaited<ReturnType<typeof inboxModelTurn>>;
  try {
    const prompt = buildTurnPrompt(input, { situation });
    promptVersion = PROMPT_VERSION_ID.test(prompt.promptVersion) ? prompt.promptVersion : null;
    result = await inboxModelTurn({
      tenantId,
      task: 'inbox.reply',
      channelKind: input.channel.kind,
      system: prompt.system,
      messages: prompt.messages,
      tools,
      signal,
      route,
    });
  } catch (error) {
    // By the `system` and not answered, so a later run answers, with the disclosure.
    const unanswered = (cause: CannotAnswerCause, decision: TurnDecision): TurnDecision => ({
      ...decision,
      author: 'system',
      advance: false,
      cannotAnswer: cause,
    });
    if (error instanceof InboxAiLimitError) {
      return unanswered('limit', fixed ?? plainDecision('limit', { promptVersion }));
    }
    if (fixed) {
      // The call broke off after the model had named the emergency: a later attempt that cannot
      // reach the model would end in the fixed result, so it is handed over now.
      if (urgent.value) return handOverWithNotice(mode, { promptVersion });
      if (run.lastAttempt) return unanswered('unreachable', fixed);
    }
    throw error;
  }
  const cost = { ...turnCost(result), promptVersion };
  // Every call counts, also one the tool refused (a second call that raised the urgency).
  const emergency = result.toolCalls.some(
    (call) => call.name === 'handoff_to_human' && isUrgent(call.input),
  );
  if (!emergency) {
    const set = afterHoursDecision(situation, cost);
    if (set) return set;
  }
  const marked = actions.find((a) => a.type === 'mark_not_a_fit');
  const spent = {
    ...cost,
    leadFactsNoted: noted.value,
    notAFit: marked?.type === 'mark_not_a_fit' ? marked.category : null,
  };

  const guard = guardReply(result.text, {
    input,
    situation,
    leadKeys: context.leadKeys,
    emergency,
  });
  const handoff = emergency || actions.some((a) => a.type === 'handoff_to_human');
  const end = actions.find((a) => a.type === 'end_conversation');
  const stop = end?.type === 'end_conversation' && end.disposition === 'stop_replying';

  if (!guard.ok) {
    return handOverWithNotice(mode, { ...spent, codes: guardCodesOnly(guard.codes) });
  }
  let text: string | null = null;
  let outcome: TurnOutcome;
  if (guard.reply.kind === 'messages') {
    text = replyText(guard.reply.messages, guard.reply.quickReplies) || null;
  } else if (guard.reply.kind === 'after_hours_message' && !emergency) {
    text = situation.afterHoursMessage;
  }
  if (emergency && text === null) return handOverWithNotice(mode, spent);
  if (handoff) outcome = 'handoff';
  else if (marked) outcome = 'not_a_fit';
  else if (end) outcome = 'ended';
  else if (guard.reply.kind === 'after_hours_message') outcome = 'after_hours';
  else if (text === null) outcome = 'silent';
  else outcome = mode === 'auto' ? 'replied' : 'drafted';
  return plainDecision(outcome, {
    ...spent,
    text,
    codes: guardCodesOnly(guard.codes),
    handOver: handoff || marked !== undefined || stop,
  });
}
