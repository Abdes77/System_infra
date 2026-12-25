// `tenants.delete` (docs/ARCHITECTURE.md section 13): ends a closed tenant for good. It first
// cancels at Stripe every subscription of the tenant that is not `canceled` (`cancelSubscription`
// of `@erp/server`; "already cancelled" and "no such subscription" count as done, design part-06
// 4.3): any other failure stops the deletion with `TenantDeleteError` before anything is removed,
// and the procedure answers `CONFLICT` `stripe_cancel_failed` naming the subscription. Then the
// procedure marks the tenant (`removal_started_at`), so that nobody opens it again, or answers
// `CONFLICT` `reopened` when staff opened it meanwhile (also when it was closed anew since). Then it
// removes the tenant's objects from the object store (`t/<tenant>/…`), runs
// `tenant_fn.purge_tenant` in the tenant's database, and in one platform transaction removes the
// tenant's platform rows (its restore runs and billing notices included; its `trial_uses` rows
// stay, the "one card-less trial per address ever" rule outlives the tenant) and its sign-in rows
// (`../auth/tenant-data.ts`; users who belong to other tenants keep their account) and writes the
// `staff_audit` row, whose detail names the organization's `stripe_customer_id` and the
// `stripe_subscription_id` of every deleted subscription row. A tenant with an open restore run is
// refused (`CONFLICT` `restore_open`). Only the local tools that delete test tenants with stand-in
// Stripe ids skip the cancelling (`{ cancelSubscriptions: false }`); the procedure never does.
import { authDb, purgeTenantData, type SqlRunner } from '@erp/db';
import { cancelSubscription, createStripeClient } from '@erp/server';
import { objectStore } from '@erp/server/adapters';
import { deleteAuthRows, openStripeSubscriptionIds } from '../auth/tenant-data.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  /** Runs once the subscriptions are cancelled, before anything is removed; a throw stops there. */
  beforeRemoval?: () => Promise<void>;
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
async function cancelTenantSubscriptions(tenantId: string): Promise<void> {
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
  if (ids.length === 0) return;
  const stripe = createStripeClient();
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
 * Deletes one tenant completely: first it cancels its Stripe subscriptions (unless
 * `options.cancelSubscriptions` is false; a failure throws `TenantDeleteError` and nothing is
 * deleted), then its objects in the object store, its rows in its tenant
 * database, its platform rows and its sign-in rows. The objects go first, while the rows that
 * name them still exist, so a failure there leaves every row in place. It does not look at the tenant's status: the staff procedure refuses an active
 * tenant before it calls this. `beforeCommit` runs inside the platform transaction, after the
 * rows are gone, with the Stripe ids; a throw there leaves the platform and sign-in rows in place.
 * Safe to run again after a failure: the purge deletes what is left.
 */
export async function deleteTenant(
  tenantId: string,
  beforeCommit?: (tx: SqlRunner, deleted: DeletedTenant) => Promise<void>,
  options: DeleteTenantOptions = {},
): Promise<DeletedTenant> {
  if (!UUID.test(tenantId)) throw new TypeError('deleteTenant: the tenant id must be a UUID');
  // Before anything is removed: a subscription left running would go on charging (Q6.45).
  if (options.cancelSubscriptions !== false) await cancelTenantSubscriptions(tenantId);
  await options.beforeRemoval?.();
  // Only the prefix of this tenant; a second call finds nothing there and succeeds.
  await objectStore()?.removeTenant(tenantId.toLowerCase());
  await purgeTenantData(tenantId);
  return authDb('admin').transaction(async (tx) => {
    // Signups of the tenant go first: they name its users, and funnel events name them.
    await tx.query(
      `delete from platform.funnel_events
        where tenant_id = $1::uuid
           or signup_id in (select id from platform.signups where tenant_id = $1::uuid)`,
      [tenantId],
    );
    await tx.query('delete from platform.signups where tenant_id = $1::uuid', [tenantId]);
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
    await tx.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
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
 * or `cancelled`. `tenants.delete` refuses such a tenant (`CONFLICT` `restore_open`), and the
 * pruning of local test tenants (`tools/db/prune-test-tenants.mjs`) keeps it.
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

export const tenantsDelete = impl.tenants.delete.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const [tenant] = await authDb('admin').query<{
    status: string;
    subdomain: string;
    closed_at: string | null;
  }>(
    'select status, subdomain, closed_at::text as closed_at from platform.tenants where id = $1::uuid',
    [input.tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();
  if (tenant.status !== 'closed') {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'not_closed' }] } });
  }
  if (input.confirmSubdomain.trim().toLowerCase() !== tenant.subdomain) {
    throw errors.VALIDATION({
      data: { issues: [{ path: 'confirmSubdomain', code: 'subdomain_mismatch' }] },
    });
  }
  // An open restore run (part 38) is ended (`done`, `failed`, `cancelled`) before its tenant goes.
  if (await hasOpenRestoreRun(input.tenantId)) {
    throw errors.CONFLICT({ data: { reason: 'restore_open' } });
  }
  // From here on the workspace cannot be opened again (`tenants.reopen`), also when the removal fails
  // half-way: a part of its data is gone. The cancelling took its time, so what was read above is read
  // again under the lock of the tenant row: staff who opened it since win, also when it was closed anew
  // (that closing nobody confirmed), and so does a restore that began (its row waits for this lock).
  const beforeRemoval = (): Promise<void> =>
    authDb('admin').transaction(async (tx) => {
      const [now] = await tx.query<{ same: boolean }>(
        `select status = 'closed' and closed_at is not distinct from $2::timestamptz as same
           from platform.tenants where id = $1::uuid for update`,
        [input.tenantId, tenant.closed_at],
      );
      // Another deletion was faster.
      if (!now) throw errors.NOT_FOUND();
      if (!now.same) throw errors.CONFLICT({ data: { reason: 'reopened' } });
      if (await hasOpenRestoreRun(input.tenantId, tx)) {
        throw errors.CONFLICT({ data: { reason: 'restore_open' } });
      }
      await tx.query(
        `update platform.tenants set removal_started_at = coalesce(removal_started_at, now())
          where id = $1::uuid`,
        [input.tenantId],
      );
    });
  try {
    // `cancelSubscriptions` is not given: the staff procedure always cancels them first.
    await deleteTenant(
      input.tenantId,
      (tx, deleted) =>
        context.audit.record(tx, {
          target: `tenant:${input.tenantId}`,
          detail: {
            subdomain: tenant.subdomain,
            stripeCustomerId: deleted.stripeCustomerId,
            stripeSubscriptionIds: deleted.stripeSubscriptionIds,
          },
        }),
      { beforeRemoval },
    );
  } catch (error) {
    if (!(error instanceof TenantDeleteError)) throw error;
    // The subscription still running is named in `fields`, the one list the answer carries.
    throw errors.CONFLICT({
      message: error.message,
      data: { reason: 'stripe_cancel_failed', fields: [error.subscriptionId] },
    });
  }
  return { deleted: true };
});
