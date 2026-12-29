// The AI task `ads.text`: writes the texts of an ad, has them checked and asks for the wrong ones
// again, at most twice (Q41.312, Q41.313; design docs/design/part-41.md 14.7). What comes out has no
// `error` by `checkAdText`, whatever a model answers or the brief says.
//
// The input holds words of websites and customer data. They go into the first message, escaped
// (`prompt.ts`), and the checked name into the texts; never into a log line or an error. A repair
// quotes the model's own lines, escaped as well. The request has no tool.
//
// Like every model call it takes seconds and holds no lock: never call it inside a transaction.
import type { Actor, TenantDb } from '@erp/db';
import {
  APICallError,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
} from 'ai';
import {
  type AiRoute,
  type AskModelInput,
  askModel,
  type ModelMessage,
  type ModelTurn,
  ModelUnavailableError,
} from '../../adapters/model.ts';
import { type RuntimeReader, runtimeReader } from '../../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter } from '../../usage.ts';
import { refuseAiCall, writeAiUsage } from '../allowance.ts';
import { routeOf } from '../route.ts';
import { countModelUsage } from '../usage.ts';
import { boundedInput, businessNameOf } from './input.ts';
import { adsTextAnswer, firstRequest } from './prompt.ts';
import {
  check,
  emptyText,
  isError,
  judgeAll,
  newDrafts,
  notValid,
  repairMessage,
  settle,
  toRepair,
} from './repair.ts';
import type { AdsTextInput, AdsTextOutput } from './types.ts';

export type { AdsTextInput, AdsTextOutput } from './types.ts';

/** The time of one call, repairs included: a run of a job has 20 s (`RUN_LIMIT_MS`). */
export const ADS_TEXT_TOTAL_MS = 17_000;
/** With less time than this left no repair begins. */
const MIN_REPAIR_MS = 4_000;
/** The first try and two repairs. */
const MAX_TRIES = 3;
/** A timer may end this much before the clock says so. */
const TIMER_EARLY_MS = 50;

/** The seams of the call, for tests; null is what production uses. */
export const adsTextHooks: {
  /** Reads the tenant's state in place of the shared reader (cached 30 s). */
  runtime: RuntimeReader | null;
  usage: UsageWriter | null;
  now: () => Date;
  /** The model in place of `askModel`: the stand-in can neither throw nor take time. */
  ask: ((input: AskModelInput) => Promise<ModelTurn>) | null;
} = { runtime: null, usage: null, now: () => new Date(), ask: null };

const sharedRuntime = runtimeReader();

const refusedAs = (reason: 'ai_off' | 'allowance' | 'refused'): AdsTextOutput => ({
  ok: false,
  reason,
  issues: [],
});

// ---------- one try ----------

type Answer =
  /** `said` is the model's answer for the conversation. */
  | { kind: 'texts'; texts: ReturnType<typeof adsTextAnswer.parse>['texts']; said: string }
  | { kind: 'misshapen'; said: string }
  | { kind: 'refused' }
  | { kind: 'unavailable'; error: ModelUnavailableError };

/** The model's words, never blank: the API takes no empty message. */
const saidBy = (text: string | undefined, object?: unknown): string => {
  if (text !== undefined && text.trim() !== '') return text;
  return object === undefined ? '(no answer)' : JSON.stringify(object);
};

/** The figures of an error of the AI SDK, as the adapter reports those of a turn. */
function figuresOf(usage: LanguageModelUsage): Pick<ModelTurn, 'tokens' | 'usage'> {
  const input = usage.inputTokens ?? 0;
  const output = usage.outputTokens ?? Math.max(0, (usage.totalTokens ?? 0) - input);
  return {
    tokens: input + output,
    usage: {
      input,
      output,
      cacheRead: usage.inputTokenDetails?.cacheReadTokens ?? 0,
      cacheWrite: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
    },
  };
}

const isTimeout = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/**
 * An error without what the original carries: that of a refused request (status 400) holds the whole
 * prompt. Only its name and status are kept.
 */
function withoutContent(error: unknown): Error {
  const { name, statusCode } = (error ?? {}) as { name?: unknown; statusCode?: unknown };
  const known = typeof name === 'string' && /^\w{1,60}$/.test(name) ? name : 'Error';
  const status = typeof statusCode === 'number' ? `, status ${statusCode}` : '';
  const safe = new Error(`ads.text: the model call failed (${known}${status})`);
  safe.name = known;
  return safe;
}

/** One request, counted whatever becomes of it. `end` is when the time of the call is over. */
async function askOnce(
  request: AskModelInput,
  end: number,
  counters: UsageCounters,
): Promise<Answer> {
  let turn: ModelTurn;
  try {
    turn = await (adsTextHooks.ask ?? askModel)(request);
  } catch (error) {
    if (error instanceof ModelUnavailableError) {
      countModelUsage(counters, 'ads.text', error);
      return { kind: 'unavailable', error };
    }
    if (NoObjectGeneratedError.isInstance(error)) {
      if (error.usage) countModelUsage(counters, 'ads.text', figuresOf(error.usage));
      return { kind: 'misshapen', said: saidBy(error.text) };
    }
    // An answer cut off before its first word. The error carries no figures.
    if (NoOutputGeneratedError.isInstance(error)) return { kind: 'misshapen', said: saidBy('') };
    if (isTimeout(error) && adsTextHooks.now().getTime() >= end - TIMER_EARLY_MS) {
      return {
        kind: 'unavailable',
        error: new ModelUnavailableError('provider', 'model: the provider took too long'),
      };
    }
    // A failure of the network, or a status that is worth another call. The adapter knows these by the
    // `RetryError` of the SDK, which never comes with `maxRetries: 0`.
    if (APICallError.isInstance(error) && error.isRetryable) {
      return {
        kind: 'unavailable',
        error: new ModelUnavailableError('provider', 'model: the provider is out of reach'),
      };
    }
    throw withoutContent(error);
  }
  countModelUsage(counters, 'ads.text', turn);
  if (turn.stop === 'refusal') return { kind: 'refused' };
  const said = saidBy(turn.text, turn.object);
  // The stand-in does not hold its answer against the schema.
  const parsed = adsTextAnswer.safeParse(turn.object);
  if (turn.stop === 'max_tokens' || !parsed.success) return { kind: 'misshapen', said };
  return { kind: 'texts', texts: parsed.data.texts, said };
}

// ---------- the call ----------

/** The first try and its repairs, until every text is right or nobody can be asked any more. */
async function writeAndRepair(
  input: AdsTextInput,
  businessName: string,
  route: AiRoute,
  end: number,
  counters: UsageCounters,
): Promise<AdsTextOutput> {
  const request = firstRequest(input);
  let messages: ModelMessage[] = request.messages;
  const drafts = newDrafts(boundedInput(input).variants, businessName);
  let asked = drafts;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const timeoutMs = end - adsTextHooks.now().getTime();
    if (tries > 1 && timeoutMs < MIN_REPAIR_MS) break;
    if (timeoutMs <= 0) {
      throw new ModelUnavailableError('provider', 'model: no time was left to ask the provider');
    }
    const answer = await askOnce(
      { ...request, messages, route, timeoutMs, maxRetries: 0 },
      end,
      counters,
    );
    if (answer.kind === 'unavailable') {
      if (answer.error.reason === 'route') return refusedAs('ai_off');
      if (tries === 1) throw answer.error;
      break;
    }
    if (answer.kind === 'refused') {
      if (tries === 1) return refusedAs('refused');
      break;
    }
    if (answer.kind === 'texts') {
      // Texts beyond those asked for are left out; one that is missing stays as it was.
      for (const [at, draft] of asked.entries()) {
        const written = answer.texts[at];
        if (written === undefined) break;
        draft.text = { ...written, businessName };
        draft.tries = tries;
      }
    }
    judgeAll(input, drafts);
    asked = toRepair(drafts);
    if (asked.length === 0) break;
    messages = [
      ...messages,
      { role: 'assistant', content: answer.said },
      { role: 'user', content: repairMessage(tries, asked, answer.kind === 'misshapen') },
    ];
  }
  return settle(input, drafts);
}

/**
 * Writes `input.variants` texts for an ad of the tenant of `db`, within `ADS_TEXT_TOTAL_MS`, on the
 * tenant's route and as one request of its AI allowance (`refuseAiCall`: the tokens of the month,
 * then the requests of the day). Throws `ModelUnavailableError` ('provider') when no answer came, so
 * that the caller's job is tried again, and a plain error when the month's use cannot be read (no
 * model was asked): try that again too. It writes no tenant row, so `_actor` is not used.
 */
export async function writeAdTexts(
  db: TenantDb,
  _actor: Actor,
  input: AdsTextInput,
): Promise<AdsTextOutput> {
  const at = adsTextHooks.now();
  // The checker itself says what it has no rules for; that an empty text has no lines says nothing.
  const refused = check(input, emptyText()).filter(
    (issue) => isError(issue) && (issue.code === 'not_supported' || issue.code === 'political'),
  );
  if (refused.length > 0) return notValid(refused);
  const name = businessNameOf(input);
  if (!name.ok) return notValid(name.issues);

  const { tenantId } = db;
  const state = await (adsTextHooks.runtime ?? sharedRuntime).get(tenantId);
  if (!state?.features.includes('advertising.text')) return refusedAs('ai_off');
  const { stage } = state.billing;
  if (stage === 'restricted' || stage === 'shut') return refusedAs('ai_off');
  const counters = new UsageCounters();
  const spent = await refuseAiCall({
    tenantId,
    limits: state.limits,
    billing: state.billing,
    at,
    counters,
  });
  if (spent) return refusedAs('allowance');

  counters.add('ai_requests', 1);
  try {
    const end = at.getTime() + ADS_TEXT_TOTAL_MS;
    return await writeAndRepair(input, name.name, routeOf(state.features), end, counters);
  } finally {
    await writeAiUsage(adsTextHooks.usage ?? defaultUsageWriter, tenantId, counters, at);
  }
}
