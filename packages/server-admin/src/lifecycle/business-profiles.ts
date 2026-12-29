// The hourly part `businessProfiles` of the lifecycle tick (`LIFECYCLE_HOURLY`; Q41.2304 point 3): a
// closed tenant has no jobs, so nothing of its own deletes what was read of its Google Business
// Profile. `tenants.close` does that, but a trial is also closed by `platform_api.billing_advance`,
// the second deletion of a closing can fail, and a run can write late. So every closed tenant is
// looked at again, whichever way it was closed: one read each when nothing is there.
//
// How old a row can get: Google allows 30 days, and the daily job of an open tenant leaves a row until
// day 29, so a tenant closed on that day has one day left, however many tenants were closed before it.
// Hence two walks, each with its place in the job cursor `<prefix>.business-profiles`:
//   1 `closing`: the tenants in the order they were closed, at most CLOSING_BATCH an hour. At its end
//     the place goes back to LOOK_BACK_MS ago, so for a day a tenant is looked at every hour: that
//     heals a deletion that failed, finds what a run wrote late, and passes over no closing that was
//     committed after a later one.
//   2 `after`: all closed tenants in order of id, at most BATCH an hour; it starts over at the end.
// The places are written after the work: a tick that is killed looks at the same tenants again.
import { authDb, TenantNotFoundError } from '@erp/db';
import { forgetBusinessProfile } from '@erp/server/advertising/business-profile';
import { readCursor, updateCursor } from '../fleet/cursors.ts';
import type { LifecyclePartContext, LifecyclePartReport, LifecyclePartRun } from './operations.ts';

/** Closed tenants looked at per run at most by the walk in order of id. */
export const BATCH = 200;
/** The same for the walk in the order of closing: 5,000 closed at once are done in 10 runs. */
export const CLOSING_BATCH = 500;
/** How long after its closing a tenant is looked at every hour. */
export const LOOK_BACK_MS = 24 * 3_600_000;
/** With less time left than this no other tenant is begun. */
const RESERVE_MS = 1_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTOR = { userId: null, staffId: null, requestId: 'lifecycle:business-profiles' };

/** The next closed tenants in order of id, after `after` (null: from the start). */
export type ClosedTenants = (
  after: string | null,
  limit: number,
  only: readonly string[] | null,
) => Promise<string[]>;

const closedTenants: ClosedTenants = async (after, limit, only) => {
  const rows = await authDb('admin').query<{ id: string }>(
    `select id::text as id from platform.tenants
      where status = 'closed' and ($1::uuid is null or id > $1::uuid)
        and ($3::uuid[] is null or id = any($3::uuid[]))
      order by status, id limit $2`,
    [after, limit, only === null ? null : [...only]],
  );
  return rows.map((row) => row.id);
};

/** A place in the order of closing: the time in UTC with microseconds, then the id. */
export interface Closing {
  at: string;
  id: string;
}
/** The next closed tenants in the order they were closed, after `after` (null: from the first). */
export type ClosingTenants = (
  after: Closing | null,
  limit: number,
  only: readonly string[] | null,
) => Promise<Closing[]>;

// `closed_at` is null only until `autoDeletions`, an earlier part of the same tick, has set it.
const closingTenants: ClosingTenants = (after, limit, only) =>
  authDb('admin').query<Closing & Record<string, unknown>>(
    `select id::text as id,
            to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from platform.tenants
      where status = 'closed' and closed_at is not null
        and ($1::timestamptz is null or (closed_at, id) > ($1::timestamptz, $2::uuid))
        and ($4::uuid[] is null or id = any($4::uuid[]))
      order by closed_at, id limit $3`,
    [after?.at ?? null, after?.id ?? null, limit, only === null ? null : [...only]],
  );

const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/** The stored place in the order of closing; null when there is none that can be read. */
function closingOf(stored: unknown): Closing | null {
  const { at, id } = (stored ?? {}) as Partial<Record<keyof Closing, unknown>>;
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return null;
  return typeof id === 'string' && UUID.test(id) ? { at, id } : null;
}

export const businessProfilesCursor = (prefix: string): string => `${prefix}.business-profiles`;

/** The part with seams for the lists of closed tenants; the tick's default is `businessProfiles`. */
export function createBusinessProfiles(
  deps: { closed?: ClosedTenants; closing?: ClosingTenants } = {},
): LifecyclePartRun {
  const closed = deps.closed ?? closedTenants;
  const closing = deps.closing ?? closingTenants;
  return async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const cursor = businessProfilesCursor(ctx.cursorPrefix);
    const only = ctx.tenantIds ?? null;
    const stored = await readCursor(cursor);
    let after = typeof stored?.after === 'string' && UUID.test(stored.after) ? stored.after : null;
    let place = closingOf(stored?.closing);
    const counts = { looked: 0, forgotten: 0, gone: 0, failed: 0 };
    const seen = new Set<string>();
    let stopped = false;
    /** Looks at one tenant, once per run; false: there is no time left. */
    const look = async (id: string): Promise<boolean> => {
      if (seen.has(id)) return true;
      if (ctx.left() < RESERVE_MS) {
        stopped = true;
        return false;
      }
      seen.add(id);
      counts.looked += 1;
      try {
        if (await forgetBusinessProfile(id, ACTOR)) counts.forgotten += 1;
      } catch (error) {
        // Looked at again at the next run or round; its error can hold data, so it is only counted.
        counts[error instanceof TenantNotFoundError ? 'gone' : 'failed'] += 1;
      }
      return true;
    };

    const justClosed = await closing(place, CLOSING_BATCH, only);
    for (const next of justClosed) {
      if (!(await look(next.id))) break;
      place = { at: next.at, id: next.id };
    }
    if (!stopped && justClosed.length < CLOSING_BATCH) {
      place = { at: new Date(ctx.now.getTime() - LOOK_BACK_MS).toISOString(), id: FIRST_ID };
    }

    if (!stopped) {
      const ids = await closed(after, BATCH, only);
      for (const id of ids) {
        if (!(await look(id))) break;
        after = id;
      }
      if (!stopped && ids.length < BATCH) after = null;
    }
    await updateCursor(cursor, () => ({ after, closing: place }));
    return {
      ran: true,
      units: counts.forgotten,
      detail: { ...counts, ...(stopped ? { stopped: 'budget' } : {}) },
    };
  };
}

export const businessProfiles: LifecyclePartRun = createBusinessProfiles();
