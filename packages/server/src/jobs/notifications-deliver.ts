// The job `notifications.deliver` (docs/design/part-07.md sections 2.11 and 4.1), queued by
// `notify()` in the transaction that creates the notification. This first form delivers
// nothing: it reads the notification of the payload in the job's tenant and marks each `queued`
// state `skipped` through `ctx.commit`. Sending email (T07AS07) and push (T07AS18) replace the
// two halves. An id that is not a uuid, or of another tenant, finds nothing and ends.
import { defineJob, type JobContext, jobByName } from '@erp/jobs';
import { NOTIFICATIONS_DELIVER_JOB } from '../notifications/notify.ts';

export { NOTIFICATIONS_DELIVER_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Delivered {
  email: string;
  push: string;
}

/** The handler of `notifications.deliver`. */
export async function deliverNotification(ctx: JobContext): Promise<void> {
  const id = (ctx.event?.payload as { notificationId?: unknown } | null | undefined)
    ?.notificationId;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const [found] = await ctx.db.read((tx) =>
    tx.query(
      `select 1 as found from tenant.notifications
       where tenant_id = $1::uuid and id = $2::uuid
         and (email_state = 'queued' or push_state = 'queued')`,
      [tx.tenantId, id],
    ),
  );
  if (!found) return;
  await ctx.commit<Delivered | null>({
    actor: ctx.actor,
    action: 'notification.delivered',
    object: { kind: 'notification', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ email_state: string; push_state: string }>(
        `update tenant.notifications
            set email_state = case when email_state = 'queued' then 'skipped' else email_state end,
                email_at = case when email_state = 'queued' then now() else email_at end,
                push_state = case when push_state = 'queued' then 'skipped' else push_state end
          where tenant_id = $1::uuid and id = $2::uuid
            and (email_state = 'queued' or push_state = 'queued')
          returning email_state, push_state`,
        [tx.tenantId, id],
      );
      return row ? { email: row.email_state, push: row.push_state } : null;
    },
    audit: (r) => ({ notificationId: id, email: r?.email ?? null, push: r?.push ?? null }),
    events: () => [{ topic: 'notification.delivered', payload: { notificationId: id } }],
  });
}

/** Defines `notifications.deliver`, unless this process knows it already. */
export function registerNotificationsDeliverJob(): void {
  if (jobByName(NOTIFICATIONS_DELIVER_JOB)) return;
  defineJob({
    name: NOTIFICATIONS_DELIVER_JOB,
    queue: 'interactive',
    feature: 'notifications.inbox',
    handler: (ctx) => deliverNotification(ctx),
  });
}
