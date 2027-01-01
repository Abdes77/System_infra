// The figures of a tenant's own tests in time (design part 43, 7.3 and 7.6; rules of the figures F4, F8, F14, F15):
// the step `figures` of the hourly job, and the tick of one test for its kind. What is measured and what a verdict
// is stand in tenant-measure.ts and tenant-report.ts; here is only when, for which test, and for how long.
//
// Reports name a kind and a code: no figure, name, unit, test or tenant is in them.
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { ExperimentError } from './errors.ts';
import { codeOf } from './index-row.ts';
import { testKind } from './kinds.ts';
import type { TestReport } from './reading.ts';
import { isOpen, type TestRow } from './row.ts';
import { dueTenantTests, measureTenantSlice } from './tenant-measure.ts';
import { keepTenantVerdict, openTenantForVerdict, tenantReportOf } from './tenant-report.ts';
import { mustBeAllowed, readTenantTest } from './tenant-store.ts';
import type { TenantTickStep } from './tenant-tick.ts';
import { watchTenantTest } from './tenant-watch.ts';

type Commit = typeof commitChange;

/** So long at most are units measured, in a run of the step and in the tick of one test. */
const MEASURE_MS = 10_000;
/** A slice starts only with so much of it left: its kind would have no time to answer. */
const LEAST_MS = 2_000;
/** More than a tenant has open tests: a round holds them all. */
const ALL_TESTS = 10_000;
/** The most slices `tickTenantTest` measures. */
const MOST_SLICES = 10;
const DAY = 86_400_000;

/** What is left of `ms`; nothing any more once `signal` ended. */
function timer(ms: number, signal?: AbortSignal): () => number {
  const until = performance.now() + ms;
  return () => (signal?.aborted ? 0 : until - performance.now());
}

function report(code: string, kind: string | null, error: unknown = new Error()): void {
  const what = kind === null ? 'a test' : `a test of the kind "${kind}"`;
  throttledReport(
    reportError,
    `experiments.figures:${kind}:${code}`,
    reportableError(error, `experiments: the figures of ${what} (${code})`),
    { requestId: 'experiments.figures' },
  );
}

/** Reports what a slice or a verdict threw; the error of a kind names it (`askKind`). */
function reportFailure(error: unknown): void {
  const own = error instanceof ExperimentError ? error : null;
  const kind = (own?.detail as { kind?: unknown } | null | undefined)?.kind;
  report(own?.code ?? codeOf(error), typeof kind === 'string' ? kind : null, error);
}

const isNoAnswer = (error: unknown): boolean =>
  error instanceof ExperimentError && error.code === 'no_answer';

// ---- the verdict of one test ----

/** The UTC day on which a test was last reported for its missing results, in this process. */
const toldOn = new Map<string, string>();

/** F14, Q43.202: once per test and day. */
function tellMissing(tenantId: string, { id, kind }: TestRow, now: Date): void {
  const code = 'experiment_figures_missing';
  const today = now.toISOString().slice(0, 10);
  const key = `${tenantId}:${id}`;
  if (toldOn.get(key) === today) return;
  for (const [other, day] of toldOn) if (day !== today) toldOn.delete(other);
  toldOn.set(key, today);
  // Under a key of the test, which stays here: two tests of one kind are two reports.
  throttledReport(
    reportError,
    `experiments.figures:${key}:${today}:${code}`,
    new Error(
      `experiments: more than 2 % of the results of a test of the kind "${kind}" never came (${code})`,
    ),
    { requestId: 'experiments.figures' },
  );
}

/**
 * Keeps the verdict of one test. One of a kind this process does not know is left alone: whether results are still
 * to come depends on the kind (F8), and without it a test whose units still wait would be called `undecided`.
 */
async function judge(
  db: TenantDb,
  commit: Commit,
  actor: Actor,
  testId: string,
  now: Date,
): Promise<void> {
  const test = await readTenantTest(db, testId);
  if (!test) throw new ExperimentError('not_found');
  if (!testKind(test.kind)) {
    if (isOpen(test.state)) report('kind_unknown', test.kind);
    return;
  }
  const { reading } = await keepTenantVerdict(db, commit, actor, test.id, now);
  if (reading?.tooManyMissing && isOpen(test.state)) tellMissing(db.tenantId, test, now);
}

// ---- the step of the hourly job ----

/**
 * When the last slice of a test failed, in this process. Such a test comes after all others at the next run: it
 * stays the one that waits longest, so one kind that never answers would else use up every run, for ever.
 */
const failedAt = new Map<string, number>();

function noteFailure(key: string, now: Date): void {
  for (const [other, at] of failedAt) if (now.getTime() - at >= DAY) failedAt.delete(other);
  failedAt.set(key, now.getTime());
}

/** Measures what is due while the time lasts; answers whether another run would find work it can do. */
async function measureDue(
  db: TenantDb,
  commit: Commit,
  actor: Actor,
  now: Date,
  left: () => number,
  signal: AbortSignal,
): Promise<{ again: boolean }> {
  const keyOf = (testId: string) => `${db.tenantId}:${testId}`;
  const failureOf = (testId: string) => failedAt.get(keyOf(testId)) ?? 0;
  /** Tests that would be asked in vain by another run too. */
  const failed = new Set<string>();
  /** Tests this run asks no more. */
  const except = new Set<string>();
  let moved = 0;
  let isTimeUp = false;

  /** One slice each in turn, until these tests have nothing due. */
  const measureAll = async (belongs: (testId: string) => boolean): Promise<void> => {
    for (;;) {
      const due = await dueTenantTests(db, now, ALL_TESTS, { except: [...except] });
      // The sort is stable: those that did not fail stay in the order in which they wait.
      const round = due.filter(belongs).sort((x, y) => failureOf(x) - failureOf(y));
      if (round.length === 0) return;
      for (const testId of round) {
        const limitMs = left();
        if (limitMs < LEAST_MS) {
          isTimeUp = true;
          return;
        }
        try {
          const slice = await measureTenantSlice(db, commit, actor, testId, now, { limitMs });
          failedAt.delete(keyOf(testId));
          moved += slice.settled + slice.postponed;
          // Its goals cannot be measured.
          if (slice.asked === 0) failed.add(testId);
          // Or its units are in the hands of another run: this one would ask again and again.
          if (slice.settled + slice.postponed === 0) except.add(testId);
        } catch (error) {
          // The run was cut off: what its commit throws then says nothing about the test.
          if (signal.aborted) {
            isTimeUp = true;
            return;
          }
          except.add(testId);
          // Others used a part of the time, so a kind that is only slow may answer in the next run, which comes
          // because there was progress. One that hangs is found out by the first run that measures nothing before it.
          if (isNoAnswer(error) && moved > 0) {
            if (failureOf(testId) > 0) failed.add(testId);
            continue;
          }
          failed.add(testId);
          noteFailure(keyOf(testId), now);
          reportFailure(error);
        }
      }
    }
  };
  await measureAll((testId) => failureOf(testId) === 0);
  if (!isTimeUp) await measureAll(() => true);

  // Without progress the next run would stand where this one stood, a second later and for ever.
  if (moved === 0) return { again: false };
  return { again: (await dueTenantTests(db, now, 1, { except: [...failed] })).length > 0 };
}

/** `forMs` is another time for a test. */
export function figuresStep({ forMs = MEASURE_MS }: { forMs?: number } = {}): TenantTickStep {
  return {
    name: 'figures',
    async run({ db, actor, signal, commit: commitOfRun }, now) {
      const commit: Commit = (_db, change) => commitOfRun(change);
      const { again } = await measureDue(db, commit, actor, now, timer(forMs, signal), signal);
      // Every open one, also when no total changed: a day may have passed, or a version was dropped.
      for (const testId of await openTenantForVerdict(db, now)) {
        if (signal.aborted) break;
        try {
          await judge(db, commit, actor, testId, now);
        } catch (error) {
          if (signal.aborted) break;
          reportFailure(error);
        }
      }
      return { again };
    },
  };
}

/**
 * Measures the due units of the tenant's tests, one slice per test in turn and the one that waits longest first,
 * and keeps the verdicts. The units say themselves where to go on, so no position is kept.
 */
export const tenantFiguresStep: TenantTickStep = figuresStep();

// ---- one test ----

/**
 * The look of the watch at a test the engine watches, after its verdict. A kind that watches itself moves its tests
 * itself, and what staff ask for would count as a move of theirs. A look that fails is reported: nothing of the
 * figures is lost, and the hourly job looks again.
 */
async function watch(
  db: TenantDb,
  commit: Commit,
  actor: Actor,
  testId: string,
  now: Date,
): Promise<void> {
  const test = await readTenantTest(db, testId);
  if (actor.staffId !== null || !test || !isOpen(test.state) || test.watchedBy !== 'engine') return;
  if (!testKind(test.kind)) return;
  try {
    await watchTenantTest(db, actor, test.id, now, (change) => commit(db, change));
  } catch (error) {
    reportFailure(error);
  }
}

/**
 * One test, now: due slices while the time lasts, then its verdict, the next move of the watch, and its report. A
 * kind may call it after it handed in totals. A kind that fails to measure is reported, and the verdict is that of the figures there are. The
 * caller checks the feature `experiments.core`.
 *
 * `opts.commit` is `commitChange`, or in a job `(_db, change) => ctx.commit(change)`.
 */
export async function tickTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  now: Date,
  opts: { commit?: Commit; signal?: AbortSignal } = {},
): Promise<TestReport> {
  mustBeAllowed(actor);
  const { commit = commitChange, signal } = opts;
  const left = timer(MEASURE_MS, signal);
  for (let i = 0; i < MOST_SLICES; i += 1) {
    const limitMs = left();
    if (limitMs < LEAST_MS) break;
    try {
      const slice = await measureTenantSlice(db, commit, actor, testId, now, { limitMs });
      if (slice.settled + slice.postponed === 0) break;
    } catch (error) {
      // Any other error is not of the kind: the caller must know that nothing was written.
      if (!(error instanceof ExperimentError)) throw error;
      // After the first slice the time was only too short for another one.
      if (i === 0 || !isNoAnswer(error)) reportFailure(error);
      break;
    }
  }
  await judge(db, commit, actor, testId, now);
  if (!signal?.aborted) await watch(db, commit, actor, testId, now);
  return tenantReportOf(db, testId, now);
}
