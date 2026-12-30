// What earlier tests of a subject taught, as the model reads it (track TAB4). It is read from the
// report alone, which is summed over sources: no name, no id, no source, no person and no date gets
// out of here. A figure of a few units would say what one of them did, so it stays here too.
import type { Json, VersionKey } from '@erp/experiments';
import {
  type EarlierTest,
  ExperimentError,
  type TestKind,
  tenantResultInput,
} from '@erp/server/experiments';
import { platformResultInput } from '../report.ts';
import { reportFailure } from '../walk.ts';
import type { ProposalHome } from './home.ts';

/** The most tests a question tells of. */
const MOST_TESTS = 10;
/** Units each version needs before a figure is shown, and of an amount the results that are not 0. */
const LEAST = 50;

type ResultInput = Awaited<ReturnType<typeof platformResultInput>>;
type Shown = Pick<EarlierTest, 'units' | 'leads'>;

const NO_FIGURE: Shown = { units: {}, leads: {} };

/**
 * Whether version `a` and each version that has a lead have enough units, and of an amount enough
 * results that are not 0, in the stages the lead is made from: those in which both had a share. The
 * report counts units only and over all stages: the lead of a version with one payer, times its
 * units, is what that one paid.
 */
function mayShowLeads({ test, report, decided, figures }: ResultInput): boolean {
  const goal = test.goals.find(({ role }) => role === 'winner');
  const counted = goal?.measure === 'amount' ? 'hits' : 'n';
  // `decided` covers what began before the winner came into use, and so do the results that count.
  const until = decided && test.watchFrom ? Date.parse(test.watchFrom) : Number.POSITIVE_INFINITY;
  const stages = test.stages.filter(({ from }) => Date.parse(from) < until);
  return (Object.keys((decided ?? report).leads) as VersionKey[]).every((key) => {
    const compared = new Set(
      stages.filter(({ shares }) => shares.a && shares[key]).map(({ no }) => no),
    );
    return (['a', key] as const).every(
      (version) =>
        figures.reduce(
          (sum, row) =>
            row.goal === goal?.key && row.version === version && compared.has(row.stage)
              ? sum + row[counted]
              : sum,
          0,
        ) >= LEAST,
    );
  });
}

/** The figures that may be shown. Of a winner that came into use they are those that decided. */
function shownOf(input: ResultInput): Shown {
  const { units, leads } = input.decided ?? input.report;
  if (input.test.versions.some(({ key }) => (units[key] ?? 0) < LEAST)) return NO_FIGURE;
  return {
    units: { ...units },
    leads: mayShowLeads(input) ? (leads as unknown as Json) : {},
  };
}

/** The last ended tests of the subject, the newest first. */
export async function earlierOf(
  { read, endedTests }: ProposalHome,
  { key: kind }: TestKind,
  subject: string,
  now: Date,
): Promise<EarlierTest[]> {
  const earlier: EarlierTest[] = [];
  // One after the other: the platform's pool has 4 connections.
  for (const { id, versions, outcome } of await endedTests(kind, subject, MOST_TESTS)) {
    let shown = NO_FIGURE;
    try {
      shown = shownOf(
        read.scope === 'tenant'
          ? await tenantResultInput(read.db, id, now)
          : await platformResultInput(id, now),
      );
    } catch (error) {
      // Figures the rules refuse stay refused, and must not keep the subject from every question.
      if (!(error instanceof ExperimentError && error.code === 'invalid')) throw error;
      reportFailure(error, 'earlier', ` for the kind ${kind}`);
    }
    const content = Object.fromEntries(versions.map((version) => [version.key, version.content]));
    earlier.push({ content, outcome, ...shown });
  }
  return earlier;
}
