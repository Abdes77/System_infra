// The part `sites` of the fleet tick (track TWS12, step TWS12S07b): what is kept of the websites only
// for a time. Once a day the e-mail address of a report after 90 days and the report itself after 24
// months, open or done; once an hour the numbers of the websites after 72 hours. In batches, within the
// tick's budget, by the clock of the database.
//
// A day or an hour counts as done only after its last batch: a tick that runs out of time or is killed
// goes on with the next one. Nothing is claimed before, for two ticks at once do no harm: each batch
// takes rows no other holds, and a row cannot be cleaned twice.
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { type CursorDbOption, claimSlot, readCursor } from '../fleet/cursors.ts';
import type { FleetContext, FleetPart } from '../fleet/tick.ts';
import { REPORT_EMAIL_DAYS, REPORT_MONTHS } from './reports.ts';

/** The most rows one statement changes. */
export const SITES_BATCH = 1_000;
/** The numbers of the websites are kept this many hours. */
export const MEASURE_HOURS = 72;

interface Cleaning {
  name: 'emails' | 'reports' | 'measures';
  /** Changes at most `$1` rows. */
  text: string;
  params: readonly unknown[];
}

const changed = (statement: string): string =>
  `with gone as (${statement} returning 1) select count(*)::int as n from gone`;

// Both states are named so that the index on state and time serves.
const DAILY: readonly Cleaning[] = [
  // The whole row first: its address needs no emptying then.
  {
    name: 'reports',
    text: changed(
      `delete from platform.site_reports where id = any(array(
         select r.id from platform.site_reports r
          where r.state in ('open', 'done') and r.at < now() - make_interval(months => $2::int)
          order by r.at limit $1::int for update skip locked))`,
    ),
    params: [REPORT_MONTHS],
  },
  {
    name: 'emails',
    text: changed(
      `update platform.site_reports set email = null where id = any(array(
         select r.id from platform.site_reports r
          where r.state in ('open', 'done') and r.email is not null and r.at < now() - make_interval(days => $2::int)
          order by r.at limit $1::int for update skip locked))`,
    ),
    params: [REPORT_EMAIL_DAYS],
  },
];
const HOURLY: readonly Cleaning[] = [
  {
    name: 'measures',
    text: changed(
      `delete from platform.site_measures where ctid = any(array(
         select m.ctid from platform.site_measures m
          where m.hour < now() - make_interval(hours => $2::int)
          limit $1::int for update skip locked))`,
    ),
    params: [MEASURE_HOURS],
  },
];

export function sitesPart(deps: { batch?: number } & CursorDbOption = {}): FleetPart {
  const batch = deps.batch ?? SITES_BATCH;
  return {
    name: 'sites',
    async run(ctx: FleetContext) {
      const db: SqlRunner | AuthDb = deps.db ?? authDb('admin');
      const counts: Record<string, number> = {};
      let ran = false;
      let stopped = false;
      const time = ctx.now.toISOString();
      for (const [cursor, slot, cleanings] of [
        ['sites', time.slice(0, 10), DAILY],
        ['sites_measures', time.slice(0, 13), HOURLY],
      ] as const) {
        const name = `${ctx.cursorPrefix}.${cursor}`;
        const before = (await readCursor(name, deps))?.slot;
        if (typeof before === 'string' && before >= slot) continue;
        for (const { name: what, text, params } of cleanings) {
          for (let left = true; left && !stopped; ) {
            // The first batch of a tick always runs, so that one short of time every time gets on.
            if (ran && ctx.left() < FLEET_STOP_MARGIN_MS) {
              stopped = true;
              break;
            }
            const [row] = await db.query<{ n: number }>(text, [batch, ...params]);
            ran = true;
            counts[what] = (counts[what] ?? 0) + (row?.n ?? 0);
            left = row?.n === batch;
          }
        }
        if (stopped) break;
        await claimSlot(name, slot, deps);
      }
      return {
        ran,
        units: Object.values(counts).reduce((sum, n) => sum + n, 0),
        ...(ran || stopped
          ? { detail: { ...counts, ...(stopped ? { stopped: STOPPED_FOR_BUDGET } : {}) } }
          : {}),
      };
    },
  };
}
