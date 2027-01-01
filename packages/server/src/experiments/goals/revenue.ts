// Revenue as a goal (design part 43): what a unit of a test paid in the goal's time, whether it made a
// workspace and whether it paid at all. The goals are for kinds that sell something.
//
// A kind's `measure` runs only in the platform's tick: `revenue_of` and `revenue_workspaces_of` are
// for `erp_admin`, so a process of another role gets the database's refusal, which goes through.
//
// A unit is `user:<uuid>` (a person) or a bare uuid (a company, its tenant id), taken from the unit's
// name, never from its `userId`. Any other unit is left out of the answer and so counts as null.
// Which rows belong to a unit and what they are worth is `billing/revenue-window.ts`; nothing of it
// is worked out again here, and the cut at the caps is the engine's.
import type { PlatformApi, RevenueEntry, RevenueWorkspace } from '@erp/db';
import type { DueUnit, Goal } from '@erp/experiments';
import type { Rate } from '@erp/money';
import { countedMinor, entriesOfUnit } from '../../billing/revenue-window.ts';
import { referenceRateOn } from '../../money/rates.ts';

/** The most ids one call of the two reading functions takes (`INVALID_BATCH` above). */
const MOST_IDS = 500;
const MS_PER_HOUR = 3_600_000;
const HOURS_PER_DAY = 24;
/** Seven days, in which a workspace counts for `signed_up`. */
const SIGN_UP_HOURS = 7 * HOURS_PER_DAY;
const TOLERANCE = 0.1;

/** A uuid as the database writes it; another spelling would find no row and answer a false 0. */
const UNIT = /^(user:)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

interface Known {
  unit: string;
  seenAt: string;
  /** Of a person; null for a company. */
  userId: string | null;
  /** Of a company; null for a person. */
  tenantId: string | null;
}

/** The units that are a person or a company, in groups that fit one call. */
function groupsOf(units: readonly DueUnit[]): Known[][] {
  const known: Known[] = [];
  for (const { unit, seenAt } of units) {
    const found = UNIT.exec(unit);
    if (!found) continue;
    const [, person, id] = found as unknown as [string, string | undefined, string];
    known.push({ unit, seenAt, userId: person ? id : null, tenantId: person ? null : id });
  }
  const groups: Known[][] = [];
  for (let i = 0; i < known.length; i += MOST_IDS) groups.push(known.slice(i, i + MOST_IDS));
  return groups;
}

const idsOf = (group: readonly Known[], of: 'userId' | 'tenantId'): string[] => [
  ...new Set(group.flatMap((u) => u[of] ?? [])),
];

/** The entries of each unit, read with one call for each group. */
async function eachUnit(
  platform: PlatformApi,
  units: readonly DueUnit[],
  take: (unit: Known, entries: RevenueEntry[]) => void | Promise<void>,
): Promise<void> {
  for (const group of groupsOf(units)) {
    const entries = await platform.revenue_of(idsOf(group, 'userId'), idsOf(group, 'tenantId'));
    for (const unit of group) await take(unit, entriesOfUnit(entries, unit));
  }
}

/** Whether `time` lies in the goal's time: from `seenAt` to `afterHours` later, both ends counted. */
function within(time: string, seenAt: string, afterHours: number): boolean {
  const since = Date.parse(time) - Date.parse(seenAt);
  return since >= 0 && since <= afterHours * MS_PER_HOUR;
}

/**
 * What each unit paid in the goal's days, in minor units of the goal's currency; null while a rate
 * is missing.
 *
 * Known limit: a unit that is a company counts 0 from the day the company is deleted, also what it
 * paid before, because its rows lose its id. Where the automatic deletion is on, a company that was closed
 * or whose subscription ended is deleted 90 days after its last paid day or its closing, and a trial that
 * never paid 30 days after its closing (`platform_api.workspace_end`): after the days of a goal such as
 * `revenue_60d`, but staff can delete a closed one sooner. A person keeps what its
 * deleted companies paid. So a kind with a goal of revenue or `paid` takes persons as units; one with
 * companies as units must know that the companies that left read as if they never paid.
 */
export async function measureRevenue(
  platform: PlatformApi,
  goal: Goal,
  units: readonly DueUnit[],
): Promise<ReadonlyMap<string, number | null>> {
  const { afterHours, currency } = goal;
  if (currency === null) throw new TypeError('measureRevenue: the goal has no currency');
  const values = new Map<string, number | null>();
  // Asked once for each currency and day.
  const rates = new Map<string, Rate | null>();
  await eachUnit(platform, units, async ({ unit, seenAt }, entries) => {
    const window = { seenAt, afterHours, currency };
    // `countedMinor` says which rates it needs, one more each time round: a row outside the goal's
    // days needs none, and a company may have years of them.
    for (;;) {
      const missing: { name: string; from: string; day: string }[] = [];
      const value = countedMinor(entries, window, (from, day) => {
        const name = `${from} ${day}`;
        const rate = rates.get(name);
        if (rate === undefined) missing.push({ name, from, day });
        return rate ?? null;
      });
      if (missing.length === 0) {
        values.set(unit, value);
        return;
      }
      for (const { name, from, day } of missing) {
        rates.set(name, await referenceRateOn(platform, from, currency, day));
      }
    }
  });
  return values;
}

/** 1 when an entry above 0 of the unit was paid in the goal's time, else 0; the limit of `measureRevenue` too. */
export async function measurePaid(
  platform: PlatformApi,
  goal: Goal,
  units: readonly DueUnit[],
): Promise<ReadonlyMap<string, number | null>> {
  const values = new Map<string, number | null>();
  await eachUnit(platform, units, ({ unit, seenAt }, entries) => {
    const paid = entries.some(
      (e) => e.amountMinor > 0 && within(e.paidAt, seenAt, goal.afterHours),
    );
    values.set(unit, paid ? 1 : 0);
  });
  return values;
}

/**
 * 1 when the person made a workspace in the goal's time, else 0; a company is one, so 1. A person
 * whose workspace is deleted before this reads it, and never paid, counts 0: nothing names it any more.
 */
export async function measureSignedUp(
  platform: PlatformApi,
  goal: Goal,
  units: readonly DueUnit[],
): Promise<ReadonlyMap<string, number | null>> {
  const values = new Map<string, number | null>();
  for (const group of groupsOf(units)) {
    const userIds = idsOf(group, 'userId');
    const made: RevenueWorkspace[] =
      userIds.length === 0 ? [] : await platform.revenue_workspaces_of(userIds);
    for (const { unit, seenAt, userId } of group) {
      const signedUp =
        userId === null ||
        made.some((w) => w.userId === userId && within(w.signedUpAt, seenAt, goal.afterHours));
      values.set(unit, signedUp ? 1 : 0);
    }
  }
  return values;
}

/**
 * The winner goal of days `days`: what a unit paid, read after those days and the longest trial
 * among the versions. For a kind whose units are persons: see the limit at `measureRevenue`.
 */
export function revenueGoal(input: {
  days: number;
  longestTrialDays: number;
  currency: string;
  baseline: number;
  capMinor: number;
  uncutCapMinor: number;
  uncutBaseline: number;
  tolerance?: number;
}): Goal {
  return {
    key: `revenue_${input.days}d`,
    measure: 'amount',
    better: 'more',
    role: 'winner',
    afterHours: (input.days + input.longestTrialDays) * HOURS_PER_DAY,
    baseline: input.baseline,
    capMinor: input.capMinor,
    uncutCapMinor: input.uncutCapMinor,
    uncutBaseline: input.uncutBaseline,
    currency: input.currency,
    tolerance: input.tolerance ?? TOLERANCE,
  };
}

/** Whether `goal` is one that `revenueGoal` makes, whose values are those of `measureRevenue`. */
export const isRevenueGoal = ({ key, measure, currency }: Goal): boolean =>
  measure === 'amount' && currency !== null && /^revenue_\d+d$/.test(key);

function shownShare(key: string, afterHours: number, baseline: number): Goal {
  return {
    key,
    measure: 'share',
    better: 'more',
    role: 'shown',
    afterHours,
    baseline,
    capMinor: null,
    uncutCapMinor: null,
    uncutBaseline: null,
    currency: null,
    tolerance: TOLERANCE,
  };
}

/** Shown only: whether the unit made a workspace within 7 days. */
export function signedUpGoal(baseline: number): Goal {
  return shownShare('signed_up', SIGN_UP_HOURS, baseline);
}

/** Shown only: whether the unit paid at all; `afterHours` is that of the revenue goal. */
export function paidGoal(afterHours: number, baseline: number): Goal {
  return shownShare('paid', afterHours, baseline);
}
