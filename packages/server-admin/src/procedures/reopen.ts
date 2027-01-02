// `tenants.reopen`: staff open a closed workspace again, until its data is deleted (track TUI08; the
// owner's question C59P-3 of docs/OPEN_QUESTIONS.md). Closing changes `tenants.status` and `closed_at` and
// the stored billing state only, so opening gives the members back what was there, their sessions too.
//
// A trial without a card needs its new end in the same act (`until`). Its old one lies in the past or
// soon will: `billing_state` would go on saying `closed`, so the request path would refuse every call,
// while the sweep, which acts on a change of state, would never close the tenant again. For every other
// tenant `until` is refused: what it owes or pays decides, as before the closing. Setting that end asks
// for `billing.override` beside `tenants.write`, as `trials.extend` does.
//
// `expectedClosedAt` is the closing the person saw. Under the lock of the tenant row the call answers
// `CONFLICT` `stale` when it is open, or was opened and closed again since; `deletion_started` once a
// deletion has begun to remove what belongs to it (`removalBegun`); `restore_open` while a restore runs
// (a new one waits for the lock: its row references the tenant).
//
// A deletion that has removed nothing yet ends with the opening, in the same transaction
// (`endDeletions`): the automatic one that waits for its day, and one that staff asked for. Its notice
// to the customer is not taken back here (docs/RUNBOOK.md); a later closing makes a new one with a new
// notice. The retention row and an export under way stay as they are.
//
// The old `closed_at` becomes `tenant_overrides.gone_floor` (migration 5990), never lower than one that stands
// and never a time to come: whatever staff do to the dates later, the workspace does not count as gone since
// before this closing, so no deletion comes earlier than `lifecycle.retention` said while it was closed.
//
// Opening gives no access back that had ended: a workspace whose subscription was cancelled and whose last
// paid day has passed is open again and still shut. The answer then has `shut: true`: it buys again, or staff
// give it a later day (`overrides.setStage`). That is read once more after Stripe was asked, since what Stripe says
// is saved then: a subscription that ended unheard shuts it.
//
// The closing set the subscriptions to end with their paid period. That is taken back after the commit
// (../lifecycle/closing.ts), so that no closed workspace is ever charged; it is asked for in the transaction,
// and what Stripe does not do at once the hourly part does. The answer says what became of them.
//
// The events that waited in the workspace are sent again by a staff task (`../staff-tasks/kinds/tenants.ts`),
// which opens its database; the answer does not wait for it.
import { authDb, type SqlRunner } from '@erp/db';
import { neverPaid } from '../auth/tenant-data.ts';
import { fleetErrorCode } from '../fleet/budget.ts';
import { GONE_SQL, NOT_CLOSED } from '../lifecycle/auto.ts';
import { askForTakingBack, subscriptionAfterOpening } from '../lifecycle/closing.ts';
import { phaseBegunSql, removalBegunSql } from '../lifecycle/operations.ts';
import { startStaffTask } from '../staff-tasks/index.ts';
import { lockTenant } from '../tenant-lock.ts';
import { type AdminContext, impl } from './base.ts';
import { hasOpenRestoreRun } from './delete.ts';
import { cleanReason, futureTime, reasonIssues } from './overrides.ts';
import { conflict, type Issue, refuse } from './plans.ts';
import { EXTEND_MAX_MS } from './trials.ts';

export { sendWaitingEvents } from '../lifecycle/waiting-events.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True of an operation `o` of kind `delete` that has begun to remove (`lifecycle/delete.ts`): the
 * uploaded files go first, in phase `objects`, after the mark of its line (`beginRemoval`,
 * `cursor.removalStartedAt`; `removalBegunSql`). After the mark it goes to its end whatever the tenant's
 * status says, so nothing opens then. A `running` one counts from the start of that phase already, while
 * somebody holds it: it may just stand at the line. One whose lease ended (its database is not reached any
 * more, its slice ran out, its process died) has removed nothing, and holds staff up no longer. A holder that
 * is only slow loses nothing by it: it writes its mark under the lock on the tenant, so either the mark is
 * seen here or it finds its deletion ended. What `check` and `retain` do (Stripe, copies of the audit log) removes nothing of the tenant.
 */
const BEGUN = `(${removalBegunSql('o')} or o.state = 'done' or ${phaseBegunSql('o')}
  or (o.cursor->>'phase' = 'objects'
      and ((o.state = 'running' and o.lease_until > now()) or o.cursor->>'filesRemoved' is not null)))`;

/**
 * Whether a deletion has begun to remove what belongs to the tenant: any of its deletions, also one that
 * failed after that and has a newer one behind it, or a certificate (operations keep no foreign key and
 * may be gone). Asks more than `removalBegun` of lifecycle/delete.ts, which knows no certificate. A deletion of before
 * migration 1130 left no operation, so one that failed then is not known here (docs/RUNBOOK.md).
 */
export async function removalBegun(tx: SqlRunner, tenantId: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.kind = 'delete' and ${BEGUN}
     union all
     select 1 from platform.deletion_certificates where tenant_id = $1::uuid
     limit 1`,
    [tenantId],
  );
  return rows.length > 0;
}

/**
 * Ends the open deletion that has removed nothing, as the lifecycle ends one whose tenant is no longer
 * closed (`cancelled` `not_closed`: no hold, so a later closing is deleted like any other). Also one
 * that staff asked for: it was confirmed for this closing, and the runner would carry it out on the next
 * one. A `running` one keeps a lease, so that the tick cleans up after it, and its holder stops at its
 * next checkpoint. The lock of the row makes that sure: the phase `objects` begins with a checkpoint,
 * which waits for this transaction and then finds the operation ended.
 *
 * A deletion that has no row yet cannot be locked. `tenants.delete` and the hourly part make one under the
 * lock on the tenant (`closingToDelete`), so they wait for this transaction and find the tenant open. A
 * server of before that lock does not: until the commit it would read the tenant as closed and remove
 * everything beside the opening. So the table takes no new row, and no other change, from here to the
 * commit (some milliseconds). Who
 * holds a row of it waits for no tenant (each takes the tenant first), so this is no ring.
 */
async function endDeletions(tx: SqlRunner, tenantId: string): Promise<string | null> {
  await tx.query('lock table platform.tenant_operations in share row exclusive mode');
  const [ended] = await tx.query<{ id: string }>(
    `update platform.tenant_operations o
        set state = 'cancelled', error_code = $2, finished_at = now(),
            lease_until = case when o.state = 'running' then coalesce(o.lease_until, now()) end
      where o.tenant_id = $1::uuid and o.kind = 'delete' and o.state in ('queued', 'running')
        and not coalesce(${BEGUN}, false)
     returning o.id::text as id`,
    [tenantId, NOT_CLOSED],
  );
  return ended?.id ?? null;
}

/** Has the events sent again; the workspace is open whatever comes of it. */
async function askForWaitingEvents(context: AdminContext, tenantId: string): Promise<void> {
  try {
    await startStaffTask(context, { name: 'tenants.reopen', tenantId, input: { tenantId } });
  } catch (error) {
    const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
    console.error('tenants.reopen_events_failed', {
      tenantId,
      code: typeof reason === 'string' ? reason : fleetErrorCode(error),
    });
  }
}

export const tenantsReopen = impl.tenants.reopen.handler(async ({ input, context, errors }) => {
  // A trial's end is a decision about money, as in `trials.extend`, whatever else the call says.
  if (input.until !== undefined && !context.permissions.includes('billing.override')) {
    throw errors.FORBIDDEN();
  }
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const until = input.until === undefined ? null : futureTime(input.until, new Date());
  if (typeof until === 'string') issues.push({ path: 'until', code: until });
  else if (until && until.getTime() > Date.now() + EXTEND_MAX_MS) {
    issues.push({ path: 'until', code: 'too_far' });
  }
  issues.push(...reasonIssues(input.reason));
  refuse(errors, issues);
  const reason = cleanReason(input.reason);
  const end = until instanceof Date ? until.toISOString() : null;

  const opened = await authDb('admin').transaction(async (tx) => {
    // The tenant's row before everything that names it (tenant-lock.ts).
    if (!(await lockTenant(tx, input.tenantId))) throw errors.NOT_FOUND();
    const [tenant] = await tx.query<{
      name: string;
      subdomain: string;
      plan_key: string;
      status: string;
      closed_at: Date | null;
      closed_text: string | null;
    }>(
      `select name, subdomain, plan_key, status, closed_at, closed_at::text as closed_text
         from platform.tenants where id = $1::uuid`,
      [input.tenantId],
    );
    if (!tenant) throw errors.NOT_FOUND();
    const closedAt = tenant.closed_at?.toISOString() ?? null;
    if (tenant.status !== 'closed' || closedAt !== input.expectedClosedAt)
      conflict(errors, 'stale');
    if (await removalBegun(tx, input.tenantId)) conflict(errors, 'deletion_started');
    if (await hasOpenRestoreRun(input.tenantId, tx)) conflict(errors, 'restore_open');

    await tx.query(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid) on conflict do nothing',
      [input.tenantId],
    );
    const [billing] = await tx.query<{ trial: boolean; overdue: boolean }>(
      `select trial_ends_at is not null as trial, past_due_since is not null as overdue
         from platform.tenant_billing where tenant_id = $1::uuid for update`,
      [input.tenantId],
    );
    const trial = billing?.trial === true && (await neverPaid(tx, input.tenantId));
    if (trial && end === null) refuse(errors, [{ path: 'until', code: 'required' }]);
    if (!trial && end !== null) refuse(errors, [{ path: 'until', code: 'not_allowed' }]);

    await tx.query(
      `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
      [input.tenantId],
    );
    let cleared: Date | null = null;
    if (trial) {
      const [dates] = await tx.query<{ shut_until: Date | null }>(
        'select shut_until from platform.tenant_overrides where tenant_id = $1::uuid for update',
        [input.tenantId],
      );
      // As in `trials.extend`: a fixed shut date that is not after the new end would close the
      // workspace at that very end. The shut date of a debt stays.
      const shutUntil = billing?.overdue ? null : (dates?.shut_until ?? null);
      if (shutUntil !== null && shutUntil <= (until as Date)) cleared = shutUntil;
    }
    await tx.query(
      `update platform.tenant_overrides
          set override_reason = $2, override_by = $3::uuid, override_at = now(),
              shut_until = case when $4::boolean then null else shut_until end,
              gone_floor = case when $5::text is null then gone_floor
                                else greatest(gone_floor, least($5::text::timestamptz, now())) end
        where tenant_id = $1::uuid`,
      [
        input.tenantId,
        reason,
        context.staff.staffId,
        cleared !== null,
        // As text: a Date of this process has no microseconds.
        tenant.closed_text,
      ],
    );
    // After the rows above: its trigger takes the lock of the AI meter (0670; tenant-lock.ts, 4.). Before
    // the lock of `endDeletions`: a deletion takes the meter too before it writes its operation.
    if (trial) {
      await tx.query(
        'update platform.tenant_billing set trial_ends_at = $2::timestamptz where tenant_id = $1::uuid',
        [input.tenantId, end],
      );
    }
    // The stored state as the sweep would store it (`billing_advance`), at once: left at `closed`, a
    // tenant whose new end passes before the next sweep would keep it and never be closed.
    const [stored] = await tx.query<{ state: string }>(
      `update platform.tenant_billing b
          set state = s.state,
              state_since = least(now(), coalesce(
                case s.state when 'past_due' then b.past_due_since
                             when 'restricted' then s.restricted_at
                             when 'shut' then s.shut_at end, now()))
         from platform_api.billing_state($1::uuid) s
        where b.tenant_id = $1::uuid
       returning b.state`,
      [input.tenantId],
    );
    // The database's clock decides: an end it takes for over, under a policy without read-only days,
    // would leave the workspace open in the table and closed for every call.
    if (stored?.state === 'closed') refuse(errors, [{ path: 'until', code: 'not_future' }]);
    // Last, so that little of this transaction runs between it and the commit; then once more
    // whether one has begun meanwhile: that one is not ended, and nothing of the opening stays.
    const endedDeletion = await endDeletions(tx, input.tenantId);
    if (await removalBegun(tx, input.tenantId)) conflict(errors, 'deletion_started');
    await askForTakingBack(tx, input.tenantId, context.staff.staffId);
    await context.audit.record(tx, {
      target: `tenant:${input.tenantId}`,
      detail: {
        reason,
        closedAt,
        ...(end ? { until: end } : {}),
        ...(cleared ? { clearedShutUntil: cleared.toISOString() } : {}),
        ...(endedDeletion ? { endedDeletion } : {}),
      },
    });
    return tenant;
  });
  await askForWaitingEvents(context, input.tenantId.toLowerCase());
  const subscription = await subscriptionAfterOpening(
    input.tenantId.toLowerCase(),
    context.staff.staffId,
  );
  // Open again it is gone only when its subscription ended and access with it.
  const [left] = await authDb('admin').query<{ gone: boolean }>(
    `select ${GONE_SQL} as gone from platform.tenants t where t.id = $1::uuid`,
    [input.tenantId],
  );
  return {
    id: input.tenantId.toLowerCase(),
    name: opened.name,
    subdomain: opened.subdomain,
    status: 'active' as const,
    planKey: opened.plan_key,
    ...(left?.gone === true ? { shut: true as const } : {}),
    ...(subscription ? { subscription } : {}),
  };
});
