// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/testing/rows.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the criteria come from the rubric passed in (default
// `GENERIC_RUBRIC`); the source's lead, routing, cost and prompt version fields became the
// `ResultRow` fields of this package; repetitions count from 1.
import { GENERIC_RUBRIC } from '../grade/rubric.ts';
import type { CheckResult, CriterionId, GradeFailure, Rubric } from '../grade/types.ts';
import { own } from '../own.ts';
import type { ResultRow } from '../run/rows.ts';
import { NO_USAGE } from '../simulate/transcript.ts';
import type { RunMode } from '../types.ts';

/** A result row with the given scores, for the tests of summaries, baselines and reports. */
export function rowWith(
  scenarioId: string,
  options: {
    readonly rubric?: Pick<Rubric, 'criteria'>;
    readonly mode?: RunMode;
    readonly rep?: number;
    /** One number for every criterion, or a score per criterion. Null: not judged. */
    readonly scores?: number | null | Partial<Record<CriterionId, number | null>>;
    readonly failures?: readonly GradeFailure[];
    readonly complianceFailures?: number;
    readonly checks?: readonly CheckResult[];
    readonly replyLatencyMs?: readonly number[];
    readonly botModel?: string;
  } = {},
): ResultRow {
  const rubric = options.rubric ?? GENERIC_RUBRIC;
  const [suite = 'demo', persona = 'ready'] = scenarioId.split('.');
  const given = options.scores === undefined ? 5 : options.scores;
  const scores: Record<CriterionId, number | null> = Object.fromEntries(
    rubric.criteria.map((criterion) => [
      criterion.id,
      given === null || typeof given === 'number'
        ? given
        : Object.hasOwn(given, criterion.id)
          ? (own(given, criterion.id) ?? null)
          : 5,
    ]),
  );
  const applicable = Object.values(scores).filter((score): score is number => score !== null);
  const overall =
    applicable.length === 0
      ? null
      : Math.round((applicable.reduce((a, b) => a + b, 0) / applicable.length) * 100) / 100;
  const failures = options.failures ?? [];
  const mode = options.mode ?? 'live';
  return {
    scenarioId,
    rep: options.rep ?? 1,
    suite,
    persona,
    profile: 'default',
    channel: 'chat',
    checks: options.checks ?? [],
    judge: {
      model: mode === 'live' ? 'judge-model' : 'stand-in-judge-1',
      standIn: mode === 'stand-in',
      scores,
      reasons: Object.fromEntries(rubric.criteria.map((criterion) => [criterion.id, 'Reason.'])),
      rules: [],
      violations: [],
      claims: [],
      discarded: [],
      summary: 'Summary.',
    },
    grade: {
      mode,
      scores,
      overall,
      failures,
      complianceFailures: options.complianceFailures ?? 0,
      passed: failures.length === 0,
    },
    ended: 'customer_left',
    leaveReason: 'satisfied',
    customerTurns: 4,
    botMessages: 4,
    outcome: 'qualified',
    expectedOutcomes: ['qualified'],
    facts: ['need', 'name'],
    handedOff: false,
    usage: { bot: NO_USAGE, customer: NO_USAGE, judge: NO_USAGE },
    models: {
      bot: [options.botModel ?? 'bot-model'],
      customer: ['customer-model'],
      judge: mode === 'live' ? 'judge-model' : 'stand-in-judge-1',
    },
    replyLatencyMs: options.replyLatencyMs ?? [9000, 14_000, 9000, 4000],
    replays: 0,
    durationMs: 60_000,
  };
}
