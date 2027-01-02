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
// TINB4S06b: as in the source's `afterHoursResult`, a turn after hours asks the model too, and what
// the business set for that time is the result unless it is an emergency; the source's follow-up at
// opening time is not ported.
//
// No transaction is open while the model runs: every read here is done before the call, and the
// turn's writes are `commit.ts`'s, after it. No id reaches the model, and nothing the model
// returns names a conversation: the turn's conversation is the claim's.
//
// TSCH2S05b: the turn's tools are the kept ones and those of the tool providers
// (`../tools/providers.ts`), which get the conversation and lead read here, the claim's mode and the
// features of the run's runtime row. What a tool did is taken back when the guard refuses the reply.
// A turn whose words may go to nobody (after hours, `afterHoursDecision`) gets none of the providers'
// tools: a meeting it booked would be one the customer never heard of (TINB4's merge with TSCH2).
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
import { CHANNEL_CAPABILITIES, CHANNEL_KINDS, type ChannelKind } from '../../channels/contract.ts';
import { leadIsTheirs, leadScope } from '../../lead-scope.ts';
import { updateLeadFieldsTool } from '../../leads/fields.ts';
import type { InboxLeadSettings } from '../../leads/settings.ts';
import { unconfirmedFields } from '../../leads/unconfirmed.ts';
import { leadTimeline, TIMELINE_LIMIT_MAX } from '../../leads.ts';
import { type LeadKey, normalizeEmailKey, strangerMailSql } from '../../leads-resolve.ts';
import type { InboxRecords } from '../../records.ts';
import { inboxText } from '../../text.ts';
import type { NotAFitCategory, TurnAction, TurnHistoryItem, TurnInput } from '../contract.ts';
import { GUARD_CODES, type GuardCode, guardReply } from '../guard/guard.ts';
import { historyItem } from '../history.ts';
import { InboxAiLimitError, InboxAiPausedError, inboxModelTurn } from '../model.ts';
import { buildTurnPrompt } from '../prompt/build.ts';
import { describeSituation, type TurnSituation } from '../prompt/situation.ts';
import type { InboxAiSettings } from '../settings.ts';
import { turnTools } from '../tools/definitions.ts';
import { LOOK_UP_FACTS_OPTIONS } from '../tools/knowledge.ts';
import { type ProvidedTurn, providedForTurn, type TurnLeadRecord } from '../tools/providers.ts';
import type { CannotAnswerCause } from './cannot-answer.ts';
import { replyHooks, type WaitingStrangers } from './claim.ts';
import { type RunMeetings, runMeetings } from './meeting.ts';

/** What a turn is built from, read through the system store before the model is asked. */
export interface ReplyContext {
  input: TurnInput;
  /**
   * What is worked out in code about the turn: its purpose, the office hours, the channel. Worked out
   * from `input` when absent.
   */
  situation?: TurnSituation;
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

/** What the message rows say of a message of the timeline. */
interface MessageState {
  /** Its thread's `message_seq` when it was stored; null for one older than migration 3618. */
  seq: number | null;
  handled: number;
  /** Not for the AI: marked by its adapter (a forged sender), or not taken in to the end. */
  hidden: boolean;
  /** Whether it came by email and proves no sender (`inbox_messages.sender_proven`). */
  unproven: boolean;
  /** Whether somebody else than the thread's person may have written it (`strangerMailSql`). */
  stranger: boolean;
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
      stranger: boolean;
    }>(
      `select m.message_id as id, m.seq, coalesce(t.handled_through_seq, 0) as handled,
              (m.direction = 'in' and (m.automated is not null or m.state = 'staged')) as hidden,
              (m.direction = 'in' and m.sender_proven is not true
                 and coalesce(c.kind, i.channel_kind, 'email') = 'email') as unproven,
              ${strangerMailSql('m')} as stranger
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

/**
 * The customer's waiting messages that are not among `seen`, the lead's newest hundred, as records,
 * newest first: the time of an email is its sender's to choose, so a hundred of a stranger's in the
 * thread that say they are later push the one the turn answers off that page.
 */
async function waitingBeside(
  db: TenantDb,
  { store, bindings: b }: InboxRecords,
  conversationId: string,
  seen: ReadonlySet<string>,
  strangers: WaitingStrangers | undefined,
): Promise<RecordRow[]> {
  const waiting = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select m.message_id as id from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
        where m.tenant_id = $1::uuid and m.conversation_id = $2::uuid and m.direction = 'in'
          and m.state = 'stored' and m.automated is null and m.seq > t.handled_through_seq
          and ($3::int is null or m.seq <= $3) and m.message_id <> all($4::uuid[])
        order by m.seq desc limit $5`,
      [
        tx.tenantId,
        conversationId,
        strangers?.through ?? null,
        [...seen, ...(strangers?.ids ?? [])],
        TIMELINE_LIMIT_MAX,
      ],
    ),
  );
  if (waiting.length === 0) return [];
  const { typeId, fields } = b.inbox_message;
  const at = (row: RecordRow) => Date.parse(str(row.values[fields.sent_at]) ?? row.createdAt);
  return (
    await store.getMany(
      typeId,
      waiting.map((m) => m.id),
    )
  )
    .filter((row) => row.values[fields.conversation] === conversationId)
    .sort((x, y) => at(y) - at(x));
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
 * or failed one), at most the newest hundred, and beside them what waits for this turn and is not among
 * them (`waitingBeside`); this conversation's `unanswered` newest customer messages; the channel's kind
 * and capabilities. Null when the conversation or its lead cannot be read.
 */
export async function readContext(
  db: TenantDb,
  records: InboxRecords,
  input: {
    conversationId: string;
    channelKind: ChannelKind;
    unanswered: number;
    /** Whether the AI wrote in this conversation before: a long timeline no longer shows it. */
    answeredBefore?: boolean;
    settings: InboxAiSettings;
    /** Whether knowledge is on for the turn (`knowledge.core`, TKNW2S01): the core facts are read. */
    knowledge?: boolean;
    /** Whether playbooks are on for the turn (`knowledge.playbooks`, TKNW2S07). */
    playbooks?: boolean;
    /**
     * The waiting messages a stranger wrote (`waitingStrangers`), which `unanswered` does not count:
     * the turn is not told of them. With `only`, `unanswered` counts nothing else and the turn is told
     * them: it looks for an emergency (`leaveToStaff` of `./job.ts`).
     */
    strangers?: WaitingStrangers;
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
  const entries: Parameters<typeof historyItem>[1][] = [...page.items];
  if (page.nextCursor !== null) {
    const seen = new Set(page.items.map((entry) => entry.row.id));
    for (const row of await waitingBeside(db, records, conversation.id, seen, input.strangers)) {
      entries.push({ row, channel: input.channelKind, deliveryState: null });
    }
  }
  const states = await messageStates(
    db,
    entries.map((entry) => entry.row.id),
  );
  /** Newest first, as the timeline gives them. */
  const all: KeptMessage[] = [];
  /** `all` without what strangers wrote into the person's threads: no turn answers or repeats them. */
  const heard: KeptMessage[] = [];
  for (const entry of entries) {
    const state = states.get(entry.row.id);
    // What bears a forged sender is no word of this person, also once a member dealt with it; what is
    // half taken in is the next turn's.
    if (state?.hidden) continue;
    const item = historyItem(b, entry, input.channelKind);
    if (!item) continue;
    const kept = {
      item,
      conversationId: String(entry.row.values[conversationField] ?? ''),
      state,
    };
    all.push(kept);
    // What waited when the turn began was judged then (`waitingStrangers`), so that a proof that came
    // since does not take away what the turn counted.
    const { strangers } = input;
    const waited =
      strangers !== undefined &&
      state !== undefined &&
      state.seq !== null &&
      state.seq > state.handled &&
      state.seq <= strangers.through;
    const stranger = waited
      ? strangers.ids.has(entry.row.id) && !strangers.only
      : state?.stranger === true;
    if (!stranger) heard.push(kept);
  }
  // Asked after everything above was read: what came since, a tool finds when it asks again.
  const theirs = () => leadIsTheirs(db, conversation.id, lead.id);
  const acts = scope.whole && (await theirs());
  const cut = page.nextCursor !== null;
  const firstReply =
    !(cut && input.answeredBefore) &&
    !all.some(
      (entry) =>
        entry.conversationId === input.conversationId &&
        entry.item.direction === 'out' &&
        (entry.item.author === 'ai' || entry.item.author === 'member'),
    );

  // The lead's record is this person's only when the scope is the whole lead. What an email said whose
  // sender nobody proved is on it for the members (`../../leads/unconfirmed.ts`), and is no contact
  // detail: no tool gets it, nor a turn that may have tools the name, and of the keys the guard lets
  // pass only the writer's own address stays, which is where the reply goes.
  const lf = b.lead.fields;
  const channels = scope.whole ? lead.values[lf.channels] : scope.channels;
  const leadKeys: LeadKey[] = scope.whole ? [] : scope.keys;
  const unconfirmed = scope.whole
    ? await unconfirmedFields(db, store, lead, {
        email: lf.email,
        phone: lf.phone,
        ...(acts ? { name: lf.name } : {}),
      })
    : new Set<string>();
  const known = (fieldId: string) =>
    scope.whole && !unconfirmed.has(fieldId) ? str(lead.values[fieldId]) : null;
  const [email, phone] = [known(lf.email), known(lf.phone)];
  if (email) leadKeys.push({ kind: 'email', value: email });
  if (phone) leadKeys.push({ kind: 'phone', value: phone });
  if (scope.whole && !email) {
    const written = normalizeEmailKey(str(lead.values[lf.email]) ?? '');
    leadKeys.push(...scope.keys.filter((key) => key.kind === 'email' && key.value === written));
  }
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
  const name = unconfirmed.has(lf.name) ? null : str(lead.values[lf.name]);
  const turn: TurnInput = {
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
    ...toldOf(heard, input),
    settings: input.settings,
    firstReply,
    ...(facts === null ? {} : { coreFacts: facts }),
  };
  return {
    input: turn,
    situation: describeSituation(turn),
    conversationId: conversation.id,
    lead: acts ? { id: lead.id, name, email, phone, stillTheirs: theirs } : null,
    ...(acts ? { toldWithTools: toldOf(withoutUnproven(all), input) } : {}),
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
  /** Whether the model noted that the customer gave facts of the lead (`update_lead_fields`). */
  leadFactsNoted: boolean;
  /** The category the model marked the customer with (`mark_not_a_fit`); null when it did not. */
  notAFit: NotAFitCategory | null;
  /** Why the model gave no answer (`cannot-answer.ts`); null when it was not needed or answered. */
  cannotAnswer: CannotAnswerCause | null;
  /** Whether `text` holds the fixed safety sentence (`withNotice`). */
  safetyNotice: boolean;
  /**
   * Set when `text` is the model's own answer: the live bookings the tools had told it of, which that
   * text tells the customer of. Absent for every other text, and for none: nobody hears of a booking.
   */
  namedMeetings?: readonly string[];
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

/**
 * A handover without a reply of the model: in `auto` mode the customer gets the catalog's notice, and
 * after it `said`, what became of what the turn's tools did.
 */
function handOverWithNotice(
  mode: 'draft' | 'auto',
  rest: Partial<Omit<TurnDecision, 'outcome'>>,
  said: readonly string[] = [],
): TurnDecision {
  const text = [inboxText('ai.handoff.customerNotice'), ...said].join(' ');
  return plainDecision('handoff', {
    ...rest,
    handOver: true,
    ...(mode === 'auto' ? { text, author: 'system' as const } : {}),
  });
}

/** What the job knows of the run and of earlier ones. */
export interface TurnRun {
  /**
   * The qualification settings when the tenant's leads are assessed: the turn then also has the tool
   * `update_lead_fields` (`leadFactsNoted`), which names the facts they use. Else null or absent.
   */
  leads?: InboxLeadSettings | null;
  /** No later attempt follows: a failed model call after hours still gives the fixed result. */
  lastAttempt?: boolean;
  /** The model was asked about these messages before (`stayedSilent`): it is not asked again. */
  asked?: boolean;
  /** Called when the model names an emergency, whatever comes of its call after that. */
  onEmergency?: () => void;
  /** Filled with what the booking tools did, whatever comes of the turn after that. */
  meetings?: RunMeetings;
}

/**
 * Steps 5 and 6: what the turn does. Nothing to answer is `silent`, without a model call. Otherwise
 * one model turn with the kept tools and the providers', then the guard: `no_reply` is `silent`;
 * `after_hours_message` the after-hours message; a failed guard hands over with its codes (in `auto`
 * mode with the catalog's notice to the customer), after what the turn's tools did is taken back;
 * past the AI limit, or for an account that does not pay, `limit`, the messages left unanswered. Any other failure of the model call, and
 * an unexpected one of a provider's tool, is thrown. `reach`: the job's connection and the features of
 * the runtime row the run read.
 *
 * After hours with `stay_silent` (`silent`, `handled_through_seq` left as it is) or `send_message`
 * (the after-hours message as written, `after_hours`) the model is asked only to find an emergency:
 * a `handoff_to_human` with urgency `high`. An emergency goes the way it goes in office hours;
 * without one the result is the fixed one and nothing the model wrote or called is used, so the turn
 * gets no tool of a provider, which would act before that is known. The fixed
 * result also stands when it was asked about these messages before (`run.asked`), and when it cannot
 * be asked: past the AI limit or on a failure of the last attempt, where the messages stay
 * unanswered and `cannotAnswer` says why (the job adds the safety notice, `cannot-answer.ts`). An
 * emergency never ends without a word to the customer in `auto` mode: without a text of the model it
 * gets the handover's notice too.
 *
 * While the tenant has no room for the record of an answer (`limits/record-room.ts`) a person goes on
 * at once, without a model call and without a word to the customer (`handoff`). Only where the business
 * stays silent after hours the model is still asked to find an emergency, and that is handed over
 * without a word too.
 */
export async function decideTurn(
  tenantId: string,
  context: ReplyContext,
  mode: 'draft' | 'auto',
  signal: AbortSignal,
  route: AiRoute,
  reach: Pick<ProvidedTurn, 'db' | 'features'>,
  run: TurnRun = {},
): Promise<TurnDecision> {
  const { input } = context;
  const playbook = context.playbook ?? null;
  const situation = context.situation ?? describeSituation(input);
  if (situation.purpose === 'none') return plainDecision('silent');
  const fixed = afterHoursDecision(situation);
  const room = await roomForRecords(tenantId);
  if (!room && fixed?.outcome !== 'silent') return plainDecision('handoff', { handOver: true });
  if (fixed && run.asked) return fixed;
  /** A handover with what it says to the customer, where there is room for the record of that. */
  const withRoom = (decision: TurnDecision): TurnDecision =>
    room ? decision : { ...decision, text: null };

  const actions: TurnAction[] = [];
  const noted = { value: false };
  const meetings = run.meetings ?? runMeetings();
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
    meetings,
  };
  const provided = fixed ? { tools: {}, parts: [] } : await providedForTurn(turn);
  const tools = turnTools(actions, {
    ...provided.tools,
    ...(knowledge
      ? { [LOOK_UP_FACTS]: lookUpFactsTool(tenantId, seen, LOOK_UP_FACTS_OPTIONS) }
      : {}),
    ...(run.leads ? { update_lead_fields: updateLeadFieldsTool(noted, run.leads) } : {}),
  });
  // A turn that can act for the lead hears only who is proven. Everything that waits is proven then
  // (`leadIsTheirs`), so no emergency is kept from it: a mail that proves nobody gets a turn without
  // these tools, which is told all of it.
  const told =
    Object.keys(provided.tools).length > 0 ? { ...input, ...context.toldWithTools } : input;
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
    // The prompt says what the providers that gave tools ask it to; its version names those parts.
    const prompt = buildTurnPrompt(told, { situation, playbook, parts: provided.parts });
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
    if (error instanceof InboxAiPausedError) {
      return unanswered('account', fixed ?? plainDecision('limit', { promptVersion }));
    }
    if (error instanceof InboxAiLimitError) {
      return unanswered('limit', fixed ?? plainDecision('limit', { promptVersion }));
    }
    if (fixed) {
      // The call broke off after the model had named the emergency: a later attempt that cannot
      // reach the model would end in the fixed result, so it is handed over now.
      if (urgent.value) return withRoom(handOverWithNotice(mode, { promptVersion }));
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
    input: told,
    situation,
    parts: provided.parts,
    leadKeys: context.leadKeys,
    playbook,
    emergency,
    ...(knowledge ? { facts: seen } : {}),
  });
  // A time a person has to confirm is a request for one, whether the model hands over or not.
  const toConfirm = meetings.toConfirm.size > 0;
  const handoff = emergency || toConfirm || actions.some((a) => a.type === 'handoff_to_human');
  const end = actions.find((a) => a.type === 'end_conversation');
  const stop = end?.type === 'end_conversation' && end.disposition === 'stop_replying';

  if (!guard.ok) {
    const said: string[] = [];
    for (const takeBack of turn.onReplyRefused) {
      const what = await takeBack();
      if (what !== null) said.push(what);
    }
    const codes = guardCodesOnly(guard.codes);
    return withRoom(handOverWithNotice(mode, { ...spent, codes }, said));
  }
  if (turn.failures.length > 0) throw turn.failures[0];
  let text: string | null = null;
  let outcome: TurnOutcome;
  let own = false;
  if (guard.reply.kind === 'messages') {
    text = replyText(guard.reply.messages, guard.reply.quickReplies) || null;
    own = text !== null;
  } else if (guard.reply.kind === 'after_hours_message' && !emergency) {
    text = situation.afterHoursMessage;
  }
  if ((emergency || toConfirm) && text === null) {
    return withRoom(handOverWithNotice(mode, spent));
  }
  if (handoff) outcome = 'handoff';
  else if (marked) outcome = 'not_a_fit';
  else if (end) outcome = 'ended';
  else if (guard.reply.kind === 'after_hours_message') outcome = 'after_hours';
  else if (text === null) outcome = 'silent';
  else outcome = mode === 'auto' ? 'replied' : 'drafted';
  return withRoom(
    plainDecision(outcome, {
      ...spent,
      text,
      codes: guardCodesOnly(guard.codes),
      handOver: handoff || marked !== undefined || stop,
      ...(own ? { namedMeetings: [...meetings.named] } : {}),
    }),
  );
}
