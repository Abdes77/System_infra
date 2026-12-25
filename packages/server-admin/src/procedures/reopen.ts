// `tenants.reopen`: staff open a closed workspace again, until its data is deleted (track TUI08; the
// owner's question C59-3 of docs/OPEN_QUESTIONS.md). Closing changes `tenants.status` and `closed_at` and
// the stored billing state only, so opening gives the members back what was there, their sessions too.
//
// A trial without a card needs its new end in the same act (`until`). Its old one lies in the past or
// soon will: `billing_state` would go on saying `closed`, so the request path would refuse every call,
// while the sweep, which acts on a change of state, would never close the tenant again. For every other
// tenant `until` is refused: what it owes or pays decides, as before the closing.
//
// `expectedClosedAt` is the closing the person saw. Under the lock of the tenant row the call answers
// `CONFLICT` `stale` when it is open, or was opened and closed again since; `deletion_started` once
// `tenants.delete` removes data (`removal_started_at`, migration 5989); `restore_open` while a restore
// runs (a new one waits for the lock: its row references the tenant).
import { authDb } from '@erp/db';
import { rebuildPointers } from '@erp/jobs';
import { neverPaid } from '../auth/tenant-data.ts';
import { impl } from './base.ts';
import { hasOpenRestoreRun } from './delete.ts';
import { cleanReason, futureTime, reasonIssues } from './overrides.ts';
import { conflict, type Issue, refuse } from './plans.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The events that waited when the tenant was closed: the queue skipped their jobs, so they are sent
 * again, as after a restore. The workspace is open whatever comes of it; `pnpm jobs:rebuild` repeats it.
 */
async function sendWaitingEvents(tenantId: string): Promise<void> {
  try {
    await rebuildPointers({ tenantId, role: 'client' });
    await rebuildPointers({ tenantId, role: 'admin' });
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error('tenants.reopen_events_failed', {
      tenantId,
      code: typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'error',
    });
  }
}

export const tenantsReopen = impl.tenants.reopen.handler(async ({ input, context, errors }) => {
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const until = input.until === undefined ? null : futureTime(input.until, new Date());
  if (typeof until === 'string') issues.push({ path: 'until', code: until });
  issues.push(...reasonIssues(input.reason));
  refuse(errors, issues);
  const reason = cleanReason(input.reason);
  const end = until instanceof Date ? until.toISOString() : null;

  const opened = await authDb('admin').transaction(async (tx) => {
    // The order of the locks is that of `trials.extend`: overrides, tenant, billing.
    await tx.query(
      `insert into platform.tenant_overrides (tenant_id)
       select id from platform.tenants where id = $1::uuid on conflict do nothing`,
      [input.tenantId],
    );
    const [tenant] = await tx.query<{
      name: string;
      subdomain: string;
      plan_key: string;
      status: string;
      closed_at: Date | null;
      removal_started_at: Date | null;
    }>(
      `select name, subdomain, plan_key, status, closed_at, removal_started_at
         from platform.tenants where id = $1::uuid for update`,
      [input.tenantId],
    );
    if (!tenant) throw errors.NOT_FOUND();
    const closedAt = tenant.closed_at?.toISOString() ?? null;
    if (tenant.status !== 'closed' || closedAt !== input.expectedClosedAt)
      conflict(errors, 'stale');
    if (tenant.removal_started_at !== null) conflict(errors, 'deletion_started');
    if (await hasOpenRestoreRun(input.tenantId, tx)) conflict(errors, 'restore_open');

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
      await tx.query(
        'update platform.tenant_billing set trial_ends_at = $2::timestamptz where tenant_id = $1::uuid',
        [input.tenantId, end],
      );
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
              shut_until = case when $4::boolean then null else shut_until end
        where tenant_id = $1::uuid`,
      [input.tenantId, reason, context.staff.staffId, cleared !== null],
    );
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
    await context.audit.record(tx, {
      target: `tenant:${input.tenantId}`,
      detail: {
        reason,
        closedAt,
        ...(end ? { until: end } : {}),
        ...(cleared ? { clearedShutUntil: cleared.toISOString() } : {}),
      },
    });
    return tenant;
  });
  await sendWaitingEvents(input.tenantId);
  return {
    id: input.tenantId.toLowerCase(),
    name: opened.name,
    subdomain: opened.subdomain,
    status: 'active' as const,
    planKey: opened.plan_key,
  };
});
