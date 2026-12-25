// The jobs of tenant payments (autobuild/SPEC.md Q45.906, Q45.907, Q45.909; ./look.ts):
// `payments.look`, queued with each payment and by each look for the next one,
// `payments.refund.send`, queued with each refund, `payments.tell`, queued with what the admins have
// to know (./notices.ts), and the schedule `payments.daily`.
// Listed in `registerServerJobs()` (`../jobs/index.ts`); a second call changes nothing.
//
// Their feature is `core`, never `payments.tenant`: the runner skips a job whose feature is off and
// counts it as done, and the running payments of a tenant that was switched off would never be
// looked at again, nor would a refund that was asked for be made. A tenant that never took a payment
// has no `payments.look`, and `payments.daily` costs it two reads a day: its account, and one
// transaction with three queries (overdue looks, overdue refunds, payments to compare). One with
// payments costs one look at Stripe a day for each payment of the last three days and each whose
// refunds may still change (one is under way, the last was made less than 30 days ago, or one of
// ours changed in the last three days), 25 of them a run, and a run follows while there are more.
//
// All four go on for a workspace that does not pay us, and for a closed one until its deletion began
// to remove rows (`account: 'settles'`, Q45.913): they record what the provider says, give money back
// that was asked for and tell the admins; none takes a payment.
import { defineJob, defineSchedule, jobByName } from '@erp/jobs';
import { lookAgain, lookDaily, sendRefund } from './look.ts';
import { PAYMENTS_TELL_JOB, tellJob } from './notices.ts';
import { isId, PAYMENTS_LOOK_JOB } from './prepare.ts';
import { PAYMENTS_REFUND_JOB } from './refunds.ts';

export { PAYMENTS_LOOK_JOB, PAYMENTS_REFUND_JOB, PAYMENTS_TELL_JOB };
export const PAYMENTS_DAILY_JOB = 'payments.daily';
const DAILY_EVERY_SECONDS = 86_400;

/** Registers the jobs in this process. */
export function registerPaymentJobs(): void {
  if (!jobByName(PAYMENTS_LOOK_JOB)) {
    defineJob({
      name: PAYMENTS_LOOK_JOB,
      queue: 'automation',
      feature: 'core',
      account: 'settles',
      handler: async (ctx) => {
        // The id alone, and it is looked up among the payments of the run's own tenant.
        const { paymentId } = (ctx.event?.payload ?? {}) as { paymentId?: unknown };
        if (isId(paymentId)) await lookAgain(ctx, paymentId);
      },
    });
  }
  if (!jobByName(PAYMENTS_REFUND_JOB)) {
    defineJob({
      name: PAYMENTS_REFUND_JOB,
      queue: 'automation',
      feature: 'core',
      account: 'settles',
      handler: async (ctx) => {
        // As above: an id of the run's own tenant, or none.
        const { refundId } = (ctx.event?.payload ?? {}) as { refundId?: unknown };
        if (isId(refundId)) await sendRefund(ctx, refundId);
      },
    });
  }
  if (!jobByName(PAYMENTS_TELL_JOB)) {
    defineJob({
      name: PAYMENTS_TELL_JOB,
      queue: 'interactive',
      feature: 'core',
      account: 'settles',
      handler: (ctx) => tellJob(ctx),
    });
  }
  if (!jobByName(PAYMENTS_DAILY_JOB)) {
    const daily = defineJob({
      name: PAYMENTS_DAILY_JOB,
      queue: 'automation',
      feature: 'core',
      account: 'settles',
      handler: (ctx) => lookDaily(ctx),
    });
    defineSchedule({ name: PAYMENTS_DAILY_JOB, job: daily, everySeconds: DAILY_EVERY_SECONDS });
  }
}
