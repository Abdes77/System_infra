// What our whole app sent to each advertising platform, kept for staff (track TADO, TADOS05,
// autobuild/SPEC.md Q41.1930). `platform.ads_pace` counts it in windows of one second and forgets
// a window after an hour; the fleet part `adsQuota` adds them up into `platform.ads_quota_slots`,
// one row per platform and 10 minutes, kept for 35 days. A platform nothing was sent to has a row
// with 0; a slot no tick reached in time has no row, and `quotaOf` counts it as a gap.
//
// No slot is written too low for good:
// - A slot is added up only when it ended at least a minute ago by `now()`, the start of the
//   transaction and so never later than what the statement sees: every count of its windows that
//   took less than that minute to commit is in it.
// - It is added up only when it began at most 50 minutes ago by `clock_timestamp()`, read after the
//   statement's view of the table was taken. The clean-up of `ads_pace_take` removes windows older
//   than an hour, so none of the slot was gone from that view. With `now()` here a statement held up
//   between its start and its view could add up what the clean-up had left.
// - Of two runs at once the higher values stay.
// Both are the database's clock, the one that named the windows; the tick's `now` is not used.
//
// It counts requests, a lower bound of what a platform counts (Google counts operations). It reads
// and writes platform tables only and names no tenant.
import { type AdsPlatformKey, authDb, type SqlRunner } from '@erp/db';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from './budget.ts';
import type { CursorDbOption } from './cursors.ts';
import type { FleetPart } from './tick.ts';

export type QuotaPlatform = Exclude<AdsPlatformKey, 'amazon'>;

/** The platforms that are built: those of `ADS_APP_RATE` (server, `advertising/transport/pacing.ts`). */
export const QUOTA_PLATFORMS: readonly QuotaPlatform[] = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
];

/**
 * The bucket in which `takeSlot` of `pacing.ts` counts every request of the app, in windows of one
 * second. Under its test prefix the name is another one, which is not counted here.
 */
export const QUOTA_BUCKET = 'app';

/** Rows whose slot began longer ago than this are deleted. */
export const QUOTA_KEEP_DAYS = 35;

const MINUTE_MS = 60_000;
const SLOT_MS = 10 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
/**
 * A slot without a row counts as a gap once it ended this long ago: it can be written a minute after
 * its end, by the next tick, and the caller's clock is not the database's.
 */
const GAP_AFTER_MS = 5 * MINUTE_MS;

/** Adds up the slots of one platform that are due and have no row; answers those it wrote. */
const WRITE_SLOTS = `
  with due as materialized (
    select s.slot
      from generate_series(
             date_bin('10 minutes', now(), to_timestamp(0)) - interval '50 minutes',
             now(),
             interval '10 minutes') as s(slot)
     where s.slot + interval '10 minutes' <= now() - interval '1 minute'
       and s.slot >= clock_timestamp() - interval '50 minutes'
       and not exists (
             select 1 from platform.ads_quota_slots q
              where q.platform = $1::text and q.slot = s.slot)
  )
  insert into platform.ads_quota_slots as kept (platform, slot, used, peak)
  select $1::text, d.slot, coalesce(sum(p.used), 0), coalesce(max(p.used), 0)
    from due d
    left join platform.ads_pace p
      on p.platform = $1::text and p.bucket = $2::text
     and p.window_start >= d.slot and p.window_start < d.slot + interval '10 minutes'
   group by d.slot
   order by d.slot
  on conflict (platform, slot) do update
     set used = greatest(kept.used, excluded.used),
         peak = greatest(kept.peak, excluded.peak),
         updated_at = now()
   where excluded.used > kept.used or excluded.peak > kept.peak
  returning 1 as one`;

const DELETE_OLD = `
  delete from platform.ads_quota_slots
   where platform = any($1::text[]) and slot < now() - make_interval(days => $2::int)
  returning 1 as one`;

/**
 * The fleet part `adsQuota`: one statement per platform, each a transaction of its own, then the
 * clean-up. It takes no claim: a repeat, a second run at the same time and the run after a kill
 * find the slots that still have no row. `units` is the number of rows written.
 */
export function adsQuotaPart(deps: CursorDbOption = {}): FleetPart {
  return {
    name: 'adsQuota',
    async run(ctx) {
      const db = deps.db ?? authDb('admin');
      let written = 0;
      let deleted = 0;
      const report = (stopped: boolean) => ({
        ran: written + deleted > 0,
        units: written,
        detail: { deleted, ...(stopped ? { stopped: STOPPED_FOR_BUDGET } : {}) },
      });
      for (const platform of QUOTA_PLATFORMS) {
        if (ctx.left() < FLEET_STOP_MARGIN_MS) return report(true);
        written += (await db.query(WRITE_SLOTS, [platform, QUOTA_BUCKET])).length;
      }
      if (ctx.left() < FLEET_STOP_MARGIN_MS) return report(true);
      deleted = (await db.query(DELETE_OLD, [QUOTA_PLATFORMS, QUOTA_KEEP_DAYS])).length;
      return report(false);
    },
  };
}

export interface AdsQuota {
  /** Requests of the slots that began in the last 24 hours; what a gap held is not in it. */
  used24h: number;
  /** The most requests in one second of them. */
  peakPerSecond: number;
  /** Slots that began in the last 24 hours, ended at least 5 minutes ago and have no row. */
  gaps: number;
}

/** What was sent to each platform in the 24 hours before `now`, every platform of the five. */
export async function quotaOf(db: SqlRunner, now: Date): Promise<Record<QuotaPlatform, AdsQuota>> {
  const first = Math.ceil((now.getTime() - DAY_MS) / SLOT_MS) * SLOT_MS;
  const last = Math.floor((now.getTime() - GAP_AFTER_MS) / SLOT_MS) * SLOT_MS - SLOT_MS;
  const expected = (last - first) / SLOT_MS + 1;
  const rows = await db.query<{
    platform: QuotaPlatform;
    used: string;
    peak: number;
    present: number;
  }>(
    `select platform, sum(used)::text as used, max(peak) as peak,
            (count(*) filter (where slot <= $3::timestamptz))::int as present
       from platform.ads_quota_slots
      where platform = any($1::text[]) and slot >= $2::timestamptz and slot <= $4::timestamptz
      group by platform`,
    [
      QUOTA_PLATFORMS,
      new Date(first).toISOString(),
      new Date(last).toISOString(),
      now.toISOString(),
    ],
  );
  const found = new Map(rows.map((row) => [row.platform, row]));
  const quota = (platform: QuotaPlatform): AdsQuota => {
    const row = found.get(platform);
    return {
      used24h: Number(row?.used ?? 0),
      peakPerSecond: row?.peak ?? 0,
      gaps: expected - (row?.present ?? 0),
    };
  };
  return {
    google: quota('google'),
    meta: quota('meta'),
    microsoft: quota('microsoft'),
    tiktok: quota('tiktok'),
    linkedin: quota('linkedin'),
  };
}
