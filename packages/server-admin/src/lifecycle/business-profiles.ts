// The hourly part `businessProfiles` of the lifecycle tick (`LIFECYCLE_HOURLY`; Q41.2304 point 3): a
// closed tenant has no jobs, so nothing of its own deletes what was read of its Google Business
// Profile. `tenants.close` does that, but a trial is also closed by `platform_api.billing_advance`,
// the second deletion of a closing can fail, and a run can write late. So every closed tenant is
// looked at again, whichever way it was closed: one read each when nothing is there.
//
// In order of id, at most BATCH an hour, from the place in the job cursor
// `<prefix>.business-profiles`; it starts over at the end. The place is written after the work: a
// tick that is killed looks at the same tenants again.
import { authDb, TenantNotFoundError } from '@erp/db';
import { forgetBusinessProfile } from '@erp/server/advertising/business-profile';
import { readCursor, updateCursor } from '../fleet/cursors.ts';
import type { LifecyclePartContext, LifecyclePartReport, LifecyclePartRun } from './operations.ts';

/** Closed tenants looked at per run at most. */
export const BATCH = 200;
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

export const businessProfilesCursor = (prefix: string): string => `${prefix}.business-profiles`;

/** The part with a seam for the list of closed tenants; the tick's default is `businessProfiles`. */
export function createBusinessProfiles(deps: { closed?: ClosedTenants } = {}): LifecyclePartRun {
  const closed = deps.closed ?? closedTenants;
  return async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const cursor = businessProfilesCursor(ctx.cursorPrefix);
    const stored = (await readCursor(cursor))?.after;
    let after = typeof stored === 'string' && UUID.test(stored) ? stored : null;
    const ids = await closed(after, BATCH, ctx.tenantIds ?? null);
    const counts = { looked: 0, forgotten: 0, gone: 0, failed: 0 };
    let stopped = false;
    for (const id of ids) {
      if (ctx.left() < RESERVE_MS) {
        stopped = true;
        break;
      }
      counts.looked += 1;
      try {
        if (await forgetBusinessProfile(id, ACTOR)) counts.forgotten += 1;
      } catch (error) {
        // Looked at again when the walk comes round; its error can hold data, so it is only counted.
        counts[error instanceof TenantNotFoundError ? 'gone' : 'failed'] += 1;
      }
      after = id;
    }
    if (!stopped && ids.length < BATCH) after = null;
    await updateCursor(cursor, () => ({ after }));
    return {
      ran: true,
      units: counts.forgotten,
      detail: { ...counts, ...(stopped ? { stopped: 'budget' } : {}) },
    };
  };
}

export const businessProfiles: LifecyclePartRun = createBusinessProfiles();
