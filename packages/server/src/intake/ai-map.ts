// The call that maps a file nobody knows with one turn of a model (SPEC Q40.64, design part 40 M3):
// the rules or the caller's plan, one question to the model for what is open, its answer merged, and
// what is still to ask. Whatever the model or the credit does, the caller gets a valid plan.
//
// The contract for the caller (the core's `plan.propose`):
// 1. The core runs the rules in a job and calls this from a request, with `goOn: { plan, stillToAsk }`
//    out of the project, on the first call and on every later one. For the first call `stillToAsk` is
//    left out, or holds every table as `{ table, from: 0, type: true }`: both say that nothing was
//    asked yet. AN EMPTY LIST MEANS DONE: the `[]` a new project starts with is no first call. The
//    caller looks only at whether the list is empty and calls again until it is. After a profile it
//    should add the profile's `open` (`[]` if none).
// 2. Without `goOn` the rules run here. Nothing can stop them half-way (200 tables of 500 unknown
//    headers took a minute), so this is for tests, the evaluation and small files, and never for a
//    request on a customer's file.
// 3. Tables and profiles are passed whole, with all rows, examples and formats, at every `samples`:
//    `buildMapRequest` alone withholds. At the customer's setting `off` the caller does not call. The
//    clock starts on entry here, so a caller that spent time on reading passes a smaller
//    `timeLimitMs`. One of 0 or less counts as none given: a caller without time left does not call.
// 4. What was asked and failed counts as asked: it is not in `stillToAsk` but in `dropped`, with a
//    code. `taken` and `dropped` are those of this one call. A `taken` with a `check` is a column that
//    a person should look at: the signs of a number (`signs`), or a field that no cell gives a value
//    (`unread`).
// 5. The plan that comes back is a new object where it changed. `applyPlan` reads a plan as fixed
//    after its first call: who edits one edits a copy.
//
// - Rights and hidden fields are the caller's work, done in `targets`. No tenant database is opened.
//   It runs in a request, outside every transaction, and never in a job.
// - What a plan cannot show may be asked again: a first date pattern that somebody confirmed, a new
//   field kept as the rules made it, a column left out on purpose (`openOf`). What changes is in
//   `taken`.
// - A file has an end: after a turn only the tables with the first `MAX_COLUMNS_LATER` open columns
//   stay in the list. The others are `not_asked`, open for a person.
// - One turn a call, and the SDK's retries are off. What a caller cannot turn off: with
//   `AI_FALLBACK_MODEL` set (on the eu route `AI_BEDROCK_FALLBACK_MODEL`) the adapter asks that model
//   once more when the first one declines, inside the same time.
// - Nothing of the file, the answer or an error is logged or returned: an error of the SDK can quote
//   the request, and the `path` of a `planSchema` error holds a cell. The log gets the kind of a
//   failure, from a closed list.
import { limitOr } from '@erp/config';
import {
  type Dictionary,
  type IntakePlan,
  type OpenItem,
  type ProposeHints,
  proposePlan,
  type TargetType,
} from '@erp/intake';
import {
  APICallError,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
} from 'ai';
import {
  type AiRoute,
  askModel,
  type ModelTurn,
  ModelUnavailableError,
  type ModelUsage,
  textModelReady,
} from '../adapters/model.ts';
import { routeOf } from '../ai/route.ts';
import { taskSettings } from '../ai/tasks.ts';
import { countModelUsage } from '../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { billedBeyondOf } from '../billing/beyond.ts';
import { noteLocalUsage, quotaRefusal } from '../limits/quota.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter, writeUsage } from '../usage.ts';
import {
  type Dropped,
  type MapAnswer,
  mapAnswerSchema,
  mergeProposal,
  readMapAnswer,
  type Taken,
} from './ai-map-answer.ts';
import { datesDone, openOf, readToAsk } from './ai-map-open.ts';
import {
  askableColumns,
  buildMapRequest,
  type MapRequest,
  type MapSamples,
  type MapTable,
  type ToAsk,
} from './ai-map-request.ts';
import { settleTypes } from './ai-map-types.ts';
import { firstBy } from './ai-map-util.ts';

/** The most time a call takes, and its time when the caller gives none: a hosted function ends after 30 s. */
export const TIME_LIMIT_MS = 20_000;
/** Kept free after the turn when a type is asked, for the rules then map that table. */
export const RULES_RESERVE_MS = 3_000;
/** With less than this left after the rules ran here, the turn is left to the next call. */
export const MIN_TURN_MS = 5_000;
/** What a read or write of the database gets even when the time is up: the usage of a turn that ran
 * to its limit is still to write. */
export const DATABASE_GRACE_MS = 1_000;

/**
 * The most open columns a file keeps for later calls, at 12 a call 100 of them: half of what a tenant
 * may ask in a day by default. A file of 200 tables of 500 columns would take it all for weeks.
 */
export const MAX_COLUMNS_LATER = 1_200;

const TASK = 'intake.map' as const;
/** The adapter sends no higher output limit than this (`MAX_OUTPUT_TOKENS_CAP`). */
const OUTPUT_CAP = 16_000;
const NO_USAGE: ModelUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** `not_finished`: asked without a usable answer. `not_asked`: no model was there, or no room was left. */
type Unfinished = { table: string; column: null; code: 'not_finished' | 'not_asked' };

export interface ProposeInput {
  tenantId: string;
  /** For the caller's own records: it goes to nobody. */
  userId: string;
  tables: MapTable[];
  targets: TargetType[];
  hints?: ProposeHints;
  dictionary: Dictionary;
  samples: MapSamples;
  /** A tenant of the eu route stays there whatever this says. */
  route?: AiRoute;
  signal?: AbortSignal;
  timeLimitMs?: number;
  /** The request's counters; without them the call writes its own usage. */
  counters?: UsageCounters;
  goOn?: {
    plan: IntakePlan;
    /** `stillToAsk` as it was stored, unchecked. Absent: nothing was asked yet. Empty: done. */
    stillToAsk?: unknown;
    /** `open` and `source` are derived when absent. */
    open?: OpenItem[];
    source?: 'rules' | 'rules+ai';
  };
}
export interface ProposeResult {
  plan: IntakePlan;
  open: OpenItem[];
  source: 'rules' | 'rules+ai';
  usage: ModelUsage;
  stillToAsk: ToAsk[];
  taken: Taken[];
  dropped: (Dropped | Unfinished)[];
}

/**
 * The seams of the call: the model turn, the readiness test, the tenant's state, the credit, the
 * allowance, the usage writer and its clock. Tests replace them, as `aiStepHooks`; production keeps
 * the defaults.
 */
export const intakeAiHooks: {
  ask: typeof askModel;
  ready: typeof textModelReady;
  runtime: RuntimeReader;
  quota: typeof quotaRefusal;
  countDaily: typeof countDaily;
  writeUsage: UsageWriter;
  now: () => Date;
} = {
  ask: askModel,
  ready: textModelReady,
  runtime: runtimeReader(),
  quota: quotaRefusal,
  countDaily,
  writeUsage: defaultUsageWriter,
  now: () => new Date(),
};

// ---- time

class TurnEnded extends Error {
  readonly why: 'timeout' | 'aborted';
  constructor(why: 'timeout' | 'aborted') {
    super(`intake.map: ${why}`);
    this.name = 'TurnEnded';
    this.why = why;
  }
}

/** `work`, given up after `ms` or when the signal aborts: it may go on, and nobody reads its end. */
function bounded<T>(work: () => Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new TurnEnded('aborted'));
      return;
    }
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      settle();
    };
    const onAbort = () => end(() => reject(new TurnEnded('aborted')));
    const timer = setTimeout(() => end(() => reject(new TurnEnded('timeout'))), ms);
    signal?.addEventListener('abort', onAbort, { once: true });
    // Started inside a promise, so that work which throws at once is a rejection too.
    Promise.resolve()
      .then(work)
      .then(
        (value) => end(() => resolve(value)),
        (error: unknown) => end(() => reject(error)),
      );
  });
}

const timeLimitOf = (asked: number | undefined): number =>
  asked !== undefined && asked > 0 && asked < TIME_LIMIT_MS ? asked : TIME_LIMIT_MS;

// ---- one call

/** Why a turn gave nothing. The first group was asked, the second was not. */
type Failure =
  | 'timeout'
  | 'aborted'
  | 'declined'
  | 'cut_off'
  | 'no_output'
  | 'misfit'
  | 'unavailable'
  | 'refused_request'
  | 'unexpected';
const ASKED: ReadonlySet<Failure> = new Set([
  'timeout',
  'aborted',
  'declined',
  'cut_off',
  'no_output',
  'misfit',
]);

/** One call: what stands when it ends early, filled in as it goes on. */
interface Call {
  input: ProposeInput;
  counters: UsageCounters;
  /** The milliseconds left. */
  left: () => number;
  plan: IntakePlan;
  open: OpenItem[];
  /** The notes of the calls before. */
  done: ToAsk['done'];
  request: MapRequest | null;
  /** The names of the tables with something to ask. */
  asking: readonly string[];
  usage: ModelUsage;
}
type Outcome = Omit<ProposeResult, 'usage'>;

const unfinished = (tables: Iterable<string>, code: Unfinished['code']): Unfinished[] =>
  [...tables].map((table) => ({ table, column: null, code }));

/** The one line this file logs of a failure: its kind and nothing else. */
const logFailure = (kind: Failure) =>
  console.warn(JSON.stringify({ msg: 'intake.map.failed', kind }));

/** Whether an item of the AI is in the plan already, as far as the caller or the list says. */
function sourceOf({ input: { goOn }, done }: Call): ProposeResult['source'] {
  return goOn?.source ?? (done?.ai ? 'rules+ai' : 'rules');
}

const hinted = (hints: ProposeHints | undefined) => (hints === undefined ? {} : { hints });

/** Everything as it was before the turn. */
const unchanged = (call: Call, rest: Partial<Outcome> = {}): Outcome => ({
  plan: call.plan,
  open: call.open,
  source: sourceOf(call),
  stillToAsk: [],
  taken: [],
  dropped: [],
  ...rest,
});

/** Nobody could be asked: the list is empty, so that a caller who repeats comes to an end. */
const notAsked = (call: Call): Outcome =>
  unchanged(call, { dropped: unfinished(new Set(call.asking), 'not_asked') });

/** The list with the notes for later calls on its first entry; an empty one carries nothing. */
function withDone(
  [first, ...others]: readonly ToAsk[],
  source: ProposeResult['source'],
  dates: NonNullable<NonNullable<ToAsk['done']>['dates']>,
): ToAsk[] {
  if (first === undefined) return [];
  const done = {
    ...(source === 'rules+ai' && { ai: true as const }),
    ...(dates.length > 0 && { dates }),
  };
  return [Object.keys(done).length > 0 ? { ...first, done } : first, ...others];
}

/**
 * What of the request's `next` is asked in a later call. A table that was asked for its type goes on
 * only with a type of the workspace: a new type has its columns from the rules, and without a type
 * the question was asked and is not asked again. `left`: the tables that go with columns nobody asked
 * about, for want of a type or because the file asks for too much. A table that stays once always
 * stays, for its open columns only become fewer.
 */
function laterOf(
  { input: { tables, hints } }: Call,
  { asked, next }: MapRequest,
  { plan, open }: Pick<ProposeResult, 'plan' | 'open'>,
): { later: ToAsk[]; left: Unfinished[] } {
  const typeAsked = new Set(asked.flatMap(({ source, typeOpen }) => (typeOpen ? [source] : [])));
  const objects = firstBy(plan.objects, ({ source }) => source);
  const lost: string[] = [];
  const going = next.filter(({ table }) => {
    if (!typeAsked.has(table)) return true;
    const target = objects.get(table)?.target;
    if (target === undefined) lost.push(table);
    return target !== undefined && 'typeKey' in target;
  });

  const past: string[] = [];
  const askable =
    going.length > 0 ? askableColumns({ tables, plan, open, ...hinted(hints) }) : null;
  let columns = 0;
  const later = going.filter(({ table }) => {
    const own = askable?.get(table)?.length ?? 0;
    // The first table stays whatever its size: a file has 500 columns a table at most.
    const fits = columns === 0 || columns + own <= MAX_COLUMNS_LATER;
    if (fits) columns += own;
    else past.push(table);
    return fits;
  });
  return { later, left: [...unfinished(lost, 'not_finished'), ...unfinished(past, 'not_asked')] };
}

/** The turn gave nothing: what it asked counts as asked, and the plan is the one before. */
function notFinished(call: Call, request: MapRequest): Outcome {
  const { later, left } = laterOf(call, request, call);
  const asked = request.asked.map(({ source }) => source);
  return unchanged(call, {
    stillToAsk: withDone(later, sourceOf(call), call.done?.dates ?? []),
    dropped: [
      ...unfinished(asked, 'not_finished'),
      ...left.filter(({ table }) => !asked.includes(table)),
    ],
  });
}

/** What `request` asked and what it left, as if it had never been made (nothing was asked before). */
function allToAsk({ asked, next }: MapRequest, tables: readonly MapTable[]): ToAsk[] {
  const entries = new Map(next.map((entry) => [entry.table, entry]));
  for (const { source, typeOpen } of asked) {
    entries.set(source, { table: source, from: 0, ...(typeOpen && { type: true as const }) });
  }
  return [...new Set(tables.map(({ table }) => table.name))].flatMap(
    (name) => entries.get(name) ?? [],
  );
}

// ---- what the turn costs

/** The SDK's usage as the adapter counts it (`usageOf` in adapters/model.ts). */
function sdkUsage(usage: LanguageModelUsage): ModelUsage {
  const input = usage.inputTokens ?? 0;
  return {
    input,
    output: usage.outputTokens ?? Math.max(0, (usage.totalTokens ?? 0) - input),
    cacheRead: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWrite: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
  };
}

/**
 * The model a declined turn is asked of once more, as the adapter reads it. None when it is the
 * first model too: an error that names it is then taken for one of the first ask.
 */
function fallbackModel(route: AiRoute): string | undefined {
  const { AI_BEDROCK_MODEL, AI_BEDROCK_FALLBACK_MODEL, AI_MODEL, AI_FALLBACK_MODEL } = process.env;
  const { model } = taskSettings(TASK);
  const [first, second] =
    route === 'eu'
      ? [AI_BEDROCK_MODEL, AI_BEDROCK_FALLBACK_MODEL]
      : [model === 'default' ? AI_MODEL : model, AI_FALLBACK_MODEL];
  return second && second !== first ? second : undefined;
}

const isAbort = (error: unknown): error is Error =>
  error instanceof Error && ['AbortError', 'TimeoutError', 'ResponseAborted'].includes(error.name);

/**
 * An error of the SDK that the adapter passes on as it came. Without a status no answer came: the
 * SDK wraps a lost connection so. With one of success the answer could not be read.
 */
function callFailure({ statusCode }: APICallError): Failure {
  if (statusCode === undefined) return 'unavailable';
  return statusCode >= 400 ? 'refused_request' : 'unexpected';
}

/**
 * Whether the request that failed was one to the fallback model: the provider's SDK names the model
 * in the body, that of Bedrock in the address.
 */
function isSecondAsk({ requestBodyValues, url }: APICallError, route: AiRoute): boolean {
  const model = fallbackModel(route);
  if (model === undefined) return false;
  const body = requestBodyValues as { model?: unknown } | null | undefined;
  return body?.model === model || url.includes(`/model/${encodeURIComponent(model)}/`);
}

/** What went wrong and what it cost: the usage of the error, or an estimate where it has none. */
function failureOf(
  error: unknown,
  { route, signal, estimate }: { route: AiRoute; signal?: AbortSignal; estimate: number },
): { kind: Failure; usage: ModelUsage } {
  const input = { ...NO_USAGE, input: estimate };
  if (error instanceof TurnEnded) return { kind: error.why, usage: input };
  if (error instanceof ModelUnavailableError) return { kind: 'unavailable', usage: error.usage };
  if (NoObjectGeneratedError.isInstance(error)) {
    const usage = error.usage ? sdkUsage(error.usage) : input;
    // The fallback model answered, so another one declined before it, and the error has not its usage.
    const model = error.response?.modelId;
    const isSecond = model !== undefined && model === fallbackModel(route);
    return {
      kind: error.finishReason === 'length' ? 'cut_off' : 'misfit',
      usage: isSecond ? { ...usage, input: usage.input + estimate } : usage,
    };
  }
  if (NoOutputGeneratedError.isInstance(error)) {
    // All of the output went into thinking.
    const output = Math.min(taskSettings(TASK).maxOutputTokens, OUTPUT_CAP);
    return { kind: 'no_output', usage: { ...input, output } };
  }
  if (signal?.aborted) return { kind: 'aborted', usage: input };
  if (isAbort(error)) return { kind: 'timeout', usage: input };
  if (!APICallError.isInstance(error)) return { kind: 'unexpected', usage: NO_USAGE };
  // An answer of success that nobody could read was written, and is paid for.
  const isAnswered = error.statusCode !== undefined && error.statusCode < 400;
  // The first model declined before the fallback model was asked, and its tokens are not in the error.
  const asks = (isAnswered ? 1 : 0) + (isSecondAsk(error, route) ? 1 : 0);
  return { kind: callFailure(error), usage: { ...NO_USAGE, input: asks * estimate } };
}

// ---- the turn

/** The route to ask on, or null when this tenant cannot ask now. The allowance is counted last. */
async function admit({ input, counters, left }: Call): Promise<AiRoute | null> {
  const { tenantId, signal } = input;
  const read = <T>(work: () => Promise<T>) =>
    bounded(work, Math.max(DATABASE_GRACE_MS, left()), signal);
  const state = await read(() => intakeAiHooks.runtime.get(tenantId));
  if (state?.status !== 'active' || !state.features.includes('intake.ai')) return null;
  if (stageRefusal({ effect: 'spend' }, state.billing.stage) !== null) return null;
  const route = routeOf(state.features) === 'eu' ? 'eu' : (input.route ?? 'default');
  if (!intakeAiHooks.ready(route, TASK)) return null;
  const { limits, billing } = state;
  // Tokens billed beyond the allowance are not refused, as in `authorizeProcedure`.
  const billedBeyond = () => billedBeyondOf({ tenantId, limits, billing });
  const refusal = await read(() =>
    intakeAiHooks.quota({ tenantId, limits, usage: counters, billedBeyond }, 'ai.tokens_month'),
  );
  if (refusal !== null) return null;
  const limit = limitOr(limits.aiRequests, DEFAULT_DAILY_REQUESTS);
  return (await read(() => intakeAiHooks.countDaily(tenantId, limit))) ? route : null;
}

/** The one question to the model. Its usage is counted however it ends. */
async function askOnce(
  call: Call,
  { system, user }: MapRequest,
  route: AiRoute,
  timeoutMs: number,
): Promise<{ answer: MapAnswer } | { failed: Failure }> {
  const { counters, input } = call;
  const { signal } = input;
  const spend = (usage: ModelUsage) => {
    call.usage = usage;
    countModelUsage(counters, TASK, { usage, tokens: usage.input + usage.output });
  };
  counters.add('ai_requests', 1);
  let turn: ModelTurn;
  try {
    // The stand-in knows no time limit, so the call has a bound of its own beside `timeoutMs`.
    turn = await bounded(
      () =>
        intakeAiHooks.ask({
          task: TASK,
          system,
          messages: [{ role: 'user', content: user }],
          tools: {},
          route,
          output: mapAnswerSchema,
          maxRetries: 0,
          timeoutMs,
          ...(signal && { abortSignal: signal }),
        }),
      timeoutMs,
      signal,
    );
  } catch (error) {
    const estimate = Math.ceil((system.length + user.length) / 4);
    const { kind, usage } = failureOf(error, { route, estimate, ...(signal && { signal }) });
    spend(usage);
    return { failed: kind };
  }
  spend(turn.usage);
  if (turn.stop === 'refusal') return { failed: 'declined' };
  if (turn.stop === 'max_tokens') return { failed: 'cut_off' };
  if (turn.object === undefined) return { failed: 'no_output' };
  const answer = readMapAnswer(turn.object);
  return answer === null ? { failed: 'misfit' } : { answer };
}

/** The answer in the plan: the types first, then the fields of the tables that have one. */
function merge(call: Call, request: MapRequest, answer: MapAnswer): Outcome {
  const { tables, targets, dictionary, hints } = call.input;
  const { asked } = request;
  const options = { asked, dictionary, ...hinted(hints) };
  const typed = settleTypes(call.plan, call.open, answer, targets, tables, options);
  const merged = mergeProposal(typed.plan, typed.open, answer, targets, tables, options);
  const { plan, open } = merged;
  const taken = [...typed.taken, ...merged.taken];
  const source = taken.length > 0 ? 'rules+ai' : sourceOf(call);
  const { later, left } = laterOf(call, request, merged);
  const dates = datesDone(call.done?.dates, { tables, plan, open, taken });
  return {
    plan,
    open,
    source,
    stillToAsk: withDone(later, source, dates),
    taken,
    dropped: [...typed.dropped, ...merged.dropped, ...left],
  };
}

/** Everything after the rules; what it throws ends the call without a turn or without its answer. */
async function run(call: Call): Promise<Outcome> {
  const { input, left } = call;
  const { tables, targets, dictionary, samples, hints, goOn } = input;
  const toAsk = goOn?.stillToAsk === undefined ? undefined : readToAsk(goOn.stillToAsk, tables);
  if (toAsk !== undefined) call.asking = toAsk.map(({ table }) => table);
  call.done = toAsk?.[0]?.done;
  if (goOn !== undefined) {
    const { plan } = goOn;
    call.open =
      goOn.open === undefined
        ? openOf({ tables, targets, plan, dictionary, ...(call.done && { done: call.done }) })
        : openInFile(goOn.open, tables);
  }
  const request = buildMapRequest({
    tables,
    targets,
    plan: call.plan,
    open: call.open,
    dictionary,
    samples,
    allowNewFields: hints?.allowNewFields === true,
    ...hinted(hints),
    ...(toAsk !== undefined && { toAsk }),
  });
  call.asking = [...request.asked.map(({ source }) => source), ...request.next.map((n) => n.table)];
  if (request.asked.length === 0) return unchanged(call);

  const reserve = request.asked.some(({ typeOpen }) => typeOpen) ? RULES_RESERVE_MS : 0;
  if (goOn === undefined && left() - reserve < MIN_TURN_MS) {
    return unchanged(call, { stillToAsk: allToAsk(request, tables) });
  }
  call.request = request;
  const route = await admit(call);
  if (route === null) return notAsked(call);
  if (input.signal?.aborted) throw new TurnEnded('aborted');
  // With `goOn` the turn is made however little is left, so a caller that repeats always ends.
  const timeoutMs = Math.max(1, Math.floor(left() - reserve));
  const turn = await askOnce(call, request, route, timeoutMs);
  if ('answer' in turn) return merge(call, request, turn.answer);
  if (turn.failed !== 'aborted') logFailure(turn.failed);
  return ASKED.has(turn.failed) ? notFinished(call, request) : notAsked(call);
}

/** The items that name a table and a column of the file. */
function openInFile(open: readonly OpenItem[], tables: readonly MapTable[]): OpenItem[] {
  const columns = new Map(
    [...firstBy(tables, ({ table }) => table.name)].map(([name, { table }]) => [
      name,
      new Set(table.columns),
    ]),
  );
  return open.filter((item) => {
    const own = columns.get(item.table);
    return own !== undefined && (item.kind === 'type_unknown' || own.has(item.column));
  });
}

/** Writes the call's own counters; what fails or takes too long changes no answer. */
async function writeOwn(tenantId: string, counters: UsageCounters, ms: number): Promise<void> {
  const { writeUsage: write, now } = intakeAiHooks;
  const stored = async () => {
    const items = await writeUsage(write, tenantId, counters, now());
    if (items.length > 0) noteLocalUsage(tenantId, items);
  };
  await bounded(stored, ms).catch(() => {});
}

/**
 * Proposes a plan for the tables of a file, or goes on with one: at most one turn of the model a
 * call. See the contract at the top of this file.
 */
export async function proposeWithModel(input: ProposeInput): Promise<ProposeResult> {
  const endsAt = performance.now() + timeLimitOf(input.timeLimitMs);
  const { tenantId, tables, targets, dictionary, hints, goOn } = input;
  const { plan, open } = goOn
    ? { plan: goOn.plan, open: [] }
    : proposePlan({ tables, targets, dictionary, ...hinted(hints) });
  const call: Call = {
    input,
    counters: input.counters ?? new UsageCounters(),
    left: () => endsAt - performance.now(),
    plan,
    open,
    done: undefined,
    request: null,
    asking: tables.map(({ table }) => table.name),
    usage: NO_USAGE,
  };
  let outcome: Outcome;
  try {
    outcome = await run(call);
  } catch (error) {
    const { request } = call;
    if (error instanceof TurnEnded && error.why === 'aborted' && request !== null) {
      outcome = notFinished(call, request);
    } else {
      logFailure('unexpected');
      outcome = notAsked(call);
    }
  }
  if (input.counters === undefined) {
    await writeOwn(tenantId, call.counters, Math.max(DATABASE_GRACE_MS, call.left()));
  }
  return { ...outcome, usage: call.usage };
}
