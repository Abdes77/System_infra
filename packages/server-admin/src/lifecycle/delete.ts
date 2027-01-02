// The deletion of a closed tenant, or of one that is shut because its subscription ended (track T11F, docs/design/part-11.md 2.10, 2.11 and 4.6; owner B4
// in docs/REQUIREMENTS.md section 9): the runner of kind `delete` of the lifecycle tick, and the
// pieces it ends with (`deleteTenant`, moved here from `procedures/delete.ts`, which re-exports
// it, so the runner does not import the procedure that imports the tick).
//
// The runner works in phases kept in `cursor.phase`, each resumable from its cursor after any stop
// (a budget that ended, a process that died, a throw):
//   check    look 1 (`mayDelete`), before anything is done: the tenant row is gone and a certificate
//            exists: `done`; reopened, paid, or gone again since: `cancelled` `not_closed`; served
//            by another region than the control plane's: `failed` `other_region`; an open restore
//            run: `failed` `restore_open`; an automatic deletion (T11FS06) whose key is or was
//            off: marked `progress.paused` and put back to wait (the hourly part replaces it); one
//            whose day moved by more than 7 days (staff's, or its tenant is kept longer than when it was
//            made): `cancelled` `extended`; one whose day, or the
//            7 days since its notice, are not over: wait; one whose tenant has a posted financial
//            document: `cancelled` `posted_documents` (below). Then: no ops store: `failed` `no_store`; an
//            export of the tenant `running`: wait a minute (`queued` again); a refund of the tenant's own
//            payments that nobody knows the end of: wait (below); prepaid advertising money that is not
//            settled: wait (below); the Stripe subscriptions of a closed one
//            are cancelled (a failure: `failed` `stripe_cancel_failed`, nothing removed yet). It fixes
//            the retain bound (now minus RETAIN_LAG_MS) and the years the audit log is kept. An
//            automatic one whose tenant's database says nothing about posted documents waits an hour here.
//   Each slice in `retain` and `documents` asks `mayDelete` again and ends early. The look that decides is
//   `beginRemoval`, in `objects` right before the first removal: `mayDelete` and the mark
//   `cursor.removalStartedAt` in one transaction with the lock on the tenant's row. A no there ends the
//   deletion (`not_closed`, `extended`, `switched_off`, `not_due`, `other_region`, `posted_documents`, `restore_open`). After the mark it
//   runs to its end, whatever the status, the key or the retention say (`pastLine`); only right there,
//   before its first removal, it may still go back, wait or end: a refund that is open, a posted document
//   or a kept row that is not written, or a closing that failed (below).
//   retain   every audit row of the tenant (both tables, a twin once: `AUDIT_LOG_SOURCE`) older
//            than the bound, in (at, id) pages of at most `pageSize`, each its own read
//            transaction, to one retained file per UTC month
//            `retained/<tenant>/audit/<YYYY-MM>-deletion-<operation>.jsonl.gz`, registered in
//            `platform.retained_archives` (`writeRetainedFile`), kept for the years staff have
//            set by then (`correctExpiry`); then each table of `RETAINED_ON_DELETION`, whole, the same way
//            under its own kind, only that the years of books count as those of the posted documents
//            (`books`, `countedFrom`). The tenant still takes writes, so the standing of these tables is read
//            before the first row and compared in the transaction that ends the writes (`kept-tables.ts`):
//            another one undoes the closing, and they are written once more to files of their own
//            (`-rows-2`, ...; the last pass holds every row), KEPT_ROWS_PASSES times in a row at most,
//            then the deletion is `failed` `kept_rows_changed`.
//   documents every posted and reversed financial document with its lines and stored files
//            (`keepDocuments` of `documents.ts`), or the deletion ends `failed` with nothing removed.
//   objects  the line (`beginRemoval`), then the end of the tenant's writes (below), then the count of the tenant's `tenant.file_objects` rows, then
//            `removeTenant` of the object store (`t/<tenant>/` only: the ops store's retained files are
//            elsewhere) and `removeExports` of the ops store.
//   purge    each table of `purge_order`, `purge_tenant_batch(…, batchSize)` until it answers 0,
//            each call its own transaction, the rows per table counted in the cursor. The two
//            audit tables go last; just before them the "retain tail" writes every audit row at or
//            after the bound (rows that arrived since, a late job's commit) to
//            `<YYYY-MM>-deletion-<operation>-tail.jsonl.gz` per month; none is kept twice (the two
//            reads split on the bound). No row comes after it: past the line the tenant's database takes
//            no write of the tenant from any process, whatever that process still believes
//            (a mark in `hosting.tenants`), and those under way were waited for.
//            The mark is set again with each slice of this phase, so a deletion that began before
//            the mark existed has it too. It stays when the deletion fails, for the tenant is never
//            opened again, and after it is done; nothing before the line sets it.
//            What the mark cannot hold off is a write of the database's owner. So still a
//            foreign key that refuses a batch, or a row found by the look after the last table
//            (also a write under way), starts the list again, PURGE_RESTARTS times at most, then the
//            deletion is `failed` `purge_refused` or `rows_left`; any other error is thrown. A list
//            that starts again after the audit tables were emptied writes a tail of its own
//            (`-tail-2`, ...).
//   names    only when the tenant still has names of its own (`names.ts`): the client's job takes them off
//            the hosting and removes their rows. Until the last is gone the deletion holds: it stays
//            `running`, looks again every minute, and shows the names and since when in its progress; staff are
//            alarmed after 6 hours (`deletion_names`). The data is gone by then, and the company is called
//            deleted only after it. Not in a local run or a test.
//            Before it holds, here or in `platform`, what is left of the tenant's subscriptions is cancelled at
//            Stripe (`endLeft`): of a tenant that was only shut, `check` cancelled nothing. While Stripe refuses
//            or is silent the deletion holds and tries again every minute, never fails by it, and staff are
//            alarmed after 6 hours (`deletion_subscription`).
//   platform first the last reading of the paid invoices (track TAB2, `../revenue/before-delete.ts`):
//            the rows it needs (the subscriptions, the signups, the tenant) go in the transaction
//            below, and until then the webhook and the daily reading store what is paid too. It has
//            10 s over all slices, never fails, and is left out after two processes died in it
//            (`cursor.revenue`); a slice that follows a killed one stores nothing twice. How it ended
//            (complete, or a code) stands in the `result` and in the staff audit row. Then
//            the tenant is closed to writes (one that took them until now: back to `purge` first),
//            the entry of the list outside the databases is written (`deleted.ts`), and
//            `deleteTenant` looks once more for a row of the tenant before it commits (one found:
//            back to `purge`, as above; the reading is not done again), with a `beforeCommit`
//            that writes the certificate, one staff audit row (`lifecycle.delete`) and ends the
//            operation `done`, all in its platform transaction.
//            A held shelf of import profiles (`SHELF_BUSY`, `leaveShelf`) undoes it whole: the tick
//            tries again after the lease, like after any other throw.
// Posted documents: an automatic deletion of a tenant with a posted or reversed document in a document
// table of the registry (`anyPostedDocuments` of `@erp/records`; a draft does not count) ends
// `posted_documents` at every look. The tenant's database is asked before each look, for
// `beginRemoval` before its transaction opens, never over the platform's connection. When it gives no
// answer the look throws `posted_unreadable`: nothing is removed, the tick tries again after the lease
// and at last ends the deletion `failed`, which staff see (`lifecycle_failed`) and the hourly part
// makes anew a day later. The question is asked a last time right after the line, in the transaction that
// ends the tenant's writes (`endWritesUnless`): it sees a document posted meanwhile, also by a write
// that was under way. That refusal undoes the closing with its transaction and takes the mark back, so the
// tenant is as it was: closed for its people, open for writes, nothing removed, no entry in the list of
// deletions (what `check` and `retain` did stays: its Stripe subscriptions are cancelled, its audit files kept).
// When that transaction fails, the mark is taken back only if the tenant's database then proves that the
// tenant is still open (`TenantNotClosedError`): the next try comes to the line anew, and one that ends
// `failed` can be reopened. Without that proof the closing may have been committed, and the mark stays.
// The last step inside that transaction is a checkpoint under the lease: a runner that slept past its
// lease meanwhile stops there, and its closing goes with the transaction, so it never closes a tenant whose
// deletion another runner has ended since. That save has limits of its own, as the tenant's lock is held.
// A deletion staff asked for or took over goes on with posted documents, once `documents` has written them all.
// Its last question, in that same transaction, is whether the database still holds exactly what was written
// (`documentsUnchanged`): when not, the closing is undone, the mark is taken back and the documents are written
// anew, DOCUMENT_PASSES times at most, then it ends `failed` `documents_incomplete`. No write of an app role
// comes between that look and the first removal, for the closing holds every one off. One of an earlier
// release that is past the line without having written them ends the same way while there are any.
// What neither can see: an
// invoice kept as an ordinary record of a type the customer made.
// A stored file that is lost for good ends every such deletion until staff ask with `acceptLostFiles`
// (`cursor.acceptLostFiles`; `documents.ts` says what it covers).
// Refunds (track TWS9-F1, `open-refunds.ts`): no deletion, automatic or of staff, removes a tenant while
// a refund of its payments was asked for and nobody knows what became of it. It waits, an hour at a time,
// with the number and the beginning in its progress; staff see them, are alarmed after 30 days
// (`deletion_refunds`) and can cancel such a refund (`payments.refunds.cancel`). It asks in `check`, before
// anything is done, and again in the transaction that ends the writes: one found there undoes the closing
// and takes the mark back, as a posted document does, but the deletion waits, and goes on from `retain`;
// documents that changed meanwhile are written anew. Only when an earlier deletion closed the tenant's
// database for good, so that no refund can be settled any more, does it go on; it then says how many were
// open (`refundsUnsettled`: progress, result and the staff audit row). Its cursor says that it did (`sealedAt`).
// A tenant that somebody else holds closed (a move) is waited for like an open one while a refund is open, and
// only without one does its deletion end `not_closed_for_deletion`.
// Advertising money (track TADY, `open-funds.ts`): no deletion, automatic or of staff, removes a tenant whose
// prepaid money is not settled, and none cancels its subscriptions before. In `check` it settles it: collection
// ends, open invoices are voided, what is left goes back; a slice at a time, an hour between two. Until that is done
// it waits with the reason in its progress (`waitingFor: 'advertising'`), and it neither fails nor goes on. Right
// before the line it asks Stripe once more, and in the transaction that ends the writes the database: money that
// came in meanwhile undoes the closing as an open refund does. So nothing of the money needs a write afterwards.
// An earlier deletion that closed the database for good is the one exception, as for refunds (`fundsUnsettled`).
// A tenant that is only shut (track TUI26, decision D8; automatic alone, as staff delete a closed one): everybody
// can still come back and buy a plan, until the line. So `check` cancels nothing at Stripe: every subscription
// is over, and one that is not was just bought. Right before the line its payment page is ended at Stripe
// (`endStoredCheckout`): one that was paid, or whose payment is on its way, or no answer, and the deletion waits an
// hour (`pageSince`). The line looks that this page is still the stored one and closes the tenant, since when it is
// gone, in the transaction of the mark (`closedHere`); no page leaves the server from then on. A purchase that was
// being saved at that moment is found in the last question of the transaction that ends the writes: `bought`, and
// the deletion ends `not_closed`. Whatever takes the mark back takes that closing back with it, in one
// transaction (`giveBack`): the customer finds `/billing` as it was.
// Nobody is told `closed` meanwhile (`billing_deletion_begun`, 5991). It is no closing of staff: nothing is left to
// end at Stripe but what is `unpaid`, which `names` or `platform` cancels (`endLeft`), so no end is asked for and none is noted.
// An event that is missing is asked for there too: a subscription left `unpaid` whose debt was paid runs again at
// Stripe (`runsAtStripe`). The try that comes to the line asks right before it. One that finds the tenant past it,
// for the try before died there or its database was away, asks again before it goes on, as long as nothing was
// removed (`askAgain`): one that runs gives the tenant back. No answer: it is given back too and the deletion waits
// an hour, so no silence of Stripe keeps it closed or uses up the tries. Only where an earlier try may have closed
// its database for good it stays closed, and the next tick asks again. What is paid after the last question and
// before the first removal, both of one try, is not seen.
// One that ends `failed` at the line, before it closed the database for good, gives the
// tenant back in its `cleanup` (`giveBackFailed`), which is owed until that went through.
// Its `cleanup` aborts an unfinished retained file (a finished one is registered, never removed), whatever
// became of the giving back and of the other files.
// One that failed there with the database maybe closed for good leaves the tenant closed. The automatic deletion
// after it asks the same of Stripe in `check`, right before it cancels what is left (`closedByFailed`): one that
// runs and it ends `extended`; no answer and it waits an hour.
//
// The bound: a transaction stamps its audit rows with its start time and commits up to 30 s later
// (T02A's limit), so the rows older than a minute before the retain phase began are all committed
// when it reads them; the newer ones are read by the tail, right before the audit tables go.
import {
  AUDIT_TABLES,
  AUTOMATIC_DELETION_REASON,
  authDb,
  closeTenantToChanges,
  closeTenantUnless,
  getTenantDb,
  PlatformApiError,
  platformApi,
  purgeOrder,
  purgeTenantBatch,
  purgeTenantData,
  type SqlRunner,
  TenantNotBeingDeletedError,
  TenantNotClosedError,
  TenantReachOffError,
  type TenantReadTx,
  tenantIsOpen,
  tenantRowsLeft,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { anyPostedDocuments } from '@erp/records';
import {
  cancelSubscription,
  createStripeClient,
  endStoredCheckout,
  type FundsNotSettledReason,
  fundsUnsettled,
  runsAtStripe,
  type StripeClient,
  settleFundsForDeletion,
} from '@erp/server';
import { objectStore, scrubError } from '@erp/server/adapters';
import { staffAudit } from '../audit.ts';
import {
  deleteAuthRows,
  hasCurrentSubscription,
  openStripeSubscriptionIds,
} from '../auth/tenant-data.ts';
import {
  type RevenueOutcome,
  type RevenueReading,
  storeRevenueBeforeDelete,
  storeRevenueSlice,
  unfinished,
} from '../revenue/before-delete.ts';
import { keepDeletedSignups } from '../revenue/deleted-signups.ts';
import { lockTenant } from '../tenant-lock.ts';
import { listDeletion } from './deleted.ts';
import {
  countedFrom,
  DOCUMENT_PASSES,
  DOCUMENTS_INCOMPLETE,
  type DocumentsCursor,
  type DocumentsOptions,
  documentsProgress,
  documentsUnchanged,
  keepDocuments,
  newDocuments,
} from './documents.ts';
import {
  KEPT_ROWS_CHANGED,
  KEPT_ROWS_PASSES,
  type Standing,
  sameStanding,
  standingOf,
} from './kept-tables.ts';
import { DELETE_NAMES_HOLD_MS, ownNames, releasesNames } from './names.ts';
import {
  DELETE_FUNDS_WAIT_MS,
  FUNDS_FRESH_MS,
  FUNDS_RESERVE_MS,
  type FundsHold,
  fundsTimeMs,
  mayHaveFunds,
  settleFunds,
} from './open-funds.ts';
import {
  DELETE_REFUND_WAIT_MS,
  openRefunds,
  openRefundsOf,
  sealedByDeletion,
  sealedOnce,
} from './open-refunds.ts';
import {
  type ClaimedOperation,
  CleanupOwedError,
  DELETE_AT_SQL,
  type DeletionClosing,
  EXTENDED,
  GONE_AT_SQL,
  keyOffSinceSql,
  LifecycleError,
  type LifecycleRunner,
  type LostFilesAccepted,
  NOT_CLOSED,
  NOT_DUE,
  type Operation,
  OTHER_REGION,
  PHASES_BEFORE_REMOVAL,
  POSTED_DOCUMENTS,
  readOperationRow,
  removalBegunSql,
  type SliceAnswer,
  type SliceContext,
  SWITCHED_OFF,
  servedElsewhere,
} from './operations.ts';
import { type OpsStore, opsStore } from './ops-store.ts';
import {
  AUDIT_ROW_SOURCE,
  correctExpiry,
  expiresAfter,
  leaveRetainedFile,
  monthOf,
  newRetainedFile,
  RETAINED_ON_DELETION,
  type RetainedFile,
  type RetainedFileCursor,
  type RetainedPosition,
  type RetainedRowSource,
  type RetainedTable,
  type RetainedWindow,
  readRetainedRows,
  tableRowSource,
  writeRetainedFile,
} from './retained.ts';

import { sendNotedEvents, waitingEventsNote } from './waiting-events.ts';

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
   * subscriptions are not cancelled and their advertising money is not settled. Default true.
   * `tenants.delete` never passes it.
   */
  cancelSubscriptions?: boolean;
  /** False: the caller settled the advertising money itself (the runner, before its line). */
  settleFunds?: false;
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

/**
 * Rows of the tenant were still in its database when nothing of it may be left: the platform and
 * sign-in rows stand, and another run removes the rest.
 */
export class TenantRowsLeftError extends Error {
  readonly code = 'rows_left';
  constructor(
    /** The tables, without their schema. */
    readonly tables: readonly string[],
    options?: ErrorOptions,
  ) {
    super(`deleteTenant: rows of the tenant are left in ${tables.join(', ')}`, options);
    this.name = 'TenantRowsLeftError';
  }
}

/** What is left of the tenant in one call; a refusal by a foreign key (a row written meanwhile) as `TenantRowsLeftError`. */
async function purgeTheRest(tenantId: string): Promise<void> {
  try {
    await purgeTenantData(tenantId);
  } catch (error) {
    // `tenant_fn.purge_tenant` answers with the tables that a foreign key kept.
    const { code, message } = error as { code?: unknown; message?: unknown };
    const kept = /^purge_tenant: cannot delete from \{(.+)\}$/.exec(String(message));
    if (code !== 'P0001' || !kept) throw error;
    throw new TenantRowsLeftError((kept[1] as string).split(','), { cause: error });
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
  for (const id of ids) await cancelOne(id, stripe);
}

/** Cancels one; 'cancelled', 'already_cancelled' and 'not_found' all leave nothing to charge. */
async function cancelOne(
  id: string,
  stripe: StripeClient,
  bound?: Parameters<typeof cancelSubscription>[2],
): Promise<void> {
  try {
    await cancelSubscription(id, { stripe }, bound);
  } catch (error) {
    throw new TenantDeleteError(id, stripeReason(error), { cause: error });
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
 * Deletes one tenant completely: first it settles its prepaid advertising money (not settled yet:
 * `FundsNotSettledError`) and cancels its Stripe subscriptions (a failure throws `TenantDeleteError`),
 * both unless `options.cancelSubscriptions` is false and before anything is deleted, and stores what its paid invoices say (at most 10 seconds, never a failure); then its
 * database takes no write of it any more, and its objects in the object store go, its rows in its tenant
 * database, its platform rows and its sign-in rows. The objects go first, while the rows that
 * name them still exist, so a failure there leaves every row in place. It does not look at the tenant's status: the staff procedure refuses an active
 * tenant before it calls this. `beforeCommit` runs inside the platform transaction, after the
 * rows are gone, with the Stripe ids; a throw there leaves the platform and sign-in rows in place.
 * Right before `beforeCommit` it looks for a row of the tenant written since the purge and throws
 * `TenantRowsLeftError` when there is one.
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
  const stripe = options.cancelSubscriptions !== false && createStripeClient();
  // Before a subscription is cancelled: a tenant whose money is not settled stays as it is (Q41.522).
  if (stripe && options.settleFunds !== false) await settleFundsForDeletion(tenantId, { stripe });
  // Before anything is removed: a subscription left running would go on charging (Q6.45).
  if (stripe) await cancelTenantSubscriptions(tenantId, stripe);
  const revenue = options.revenue ?? stripe;
  if (revenue) {
    await storeRevenueBeforeDelete(tenantId, { stripe: revenue, platform: platformApi('admin') });
  }
  // The tenant's database lets rows go only of a tenant that is closed for it. Before the objects: a
  // tenant that somebody else holds closed (`TenantNotBeingDeletedError`) keeps every file and row.
  await endWrites(tenantId);
  // Only the prefix of this tenant; a second call finds nothing there and succeeds.
  await objectStore()?.removeTenant(tenantId.toLowerCase());
  await purgeTheRest(tenantId);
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
    // The prices staff gave it (TOF3S06): they reference platform.tenants without a cascade, and the
    // database lets them go only in a transaction that removes the tenant too (4245).
    await tx.query('delete from platform.tenant_prices where tenant_id = $1::uuid', [tenantId]);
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
    // Website names (TWS1S01): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.site_domains where tenant_id = $1::uuid', [tenantId]);
    // What staff see of its websites (TWS12S01): references platform.tenants without a cascade.
    await tx.query('delete from platform.site_states where tenant_id = $1::uuid', [tenantId]);
    // Their numbers by the hour (TWS12S07b): reference platform.tenants without a cascade.
    await tx.query('delete from platform.site_measures where tenant_id = $1::uuid', [tenantId]);
    // What visitors reported of them (TWS12S07a): references platform.tenants without a cascade.
    await tx.query('delete from platform.site_reports where tenant_id = $1::uuid', [tenantId]);
    // Calendly routes (TSCHS03b): they reference platform.tenants without a cascade.
    await tx.query('delete from platform.schedule_hook_routes where tenant_id = $1::uuid', [
      tenantId,
    ]);
    // Payment accounts, closed ones too (TWS9S02): they reference platform.tenants without a
    // cascade. From here on a late event of one of them finds no tenant and is ignored.
    await tx.query('delete from platform.payment_accounts where tenant_id = $1::uuid', [tenantId]);
    // Restore runs (part 38): the procedure refuses while one is open; one statement, so a real
    // run and its dry run go together.
    await tx.query('delete from platform.tenant_restore_runs where tenant_id = $1::uuid', [
      tenantId,
    ]);
    // At the end, so that the shelf, one lock for everybody, is held for a moment only.
    await leaveShelf(tx, tenantId, options.shelfWaitMs ?? SHELF_WAIT_MS);
    // Calls to the hosting that got no answer (migration 6007). One that still stands keeps the name from
    // others for its last minutes, without the tenant's id; the next call of anybody after that takes it
    // away.
    await tx.query(
      'delete from platform.hosting_calls where tenant_id = $1::uuid and until <= now()',
      [tenantId],
    );
    // `platform.hostname_holds` (migration 2090) keeps its rows on purpose: a keyed hash of each name
    // the tenant had connected, and the time. Its foreign key takes the tenant's id out of them here.
    // A DNS record the customer leaves behind must not give the name to the next one who asks.
    await tx.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
    // What the company paid (TAB2S02a) stays, without its id. `platform_api.revenue_put` locks
    // the tenant's row before it writes the id: the lock above waited for one that was under way,
    // whose rows are seen here, and a later one finds no tenant.
    await tx.query(
      'update platform.revenue_entries set tenant_id = null where tenant_id = $1::uuid',
      [tenantId],
    );
    // Tests of the tenant (TAB1S03): the staff index and the tenant's off switch, and the refused
    // acts, with and without a test (TAB3S02a); no foreign key. The lock above waited for an
    // `experiment_index_put` or an `experiment_touch` that was under way and holds off every later
    // one, which then finds no tenant: a row written in the meantime is seen here and goes too.
    for (const table of ['experiment_index', 'experiment_switches', 'experiment_touches']) {
      await tx.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
    }
    // Advertising pacing and alarms (TADHS06): no foreign key. After the tenant's own row, whose
    // lock `ads_alarm_note` takes: a call under way has ended by now, a later one writes nothing.
    await tx.query('delete from platform.ads_alarms where tenant_id = $1::uuid', [tenantId]);
    await tx.query('delete from platform.ads_pace_tenants where tenant_id = $1::uuid', [tenantId]);
    // Automations (TSI1S03): the counts of its days and its switches, no foreign key. An
    // `automation_totals_put` under way holds the tenant's row, for which `lockTenant` above waited,
    // so what it wrote is seen here; a later one finds no tenant.
    for (const table of ['automation_totals', 'automation_switches']) {
      await tx.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
    }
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
    // The proof that nothing is left, as late as it can be: a throw keeps every row undone above.
    const left = await tenantRowsLeft(tenantId);
    if (left.length > 0) throw new TenantRowsLeftError(left);
    await beforeCommit?.(tx, deleted);
    return deleted;
  });
}

/**
 * True while the tenant has an open restore run (part 38): one whose state is not `done`, `failed`
 * or `cancelled`. `tenants.delete` refuses such a tenant (`CONFLICT` `restore_open`), the deletion
 * runner fails with it, and the pruning of local test tenants (`tools/db/prune-test-tenants.mjs`)
 * keeps it. `only.real` leaves out a dry run, which changes nothing: an export waits for the others.
 */
export async function hasOpenRestoreRun(
  tenantId: string,
  runner: SqlRunner = authDb('admin'),
  only: { real?: true } = {},
): Promise<boolean> {
  const [open] = await runner.query(
    `select 1 as one from platform.tenant_restore_runs
      where tenant_id = $1::uuid and state not in ('done', 'failed', 'cancelled')
        and not (dry_run and $2::boolean)
      limit 1`,
    [tenantId, only.real === true],
  );
  return open !== undefined;
}

/**
 * `hasOpenRestoreRun` after a run that is being started at this moment is written: asked under the
 * tenant's lock, which `requestRun` holds while it looks at the tenant's operations and writes its
 * row (docs/DECISIONS.md F12-19). `then` runs under the same lock, only when no run is open.
 */
export async function withoutRestoreRun<T>(
  tenantId: string,
  only: { real?: true },
  then: (tx: SqlRunner) => Promise<T>,
): Promise<{ open: true } | { open: false; value: T }> {
  return authDb('admin').transaction(async (tx) => {
    await lockTenant(tx, tenantId);
    if (await hasOpenRestoreRun(tenantId, tx, only)) return { open: true };
    return { open: false, value: await then(tx) };
  });
}

// ---------- the runner ----------

export type DeletePhase =
  | 'check'
  | 'retain'
  | 'documents'
  | 'objects'
  | 'purge'
  | 'names'
  | 'platform';

/** The rows a page of the retain phase reads, and a purge call deletes, at most. */
export const DELETE_PAGE_ROWS = 1_000;
export const DELETE_BATCH_ROWS = 1_000;
/** How often the purge starts its list of tables again before the deletion fails. */
export const PURGE_RESTARTS = 5;
/** The deletion failed: a foreign key refused a batch, however often the list was started. */
export const PURGE_REFUSED = 'purge_refused';
/** The deletion failed: rows were written after every purge of their table. */
export const ROWS_LEFT = 'rows_left';
/**
 * The deletion failed: the tenant's database says that somebody else holds the tenant closed, not a
 * deletion (`TenantNotBeingDeletedError`), so it lets none of its rows go.
 */
export const NOT_CLOSED_FOR_DELETION = 'not_closed_for_deletion';
/** No unit of the runner starts with less of the slice left (a purge call stays under 2 s). */
export const DELETE_SLICE_RESERVE_MS = 1_500;
/** The retain phase reads audit rows older than this before it began; the tail the rest. */
export const RETAIN_LAG_MS = 60_000;
/** How long a deletion waits for a running export of its tenant before it looks again. */
export const DELETE_EXPORT_WAIT_MS = 60_000;
/** How long a deletion waits when the payment page of its tenant was paid, or Stripe does not say. */
export const DELETE_PAGE_WAIT_MS = 3_600_000;
/** The most each statement of the save waits that is made while the tenant's hosting lock is held. */
export const CLOSE_SAVE_WAIT_MS = 2_000;
/** The years the audit log is kept when the tenant has no retention row (owner B4). */
export const DEFAULT_AUDIT_KEEP_YEARS = 7;
/** The least time between the notice of an automatic deletion and the deletion (T11FS06). */
export const NOTICE_LEAD_DAYS = 7;
export const NOTICE_LEAD_MS = NOTICE_LEAD_DAYS * 86_400_000;
/** The `reason` of the automatic deletion (`requested_by` null), created by `lifecycle/auto.ts`. */
export const AUTOMATIC_REASON = AUTOMATIC_DELETION_REASON;
/**
 * How long the check of an automatic deletion waits for its notice, or for an answer about posted documents,
 * before it looks again.
 */
export const NOTICE_WAIT_MS = 3_600_000;
/** How long a deletion past its rows waits for one answer of Stripe; its next look is the next try. */
const STRIPE_BOUND = { timeout: 5_000, maxNetworkRetries: 0 } as const;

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
  /** How many of the stored files in it staff gave up (`documents.ts`); absent: none. */
  lost?: number;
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
  /** Where the posted documents stand; null before their phase and in cursors of an earlier release. */
  documents: DocumentsCursor | null;
  /**
   * The closing of the tenant this deletion was asked for (`closingToDelete`; the hourly part's: found
   * under at its first look), and by whom: another closing since is not the one that was decided on.
   * Null in cursors of an earlier release.
   */
  closing: DeletionClosing | null;
  /** What the request it runs for said of files that are lost for good (`tenants.delete`); absent: nothing. */
  acceptLostFiles?: LostFilesAccepted;
  /** When `beginRemoval` let the removal begin, ISO UTC on the database's clock; null before. */
  removalStartedAt: string | null;
  /**
   * The line closed the tenant, which was only shut: `closings` is how often staff had closed it by then
   * (rows of the staff audit). Absent: it was closed already, or the closing was taken back (`giveBack`).
   */
  closedHere?: { closings: number };
  /**
   * Since when the deletion waited for what becomes of the payment page, ISO UTC on the database's clock;
   * until the line, absent when it did not. Staff do not read it: a payment is there within minutes.
   */
  pageSince?: string;
  /**
   * When this deletion closed the tenant's database for good, ISO UTC on the database's clock: saved
   * right before the closing commits, and taken back once the tenant is found open after all. Absent:
   * it never did, or the database was closed already and by no deletion.
   */
  sealedAt?: string;
  filesRemoved: number | null;
  /** What the deletion waits for now (`open-refunds.ts`); null when it does not. */
  waiting: RefundWait | FundsWait | NamesWait | null;
  /**
   * Refunds that were still open when the deletion went on all the same, because an earlier one had
   * closed the tenant's database for good.
   */
  refundsUnsettled?: number;
  /** When the advertising money was last found settled at Stripe, ISO UTC on the database's clock. */
  fundsSettledAt?: string;
  /** Why advertising money was not settled when the deletion went on all the same, as `refundsUnsettled`. */
  fundsUnsettled?: FundsNotSettledReason;
  /**
   * The writing of the tables of `RETAINED_ON_DELETION`: the `pass` that is under way or done, how many
   * of them in a row found other rows at the line, and the standing its rows were read at.
   */
  keep: KeptPass | null;
  purge: {
    tables: string[];
    index: number;
    tail: RetainRun;
    tailDone: boolean;
    /** How often the list was started again; absent in cursors of an earlier release. */
    restarts?: number;
    /** The tails written before the one of this pass. */
    tails?: number;
  } | null;
  /** Rows deleted per table. */
  rows: Record<string, number>;
  /** Where the last reading of the paid invoices stands (track TAB2). */
  revenue: RevenueReading;
  /** The subscription Stripe did not cancel (a failed check, or one that `endLeft` still tries). */
  stripeSubscriptionId?: string;
  /** The subscriptions `endLeft` ended at Stripe: none is asked for twice. */
  stripeEnded?: string[];
  /** Since when `endLeft` tries in vain, ISO UTC on the database's clock; absent: it does not. */
  stripeSince?: string;
  /** Why an automatic deletion went without a notice: only in cursors of an earlier release. */
  notice?: string;
  /** The mark `progress.paused` of a deletion that staff took over since, carried on. */
  paused?: string;
}

/** A deletion that waits for refunds: how many (`openRefunds`), and since when, ISO UTC. */
interface RefundWait {
  for: 'refunds';
  refunds: number;
  since: string;
  /** The last look got no answer from the tenant's database: progress does not say then that it waits for them. */
  unanswered?: true;
}

/** A deletion that waits for the tenant's advertising money (`open-funds.ts`): why, and since when. */
interface FundsWait {
  for: 'advertising';
  reason: FundsNotSettledReason;
  since: string;
  /** As `RefundWait`. */
  unanswered?: true;
}

/** A deletion that holds until the client's job took the tenant's names off the hosting: which, and since when. */
interface NamesWait {
  for: 'names';
  names: string[];
  since: string;
  /** As `RefundWait`; never set here. */
  unanswered?: true;
}

/** One writing of the retained tables; each has files of its own, and the last one holds every row. */
interface KeptPass {
  pass: number;
  tries: number;
  standing: Standing | null;
  run: RetainRun;
}

const newRun = (): RetainRun => ({ source: 0, after: null, file: null });

function cursorOf(
  raw: Record<string, unknown>,
  progress: Record<string, unknown> = {},
): DeleteCursor {
  const c = raw as Partial<DeleteCursor>;
  // The hourly part marks the row's progress, never its cursor.
  const paused = progress.paused ?? c.paused;
  return {
    // One this release does not know stays as it is: past the line (`pastLine`), and no slice runs it.
    phase: c.phase ?? 'check',
    tenant: c.tenant ?? null,
    retainBefore: c.retainBefore ?? null,
    keepYears: c.keepYears ?? DEFAULT_AUDIT_KEEP_YEARS,
    retain: c.retain ?? newRun(),
    retained: Array.isArray(c.retained) ? c.retained : [],
    documents: c.documents ?? null,
    closing: c.closing ?? null,
    ...(c.acceptLostFiles ? { acceptLostFiles: c.acceptLostFiles } : {}),
    removalStartedAt: c.removalStartedAt ?? null,
    ...(c.closedHere ? { closedHere: { closings: Number(c.closedHere.closings) } } : {}),
    ...(typeof c.pageSince === 'string' ? { pageSince: c.pageSince } : {}),
    ...(typeof c.sealedAt === 'string' ? { sealedAt: c.sealedAt } : {}),
    filesRemoved: c.filesRemoved ?? null,
    waiting: c.waiting ?? null,
    ...(typeof c.refundsUnsettled === 'number' ? { refundsUnsettled: c.refundsUnsettled } : {}),
    ...(typeof c.fundsSettledAt === 'string' ? { fundsSettledAt: c.fundsSettledAt } : {}),
    ...(typeof c.fundsUnsettled === 'string' ? { fundsUnsettled: c.fundsUnsettled } : {}),
    keep: c.keep ?? null,
    purge: c.purge ?? null,
    rows: c.rows ?? {},
    revenue: c.revenue ?? { spentMs: 0, cut: 0, done: false },
    ...(c.stripeSubscriptionId ? { stripeSubscriptionId: c.stripeSubscriptionId } : {}),
    ...(Array.isArray(c.stripeEnded) ? { stripeEnded: c.stripeEnded } : {}),
    ...(typeof c.stripeSince === 'string' ? { stripeSince: c.stripeSince } : {}),
    ...(typeof c.notice === 'string' ? { notice: c.notice } : {}),
    ...(typeof paused === 'string' ? { paused } : {}),
  };
}

const sum = (values: Iterable<number>): number => {
  let n = 0;
  for (const v of values) n += v;
  return n;
};

/** Counts of the cursor: what staff see as the operation's progress (no record value;
 * while it holds for them, the tenant's own domain names). */
function progressOf(c: DeleteCursor): Record<string, unknown> {
  return {
    phase: c.phase,
    retainedFiles: c.retained.length,
    retainedRows: sum(c.retained.map((f) => f.rows)),
    ...documentsProgress(c.documents),
    filesRemoved: c.filesRemoved ?? 0,
    rows: sum(Object.values(c.rows)),
    tablesDone: c.purge?.index ?? 0,
    tables: c.purge?.tables.length ?? 0,
    ...(c.stripeSubscriptionId ? { stripeSubscriptionId: c.stripeSubscriptionId } : {}),
    ...(c.stripeSince ? { stripeSince: c.stripeSince } : {}),
    ...(c.notice ? { notice: c.notice } : {}),
    // Staff see by it that nothing stops the deletion any more.
    ...(c.removalStartedAt ? { removalStartedAt: c.removalStartedAt } : {}),
    ...(c.paused ? { paused: c.paused } : {}),
    ...(c.waiting && !c.waiting.unanswered
      ? {
          waitingFor: c.waiting.for,
          ...(c.waiting.for === 'refunds'
            ? { refunds: c.waiting.refunds }
            : c.waiting.for === 'names'
              ? { names: c.waiting.names }
              : { advertising: c.waiting.reason }),
          waitingSince: c.waiting.since,
        }
      : {}),
    ...(c.refundsUnsettled ? { refundsUnsettled: c.refundsUnsettled } : {}),
    ...(c.fundsUnsettled ? { fundsUnsettled: c.fundsUnsettled } : {}),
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
  filesLost?: number | undefined;
  refundsUnsettled?: number | undefined;
  fundsUnsettled?: FundsNotSettledReason | undefined;
}): Record<string, unknown> {
  return {
    rows: sum(Object.values(c.rows)),
    tables: Object.values(c.rows).filter((n) => n > 0).length,
    filesRemoved: c.filesRemoved,
    retainedFiles: c.retained.length,
    retainedRows: sum(c.retained.map((f) => f.rows)),
    ...(c.filesLost ? { documentFilesLost: c.filesLost } : {}),
    ...(c.revenue ? { revenue: c.revenue } : {}),
    ...(c.refundsUnsettled ? { refundsUnsettled: c.refundsUnsettled } : {}),
    ...(c.fundsUnsettled ? { fundsUnsettled: c.fundsUnsettled } : {}),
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
  /** Instead of `RETAINED_ON_DELETION`. Tests only. */
  retainedTables?: readonly RetainedTable[];
  /** Sizes of the phase `documents`. */
  documents?: DocumentsOptions;
  /** Called after each phase's last checkpoint with the phase that comes next; a throw stops. */
  afterPhase?: (next: DeletePhase, operationId: string) => void | Promise<void>;
  /** Called right after the mark of `beginRemoval` is committed, before any removal; a throw stops. */
  afterLine?: (operationId: string) => void | Promise<void>;
  /** Called right after a closing of the line was taken back, before anything else; a throw stops. */
  afterGivenBack?: (operationId: string) => void | Promise<void>;
  /**
   * False skips the Stripe cancelling and the settling of advertising money (local test tenants with
   * stand-in ids). Default true.
   */
  cancelSubscriptions?: boolean;
  /** Whether it holds for the tenant's own names (phase `names`); default `releasesNames()`. */
  releaseNames?: boolean;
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

/**
 * Whether the tenant has a posted or reversed financial document, read from its own database. Throws
 * when that gives no clear answer. Never call it inside a transaction of the platform database:
 * it may need a second connection there.
 */
export async function postedDocuments(tenantId: string): Promise<boolean> {
  const posted: unknown = await getTenantDb(tenantId).read(anyPostedDocuments);
  if (typeof posted !== 'boolean') throw new Error('posted documents: no answer');
  return posted;
}

/**
 * The answer `mayDelete` wants for `operation`: `postedDocuments`, null when it could not be read
 * (logged here) and for a deletion of staff, which does not ask. A `TenantReachOffError` goes through:
 * the tick then leaves the operation to a host that reaches the database.
 */
async function askPosted(operation: Operation): Promise<boolean | null> {
  if (!isAutomatic(operation)) return null;
  try {
    return await postedDocuments(operation.tenantId);
  } catch (error) {
    if (error instanceof TenantReachOffError) throw error;
    console.error(
      `lifecycle: posted_documents.unreadable tenant ${operation.tenantId} ${scrubError(error)}`,
    );
    return null;
  }
}

/**
 * Opens the tenant's database once, by its reach, for a deletion that does not ask it for posted
 * documents (`askPosted` opens it for the others). The claim looked at the reach before the slice began,
 * and its answer is kept for a minute; an opening meets one that is wrong by now. Not reached any more
 * is a `TenantReachOffError`, here still before the mark `removalStartedAt`, which a closing that is
 * refused would leave behind.
 */
async function stillReached(tenantId: string): Promise<void> {
  await getTenantDb(tenantId).read((tx) => tx.query('select 1 as one'));
}

/** The tenant's platform row as the deletion reads it. */
export interface DeletionTenant {
  name: string;
  subdomain: string;
  databaseId: string;
  /** Since when it is gone (`GONE_AT_SQL`): a closed one since its closing. */
  closedAt: string | null;
}

/** The answer of `mayDelete`; `until` is when `check` looks again, null when it need not wait. */
export type DeletionLook =
  /** `shut`: it is not closed, its subscription ended and its access with it. */
  | { ok: true; tenant: DeletionTenant; shut: boolean }
  | {
      ok: false;
      code:
        | 'tenant_gone'
        | typeof NOT_CLOSED
        | typeof SWITCHED_OFF
        | typeof EXTENDED
        | typeof NOT_DUE
        | typeof OTHER_REGION
        | typeof POSTED_DOCUMENTS
        | 'restore_open';
      tenant: DeletionTenant | null;
      until: Date | null;
    };

/**
 * The one question whether `operation` may delete its tenant now, `now` being the database's time.
 * For every deletion: the tenant is closed, or for an automatic one gone in any way, still since `closing` (when
 * it was gone when the deletion was made; one without a date that was dated since is the same), is served by the control plane's region
 * (`servedElsewhere`), and has no open restore run. An
 * automatic one also asks: gone when it was made, not marked paused, its key on and not switched off
 * since it was made, its day reached, its `not_before` reached and its notice sent NOTICE_LEAD_DAYS ago
 * (only a notice that went out counts), and no posted financial document: `posted` says whether there is one, read
 * by the caller before `tx` (`askPosted`). For an automatic one null (nobody could or did read it) is
 * never a yes: it throws `posted_unreadable`, unless something else refuses it first. A deletion staff
 * asked for or took over never looks at these.
 * It asks in full whatever an earlier deletion of the tenant did: staff may have restored it since.
 */
export async function mayDelete(
  tx: SqlRunner,
  operation: Operation,
  closing: { at: string | null } | null,
  now: Date,
  posted: boolean | null,
): Promise<DeletionLook> {
  const automatic = isAutomatic(operation);
  // Rounded up to the millisecond: a part of one refuses.
  const ms = (time: string) => `ceil(extract(epoch from ${time}) * 1000)::float8`;
  const [row] = await tx.query<{
    name: string;
    subdomain: string;
    status: string;
    region: string;
    database_id: string;
    gone_at: string | null;
    closed_since: boolean;
    switched_off: boolean;
    delete_at: number | null;
    not_before: number;
    notice_sent: number | null;
  }>(
    `select t.name, t.subdomain, t.status, t.region, t.database_id,
            to_char(${GONE_AT_SQL} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as gone_at,
            coalesce(${GONE_AT_SQL} > o.created_at, true) as closed_since,
            case when $3::boolean
                 then coalesce(o.progress ? 'paused', false) or ${keyOffSinceSql('o')}
                 else false end as switched_off,
            ${ms(DELETE_AT_SQL)} as delete_at, ${ms('o.not_before')} as not_before,
            ${ms('o.notice_sent_at')} as notice_sent
       from platform.tenants t
       join platform.tenant_operations o on o.id = $2::uuid and o.tenant_id = t.id
      where t.id = $1::uuid`,
    [operation.tenantId, operation.id, automatic],
  );
  if (!row) return { ok: false, code: 'tenant_gone', tenant: null, until: null };
  const tenant: DeletionTenant = {
    name: row.name,
    subdomain: row.subdomain,
    databaseId: row.database_id,
    closedAt: row.gone_at,
  };
  const no = (
    code: Extract<DeletionLook, { ok: false }>['code'],
    until: number | null = null,
  ): DeletionLook => ({
    ok: false,
    code,
    tenant,
    until: until === null ? null : new Date(until),
  });
  const shut = row.status !== 'closed';
  if (shut && !(automatic && row.gone_at !== null)) return no(NOT_CLOSED);
  if (servedElsewhere(row.region)) return no(OTHER_REGION);
  if (closing && closing.at !== null && closing.at !== tenant.closedAt) return no(NOT_CLOSED);
  // One of an earlier release, without its closing: closed since it was made, it cannot be told from
  // one that staff took over under the new closing, so it ends and staff ask again.
  if (!closing && tenant.closedAt !== null && row.closed_since) return no(NOT_CLOSED);
  if (automatic) {
    if (row.closed_since) return no(NOT_CLOSED);
    if (row.switched_off) return no(SWITCHED_OFF, row.not_before);
    // Each comparison refuses a time that is not a number.
    const t = now.getTime();
    const day = row.delete_at ?? Number.NaN;
    if (!(day <= t + NOTICE_LEAD_MS)) return no(EXTENDED);
    const told = row.notice_sent === null ? null : row.notice_sent + NOTICE_LEAD_MS;
    const until = Math.max(day, row.not_before, told ?? t + NOTICE_WAIT_MS);
    if (!(day <= t)) return no(EXTENDED, until);
    if (told === null || !(told <= t) || !(row.not_before <= t)) return no(NOT_DUE, until);
    if (posted === null) throw new LifecycleError('posted_unreadable');
    if (posted !== false) return no(POSTED_DOCUMENTS);
  }
  if (await hasOpenRestoreRun(operation.tenantId, tx)) return no('restore_open');
  return { ok: true, tenant, shut };
}

/** How a deletion ends that `mayDelete` refused for good: never back to waiting. */
const refusedAs = (look: Extract<DeletionLook, { ok: false }>): SliceAnswer =>
  look.code === 'tenant_gone' || look.code === 'restore_open' || look.code === OTHER_REGION
    ? { failed: look.code }
    : { cancelled: look.code };

/**
 * `refusedAs` after `check`. One that waited for refunds, money or a payment page has a `not_before` of a process whose
 * clock may run ahead of the database's: it waits on, instead of ending as one that came too early.
 */
const refusedIn = (c: DeleteCursor, look: Extract<DeletionLook, { ok: false }>): SliceAnswer =>
  (c.waiting !== null || c.pageSince !== undefined) && look.code === NOT_DUE && look.until
    ? { wait: look.until }
    : refusedAs(look);

/** The closing a deletion compares with after its `check` (also one of an earlier release). */
const closingOf = (c: DeleteCursor): { at: string | null } | null =>
  c.closing ?? (c.tenant ? { at: c.tenant.closedAt } : null);

/**
 * Whether this deletion itself is past the line: its own cursor only, never what another deletion of
 * the tenant did. Without a mark it is one that ran when the mark came with a release.
 */
const pastLine = (c: DeleteCursor): boolean =>
  c.removalStartedAt !== null ||
  !PHASES_BEFORE_REMOVAL.includes(c.phase) ||
  c.filesRemoved !== null;

/** How often staff closed the tenant: a closing of theirs is not taken back by a deletion. */
const CLOSINGS_SQL = `(select count(*)::int from platform.staff_audit a
  where a.target = 'tenant:' || $1::uuid::text and a.action = 'tenants.close')`;

/** The line closed the tenant, and a deletion gave it back: in the audit log, apart from what staff close and open. */
const LINE_CLOSED = 'lifecycle.line_closed';
const GIVEN_BACK = 'lifecycle.given_back';
async function noteLine(tx: SqlRunner, action: string, tenantId: string): Promise<void> {
  const id = newId();
  await staffAudit(
    {
      id,
      staffId: null,
      procedure: action,
      target: `tenant:${tenantId}`,
      input: null,
      requestId: id,
    },
    tx,
  );
}

/** Opens a tenant that the line closed, under its lock; false when staff have closed it since. */
async function openAgain(tx: SqlRunner, tenantId: string, closings: number): Promise<boolean> {
  const opened = await tx.query(
    `update platform.tenants set status = 'active', closed_at = null
      where id = $1::uuid and status = 'closed' and ${CLOSINGS_SQL} = $2::int
    returning id`,
    [tenantId, closings],
  );
  if (opened.length === 0) return false;
  await noteLine(tx, GIVEN_BACK, tenantId);
  return true;
}

/**
 * `giveBack` for a deletion that ended `failed` between its line and the closing of the tenant's database (its
 * tries were used up while that was away, say): nothing else would ever open the tenant again, for staff may not
 * reopen one with the mark. Only where the cursor proves that nothing was closed for good: `sealedAt` is saved
 * before such a closing commits, and a runner that lost the operation cannot save it any more. Never beside another
 * deletion of the tenant that came to its line. Safe to repeat: once it went through, the cursor has nothing to give.
 * The events that waited are noted in the same transaction, for this host may not reach their database.
 */
async function giveBackFailed({ id, tenantId }: Operation): Promise<void> {
  const opened = await authDb('admin').transaction(async (tx) => {
    await lockTenant(tx, tenantId);
    const [op] = await tx.query<{ closings: number }>(
      `select (o.cursor->'closedHere'->>'closings')::int as closings
         from platform.tenant_operations o
        where o.id = $1::uuid and o.kind = 'delete' and o.state = 'failed'
          and o.cursor->>'removalStartedAt' is not null and o.cursor->>'phase' = 'objects'
          and o.cursor->'closedHere'->>'closings' is not null
          and o.cursor->>'sealedAt' is null and o.cursor->>'filesRemoved' is null
          and not exists (select 1 from platform.tenant_operations x
                           where x.tenant_id = o.tenant_id and x.id <> o.id and ${removalBegunSql('x')})
        for update`,
      [id],
    );
    if (!op) return false;
    await tx.query(
      `update platform.tenant_operations
          set cursor = cursor - 'closedHere' - 'removalStartedAt', progress = progress - 'removalStartedAt'
        where id = $1::uuid`,
      [id],
    );
    if (!(await openAgain(tx, tenantId, op.closings))) return false;
    await tx.query(
      'update platform.tenant_operations set cursor = cursor || $2::text::jsonb where id = $1::uuid',
      [id, waitingEventsNote()],
    );
    return true;
  });
  if (opened) await sendNotedEvents(id);
}

/**
 * Whether a deletion before `operation` closed the tenant at its line and failed there, with nothing removed: then
 * no staff closed it, and its people could not come back since.
 */
async function closedByFailed({ id, tenantId }: Operation): Promise<boolean> {
  const [earlier] = await authDb('admin').query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.id <> $2::uuid and o.kind = 'delete' and o.state = 'failed'
        and o.cursor->'closedHere' is not null and o.cursor->>'filesRemoved' is null
      limit 1`,
    [tenantId, id],
  );
  return earlier !== undefined;
}

/** Whether the tenant is not closed: then its payment page is ended before the line. */
async function isShut(tenantId: string): Promise<boolean> {
  const [tenant] = await authDb('admin').query<{ status: string }>(
    'select status from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return tenant !== undefined && tenant.status !== 'closed';
}

/**
 * The line: right before the first removal, in one transaction that holds the tenant's row, it asks
 * `mayDelete` once more and writes the mark `removalStartedAt` with the lease-fenced checkpoint. So a
 * change of the tenant that came first is seen here, one that comes later finds `removalBegun`, and a
 * holder that lost its lease rolls back and stops. A tenant that is only shut is closed with it, since when it
 * is gone, and only while `page` is the payment page that is stored: the one that was ended just before
 * (`endStoredCheckout`; undefined: none was looked at). Another one: `again`, it is to be ended first.
 * Null once past the line, else how the deletion ends.
 * Everything inside goes over `tx`: a second connection could wait for the row this one holds.
 */
async function beginRemoval(
  operation: ClaimedOperation,
  c: DeleteCursor,
  ctx: SliceContext,
  page: string | null | undefined,
): Promise<SliceAnswer | 'again' | null> {
  // Before the lock: time spent waiting for it can only refuse more.
  const now = await ctx.databaseNow();
  // From the tenant's database, as late as it can be without a second connection under the lock: a
  // `TenantReachOffError` of either opening comes before the mark.
  if (!isAutomatic(operation)) await stillReached(operation.tenantId);
  const posted = await askPosted(operation);
  const line = await authDb('admin').transaction(
    async (
      tx,
    ): Promise<{ refused: SliceAnswer | 'again' } | { marked: DeleteCursor; kept: () => void }> => {
      // `update`, which also holds off a new restore run (its foreign key asks for this row).
      await lockTenant(tx, operation.tenantId);
      const look = await mayDelete(tx, operation, closingOf(c), now, posted);
      if (!look.ok) return { refused: refusedIn(c, look) };
      const marked: DeleteCursor = { ...c, removalStartedAt: now.toISOString() };
      delete marked.pageSince;
      if (look.shut) {
        const [stored] = await tx.query<{ page: string | null; closings: number }>(
          `select (select checkout_session_id from platform.tenant_billing
                    where tenant_id = $1::uuid) as page, ${CLOSINGS_SQL} as closings`,
          [operation.tenantId],
        );
        if (!stored || stored.page !== page) return { refused: 'again' };
        // In the database, so that it is the same moment to the microsecond: every later look compares it.
        await tx.query(
          `update platform.tenants t set status = 'closed', closed_at = ${GONE_AT_SQL} where t.id = $1::uuid`,
          [operation.tenantId],
        );
        await noteLine(tx, LINE_CLOSED, operation.tenantId);
        marked.closedHere = { closings: stored.closings };
      }
      const kept = await ctx.checkpointOn(
        tx,
        marked as unknown as Record<string, unknown>,
        progressOf(marked),
      );
      return { marked, kept };
    },
  );
  if ('refused' in line) return line.refused;
  line.kept();
  Object.assign(c, line.marked);
  delete c.pageSince;
  return null;
}

/**
 * Whether the tenant has a current subscription: a purchase that was being saved when the line closed it. The
 * lock on its row waits for that save (`auth_subscription_save` takes it first). A connection of its own, and
 * limits, for the tenant's hosting lock is held meanwhile.
 */
async function boughtMeanwhile(tenantId: string): Promise<boolean> {
  return authDb('admin').transaction(async (tx) => {
    await limitWaits(tx);
    await lockTenant(tx, tenantId, 'no key update');
    return hasCurrentSubscription(tx, tenantId);
  });
}

/** In this transaction nothing waits longer than its limit: the tenant's hosting lock is held beside it. */
const limitWaits = (tx: SqlRunner) =>
  tx.query(
    `select set_config('lock_timeout', $1, true), set_config('statement_timeout', $1, true)`,
    [`${CLOSE_SAVE_WAIT_MS}ms`],
  );

/**
 * Whether a deletion of the tenant, not cancelled, began to remove its data: a reopening must refuse
 * it. `conn` is the connection on which the caller holds `lockTenant`: a deletion that comes to the line
 * then waits for the caller, and one that passed it is seen here. It stays true when such a deletion
 * failed half-way, also when staff restored the tenant since.
 */
export async function removalBegun(tenantId: string, conn: SqlRunner): Promise<boolean> {
  const [row] = await conn.query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  return row !== undefined;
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

/** What was removed and kept of a tenant: the counts of a certificate. */
interface Removed {
  rows: Record<string, number>;
  filesRemoved: number;
  retained: Omit<RetainedEntry, 'kind'>[];
}

/**
 * What the certificate of `operation` counts: its own cursor and that of every earlier deletion of
 * the same tenant that failed past its line, for a deletion that ends `done` may find nothing left to
 * count. Each cursor holds only its own run, so nothing is counted twice; of the files an earlier one
 * counted at its start, those whose rows it did not remove are in a later count.
 */
async function removedInAll(operation: Operation, c: DeleteCursor): Promise<Removed> {
  const earlier = await authDb('admin').query<{ cursor: Record<string, unknown> | null }>(
    `select o.cursor from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.id <> $2::uuid and o.state = 'failed'
        and ${removalBegunSql('o')}
      order by o.created_at, o.id`,
    [operation.tenantId, operation.id],
  );
  const rows: Record<string, number> = {};
  const retained = new Map<string, Removed['retained'][number]>();
  let filesRemoved = c.filesRemoved ?? 0;
  for (const one of [...earlier.map((e) => cursorOf(e.cursor ?? {})), c]) {
    for (const [table, n] of Object.entries(one.rows)) rows[table] = (rows[table] ?? 0) + n;
    if (one !== c) filesRemoved += Math.min(one.filesRemoved ?? 0, one.rows.file_objects ?? 0);
    for (const { kind: _, ...file } of one.retained) retained.set(file.key, file);
  }
  return { rows, filesRemoved, retained: [...retained.values()] };
}

/** From here on nobody writes for the tenant: a deletion past its line only. True: until now somebody could. */
async function endWrites(tenantId: string): Promise<boolean> {
  return closeTenantToChanges(tenantId);
}

/** What the last question before the first removal found; `refunds`: how many are open. */
type LastLook =
  | { kept: null }
  | { kept: 'posted' }
  | { kept: 'refunds'; refunds: number }
  | { kept: 'advertising'; reason: FundsNotSettledReason }
  | { kept: 'documents' }
  | { kept: 'rows' }
  /** A subscription that is current: somebody paid at the moment of the line. */
  | { kept: 'bought' };

/**
 * `endWrites` before the first removal, with the questions about the tenant's rows asked once more in
 * the same transaction, where nobody can write any more: a posted document (`automatic` only),
 * refunds nobody knows the end of, advertising money that is not settled (`funds` only: also what came
 * in since it was asked for at Stripe), whether `documents` is all the posted documents there are, and
 * `unchanged`, whether the rows that are kept are still those that were written. One found: the closing
 * is undone with that transaction, so the tenant takes writes as before. `sealed`: an earlier closing by
 * a deletion stands, so a refund that is still open then is counted and holds nothing
 * (`refundsUnsettled`), and so does money (`fundsUnsettled`). `TenantNotClosedError`: it failed, and the tenant is proven to be open.
 * `bought`, given only when the line closed the tenant itself, is asked after all of them.
 * `stillHeld` runs last before the commit and throws when this runner no longer holds the operation: then
 * nothing is closed. It is told whether a deletion closes the database with it (`byUs`): not when the
 * database was closed already and by none (a move). The answer's `wasOpen`: writes were still let in.
 */
async function endWritesUnless(
  tenantId: string,
  o: {
    automatic: boolean;
    sealed: boolean;
    funds: boolean;
    now: Date;
    documents: DocumentsCursor;
    unchanged: (tx: Pick<TenantReadTx, 'query' | 'tenantId'>) => Promise<boolean>;
    bought: (() => Promise<boolean>) | null;
    stillHeld: (byUs: boolean) => Promise<void>;
  },
): Promise<
  LastLook & { unsettled: number; fundsLeft: FundsNotSettledReason | null; wasOpen: boolean }
> {
  let found: LastLook = { kept: null };
  let open = false;
  let unsettled = 0;
  let fundsLeft: FundsNotSettledReason | null = null;
  await closeTenantUnless(tenantId, async (tx, wasOpen) => {
    found = { kept: null };
    open = wasOpen;
    unsettled = 0;
    fundsLeft = null;
    if (o.automatic && (await anyPostedDocuments(tx))) {
      found = { kept: 'posted' };
      return true;
    }
    const refunds = await openRefunds(tx);
    if (refunds > 0 && (wasOpen || !o.sealed)) {
      found = { kept: 'refunds', refunds };
      return true;
    }
    const reason = o.funds ? await fundsUnsettled(tx, o.now) : null;
    if (reason && (wasOpen || !o.sealed)) {
      found = { kept: 'advertising', reason };
      return true;
    }
    if (!(await documentsUnchanged(tx, o.documents))) {
      found = { kept: 'documents' };
      return true;
    }
    if (!(await o.unchanged(tx))) {
      found = { kept: 'rows' };
      return true;
    }
    if (o.bought && (await o.bought())) {
      found = { kept: 'bought' };
      return true;
    }
    unsettled = refunds;
    fundsLeft = reason;
    await o.stillHeld(wasOpen || o.sealed);
    return false;
  });
  return { ...(found as LastLook), unsettled, fundsLeft, wasOpen: open };
}

/** Whether a deletion of an earlier release, past its line, is about to remove documents nobody wrote. */
async function postedUnkept(tenantId: string, c: DeleteCursor): Promise<boolean> {
  return c.documents === null && (await postedDocuments(tenantId));
}

/** One batch of the purge: the rows that went, or null when a foreign key refused it. */
async function purgeOne(
  tenantId: string,
  table: string,
  batchSize: number,
): Promise<number | null> {
  try {
    const n = await purgeTenantBatch(tenantId, table, batchSize);
    return n;
  } catch (error) {
    // 23503, foreign_key_violation: a row came into a table that was emptied before.
    if ((error as { code?: unknown } | null)?.code === '23503') return null;
    throw error;
  }
}

/** The runner of kind `delete` with `options` (tests); the tick's default is `deleteRunner`. */
export function createDeleteRunner(options: DeleteRunnerOptions = {}): LifecycleRunner {
  const pageSize = options.pageSize ?? DELETE_PAGE_ROWS;
  const batchSize = options.batchSize ?? DELETE_BATCH_ROWS;
  const cancelSubscriptions = options.cancelSubscriptions !== false;
  const retainedTables = options.retainedTables ?? RETAINED_ON_DELETION;

  async function run(operation: ClaimedOperation, ctx: SliceContext): Promise<SliceAnswer> {
    const tenantId = operation.tenantId;
    const holdsForNames = options.releaseNames ?? releasesNames();
    const c = cursorOf(operation.cursor, operation.progress);
    const room = () => ctx.left() >= DELETE_SLICE_RESERVE_MS;
    const save = () => ctx.checkpoint(c as unknown as Record<string, unknown>, progressOf(c));
    /** `save` while the tenant's hosting lock is held: it waits for nothing longer than its limit. */
    const saveInTime = async () => {
      const kept = await authDb('admin').transaction(async (tx) => {
        await limitWaits(tx);
        return ctx.checkpointOn(tx, c as unknown as Record<string, unknown>, progressOf(c));
      });
      kept();
    };
    /**
     * Takes the mark back, and with it the closing when it was this deletion's: nothing was removed. The one
     * place that does, and it saves the cursor as it stands, in the same transaction. One that staff closed
     * since the line stays closed. Then the events that waited are sent, as after `tenants.reopen`: they are
     * noted in that transaction, so a process that dies here leaves them to the next tick.
     */
    const giveBack = async (): Promise<void> => {
      c.removalStartedAt = null;
      const { closedHere } = c;
      if (!closedHere) return save();
      delete c.closedHere;
      const given = await authDb('admin').transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        const opened = await openAgain(tx, tenantId, closedHere.closings);
        const kept = await ctx.checkpointOn(
          tx,
          c as unknown as Record<string, unknown>,
          progressOf(c),
        );
        if (opened) {
          await tx.query(
            'update platform.tenant_operations set cursor = cursor || $2::text::jsonb where id = $1::uuid',
            [operation.id, waitingEventsNote()],
          );
        }
        return { kept, opened };
      });
      given.kept();
      await options.afterGivenBack?.(operation.id);
      if (given.opened) await sendNotedEvents(operation.id);
    };
    const billingOf = () => ({
      platform: platformApi('admin'),
      db: authDb('admin'),
      stripe: createStripeClient(),
    });
    /**
     * Ends the payment page of a tenant that is only shut. `page`: it is over (null: there is none); else how
     * the deletion goes on. Somebody who paid, or may have, is waited for: the page is paid within minutes.
     */
    const endPage = async (): Promise<{ page: string | null } | { answer: SliceAnswer }> => {
      // A fresh lease for the calls to Stripe.
      await save();
      try {
        const billing = billingOf();
        const ended = await endStoredCheckout(tenantId, billing);
        const uses = () => hasCurrentSubscription(authDb('admin'), tenantId);
        if (await uses()) return { answer: { cancelled: NOT_CLOSED } };
        // One left behind `unpaid` runs again once its debt is paid, and that event may be missing too.
        if ('over' in ended) {
          const left = cancelSubscriptions
            ? await openStripeSubscriptionIds(authDb('admin'), tenantId)
            : [];
          if (!(await runsAtStripe(left, billing))) return { page: ended.over };
          if (await uses()) return { answer: { cancelled: NOT_CLOSED } };
        } else if (ended.refused === 'has_subscription') {
          return { answer: { cancelled: NOT_CLOSED } };
        }
      } catch (error) {
        console.error(`lifecycle: payment_page.unanswered tenant ${tenantId} ${scrubError(error)}`);
      }
      c.pageSince ??= (await ctx.databaseNow()).toISOString();
      await save();
      return { answer: { wait: new Date(ctx.now.getTime() + DELETE_PAGE_WAIT_MS) } };
    };
    /**
     * A try that finds the tenant closed by the line of an earlier one, and nothing removed: whether somebody
     * uses it by now, asked of our rows and of Stripe (`runsAtStripe`) before it goes on. Null: nobody does. Else
     * it is given back (`giveBack`), and how the deletion goes on. Without an answer it waits open, as before the
     * line: a closed one would wait behind a switch that may go off, and never be opened. But where a try may have
     * closed its database for good, its people could buy what they cannot use: closed it asks again at the
     * next tick, which is no attempt either.
     */
    const askAgain = async (): Promise<SliceAnswer | null> => {
      // A fresh lease for the calls to Stripe.
      await save();
      let uses: boolean | null = null;
      try {
        uses = await hasCurrentSubscription(authDb('admin'), tenantId);
        const left =
          uses || !cancelSubscriptions
            ? []
            : await openStripeSubscriptionIds(authDb('admin'), tenantId);
        if (left.length > 0) uses = await runsAtStripe(left, billingOf());
      } catch (error) {
        uses = null;
        console.error(`lifecycle: subscription.unanswered tenant ${tenantId} ${scrubError(error)}`);
      }
      if (uses === false) return null;
      const open =
        c.sealedAt === undefined ||
        (await tenantIsOpen(tenantId).catch((error: unknown) => {
          // Not for this host to say: the operation goes to one that reaches the database.
          if (error instanceof TenantReachOffError) throw error;
          return false;
        }));
      if (uses === null && !open) return { more: true };
      if (open) delete c.sealedAt;
      if (uses) {
        await giveBack();
        // As for `bought`: when he cannot work in it, staff have to hear of that.
        return open ? { cancelled: NOT_CLOSED } : { failed: NOT_CLOSED_FOR_DELETION };
      }
      c.pageSince ??= (await ctx.databaseNow()).toISOString();
      await giveBack();
      return { wait: new Date(ctx.now.getTime() + DELETE_PAGE_WAIT_MS) };
    };
    /**
     * Waits for `refunds` that nobody knows the end of: kept with the number, and since when. `keep` saves it:
     * past the line `giveBack`.
     */
    const waitForRefunds = async (refunds: number, keep = save): Promise<SliceAnswer> => {
      const before = c.waiting?.for === 'refunds' ? c.waiting.since : null;
      const since = before ?? (await ctx.databaseNow()).toISOString();
      c.waiting = { for: 'refunds', refunds, since };
      await keep();
      return { wait: new Date(ctx.now.getTime() + DELETE_REFUND_WAIT_MS) };
    };
    /**
     * Waits for advertising money that is not settled. `since` counts from when the reason last changed;
     * a look without an answer changes neither. `keep` as above.
     */
    const waitForFunds = async (
      { reason, unanswered }: FundsHold,
      keep = save,
    ): Promise<SliceAnswer> => {
      const before = c.waiting?.for === 'advertising' ? c.waiting : null;
      if (!before || (before.reason !== reason && !unanswered)) {
        c.waiting = { for: 'advertising', reason, since: (await ctx.databaseNow()).toISOString() };
      } else {
        c.waiting = { for: 'advertising', reason: before.reason, since: before.since };
      }
      delete c.fundsSettledAt;
      await keep();
      return { wait: new Date(ctx.now.getTime() + DELETE_FUNDS_WAIT_MS) };
    };
    /**
     * Settles the advertising money for a slice, unless it was found settled a moment ago. Null: nothing
     * of it is left, or an earlier deletion closed the tenant's database for good, so that nothing of it
     * can be booked any more (`fundsUnsettled` says then what was left). Without a fair time for it: `more`.
     */
    const holdForFunds = async (): Promise<SliceAnswer | null> => {
      if (!cancelSubscriptions) return null;
      const age = c.fundsSettledAt
        ? (await ctx.databaseNow()).getTime() - Date.parse(c.fundsSettledAt)
        : Number.NaN;
      if (age >= 0 && age < FUNDS_FRESH_MS) return null;
      if (await sealedByDeletion(tenantId)) return null;
      if (!(await mayHaveFunds(tenantId))) return null;
      // No checkpoint: it is passed by, and stays the first one due.
      if (ctx.left() < fundsTimeMs(ctx.now, operation)) return { more: true };
      // A fresh lease for the calls to Stripe.
      await save();
      const hold = await settleFunds(tenantId, ctx.left() - FUNDS_RESERVE_MS);
      if (hold) return waitForFunds(hold);
      c.fundsSettledAt = (await ctx.databaseNow()).toISOString();
      if (c.waiting?.for === 'advertising') c.waiting = null;
      await save();
      return null;
    };
    /**
     * Ends at Stripe what is left of the tenant's subscriptions, once its rows are gone: one left `unpaid` would
     * take the payment of an old invoice for data that is no more. Each is asked for on its own, so that one
     * Stripe refuses keeps no other. False: one is left, and the deletion holds and tries again at its next look.
     * It cannot fail by it, nor give anything back; staff are alarmed after 6 hours (`deletion_subscription`).
     */
    const endLeft = async (): Promise<boolean> => {
      if (!cancelSubscriptions) return true;
      const ended = new Set(c.stripeEnded);
      const left = (await openStripeSubscriptionIds(authDb('admin'), tenantId)).filter(
        (id) => !ended.has(id),
      );
      let refused: TenantDeleteError | null = null;
      for (const id of left) {
        // A fresh lease for the calls to Stripe.
        await save();
        try {
          await cancelOne(id, createStripeClient(), STRIPE_BOUND);
          c.stripeEnded = [...(c.stripeEnded ?? []), id];
        } catch (error) {
          // Without a client, a key that is missing say, it is as little ended as by a refusal.
          refused ??=
            error instanceof TenantDeleteError
              ? error
              : new TenantDeleteError(id, stripeReason(error), { cause: error });
        }
      }
      if (!refused) {
        if (left.length === 0 && !c.stripeSince) return true;
        delete c.stripeSince;
        delete c.stripeSubscriptionId;
        await save();
        return true;
      }
      console.error(
        `lifecycle: subscription.not_ended tenant ${tenantId} ${refused.subscriptionId} ${refused.reason}`,
      );
      c.stripeSubscriptionId = refused.subscriptionId;
      c.stripeSince ??= (await ctx.databaseNow()).toISOString();
      await save();
      return false;
    };
    const enter = async (phase: DeletePhase, keep = save) => {
      c.phase = phase;
      await keep();
      await options.afterPhase?.(phase, operation.id);
    };

    const keptFile = ({ key, kind, rows, bytes, sha256 }: RetainedFile, lost = 0) => {
      c.retained.push({ key, kind, rows, bytes, sha256, ...(lost > 0 ? { lost } : {}) });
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
          keptFile(done);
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
        const from = s.source.books ? countedFrom(first.at) : null;
        run.file = newRetainedFile({
          tenantId,
          kind: s.source.kind,
          name: `${month.name}-deletion-${operation.id}${suffix}`,
          source: 'deletion',
          periodFrom: month.from,
          periodTo: month.to,
          expiresAt: expiresAfter(from ?? month.to, c.keepYears),
          ...(from ? { countedFrom: from } : {}),
          after: run.after,
        });
      }
    };

    /** A new pass over the retained tables; from the line back to `retain`. */
    const keepAgain = (tries: number) => {
      c.keep = { pass: (c.keep?.pass ?? 0) + 1, tries, standing: null, run: newRun() };
      c.phase = 'retain';
    };

    /** Starts the list of the purge again, or how the deletion ends when it was started too often. */
    const purgeAgain = async (reason: string): Promise<SliceAnswer | null> => {
      const p = c.purge;
      if (!p) return { failed: 'cursor_lost' };
      const restarts = p.restarts ?? 0;
      if (restarts >= PURGE_RESTARTS) return { failed: reason };
      p.restarts = restarts + 1;
      // Past the last table both audit tables were found empty: what is there now is not kept yet.
      // Before that the tail stands, so that no row is kept twice.
      if (p.index >= p.tables.length) {
        p.tail = newRun();
        p.tailDone = false;
        p.tails = (p.tails ?? 0) + 1;
      }
      p.index = 0;
      c.phase = 'purge';
      await save();
      return null;
    };

    for (;;) {
      if (!room()) return { more: true };
      switch (c.phase) {
        case 'check': {
          const now = await ctx.databaseNow();
          let look: DeletionLook;
          try {
            look = await mayDelete(
              authDb('admin'),
              operation,
              c.closing,
              now,
              await askPosted(operation),
            );
          } catch (error) {
            if (!(error instanceof LifecycleError) || error.code !== 'posted_unreadable')
              throw error;
            // The tenant's database is away: the same deletion, its notice sent, looks again later.
            // `deletion_stuck` tells staff when that goes on. Nothing is open here that a wait leaves behind.
            if (c.waiting) c.waiting.unanswered = true;
            await save();
            return { wait: new Date(now.getTime() + NOTICE_WAIT_MS) };
          }
          const tenant = look.tenant;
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
          if (!look.ok && look.code === NOT_CLOSED) return refusedAs(look);
          c.closing = { at: tenant.closedAt, by: operation.requestedBy };
          // Kept before every wait: the closing, and a place at the back of the claim order.
          const waitUntil = async (until: Date): Promise<SliceAnswer> => {
            await save();
            return { wait: until };
          };
          if (!look.ok) {
            if (look.code === SWITCHED_OFF) c.paused = SWITCHED_OFF;
            return look.until ? waitUntil(look.until) : refusedAs(look);
          }
          // Before Stripe is asked: without a store the audit log cannot be kept.
          if (!opsStore()) return { failed: 'no_store' };
          if ((await withoutRestoreRun(tenantId, {}, async () => null)).open) {
            return { failed: 'restore_open' };
          }
          if (await exportRunning(tenantId)) {
            return waitUntil(new Date(ctx.now.getTime() + DELETE_EXPORT_WAIT_MS));
          }
          // Before anything is changed at Stripe: a tenant that waits may still be opened again.
          const refunds = await openRefundsOf(tenantId);
          if (refunds > 0 && !(await sealedByDeletion(tenantId))) {
            return waitForRefunds(refunds);
          }
          if (c.waiting?.for === 'refunds') c.waiting = null;
          // As late as it can be before the subscriptions: what it does ends the advertising of a
          // tenant that is to go, and pays back what is left.
          const funds = await holdForFunds();
          if (funds) return funds;
          c.waiting = null;
          await save();
          // Of one that is only shut all are over, and one that is not was bought since the look.
          if (cancelSubscriptions && !look.shut) {
            if (isAutomatic(operation) && (await closedByFailed(operation))) {
              // Closed by a deletion before this one, not by staff: an old debt may have been paid since, and
              // its event be missing. The row is right then, and the day moves on with it.
              try {
                const left = await openStripeSubscriptionIds(authDb('admin'), tenantId);
                if (await runsAtStripe(left, billingOf())) return { cancelled: EXTENDED };
              } catch (error) {
                console.error(
                  `lifecycle: subscription.unanswered tenant ${tenantId} ${scrubError(error)}`,
                );
                return waitUntil(new Date(ctx.now.getTime() + DELETE_PAGE_WAIT_MS));
              }
              // A fresh lease for the calls that cancel.
              await save();
            }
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
          c.tenant = tenant;
          c.retainBefore = fixed?.bound ?? null;
          c.keepYears = Number(fixed?.years ?? DEFAULT_AUDIT_KEEP_YEARS);
          c.retain = newRun();
          delete c.stripeSubscriptionId;
          await enter('retain');
          break;
        }
        case 'retain':
        case 'documents': {
          // Not the look that decides (`beginRemoval`): it only ends early what would end there.
          if (!pastLine(c)) {
            const look = await mayDelete(
              authDb('admin'),
              operation,
              closingOf(c),
              await ctx.databaseNow(),
              await askPosted(operation),
            );
            if (!look.ok) return refusedIn(c, look);
          }
          if (c.waiting) {
            // It waited at the line: asked before the tables are written once more.
            const refunds = await openRefundsOf(tenantId);
            if (refunds > 0 && !(await sealedByDeletion(tenantId))) {
              return waitForRefunds(refunds);
            }
            const funds = c.waiting.for === 'advertising' ? await holdForFunds() : null;
            if (funds) return funds;
          }
          const store = opsStore();
          if (!store) return { failed: 'no_store' };
          if (c.phase === 'documents') {
            c.documents ??= newDocuments();
            const kept = await keepDocuments({
              store,
              tenantId,
              operationId: operation.id,
              years: c.keepYears,
              cursor: c.documents,
              accepted: c.acceptLostFiles ?? null,
              room,
              save,
              registered: keptFile,
              ...(options.documents ? { options: options.documents } : {}),
            });
            if (kept === 'more') return { more: true };
            if (kept !== 'done') return kept;
            await enter('objects');
            break;
          }
          const sources = [{ source: AUDIT_ROW_SOURCE, window: { to: c.retainBefore } }];
          if (!(await retain(store, c.retain, sources, ''))) return { more: true };
          if (retainedTables.length > 0) {
            if (c.keep === null) keepAgain(1);
            const keep = c.keep as KeptPass | null;
            if (keep === null) return { failed: 'cursor_lost' };
            if (keep.standing === null) {
              // Read before the first row: whatever changes from here on differs at the line.
              keep.standing = await getTenantDb(tenantId).read((tx) =>
                standingOf(tx, retainedTables),
              );
              await save();
            }
            const tables = retainedTables.map((t) => ({ source: tableRowSource(t), window: {} }));
            if (!(await retain(store, keep.run, tables, `-rows-${keep.pass}`))) {
              return { more: true };
            }
          }
          // Documents that are written already stay so: the line compares them.
          await enter('documents');
          break;
        }
        case 'objects': {
          if (!c.tenant) return { failed: 'cursor_lost' };
          const store = opsStore();
          if (!store) return { failed: 'no_store' };
          if (c.filesRemoved === null && c.documents?.step !== 'done') {
            // A cursor of an earlier release, before its first removal.
            await enter('documents');
            break;
          }
          // Before the count below is saved: that alone would read as past the line.
          if (!pastLine(c)) {
            // Stripe once more, unless it was asked a moment ago: a payment nobody was told of.
            const funds = await holdForFunds();
            if (funds) {
              // Settling changes rows that are kept: they are written once more after it.
              if (!('more' in funds)) {
                keepAgain(1);
                await save();
              }
              return funds;
            }
            if (!room()) return { more: true };
            // As late as it can be: the page somebody opens after this is found at the line.
            let page: string | null | undefined;
            if (await isShut(tenantId)) {
              const ended = await endPage();
              if ('answer' in ended) return ended.answer;
              page = ended.page;
            }
            const stop = await beginRemoval(operation, c, ctx, page);
            if (stop === 'again') break;
            if (stop) return stop;
            await options.afterLine?.(operation.id);
          } else if (c.closedHere && c.filesRemoved === null) {
            const back = await askAgain();
            if (back) return back;
          }
          if (c.filesRemoved === null && c.documents) {
            let last: Awaited<ReturnType<typeof endWritesUnless>>;
            const at = await ctx.databaseNow();
            try {
              last = await endWritesUnless(tenantId, {
                automatic: isAutomatic(operation),
                sealed: await sealedOnce(tenantId),
                funds: cancelSubscriptions,
                now: at,
                documents: c.documents,
                unchanged: async (tx) =>
                  sameStanding(
                    retainedTables,
                    c.keep?.standing ?? null,
                    await standingOf(tx, retainedTables),
                  ),
                bought: c.closedHere ? () => boughtMeanwhile(tenantId) : null,
                stillHeld: async (byUs) => {
                  if (byUs) c.sealedAt ??= at.toISOString();
                  await saveInTime();
                },
              });
            } catch (error) {
              // Any other error may hide a closing that was committed: the mark stays.
              const closedByOthers = error instanceof TenantNotBeingDeletedError;
              if (!closedByOthers && !(error instanceof TenantNotClosedError)) throw error;
              // Not closed by this deletion, nothing removed: the next try asks everything anew at the line.
              delete c.sealedAt;
              await giveBack();
              if (!closedByOthers) throw error.cause;
              // Refused before the last look could ask for refunds. One that is open is waited for
              // whoever holds the tenant: no deletion closed it, so a refund can still be settled.
              const refunds = await openRefundsOf(tenantId);
              if (refunds === 0) {
                if (c.waiting) {
                  c.waiting = null;
                  await save();
                }
                throw error;
              }
              // Settling them changes the rows that are kept: they are written once more after it.
              keepAgain(1);
              return waitForRefunds(refunds);
            }
            if (last.kept !== null) {
              // Something came or changed since the look at the line. Nothing was removed and nothing is
              // closed: without its mark (`giveBack`) the deletion never came to the line. It ends, or comes
              // here again.
              // Closed before this look by a deletion, it still is.
              if (last.wasOpen) delete c.sealedAt;
              if (last.kept === 'refunds') {
                // Settling them changes the rows that are kept: they are written once more after it.
                keepAgain(1);
                return waitForRefunds(last.refunds, giveBack);
              }
              if (last.kept === 'advertising') {
                // Money came in, or a refund came back, since Stripe was asked: it is settled first.
                keepAgain(1);
                return waitForFunds({ reason: last.reason, unanswered: false }, giveBack);
              }
              if (last.kept === 'documents') {
                const { pass } = c.documents;
                if (pass >= DOCUMENT_PASSES) {
                  c.documents.problem = { code: DOCUMENTS_INCOMPLETE, documents: [] };
                  await giveBack();
                  return { failed: DOCUMENTS_INCOMPLETE };
                }
                c.documents = newDocuments(pass + 1);
                await enter('documents', giveBack);
                break;
              }
              if (last.kept === 'rows') {
                const tries = c.keep?.tries ?? 0;
                if (tries >= KEPT_ROWS_PASSES) {
                  await giveBack();
                  return { failed: KEPT_ROWS_CHANGED };
                }
                keepAgain(tries + 1);
                await giveBack();
                break;
              }
              await giveBack();
              if (last.kept === 'posted') return { cancelled: POSTED_DOCUMENTS };
              // Somebody paid. When an earlier try closed the database for good and died, he cannot work in it:
              // staff have to hear of that.
              return last.wasOpen ? { cancelled: NOT_CLOSED } : { failed: NOT_CLOSED_FOR_DELETION };
            }
            c.waiting = null;
            if (last.unsettled > 0) c.refundsUnsettled = last.unsettled;
            if (last.fundsLeft) c.fundsUnsettled = last.fundsLeft;
          } else {
            await endWrites(tenantId);
            if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };
          }
          if (c.filesRemoved === null) {
            const [row] = await getTenantDb(tenantId).read((tx) =>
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
          await endWrites(tenantId);
          // After it: nothing is posted between the look and the first row that goes.
          if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };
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
              const suffix = p.tails ? `-tail-${p.tails + 1}` : '-tail';
              if (!(await retain(store, p.tail, tail, suffix))) {
                // As above: the tables passed on the way here, though the tail itself kept nothing yet.
                await save();
                return { more: true };
              }
              p.tailDone = true;
              await save();
              continue;
            }
            const n = await purgeOne(tenantId, table, batchSize);
            if (n === null) {
              const stop = await purgeAgain(PURGE_REFUSED);
              if (stop) return stop;
            } else if (n > 0) {
              c.rows[table] = (c.rows[table] ?? 0) + n;
              await save();
            } else {
              p.index += 1;
            }
          }
          if (!room()) {
            await save();
            return { more: true };
          }
          // Before the rest goes in one call: a late row of the audit log is kept like the others.
          if ((await tenantRowsLeft(tenantId, p.tables)).length > 0) {
            const stop = await purgeAgain(ROWS_LEFT);
            if (stop) return stop;
            break;
          }
          await enter('platform');
          break;
        }
        case 'names': {
          // Whatever this process's settings say: one that holds put it here, and another that took it over
          // and went on would leave the names at the hosting.
          const names = await ownNames(tenantId);
          if (names.length === 0) {
            c.waiting = null;
            await enter('platform');
            break;
          }
          const since = c.waiting?.for === 'names' ? c.waiting.since : null;
          c.waiting = {
            for: 'names',
            names,
            since: since ?? (await ctx.databaseNow()).toISOString(),
          };
          await save();
          // It may hold for days: what is left at Stripe ends now. Either way the names go on leaving.
          await endLeft();
          return { hold: new Date(ctx.now.getTime() + DELETE_NAMES_HOLD_MS) };
        }
        case 'platform': {
          const tenant = c.tenant;
          if (!tenant) return { failed: 'cursor_lost' };
          // Here and not after `purge`, so that one of an earlier release, already past it, holds too.
          const named = (await ownNames(tenantId)).length;
          if (named > 0 && holdsForNames) {
            await enter('names');
            break;
          }
          // Right in a local run; on a hosted staff process it says that `APP_ENV` is missing.
          if (named > 0) console.warn(`lifecycle: deletion.domains_not_awaited ${named}`);
          if (!(await endLeft())) {
            return { hold: new Date(ctx.now.getTime() + DELETE_NAMES_HOLD_MS) };
          }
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
          // Only a deletion of a release without the mark, or a mark that was taken away: rows may
          // have come since the look, and the last sweep below would keep none of their audit rows.
          const wasOpen = await endWrites(tenantId);
          if (wasOpen && c.purge) {
            c.phase = 'purge';
            await save();
            break;
          }
          // A fresh lease for the platform transaction, and the proof this holder still has it.
          await save();
          const removed = await removedInAll(operation, c);
          const result = resultOf({
            ...removed,
            filesLost: c.documents?.lost,
            revenue: c.revenue.outcome,
            refundsUnsettled: c.refundsUnsettled,
            fundsUnsettled: c.fundsUnsettled,
          });
          // On the list outside the databases first: a restore of the platform database brings the
          // tenant back and takes the certificate away.
          const store = opsStore();
          if (!store) return { failed: 'no_store' };
          await listDeletion(store, {
            tenantId,
            operationId: operation.id,
            name: tenant.name,
            subdomain: tenant.subdomain,
            closedAt: tenant.closedAt,
            at: (await ctx.databaseNow()).toISOString(),
            ...removed,
          });
          try {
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
                    JSON.stringify(removed.rows),
                    removed.filesRemoved,
                    JSON.stringify(removed.retained),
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
                // An earlier deletion that failed while it held still says which names it waited for.
                await tx.query(
                  `update platform.tenant_operations
                      set cursor = cursor - 'waiting',
                          progress = progress - 'names' - 'waitingFor' - 'waitingSince'
                    where tenant_id = $1::uuid and id <> $2::uuid and progress ? 'names'`,
                  [tenantId, operation.id],
                );
              },
              // `endLeft` cancelled them all a moment ago: asked once more here, a silent Stripe would fail it.
              { cancelSubscriptions: false, revenue: false, settleFunds: false },
            );
          } catch (error) {
            if (!(error instanceof TenantRowsLeftError)) throw error;
            const stop = await purgeAgain(ROWS_LEFT);
            if (stop) return stop;
            break;
          }
          return { done: result };
        }
        default:
          // Of a newer release: nothing is written over its cursor. A server that knows it goes on, or it ends
          // `failed`, past its line.
          throw Object.assign(new Error('a deletion in a phase this release does not know'), {
            code: 'unknown_phase',
          });
      }
    }
  }

  async function cleanup(operation: Operation): Promise<void> {
    const row = await readOperationRow(operation.id).catch((error: unknown) => {
      throw new CleanupOwedError(error);
    });
    if (!row) return;
    /** What failed, each on its own: one that does holds up no other. */
    const failed: unknown[] = [];
    const attempt = async (one: () => Promise<void>, as = (error: unknown) => error) => {
      try {
        await one();
      } catch (error) {
        failed.push(as(error));
      }
    };
    // First, and owed until it went through: nobody else would ever open the tenant.
    if (row.state === 'failed') {
      await attempt(
        () => giveBackFailed(operation),
        (error) => new CleanupOwedError(error),
      );
    }
    const c = cursorOf(row.cursor ?? {});
    for (const file of [c.retain.file, c.keep?.run.file, c.documents?.file, c.purge?.tail.file]) {
      if (!file) continue;
      await attempt(async () => {
        const store = opsStore();
        if (store) await leaveRetainedFile(store, operation.tenantId, file);
      });
    }
    if (failed.length > 0) throw failed[0];
  }

  return {
    run: (operation, ctx) =>
      run(operation, ctx).catch((error: unknown) => {
        if (error instanceof TenantNotBeingDeletedError) return { failed: NOT_CLOSED_FOR_DELETION };
        throw error;
      }),
    cleanup,
  };
}

/** The runner of kind `delete` (`LIFECYCLE_RUNNERS`). */
export const deleteRunner: LifecycleRunner = createDeleteRunner();
