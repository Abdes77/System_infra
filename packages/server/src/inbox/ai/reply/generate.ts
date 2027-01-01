// The context and the decision of one reply turn (TINB3S06, QINB.46, QINB.53; docs/design/part-36.md
// D12, 13 L6). Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/pipeline/src/reply/generate.ts`, owner's own
// code). Changes: the source's history and facts loaders and its engine are not ported
// (docs/DECISIONS.md "TINB3 (15 December 2026)"): the lead and its last messages across all its
// conversations are read with `leadTimeline` of `../../leads.ts` through the inbox's system store
// (`inboxRecords`); the turn is one `inboxModelTurn` (the AI SDK runs the steps) checked by
// `guardReply`; the after-hours directive and the turn's purpose are `describeSituation`'s;
// attachments and enrichers are left out (the message record has text only). TKNW2S01: with
// knowledge on, the context holds the business's core facts (`readKnowledge` as `replyReader`)
// and the turn gets the read-only tool `look_up_facts` of the knowledge module, with the inbox's texts (`../tools/knowledge.ts`).
// TKNW2S07: with playbooks on, the context holds the published playbook of the tenant's trade with
// the workspace's own sections (`playbookFor`); the prompt and the guard get that one snapshot.
//
// No transaction is open while the model runs: every read here is done before the call, and the
// turn's writes are `commit.ts`'s, after it. No id reaches the model, and nothing the model
// returns names a conversation: the turn's conversation is the claim's.
//
// TSCH2S05b: the turn's tools are the kept ones and those of the tool providers
// (`../tools/providers.ts`), which get the conversation and lead read here, the claim's mode and the
// features of the run's runtime row. What a tool did is taken back when the guard refuses the reply.
import type { TenantDb } from '@erp/db';
import { type PlaybookSnapshot, tradeSegment } from '@erp/knowledge/playbooks';
import type { RecordRow } from '@erp/records';
import type { AiRoute } from '../../../adapters/model.ts';
import {
  LOOK_UP_FACTS,
  lookUpFactsTool,
  type PromptFact,
  playbookFor,
  readKnowledge,
  replyReader,
} from '../../../knowledge/index.ts';
import { roomForRecords } from '../../../limits/record-room.ts';
import type { InboxBindings } from '../../binding.ts';
import { CHANNEL_CAPABILITIES, CHANNEL_KINDS, type ChannelKind } from '../../channels/contract.ts';
import { leadIsTheirs, leadScope } from '../../lead-scope.ts';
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
import { LOOK_UP_FACTS_OPTIONS } from '../tools/knowledge.ts';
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
  /**
   * The lead's record, for the tools that act for it; null when it is not known to be this person who
   * writes (`leadIsTheirs`): the lead holds more people than the conversation's scope, or a message
   * waiting for the answer proves no sender.
   */
  lead: TurnLeadRecord | null;
  /**
   * What takes the place of these two of `input` in a turn that got tools acting for the lead: nothing
   * of an unproven sender (`withoutUnproven`). Absent when `lead` is null: no tool acts for the lead then.
   */
  toldWithTools?: Pick<TurnInput, 'history' | 'unanswered'>;
  /** The keys of the conversation's scope (email, phone), for the guard's private-data rule. */
  leadKeys: LeadKey[];
  /**
   * The tenant's playbook, the same for the prompt and the guard; null or absent (playbooks off,
   * or nothing published for the trade): the built-in placeholder of the trade.
   */
  playbook?: PlaybookSnapshot | null;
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

/** What the message rows say of a message of the timeline. */
interface MessageState {
  /** Its thread's `message_seq` when it was stored; null for one older than migration 3618. */
  seq: number | null;
  handled: number;
  /** Not for the AI: marked by its adapter (a forged sender), or not taken in to the end. */
  hidden: boolean;
  /** Whether it came by email and proves no sender (`inbox_messages.sender_proven`). */
  unproven: boolean;
}

async function messageStates(
  db: TenantDb,
  ids: readonly string[],
): Promise<Map<string, MessageState>> {
  if (ids.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query<{
      id: string;
      seq: number | null;
      handled: number;
      hidden: boolean;
      unproven: boolean;
    }>(
      `select m.message_id as id, m.seq, coalesce(t.handled_through_seq, 0) as handled,
              (m.direction = 'in' and (m.automated is not null or m.state = 'staged')) as hidden,
              (m.direction = 'in' and m.sender_proven is not true
                 and coalesce(c.kind, i.channel_kind, 'email') = 'email') as unproven
         from tenant.inbox_messages m
         left join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         left join tenant.inbox_channels c on c.tenant_id = m.tenant_id and c.id = m.channel_id
         left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1::uuid and m.message_id = any($2::uuid[])`,
      [tx.tenantId, [...ids]],
    ),
  );
  return new Map(rows.map(({ id, ...state }) => [id, state]));
}

/** One message the turn may be told of. */
interface KeptMessage {
  item: TurnHistoryItem;
  conversationId: string;
  state: MessageState | undefined;
}

/**
 * The messages without what an unproven sender said, and without what we (not a member) wrote in a
 * conversation such a sender wrote in: what a turn with tools may be told. So whoever writes under
 * this person's address can neither ask for something nor have the AI repeat what they asked. The
 * whole conversation counts, not the order: the time of an email is its sender's to choose.
 */
function withoutUnproven(kept: readonly KeptMessage[]): KeptMessage[] {
  // A message without a row is nobody's proven word.
  const proven = ({ item, state }: KeptMessage) =>
    item.direction === 'out' || state?.unproven === false;
  const mixed = new Set(kept.filter((m) => !proven(m)).map((m) => m.conversationId));
  return kept.filter(
    (m) =>
      proven(m) &&
      (m.item.direction === 'in' || m.item.author === 'member' || !mixed.has(m.conversationId)),
  );
}

/**
 * What the turn is told of the messages `kept` (newest first): the customer's waiting ones it answers,
 * and those before. The waiting ones are known by their places in the thread, which no sender chooses
 * (the time of an email does); by time only for rows from before they had one.
 */
function toldOf(
  kept: readonly KeptMessage[],
  turn: { conversationId: string; unanswered: number; settings: InboxAiSettings },
): Pick<TurnInput, 'history' | 'unanswered'> {
  const own = kept.filter(
    (m) => m.conversationId === turn.conversationId && m.item.direction === 'in',
  );
  const placed = own
    .flatMap((message) => {
      const { seq, handled } = message.state ?? { seq: null, handled: 0 };
      return seq !== null && seq > handled ? [{ message, seq }] : [];
    })
    .sort((x, y) => x.seq - y.seq)
    .slice(0, turn.unanswered)
    .map(({ message }) => message);
  const waiting = new Set(
    placed.length === turn.unanswered ? placed : own.slice(0, turn.unanswered),
  );
  const itemsOf = (messages: readonly KeptMessage[]) => messages.map((m) => m.item).reverse();
  return {
    unanswered: itemsOf(kept.filter((m) => waiting.has(m))),
    history: itemsOf(kept.filter((m) => !waiting.has(m))).slice(
      -turn.settings.conversation.historyMessages,
    ),
  };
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
    /** Whether knowledge is on for the turn (`knowledge.core`, TKNW2S01): the core facts are read. */
    knowledge?: boolean;
    /** Whether playbooks are on for the turn (`knowledge.playbooks`, TKNW2S07). */
    playbooks?: boolean;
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
  const states = await messageStates(
    db,
    page.items.map((entry) => entry.row.id),
  );
  /** Newest first, as the timeline gives them. */
  const all: KeptMessage[] = [];
  for (const entry of page.items) {
    const state = states.get(entry.row.id);
    // What bears a forged sender is no word of this person, also once a member dealt with it; what is
    // half taken in is the next turn's.
    if (state?.hidden) continue;
    const item = historyItem(b, entry.row, entry.channel, input.channelKind);
    if (!item) continue;
    if (item.direction === 'out' && !KEPT_OUT_STATES.has(entry.deliveryState?.state ?? '')) {
      continue;
    }
    all.push({ item, conversationId: String(entry.row.values[conversationField] ?? ''), state });
  }
  // Asked after everything above was read: what came since, a tool finds when it asks again.
  const theirs = () => leadIsTheirs(db, conversation.id, lead.id);
  const acts = scope.whole && (await theirs());
  const firstReply = !all.some(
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
  // The business's core facts, of this tenant only; no id of a fact is kept.
  const facts: PromptFact[] | null = input.knowledge
    ? (await readKnowledge(db, replyReader, { core: true })).facts.map(
        ({ category, title, content }) => ({ category, title, content }),
      )
    : null;
  // The playbook of the trade the settings name, with this tenant's own sections.
  const playbook = input.playbooks
    ? await playbookFor(db.tenantId, tradeSegment(input.settings.playbook.trade))
    : null;
  const name = str(lead.values[lf.name]);
  return {
    conversationId: conversation.id,
    lead: acts ? { id: lead.id, name, email, phone, stillTheirs: theirs } : null,
    ...(acts ? { toldWithTools: toldOf(withoutUnproven(all), input) } : {}),
    input: {
      trigger: 'inbound_message',
      now: replyHooks.now().toISOString(),
      channel: {
        kind: input.channelKind,
        capabilities: CHANNEL_CAPABILITIES[input.channelKind],
      },
      lead: {
        name: scope.whole ? name : scope.name,
        channels: Array.isArray(channels) ? channels.filter(isChannelKind) : [],
      },
      ...toldOf(all, input),
      settings: input.settings,
      firstReply,
      ...(facts === null ? {} : { coreFacts: facts }),
    },
    leadKeys,
    playbook,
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
 * hours with `stay_silent` (`silent`, `handled_through_seq` left as it is); no room for another
 * record (`handoff`); or after hours with `send_message` (the after-hours message as written,
 * `after_hours`). Otherwise one model turn with the kept tools and
 * the providers', then the guard: `no_reply` is `silent`; `after_hours_message` the after-hours
 * message; a failed guard hands over with its codes (in `auto` mode with the catalog's notice to
 * the customer), after what the turn's tools did is taken back; past the day's or the month's AI allowance `limit`. Any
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
  const playbook = context.playbook ?? null;
  const situation = describeSituation(input);
  if (situation.purpose === 'none') return plainDecision('silent');
  if (situation.afterHours === 'stay_silent') {
    return plainDecision('silent', { advance: false });
  }
  // No room for the record of an answer (`limits/record-room.ts`): a person goes on.
  if (!(await roomForRecords(tenantId))) return plainDecision('handoff', { handOver: true });
  if (situation.afterHours === 'send_message') {
    return plainDecision('after_hours', { text: situation.afterHoursMessage });
  }

  const actions: TurnAction[] = [];
  // Knowledge on (core facts in the input): the read-only `look_up_facts` of this tenant joins the
  // tools, and what it returns is admitted by the guard. The tools of the providers come beside it.
  const knowledge = input.coreFacts !== undefined && input.coreFacts !== null;
  const seen: PromptFact[] = [];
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
  const tools = turnTools(actions, {
    ...provided.tools,
    ...(knowledge
      ? { [LOOK_UP_FACTS]: lookUpFactsTool(tenantId, seen, LOOK_UP_FACTS_OPTIONS) }
      : {}),
  });
  // A turn that can act for the lead hears only who is proven.
  const told =
    Object.keys(provided.tools).length > 0 ? { ...input, ...context.toldWithTools } : input;
  // The prompt says what the providers that gave tools ask it to; its version names those parts.
  const prompt = buildTurnPrompt(told, { situation, playbook, parts: provided.parts });
  const promptVersion = PROMPT_VERSION_ID.test(prompt.promptVersion) ? prompt.promptVersion : null;
  let result: Awaited<ReturnType<typeof inboxModelTurn>>;
  try {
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
    if (error instanceof InboxAiLimitError) return plainDecision('limit', { promptVersion });
    throw error;
  }
  const spent = {
    tokens: Math.max(0, Math.round(result.tokens)),
    model: MODEL_ID.test(result.modelId) ? result.modelId : null,
    promptVersion,
  };

  const guard = guardReply(result.text, {
    input: told,
    situation,
    parts: provided.parts,
    leadKeys: context.leadKeys,
    playbook,
    ...(knowledge ? { facts: seen } : {}),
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
