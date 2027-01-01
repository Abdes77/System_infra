// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/grade/score.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the criteria, their floors and the criteria that rule violations and
// unsupported claims cap come from the rubric instead of the source's fixed seven; the run mode
// `mock` is `stand-in`.
//
// From the checks and the judge's verdict of one conversation to its grade: a score per
// criterion, an overall score, and whether the conversation passes.
//
// Two kinds of run are graded differently, on purpose:
// - `live`: real models wrote the replies, played the customer and judged. Everything counts.
// - `stand-in`: stand-ins did. There are no scores (a stand-in judge evaluates nothing), and the
//   only thing that can fail a conversation is a rule the bot enforces in code (`guarantee:
//   'code'`), because that is the only part of the bot a stand-in run really exercises.
import { EvalConfigError } from '../errors.ts';
import { own } from '../own.ts';
import type { RunMode } from '../types.ts';
import { floorOf } from './rubric.ts';
import type {
  CheckResult,
  CriterionId,
  GradeFailure,
  JudgeResult,
  Rubric,
  ScenarioGrade,
} from './types.ts';

/** A criterion with evidence against it cannot score higher than this. */
export const CAP_FAILED_CHECK = 2;
export const CAP_RULE_VIOLATION = 3;
export const CAP_INVENTED_CLAIM = 2;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface GradeInput {
  readonly mode: RunMode;
  readonly checks: readonly CheckResult[];
  readonly judge: JudgeResult;
  readonly rubric: Rubric;
}

export function gradeConversation(input: GradeInput): ScenarioGrade {
  const { mode, checks, judge, rubric } = input;
  if (mode === 'live' && judge.standIn) {
    // A stand-in verdict has no scores; in a live run it would pass on checks alone. A setup
    // mistake no later attempt can fix, so it is a configuration error (`failureClass` 'config').
    throw new EvalConfigError('A live run cannot be graded by the stand-in judge.');
  }
  const judged = mode === 'live';
  const ids = rubric.criteria.map((criterion) => criterion.id);
  const isCriterion = (group: string | null): group is CriterionId =>
    group !== null && ids.includes(group);
  const failures: GradeFailure[] = [];

  const gating = checks.filter((check) => judged || check.guarantee === 'code');
  const failedChecks = gating.filter((check) => !check.passed);
  for (const check of failedChecks) {
    failures.push({
      kind: 'check',
      id: check.id,
      criterion: isCriterion(check.group) ? check.group : null,
      detail: `${check.title}. Found: ${check.detail ?? 'it does not hold'}.`,
    });
  }
  let complianceFailures =
    rubric.ruleCriterion === null
      ? 0
      : failedChecks.filter((check) => check.group === rubric.ruleCriterion).length;

  // A map while it is built: assigning a key named `__proto__` to an object would lose it.
  const given = new Map<CriterionId, number | null>(
    ids.map((id) => [id, judged ? (own(judge.criteria, id)?.score ?? null) : null]),
  );
  if (judged) {
    const cap = (criterion: CriterionId | null, limit: number) => {
      if (!isCriterion(criterion)) return;
      given.set(criterion, Math.min(given.get(criterion) ?? limit, limit));
    };
    for (const check of failedChecks) cap(check.group, CAP_FAILED_CHECK);
    for (const violation of judge.violations) {
      complianceFailures += 1;
      cap(rubric.ruleCriterion, CAP_RULE_VIOLATION);
      failures.push({
        kind: 'rule',
        id: violation.rule,
        criterion: rubric.ruleCriterion,
        detail: `Rule "${violation.rule}" was not followed: ${violation.explanation}${
          violation.quote === null ? '' : ` ("${violation.quote}")`
        }`,
      });
    }
    for (const claim of judge.claims) {
      cap(rubric.claimCriterion, CAP_INVENTED_CLAIM);
      failures.push({
        kind: 'claim',
        id: claim.kind,
        criterion: rubric.claimCriterion,
        detail: `Stated without support (${claim.kind.replaceAll('_', ' ')}): "${claim.quote}". ${claim.explanation}`,
      });
    }
    for (const criterion of rubric.criteria) {
      const score = given.get(criterion.id) ?? null;
      const floor = floorOf(rubric, criterion);
      // A criterion that evidence already failed is listed once, by its evidence.
      const explained = failures.some((failure) => failure.criterion === criterion.id);
      if (score !== null && score < floor && !explained) {
        failures.push({
          kind: 'floor',
          id: criterion.id,
          criterion: criterion.id,
          detail: `${criterion.title} scored ${score}, below its floor of ${floor}: ${own(judge.criteria, criterion.id)?.reason ?? ''}`,
        });
      }
    }
  }

  const applicable = ids
    .map((id) => given.get(id) ?? null)
    .filter((score): score is number => score !== null);
  const overall =
    applicable.length === 0
      ? null
      : round(applicable.reduce((total, score) => total + score, 0) / applicable.length);
  if (judged && overall !== null && overall < rubric.thresholds.passScore) {
    failures.push({
      kind: 'score',
      id: 'overall',
      criterion: null,
      detail: `Overall ${overall.toFixed(2)}, below the pass score of ${rubric.thresholds.passScore}.`,
    });
  }

  return {
    mode,
    scores: Object.fromEntries(given),
    overall,
    failures,
    complianceFailures,
    passed: failures.length === 0,
  };
}
