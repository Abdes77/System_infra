// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/runner.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free and storeless: the sandbox engine became the `BotPort`, the model
// clients the two `ModelPort`s (customer, judge); the run store, resuming and the turn-row counts
// are gone (the caller gets a `RunResult` and writes it with `writeRunFiles`); the source's
// `withRetries` around model calls is not ported (retries of single model calls and their backoff
// come from the AI SDK inside `askModel`). What stays is the pool of conversations, the
// per-conversation ceiling (`AbortSignal.timeout`, combined with the caller's signal), the error
// rows that never count as a score, and the stop after a configuration error. New: a conversation
// that failed with class `serving` or `judge` is played again from the start (a conversation
// replay, Q37.105), at once and without waiting of its own.
import {
  EvalAbortError,
  EvalConfigError,
  type FailureClass,
  failureClass,
  failureMessage,
} from '../errors.ts';
import { GENERIC_CHECKS, runChecks } from '../grade/checks.ts';
import { judge as judgeConversation } from '../grade/judge.ts';
import { gradeConversation } from '../grade/score.ts';
import type {
  CheckDefinition,
  CheckResult,
  JudgeResult,
  Rubric,
  ScenarioGrade,
} from '../grade/types.ts';
import type { BotPort, Clock, ModelPort } from '../ports.ts';
import { runConversation } from '../simulate/conversation.ts';
import { type ChannelStyle, createCustomerSimulator } from '../simulate/customer.ts';
import { botEntries, customerEntries, type Transcript } from '../simulate/transcript.ts';
import type { RunMode, Scenario } from '../types.ts';
import type { ErrorRow, ResultRow, RunResult, TranscriptFile } from './rows.ts';
import { summarizeRun } from './summary.ts';

/** The wall-clock ceiling of one conversation with its judging, by default. */
export const DEFAULT_CONVERSATION_CEILING_MS = 120_000;

/** Failure classes after which the conversation is played again from the start. */
export const REPLAYED_CLASSES: readonly FailureClass[] = ['serving', 'judge'];

/** Labels of ports that answer without a model start with this. */
const STAND_IN_PREFIX = 'stand-in';

export type ProgressEvent =
  | {
      readonly kind: 'result';
      readonly row: ResultRow;
      readonly done: number;
      readonly total: number;
    }
  | {
      /** The conversation failed and is played again from the start. */
      readonly kind: 'replay';
      readonly scenarioId: string;
      readonly rep: number;
      /** The attempt that failed, counted from 1. */
      readonly attempt: number;
      readonly class: FailureClass;
      readonly message: string;
    }
  | {
      readonly kind: 'error';
      readonly error: ErrorRow;
      readonly done: number;
      readonly total: number;
    };

export interface RunSuiteOptions {
  readonly scenarios: readonly Scenario[];
  /** The bot under evaluation. */
  readonly bot: BotPort;
  /** The model that plays the customer: `askModel` live, `standInCustomerModel()` otherwise. */
  readonly customer: ModelPort;
  /** The model that judges: `askModel` live, `standInJudgeModel()` otherwise. */
  readonly judge: ModelPort;
  readonly rubric: Rubric;
  /** The code checks. Default: `GENERIC_CHECKS`. */
  readonly checks?: readonly CheckDefinition[];
  readonly mode: RunMode;
  /** Times each scenario is played. Default 1. */
  readonly repeats?: number;
  /** Conversations in flight at once. Default 4. */
  readonly concurrency?: number;
  /** Wall-clock ceiling of one conversation with its judging, in milliseconds. Default 120 s. */
  readonly conversationCeilingMs?: number;
  /** Conversation replays after a `serving` or `judge` failure (not model-call retries). Default 1. */
  readonly retries?: number;
  /** Stamps the run and measures every turn; tests pass `fixedClock`. */
  readonly clock: Clock;
  /** Stops the whole run: conversations in flight end, the rest are not started. */
  readonly signal?: AbortSignal;
  /** Called as each conversation finishes or is played again, for a progress line. */
  readonly onProgress?: (event: ProgressEvent) => void;
  /** The run's id. Default: a random UUID (a live caller passes its own). */
  readonly runId?: string;
  /** Lowers every persona's own limit of customer turns, for quick runs. */
  readonly maxCustomerTurns?: number;
  /** How the simulated customer writes on the scenario's channel. */
  readonly customerStyle?: ChannelStyle;
}

function wholeAtLeast(name: string, value: number, min: number): number {
  if (!Number.isInteger(value) || value < min) {
    throw new EvalConfigError(`${name} must be a whole number of at least ${min}; got ${value}.`);
  }
  return value;
}

/** Settles as `work` does, or rejects with an `EvalAbortError` as soon as `signal` aborts. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal, message: () => string): Promise<T> {
  // The ceiling reclaims the slot; a call still in flight ends at its own deadline.
  work.catch(() => undefined);
  if (signal.aborted) return Promise.reject(new EvalAbortError(message()));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new EvalAbortError(message()));
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function toRow(input: {
  readonly scenario: Scenario;
  readonly rep: number;
  readonly transcript: Transcript;
  readonly verdict: JudgeResult;
  readonly checks: readonly CheckResult[];
  readonly grade: ScenarioGrade;
  readonly rubric: Rubric;
  readonly bot: BotPort;
  readonly replays: number;
  readonly durationMs: number;
}): ResultRow {
  const { scenario, transcript, verdict, rubric } = input;
  const bots = botEntries(transcript);
  const customers = customerEntries(transcript);
  const ids = rubric.criteria.map((criterion) => criterion.id);
  return {
    scenarioId: scenario.id,
    rep: input.rep,
    suite: scenario.suite.id,
    persona: scenario.persona.id,
    profile: scenario.profile.id,
    channel: scenario.channel,
    checks: input.checks,
    judge: {
      model: verdict.model,
      standIn: verdict.standIn,
      scores: Object.fromEntries(ids.map((id) => [id, verdict.criteria[id]?.score ?? null])),
      reasons: Object.fromEntries(ids.map((id) => [id, verdict.criteria[id]?.reason ?? ''])),
      rules: verdict.rules,
      violations: verdict.violations,
      claims: verdict.claims,
      discarded: verdict.discarded,
      summary: verdict.summary,
    },
    grade: input.grade,
    ended: transcript.ended,
    leaveReason: transcript.leaveReason,
    customerTurns: customers.length,
    botMessages: bots.reduce((total, entry) => total + entry.replies.length, 0),
    outcome: transcript.outcome,
    expectedOutcomes: scenario.expect.outcomes ?? null,
    facts: Object.keys(transcript.facts).filter((key) => {
      const value = transcript.facts[key];
      return value !== undefined && value !== null && value !== '';
    }),
    handedOff: transcript.handedOff,
    usage: { bot: transcript.usage.bot, customer: transcript.usage.customer, judge: verdict.usage },
    models: {
      bot: transcript.botModels.length > 0 ? transcript.botModels : [input.bot.label],
      customer: transcript.customerModels,
      judge: verdict.model,
    },
    replyLatencyMs: bots
      .filter((entry) => entry.replies.length > 0)
      .map((entry) => entry.latencyMs),
    replays: input.replays,
    durationMs: input.durationMs,
  };
}

/**
 * Plays every scenario `repeats` times with a pool of `concurrency` conversations, checks, judges
 * and grades each, and summarizes the run. A conversation that produced nothing to grade is an
 * `ErrorRow`, never a score. Rejects only on a setup mistake (`EvalConfigError`): a live run with
 * a stand-in port, or options out of range.
 */
export async function runSuite(options: RunSuiteOptions): Promise<RunResult> {
  const { scenarios, bot, customer, judge, rubric, mode, clock } = options;
  const repeats = wholeAtLeast('repeats', options.repeats ?? 1, 1);
  const concurrency = wholeAtLeast('concurrency', options.concurrency ?? 4, 1);
  const retries = wholeAtLeast('retries', options.retries ?? 1, 0);
  const ceilingMs = wholeAtLeast(
    'conversationCeilingMs',
    options.conversationCeilingMs ?? DEFAULT_CONVERSATION_CEILING_MS,
    1,
  );
  if (mode === 'live') {
    const standIns = [bot, customer, judge]
      .map((port) => port.label)
      .filter((label) => label.startsWith(STAND_IN_PREFIX));
    if (standIns.length > 0) {
      throw new EvalConfigError(
        `A live run cannot use a stand-in: ${standIns.join(', ')}. Bind askModel, or run in stand-in mode.`,
      );
    }
  }
  const checks = options.checks ?? GENERIC_CHECKS;
  const simulator = createCustomerSimulator({
    port: customer,
    ...(options.customerStyle === undefined ? {} : { style: options.customerStyle }),
  });
  const runId = options.runId ?? crypto.randomUUID();
  const startedAt = clock.now().toISOString();

  const tasks = scenarios.flatMap((scenario) =>
    Array.from({ length: repeats }, (_, index) => ({ scenario, rep: index + 1 })),
  );
  const rows: (ResultRow | undefined)[] = new Array(tasks.length);
  const transcripts: (TranscriptFile | undefined)[] = new Array(tasks.length);
  const errors: (ErrorRow | undefined)[] = new Array(tasks.length);
  let finished = 0;
  /** Set by the first configuration error: no later conversation could work. */
  let fatal: string | null = null;

  const runStopped = (): boolean => options.signal?.aborted === true;

  /** One attempt: the conversation, its checks, the judge and the grade, under one ceiling. */
  async function attempt(scenario: Scenario, rep: number) {
    const ceiling = AbortSignal.timeout(ceilingMs);
    const stop =
      options.signal === undefined ? ceiling : AbortSignal.any([ceiling, options.signal]);
    const work = (async () => {
      const transcript = await runConversation({
        scenario,
        bot,
        customer: simulator,
        clock,
        signal: stop,
        rep,
        ...(options.maxCustomerTurns === undefined
          ? {}
          : { maxCustomerTurns: options.maxCustomerTurns }),
      });
      const results = runChecks(scenario, transcript, checks);
      const verdict = await judgeConversation({
        port: judge,
        rubric,
        scenario,
        transcript,
        checks: results,
        signal: stop,
      });
      const grade = gradeConversation({ mode, checks: results, judge: verdict, rubric });
      return { transcript, results, verdict, grade };
    })();
    const stopped = () =>
      runStopped()
        ? `The run was stopped while ${scenario.id} (repetition ${rep}) was played.`
        : `The conversation ${scenario.id} (repetition ${rep}) ran into its ceiling of ${ceilingMs} ms.`;
    return untilAborted(work, stop, stopped);
  }

  function fail(index: number, error: ErrorRow): void {
    errors[index] = error;
    finished += 1;
    options.onProgress?.({ kind: 'error', error, done: finished, total: tasks.length });
  }

  async function play(index: number): Promise<void> {
    const task = tasks[index];
    if (task === undefined) return;
    const { scenario, rep } = task;
    const started = clock.now();
    const notStarted = (kind: FailureClass, message: string) =>
      fail(index, {
        scenarioId: scenario.id,
        rep,
        class: kind,
        message,
        attempts: 0,
        at: started.toISOString(),
        durationMs: 0,
      });
    if (fatal !== null) {
      notStarted(
        'config',
        `Not played: an earlier conversation failed with a configuration error. ${fatal}`,
      );
      return;
    }
    if (runStopped()) {
      notStarted('timeout', 'Not played: the run was stopped before this conversation started.');
      return;
    }
    for (let played = 1; ; played += 1) {
      try {
        const { transcript, results, verdict, grade } = await attempt(scenario, rep);
        const row = toRow({
          scenario,
          rep,
          transcript,
          verdict,
          checks: results,
          grade,
          rubric,
          bot,
          replays: played - 1,
          durationMs: clock.now().getTime() - started.getTime(),
        });
        rows[index] = row;
        transcripts[index] = { scenarioId: scenario.id, rep, transcript, row };
        finished += 1;
        options.onProgress?.({ kind: 'result', row, done: finished, total: tasks.length });
        return;
      } catch (error) {
        const kind = failureClass(error);
        const message = failureMessage(error);
        if (REPLAYED_CLASSES.includes(kind) && played <= retries && !runStopped()) {
          options.onProgress?.({
            kind: 'replay',
            scenarioId: scenario.id,
            rep,
            attempt: played,
            class: kind,
            message,
          });
          continue;
        }
        if (kind === 'config') fatal ??= message;
        const at = clock.now();
        fail(index, {
          scenarioId: scenario.id,
          rep,
          class: kind,
          message,
          attempts: played,
          at: at.toISOString(),
          durationMs: at.getTime() - started.getTime(),
        });
        return;
      }
    }
  }

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < tasks.length) {
      const index = next;
      next += 1;
      await play(index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));

  const doneRows = rows.filter((row): row is ResultRow => row !== undefined);
  const errorRows = errors.filter((row): row is ErrorRow => row !== undefined);
  const { summary } = summarizeRun({
    rows: doneRows,
    errors: errorRows,
    rubric,
    expected: tasks.map((task) => ({ scenarioId: task.scenario.id, rep: task.rep })),
  });
  return {
    runId,
    mode,
    startedAt,
    finishedAt: clock.now().toISOString(),
    rubricVersion: rubric.version,
    models: { bot: bot.label, customer: customer.label, judge: judge.label },
    repeats,
    rows: doneRows,
    errors: errorRows,
    transcripts: transcripts.filter((file): file is TranscriptFile => file !== undefined),
    summary,
  };
}
