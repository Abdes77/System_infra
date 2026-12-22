// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/verdict.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the database write count of a dry run and the fallback-model notes are
// not ported (this package writes nothing and names no fallback); mode `mock` became `stand-in`;
// the stand-in notice is kept; `fatal` is optional.
import type { RunMode } from '../types.ts';
import type { Comparison } from './baseline.ts';
import type { RunSummary, ScenarioAggregate } from './summary.ts';

/**
 * What a run comes to: one headline, the reasons, and the exit code.
 *
 *   0  passed
 *   1  failed: a scenario did not pass, or quality dropped against the baseline
 *   3  incomplete: some conversations could not be played or judged, so nothing can be said
 *
 * (2 is a usage or file error of the command and never gets this far.)
 */
export interface Verdict {
  readonly ok: boolean;
  readonly exitCode: 0 | 1 | 3;
  readonly headline: string;
  readonly reasons: readonly string[];
  /** Said with every result, pass or fail. */
  readonly notes: readonly string[];
}

/** Said with every stand-in run, pass or fail. */
export const STAND_IN_NOTICE =
  'STAND-IN RUN: no model judged these conversations; stand-ins played the customer and the judge. It proves that the harness runs and that the rules the bot enforces in code hold. It says nothing about the quality of the answers, and it is never compared with or saved as a baseline.';

export interface DecideVerdictInput {
  readonly mode: RunMode;
  readonly summary: RunSummary;
  readonly scenarios: readonly ScenarioAggregate[];
  /** The comparison with the baseline; null when none was made. */
  readonly comparison: Comparison | null;
  /** `missing`: no live baseline is saved yet. `skipped`: not compared (a stand-in run). */
  readonly baselineStatus: 'compared' | 'missing' | 'skipped';
  /** A reason that stopped the whole run (a configuration error), if any. */
  readonly fatal?: string | null;
}

const listed = (ids: readonly string[], total: number): string =>
  `${ids.join(', ')}${total > ids.length ? ', ...' : ''}`;

export function decideVerdict(input: DecideVerdictInput): Verdict {
  const { mode, summary, scenarios, comparison } = input;
  const fatal = input.fatal ?? null;
  const reasons: string[] = [];
  const notes: string[] = [];
  if (mode === 'stand-in') notes.push(STAND_IN_NOTICE);

  const failing = scenarios.filter((scenario) => !scenario.passed);
  if (failing.length > 0) {
    const shown = failing.slice(0, 8).map((scenario) => scenario.scenarioId);
    reasons.push(
      mode === 'live'
        ? `${failing.length} of ${scenarios.length} scenarios did not pass: ${listed(shown, failing.length)}.`
        : `${failing.length} of ${scenarios.length} scenarios broke a rule the bot enforces in code: ${listed(shown, failing.length)}.`,
    );
  }
  if (mode === 'live' && summary.complianceFailures > 0) {
    reasons.push(`${summary.complianceFailures} compliance failures (the target is zero).`);
  }
  for (const regression of comparison?.regressions ?? []) reasons.push(regression.detail);

  if (mode === 'live') {
    if (input.baselineStatus === 'missing') {
      notes.push(
        'No live baseline is saved yet, so this run was judged by the pass thresholds alone. Save one from a complete live run (baselineFrom, saveBaseline).',
      );
    }
    notes.push(...(comparison?.notes ?? []));
  }

  if (fatal !== null || summary.unresolved.length > 0) {
    const errors = Object.entries(summary.errors)
      .map(([kind, count]) => `${count} ${kind}`)
      .join(', ');
    return {
      ok: false,
      exitCode: 3,
      headline: 'INCOMPLETE',
      reasons: [
        fatal ??
          `${summary.unresolved.length} conversations could not be played or judged${errors === '' ? '' : ` (${errors})`}. They are not scored; run again to score them.`,
        ...reasons,
      ],
      notes,
    };
  }
  if (reasons.length > 0) return { ok: false, exitCode: 1, headline: 'FAILED', reasons, notes };
  return {
    ok: true,
    exitCode: 0,
    headline: mode === 'live' ? 'PASSED' : 'HARNESS CHECK PASSED',
    reasons: [
      mode === 'live'
        ? `All ${scenarios.length} scenarios are at or above the pass thresholds with no compliance failure${comparison === null ? '' : ' and no drop against the baseline'}.`
        : `All ${scenarios.length} scenarios ran to the end and every rule the bot enforces in code held.`,
    ],
    notes,
  };
}
