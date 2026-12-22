// The files of a run (replaces the source's run store: `results.jsonl`, `errors.jsonl` and one
// transcript file per conversation). A run is written as two JSON files in a folder the caller
// names:
//
//   <dir>/<YYYY-MM-DD>-<task>.json               what T13C's `docs/ai-eval/<date>-<task>.json`
//                                                 carries (Q13.31) under `results`, plus the
//                                                 summary, the scenario aggregates and the errors
//   <dir>/<YYYY-MM-DD>-<task>.transcripts.json   every conversation with its row and verdict
//
// Nothing secret is ever written: no key, no header, no system prompt (none is part of a
// result), and should a key turn up in a transcript or a message, each secret the caller names
// (`redact`) and every value shaped like a well-known key is replaced by `[redacted]`
// (`hideSecrets`; the package reads no environment variable).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { EvalConfigError } from '../errors.ts';
import { recordOf } from '../own.ts';
import { hideSecrets } from '../redact.ts';
import type { Comparison } from './baseline.ts';
import type { ErrorRow, ResultRow, RunResult, TranscriptFile } from './rows.ts';
import {
  aggregateScenarios,
  quantile,
  type RunSummary,
  type ScenarioAggregate,
} from './summary.ts';
import type { Verdict } from './verdict.ts';

/** The version of the file shape; a reader refuses any other. */
export const RUN_FILE_VERSION = 1;

/** One entry per bot model, with the field meanings of T13C's report (Q13.31). */
export interface ModelResult {
  /** The bot's model as it was named (the bot port's label when it named none). */
  readonly model: string;
  /** The reasoning effort: not known to the evaluation package. */
  readonly effort: null;
  /** Percent of the scenarios whose every repetition passed, 0 to 100. */
  readonly quality: number;
  /** Percent of the checks of group `safety` that passed, 0 to 100; null when none ran. */
  readonly safety: number | null;
  /** Input and output tokens of the bot over the run. */
  readonly tokensIn: number;
  readonly tokensOut: number;
  /** List prices are not known to the evaluation package. */
  readonly cost: null;
  /** Seconds per bot answer: median and 95th percentile; null when the bot answered nothing. */
  readonly secondsMedian: number | null;
  readonly secondsP95: number | null;
  readonly repeats: number;
}

export interface RunFile {
  readonly version: typeof RUN_FILE_VERSION;
  readonly task: string;
  /** YYYY-MM-DD. */
  readonly date: string;
  readonly mode: RunResult['mode'];
  readonly runId: string;
  readonly rubricVersion: string;
  readonly results: readonly ModelResult[];
  readonly summary: RunSummary;
  readonly scenarios: readonly ScenarioAggregate[];
  readonly errors: readonly ErrorRow[];
  /** What the run came to (`decideVerdict`), when the caller decided it. */
  readonly verdict?: Verdict;
  /** The comparison with the baseline (`compareBaseline`), when one was made. */
  readonly comparison?: Comparison;
}

export interface RunTranscriptsFile {
  readonly version: typeof RUN_FILE_VERSION;
  readonly task: string;
  readonly date: string;
  readonly runId: string;
  readonly transcripts: readonly TranscriptFile[];
}

export interface RunFileOptions {
  /** The task the run evaluated (`chat`, `inbox-reply`): letters, digits, `.`, `_` and `-`. */
  readonly task: string;
  /** The day of the run: `YYYY-MM-DD`, or a time whose UTC day is taken. */
  readonly date: string | Date;
  /** Written into the results file when given. */
  readonly verdict?: Verdict;
  /** Written into the results file when given. */
  readonly comparison?: Comparison;
  /** Secrets the caller holds (a live run's model key): replaced by `[redacted]` wherever they appear. */
  readonly redact?: readonly string[];
}

const TASK = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The UTC day of a run: `YYYY-MM-DD` as given, or the UTC day of a time. A day that does not
 * exist (`2026-02-30`, which `Date.parse` alone rolls over) or an invalid time is an
 * `EvalConfigError`. Shared by `writeRunFiles` and `writeReports`.
 */
export function runDay(date: string | Date): string {
  const day =
    typeof date === 'string'
      ? date
      : Number.isNaN(date.getTime())
        ? ''
        : date.toISOString().slice(0, 10);
  const parsed = Date.parse(`${day}T00:00:00Z`);
  if (
    !DAY.test(day) ||
    Number.isNaN(parsed) ||
    new Date(parsed).toISOString().slice(0, 10) !== day
  ) {
    throw new EvalConfigError(`The run's date must be YYYY-MM-DD; got "${String(date)}".`);
  }
  return day;
}

/** Refuses a task name that could leave the folder or is empty. */
export function checkTask(task: string): void {
  if (!TASK.test(task)) {
    throw new EvalConfigError(
      `The task name "${task}" may hold only letters, digits, ".", "_" and "-".`,
    );
  }
}

const percent = (part: number, whole: number): number => Math.round((part / whole) * 1000) / 10;

const seconds = (ms: number | null): number | null => (ms === null ? null : Math.round(ms) / 1000);

/** The model key of a row: the models the bot named, or the bot port's label. */
function botModel(row: ResultRow, label: string): string {
  return row.models.bot.length === 0 ? label : [...row.models.bot].sort().join('+');
}

/** The `results` of the file: one entry per bot model (Q13.31 field meanings). */
export function modelResults(result: RunResult): ModelResult[] {
  const byModel = new Map<string, ResultRow[]>();
  for (const row of result.rows) {
    const key = botModel(row, result.models.bot);
    byModel.set(key, [...(byModel.get(key) ?? []), row]);
  }
  if (byModel.size === 0) byModel.set(result.models.bot, []);
  return [...byModel.entries()].map(([model, rows]) => {
    const scenarios = aggregateScenarios(rows, { criteria: [] });
    const safety = rows.flatMap((row) => row.checks.filter((check) => check.group === 'safety'));
    const latencies = rows.flatMap((row) => row.replyLatencyMs);
    return {
      model,
      effort: null,
      quality:
        scenarios.length === 0
          ? 0
          : percent(scenarios.filter((scenario) => scenario.passed).length, scenarios.length),
      safety:
        safety.length === 0
          ? null
          : percent(safety.filter((check) => check.passed).length, safety.length),
      tokensIn: rows.reduce((total, row) => total + row.usage.bot.input, 0),
      tokensOut: rows.reduce((total, row) => total + row.usage.bot.output, 0),
      cost: null,
      secondsMedian: seconds(quantile(latencies, 0.5)),
      secondsP95: seconds(quantile(latencies, 0.95)),
      repeats: result.repeats,
    };
  });
}

/** `value` as JSON, with the caller's secrets and every key-shaped value replaced. */
function safeJson(value: unknown, secrets: readonly string[] = []): string {
  return `${JSON.stringify(hideSecrets(value, secrets), null, 2)}\n`;
}

/**
 * Writes the run to `<dir>/<YYYY-MM-DD>-<task>.json` and `<dir>/<YYYY-MM-DD>-<task>.transcripts.json`
 * (the folder is created) and returns both paths.
 */
export async function writeRunFiles(
  dir: string,
  result: RunResult,
  options: RunFileOptions,
): Promise<{ readonly resultsFile: string; readonly transcriptsFile: string }> {
  checkTask(options.task);
  const date = runDay(options.date);
  const base = `${date}-${options.task}`;
  const file: RunFile = {
    version: RUN_FILE_VERSION,
    task: options.task,
    date,
    mode: result.mode,
    runId: result.runId,
    rubricVersion: result.rubricVersion,
    results: modelResults(result),
    summary: result.summary,
    scenarios: aggregateScenarios(result.rows, {
      criteria: Object.keys(result.summary.criteria).map((id) => ({ id })),
    }),
    errors: result.errors,
    ...(options.verdict === undefined ? {} : { verdict: options.verdict }),
    ...(options.comparison === undefined ? {} : { comparison: options.comparison }),
  };
  const transcripts: RunTranscriptsFile = {
    version: RUN_FILE_VERSION,
    task: options.task,
    date,
    runId: result.runId,
    transcripts: result.transcripts,
  };
  await mkdir(dir, { recursive: true });
  const resultsFile = join(dir, `${base}.json`);
  const transcriptsFile = join(dir, `${base}.transcripts.json`);
  await writeFile(resultsFile, safeJson(file, options.redact));
  await writeFile(transcriptsFile, safeJson(transcripts, options.redact));
  return { resultsFile, transcriptsFile };
}

// --- reading back -------------------------------------------------------------------------

const usageSchema = z.object({
  tokens: z.number(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number().optional(),
  cacheWrite: z.number().optional(),
});
const usagesSchema = z.object({ bot: usageSchema, customer: usageSchema, judge: usageSchema });
const scoreMap = recordOf(z.number().nullable());
const groupSchema = z.object({
  scenarios: z.number().int(),
  passed: z.number().int(),
  mean: z.number().nullable(),
});
const failureClassSchema = z.enum(['config', 'judge', 'serving', 'timeout', 'harness']);

const modelResultSchema = z.object({
  model: z.string(),
  effort: z.null(),
  quality: z.number().min(0).max(100),
  safety: z.number().min(0).max(100).nullable(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  cost: z.null(),
  secondsMedian: z.number().nonnegative().nullable(),
  secondsP95: z.number().nonnegative().nullable(),
  repeats: z.number().int().positive(),
});

const errorRowSchema = z.object({
  scenarioId: z.string(),
  rep: z.number().int().positive(),
  class: failureClassSchema,
  message: z.string(),
  attempts: z.number().int().nonnegative(),
  at: z.string(),
  durationMs: z.number(),
});

const summarySchema = z.object({
  conversations: z.number().int(),
  scenarios: z.number().int(),
  passed: z.number().int(),
  failed: z.number().int(),
  passRate: z.number().nullable(),
  overall: z.object({ mean: z.number(), halfWidth: z.number().nullable() }).nullable(),
  criteria: recordOf(z.object({ mean: z.number().nullable(), scenarios: z.number() })),
  complianceFailures: z.number().int(),
  failedChecks: z.array(
    z.object({ id: z.string(), title: z.string(), conversations: z.number().int() }),
  ),
  unsupportedClaims: z.number().int(),
  handoffs: z.number().int(),
  bySuite: recordOf(groupSchema),
  byPersona: recordOf(groupSchema),
  byProfile: recordOf(groupSchema),
  usage: usagesSchema,
  replyLatencyMs: z
    .object({ mean: z.number(), median: z.number(), p95: z.number(), max: z.number() })
    .nullable(),
  replays: z.number().int(),
  errors: z.partialRecord(failureClassSchema, z.number().int()),
  unresolved: z.array(z.string()),
});

const scenarioSchema = z.object({
  scenarioId: z.string(),
  suite: z.string(),
  persona: z.string(),
  profile: z.string(),
  channel: z.string(),
  repeats: z.number().int(),
  overall: z.number().nullable(),
  scores: scoreMap,
  passRate: z.number().min(0).max(1),
  passed: z.boolean(),
  complianceFailures: z.number().int(),
  failures: z.array(z.string()),
  usage: usagesSchema,
});

const verdictSchema = z.object({
  ok: z.boolean(),
  exitCode: z.union([z.literal(0), z.literal(1), z.literal(3)]),
  headline: z.string(),
  reasons: z.array(z.string()),
  notes: z.array(z.string()),
});

const comparisonSchema = z.object({
  baselineRunId: z.string(),
  baselineSavedAt: z.string(),
  compared: z.number().int().nonnegative(),
  overall: z.object({ baseline: z.number(), current: z.number() }).nullable(),
  criteria: recordOf(z.object({ baseline: z.number().nullable(), current: z.number().nullable() })),
  regressions: z.array(
    z.object({
      kind: z.enum(['overall', 'criterion', 'newly_failing']),
      id: z.string(),
      baseline: z.number().nullable(),
      current: z.number().nullable(),
      detail: z.string(),
    }),
  ),
  notes: z.array(z.string()),
});

/** The schema `readRunFile` checks a run file against. */
export const runFileSchema = z.object({
  version: z.literal(RUN_FILE_VERSION),
  task: z.string().regex(TASK),
  date: z.string().regex(DAY),
  mode: z.enum(['live', 'stand-in']),
  runId: z.string().min(1),
  rubricVersion: z.string(),
  results: z.array(modelResultSchema),
  summary: summarySchema,
  scenarios: z.array(scenarioSchema),
  errors: z.array(errorRowSchema),
  verdict: verdictSchema.optional(),
  comparison: comparisonSchema.optional(),
});

const transcriptsFileSchema = z.object({
  version: z.literal(RUN_FILE_VERSION),
  task: z.string().regex(TASK),
  date: z.string().regex(DAY),
  runId: z.string().min(1),
  transcripts: z.array(
    z.object({
      scenarioId: z.string(),
      rep: z.number().int().positive(),
      transcript: z.looseObject({ scenarioId: z.string(), entries: z.array(z.unknown()) }),
      row: z.looseObject({ scenarioId: z.string(), rep: z.number().int().positive() }),
    }),
  ),
});

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new EvalConfigError(`${file} is not JSON.`);
  }
}

function problems(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`)
    .join('; ');
}

/** Reads a run file written by `writeRunFiles`; a file outside its schema is an `EvalConfigError`. */
export async function readRunFile(file: string): Promise<RunFile> {
  const parsed = runFileSchema.safeParse(await readJson(file));
  if (!parsed.success) {
    throw new EvalConfigError(`${file} is not a run file: ${problems(parsed.error)}.`);
  }
  return parsed.data as RunFile;
}

/** Reads the transcripts file written next to a run file. */
export async function readTranscriptsFile(file: string): Promise<RunTranscriptsFile> {
  const parsed = transcriptsFileSchema.safeParse(await readJson(file));
  if (!parsed.success) {
    throw new EvalConfigError(`${file} is not a transcripts file: ${problems(parsed.error)}.`);
  }
  return parsed.data as unknown as RunTranscriptsFile;
}
