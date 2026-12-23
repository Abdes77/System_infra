// What runs in an advertising account (docs/design/part-41.md, Q41.1306): this file alone decides
// which campaigns count as running, how they stand once everything in flight has ended, and which
// sum is noted. Pure: the caller reads the rows.
import { type PaceInput, type PaceItem, slowStartUntil } from '../pace.ts';
import { GAP_MS, instant, sumAgo } from './pace-sums.ts';
import type { SumEntry } from './types.ts';

/** One campaign as the mirror holds it: what is confirmed. */
export interface PaceCampaign {
  id: string;
  ours: boolean;
  active: boolean;
  /** Paused by a safety change, and named by the plan version that runs. */
  heldBySafety: boolean;
  /** Null: unknown. */
  dailyMinor: number | null;
  /** Null: none. */
  endDay: string | null;
}
/** One change of a campaign; `in_flight`: sent, its end not known. Changes that were not sent are not passed. */
export interface PaceChange {
  campaignId: string;
  to: { active: boolean } | { dailyMinor: number } | { endDay: string | null };
  state: 'in_flight' | 'applied';
  sentAt: string;
  /** A budget above the one the mirror held when it was claimed. */
  raise: boolean;
}
export interface PaceRows {
  now: string;
  /** Today in the account's zone. */
  today: string;
  fullDailyMinor: number;
  firstActiveAt: string | null;
  campaigns: readonly PaceCampaign[];
  /** In flight, and applied raises of the last 48 hours. */
  changes: readonly PaceChange[];
  sums: readonly SumEntry[];
}
export interface PaceState {
  /**
   * False: a campaign of ours that runs has no known budget, or something is in flight for a
   * campaign that is not listed. The guard refuses every raise then, and no sum is noted.
   */
  known: boolean;
  /** What is in flight at the higher amount: a start, a raise, an end day that lets a campaign run again count; a pause or a cut does not yet. */
  pace: PaceInput;
  /** The same items once everything in flight has ended at the lower amount. */
  settled: PaceItem[];
  /** The sum to note: confirmed state only. A pause or cut in flight still runs as before; a start, raise or end day in flight does not count. */
  runningMinor: number;
}

export function paceState(rows: PaceRows): PaceState {
  const { now, fullDailyMinor, firstActiveAt } = rows;
  const today = day(rows.today, 'today');
  const open = (end: string | null) => end === null || day(end, 'endDay') >= today;
  const flying = rows.changes.filter((change) => change.state === 'in_flight');
  const listed = new Set(rows.campaigns.map((campaign) => campaign.id));

  let known = flying.every((change) => listed.has(change.campaignId));
  const items: PaceItem[] = [];
  const settled: PaceItem[] = [];
  let runningMinor = 0;
  for (const campaign of rows.campaigns) {
    if (!campaign.ours) continue;
    const { id, endDay } = campaign;
    const states: boolean[] = [];
    const budgets = [campaign.dailyMinor ?? 0];
    const ends = [endDay];
    for (const { campaignId, to } of flying) {
      if (campaignId !== id) continue;
      if ('active' in to) states.push(to.active);
      else if ('dailyMinor' in to) budgets.push(to.dailyMinor);
      else ends.push(to.endDay);
    }
    const on = campaign.active || campaign.heldBySafety;
    // A pause in flight keeps a campaign that runs in the sum until it is confirmed. It never makes a
    // paused one count: else a pause of a paused campaign would let its start pass unjudged, as
    // "running already".
    const most = (on || states.includes(true)) && ends.some(open);
    const least = on && !states.includes(false) && ends.every(open);
    if (most && campaign.dailyMinor === null) known = false;
    if (on && open(endDay)) runningMinor += campaign.dailyMinor ?? 0;

    const raises = rows.changes.filter((change) => change.raise && change.campaignId === id);
    const applied = raises.filter((change) => change.state === 'applied');
    items.push({
      id,
      active: most,
      dailyMinor: Math.max(...budgets),
      lastRaiseAt: lastRaise(raises, now),
    });
    settled.push({
      id,
      active: least,
      dailyMinor: Math.min(...budgets),
      lastRaiseAt: lastRaise(applied, now),
    });
  }
  if (!Number.isSafeInteger(runningMinor)) throw new RangeError('pace: wrong dailyMinor');

  const pace = { now, fullDailyMinor, firstActiveAt, items, ...sumAgo(rows.sums, now) };
  // `pace.ts` checks every member of what it reads, also for a caller that only notes the sum.
  slowStartUntil(pace);
  slowStartUntil({ ...pace, items: settled });
  return { known, pace, settled, runningMinor };
}

/** When the last of these raises was sent; null: none in the last 48 hours. */
function lastRaise(raises: readonly PaceChange[], now: string): string | null {
  const ago = instant(now, 'now') - GAP_MS;
  let last: { at: number; text: string } | null = null;
  for (const { sentAt } of raises) {
    const at = instant(sentAt, 'sentAt');
    if (at > ago && (last === null || at > last.at)) last = { at, text: sentAt };
  }
  return last?.text ?? null;
}

/** Days are compared as texts, so only the full form is a day. */
function day(text: string, member: string): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(text)) throw new RangeError(`pace: wrong ${member}`);
  return text;
}
