// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/summary.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the criteria are those of the rubric passed in; list-price cost,
// refusals by outcome and the run mode are not kept (prices are not known here; the mode is a
// field of `RunResult`); reply times are kept per answer, with median and 95th percentile; the
// source's `retries` became the runner's conversation replays.
//
// A run in numbers. Everything is recomputed from the rows and error rows; nothing is carried along
// as a running total.
import type { FailureClass } from '../errors.ts';
import type { Criterion, CriterionId } from '../grade/types.ts';
import { own } from '../own.ts';
import { addUsage, NO_USAGE, type Usage } from '../simulate/transcript.ts';
import { type ErrorRow, type ResultRow, rowKey } from './rows.ts';

/** One scenario over its repetitions. */
export interface ScenarioAggregate {
  readonly scenarioId: string;
  readonly suite: string;
  readonly persona: string;
  readonly profile: string;
  readonly channel: string;
  /** Repetitions that were graded. */
  readonly repeats: number;
  /** Mean over the repetitions that have a score. */
  readonly overall: number | null;
  /** By criterion of the rubric: the mean over the repetitions that scored it. */
  readonly scores: Readonly<Record<CriterionId, number | null>>;
  /** Share of the graded repetitions that passed, 0 to 1. */
  readonly passRate: number;
  /** True when every graded repetition passed. */
  readonly passed: boolean;
  readonly complianceFailures: number;
  /** Ids of everything that failed in any repetition (`check:reply_length`, `rule:pricing`). */
  readonly failures: readonly string[];
  readonly usage: { readonly bot: Usage; readonly customer: Usage; readonly judge: Usage };
}

export interface GroupSummary {
  readonly scenarios: number;
  readonly passed: number;
  readonly mean: number | null;
}

export interface RunSummary {
  /** Conversations graded. */
  readonly conversations: number;
  readonly scenarios: number;
  readonly passed: number;
  readonly failed: number;
  /** Share of the graded conversations that passed, 0 to 1; null when none was graded. */
  readonly passRate: number | null;
  /** Mean overall score of the scenarios, with the half-width of its 95% interval. */
  readonly overall: { readonly mean: number; readonly halfWidth: number | null } | null;
  readonly criteria: Readonly<
    Record<CriterionId, { readonly mean: number | null; readonly scenarios: number }>
  >;
  readonly complianceFailures: number;
  readonly failedChecks: readonly {
    readonly id: string;
    readonly title: string;
    readonly conversations: number;
  }[];
  readonly unsupportedClaims: number;
  readonly handoffs: number;
  readonly bySuite: Readonly<Record<string, GroupSummary>>;
  readonly byPersona: Readonly<Record<string, GroupSummary>>;
  readonly byProfile: Readonly<Record<string, GroupSummary>>;
  readonly usage: { readonly bot: Usage; readonly customer: Usage; readonly judge: Usage };
  /** Time per bot answer over every answer of the run; null when the bot answered nothing. */
  readonly replyLatencyMs: {
    readonly mean: number;
    readonly median: number;
    readonly p95: number;
    readonly max: number;
  } | null;
  /** Conversations played again from the start (Q37.105), over every row and error row. */
  readonly replays: number;
  /** Conversations that produced nothing to grade, by cause. */
  readonly errors: Readonly<Partial<Record<FailureClass, number>>>;
  /** Conversations with no row (`scenario#rep`): an error, or expected and never reported. */
  readonly unresolved: readonly string[];
}

const round = (value: number, digits = 2): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function mean(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : values.reduce((total, value) => total + value, 0) / values.length;
}

const present = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined;

/** The `q` quantile (0 to 1) of `values` by the nearest-rank method; null for none. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(q * sorted.length)));
  return sorted[rank - 1] ?? null;
}

const sumUsage = (rows: readonly ResultRow[], pick: (row: ResultRow) => Usage): Usage =>
  rows.reduce((total, row) => addUsage(total, pick(row)), NO_USAGE);

/** What the summary reads of a rubric: the ids of its criteria. */
export interface CriteriaOf {
  readonly criteria: readonly Pick<Criterion, 'id'>[];
}

/** One aggregate per scenario, in the order the scenarios first appear in `rows`. */
export function aggregateScenarios(
  rows: readonly ResultRow[],
  rubric: CriteriaOf,
): ScenarioAggregate[] {
  const byScenario = new Map<string, ResultRow[]>();
  for (const row of rows) {
    const list = byScenario.get(row.scenarioId) ?? [];
    list.push(row);
    byScenario.set(row.scenarioId, list);
  }
  return [...byScenario.entries()].flatMap(([scenarioId, list]) => {
    const [first] = list;
    if (first === undefined) return [];
    const overall = mean(list.map((row) => row.grade.overall).filter(present));
    const scores: Record<CriterionId, number | null> = Object.fromEntries(
      rubric.criteria.map((criterion) => {
        const value = mean(list.map((row) => own(row.grade.scores, criterion.id)).filter(present));
        return [criterion.id, value === null ? null : round(value)];
      }),
    );
    const passedReps = list.filter((row) => row.grade.passed).length;
    const aggregate: ScenarioAggregate = {
      scenarioId,
      suite: first.suite,
      persona: first.persona,
      profile: first.profile,
      channel: first.channel,
      repeats: list.length,
      overall: overall === null ? null : round(overall),
      scores,
      passRate: round(passedReps / list.length, 4),
      passed: passedReps === list.length,
      complianceFailures: list.reduce((total, row) => total + row.grade.complianceFailures, 0),
      failures: [
        ...new Set(
          list.flatMap((row) => row.grade.failures.map((item) => `${item.kind}:${item.id}`)),
        ),
      ],
      usage: {
        bot: sumUsage(list, (row) => row.usage.bot),
        customer: sumUsage(list, (row) => row.usage.customer),
        judge: sumUsage(list, (row) => row.usage.judge),
      },
    };
    return [aggregate];
  });
}

function group(
  scenarios: readonly ScenarioAggregate[],
  key: (scenario: ScenarioAggregate) => string,
): Record<string, GroupSummary> {
  const groups = new Map<string, ScenarioAggregate[]>();
  for (const scenario of scenarios) {
    const name = key(scenario);
    groups.set(name, [...(groups.get(name) ?? []), scenario]);
  }
  return Object.fromEntries(
    [...groups].map(([name, list]) => {
      const value = mean(list.map((scenario) => scenario.overall).filter(present));
      return [
        name,
        {
          scenarios: list.length,
          passed: list.filter((scenario) => scenario.passed).length,
          mean: value === null ? null : round(value),
        },
      ];
    }),
  );
}

export interface SummarizeInput {
  readonly rows: readonly ResultRow[];
  readonly errors: readonly ErrorRow[];
  readonly rubric: CriteriaOf;
  /** Every conversation the run was asked for; those without a row are `unresolved`. */
  readonly expected?: readonly { readonly scenarioId: string; readonly rep: number }[];
}

export function summarizeRun(input: SummarizeInput): {
  readonly summary: RunSummary;
  readonly scenarios: ScenarioAggregate[];
} {
  const { rows, errors, rubric } = input;
  const scenarios = aggregateScenarios(rows, rubric);
  const overalls = scenarios.map((scenario) => scenario.overall).filter(present);
  const overallMean = mean(overalls);
  let halfWidth: number | null = null;
  if (overallMean !== null && overalls.length >= 2) {
    const variance =
      overalls.reduce((total, value) => total + (value - overallMean) ** 2, 0) /
      (overalls.length - 1);
    halfWidth = round((1.96 * Math.sqrt(variance)) / Math.sqrt(overalls.length));
  }

  const failedChecks = new Map<string, { title: string; conversations: number }>();
  for (const row of rows) {
    const gating = new Set(
      row.grade.failures.filter((item) => item.kind === 'check').map((item) => item.id),
    );
    for (const check of row.checks) {
      if (!gating.has(check.id)) continue;
      const entry = failedChecks.get(check.id) ?? { title: check.title, conversations: 0 };
      entry.conversations += 1;
      failedChecks.set(check.id, entry);
    }
  }

  const errorCounts: Partial<Record<FailureClass, number>> = {};
  for (const error of errors) errorCounts[error.class] = (errorCounts[error.class] ?? 0) + 1;

  const done = new Set(rows.map((row) => rowKey(row.scenarioId, row.rep)));
  const asked = [
    ...(input.expected ?? []).map((item) => rowKey(item.scenarioId, item.rep)),
    ...errors.map((error) => rowKey(error.scenarioId, error.rep)),
  ];
  const unresolved = [...new Set(asked)].filter((key) => !done.has(key));

  const latencies = rows.flatMap((row) => row.replyLatencyMs);
  const passedRows = rows.filter((row) => row.grade.passed).length;

  const summary: RunSummary = {
    conversations: rows.length,
    scenarios: scenarios.length,
    passed: scenarios.filter((scenario) => scenario.passed).length,
    failed: scenarios.filter((scenario) => !scenario.passed).length,
    passRate: rows.length === 0 ? null : round(passedRows / rows.length, 4),
    overall: overallMean === null ? null : { mean: round(overallMean), halfWidth },
    criteria: Object.fromEntries(
      rubric.criteria.map((criterion) => {
        const values = scenarios
          .map((scenario) => own(scenario.scores, criterion.id))
          .filter(present);
        const value = mean(values);
        return [
          criterion.id,
          { mean: value === null ? null : round(value), scenarios: values.length },
        ];
      }),
    ),
    complianceFailures: rows.reduce((total, row) => total + row.grade.complianceFailures, 0),
    failedChecks: [...failedChecks.entries()]
      .map(([id, entry]) => ({ id, ...entry }))
      .sort((a, b) => b.conversations - a.conversations || a.id.localeCompare(b.id)),
    unsupportedClaims: rows.reduce((total, row) => total + row.judge.claims.length, 0),
    handoffs: rows.filter((row) => row.handedOff).length,
    bySuite: group(scenarios, (scenario) => scenario.suite),
    byPersona: group(scenarios, (scenario) => scenario.persona),
    byProfile: group(scenarios, (scenario) => scenario.profile),
    usage: {
      bot: sumUsage(rows, (row) => row.usage.bot),
      customer: sumUsage(rows, (row) => row.usage.customer),
      judge: sumUsage(rows, (row) => row.usage.judge),
    },
    replyLatencyMs:
      latencies.length === 0
        ? null
        : {
            mean: Math.round(mean(latencies) ?? 0),
            median: quantile(latencies, 0.5) ?? 0,
            p95: quantile(latencies, 0.95) ?? 0,
            max: Math.max(...latencies),
          },
    replays:
      rows.reduce((total, row) => total + row.replays, 0) +
      errors.reduce((total, error) => total + Math.max(0, error.attempts - 1), 0),
    errors: errorCounts,
    unresolved,
  };
  return { summary, scenarios };
}
