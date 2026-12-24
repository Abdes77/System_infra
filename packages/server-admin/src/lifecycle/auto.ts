// The automatic deletion of closed tenants (track T11F, docs/design/part-11.md 2.12; owner B4 in
// docs/REQUIREMENTS.md section 9): the hourly part `autoDeletions` of the lifecycle tick
// (`LIFECYCLE_HOURLY`). Only status `closed` starts it: an `active` tenant, and any billing state
// (non-payment never deletes data), is never read as due.
//
// Each run, within the tenants of the seam, on the tick's time `now`:
//   1 a `closed` tenant whose `closed_at` is null gets `closed_at = now` (it counts from then);
//   2 a `queued` automatic deletion whose tenant is not `closed`, or was closed again after the
//     operation was made (reopened in between), is `cancelled` with `not_closed`;
//   3 each `closed` tenant with `deleteAt = closed_at + closed_keep_days` (`tenant_retention`,
//     default 30) and `deleteAt - 7 days <= now` gets a `queued` `delete` operation with
//     `not_before = max(deleteAt, now + 7 days)`, `requested_by` null and `reason` `automatic`,
//     unless the tenant has a `queued`, `running` or `done` deletion, one `failed` in the last 24
//     hours, or one cancelled by staff (any code but `extended` and the system's `not_closed`)
//     made since the current `closed_at`: staff's hold lasts until the tenant is closed again.
//     A tenant another region than the control plane's serves gets none, so nobody is told of a day
//     that cannot be kept: its deletion would end `other_region` (`servedElsewhere`, finding
//     TS7B-F4);
//   4 the notices owed (`notice.ts`).
// Without an ops store (production without `OPS_S3_BUCKET`) 3 and 4 are left out and the report
// says `skipped: 'no_store'`: a deletion would end `no_store` at its first retained file, so none
// is made and nobody is told of a day that cannot be kept; 1 and 2 need no store.
// The re-check of 3 is part of the insert, made after the tenant's row is locked (so a
// `lifecycle.setRetention` in progress is waited for), and the open-operation index refuses a
// second open deletion, so two runs at once make one operation.
import { type AuthDb, authDb, CONTROL_PLANE_REGION, servedDatabaseRegions } from '@erp/db';
import { newId } from '@erp/db/id';
import { AUTOMATIC_REASON, NOTICE_LEAD_MS } from './delete.ts';
import { type NoticeDeps, sendDeletionNotices } from './notice.ts';
import type { LifecyclePartContext, LifecyclePartReport, LifecyclePartRun } from './operations.ts';
import { type OpsStore, opsStore } from './ops-store.ts';

/** Days a closed tenant is kept when it has no retention row (owner B4). */
export const DEFAULT_CLOSED_KEEP_DAYS = 30;
/** A deletion that failed this recently is not made again yet. */
export const FAILED_PAUSE_MS = 24 * 3_600_000;
/** The cancel code of a waiting automatic deletion moved by `lifecycle.setRetention`: no hold. */
export const EXTENDED = 'extended';
/** The cancel code of an operation whose tenant is no longer (or again) closed: no hold. */
export const NOT_CLOSED = 'not_closed';
/** Tenants made due per run at most; the rest come at the next hour. */
const CREATE_BATCH = 500;

/** `deleteAt` of tenant row `t` joined with its retention row `r`, in SQL. */
export const DELETE_AT_SQL = `(t.closed_at + make_interval(days => coalesce(r.closed_keep_days, ${DEFAULT_CLOSED_KEEP_DAYS})))`;

/**
 * True for a tenant `t` (with its retention row `r`) that may not get a new automatic deletion
 * at `$now`; `$now` is the parameter number given.
 */
const blocked = (now: string): string => `exists (
  select 1 from platform.tenant_operations o
   where o.tenant_id = t.id and o.kind = 'delete'
     and (o.state in ('queued', 'running', 'done')
          or (o.state = 'failed'
              and coalesce(o.finished_at, o.created_at) > ${now}::timestamptz - make_interval(secs => ${FAILED_PAUSE_MS / 1000}))
          or (o.state = 'cancelled'
              and coalesce(o.error_code, '') not in ('${EXTENDED}', '${NOT_CLOSED}')
              and o.created_at >= t.closed_at)))`;

/** The regions the control plane's deployment serves, for `region = any (…)` (`servedElsewhere`). */
const OWN_REGIONS = servedDatabaseRegions(CONTROL_PLANE_REGION);

const due = (now: string, regions: string): string => `t.status = 'closed'
  and t.closed_at is not null and t.region = any (${regions}::text[])
  and ${DELETE_AT_SQL} - make_interval(secs => ${NOTICE_LEAD_MS / 1000}) <= ${now}::timestamptz`;

export interface AutoDeletionsDeps extends NoticeDeps {
  /** The ops store a deletion keeps its files in; default `opsStore()`. */
  store?: () => OpsStore | null;
}

/** The hourly part with `deps` (tests); the tick's default is `autoDeletions`. */
export function createAutoDeletions(deps: AutoDeletionsDeps = {}): LifecyclePartRun {
  return async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const db: AuthDb = deps.db ?? authDb('admin');
    const now = ctx.now.toISOString();
    const tenants = ctx.tenantIds ? [...ctx.tenantIds] : null;

    // 1. a closed tenant without `closed_at` counts from now
    const dated = await db.query(
      `update platform.tenants set closed_at = $1::timestamptz
        where status = 'closed' and closed_at is null
          and ($2::uuid[] is null or id = any($2::uuid[]))
      returning id`,
      [now, tenants],
    );

    // 2. a waiting automatic deletion of a tenant no longer closed, or closed again since
    const stale = await db.query(
      `update platform.tenant_operations o
          set state = 'cancelled', error_code = $3, finished_at = $1::timestamptz
        where o.kind = 'delete' and o.state = 'queued'
          and o.requested_by is null and o.reason = $4
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
          and not exists (select 1 from platform.tenants t
                           where t.id = o.tenant_id and t.status = 'closed'
                             and t.closed_at <= o.created_at)
      returning o.id`,
      [now, tenants, NOT_CLOSED, AUTOMATIC_REASON],
    );

    // Without an ops store no deletion can keep the audit rows (`delete.ts` ends `no_store`): none
    // is made and no notice names a day.
    if (!(deps.store ?? opsStore)()) {
      return {
        ran: true,
        units: 0,
        detail: { closedAtSet: dated.length, cancelled: stale.length, skipped: 'no_store' },
      };
    }

    // 3. the deletions now due
    const candidates = await db.query<{ id: string }>(
      `select t.id::text as id
         from platform.tenants t
         left join platform.tenant_retention r on r.tenant_id = t.id
        where ${due('$1', '$3')} and not ${blocked('$1')}
          and ($2::uuid[] is null or t.id = any($2::uuid[]))
        order by t.closed_at, t.id
        limit ${CREATE_BATCH}`,
      [now, tenants, OWN_REGIONS],
    );
    let created = 0;
    for (const candidate of candidates) {
      // The tenant's row is locked first, as `lifecycle.setRetention` does: a change of its
      // retention in progress commits before the insert reads it, so a deletion is never made on
      // the days it replaced (the insert, a statement of its own, sees what was committed).
      const made = await db.transaction(async (tx) => {
        await tx.query('select 1 from platform.tenants where id = $1::uuid for share', [
          candidate.id,
        ]);
        return tx.query(
          `insert into platform.tenant_operations
           (id, tenant_id, kind, state, requested_by, reason, not_before, created_at)
         select $1::uuid, t.id, 'delete', 'queued', null, $4,
                greatest(${DELETE_AT_SQL},
                         $3::timestamptz + make_interval(secs => ${NOTICE_LEAD_MS / 1000})),
                $3::timestamptz
           from platform.tenants t
           left join platform.tenant_retention r on r.tenant_id = t.id
          where t.id = $2::uuid and ${due('$3', '$5')} and not ${blocked('$3')}
         on conflict do nothing
         returning id`,
          [newId(), candidate.id, now, AUTOMATIC_REASON, OWN_REGIONS],
        );
      });
      created += made.length;
    }

    // 4. the notices
    const notices = await sendDeletionNotices(ctx, deps);
    return {
      ran: true,
      units: created + notices.sent,
      detail: {
        closedAtSet: dated.length,
        cancelled: stale.length,
        created,
        noticesSent: notices.sent,
        noticesFailed: notices.failed,
        noBillingUser: notices.noBillingUser,
        ...(notices.stopped ? { stopped: 'budget' } : {}),
      },
    };
  };
}

/** The hourly part of `LIFECYCLE_HOURLY`. */
export const autoDeletions: LifecyclePartRun = createAutoDeletions();
