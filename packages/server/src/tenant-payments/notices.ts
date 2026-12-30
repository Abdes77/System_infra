// Telling the admins of a tenant that a payment needs them (autobuild/SPEC.md Q45.905): another sum
// than ours came in, a payer's bank asks for the money back or has decided about it, or a refund did
// not reach the payer (Q45.907).
// `tellAdmins` queues the job `payments.tell` in the transaction that stores the fact, so the fact
// and the telling exist together; the job (./jobs.ts) tells each admin once, however often it runs.
//
// The way depends on what the tenant has. With `notifications.inbox` it is a notice of the
// notification centre, and that decides about its e-mail. Without it, which is how a tenant is
// made, it is a platform mail to each admin, as the platform's own warnings are
// (../jobs/billing-notice.ts). So it is for a closed workspace, whatever it has: nobody can open its
// centre, and the job that mails for the centre does not run there. When no mail can leave this
// process, or the tenant has no admin, nobody is told and the operators get one alarm that says so.
//
// Neither names the payer or a sum: ids, the code and the last day, and Stripe shows the rest.
import { platformApi, type TenantWriteTx } from '@erp/db';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { canSendEmail } from '../adapters/email-provider.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { type PaymentNoticeMailKind, paymentNoticeMessage } from '../emails/index.ts';
import {
  type NotificationKind,
  PAYMENTS_DIFFERS,
  PAYMENTS_DISPUTE,
  PAYMENTS_DISPUTE_CLOSED,
  PAYMENTS_REFUND_FAILED,
} from '../notifications/kinds.ts';
import { MAX_RECIPIENTS, notify } from '../notifications/notify.ts';
import { CHANNEL_FEATURES } from '../notifications/prefs.ts';
import { type TenantAdmin, tenantAdmins } from '../tenant-admins.ts';
import { reportPaymentAlarm } from './rows.ts';

export const PAYMENTS_TELL_JOB = 'payments.tell';

/** What the admins are told of a payment. */
export type AdminNoticeCode = PaymentNoticeMailKind;

export interface AdminNotice {
  paymentId: string;
  code: AdminNoticeCode;
  /** The last day to act, `YYYY-MM-DD` in UTC; null when there is none. */
  day: string | null;
}

const KIND_OF: Readonly<Record<AdminNoticeCode, NotificationKind>> = {
  differs: PAYMENTS_DIFFERS,
  dispute_open: PAYMENTS_DISPUTE,
  dispute_won: PAYMENTS_DISPUTE_CLOSED,
  dispute_lost: PAYMENTS_DISPUTE_CLOSED,
  refund_failed: PAYMENTS_REFUND_FAILED,
  refund_unclear: PAYMENTS_REFUND_FAILED,
};

/** Queues the telling in the transaction of the change that is told of. */
export async function tellAdmins(tx: TenantWriteTx, notice: AdminNotice): Promise<void> {
  const { paymentId, code, day } = notice;
  await enqueueJob(tx, PAYMENTS_TELL_JOB, { paymentId, code, day });
}

// ---- the job ----

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The notice of an event's payload; null when it is none (nothing is done then). */
function noticeOf(payload: unknown): AdminNotice | null {
  const { paymentId, code, day } = (payload ?? {}) as Record<string, unknown>;
  if (typeof paymentId !== 'string' || !UUID.test(paymentId)) return null;
  if (typeof code !== 'string' || !Object.hasOwn(KIND_OF, code)) return null;
  const known = typeof day === 'string' && DAY.test(day) ? day : null;
  return { paymentId, code: code as AdminNoticeCode, day: known };
}

/** Whether the payment is one of the run's own tenant. */
const isOwn = async (ctx: JobContext, paymentId: string): Promise<boolean> => {
  const rows = await ctx.db.read((tx) =>
    tx.query('select 1 from tenant.payments where tenant_id = $1::uuid and id = $2::uuid', [
      tx.tenantId,
      paymentId,
    ]),
  );
  return rows.length > 0;
};

/** One notice for each admin; `dedupeKey` keeps a run that comes again from making a second one. */
async function tellInside(
  ctx: JobContext,
  { paymentId, code, day }: AdminNotice,
  admins: readonly TenantAdmin[],
  features: readonly string[],
): Promise<void> {
  const userIds = admins.map((a) => a.userId);
  await ctx.commit<number>({
    actor: ctx.actor,
    action: 'payments.tell',
    object: { kind: 'payment', id: paymentId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      let created = 0;
      for (let i = 0; i < userIds.length; i += MAX_RECIPIENTS) {
        const notice = {
          kind: KIND_OF[code].key,
          userIds: userIds.slice(i, i + MAX_RECIPIENTS),
          subject: { paymentId, code, ...(day === null ? {} : { day }) },
          dedupeKey: ctx.idempotencyKey,
        };
        created += (await notify(tx, notice, { features })).created;
      }
      return created;
    },
    audit: (count) => ({ code, count }),
    events: (count) => [{ topic: 'payments.told', payload: { paymentId, code, count } }],
  });
}

/**
 * One platform mail to each admin. Every admin is tried; one failure does not keep the others from
 * their mail and is thrown afterwards, so that the queue repeats the run. The key of the first try
 * keeps a repeat from sending a second mail.
 */
async function tellByMail(
  ctx: JobContext,
  { paymentId, code, day }: AdminNotice,
  admins: readonly TenantAdmin[],
): Promise<void> {
  const { tenantId } = ctx;
  const { adapter } = await instanceOf(createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (!organization) throw new Error('payments.tell: the workspace has no name');
  const failures: unknown[] = [];
  for (const { userId, email } of admins) {
    try {
      const props = { kind: code, workspace: organization.name, paymentId, day };
      await sendEmail({
        ...(await paymentNoticeMessage(email, props)),
        platform: true,
        tenantId,
        idempotencyKey: `payments-tell:${tenantId}:${ctx.idempotencyKey}:${userId}`,
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(`payments.tell: ${failures.length} of ${admins.length} emails failed`, {
      cause: failures[0],
    });
  }
}

/** The handler of `payments.tell`. */
export async function tellJob(ctx: JobContext): Promise<void> {
  const notice = noticeOf(ctx.event?.payload);
  if (notice === null || !(await isOwn(ctx, notice.paymentId))) return;
  const { tenantId } = ctx;
  const { requestId } = ctx.actor;
  const alarm = (code: 'mail_not_configured' | 'no_admin') =>
    reportPaymentAlarm({ tenantId, paymentId: notice.paymentId, code, requestId });

  const admins = await tenantAdmins(tenantId);
  const runtime = await platformApi().tenant_runtime(tenantId);
  const features = runtime?.features ?? [];
  if (runtime?.status === 'active' && features.includes(CHANNEL_FEATURES.inbox)) {
    if (admins.length === 0) await alarm('no_admin');
    else await tellInside(ctx, notice, admins, features);
    return;
  }
  const reachable = admins.filter((a) => a.email);
  if (reachable.length === 0) await alarm('no_admin');
  else if (!canSendEmail()) await alarm('mail_not_configured');
  else await tellByMail(ctx, notice, reachable);
}
