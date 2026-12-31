// From what a home has stored of a test to its reading, its report and what is to be kept of them (design part
// 43, 7.4; rules of the figures F9 to F15 and "The report"): the part both homes share. A home reads the
// `FiguresColumns` beside `TEST_COLUMNS` in ONE statement: figures read at two moments would hold other units, and
// a goal's two totals that do not hold the same units name no winner. The numbers are worked out in reading.ts.
import type { Row } from '@erp/db';
import type { Json, Scope, VersionKey } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { ExperimentError } from './errors.ts';
import { measuredKinds } from './measure.ts';
import {
  badGoalKeys,
  closingDetail,
  goalOrder,
  type Reading,
  type ReadingInput,
  readingOf,
  reportFrom,
  sizesToKeep,
  type TestReport,
  type TotalRow,
  uncutKey,
  verdictChanged,
  verdictDetail,
} from './reading.ts';
import { isOpen, type TestRow, testRowOf } from './row.ts';
import { oldUnitsBefore } from './work.ts';

/** The first `units` units of a stage by version (F11). */
export type SplitCounts = ReadingInput['counts'][number];

/**
 * What a home reads of a test beside its row, each as one `jsonb` value. The driver parses it, so this is the one
 * place where a `numeric` becomes a number: the nearest one there is.
 */
export interface FiguresColumns {
  /** Summed over sources. */
  totals: TotalRow[];
  /** How many sources the totals come from, the engine's own among them. */
  sources: number;
  /** The counted units by stage and number of settled goals. */
  units: {
    stage: number;
    done: number;
    units: number;
    /** Those with a `due_at`. */
    waiting: number;
    /** The first and the last `seen_at`. */
    oldest: string;
    newest: string;
  }[];
  /** The details of the events `split_counts`. */
  counts: SplitCounts[];
  /** The detail of the event `figures_closed`. */
  closed: Json | null;
  /** The newest event `verdict`. None is kept after the end, so of an ended test it is the last one before it. */
  told: { detail: Json; at: string } | null;
}

/** A test with its figures, as one statement read them. */
export interface StoredFigures {
  input: ReadingInput;
  /** The units drawn in each stage that has one. */
  drawn: ReadonlyMap<number, number>;
  told: FiguresColumns['told'];
  sources: number;
}

/** What staff read of the figures of a test. Which sources there are is not told, only how many. */
export interface ToldFigures {
  report: TestReport;
  /** The currency of the winner goal when it is an amount: the leads of the report are averages in its minor unit. */
  currency: string | null;
  /** The totals summed over sources; `currency` is that of the goal where `sum` is an amount, else null. */
  figures: readonly (TotalRow & { currency: string | null })[];
  sources: number;
}

/** An event the figures leave, of the origin `watch`. */
export interface FiguresEvent {
  event: 'split_counts' | 'verdict' | 'figures_closed';
  detail: Json;
  at: string;
}

export interface FiguresPlan {
  reading: Reading;
  /** Empty: there is nothing to keep. */
  events: readonly FiguresEvent[];
}

const isoOf = (times: readonly number[], pick: (...times: number[]) => number): string | null =>
  times.length === 0 ? null : new Date(pick(...times)).toISOString();

/**
 * Whether the units of an ended test may be deleted, in part too (`removeUnits` goes slice by slice): what is left of
 * them would tell another story, for example that everything has its result.
 */
const unitsMayBeGone = ({ state, endedAt }: TestRow, now: Date): boolean =>
  state === 'ended' && Date.parse(endedAt as string) < oldUnitsBefore(now).getTime();

/** `ReadingInput['own']`: null when the kind measures nothing here (F8), or when no goal of it can be measured (F2). */
function ownUnits(
  { kind, goals }: TestRow,
  scope: Scope,
  units: FiguresColumns['units'],
): ReadingInput['own'] {
  if (!measuredKinds(scope).includes(kind) || badGoalKeys(goals).length > 0) return null;
  const place = goalOrder(goals).findIndex((goal) => goal.role === 'winner');
  const open = units.filter(({ done }) => done <= place);
  return {
    waiting: units.reduce((n, { waiting }) => n + waiting, 0),
    oldestWaiting: isoOf(
      open.map(({ oldest }) => Date.parse(oldest)),
      Math.min,
    ),
    newest: isoOf(
      units.map(({ newest }) => Date.parse(newest)),
      Math.max,
    ),
  };
}

/** `row`: selected with `TEST_COLUMNS` and the `FiguresColumns`. */
export function storedFiguresOf(row: Row, scope: Scope, now: Date): StoredFigures {
  const test = testRowOf(row);
  const { totals, sources, units, counts, closed, told } = row as unknown as FiguresColumns;
  const own = ownUnits(test, scope, unitsMayBeGone(test, now) ? [] : units);
  // A kept verdict speaks only for units that were deleted. Where the results are handed in nothing is lost with
  // the units, and the totals may be newer than the last kept verdict.
  const spoken = own && told ? ({ event: 'verdict', detail: told.detail } as const) : null;
  const drawn = new Map<number, number>();
  for (const { stage, units: n } of units) drawn.set(stage, (drawn.get(stage) ?? 0) + n);
  return {
    input: {
      test,
      totals,
      counts,
      own,
      closed: closed ? { event: 'figures_closed', detail: closed } : spoken,
      now,
    },
    drawn,
    told,
    sources,
  };
}

/** A figure `@erp/experiment-rules` refused. The issue names its path, nothing names its value. */
class FigureRefused extends ExperimentError {
  constructor(
    readonly refusal: TypeError,
    readonly kind: string,
    path: string,
  ) {
    super('invalid', { message: refusal.message, issues: [{ path, code: 'figure' }] });
  }
}
/** Whether the rules refused a figure: they will at every try, until other totals are there. */
export const isFigureRefused = (error: unknown): boolean => error instanceof FigureRefused;

/** How the package refuses: the function that was asked, then the path. */
const REFUSAL = /^(?:verdictOf(?:Rates)?|forecast): (.+)$/;

/** What is thrown for `error`: a refusal of the package as `FigureRefused`, anything else as it is. */
export function figureRefusal({ kind }: Pick<TestRow, 'kind'>, error: unknown): unknown {
  const path = error instanceof TypeError ? REFUSAL.exec(error.message)?.[1] : undefined;
  return path === undefined ? error : new FigureRefused(error as TypeError, kind, path);
}

function judged<T>(test: TestRow, work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw figureRefusal(test, error);
  }
}

/**
 * The report. A figure the rules refuse is an `ExperimentError` `invalid` whose issue names its path. `added`:
 * the split counts of `countsToKeep`, for a caller who decides by it: until they are kept no other report
 * knows of a split that broke since.
 */
export const storedReport = (
  { input }: StoredFigures,
  added: readonly SplitCounts[] = [],
): TestReport =>
  judged(input.test, () => reportFrom({ ...input, counts: [...input.counts, ...added] }));

/** The report with the totals it was worked out from: both of one reading, so they hold the same units. */
export function toldFigures(stored: StoredFigures): ToldFigures {
  const { test, totals } = stored.input;
  const amounts = test.goals.filter(({ measure }) => measure === 'amount');
  const currencies = new Map(
    amounts.flatMap(({ key, currency }) => [
      [key, currency],
      [uncutKey(key), currency],
    ]),
  );
  return {
    report: storedReport(stored),
    currency: amounts.find(({ role }) => role === 'winner')?.currency ?? null,
    figures: totals.map((row) => ({ ...row, currency: currencies.get(row.goal) ?? null })),
    sources: stored.sources,
  };
}

/**
 * What the words about a test are made from, all of one reading, so that every part holds the same units. Once a
 * winner is in use `report` covers its watch alone; `decided` is then the report as it stood in `waits` when the
 * winner came into use, with the results that came in later for units of those stages; else null. `figures` are the
 * totals of every stage.
 *
 * Which stage a waiting unit is of is not kept apart (`own.waiting`), so `decided` can say `too_early` for
 * `undecided` while units of the watch still wait, and its `settledUntil` is that of all units.
 */
export function resultReading(stored: StoredFigures): {
  test: TestRow;
  report: TestReport;
  decided: TestReport | null;
  figures: readonly TotalRow[];
} {
  const { test, totals } = stored.input;
  const report = storedReport(stored);
  if (test.watchFrom === null) return { test, report, decided: null, figures: totals };

  const from = Date.parse(test.watchFrom);
  const isBefore = (time: string): boolean => Date.parse(time) < from;
  const stages = test.stages.filter((stage) => isBefore(stage.from));
  const before = new Set(stages.map(({ no }) => no));
  const input: ReadingInput = {
    ...stored.input,
    test: {
      ...test,
      state: 'waits',
      outcome: null,
      endedAt: null,
      watchFrom: null,
      stages,
      // The versions that left because the winner came into use were still in the test.
      versions: test.versions.map((version) =>
        version.droppedAt === null || isBefore(version.droppedAt)
          ? version
          : { ...version, droppedAt: null, dropCode: null },
      ),
    },
    totals: totals.filter(({ stage }) => before.has(stage)),
    closed: null,
    now: new Date(from),
  };
  return { test, report, decided: storedReport({ ...stored, input }), figures: totals };
}

/**
 * What a call that keeps verdicts answers when the rules refused a figure: the refusal is reported by the kind and
 * the path, and nothing was kept. Any other error is thrown.
 */
export function refusedReading(error: unknown): { reading: null; kept: false } {
  if (!(error instanceof FigureRefused)) throw error;
  const { kind, message, refusal } = error;
  throttledReport(
    reportError,
    `experiments.verdict:${kind}:${message}`,
    reportableError(refusal, `experiments: the figures of a test of "${kind}": ${message}`),
    { requestId: 'experiments.verdict' },
  );
  return { reading: null, kept: false };
}

/** The sizes each stage of an open test has reached that are not kept yet (F11). */
export function countsToKeep({
  input,
  drawn,
}: StoredFigures): readonly { stage: number; sizes: readonly number[] }[] {
  const { test, counts } = input;
  if (!isOpen(test.state)) return [];
  return test.stages.flatMap(({ no }) => {
    const kept = counts.filter(({ stage }) => stage === no).map(({ units }) => units);
    const sizes = sizesToKeep(drawn.get(no) ?? 0, kept);
    return sizes.length > 0 ? [{ stage: no, sizes }] : [];
  });
}

/**
 * The counts of a stage as they are kept. `rows`: how many of the first `size` units have each version. A size
 * that is not full is left out until it is: a visitor stopped counting since the units were counted.
 */
export function splitCountsOf(
  { input: { test } }: StoredFigures,
  stage: number,
  sizes: readonly number[],
  rows: readonly { size: number; version: VersionKey; n: number }[],
): SplitCounts[] {
  const shares = test.stages.find(({ no }) => no === stage)?.shares ?? {};
  return sizes.flatMap((size) => {
    const found = rows.filter((row) => row.size === size);
    if (found.reduce((n, row) => n + row.n, 0) !== size) return [];
    // A version nobody got is told too: 0 is what a broken split looks like.
    const counts = Object.fromEntries([
      ...test.versions.filter(({ key }) => (shares[key] ?? 0) > 0).map(({ key }) => [key, 0]),
      ...found.map(({ version, n }) => [version, n]),
    ]);
    return [{ stage, units: size, counts }];
  });
}

/**
 * The reading, and the events that are to be kept now (F11, F15, "an ended test stands still"). A home asks this
 * while it holds the test's row, with what it read after it got the lock, so that two calls keep one event.
 * `added`: the split counts of `countsToKeep`; the verdict is worked out with them.
 */
export function figuresPlan(
  { input: stored, told }: StoredFigures,
  added: readonly SplitCounts[] = [],
): FiguresPlan {
  const input = { ...stored, counts: [...stored.counts, ...added] };
  const { test, own, closed, now } = input;
  return judged(test, () => {
    const reading = readingOf(input);
    if (test.state === 'ended') {
      const at = test.endedAt as string;
      const isTooLate = own !== null && unitsMayBeGone(test, now);
      if (closed?.event === 'figures_closed' || isTooLate) return { reading, events: [] };
      const closing = { event: 'figures_closed', detail: closingDetail(input) } as const;
      return { reading: readingOf({ ...input, closed: closing }), events: [{ ...closing, at }] };
    }
    if (!isOpen(test.state)) return { reading, events: [] };

    // Always after the newest verdict, or a process whose clock is behind would hide what it keeps. Not at the same
    // moment: the ids would then say which one is newer, and they come from the clock of the process too.
    const after = told ? Date.parse(told.at) + 1 : 0;
    const at = new Date(Math.max(now.getTime(), after)).toISOString();
    const events: FiguresEvent[] = added.map(({ stage, units, counts }) => ({
      event: 'split_counts',
      detail: { stage, units, counts },
      at,
    }));
    if (verdictChanged(told?.detail ?? null, reading.verdict)) {
      events.push({ event: 'verdict', detail: verdictDetail(reading.verdict), at });
    }
    return { reading, events };
  });
}
