// The inbox as the bot under evaluation (TEVL2S02, Q37.115): a `BotPort` of `@erp/ai-evals` that
// answers with the inbox's own reply turn, `decideTurn` of `src/inbox/ai/reply/generate.ts`
// (situation, prompt, tools, model steps, output guard), on a conversation that exists only in
// memory. The turn is called, never rebuilt.
//
// Left out, and proven by TINB3's own tests of the reply job: the claim and its lease, the
// debounce, the reply limit of a conversation (`maxBotReplies`), the commit and the delivery. A
// customer turn is what the driver sends at one time, so a message the inbox stayed silent on is
// history on the next turn here, where the reply job would still count it as unanswered.
//
// Left out too: the second try. When a model call fails or takes longer than
// `REPLY_MODEL_BUDGET_MS`, production's queue runs the reply job again and only the last attempt
// counts as failed. This port gives up at the first failure (what the AI SDK itself asks again
// aside): the conversation ends as an error, and a live run with one ends INCOMPLETE, whatever the
// other scenarios did. Run it again to score them.
//
// The opt-out state is this port's own walk over the customer's messages with the ingest's matcher
// (`optOutWordOf`): a check on it tests this walk. The real state (`opted_out_at` of the identity)
// is proven by TINB3's tests of the ingest and of `handoff/opt-out.ts`.
//
// The turn reaches what the reply job gives it for the evaluation's tenant (`EVAL_FEATURES` of
// `seed.ts`): its connection and its features. So a live reading speaks for a workspace on day one
// of the AI replies, and says nothing about:
// - the knowledge base (`knowledge.core`): no core facts in the prompt and no tool `look_up_facts`.
//   What a business tells is in its AI settings (`fixtures/businesses.ts`);
// - published playbooks (`knowledge.playbooks`): the built-in playbook of the trade is used;
// - the tools of other providers (`tools/providers.ts`), today the booking tools (`schedule.core`):
//   the turn has the three kept tools. Nothing here can act for the lead (`lead: null`), so whether
//   the lead is the writer's (`leadIsTheirs`) is not played;
// - the sender's display name, which production shows the model when the channel sends one: every
//   customer here is the unknown sender, so the bot may ask for a name it would often have;
// - what a photo or another file shows. Production's message record holds text only, so the model
//   gets a message's own text here too, or none (`withoutFile`); the transcript, and so the judge,
//   keeps the library's description of the file.
//
// Left out too: an email thread that somebody else than the customer writes into (`readContext`,
// TINB4S08f). There is one writer here, so a reading says nothing about who is told what in a shared
// thread; TINB4's own tests prove it.
//
// Every email sender counts as proven here. In production the proof (`inbox_messages.sender_proven`)
// decides over tools that act for the lead, and also whether a start word by email lifts an opt-out
// (`ingest.ts`): from an unproven sender it does not, and the inbox stays silent where a scenario on
// email (`pest_control.opt_out_and_back`) is answered here.
//
// With the option `leads` (TEVL2S06) the lead is assessed after every customer turn, as the job
// `inbox.leads.assess` (`src/inbox/leads/job.ts`) does for every inbound message: one extraction
// (`extractLeadFacts`) over the conversation as the customer's last message left it, then the
// rules (`assessLead`). Both are called, never rebuilt. Left out of it, and proven by TINB4's own
// tests:
// - the job, its 60-second fold and its second try; the lead record, the keys found and the turn
//   row; the tenant's AI tokens of the month (`ai.tokens_month`);
// - whose words count (`wordsThatCount`, `leadHistory`, `readContext`), which is decided on stored
//   rows. The one customer here is the proven writer of every message, so all of them count;
// - a mark of not being a fit from an earlier turn. Production keeps it; here only the mark of the
//   running turn counts, and after a mark the inbox writes no more in this conversation;
// - a status from an earlier turn. Production leaves the lead's status as it is when an assessment
//   decides none; here the outcome is that of the last assessment, so it can go back to null;
// - what the customer writes after a handover or an end. Production still assesses it; the driver
//   asks the bot no more, so the facts and the outcome stay those of that turn.
// The port keeps nothing between turns: the same conversation gives the same answer.
//
// Left out of a turn the model could not answer because the day's limit is used up: the safety
// notice, which the reply job adds (`withNotice` of `cannot-answer.ts`) after reading the stored
// conversation. The action `limit` stands for it.
//
// No `vitest` import: the evaluation's command (tsx) loads this file too.
import {
  type BotAction,
  type BotPort,
  type BotReply,
  type BotReplyInput,
  type ConversationMessage,
  END_ACTION,
  EvalConfigError,
  HANDOFF_ACTION,
  REFUSAL_ACTION,
  type Scenario,
} from '@erp/ai-evals';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { LanguageModel } from 'ai';
import {
  type AiRoute,
  type ModelUsage,
  modelHooks,
  setModelStepListenerForTests,
  stepsModelReady,
} from '../../src/adapters/model.ts';
import type { NotAFitCategory, TurnAuthor, TurnHistoryItem } from '../../src/inbox/ai/contract.ts';
import { InboxAiLimitError, inboxModelHooks } from '../../src/inbox/ai/model.ts';
import {
  decideTurn,
  type ReplyContext,
  type TurnDecision,
} from '../../src/inbox/ai/reply/generate.ts';
import { REPLY_MODEL_BUDGET_MS } from '../../src/inbox/ai/reply/job.ts';
import type { InboxAiSettings } from '../../src/inbox/ai/settings.ts';
import {
  CHANNEL_CAPABILITIES,
  CHANNEL_KINDS,
  type ChannelKind,
} from '../../src/inbox/channels/contract.ts';
import { optOutWordOf } from '../../src/inbox/handoff/opt-out.ts';
import { assessLead } from '../../src/inbox/leads/assess/assess.ts';
import type { LeadFact } from '../../src/inbox/leads/contract.ts';
import {
  extractLeadFacts,
  LEAD_HISTORY_MAX,
  LEAD_HISTORY_MAX_CHARACTERS,
} from '../../src/inbox/leads/fields.ts';
import type { InboxLeadSettings } from '../../src/inbox/leads/settings.ts';
import { inboxText } from '../../src/inbox/text.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { EVAL_FEATURES } from './seed.ts';
import { type EvalTurn, newTurn, recordStep, runInTurn } from './turn-store.ts';

/** AI requests the evaluation's tenant may make in a UTC day. */
const EVAL_DAILY_REQUESTS = 10_000;

export interface InboxBotOptions {
  /** The tenant the turns run in the name of (`seedInboxEvalTenant`). */
  readonly tenantId: string;
  /** The AI settings a scenario runs under. */
  readonly settingsOf: (scenario: Scenario) => InboxAiSettings;
  /** Where the model runs; the default route when absent. */
  readonly route?: AiRoute;
  /** Assesses the lead too, under the qualification settings of a scenario; else only the reply. */
  readonly leads?: { readonly settingsOf: (scenario: Scenario) => InboxLeadSettings };
}

/** One customer turn as the port plays it. */
interface PlayedTurn {
  readonly scenario: Scenario;
  readonly channel: ChannelKind;
  /** The conversation so far, ending with a customer's message. */
  readonly conversation: readonly ConversationMessage[];
  /** The customer turn that ends it, counted from 1. */
  readonly customerTurn: number;
  readonly now: Date;
  readonly signal: AbortSignal | undefined;
}

// ---------- the conversation as the inbox sees it ----------

function channelOf(scenario: Scenario): ChannelKind {
  const kind = CHANNEL_KINDS.find((known) => known === scenario.channel);
  if (kind === undefined) {
    throw new EvalConfigError(
      `Scenario ${scenario.id}: "${scenario.channel}" is no channel of the inbox (${CHANNEL_KINDS.join(', ')}).`,
    );
  }
  return kind;
}

/**
 * A customer's message as production's record holds it (`bodyOf` of `ingest.ts`): its text, without
 * the line in which the library's driver (`withAttachment` of its `conversation.ts`) says what the
 * scenario's file shows. Exactly that line: what a customer writes in this form is theirs.
 */
function withoutFile(message: ConversationMessage, scenario: Scenario): ConversationMessage {
  const { attachment } = scenario.instance;
  const line = `\n[Attached file: ${attachment ?? ''}]`;
  if (message.from !== 'customer' || attachment == null || !message.text.endsWith(line)) {
    return message;
  }
  return { ...message, text: message.text.slice(0, -line.length) };
}

/** Between an opt-in's confirmation and the answer to what the customer wrote after it. */
const GAP = '\n\n';

/** The texts production sends as the inbox itself (`system`), not as the AI. */
const systemTexts = (): readonly string[] => [
  inboxText('ai.optOut.confirmed'),
  inboxText('ai.optOut.lifted'),
  inboxText('ai.handoff.customerNotice'),
];

/** One message as history items: one, or two for an opt-in's confirmation with an answer after it. */
function itemsOf(message: ConversationMessage, channel: ChannelKind): TurnHistoryItem[] {
  const item = (author: TurnAuthor, text: string): TurnHistoryItem => ({
    direction: author === 'customer' ? 'in' : 'out',
    author,
    channel,
    at: message.at,
    text,
  });
  if (message.from === 'customer') return [item('customer', message.text)];
  const lifted = `${inboxText('ai.optOut.lifted')}${GAP}`;
  const texts = message.text.startsWith(lifted)
    ? [inboxText('ai.optOut.lifted'), message.text.slice(lifted.length)]
    : [message.text];
  return texts.map((text) => item(systemTexts().includes(text) ? 'system' : 'ai', text));
}

/** The newest items within the two limits of an extraction, oldest first (as `leadHistory` reads). */
function withinLeadLimits(items: readonly TurnHistoryItem[]): TurnHistoryItem[] {
  const kept: TurnHistoryItem[] = [];
  let characters = 0;
  for (const item of items.slice(-LEAD_HISTORY_MAX).reverse()) {
    characters += item.text.length;
    if (characters > LEAD_HISTORY_MAX_CHARACTERS) break;
    kept.push(item);
  }
  return kept.reverse();
}

/** Where the last customer turn starts: the customer messages at the end that share one time. */
function lastTurnStart(conversation: readonly ConversationMessage[]): number {
  const at = conversation.at(-1)?.at;
  return conversation.findLastIndex((m) => m.from !== 'customer' || m.at !== at) + 1;
}

/** The opt-out state after the conversation, and the message that last changed it (-1: none). */
function optOutState(
  conversation: readonly ConversationMessage[],
  words: InboxAiSettings['optOut'],
): { out: boolean; changedAt: number } {
  let out = false;
  let changedAt = -1;
  conversation.forEach((message, index) => {
    if (message.from !== 'customer') return;
    if (optOutWordOf(message.text, words) !== (out ? 'start' : 'stop')) return;
    out = !out;
    changedAt = index;
  });
  return { out, changedAt };
}

// ---------- the answer ----------

/** What the reply turn came to, before its cost is added. */
interface Answer {
  readonly text: string;
  readonly actions: readonly BotAction[];
  /** The reply's model turn; null when the opt-out answered without one. */
  readonly turn: EvalTurn | null;
  /** `TurnDecision.notAFit`: a mark made after hours is not in it. */
  readonly notAFit: NotAFitCategory | null;
}

/** An answer of the opt-out, without a turn. */
const plainAnswer = (text: string, kind: string): Answer => ({
  text,
  actions: [{ kind }],
  turn: null,
  notAFit: null,
});

function outcomeActions(decision: TurnDecision): BotAction[] {
  switch (decision.outcome) {
    case 'handoff':
      return [{ kind: HANDOFF_ACTION }];
    case 'not_a_fit':
      return [
        { kind: 'not_a_fit', ...(decision.notAFit === null ? {} : { detail: decision.notAFit }) },
        { kind: END_ACTION },
      ];
    case 'ended':
      // `handOver` of an ended turn is the disposition `stop_replying`: the inbox stays silent.
      return [{ kind: decision.handOver ? END_ACTION : 'completed' }];
    case 'after_hours':
    case 'limit':
    case 'silent':
      return [{ kind: decision.outcome }];
    default:
      return [];
  }
}

function answerOf(decision: TurnDecision, turn: EvalTurn): Answer {
  const { outcome, cannotAnswer } = decision;
  return {
    text: decision.text ?? '',
    actions: [
      ...outcomeActions(decision),
      // After hours the business's own result stands when the model could not be asked.
      ...(cannotAnswer === 'limit' && outcome !== 'limit' ? [{ kind: 'limit' }] : []),
      // The text by the inbox itself that takes the model's place: the handover notice. A turn the
      // model could not answer is by the `system` too, but holds no such text.
      ...(decision.author === 'system' && cannotAnswer === null ? [{ kind: 'notice' }] : []),
      ...decision.codes.map((code) => ({ kind: 'guard', detail: code })),
      ...(decision.leadFactsNoted ? [{ kind: 'lead_facts_noted' }] : []),
      // The turn of a model that declined is silent, or has the text it left: said beside it.
      ...(turn.stop === 'refusal' ? [{ kind: REFUSAL_ACTION }] : []),
    ],
    turn,
    notAFit: decision.notAFit,
  };
}

/** What the model turns of one reply cost together; nothing when no model answered. */
function costOf(...turns: (EvalTurn | null)[]): Pick<BotReply, 'tokens' | 'usage' | 'model'> {
  const asked = turns.filter((turn) => turn !== null).filter((turn) => turn.model !== null);
  const model = asked[0]?.model;
  if (model == null) return {};
  const sum = (key: keyof ModelUsage) => asked.reduce((total, turn) => total + turn.usage[key], 0);
  const usage = {
    input: sum('input'),
    output: sum('output'),
    cacheRead: sum('cacheRead'),
    cacheWrite: sum('cacheWrite'),
  };
  return { tokens: usage.input + usage.output, usage, model };
}

/** As one run of a job: the caller's signal, with a budget of its own that starts now. */
function withinBudget(signal: AbortSignal | undefined): AbortSignal {
  const budget = AbortSignal.timeout(REPLY_MODEL_BUDGET_MS);
  return signal ? AbortSignal.any([signal, budget]) : budget;
}

// ---------- the bot ----------

/**
 * The inbox's reply turn as the bot under evaluation, with `leads` followed by the assessment of the
 * lead; it answers only inside `withInboxEval`.
 */
export function createInboxBot({
  tenantId,
  settingsOf,
  route = 'default',
  leads,
}: InboxBotOptions): BotPort {
  /** The reply turn; `leadSettings` when the leads are assessed. */
  async function answer(
    played: PlayedTurn,
    leadSettings: InboxLeadSettings | undefined,
  ): Promise<Answer> {
    const { scenario, channel, conversation, now } = played;
    const settings = settingsOf(scenario);

    // The opt-out, before any turn: the word is answered once, without the model.
    const start = lastTurnStart(conversation);
    const { out, changedAt } = optOutState(conversation, settings.optOut);
    const changed = changedAt >= start;
    if (out) {
      return changed
        ? plainAnswer(inboxText('ai.optOut.confirmed'), 'opted_out')
        : plainAnswer('', 'opt_out_silent');
    }
    const lifted = changed ? plainAnswer(inboxText('ai.optOut.lifted'), 'opted_in') : null;
    if (lifted && changedAt === conversation.length - 1) return lifted;

    // The turn answers what the customer wrote last; after an opt-in, only what follows the word
    // (the ingest moves `handled_through_seq` to it), with the confirmation sent before.
    const from = lifted ? changedAt + 1 : start;
    const items = (messages: readonly ConversationMessage[]) =>
      messages.flatMap((message) => itemsOf(message, channel));
    const at = conversation.at(-1)?.at ?? now.toISOString();
    const before = items([
      ...conversation.slice(0, from),
      ...(lifted ? [{ from: 'bot' as const, text: lifted.text, at }] : []),
    ]);
    const context: ReplyContext = {
      input: {
        trigger: 'inbound_message',
        now: now.toISOString(),
        channel: { kind: channel, capabilities: CHANNEL_CAPABILITIES[channel] },
        lead: { name: inboxText('lead.unknown'), channels: [channel] },
        history: before.slice(-settings.conversation.historyMessages),
        unanswered: items(conversation.slice(from)),
        settings,
        firstReply: !before.some((item) => item.author === 'ai'),
      },
      // No conversation, lead or booking of this one is stored, so nothing can act for the lead:
      // `lead: null` keeps every such tool out, and no `toldWithTools` belongs to it.
      conversationId: newId(),
      lead: null,
      leadKeys: [],
      // As the job's context with `knowledge.playbooks` off: the built-in playbook of the trade.
      // `input` has no `coreFacts`, as with `knowledge.core` off.
      playbook: null,
    };

    const turn = newTurn(scenario, played.customerTurn);
    // An answer too slow for one run of the reply job fails here too, without its next run. The
    // last argument has neither `asked` nor `lastAttempt`: every turn here is a new message, and a
    // failed call is the bot's failure.
    const decision = await runInTurn(turn, () =>
      decideTurn(
        tenantId,
        context,
        'auto',
        withinBudget(played.signal),
        route,
        { db: getTenantDb(tenantId), features: EVAL_FEATURES },
        leadSettings && { leads: leadSettings },
      ),
    );
    const answered = answerOf(decision, turn);
    if (!lifted) return answered;
    return {
      ...answered,
      text: [lifted.text, answered.text].filter((text) => text !== '').join(GAP),
      actions: [...lifted.actions, ...answered.actions],
    };
  }

  /** The assessment of the lead after `answered`, in the order of `assess` of `leads/job.ts`. */
  async function assessed(
    played: PlayedTurn,
    settings: InboxLeadSettings,
    answered: Answer,
  ): Promise<BotReply> {
    const { scenario, channel, conversation } = played;
    const { text, actions, notAFit } = answered;
    const history = withinLeadLimits(conversation.flatMap((message) => itemsOf(message, channel)));
    const said = history.filter((item) => item.author === 'customer').map((item) => item.text);
    const turn = newTurn(scenario, played.customerTurn, { said, settings });
    let found: readonly LeadFact[] = [];
    if (said.some((line) => line.trim() !== '')) {
      try {
        const extracted = await runInTurn(turn, () =>
          extractLeadFacts({
            tenantId,
            history,
            settings,
            signal: withinBudget(played.signal),
            route,
            channelKind: channel,
          }),
        );
        found = extracted.facts;
      } catch (error) {
        if (!(error instanceof InboxAiLimitError)) throw error;
        // Not assessed: without `facts` and `outcome` the driver keeps those of the turn before.
        const known = actions.some((action) => action.kind === 'limit');
        return {
          text,
          actions: known ? actions : [...actions, { kind: 'limit' }],
          ...costOf(answered.turn),
        };
      }
    }
    const { facts, score, missing, status } = assessLead({ facts: found, settings, notAFit });
    const detail = `score ${score}; missing: ${missing.join(', ') || 'none'}`;
    return {
      text,
      actions: [...actions, { kind: 'assessed', detail }],
      facts: Object.fromEntries(facts.map((fact) => [fact.key, fact.value])),
      outcome: status,
      ...costOf(answered.turn, turn),
    };
  }

  async function reply({
    scenario,
    conversation: sent,
    now,
    signal,
  }: BotReplyInput): Promise<BotReply> {
    if (!installed) {
      throw new EvalConfigError('The inbox bot answers only inside withInboxEval.');
    }
    const channel = channelOf(scenario);
    const conversation = sent.map((message) => withoutFile(message, scenario));
    // This inbox has no follow-ups: nothing is written, or assessed, while the customer is quiet.
    if (conversation.at(-1)?.from !== 'customer') {
      return { text: '', actions: [{ kind: 'silent' }] };
    }
    const customerTurn = new Set(conversation.filter((m) => m.from === 'customer').map((m) => m.at))
      .size;
    const played: PlayedTurn = { scenario, channel, conversation, customerTurn, now, signal };
    const leadSettings = leads?.settingsOf(scenario);
    const answered = await answer(played, leadSettings);
    if (leadSettings) return assessed(played, leadSettings, answered);
    const { text, actions, turn } = answered;
    return { text, actions, ...costOf(turn) };
  }

  return {
    label: leads ? 'inbox.leads' : 'inbox.reply',
    // The whole of it, so that the seams also stay between the reply's call and the extraction's.
    reply: (input) => untilEnded(reply(input)),
  };
}

// ---------- the seams ----------

let installed = false;

/** The replies that have not ended, also those whose conversation was given up. */
const running = new Set<Promise<unknown>>();

/** `work`, kept in `running` until it ends. */
async function untilEnded<T>(work: Promise<T>): Promise<T> {
  running.add(work);
  try {
    return await work;
  } finally {
    running.delete(work);
  }
}

export interface InboxEvalOptions {
  /** The stand-in model; null for a live run, which needs the route's own model. */
  readonly model: LanguageModel | null;
  /** The route the bot runs on (`createInboxBot`); the default route when absent. */
  readonly route?: AiRoute;
}

/**
 * Runs `run` with the seams of the inbox's model turn set for an evaluation, and puts them back
 * after it, also when it throws: a daily limit that an evaluation does not reach, no usage written
 * (an evaluation is no tenant's usage), each model step recorded in its own turn, and `model` as
 * the language model. A live run (`model: null`) is refused without a real model on the route, so
 * the adapter's own stand-in text is never evaluated. The seams are module-wide: one at a time.
 * The driver gives a conversation up at its ceiling without waiting for the bot, so the seams go
 * back only once every turn has ended (its signal ends it): a turn that outlived them would write
 * its usage to the tenant. The step listener cannot be read, so none is installed afterwards, as in production.
 */
export async function withInboxEval<T>(
  { model, route = 'default' }: InboxEvalOptions,
  run: () => Promise<T>,
): Promise<T> {
  if (installed) throw new EvalConfigError('withInboxEval is already running.');
  const { runtime, writeUsage } = inboxModelHooks;
  const { languageModel } = modelHooks;
  installed = true;
  try {
    modelHooks.languageModel = model;
    if (!stepsModelReady(route)) {
      throw new EvalConfigError(
        `A live evaluation of the inbox needs a real model on the route "${route}": ` +
          (route === 'eu'
            ? 'set the settings of the eu route (.env.example).'
            : 'set ANTHROPIC_API_KEY and AI_MODEL.'),
      );
    }
    const state = { features: EVAL_FEATURES, limits: { aiRequests: EVAL_DAILY_REQUESTS } };
    inboxModelHooks.runtime = { get: async () => state as unknown as TenantState };
    inboxModelHooks.writeUsage = async () => {};
    setModelStepListenerForTests(recordStep);
    return await run();
  } finally {
    await Promise.allSettled(running);
    setModelStepListenerForTests(null);
    inboxModelHooks.runtime = runtime;
    inboxModelHooks.writeUsage = writeUsage;
    modelHooks.languageModel = languageModel;
    installed = false;
  }
}
