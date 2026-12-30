// One call of a turn (docs/design/part-46.md Q46.22, Q46.33, Q46.34; track TAS1): the caller holds the
// lease, and the model works through the assistant's tools until there is an answer or the time of one
// hosted function is used. The loop is the AI SDK's (`runModelSteps`).
//
// A REQUEST TO THE MODEL IS MADE ONLY AFTER `mayAsk` SAID YES: before the first step, between two steps
// (`stopWhen`, which the SDK waits for) and before the fallback model is asked. It writes what the last
// step left, and so learns of a cancel and of a lost lease; then it asks whether the assistant is still
// on, the four limits, and last the clock. No transaction is open while the model runs.
//
// HOW THE RUN ENDED is read from `run.ended` first: our own reasons decide, never the name of an error.
// Every time limit goes to the SDK as a number; the signal of the run is only for `ToolRun.end`.
//
// WHO HAS THE LEASE afterwards: with `working`, and when the provider is down (which throws), it was
// given back here. With `answer`, `stopped` and `failed` it is still held and `last` is what no write
// has stored yet; the end of the turn stores it. `lost` and `cancelled` write nothing more.
//
// THE LAST CALL of a turn (`MODEL_CALLS`, the calls that were killed included) has one step without
// tools and ends the turn whatever comes of it: `stopped` with `slow` when there is no text. Only a
// call that does not count, because the provider or the database was busy, leaves it `working`. A
// call after the last one asks no model. So a turn whose every call is killed is not paid for forever.
import { TenantBusyError } from '@erp/db';
import { APICallError, ToolChoiceViolationError, type ToolSet } from 'ai';
import {
  fallbackModel,
  isTimeout,
  type ModelStepsInput,
  type ModelStepsResult,
  type ModelTurn,
  ModelUnavailableError,
  requestRefusal,
  runModelSteps,
  type StepsMessage as SdkMessage,
  type StepPrompt,
} from '../../adapters/model.ts';
import type { GroundsCollector } from '../../ai/grounds.ts';
import { routeOf } from '../../ai/route.ts';
import { AI_TURNS_UNMETERED, countModelUsage } from '../../ai/usage.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { reportError } from '../../middleware/report.ts';
import { parseStack } from '../../middleware/stack.ts';
import type { AssistantMode } from '../mode.ts';
import type { RunDeps } from '../run.ts';
import {
  callClock,
  type LimitCode,
  microUsdOf,
  overLimit,
  SLOW_STEP_MS,
  TURN_LIMITS,
} from './budget.ts';
import { ASSISTANT_LAST_STEP, assistantSystem } from './prompt.ts';
import {
  addCalls,
  commitTurn,
  type LastWrite,
  type Lease,
  MODEL_CALLS,
  ownTurn,
  releaseTurn,
  type TurnRow,
} from './store.ts';
import { assistantTools, countedCalls, reasonOf, type ToolRun } from './tools.ts';

/** What a call asks of its surroundings. */
export interface TurnDeps {
  /**
   * May the assistant go on now? The staff's stop and the tenant's features, read again; `fresh`
   * before a save, past every cache of features.
   */
  state(o?: { fresh?: boolean }): Promise<{ mode: AssistantMode; featuresOn: boolean }>;
  /** A catalog text in the user's language. */
  text(key: 'stopped'): Promise<string>;
  /** The clock, in milliseconds (tests). */
  now?: () => number;
  /** What `runAction` asks of its surroundings (tests). */
  actions?: RunDeps;
}

export type CallOutcome =
  /** The lease is given back; the next call goes on. */
  | {
      kind: 'working';
      why: 'time' | 'slow' | 'busy' | 'declined';
      retryAfterMs?: number;
    }
  | {
      kind: 'answer';
      text: string;
      stopped: 'done' | 'step_limit' | 'declined';
      model: string;
      code?: string;
      last: LastWrite;
    }
  | { kind: 'stopped'; code: string; last: LastWrite }
  | { kind: 'failed'; code: string; last: LastWrite }
  | { kind: 'lost' }
  | { kind: 'cancelled' };

/** The longest a client is told to wait after something was busy. */
export const RETRY_MOST_MS = 10_000;

/** How long to wait after an error that says "busy". */
export const retryAfterMs = (error: unknown): number =>
  error instanceof TenantBusyError
    ? Math.min(RETRY_MOST_MS, error.retryAfterSeconds * 1000)
    : RETRY_MOST_MS;

/** The tokens of so many characters or bytes, by estimate. */
const quarter = (length: number): number => Math.ceil(length / 4);

/** The bytes of a whole request: the instructions, the messages and the texts of the tools. */
function requestBytes(system: string, messages: readonly SdkMessage[], tools: ToolSet): number {
  const texts = Object.entries(tools).map(([name, { description, inputSchema }]) => [
    name,
    description,
    (inputSchema as { jsonSchema?: unknown }).jsonSchema,
  ]);
  return Buffer.byteLength(JSON.stringify([system, messages, texts]));
}

// ---------- the errors of a run ----------

/** The provider's own error, itself or as the cause of what was thrown. */
function apiErrorOf(error: unknown): APICallError | undefined {
  const seen = new Set<unknown>();
  let at = error;
  while (at instanceof Error && !seen.has(at)) {
    if (APICallError.isInstance(at)) return at;
    seen.add(at);
    at = at.cause;
  }
  return undefined;
}

/** The status the provider answered with; undefined when it gave none. */
const statusOf = (error: unknown): number | undefined =>
  error instanceof ModelUnavailableError ? error.status : apiErrorOf(error)?.statusCode;

/** The provider refused the request, so it cost nothing. In doubt false: it is counted. */
const costNothing = (error: unknown): boolean => (statusOf(error) ?? 0) >= 400;

/** The answers of a provider that has no room now; any other failure of its own is "down". */
const OVERLOADED: ReadonlySet<number | undefined> = new Set([408, 409, 429, 503, 529]);

/** What is reported of an error: its kind and status. Its own text may quote the prompt or a row. */
class AssistantRunError extends Error {
  constructor(error: unknown) {
    const kind = error instanceof Error ? error.name : typeof error;
    const status = statusOf(error);
    super(`assistant: the call failed (${kind}${status ? `, status ${status}` : ''})`);
    this.name = 'AssistantRunError';
    // Where it failed, without the error's own message (`parseStack` cuts it off).
    const frames = error instanceof Error ? parseStack(error).reverse() : [];
    this.stack = [
      `${this.name}: ${this.message}`,
      ...frames.map((f) => `    at ${f.function} (${f.filename}:${f.lineno}:${f.colno})`),
    ].join('\n');
  }
}

/** Reports an error of our own without its data; like every report it is not waited for. */
export function reportRunError(ctx: Pick<TenantContext, 'actor'>, error: unknown): void {
  const { requestId } = ctx.actor;
  Promise.resolve(reportError(new AssistantRunError(error), { requestId })).catch(() => {});
}

// ---------- the call ----------

type Attempt = NonNullable<ModelStepsInput['attempt']>;

export interface CallInput {
  lease: Lease;
  row: TurnRow;
  /** The conversation, the question and what the turn has done, as the model gets them. */
  messages: SdkMessage[];
  /** Of the whole turn, the history given to the model included. */
  grounds: GroundsCollector;
  /** When the request arrived, in milliseconds of the clock. */
  startedAt: number;
  /** The turn has a proposal that is no workflow start. */
  holdsValues?: boolean;
  /** The last call of the turn, whatever its row says (`MODEL_CALLS`): one step without tools. */
  lastStepOnly?: boolean;
}

const nothingUsed = () => ({ steps: 0, toolCalls: 0, tokens: 0, costMicroUsd: 0 });

class Call {
  private readonly run: ToolRun;
  /** What ended the run, for `busy` and `error`. */
  private error: unknown;
  /** Used since the last write; the calls in `run.waiting` are not in it. */
  private used = nothingUsed();
  private cutSteps: number;
  private declined = false;
  /** A step finished or was cut in this call. */
  private asked = false;
  private limit: LimitCode | null = null;
  /** The clock allows no further step. */
  private late = false;
  /** The turn has no further call; see the head of this file. */
  private readonly lastCall: boolean;

  constructor(
    private readonly ctx: TenantContext,
    private readonly of: CallInput,
    deps: TurnDeps,
  ) {
    const controller = new AbortController();
    this.cutSteps = of.row.cutSteps;
    this.lastCall = of.lastStepOnly === true || of.row.attempts >= MODEL_CALLS;
    this.run = {
      held: { lease: of.lease, row: of.row },
      clock: callClock(of.startedAt, deps.now),
      deps,
      signal: controller.signal,
      ended: null,
      end: (reason, error) => {
        if (this.run.ended) return;
        this.run.ended = reason;
        this.error = error;
        controller.abort();
      },
      waiting: [],
      shown: [],
      given: { calls: 0, bytes: 0 },
      grounds: of.grounds,
      holdsValues: of.holdsValues ?? false,
    };
  }

  // ---------- before a request ----------

  /** Whether the model may be sent a request of about `tokens` now; see the head of this file. */
  private async mayAsk(tokens: number): Promise<boolean> {
    const { run } = this;
    if (run.ended) return false;
    try {
      if (this.used.steps > 0) await this.write();
      else run.held = { ...run.held, row: await ownTurn(this.ctx.db, run.held.lease) };
      const { mode, featuresOn } = await run.deps.state();
      if (mode === 'off' || !featuresOn) run.end('off');
    } catch (error) {
      run.end(reasonOf(error), error);
    }
    if (run.signal.aborted) return false;
    const { row } = run.held;
    this.limit =
      overLimit(row) ?? (row.tokens + tokens > TURN_LIMITS.tokens ? 'limit_tokens' : null);
    if (this.limit) run.end('limit');
    else this.late = !run.clock.mayStart();
    return !this.limit && !this.late;
  }

  /** Stores what the finished step left, in one write. */
  private async write(): Promise<void> {
    const { run, ctx } = this;
    const { lease } = run.held;
    const left = this.last();
    const row = await commitTurn(ctx.db, ctx.actor, 'calls', lease.turnId, (tx) =>
      addCalls(tx, lease, left.calls, left),
    );
    if (row) run.held = { lease, row };
    run.waiting = [];
    run.shown = [];
    this.used = nothingUsed();
  }

  /** What no write has stored yet. */
  private last(unused = false): LastWrite {
    const { run, used } = this;
    return {
      calls: run.waiting.map(({ call }) => call),
      counters: { ...used, toolCalls: used.toolCalls + countedCalls(run) },
      grounds: run.grounds.result(),
      parts: [...run.shown],
      cutSteps: this.cutSteps,
      declined: this.declined,
      unused,
    };
  }

  // ---------- the run ----------

  private count(turn: Pick<ModelTurn, 'tokens' | 'usage' | 'model'>): void {
    this.asked = true;
    this.used.tokens += turn.tokens;
    this.used.costMicroUsd += microUsdOf(turn.model, turn.usage);
    countModelUsage(this.ctx.usage, 'assistant', turn);
  }

  /** Counts a finished step; `answered` is how many of its calls our wrapper answered. */
  private countStep(turn: ModelTurn, answered: number): void {
    this.count(turn);
    this.used.steps += 1;
    // A declined step is no progress: slow, declined, slow is slow twice.
    if (turn.stop !== 'refusal') this.cutSteps = 0;
    // A call of a tool that is not there, or whose input is no JSON, was answered by the SDK. In a
    // step that was cut at its output limit, or after the end of the run, no call is answered.
    const ran = turn.stop === 'tool_use' || turn.stop === 'end';
    if (!ran || this.run.ended) return;
    const { row } = this.run.held;
    const room = TURN_LIMITS.toolCalls - row.toolCalls - countedCalls(this.run);
    this.used.toolCalls += Math.max(0, Math.min(room, turn.toolCalls.length - answered));
  }

  /**
   * The tokens of a step without an end, by estimate: no provider said what it cost. The limits of the
   * turn need the estimate; `ai_turns_unmetered` says how many of the figures are one.
   */
  private countCut({ system, messages }: StepPrompt, model: string): void {
    const tokens = quarter(system.length + JSON.stringify(messages).length);
    const usage = { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 };
    this.count({ tokens, usage, model });
    this.ctx.usage?.add(AI_TURNS_UNMETERED, 1);
  }

  /** The whole call. */
  async work(): Promise<CallOutcome> {
    if (this.of.row.attempts > MODEL_CALLS) return this.stopped('slow');
    try {
      // Once the first model has declined, the turn stays with the fallback model to its end.
      return await this.ask(this.of.row.code === 'declined' ? 'fallback' : 'primary');
    } catch (error) {
      // The lease was given back.
      if (error instanceof ModelUnavailableError) throw error;
      return this.failed('internal', error);
    }
  }

  /** One run of the model, from the messages of the call to its outcome. */
  private async ask(attempt: Attempt): Promise<CallOutcome> {
    const { ctx, of, run } = this;
    const route = routeOf(ctx.features);
    if (attempt === 'fallback' && !fallbackModel(route)) return this.answer('declined', '', '');
    const system = assistantSystem(ctx);
    const tools = assistantTools(ctx, run);
    if (!(await this.mayAsk(quarter(requestBytes(system, of.messages, tools))))) {
      return this.over('', '');
    }
    // What the step under way was given, and what the model was given before it.
    let stepMs = run.clock.stepTimeoutMs();
    let before = { ...run.given };
    let next = 0;
    let model = '';
    const cut: StepPrompt[] = [];
    let result: ModelStepsResult;
    try {
      result = await runModelSteps({
        task: 'assistant',
        route,
        attempt,
        system,
        messages: of.messages,
        tools,
        maxSteps: this.lastCall ? 1 : TURN_LIMITS.steps - run.held.row.steps,
        lastStepNote: ASSISTANT_LAST_STEP,
        stepTimeoutMs: stepMs,
        timeoutMs: run.clock.leftMs(),
        abortSignal: run.signal,
        toolCallConcurrency: 1,
        // The next call is the retry: the SDK's own could ask after a stop (P12).
        maxRetries: 0,
        onRefusal: 'return',
        onStep: (turn) => {
          this.countStep(turn, run.given.calls - before.calls);
          model = turn.model;
          // What the model wrote is counted by the provider, its thinking included.
          next = turn.tokens + quarter(run.given.bytes - before.bytes);
        },
        // Called for every error; whether the step cost anything is known only from the error.
        onCutStep: (prompt) => cut.push(prompt),
        stopWhen: async () => {
          const go = await this.mayAsk(next);
          stepMs = run.clock.stepTimeoutMs();
          before = { ...run.given };
          return !go;
        },
      });
    } catch (error) {
      const [prompt] = cut;
      // The steps before it are counted already, so the usage a `ModelUnavailableError` carries is.
      if (prompt && !costNothing(error)) this.countCut(prompt, model);
      return this.thrown(error, prompt ? stepMs : 0);
    }
    return this.returned(result, attempt);
  }

  // ---------- after the run ----------

  /** The run came to its end, or was stopped between two steps. */
  private async returned(result: ModelStepsResult, attempt: Attempt): Promise<CallOutcome> {
    const { text, modelId, stop } = result;
    if (this.run.ended || this.late) return this.over(text, modelId);
    if (stop === 'refusal') return this.refused(result, attempt);
    if (this.lastCall && !text) return this.stopped('slow');
    if (stop === 'max_tokens') {
      return text ? this.answer('step_limit', text, modelId) : this.stopped('limit_tokens');
    }
    // Tool calls that the SDK did not go on from: the time ended inside a tool.
    if (stop === 'tool_use') return this.giveBack('time');
    return this.answer('done', text, modelId);
  }

  /** The model declined: the fallback model is asked, now only when the turn has done nothing yet. */
  private async refused(result: ModelStepsResult, attempt: Attempt): Promise<CallOutcome> {
    const { held, waiting, clock } = this.run;
    if (attempt === 'fallback' || !fallbackModel(routeOf(this.ctx.features))) {
      return this.answer('declined', result.text, result.modelId);
    }
    this.declined = true;
    const empty = held.row.calls.length === 0 && waiting.length === 0;
    const again = empty && !this.lastCall && clock.mayStart();
    return again ? this.ask('fallback') : this.giveBack('declined');
  }

  /** The run threw; `stepMs` is the time of the step it cut, 0 when none was under way. */
  private async thrown(error: unknown, stepMs: number): Promise<CallOutcome> {
    if (this.run.ended) return this.over('', '');
    if (isTimeout(error)) {
      if (stepMs < SLOW_STEP_MS) return this.giveBack('time');
      this.cutSteps += 1;
      return this.cutSteps > 1 ? this.stopped('slow') : this.giveBack('slow');
    }
    // A tool call in the step that may not call one.
    if (ToolChoiceViolationError.isInstance(error)) {
      return this.stopped(this.lastCall ? 'slow' : 'limit_steps');
    }
    if (error instanceof ModelUnavailableError && error.reason === 'route') {
      return this.failed('ai_route');
    }
    const api = apiErrorOf(error);
    if (OVERLOADED.has(statusOf(error))) return this.giveBack('busy', RETRY_MOST_MS);
    if (requestRefusal(api) !== null) return this.failed('ai_request', error);
    if (error instanceof ModelUnavailableError || api) {
      const outcome = await this.giveBack('busy');
      if (outcome.kind !== 'working') return outcome;
      // The SDK gives a connection that failed as its own error, whose text may quote the request.
      throw error instanceof ModelUnavailableError
        ? error
        : new ModelUnavailableError('provider', 'model: the connection to the provider failed');
    }
    return this.failed('internal', error);
  }

  /** The outcome of a run that one of our own reasons ended, or the clock. */
  private async over(text: string, model: string): Promise<CallOutcome> {
    const { ended } = this.run;
    switch (ended) {
      case 'lost':
      case 'cancelled':
        return { kind: ended };
      case 'off':
        return this.stopped('assistant_off');
      case 'calls_full':
        return this.stopped(ended);
      case 'limit': {
        const code = this.limit ?? 'limit_calls';
        return text ? this.answer('step_limit', text, model, code) : this.stopped(code);
      }
      case 'busy':
        return this.giveBack('busy', retryAfterMs(this.error));
      case 'error':
        return this.failed('internal', this.error);
      default:
        return this.giveBack('time');
    }
  }

  private answer(
    stopped: 'done' | 'step_limit' | 'declined',
    text: string,
    model: string,
    code?: string,
  ): CallOutcome {
    return { kind: 'answer', text, stopped, model, ...(code ? { code } : {}), last: this.last() };
  }

  private stopped(code: string): CallOutcome {
    return { kind: 'stopped', code, last: this.last() };
  }

  /** An `error` is reported, once. */
  private failed(code: string, error?: unknown): CallOutcome {
    if (error !== undefined) reportRunError(this.ctx, error);
    return { kind: 'failed', code, last: this.last() };
  }

  /**
   * Gives the lease back with what is left to write; the turn stays `working`. The last call of a
   * turn ends it instead, with the lease still held, unless the call does not count.
   */
  private async giveBack(
    why: Extract<CallOutcome, { kind: 'working' }>['why'],
    waitMs?: number,
  ): Promise<CallOutcome> {
    const { ctx, run } = this;
    const unused = why === 'busy' && !this.asked;
    if (this.lastCall && !unused) return this.stopped('slow');
    const last = this.last(unused);
    const working = { kind: 'working' as const, why };
    for (let tries = 1; ; tries += 1) {
      try {
        await releaseTurn(ctx.db, ctx.actor, run.held.lease, last);
        return waitMs === undefined ? working : { ...working, retryAfterMs: waitMs };
      } catch (error) {
        const reason = reasonOf(error);
        if (reason === 'lost' || reason === 'cancelled') return { kind: reason };
        // Nothing was written and the lease is still held.
        if (reason === 'calls_full') return this.stopped(reason);
        if (reason !== 'busy') return this.failed('internal', error);
        // The lease then ends by its own time, and the next call finds the turn as last written.
        if (tries > 1 || run.clock.leftMs() === 0) {
          return { ...working, retryAfterMs: RETRY_MOST_MS };
        }
      }
    }
  }
}

/**
 * Works on a turn whose lease the caller holds until there is an answer, a reason to stop, or no time
 * for a further step. Throws only `ModelUnavailableError` (`provider`), with the lease given back.
 */
export function runCall(ctx: TenantContext, of: CallInput, deps: TurnDeps): Promise<CallOutcome> {
  return new Call(ctx, of, deps).work();
}
