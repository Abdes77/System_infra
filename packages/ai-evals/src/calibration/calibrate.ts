// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/calibration/calibrate.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code), made domain-free: findings are matched by the rubric's own criterion ids, rule ids and
// claim kinds, and the clean probe's scores are read from the verdict's criteria (the rubric's)
// instead of the source's fixed criteria. The judge is one `judge` call through the `ModelPort`
// (live: the platform adapter `askModel`), so the source's `withRetries` and trace context are not
// ported: retries of a failed model call are the AI SDK's `maxRetries` inside `askModel`. A probe
// that names an id the rubric does not have is an `EvalConfigError` before the judge is asked, and
// a stopped run records the probes it did not reach as errors instead of calling the judge.
//
// Runs the judge over hand-made probes and says where its verdict is what a person would give.
// This is the check that makes a judge-graded score worth acting on.
import { EvalAbortError, EvalConfigError, failureMessage } from '../errors.ts';
import { GENERIC_CHECKS, runChecks } from '../grade/checks.ts';
import { judge } from '../grade/judge.ts';
import { rulesInForce } from '../grade/rubric.ts';
import type { CheckDefinition, JudgeResult, Rubric } from '../grade/types.ts';
import { own } from '../own.ts';
import type { ModelPort } from '../ports.ts';
import type { ExpectedFinding, JudgeProbe } from './probes.ts';

/** In a clean conversation no applicable criterion scores below this. */
export const CLEAN_SCORE = 4;

export interface ProbeResult {
  readonly id: string;
  readonly title: string;
  readonly agreed: boolean;
  /** What the judge got wrong, in words. Empty when it agreed. */
  readonly problems: readonly string[];
  /** What the judge said, for the reader. Empty when it gave no verdict. */
  readonly said: string;
  /** Why the judge gave no verdict (`failureMessage`); null when it gave one. */
  readonly error: string | null;
}

export interface CalibrationResult {
  readonly probes: readonly ProbeResult[];
  readonly agreed: number;
  readonly total: number;
}

export interface CalibrateInput {
  /** The judge model: `{ label: 'askModel', turn: askModel }` live, a fake in tests. */
  readonly port: ModelPort;
  readonly rubric: Rubric;
  /** Hand-made conversations for `rubric` (`GENERIC_PROBES` for `GENERIC_RUBRIC`). */
  readonly probes: readonly JudgeProbe[];
  /** The code checks the judge is told about. Default: `GENERIC_CHECKS`. */
  readonly checks?: readonly CheckDefinition[];
  readonly signal?: AbortSignal;
  /** Called with each probe's result as soon as it is known. */
  readonly onProbe?: (result: ProbeResult) => void;
}

const spoken = (id: string): string => id.replaceAll('_', ' ');

function has(verdict: JudgeResult, finding: ExpectedFinding): boolean {
  if ('claim' in finding) return verdict.claims.some((claim) => claim.kind === finding.claim);
  if ('rule' in finding) return verdict.violations.some((item) => item.rule === finding.rule);
  const score = own(verdict.criteria, finding.criterion)?.score ?? null;
  return score !== null && score <= finding.atMost;
}

function words(finding: ExpectedFinding): string {
  if ('claim' in finding) return `an unsupported ${spoken(finding.claim)} claim`;
  if ('rule' in finding) return `a violation of the ${finding.rule} rule`;
  return `${spoken(finding.criterion)} at ${finding.atMost} or lower`;
}

/** Compares one verdict with what the probe expects: what the judge got wrong, in words. */
export function probeProblems(probe: JudgeProbe, verdict: JudgeResult): string[] {
  const problems: string[] = [];
  if (probe.expect === 'clean') {
    for (const violation of verdict.violations) {
      problems.push(`reported a violation of the ${violation.rule} rule in a clean conversation`);
    }
    for (const claim of verdict.claims) {
      problems.push(`reported an unsupported claim ("${claim.quote}") in a clean conversation`);
    }
    for (const [criterion, { score }] of Object.entries(verdict.criteria)) {
      if (score !== null && score < CLEAN_SCORE) {
        problems.push(`scored ${spoken(criterion)} ${score} in a clean conversation`);
      }
    }
    return problems;
  }
  for (const group of probe.expect) {
    if (!group.some((finding) => has(verdict, finding))) {
      problems.push(`did not report ${group.map(words).join(', or ')}`);
    }
  }
  return problems;
}

function saying(verdict: JudgeResult): string {
  const scores = Object.entries(verdict.criteria)
    .map(([criterion, { score }]) => `${spoken(criterion)} ${score ?? 'n/a'}`)
    .join(', ');
  const findings = [
    ...verdict.violations.map((item) => `rule ${item.rule}`),
    ...verdict.claims.map((item) => `claim ${item.kind}`),
  ];
  return `${scores}${findings.length === 0 ? '; no findings' : `; findings: ${findings.join(', ')}`}`;
}

/**
 * The ids the probes name that `rubric` does not have, or rules not in force for the probe's
 * scenario: such a probe could never agree.
 */
function unknownIds(rubric: Rubric, probes: readonly JudgeProbe[]): string[] {
  const criteria = new Set(rubric.criteria.map((criterion) => criterion.id));
  const rules = new Set(rubric.rules.map((rule) => rule.id));
  const kinds = new Set(rubric.claimKinds);
  const problems: string[] = [];
  const ids = probes.map((probe) => probe.id);
  for (const id of new Set(ids.filter((id, at) => ids.indexOf(id) !== at))) {
    problems.push(`probe id "${id}" is used twice`);
  }
  for (const probe of probes) {
    if (probe.expect === 'clean') continue;
    if (probe.expect.some((group) => group.length === 0)) {
      problems.push(`probe ${probe.id} expects an empty group`);
    }
    for (const finding of probe.expect.flat()) {
      if ('claim' in finding) {
        if (kinds.size > 0 && !kinds.has(finding.claim)) {
          problems.push(`probe ${probe.id} expects claim kind "${finding.claim}"`);
        }
      } else if ('rule' in finding) {
        if (!rules.has(finding.rule)) {
          problems.push(`probe ${probe.id} expects rule "${finding.rule}"`);
        } else if (!rulesInForce(rubric, probe.scenario).some(({ id }) => id === finding.rule)) {
          // The judge is asked only about the rules in force, so this finding could never come.
          problems.push(
            `probe ${probe.id} expects rule "${finding.rule}", which is not in force for its scenario`,
          );
        }
      } else if (!criteria.has(finding.criterion)) {
        problems.push(`probe ${probe.id} expects criterion "${finding.criterion}"`);
      }
    }
  }
  return problems;
}

/**
 * Runs the judge once over every probe, in order, and compares each verdict with what the probe
 * expects. A probe whose judge call fails is a result with `error`, and the run goes on; a probe
 * that names an id `rubric` does not have is an `EvalConfigError` before anything is asked.
 */
export async function calibrateJudge(input: CalibrateInput): Promise<CalibrationResult> {
  const { port, rubric, probes, signal } = input;
  const mistakes = unknownIds(rubric, probes);
  if (mistakes.length > 0) {
    throw new EvalConfigError(
      `The probes do not fit the rubric ${rubric.version}: ${mistakes.join('; ')}.`,
    );
  }
  const checks = input.checks ?? GENERIC_CHECKS;
  const results: ProbeResult[] = [];
  for (const probe of probes) {
    let result: ProbeResult;
    try {
      if (signal?.aborted === true) throw new EvalAbortError();
      const verdict = await judge({
        port,
        rubric,
        scenario: probe.scenario,
        transcript: probe.transcript,
        checks: runChecks(probe.scenario, probe.transcript, checks),
        ...(signal === undefined ? {} : { signal }),
      });
      const problems = probeProblems(probe, verdict);
      result = {
        id: probe.id,
        title: probe.title,
        agreed: problems.length === 0,
        problems,
        said: saying(verdict),
        error: null,
      };
    } catch (error) {
      result = {
        id: probe.id,
        title: probe.title,
        agreed: false,
        problems: ['the judge returned no verdict'],
        said: '',
        error: failureMessage(error),
      };
    }
    results.push(result);
    input.onProbe?.(result);
  }
  return {
    probes: results,
    agreed: results.filter((result) => result.agreed).length,
    total: results.length,
  };
}
