// The automatic deletion of closed tenants (track T11F, docs/design/part-11.md 2.12; owner B4 in
// docs/REQUIREMENTS.md section 9): the hourly part `autoDeletions` of the lifecycle tick
// (`LIFECYCLE_HOURLY`). Only a tenant that is gone starts it: one of status `closed`, and one that is shut
// because its subscription ended (track TUI26, decision D8). Since when comes from `platform_api.workspace_end`
// for both (`GONE_AT_SQL`, `gone_at` below; of a closed one it is its `closed_at`). A tenant anybody can use,
// and one that owes (non-payment never deletes data), is never read as due.
//
// Nothing is made or mailed for a tenant without the feature key `lifecycle.auto_delete`: off
// everywhere until staff set it. The key, and whether somebody can be told, are part of the queries,
// before their limits, so tenants without them never hide others.
//
// Each run, within the tenants of the seam, on the tick's time `now`:
//   1 a `queued` automatic deletion whose tenant is not gone, or is gone again since after the
//     operation was made (reopened, or paid, in between), is `cancelled` with `not_closed`; one whose
//     tenant's key is off, or was switched off since it was made (`keyLostSql`), gets the mark `progress.paused` and stays `queued`: the tick leaves it
//     alone from then on, key on or not (`pausedDeletionSql` of `@erp/db`);
//     After the look at the clock (below), one whose tenant is by now kept more than 7 days longer (made
//     before its days were 90, say) is `cancelled` with `extended`, as `lifecycle.setRetention` does: nobody
//     is told a day that is not kept, and it is made and announced anew before the right one;
//   2 a `closed` tenant whose `closed_at` is null gets `closed_at = now` (it counts from then);
//   3 each tenant that is gone and has the key, with a person responsible for payment who has a usable
//     address (nobody told, nothing deleted: it is looked at again each hour, and the alert
//     `deletion_untold` tells staff once its day has passed), and with `deleteAt - 7 days <= now`
//     (`DELETE_AT_SQL`: the day of `platform_api.workspace_end`) gets a `queued` `delete` operation with
//     `not_before = max(deleteAt, now + 7 days)`, `requested_by` null and `reason` `automatic`,
//     unless the tenant has a `queued`, `running` or `done` deletion, one `failed` in the last 24
//     hours, or one cancelled by staff (any code but those of `NO_HOLD`)
//     made since its `gone_at`: staff's hold lasts until the tenant is gone anew.
//     Before that the tenant's own database is asked for posted financial documents
//     (`postedDocuments` of `delete.ts`). With one, nothing is queued and nobody is told: the operation
//     is written `cancelled` with `posted_documents` at once, which is a hold like that of staff, so
//     the tenant takes no place in the limit again until it is gone anew, and staff see it
//     (`deletion_withheld`). No answer: nothing is made this hour (`createFailed`), the others go on;
//     a database that hangs or cannot be reached is not asked again in this run, neither here nor for
//     the notices (`posted-asks.ts`): its other tenants wait for the next hour (`databaseSkipped`).
//     A tenant for which nothing is made for a day is named by the alert `deletion_stuck`;
//     A tenant another region than the control plane's serves gets none, so nobody is told of a day
//     that cannot be kept: its deletion would end `other_region` (`servedElsewhere`, finding
//     TS7B-F4). While the day of such a tenant has passed, each run says how many there are
//     (`leftInOtherRegions`): no alert rule sees them;
//     A paused deletion is replaced in the same transaction: `cancelled` with `switched_off`, so the
//     tenant has a new notice and 7 full days;
//   4 the notices owed (`notice.ts`), after the same question.
// 3 stops while the notices still have their time (NOTICE_RESERVE_MS, at most half of what the part
// began with) and at the latest when the tick has less than CREATE_RESERVE_MS left; the rest come at
// the next hour.
// 2 to 4 are left out, and the report says `skipped: 'clock'`, when the tick's time and the
// database's are more than CLOCK_SKEW_MAX_MS apart: on a wrong clock no tenant is told a wrong day or
// dated. 1 only withdraws, and reads no clock.
// Without an ops store (production without `OPS_S3_BUCKET`) 3 and 4 are left out and the report
// says `skipped: 'no_store'`: a deletion would end `no_store` at its first retained file, so none
// is made and nobody is told of a day that cannot be kept, and a paused one stays; 1 and 2 need no
// store. The same holds, `skipped: 'no_mail'`, when no email can leave this process: nobody would be
// told, though every send answered "sent". Both are reported (`skippedAloud`) while an account waits.
// The claims (T12HS04c): 1 and 2, the two sentences said aloud and the count of those nobody can tell
// read and write the platform only and have the part's one hour, on any host. 3 and 4 open the tenants'
// databases, so each database has an hour of its own; one run covers those just claimed. A host whose
// clock is wrong, or that lacks a store or a mail provider, claims no database.
// The re-check of 3 is part of the insert, made after the tenant's row is locked (so a
// `lifecycle.setRetention` in progress is waited for), and the open-operation index refuses a
// second open deletion, so two runs at once make one operation.
import { type AuthDb, authDb, pausedDeletionSql } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { canSendEmail, scrubError } from '@erp/server/adapters';
import { canBeToldSql } from '../auth/tenant-data.ts';
import type { ReachOf } from '../fleet/unreached.ts';
import { AUTOMATIC_REASON, NOTICE_LEAD_MS } from './delete.ts';
import { type NoticeDeps, sendDeletionNotices } from './notice.ts';
import {
  autoDeleteOnSql,
  DELETE_AT_SQL,
  EXTENDED,
  GONE_AT_SQL,
  keyLostSql,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
  NOT_CLOSED,
  NOT_DUE,
  POSTED_DOCUMENTS,
  readDatabaseNow,
  SWITCHED_OFF,
  servedByStaffSql,
  whenAutoDeletedSql,
} from './operations.ts';
import { type OpsStore, opsStore } from './ops-store.ts';
import { postedAsks } from './posted-asks.ts';

// The procedures and the alert rules read these here; `delete.ts` needs them too, so they live there.
export {
  DELETE_AT_SQL,
  EXTENDED,
  GONE_SQL,
  NOT_CLOSED,
  NOT_DUE,
  POSTED_DOCUMENTS,
  SWITCHED_OFF,
} from './operations.ts';

/** A deletion that failed this recently is not made again yet. */
export const FAILED_PAUSE_MS = 24 * 3_600_000;
/** The cancel codes that are no hold: the hourly part makes a new deletion when one is due. */
const NO_HOLD: readonly string[] = [EXTENDED, NOT_CLOSED, SWITCHED_OFF, NOT_DUE];
/** How far the tick's time and the database's may be apart. */
export const CLOCK_SKEW_MAX_MS = 5 * 60_000;
/** Tenants made due per run at most; the rest come at the next hour. */
const CREATE_BATCH = 500;
/** With less of the tick left no further tenant is asked and made due. */
const CREATE_RESERVE_MS = 1_000;
/** What is kept of the tick for the notices, unless it began with less than twice as much. */
const NOTICE_RESERVE_MS = 5_000;

/**
 * True for a deletion `o` cancelled since tenant row `t` is gone (`GONE_AT_SQL`) that holds off a new one:
 * staff cancelled it, or it met a posted financial document. Never null.
 */
export const heldSql = (o: string): string =>
  `(case when ${o}.state = 'cancelled'
              and coalesce(${o}.error_code, '') not in (${NO_HOLD.map((code) => `'${code}'`).join(', ')})
         then coalesce(${o}.created_at >= ${GONE_AT_SQL}, false) else false end)`;

/**
 * True for a tenant `t` that may not get a new automatic deletion
 * at `$now` (a paused one is no obstacle: it is replaced); `$now` is the parameter number given.
 */
export const blockedSql = (now: string): string => `exists (
  select 1 from platform.tenant_operations o
   where o.tenant_id = t.id and o.kind = 'delete'
     and ((o.state in ('queued', 'running', 'done') and not ${pausedDeletionSql('o')})
          or (o.state = 'failed'
              and coalesce(o.finished_at, o.created_at) > ${now}::timestamptz - make_interval(secs => ${FAILED_PAUSE_MS / 1000}))
          or ${heldSql('o')}))`;

/**
 * True for a tenant `t` whose automatic deletion is to be made at `$now`: closed, or shut because its
 * subscription ended. Never a tenant of another region (`servedByStaffSql`, finding TS7B-F4).
 */
export const dueSql = (now: string): string => `${servedByStaffSql('t')}
  and ${whenAutoDeletedSql(
    `${DELETE_AT_SQL} - make_interval(secs => ${NOTICE_LEAD_MS / 1000}) <= ${now}::timestamptz`,
  )}`;

export interface AutoDeletionsDeps extends NoticeDeps {
  /** The ops store a deletion keeps its files in; default `opsStore()`. */
  store?: () => OpsStore | null;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
}

/**
 * The databases with a tenant (of `tenants`, when given) that is closed, or gone and has the key: only
 * these can have a deletion due.
 */
async function goneDatabases(
  db: AuthDb,
  tenants: string[] | null,
  only: readonly string[] | undefined,
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select d.id from platform.databases d
      where ($2::text[] is null or d.id = any($2::text[]))
        and exists (select from platform.tenants t
                     where t.database_id = d.id
                       and (case when t.status = 'closed' then true
                                 else ${whenAutoDeletedSql(`${DELETE_AT_SQL} is not null`)} end)
                       and ($1::uuid[] is null or t.id = any($1::uuid[])))
      order by d.id`,
    [tenants, only ? [...only] : null],
  );
  return rows.map((row) => row.id);
}

/**
 * Says aloud that this hour made and told nothing for want of a store or of a mail provider, when an
 * account with the key waits for it: one that is due without a deletion, or whose deletion was not
 * announced. No alert rule sees this. While the key is off everywhere it is silent, and about the
 * databases that a host which has both looks after (`claims`).
 */
async function skippedAloud(
  db: AuthDb,
  now: string,
  tenants: string[] | null,
  why: 'no_store' | 'no_mail',
  claims: LifecyclePartContext['claims'],
): Promise<void> {
  const owed = await db.query<{ id: string }>(
    `select distinct t.database_id as id
       from platform.tenants t
      where ${dueSql('$1')} and ($2::uuid[] is null or t.id = any($2::uuid[]))
        and (not ${blockedSql('$1')}
             or exists (select 1 from platform.tenant_operations o
                         where o.tenant_id = t.id and o.kind = 'delete' and o.state = 'queued'
                           and o.requested_by is null and o.reason = $3
                           and o.notice_sent_at is null))`,
    [now, tenants, AUTOMATIC_REASON],
  );
  const ids = owed.map(({ id }) => id);
  const cared = ids.length > 0 && claims ? await claims.takenLately(ids) : [];
  if (ids.every((id) => cared.includes(id))) return;
  console.error(`lifecycle: auto_deletion.skipped ${why}`);
  reportAutoDeletion(new Error(`lifecycle: automatic deletions wait, ${why}`));
}

/**
 * Says how many tenants with the key stay past their day because another region serves them (finding
 * TS7B-F4): one line per run, so per hour, with the number alone, and none while there is none. One
 * that staff hold, or that has a deletion of its own, is not counted. With the repair of that finding
 * `dueSql` takes them and this goes.
 */
async function leftInOtherRegions(
  db: AuthDb,
  now: string,
  tenants: string[] | null,
): Promise<void> {
  const [left] = await db.query<{ n: number }>(
    `select count(*)::int as n
       from platform.tenants t
      where not ${servedByStaffSql('t')}
        and ${whenAutoDeletedSql(`${DELETE_AT_SQL} <= $1::timestamptz`)}
        and not ${blockedSql('$1')}
        and ($2::uuid[] is null or t.id = any($2::uuid[]))`,
    [now, tenants],
  );
  const count = left?.n ?? 0;
  if (count > 0) console.error(`lifecycle: auto_deletion.other_region ${count}`);
}

function reportAutoDeletion(error: Error): void {
  throttledReport(
    (e, info) => Promise.resolve(reportError(e, info)).then(() => undefined),
    `lifecycle:auto_deletion:${error.message}`,
    error,
    { requestId: 'lifecycle' },
  );
}

/** 1: what is withdrawn or marked, whatever this process's clock says. */
async function withdraw(
  db: AuthDb,
  tenants: string[] | null,
): Promise<{ cancelled: number; paused: number }> {
  // a waiting automatic deletion of a tenant no longer gone, or gone again since
  const stale = await db.query(
    `update platform.tenant_operations o
        set state = 'cancelled', error_code = $2, finished_at = now()
      where o.kind = 'delete' and o.state = 'queued'
        and o.requested_by is null and o.reason = $3
        and ($1::uuid[] is null or o.tenant_id = any($1::uuid[]))
        and not exists (select 1 from platform.tenants t
                         where t.id = o.tenant_id and ${GONE_AT_SQL} <= o.created_at)
    returning o.id`,
    [tenants, NOT_CLOSED, AUTOMATIC_REASON],
  );
  // and the mark of one whose key is or was off
  const paused = await db.query(
    `update platform.tenant_operations o
        set progress = o.progress || jsonb_build_object('paused', $2::text)
      where not ${pausedDeletionSql('o')}
        and ($1::uuid[] is null or o.tenant_id = any($1::uuid[]))
        and ${keyLostSql('o')}
    returning o.id`,
    [tenants, SWITCHED_OFF],
  );
  return { cancelled: stale.length, paused: paused.length };
}

/** The hourly part with `deps` (tests); the tick's default is `autoDeletions`. */
export function createAutoDeletions(deps: AutoDeletionsDeps = {}): LifecyclePartRun {
  const run = async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const db: AuthDb = deps.db ?? authDb('admin');
    const now = ctx.now.toISOString();
    const tenants = ctx.tenantIds ? [...ctx.tenantIds] : null;
    const { claims } = ctx;
    // The part's one hour: 1, 2 and what is said and counted.
    const platform = claims ? await claims.platform() : true;
    const { cancelled, paused } = platform
      ? await withdraw(db, tenants)
      : { cancelled: 0, paused: 0 };
    const withdrawn: Record<string, number> = { cancelled, ...(paused > 0 ? { paused } : {}) };

    // Without an ops store no deletion can keep the audit rows (`delete.ts` ends `no_store`): none is
    // made and no notice names a day. Nor when nobody can be told: the stand-in for a mail provider
    // answers "sent" too.
    const lacks = !(deps.store ?? opsStore)() ? 'no_store' : canSendEmail() ? null : 'no_mail';
    const due =
      claims && lacks === null
        ? await claims.due(await goneDatabases(db, tenants, ctx.databaseIds), deps.reachOf)
        : [];
    if (!platform && due.length === 0) {
      return { ran: false, units: 0, ...(lacks ? { detail: { skipped: lacks } } : {}) };
    }

    // A time that is not a number is apart too.
    const databaseNow = await (ctx.databaseNow ?? (() => readDatabaseNow(db)))();
    if (!(Math.abs(ctx.now.getTime() - databaseNow.getTime()) <= CLOCK_SKEW_MAX_MS)) {
      if (!platform) return { ran: false, units: 0, detail: { skipped: 'clock' } };
      console.error('lifecycle: autoDeletions skipped, this clock and the database are apart');
      return { ran: true, units: 0, detail: { closedAtSet: 0, ...withdrawn, skipped: 'clock' } };
    }

    // and one whose day moved on by more than 7 days since it was made, on every host that gets here: none
    // tells a day before this. A paused one waits for its key. One
    // that has begun and waits (for refunds, say) is its runner's, which looks at the day itself each hour
    // and lets go of the files it was writing.
    const extended = await db.query(
      `update platform.tenant_operations o
          set state = 'cancelled', error_code = $2, finished_at = now()
         from platform.tenants t
        where t.id = o.tenant_id and o.kind = 'delete' and o.state = 'queued'
          and o.requested_by is null and o.reason = $3
          and not ${pausedDeletionSql('o')}
          and coalesce(o.cursor->>'phase', 'check') = 'check'
          and ($1::uuid[] is null or o.tenant_id = any($1::uuid[]))
          and ${DELETE_AT_SQL} > $4::timestamptz + make_interval(secs => ${NOTICE_LEAD_MS / 1000})
      returning o.id`,
      [tenants, EXTENDED, AUTOMATIC_REASON, now],
    );
    if (extended.length > 0) withdrawn.extended = extended.length;

    // 2. a closed tenant without `closed_at` counts from now
    const dated = platform
      ? await db.query(
          `update platform.tenants set closed_at = $1::timestamptz
            where status = 'closed' and closed_at is null
              and ($2::uuid[] is null or id = any($2::uuid[]))
          returning id`,
          [now, tenants],
        )
      : [];
    // Those nobody can be told about: counted, never made.
    const [untold] = platform
      ? await db.query<{ n: number }>(
          `select count(*)::int as n
             from platform.tenants t
            where ${dueSql('$1')} and not ${canBeToldSql('t.id')} and not ${blockedSql('$1')}
              and ($2::uuid[] is null or t.id = any($2::uuid[]))`,
          [now, tenants],
        )
      : [];
    const nobody = untold?.n ?? 0;

    // Whether or not anything can be made here: these are made nowhere.
    if (platform) await leftInOtherRegions(db, now, tenants);

    // Without an ops store no deletion can keep the audit rows (`delete.ts` ends `no_store`): none
    // is made and no notice names a day.
    if (lacks !== null) {
      await skippedAloud(db, now, tenants, lacks, claims);
      return {
        ran: true,
        units: 0,
        detail: {
          closedAtSet: dated.length,
          ...withdrawn,
          ...(nobody > 0 ? { noBillingUser: nobody } : {}),
          skipped: lacks,
        },
      };
    }

    // The databases of 3 and 4; null: all. The question about the reach may have waited for one that
    // hangs: without the time to make a deletion no hour is taken, and the next tick goes on.
    const late = ctx.left() < CREATE_RESERVE_MS;
    const databaseIds = claims ? await claims.take(late ? [] : due) : (ctx.databaseIds ?? null);
    if (!platform && databaseIds?.length === 0) {
      return { ran: false, units: 0, ...(late ? { detail: { stopped: 'budget' } } : {}) };
    }
    /** Those that stopped being reached since the question. */
    const lost = new Set<string>();
    const leftOut = (databaseId: string): void => {
      lost.add(databaseId);
      ctx.leftOut?.(databaseId);
    };

    // 3. the deletions now due. The databases take turns, so that one that is away and has many tenants
    // due never fills the batch.
    const candidates = await db.query<{ id: string; database_id: string }>(
      `select d.id::text as id, d.database_id
         from (select t.id, t.database_id, ${GONE_AT_SQL} as gone_at
                 from platform.tenants t
                where ${dueSql('$1')} and ${canBeToldSql('t.id')} and not ${blockedSql('$1')}
                  and ($2::uuid[] is null or t.id = any($2::uuid[]))
                  and ($3::text[] is null or t.database_id = any($3::text[]))) d
        order by row_number() over (partition by d.database_id order by d.gone_at, d.id),
                 d.gone_at, d.id
        limit ${CREATE_BATCH}`,
      [now, tenants, databaseIds ? [...databaseIds] : null],
    );
    let created = 0;
    let withheld = 0;
    let replaced = 0;
    let createFailed = 0;
    let databaseSkipped = 0;
    let stopped = false;
    const asks = postedAsks(leftOut);
    const reserve = Math.max(CREATE_RESERVE_MS, Math.min(NOTICE_RESERVE_MS, ctx.left() / 2));
    for (const candidate of candidates) {
      if (ctx.left() < reserve) {
        stopped = true;
        break;
      }
      if (asks.failed(candidate.database_id)) {
        databaseSkipped += 1;
        continue;
      }
      try {
        // Before the transaction: it may need a connection of the platform database itself.
        const kept = await asks.ask(candidate.id, candidate.database_id, ctx.left() - reserve);
        // `created_at` is the database's time, so a switch-off (`keyLostSql`) before it never counts.
        // The tenant's row is locked first, as `lifecycle.setRetention` does: a change of its
        // retention in progress commits before the insert reads it, so a deletion is never made on
        // the days it replaced (the insert, a statement of its own, sees what was committed).
        const [ended, made] = await db.transaction(async (tx) => {
          await tx.query('select 1 from platform.tenants where id = $1::uuid for share', [
            candidate.id,
          ]);
          // A paused one gives its place to the new one, unless staff took it over meanwhile.
          const old = await tx.query(
            `update platform.tenant_operations o
              set state = 'cancelled', error_code = $2, finished_at = now()
            where o.tenant_id = $1::uuid and o.kind = 'delete' and ${pausedDeletionSql('o')}
              and ${autoDeleteOnSql('o.tenant_id')} and ${canBeToldSql('o.tenant_id')}
          returning o.id`,
            [candidate.id, SWITCHED_OFF],
          );
          const fresh = await tx.query(
            `insert into platform.tenant_operations
           (id, tenant_id, kind, state, error_code, finished_at, requested_by, reason, not_before,
            created_at)
         select $1::uuid, t.id, 'delete', case when $6::text is null then 'queued' else 'cancelled' end,
                $6::text, case when $6::text is not null then $5::timestamptz end, null, $4,
                greatest(${DELETE_AT_SQL},
                         $3::timestamptz + make_interval(secs => ${NOTICE_LEAD_MS / 1000})),
                $5::timestamptz
           from platform.tenants t
          where t.id = $2::uuid and ${dueSql('$3')} and ${canBeToldSql('t.id')}
            and not ${blockedSql('$3')}
         on conflict do nothing
         returning id`,
            [
              newId(),
              candidate.id,
              now,
              AUTOMATIC_REASON,
              databaseNow.toISOString(),
              kept ? POSTED_DOCUMENTS : null,
            ],
          );
          return [old, fresh] as const;
        });
        if (kept) withheld += made.length;
        else created += made.length;
        replaced += ended.length;
      } catch (error) {
        // One account's error stops neither the others nor the notices; the next hour tries again.
        createFailed += 1;
        console.error(
          `lifecycle: auto_deletion.create_failed tenant ${candidate.id} ${scrubError(error)}`,
        );
        reportAutoDeletion(
          reportableError(
            error,
            `lifecycle: an automatic deletion could not be made (database ${candidate.database_id})`,
          ),
        );
      }
    }

    // 4. the notices
    const notices = await sendDeletionNotices(
      { ...ctx, ...(databaseIds ? { databaseIds } : {}), leftOut },
      deps,
      asks,
    );
    for (const databaseId of lost) await claims?.giveBack(databaseId);
    return {
      ran: true,
      units: created + notices.sent,
      detail: {
        closedAtSet: dated.length,
        ...withdrawn,
        paused,
        replaced,
        created,
        ...(withheld + notices.withheld > 0 ? { withheld: withheld + notices.withheld } : {}),
        ...(createFailed > 0 ? { createFailed } : {}),
        ...(databaseSkipped > 0 ? { databaseSkipped } : {}),
        noticesSent: notices.sent,
        noticesFailed: notices.failed,
        noBillingUser: nobody + notices.noBillingUser,
        ...(stopped || notices.stopped || (late && due.length > 0) ? { stopped: 'budget' } : {}),
      },
    };
  };
  return Object.assign(run, { ownClaims: true as const });
}

/** The hourly part of `LIFECYCLE_HOURLY`. */
export const autoDeletions: LifecyclePartRun = createAutoDeletions();
