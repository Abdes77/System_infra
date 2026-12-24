// The fleet part `experiments` (design part 43, 7.6): the platform's work for the tests, as steps of
// one part under one lease. A step is one file and one line in `PLATFORM_TICK_STEPS`. A tenant's own
// tests have an hourly job of their own (`@erp/server/experiments`, tenant-tick.ts); here is what
// that job cannot do, because it does not run for a tenant without the feature.
import { newId } from '@erp/db/id';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { type CursorDbOption, releaseLease, takeLease } from '../fleet/cursors.ts';
import type { FleetPart, FleetPartReport } from '../fleet/tick.ts';
import { closingStep } from './close.ts';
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
  }): Promise<{ units: number; stopped?: 'budget' }>;
}

/**
 * The steps in the order they run: `returns`, the returns that are wanted; `closing`; `recheck`, the
 * open tests of a kind whose list of limits is a newer one; `watch`, the next move of each open test and
 * then the confirmation that somebody watches; due units, then verdicts (TAB2); old units; the upkeep of
 * tenants without the feature; the index rows of every tenant put right. That one stays last: it reads
 * them all and takes what is left of the budget, and no return and no confirmation may wait for it.
 */
export const PLATFORM_TICK_STEPS: readonly PlatformTickStep[] = [
  returnsStep,
  closingStep,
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
          if (ctx.left() < FLEET_STOP_MARGIN_MS) {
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
