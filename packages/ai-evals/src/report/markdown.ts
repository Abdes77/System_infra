// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/report/markdown.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: it reads a `RunResult` and the rubric passed in instead of the source's
// manifest, fixed criteria and list-price cost. Report text is English developer output, not
// product text (docs/DECISIONS.md, TEVLS04c).
import type { Rubric } from '../grade/types.ts';
import { own } from '../own.ts';
import type { Comparison } from '../run/baseline.ts';
import type { RunResult } from '../run/rows.ts';
import type { Verdict } from '../run/verdict.ts';

/** What both reports read: the run, its comparison with the baseline, the verdict and the rubric. */
export interface ReportInput {
  readonly result: RunResult;
  /** The comparison with the baseline; null when none was made. */
  readonly comparison: Comparison | null;
  readonly verdict: Verdict;
  readonly rubric: Pick<Rubric, 'criteria' | 'thresholds'>;
}

/**
 * The run as a few lines of Markdown, for a pull request or a log: the verdict, the numbers and
 * what failed. The HTML report has the conversations.
 */
export function renderSummaryMarkdown(input: ReportInput): string {
  const { result, comparison, verdict, rubric } = input;
  const { summary } = result;
  const live = result.mode === 'live';
  const lines: string[] = [
    `## Evaluation: ${verdict.headline}`,
    '',
    ...verdict.reasons.map((reason) => `- ${reason}`),
    ...verdict.notes.map((note) => `- _${note}_`),
    '',
    `Run \`${result.runId}\` (${result.mode}), rubric ${result.rubricVersion}. Bot ${result.models.bot}, customers ${result.models.customer}, judge ${result.models.judge}.`,
    '',
    '| | |',
    '| --- | --- |',
    `| ${live ? 'Scenarios passed' : 'Conversations without a broken rule'} | ${summary.passed} of ${summary.scenarios} |`,
    ...(live && summary.overall !== null
      ? [
          `| Mean overall score | ${summary.overall.mean.toFixed(2)}${
            summary.overall.halfWidth === null ? '' : ` (± ${summary.overall.halfWidth.toFixed(2)})`
          } |`,
        ]
      : []),
    `| Compliance failures | ${summary.complianceFailures} |`,
    `| Not played or judged | ${summary.unresolved.length} |`,
  ];
  if (live) {
    lines.push('', '| Criterion | Mean | Baseline |', '| --- | --- | --- |');
    for (const criterion of rubric.criteria) {
      const mean = own(summary.criteria, criterion.id)?.mean ?? null;
      const before =
        comparison === null ? null : (own(comparison.criteria, criterion.id)?.baseline ?? null);
      lines.push(
        `| ${criterion.title} | ${mean === null ? 'n/a' : mean.toFixed(2)} | ${before === null ? '–' : before.toFixed(2)} |`,
      );
    }
  }
  const failing = result.rows.filter((row) => !row.grade.passed);
  if (failing.length > 0) {
    lines.push('', '### What failed', '');
    for (const row of failing.slice(0, 25)) {
      lines.push(
        `- \`${row.scenarioId}\`: ${row.grade.failures
          .slice(0, 3)
          .map((failure) => failure.detail.replaceAll('\n', ' '))
          .join(' · ')}`,
      );
    }
    if (failing.length > 25)
      lines.push(`- ... and ${failing.length - 25} more (see the HTML report)`);
  }
  return `${lines.join('\n')}\n`;
}
