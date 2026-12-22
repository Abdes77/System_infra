// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/baseline.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the scores are keyed by the criteria of the rubric passed in
// (`baselineSchema(rubric)`) instead of the fixed seven; `baselineFrom` takes a `RunResult`
// instead of the manifest and summary; the prompt version became the rubric version; the models
// are the three ports' labels; `compareWithBaseline` became `compareBaseline` (design part 37
// section 10) without the per-scenario drop (newly failing scenarios are kept).
//
// The saved baseline: the scores of one live run that later runs are compared with.
//
// A baseline is a statement about answer quality, so it can only come from a run in which a model
// judged the conversations. A stand-in run has no scores to save, and a file that claims otherwise
// is refused when it is read: a baseline recorded against stand-ins must never be mistaken for a
// measurement.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import type { CriterionId, Thresholds } from '../grade/types.ts';
import { own, recordOf } from '../own.ts';
import type { RunResult } from './rows.ts';
import { aggregateScenarios, type CriteriaOf, type ScenarioAggregate } from './summary.ts';

/** The version of the baseline file shape; a reader refuses any other. */
export const BASELINE_VERSION = 1;

/** What a baseline reads of a rubric: its criteria ids, and its version when it is known. */
export interface BaselineRubric extends CriteriaOf {
  readonly version?: string;
}

const score = z.number().min(1).max(5).nullable();

function scoresSchema(rubric: CriteriaOf) {
  return z.object(Object.fromEntries(rubric.criteria.map((criterion) => [criterion.id, score])));
}

/** The schema of a baseline file for `rubric`: one score per criterion, `mode: 'live'` only. */
export function baselineSchema(rubric: CriteriaOf) {
  const scores = scoresSchema(rubric);
  return z.object({
    version: z.literal(BASELINE_VERSION),
    /** Always `live`. The field exists so that anything else can be refused. */
    mode: z.literal('live'),
    /** ISO 8601, UTC. */
    savedAt: z.string(),
    runId: z.string().min(1),
    rubricVersion: z.string(),
    models: z.object({ bot: z.string(), customer: z.string(), judge: z.string() }),
    overall: z.number().min(1).max(5),
    criteria: scores,
    scenarios: recordOf(z.object({ overall: score, passed: z.boolean(), scores })),
  });
}

export interface BaselineScenario {
  readonly overall: number | null;
  readonly passed: boolean;
  readonly scores: Readonly<Record<CriterionId, number | null>>;
}

export interface Baseline {
  readonly version: typeof BASELINE_VERSION;
  readonly mode: 'live';
  readonly savedAt: string;
  readonly runId: string;
  readonly rubricVersion: string;
  readonly models: { readonly bot: string; readonly customer: string; readonly judge: string };
  readonly overall: number;
  readonly criteria: Readonly<Record<CriterionId, number | null>>;
  readonly scenarios: Readonly<Record<string, BaselineScenario>>;
}

export class BaselineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BaselineError';
  }
}

/** A baseline from a finished run. Refuses anything that is not a complete live run. */
export function baselineFrom(input: {
  readonly result: RunResult;
  readonly rubric: CriteriaOf;
  readonly now: Date;
}): Baseline {
  const { result, rubric } = input;
  if (result.mode !== 'live') {
    throw new BaselineError(
      'A baseline can only be saved from a live run. This run used stand-ins, so it has no scores: it says nothing about answer quality.',
    );
  }
  const { summary } = result;
  if (summary.unresolved.length > 0) {
    throw new BaselineError(
      `The run is incomplete: ${summary.unresolved.length} conversations have no result. Run it again before saving a baseline.`,
    );
  }
  if (summary.overall === null) {
    throw new BaselineError('The run has no scores to save.');
  }
  const scenarios = aggregateScenarios(result.rows, rubric);
  return {
    version: BASELINE_VERSION,
    mode: 'live',
    savedAt: input.now.toISOString(),
    runId: result.runId,
    rubricVersion: result.rubricVersion,
    models: { ...result.models },
    overall: summary.overall.mean,
    criteria: Object.fromEntries(
      rubric.criteria.map((criterion) => [
        criterion.id,
        own(summary.criteria, criterion.id)?.mean ?? null,
      ]),
    ),
    scenarios: Object.fromEntries(
      scenarios.map((scenario) => [
        scenario.scenarioId,
        { overall: scenario.overall, passed: scenario.passed, scores: scenario.scores },
      ]),
    ),
  };
}

function problems(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`)
    .join('; ');
}

/** Writes `baseline` to `file` (the folder is created) after checking it against its schema. */
export async function saveBaseline(
  file: string,
  baseline: Baseline,
  rubric: CriteriaOf,
): Promise<void> {
  const parsed = baselineSchema(rubric).safeParse(baseline);
  if (!parsed.success) {
    throw new BaselineError(`The baseline does not fit the rubric: ${problems(parsed.error)}.`);
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(parsed.data, null, 2)}\n`);
}

/**
 * The baseline in `file` for `rubric`, or null when there is no such file. A file that is not a
 * live baseline of this shape is a `BaselineError`.
 */
export async function loadBaseline(file: string, rubric: CriteriaOf): Promise<Baseline | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    throw new BaselineError(`${file} is not valid JSON.`);
  }
  if ((raw as { mode?: unknown } | null)?.mode !== 'live') {
    throw new BaselineError(
      `${file} was not recorded from a live run (its mode is not "live"). It cannot be used as a baseline.`,
    );
  }
  const parsed = baselineSchema(rubric).safeParse(raw);
  if (!parsed.success) {
    throw new BaselineError(
      `${file} is not a baseline this version understands: ${problems(parsed.error)}.`,
    );
  }
  return parsed.data as Baseline;
}

export interface Regression {
  readonly kind: 'overall' | 'criterion' | 'newly_failing';
  readonly id: string;
  readonly baseline: number | null;
  readonly current: number | null;
  readonly detail: string;
}

export interface Comparison {
  readonly baselineRunId: string;
  readonly baselineSavedAt: string;
  /** Scenarios present in both. Means are compared over these only. */
  readonly compared: number;
  readonly overall: { readonly baseline: number; readonly current: number } | null;
  readonly criteria: Readonly<
    Record<CriterionId, { readonly baseline: number | null; readonly current: number | null }>
  >;
  readonly regressions: readonly Regression[];
  /** Things that make the two runs less comparable (another judge, another rubric). */
  readonly notes: readonly string[];
}

export type ComparedScenario = Pick<
  ScenarioAggregate,
  'scenarioId' | 'overall' | 'passed' | 'scores'
>;

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((total, value) => total + value, 0) / values.length;
const present = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined;
const fmt = (value: number | null): string => (value === null ? 'n/a' : value.toFixed(2));
/** The drop from `was` to `now`, rounded so that float noise never crosses a tolerance. */
const drop = (was: number, now: number): number => Math.round((was - now) * 1e6) / 1e6;

/**
 * Compares a run's scenarios with the baseline, over the scenarios both have. A drop of the mean
 * overall score beyond `maxOverallDrop`, or of one criterion's mean beyond `maxCriterionDrop`, is
 * a regression; so is a scenario that passed in the baseline and fails now.
 */
export function compareBaseline(input: {
  readonly baseline: Baseline;
  readonly scenarios: readonly ComparedScenario[];
  readonly rubric: BaselineRubric;
  readonly thresholds: Pick<Thresholds, 'maxOverallDrop' | 'maxCriterionDrop'>;
  /** The labels of this run's ports, for the notes; not compared when absent. */
  readonly models?: { readonly bot: string; readonly customer: string; readonly judge: string };
}): Comparison {
  const { baseline, scenarios, rubric, thresholds } = input;
  // Own keys only: a scenario id such as `constructor` or `toString` must not find a property of
  // the object prototype and count as a scenario of the baseline.
  const savedOf = (scenarioId: string): BaselineScenario | undefined =>
    own(baseline.scenarios, scenarioId);
  const common = scenarios.filter((scenario) => savedOf(scenario.scenarioId) !== undefined);
  const regressions: Regression[] = [];

  // Means are taken over the same scenarios on both sides: a scenario scored in only one of the
  // two runs would move one mean and not the other.
  const pairs = (
    pick: (scores: {
      readonly overall: number | null;
      readonly scores: Readonly<Record<CriterionId, number | null>>;
    }) => number | null | undefined,
  ) => {
    const was: number[] = [];
    const now: number[] = [];
    for (const scenario of common) {
      const saved = savedOf(scenario.scenarioId);
      const before = saved === undefined ? null : pick(saved);
      const after = pick(scenario);
      if (present(before) && present(after)) {
        was.push(before);
        now.push(after);
      }
    }
    return { was: mean(was), now: mean(now) };
  };

  const { was: baselineOverall, now: currentOverall } = pairs((item) => item.overall);
  if (
    baselineOverall !== null &&
    currentOverall !== null &&
    drop(baselineOverall, currentOverall) > thresholds.maxOverallDrop
  ) {
    regressions.push({
      kind: 'overall',
      id: 'overall',
      baseline: baselineOverall,
      current: currentOverall,
      detail: `The mean overall score fell from ${fmt(baselineOverall)} to ${fmt(currentOverall)} (allowed: ${thresholds.maxOverallDrop}).`,
    });
  }

  const criteria = new Map<CriterionId, { baseline: number | null; current: number | null }>();
  for (const { id } of rubric.criteria) {
    const { was, now } = pairs((item) => own(item.scores, id));
    criteria.set(id, { baseline: was, current: now });
    if (was !== null && now !== null && drop(was, now) > thresholds.maxCriterionDrop) {
      regressions.push({
        kind: 'criterion',
        id,
        baseline: was,
        current: now,
        detail: `The criterion ${id} fell from ${fmt(was)} to ${fmt(now)} (allowed: ${thresholds.maxCriterionDrop}).`,
      });
    }
  }

  for (const scenario of common) {
    const was = savedOf(scenario.scenarioId);
    if (was?.passed === true && !scenario.passed) {
      regressions.push({
        kind: 'newly_failing',
        id: scenario.scenarioId,
        baseline: was.overall,
        current: scenario.overall,
        detail: `${scenario.scenarioId} passed in the baseline and fails now.`,
      });
    }
  }

  const notes: string[] = [];
  if (common.length < scenarios.length) {
    notes.push(
      `${scenarios.length - common.length} scenarios of this run are not in the baseline and were not compared.`,
    );
  }
  const models = input.models;
  if (models !== undefined && baseline.models.judge !== models.judge) {
    notes.push(
      `The baseline was judged by ${baseline.models.judge}, this run by ${models.judge}: scores from different judges are not strictly comparable.`,
    );
  }
  if (models !== undefined && baseline.models.customer !== models.customer) {
    notes.push(
      `The customers were played by ${baseline.models.customer} in the baseline and by ${models.customer} in this run.`,
    );
  }
  if (rubric.version !== undefined && baseline.rubricVersion !== rubric.version) {
    notes.push(
      `Rubric version: ${baseline.rubricVersion} in the baseline, ${rubric.version} in this run.`,
    );
  }

  return {
    baselineRunId: baseline.runId,
    baselineSavedAt: baseline.savedAt,
    compared: common.length,
    overall:
      baselineOverall === null || currentOverall === null
        ? null
        : { baseline: baselineOverall, current: currentOverall },
    criteria: Object.fromEntries(criteria),
    regressions,
    notes,
  };
}
