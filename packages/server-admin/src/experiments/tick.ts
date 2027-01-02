// The fleet part `experiments` (design part 43, 7.6): the platform's work for the tests, as steps of
// one part under one lease. A step is one file and one line in `PLATFORM_TICK_STEPS`. A tenant's own
// tests have an hourly job of their own (`@erp/server/experiments`, tenant-tick.ts); here is what
// that job cannot do, because it does not run for a tenant without the feature.
import { newId } from '@erp/db/id';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { type CursorDbOption, releaseLease, takeLease } from '../fleet/cursors.ts';
import type { FleetPart, FleetPartReport } from '../fleet/tick.ts';
import type { LeftOut } from '../fleet/unreached.ts';
import { closingStep } from './close.ts';
import { dueUnitsStep, verdictsStep } from './figures.ts';
import { endingAt, leaving, leftOf } from './pace.ts';
import { mendIndexStep } from './steps/mend-index.ts';
import { purgeUnitsStep } from './steps/purge-units.ts';
import { recheckStep } from './steps/recheck.ts';
import { returnsStep } from './steps/returns.ts';
import { upkeepStep } from './steps/upkeep.ts';
import { watchStep } from './steps/watch.ts';
import { reportFailure } from './walk.ts';

/** Longer than any tick works; a process that was killed holds the part up for so long. */
const LEASE_SECONDS = 120;

export interface PlatformTickStep {
  name: string;
  /**
   * `left`: the milliseconds of the budget still free; no unit of work begins with less than
   * `FLEET_STOP_MARGIN_MS`. A step's own cursors begin with `<cursorPrefix>.experiments.`.
   */
  run(ctx: {
    now: Date;
    left(): number;
    /** Seam: only these tenants. */
    tenantIds?: readonly string[];
    /** Seam: only the platform's tests of these kinds; see `kindsOf` in walk.ts. */
    kinds?: readonly string[];
    cursorPrefix: string;
    /** Told each tenant database that was left out because this process does not reach it. */
    leftOut?: LeftOut;
  }): Promise<{ units: number; stopped?: 'budget' }>;
}

/**
 * What the figures leave above the margin, because a kind that never answers takes all it may: `verdicts` to
 * `recheck` and `watch`, `due-units` to those and to `verdicts`.
 */
const FOR_THE_WATCH_MS = 2_000;
const FOR_VERDICTS_TOO_MS = FOR_THE_WATCH_MS + 1_000;

/** The step with so much less of the budget: the steps after it have that at least. */
const stepLeaving = (ms: number, step: PlatformTickStep): PlatformTickStep => ({
  name: step.name,
  run: (ctx) => step.run(leaving(ctx, ms)),
});

/**
 * The due units of 200 open tests take 0.6 to 1.3 s when each test has its slice in each tick: a slice of two units
 * costs as many statements as one of 500, and a commit. So they end when the tick has had `DUE_UNTIL_MS`, but not
 * before eight slices (the step asks before and after each). The next tick begins with the units that wait longest,
 * so a result that is 14 days old comes some ticks later at most, and in fewer slices.
 */
const DUE_UNTIL_MS = 750;
const DUE_LEAST_ASKS = 2 * 8;
const dueUnitsInTurn: PlatformTickStep = {
  name: dueUnitsStep.name,
  run: (ctx) => dueUnitsStep.run(endingAt(ctx, DUE_UNTIL_MS, DUE_LEAST_ASKS)),
};

/**
 * The steps in the order they run: `returns`, the returns that are wanted; `closing`; the results of due
 * units, then the verdicts, so that the watch decides on the newest figures and on split counts that are
 * kept; `recheck`, the open tests of a kind whose list of limits is a newer one; `watch`, the next move of
 * each open test and then the confirmation that somebody watches; old units; the upkeep of tenants without
 * the feature; the index rows of every tenant put right. That one stays last: it reads them all and takes
 * what is left of the budget, and no return and no confirmation may wait for it. How they share the 2 seconds
 * a tick may take says pace.ts.
 */
export const PLATFORM_TICK_STEPS: readonly PlatformTickStep[] = [
  returnsStep,
  closingStep,
  stepLeaving(FOR_VERDICTS_TOO_MS, dueUnitsInTurn),
  stepLeaving(FOR_THE_WATCH_MS, verdictsStep),
  recheckStep,
  watchStep,
  purgeUnitsStep,
  upkeepStep,
  mendIndexStep,
];

/**
 * The part: each step's units under its name in `detail`, and under `error` the step and code of
 * each that failed. A step that fails is reported and the next one runs.
 */
export function experimentsPart(
  deps: { steps?: readonly PlatformTickStep[] } & CursorDbOption = {},
): FleetPart {
  const { steps = PLATFORM_TICK_STEPS, ...db } = deps;
  return {
    name: 'experiments',
    async run(ctx) {
      const lease = `${ctx.cursorPrefix}.experiments`;
      const holder = newId();
      if (!(await takeLease(lease, holder, { ...db, now: ctx.now, seconds: LEASE_SECONDS }))) {
        return { ran: false, units: 0 };
      }
      const detail: NonNullable<FleetPartReport['detail']> = {};
      const errors: string[] = [];
      let units = 0;
      try {
        for (const step of steps) {
          // The first of these questions begins the time of the tick (pace.ts).
          if (leftOf(ctx) < FLEET_STOP_MARGIN_MS) {
            detail.stopped = STOPPED_FOR_BUDGET;
            break;
          }
          try {
            const done = await step.run(ctx);
            detail[step.name] = done.units;
            units += done.units;
            if (done.stopped) detail.stopped = STOPPED_FOR_BUDGET;
          } catch (error) {
            errors.push(`${step.name}:${reportFailure(error, step.name)}`);
          }
        }
      } finally {
        await releaseLease(lease, holder, db);
      }
      if (errors.length > 0) detail.error = errors.join(' ');
      return { ran: true, units, detail };
    },
  };
}
