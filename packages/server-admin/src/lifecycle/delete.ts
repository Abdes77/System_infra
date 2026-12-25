// The deletion of a closed tenant (track T11F, docs/design/part-11.md 2.10, 2.11 and 4.6; owner B4
// in docs/REQUIREMENTS.md section 9): the runner of kind `delete` of the lifecycle tick, and the
// pieces it ends with (`deleteTenant`, moved here from `procedures/delete.ts`, which re-exports
// it, so the runner does not import the procedure that imports the tick).
//
// The runner works in phases kept in `cursor.phase`, each resumable from its cursor after any stop
// (a budget that ended, a process that died, a throw):
//   check    the tenant row is gone and a certificate exists: `done`; not `closed`: `cancelled`
//            `not_closed`; an open restore run: `failed` `restore_open`; an export of the tenant
//            `running`: wait a minute (`queued` again); an automatic deletion (T11FS06) made
//            for an earlier closing: `cancelled` `not_closed`; one whose notice was not sent (and
//            `progress.notice` does not say why none can be) or went less than 7 days ago: wait
//            (`notice.ts`); no ops store: `failed` `no_store`; then its Stripe subscriptions are
//            cancelled (a failure: `failed` `stripe_cancel_failed`, nothing removed yet). It fixes
//            the retain bound (now minus RETAIN_LAG_MS) and the years the audit log is kept.
//   Each slice in `retain`, and `objects` right before it removes anything, reads the tenant
//   again: reopened (or, an automatic deletion, closed again since) it ends `cancelled`
//   `not_closed`. From `purge` on the rows are going, and the deletion runs to its end.
//   retain   every audit row of the tenant (both tables, a twin once: `AUDIT_LOG_SOURCE`) older
//            than the bound, in (at, id) pages of at most `pageSize`, each its own read
//            transaction, to one retained file per UTC month
//            `retained/<tenant>/audit/<YYYY-MM>-deletion-<operation>.jsonl.gz`, registered in
//            `platform.retained_archives` (`writeRetainedFile`), kept for the years staff have
//            set by then (`correctExpiry`); then each table of
//            `RETAINED_ON_DELETION` the same way under its own kind.
//   objects  the count of the tenant's `tenant.file_objects` rows, then `removeTenant` of the
//            object store (`t/<tenant>/` only: the ops store's retained files are elsewhere) and
//            `removeExports` of the ops store.
//   purge    each table of `purge_order`, `purge_tenant_batch(…, batchSize)` until it answers 0,
//            each call its own transaction, the rows per table counted in the cursor. The two
//            audit tables go last; just before them the "retain tail" writes every audit row at or
//            after the bound (rows that arrived since, a late job's commit) to
//            `<YYYY-MM>-deletion-<operation>-tail.jsonl.gz` per month, so no audit row is purged
//            without being kept, and none is kept twice (the two reads split on the bound).
//   platform first the last reading of the paid invoices (track TAB2, `../revenue/before-delete.ts`):
//            the rows it needs (the subscriptions, the signups, the tenant) go in the transaction
//            below, and until then the webhook and the daily reading store what is paid too. It has
//            10 s over all slices, never fails, and is left out after two processes died in it
//            (`cursor.revenue`); a slice that follows a killed one stores nothing twice. How it ended
//            (complete, or a code) stands in the `result` and in the staff audit row. Then
//            `deleteTenant` with a `beforeCommit` that writes the certificate, one staff audit row
//            (`lifecycle.delete`) and ends the operation `done`, all in its platform transaction.
//            A held shelf of import profiles (`SHELF_BUSY`, `leaveShelf`) undoes it whole: the tick
//            tries again after the lease, like after any other throw.
// Its `cleanup` aborts an unfinished retained file (a finished one is registered, never removed).
//
// The bound: a transaction stamps its audit rows with its start time and commits up to 30 s later
// (T02A's limit), so the rows older than a minute before the retain phase began are all committed
// when it reads them; the newer ones are read by the tail, right before the audit tables go.
import {
  AUDIT_TABLES,
  authDb,
  getTenantDb,
  PlatformApiError,
  platformApi,
  purgeOrder,
  purgeTenantBatch,
  purgeTenantData,
  type SqlRunner,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { cancelSubscription, createStripeClient, type StripeClient } from '@erp/server';
import { objectStore } from '@erp/server/adapters';
import { staffAudit } from '../audit.ts';
import { deleteAuthRows, openStripeSubscriptionIds } from '../auth/tenant-data.ts';
import {
  type RevenueOutcome,
  type RevenueReading,
  storeRevenueBeforeDelete,
  storeRevenueSlice,
  unfinished,
} from '../revenue/before-delete.ts';
import { keepDeletedSignups } from '../revenue/deleted-signups.ts';
import { lockTenant } from '../tenant-lock.ts';
import {
  type ClaimedOperation,
  LifecycleError,
  type LifecycleRunner,
  type Operation,
  readOperationRow,
  type SliceAnswer,
  type SliceContext,
} from './operations.ts';
import { type OpsStore, opsStore } from './ops-store.ts';
import {
  AUDIT_ROW_SOURCE,
  abortRetainedFile,
  correctExpiry,
  expiresAfter,
  monthOf,
  newRetainedFile,
  RETAINED_ON_DELETION,
  type RetainedFile,
  type RetainedFileCursor,
  type RetainedPosition,
  type RetainedRowSource,
  type RetainedWindow,
  readRetainedRows,
  registerRetainedFile,
  tableRowSource,
  writeRetainedFile,
} from './retained.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- deleteTenant (S075, T06BS10), unchanged in its order ----------

export interface DeletedTenant {
  /** The Stripe customer of the organization, for the staff who cancel by hand. */
  stripeCustomerId: string | null;
  /** The Stripe subscription of every deleted `auth.subscription` row. */
  stripeSubscriptionIds: string[];
}

/** How `deleteTenant` runs. */
export interface DeleteTenantOptions {
  /**
   * False only for local test tenants whose Stripe ids are stand-ins (the pruning tool): their
   * subscriptions are not cancelled. Default true. `tenants.delete` never passes it.
   */
  cancelSubscriptions?: boolean;
  /** Test seam: milliseconds `leaveShelf` waits for the shelf; default SHELF_WAIT_MS. */
  shelfWaitMs?: number;
  /**
   * The Stripe client for the last reading of paid invoices; false: none. Default: the client that
   * cancels, none with `cancelSubscriptions: false`.
   */
  revenue?: StripeClient | false;
}

/** Stripe did not cancel a subscription of the tenant: nothing of the tenant was deleted. */
export class TenantDeleteError extends Error {
  constructor(
    /** The Stripe id of the subscription that is still running. */
    readonly subscriptionId: string,
    /** Stripe's code for the failure, else `stripe_error`. */
    readonly reason: string,
    options?: ErrorOptions,
  ) {
    super(
      `deleteTenant: Stripe did not cancel subscription ${subscriptionId} (${reason})`,
      options,
    );
    this.name = 'TenantDeleteError';
  }
}

/** Stripe's code of a failed call (`resource_missing`, `api_error`, …), else `stripe_error`. */
function stripeReason(error: unknown): string {
  const e = error as { code?: unknown; type?: unknown } | null;
  for (const value of [e?.code, e?.type]) {
    if (typeof value === 'string' && /^[a-z0-9_]{1,64}$/i.test(value)) return value;
  }
  return 'stripe_error';
}

/**
 * Cancels at Stripe every subscription of the tenant that is not `canceled`, one after the other;
 * the first failure throws `TenantDeleteError`. Those cancelled before it stay cancelled, and a
 * second run finds them `already_cancelled` and goes on. A fresh client each time, so it reads
 * the environment of the moment (a deletion is rare).
 */
export async function cancelTenantSubscriptions(
  tenantId: string,
  stripe: StripeClient = createStripeClient(),
): Promise<void> {
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
  for (const id of ids) {
    try {
      // 'cancelled', 'already_cancelled' and 'not_found' all leave nothing to charge.
      await cancelSubscription(id, { stripe });
    } catch (error) {
      throw new TenantDeleteError(id, stripeReason(error), { cause: error });
    }
  }
}

/**
 * The most `leaveShelf` waits for the lock of the shelf. Whoever holds it asks for no row of
 * platform.tenants it does not hold already, so it is held for moments: a withdrawal and a staff
 * change wait for rows of the shelf at most, a deletion for its own tenant's other rows too. A
 * longer wait is the tick's.
 */
export const SHELF_WAIT_MS = 1_000;

/**
 * Takes the tenant's offers of import profiles off the shelf (track TIMPL1; the offers reference
 * platform.tenants without a cascade). The text the tenant gave leaves with it: each published
 * offer is withdrawn by the rule a workspace's own withdrawal follows
 * (`platform_api.intake_profile_withdraw`), so its profile goes with its text unless a published
 * offer of another tenant holds the very same text. Then the offers are deleted.
 *
 * The caller holds the tenant's row (`lockTenant`), as `tenant-lock.ts` asks: so no offer comes
 * after the look below, and a deletion and a withdrawal, the only two that take both the row and
 * the shelf, take them in one order. The rest is the shelf's own: its offers, then the profile, also
 * offers of other tenants, whose rows in platform.tenants it never locks. A tenant without an
 * offer does not ask for the shelf.
 *
 * A shelf that is not free within `waitMs` throws `PlatformApiError` `SHELF_BUSY`, which undoes the
 * caller's transaction: "try again".
 */
async function leaveShelf(tx: SqlRunner, tenantId: string, waitMs: number): Promise<void> {
  const [offer] = await tx.query(
    'select 1 as one from platform.intake_profile_offers where tenant_id = $1::uuid limit 1',
    [tenantId],
  );
  if (!offer) return;
  const [before] = await tx.query<{ had: string }>(`select current_setting('lock_timeout') as had`);
  const limit = (value: string) =>
    tx.query(`select set_config('lock_timeout', $1::text, true)`, [value]);
  await limit(`${waitMs}ms`);
  try {
    await tx.query('select platform.intake_profiles_lock()');
  } catch (error) {
    // 55P03: lock_not_available.
    if ((error as { code?: unknown }).code === '55P03') throw new PlatformApiError('SHELF_BUSY');
    throw error;
  }
  await limit(before?.had ?? '0');
  // A later statement than the lock, so that it sees what staff published just before.
  await tx.query(
    `select platform_api.intake_profile_withdraw(o.tenant_id, o.id)
       from platform.intake_profile_offers o
      where o.tenant_id = $1::uuid and o.state = 'published'`,
    [tenantId],
  );
  await tx.query('delete from platform.intake_profile_offers where tenant_id = $1::uuid', [
    tenantId,
  ]);
}

/**
 * Deletes one tenant completely: first it cancels its Stripe subscriptions (unless
 * `options.cancelSubscriptions` is false; a failure throws `TenantDeleteError` and nothing is
 * deleted), and stores what its paid invoices say (at most 10 seconds, never a failure); then its
 * objects in the object store, its rows in its tenant
 * database, its platform rows and its sign-in rows. The objects go first, while the rows that
 * name them still exist, so a failure there leaves every row in place. It does not look at the tenant's status: the staff procedure refuses an active
 * tenant before it calls this. `beforeCommit` runs inside the platform transaction, after the
 * rows are gone, with the Stripe ids; a throw there leaves the platform and sign-in rows in place.
 * Safe to run again after a failure: the purge deletes what is left. One such failure is
 * `PlatformApiError` `SHELF_BUSY` (`leaveShelf`), thrown before `beforeCommit`: every platform and
 * sign-in row stands, the records and the objects are gone already.
 */
export async function deleteTenant(
  tenantId: string,
  beforeCommit?: (tx: SqlRunner, deleted: DeletedTenant) => Promise<void>,
  options: DeleteTenantOptions = {},
): Promise<DeletedTenant> {
  if (!UUID.test(tenantId)) throw new TypeError('deleteTenant: the tenant id must be a UUID');
  // Before anything is removed: a subscription left running would go on charging (Q6.45).
  const stripe = options.cancelSubscriptions !== false && createStripeClient();
  if (stripe) await cancelTenantSubscriptions(tenantId, stripe);
  const revenue = options.revenue ?? stripe;
  if (revenue) {
    await storeRevenueBeforeDelete(tenantId, { stripe: revenue, platform: platformApi('admin') });
  }
  // Only the prefix of this tenant; a second call finds nothing there and succeeds.
  await objectStore()?.removeTenant(tenantId.toLowerCase());
  await purgeTenantData(tenantId);
  return authDb('admin').transaction(async (tx) => {
    // The tenant's row before anything that names it (tenant-lock.ts): a staff change of the tenant
    // that is under way ends first, and one that comes now finds no tenant.
    await lockTenant(tx, tenantId);
    // Signups of the tenant go first: they name its users, and funnel events name them.
    await tx.query(
      `delete from platform.funnel_events
        where tenant_id = $1::uuid
           or signup_id in (select id from platform.signups where tenant_id = $1::uuid)`,
      [tenantId],
    );
    const signups = await tx.query<{ userId: string | null; at: string }>(
      `delete from platform.signups where tenant_id = $1::uuid
       returning user_id::text as "userId", created_at::text as at`,
      [tenantId],
    );
    const removed = await deleteAuthRows(tx, tenantId);
    for (const table of ['handoffs', 'usage_daily', 'tenant_billing', 'tenant_overrides']) {
      await tx.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
    }
    await tx.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [tenantId]);
    // Tenant mail (T09CS01): these reference platform.tenants without a cascade.
    await tx.query('delete from platform.email_sends where tenant_id = $1::uuid', [tenantId]);
    await tx.query('delete from platform.email_domains where tenant_id = $1::uuid', [tenantId]);
    await tx.query('delete from platform.email_tenant_state where tenant_id = $1::uuid', [
      tenantId,
    ]);
    // Inbox routes (TINBS01): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.inbox_routes where tenant_id = $1::uuid', [tenantId]);
    // Billing reminders (T06BS02b): no foreign key. `platform.trial_uses` stays on purpose.
    await tx.query('delete from platform.billing_notices where tenant_id = $1::uuid', [tenantId]);
    // The meter of the AI use beyond the allowance (T06DS01a): no foreign key. After the subscription,
    // the billing row and the overrides: deleting those of an active tenant still notes it (the
    // triggers of 0670).
    await tx.query('delete from platform.meter_reports where tenant_id = $1::uuid', [tenantId]);
    // OAuth states (TOAUS01): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.oauth_states where tenant_id = $1::uuid', [tenantId]);
    // API key usage (T09AS01): references platform.tenants without a cascade.
    await tx.query('delete from platform.api_key_hours where tenant_id = $1::uuid', [tenantId]);
    // Portal names (T20ES01): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.portal_domains where tenant_id = $1::uuid', [tenantId]);
    // Calendly routes (TSCHS03b): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.schedule_hook_routes where tenant_id = $1::uuid', [
      tenantId,
    ]);
    // Restore runs (part 38): the procedure refuses while one is open; one statement, so a real
    // run and its dry run go together.
    await tx.query('delete from platform.tenant_restore_runs where tenant_id = $1::uuid', [
      tenantId,
    ]);
    // At the end, so that the shelf, one lock for everybody, is held for a moment only.
    await leaveShelf(tx, tenantId, options.shelfWaitMs ?? SHELF_WAIT_MS);
    await tx.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
    // What the company paid (TAB2S02a) stays, without its id. `platform_api.revenue_put` locks
    // the tenant's row before it writes the id: the lock above waited for one that was under way,
    // whose rows are seen here, and a later one finds no tenant.
    await tx.query(
      'update platform.revenue_entries set tenant_id = null where tenant_id = $1::uuid',
      [tenantId],
    );
    // Tests of the tenant (TAB1S03): the staff index and the tenant's off switch, no foreign key. The
    // lock above waited for an `experiment_index_put` that was under way and holds off every later
    // one, which then finds no tenant: an index row written in the meantime is seen here and goes too.
    for (const table of ['experiment_index', 'experiment_switches']) {
      await tx.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
    }
    // Advertising pacing and alarms (TADHS06): no foreign key. After the tenant's own row, whose
    // lock `ads_alarm_note` takes: a call under way has ended by now, a later one writes nothing.
    await tx.query('delete from platform.ads_alarms where tenant_id = $1::uuid', [tenantId]);
    await tx.query('delete from platform.ads_pace_tenants where tenant_id = $1::uuid', [tenantId]);
    // When the people of its signups signed up (TAB2, migration 4314): after the entries above,
    // which say who is remembered as somebody who paid, and last, for it takes a lock. The row holds
    // no id, name or address, but it is written in this transaction like the certificate and the
    // audit row: with staff rights on the database the transaction number (`xmin`) joins them, so it
    // is not anonymous in the strict sense. Rows older than 180 days are cleared, but the newest.
    await keepDeletedSignups(
      tx,
      signups.flatMap(({ userId, at }) => (userId === null ? [] : [{ userId, at }])),
    );
    const deleted: DeletedTenant = {
      stripeCustomerId: removed.stripeCustomerId,
      stripeSubscriptionIds: removed.stripeSubscriptionIds,
    };
    await beforeCommit?.(tx, deleted);
    return deleted;
  });
}

/**
 * True while the tenant has an open restore run (part 38): one whose state is not `done`, `failed`
 * or `cancelled`. `tenants.delete` refuses such a tenant (`CONFLICT` `restore_open`), the deletion
 * runner fails with it, and the pruning of local test tenants (`tools/db/prune-test-tenants.mjs`)
 * keeps it.
 */
export async function hasOpenRestoreRun(
  tenantId: string,
  runner: SqlRunner = authDb('admin'),
): Promise<boolean> {
  const [open] = await runner.query(
    `select 1 as one from platform.tenant_restore_runs
      where tenant_id = $1::uuid and state not in ('done', 'failed', 'cancelled')
      limit 1`,
    [tenantId],
  );
  return open !== undefined;
}

// ---------- the runner ----------

export type DeletePhase = 'check' | 'retain' | 'objects' | 'purge' | 'platform';

/** The rows a page of the retain phase reads, and a purge call deletes, at most. */
export const DELETE_PAGE_ROWS = 1_000;
export const DELETE_BATCH_ROWS = 1_000;
/** No unit of the runner starts with less of the slice left (a purge call stays under 2 s). */
export const DELETE_SLICE_RESERVE_MS = 1_500;
/** The retain phase reads audit rows older than this before it began; the tail the rest. */
export const RETAIN_LAG_MS = 60_000;
/** How long a deletion waits for a running export of its tenant before it looks again. */
export const DELETE_EXPORT_WAIT_MS = 60_000;
/** The years the audit log is kept when the tenant has no retention row (owner B4). */
export const DEFAULT_AUDIT_KEEP_YEARS = 7;
/** The least time between the notice of an automatic deletion and the deletion (T11FS06). */
export const NOTICE_LEAD_DAYS = 7;
export const NOTICE_LEAD_MS = NOTICE_LEAD_DAYS * 86_400_000;
/** The `reason` of the automatic deletion (`requested_by` null), created by `lifecycle/auto.ts`. */
export const AUTOMATIC_REASON = 'automatic';
/** `progress.notice` of an automatic deletion whose tenant has nobody to tell (`notice.ts`). */
export const NO_BILLING_USER = 'no_billing_user';
/** How long the check of an automatic deletion waits for its notice before it looks again. */
export const NOTICE_WAIT_MS = 3_600_000;

/** The two audit tables, unqualified: purged last, after the retain tail. */
const AUDIT_TABLE_NAMES: readonly string[] = AUDIT_TABLES.map((t) => t.slice('tenant.'.length));

/** One run over a list of row sources, each written to one file per month. */
interface RetainRun {
  /** The index of the source being read. */
  source: number;
  /** The position of the last row of the source written to a finished file. */
  after: RetainedPosition | null;
  /** The file being written, if any. */
  file: RetainedFileCursor | null;
}

/** A retained file as the certificate names it. */
interface RetainedEntry {
  key: string;
  kind: string;
  rows: number;
  bytes: number;
  sha256: string;
}

/** The deletion's cursor (`platform.tenant_operations.cursor`). */
interface DeleteCursor {
  phase: DeletePhase;
  tenant: {
    name: string;
    subdomain: string;
    databaseId: string;
    closedAt: string | null;
  } | null;
  /** The retain bound, ISO UTC in microseconds. */
  retainBefore: string | null;
  keepYears: number;
  retain: RetainRun;
  /** The files registered so far, in order. */
  retained: RetainedEntry[];
  filesRemoved: number | null;
  purge: { tables: string[]; index: number; tail: RetainRun; tailDone: boolean } | null;
  /** Rows deleted per table. */
  rows: Record<string, number>;
  /** Where the last reading of the paid invoices stands (track TAB2). */
  revenue: RevenueReading;
  /** The subscription Stripe did not cancel (a failed check). */
  stripeSubscriptionId?: string;
  /** Why an automatic deletion went without a notice (`progress.notice`, T11FS06). */
  notice?: string;
}

const PHASES: readonly DeletePhase[] = ['check', 'retain', 'objects', 'purge', 'platform'];

const newRun = (): RetainRun => ({ source: 0, after: null, file: null });

function cursorOf(raw: Record<string, unknown>): DeleteCursor {
  const c = raw as Partial<DeleteCursor>;
  return {
    phase: PHASES.includes(c.phase as DeletePhase) ? (c.phase as DeletePhase) : 'check',
    tenant: c.tenant ?? null,
    retainBefore: c.retainBefore ?? null,
    keepYears: c.keepYears ?? DEFAULT_AUDIT_KEEP_YEARS,
    retain: c.retain ?? newRun(),
    retained: Array.isArray(c.retained) ? c.retained : [],
    filesRemoved: c.filesRemoved ?? null,
    purge: c.purge ?? null,
    rows: c.rows ?? {},
    revenue: c.revenue ?? { spentMs: 0, cut: 0, done: false },
    ...(c.stripeSubscriptionId ? { stripeSubscriptionId: c.stripeSubscriptionId } : {}),
    ...(typeof c.notice === 'string' ? { notice: c.notice } : {}),
  };
}

const sum = (values: Iterable<number>): number => {
  let n = 0;
  for (const v of values) n += v;
  return n;
};

/** Counts of the cursor: what staff see as the operation's progress (no record value). */
function progressOf(c: DeleteCursor): Record<string, unknown> {
  return {
    phase: c.phase,
    retainedFiles: c.retained.length,
    retainedRows: sum(c.retained.map((f) => f.rows)),
    filesRemoved: c.filesRemoved ?? 0,
    rows: sum(Object.values(c.rows)),
    tablesDone: c.purge?.index ?? 0,
    tables: c.purge?.tables.length ?? 0,
    ...(c.stripeSubscriptionId ? { stripeSubscriptionId: c.stripeSubscriptionId } : {}),
    ...(c.notice ? { notice: c.notice } : {}),
  };
}

/**
 * What an operation that ended `done` answers (`result`): counts, and how the last reading of the
 * paid invoices ended. `revenue` is missing when the tenant was gone before this operation: its
 * certificate, which counts what was deleted, says nothing of the reading.
 */
function resultOf(c: {
  rows: Record<string, number>;
  filesRemoved: number;
  retained: readonly { rows: number }[];
  revenue?: RevenueOutcome | undefined;
}): Record<string, unknown> {
  return {
    rows: sum(Object.values(c.rows)),
    tables: Object.values(c.rows).filter((n) => n > 0).length,
    filesRemoved: c.filesRemoved,
    retainedFiles: c.retained.length,
    retainedRows: sum(c.retained.map((f) => f.rows)),
    ...(c.revenue ? { revenue: c.revenue } : {}),
  };
}

/** Test seams of the runner; every one defaults to the real thing. */
export interface DeleteRunnerOptions {
  /** Rows per page of the retain phase (1 to 10,000); default DELETE_PAGE_ROWS. */
  pageSize?: number;
  /** Rows per purge call (1 to 10,000); default DELETE_BATCH_ROWS. */
  batchSize?: number;
  /**
   * Only these tables (with the two audit tables, always last) are purged batch by batch and
   * counted; the others go with `purge_tenant` in the platform phase. Tests only.
   */
  onlyTables?: readonly string[];
  /** Called after each phase's last checkpoint with the phase that comes next; a throw stops. */
  afterPhase?: (next: DeletePhase, operationId: string) => void | Promise<void>;
  /** False skips the Stripe cancelling (local test tenants with stand-in ids). Default true. */
  cancelSubscriptions?: boolean;
  /** As `DeleteTenantOptions.revenue`: who reads the paid invoices a last time; false: nobody. */
  revenue?: StripeClient | false;
}

/** Whether the tenant has an export that is `running` now. */
async function exportRunning(tenantId: string): Promise<boolean> {
  const [row] = await authDb('admin').query(
    `select 1 as one from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'export' and state = 'running' limit 1`,
    [tenantId],
  );
  return row !== undefined;
}

/** An operation the hourly part created (`lifecycle/auto.ts`), not one staff asked for or took over. */
const isAutomatic = (operation: Operation): boolean =>
  operation.requestedBy === null && operation.reason === AUTOMATIC_REASON;

/** The tenant's platform row as the deletion reads it; null when it is gone. */
async function readTenant(tenantId: string) {
  const [row] = await authDb('admin').query<{
    name: string;
    subdomain: string;
    status: string;
    database_id: string;
    closed_at: string | null;
  }>(
    `select name, subdomain, status, database_id,
            to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as closed_at
       from platform.tenants where id = $1::uuid`,
    [tenantId],
  );
  return row ?? null;
}

/** Whether the tenant was reopened and closed again after the operation was made. */
const reclosed = (operation: Operation, closedAt: string | null): boolean =>
  closedAt !== null && Date.parse(operation.createdAt) < Date.parse(closedAt);

/**
 * How a deletion ends that finds its tenant reopened (or, an automatic one, closed again since:
 * that closing has its own days and notice) after its `check`; null while it may go on.
 */
async function reopened(operation: Operation): Promise<SliceAnswer | null> {
  const tenant = await readTenant(operation.tenantId);
  if (!tenant) return { failed: 'tenant_gone' };
  if (tenant.status !== 'closed') return { cancelled: 'not_closed' };
  if (isAutomatic(operation) && reclosed(operation, tenant.closed_at)) {
    return { cancelled: 'not_closed' };
  }
  return null;
}

/**
 * Whether an automatic deletion may go on (design 2.12, T11FS06): `reclosed` when it was made for
 * an earlier closing (the tenant was reopened and closed again since); a time to wait for when its
 * notice was not sent yet (the hourly part tries each hour) or was sent less than
 * NOTICE_LEAD_DAYS ago; else null, or the code of why no notice could be sent.
 */
async function noticeState(
  operation: Operation,
  closedAt: string | null,
  now: Date,
): Promise<'reclosed' | Date | string | null> {
  if (reclosed(operation, closedAt)) return 'reclosed';
  const [row] = await authDb('admin').query<{ sent: string | null; notice: string | null }>(
    `select to_char(notice_sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as sent,
            progress->>'notice' as notice
       from platform.tenant_operations where id = $1::uuid`,
    [operation.id],
  );
  if (row?.sent) {
    const due = Date.parse(row.sent) + NOTICE_LEAD_MS;
    return due > now.getTime() ? new Date(due) : null;
  }
  if (row?.notice) return row.notice;
  return new Date(now.getTime() + NOTICE_WAIT_MS);
}

type CertificateRow = { rows: Record<string, number>; files_removed: string; retained: unknown };

/** The deletion certificate of a tenant; null when there is none. */
async function readCertificate(tenantId: string): Promise<CertificateRow | null> {
  const [row] = await authDb('admin').query<CertificateRow>(
    `select rows, files_removed, retained from platform.deletion_certificates
      where tenant_id = $1::uuid`,
    [tenantId],
  );
  return row ?? null;
}

/** The runner of kind `delete` with `options` (tests); the tick's default is `deleteRunner`. */
export function createDeleteRunner(options: DeleteRunnerOptions = {}): LifecycleRunner {
  const pageSize = options.pageSize ?? DELETE_PAGE_ROWS;
  const batchSize = options.batchSize ?? DELETE_BATCH_ROWS;
  const cancelSubscriptions = options.cancelSubscriptions !== false;

  async function run(operation: ClaimedOperation, ctx: SliceContext): Promise<SliceAnswer> {
    const tenantId = operation.tenantId;
    const c = cursorOf(operation.cursor);
    const room = () => ctx.left() >= DELETE_SLICE_RESERVE_MS;
    const save = () => ctx.checkpoint(c as unknown as Record<string, unknown>, progressOf(c));
    const enter = async (phase: DeletePhase) => {
      c.phase = phase;
      await save();
      await options.afterPhase?.(phase, operation.id);
    };

    /** Writes the sources of `run` to their monthly files; true once every source is written. */
    const retain = async (
      store: OpsStore,
      run: RetainRun,
      sources: readonly { source: RetainedRowSource; window: RetainedWindow }[],
      suffix: string,
    ): Promise<boolean> => {
      for (;;) {
        if (!room()) return false;
        const s = sources[run.source];
        if (!s) return true;
        const open = run.file;
        if (open) {
          const answer = await writeRetainedFile({
            store,
            tenantId,
            file: open,
            room,
            readPage: (after) =>
              readRetainedRows(
                tenantId,
                s.source,
                {
                  from: open.periodFrom,
                  to: open.periodTo,
                  alsoFrom: s.window.from ?? null,
                  alsoTo: s.window.to ?? null,
                },
                after,
                pageSize,
              ),
            save: async (file) => {
              run.file = file;
              await save();
            },
          });
          if ('more' in answer) {
            run.file = answer.more;
            return false;
          }
          const done: RetainedFile = answer.done;
          await correctExpiry(tenantId, done);
          c.retained.push({
            key: done.key,
            kind: done.kind,
            rows: done.rows,
            bytes: done.bytes,
            sha256: done.sha256,
          });
          run.after = run.file?.after ?? run.after;
          run.file = null;
          await save();
          continue;
        }
        const [first] = await readRetainedRows(tenantId, s.source, s.window, run.after, 1);
        if (!first) {
          run.source += 1;
          run.after = null;
          await save();
          continue;
        }
        const month = monthOf(first.at);
        run.file = newRetainedFile({
          tenantId,
          kind: s.source.kind,
          name: `${month.name}-deletion-${operation.id}${suffix}`,
          source: 'deletion',
          periodFrom: month.from,
          periodTo: month.to,
          expiresAt: expiresAfter(month.to, c.keepYears),
          after: run.after,
        });
      }
    };

    for (;;) {
      if (!room()) return { more: true };
      switch (c.phase) {
        case 'check': {
          const tenant = await readTenant(tenantId);
          if (!tenant) {
            const certificate = await readCertificate(tenantId);
            if (!certificate) return { failed: 'tenant_gone' };
            return {
              done: resultOf({
                rows: certificate.rows ?? {},
                filesRemoved: Number(certificate.files_removed),
                retained: Array.isArray(certificate.retained)
                  ? (certificate.retained as { rows: number }[])
                  : [],
              }),
            };
          }
          if (tenant.status !== 'closed') return { cancelled: 'not_closed' };
          if (isAutomatic(operation)) {
            const notice = await noticeState(operation, tenant.closed_at, ctx.now);
            if (notice === 'reclosed') return { cancelled: 'not_closed' };
            if (notice instanceof Date) return { wait: notice };
            if (notice !== null) c.notice = notice;
          }
          // Before Stripe is asked: without a store the audit log cannot be kept.
          if (!opsStore()) return { failed: 'no_store' };
          if (await hasOpenRestoreRun(tenantId)) return { failed: 'restore_open' };
          if (await exportRunning(tenantId)) {
            return { wait: new Date(ctx.now.getTime() + DELETE_EXPORT_WAIT_MS) };
          }
          if (cancelSubscriptions) {
            try {
              await cancelTenantSubscriptions(tenantId);
            } catch (error) {
              if (!(error instanceof TenantDeleteError)) throw error;
              c.stripeSubscriptionId = error.subscriptionId;
              await save();
              return { failed: 'stripe_cancel_failed' };
            }
          }
          const [fixed] = await authDb('admin').query<{ bound: string; years: number }>(
            `select to_char((now() - $2 * interval '1 millisecond') at time zone 'UTC',
                            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as bound,
                    coalesce((select audit_keep_years from platform.tenant_retention
                               where tenant_id = $1::uuid), $3)::int as years`,
            [tenantId, RETAIN_LAG_MS, DEFAULT_AUDIT_KEEP_YEARS],
          );
          c.tenant = {
            name: tenant.name,
            subdomain: tenant.subdomain,
            databaseId: tenant.database_id,
            closedAt: tenant.closed_at,
          };
          c.retainBefore = fixed?.bound ?? null;
          c.keepYears = Number(fixed?.years ?? DEFAULT_AUDIT_KEEP_YEARS);
          c.retain = newRun();
          delete c.stripeSubscriptionId;
          await enter('retain');
          break;
        }
        case 'retain': {
          const stop = await reopened(operation);
          if (stop) return stop;
          const store = opsStore();
          if (!store) return { failed: 'no_store' };
          const sources = [
            { source: AUDIT_ROW_SOURCE, window: { to: c.retainBefore } },
            ...RETAINED_ON_DELETION.map((t) => ({ source: tableRowSource(t), window: {} })),
          ];
          if (!(await retain(store, c.retain, sources, ''))) return { more: true };
          await enter('objects');
          break;
        }
        case 'objects': {
          if (!c.tenant) return { failed: 'cursor_lost' };
          // The last look before the first thing that cannot be undone.
          const stop = await reopened(operation);
          if (stop) return stop;
          const store = opsStore();
          if (!store) return { failed: 'no_store' };
          if (c.filesRemoved === null) {
            const [row] = await getTenantDb(tenantId, 'admin').read((tx) =>
              tx.query<{ n: number }>(
                'select count(*)::int as n from tenant.file_objects where tenant_id = $1::uuid',
                [tenantId],
              ),
            );
            c.filesRemoved = Number(row?.n ?? 0);
            await save();
          }
          // Only `t/<tenant>/` of the object store and `exports/<tenant>/` of the ops store.
          await objectStore()?.removeTenant(tenantId.toLowerCase());
          await store.removeExports(tenantId.toLowerCase());
          let tables = await purgeOrder(c.tenant.databaseId);
          if (options.onlyTables) {
            const only = new Set(options.onlyTables);
            tables = tables.filter((t) => only.has(t));
          }
          // The audit tables last, after the retain tail.
          tables = [...tables.filter((t) => !AUDIT_TABLE_NAMES.includes(t)), ...AUDIT_TABLE_NAMES];
          c.purge = { tables, index: 0, tail: newRun(), tailDone: false };
          await enter('purge');
          break;
        }
        case 'purge': {
          const p = c.purge;
          if (!p) return { failed: 'cursor_lost' };
          // No row goes while the tail of the audit log could not be kept.
          if (!p.tailDone && !opsStore()) return { failed: 'no_store' };
          while (p.index < p.tables.length) {
            if (!room()) {
              // The tables found empty count too: without this a slice too short for all of them
              // would look at the same ones again, for ever.
              await save();
              return { more: true };
            }
            const table = p.tables[p.index] as string;
            if (!p.tailDone && AUDIT_TABLE_NAMES.includes(table)) {
              const store = opsStore();
              if (!store) return { failed: 'no_store' };
              const tail = [{ source: AUDIT_ROW_SOURCE, window: { from: c.retainBefore } }];
              if (!(await retain(store, p.tail, tail, '-tail'))) return { more: true };
              p.tailDone = true;
              await save();
              continue;
            }
            const n = await purgeTenantBatch(tenantId, table, batchSize);
            if (n > 0) {
              c.rows[table] = (c.rows[table] ?? 0) + n;
              await save();
            } else {
              p.index += 1;
            }
          }
          await enter('platform');
          break;
        }
        case 'platform': {
          const tenant = c.tenant;
          if (!tenant) return { failed: 'cursor_lost' };
          if (!c.revenue.done) {
            // While every row it needs is there: they go in the transaction of `deleteTenant`.
            const stripe = options.revenue ?? (cancelSubscriptions && createStripeClient());
            if (stripe) {
              const done = await storeRevenueSlice(tenantId, c.revenue, {
                stripe,
                platform: platformApi('admin'),
                leftMs: () => ctx.left() - DELETE_SLICE_RESERVE_MS,
                save,
              });
              if (!done) return { more: true };
            } else {
              c.revenue.outcome = unfinished('not_asked', null);
            }
            c.revenue.done = true;
            // The transaction begins only with the reserve left.
            continue;
          }
          // A fresh lease for the platform transaction, and the proof this holder still has it.
          await save();
          const result = resultOf({
            rows: c.rows,
            filesRemoved: c.filesRemoved ?? 0,
            retained: c.retained,
            revenue: c.revenue.outcome,
          });
          await deleteTenant(
            tenantId,
            async (tx, deleted) => {
              const stripe = {
                customerId: deleted.stripeCustomerId,
                subscriptionIds: deleted.stripeSubscriptionIds,
              };
              await tx.query(
                `insert into platform.deletion_certificates
                   (tenant_id, operation_id, name, subdomain, closed_at, deleted_at, rows,
                    files_removed, retained, stripe)
                 values ($1::uuid, $2::uuid, $3, $4, $5::timestamptz, now(), $6::text::jsonb, $7,
                         $8::text::jsonb, $9::text::jsonb)`,
                [
                  tenantId,
                  operation.id,
                  tenant.name,
                  tenant.subdomain,
                  tenant.closedAt,
                  JSON.stringify(c.rows),
                  c.filesRemoved ?? 0,
                  JSON.stringify(
                    c.retained.map((f) => ({
                      key: f.key,
                      rows: f.rows,
                      bytes: f.bytes,
                      sha256: f.sha256,
                    })),
                  ),
                  JSON.stringify(stripe),
                ],
              );
              await staffAudit(
                {
                  id: newId(),
                  staffId: operation.requestedBy,
                  procedure: 'lifecycle.delete',
                  target: `tenant:${tenantId}`,
                  input: null,
                  requestId: operation.id,
                  detail: {
                    operationId: operation.id,
                    ...result,
                    stripeCustomerId: deleted.stripeCustomerId,
                    stripeSubscriptionIds: deleted.stripeSubscriptionIds,
                  },
                },
                tx,
              );
              const ended = await tx.query(
                `update platform.tenant_operations
                    set state = 'done', result = $2::text::jsonb, progress = $3::text::jsonb,
                        error_code = null, finished_at = now(), lease_until = null
                  where id = $1::uuid and state = 'running'
                  returning id`,
                [
                  operation.id,
                  JSON.stringify(result),
                  JSON.stringify({ ...progressOf(c), phase: 'done' }),
                ],
              );
              if (ended.length !== 1) throw new LifecycleError('lease_lost');
            },
            { cancelSubscriptions, revenue: false },
          );
          return { done: result };
        }
      }
    }
  }

  async function cleanup(operation: Operation): Promise<void> {
    const row = await readOperationRow(operation.id);
    if (!row) return;
    const store = opsStore();
    if (!store) return;
    const c = cursorOf(row.cursor ?? {});
    for (const file of [c.retain.file, c.purge?.tail.file]) {
      if (!file) continue;
      if (file.writer && (await store.stat(file.key))) {
        // Finished before the stop: registered, so it expires like the others.
        const kept = await registerRetainedFile(operation.tenantId, file, null, undefined, store);
        await correctExpiry(operation.tenantId, kept);
      } else {
        await abortRetainedFile(store, file);
      }
    }
  }

  return { run, cleanup };
}

/** The runner of kind `delete` (`LIFECYCLE_RUNNERS`). */
export const deleteRunner: LifecycleRunner = createDeleteRunner();
