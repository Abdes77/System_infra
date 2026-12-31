// A process of its own that makes one refund (refunds.test.ts), so that the test can see what is left
// when it is killed with SIGKILL. Started as `node --import tsx refund-child.ts '<json>'` with the
// environment of the tests and STRIPE_MOCK_URL set to the test's stand-in. `{ tenantId, killed }`
// and either `{ paymentId, amountMinor, commandId, userId }`, the call of a member, or `{ ref }`, a
// run of the job whose event has this id in the outbox.
//
// `killed` is where the process ends: `read` (nothing was asked yet), `looked` (the look has its
// answer: of a call it is stored and nothing is reserved, of the job nothing is sent), `reserved`
// (nothing is sent), `sent` (Stripe has answered), `seen` (the new look has its answer, and nothing
// is stored), `settling` (in the handler of the purpose, with everything written and not committed)
// or `settled` (the answer has not left the process). It prints `refunding <pid>` first; a line
// `answered` means that nothing killed it.
import { getTenantDb, registerPreCommitCheck } from '@erp/db';
import { registerServerJobs } from '../../src/index.ts';
import { PAYMENTS_REFUND_JOB } from '../../src/tenant-payments/jobs.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import { onEffect, runOnce } from './payments-rig.ts';
import type { PayingTenant } from './support.ts';

const { tenantId, userId, killed, ref, ...input } = JSON.parse(process.argv[2] ?? '{}') as {
  tenantId: string;
  paymentId: string;
  amountMinor: number;
  commandId: string;
  userId: string;
  ref?: string;
  killed: 'read' | 'looked' | 'reserved' | 'sent' | 'seen' | 'settling' | 'settled';
};
/** Not left after the signal: the event loop does not turn again. */
const end = () => {
  process.kill(process.pid, 'SIGKILL');
  return new Promise<void>((resolve) => setTimeout(resolve, 1_000));
};
const real = paymentProvider() as PaymentProvider;
let sent = false;
setPaymentProviderForTests({
  ...real,
  async readPayment(i) {
    if (killed === 'read') await end();
    const answer = await real.readPayment(i);
    if (killed === 'seen' && sent) await end();
    if (killed === 'looked' && ref !== undefined) await end();
    return answer;
  },
  async createRefund(i) {
    if (killed === 'reserved') await end();
    const answer = await real.createRefund(i);
    sent = true;
    if (killed === 'sent') await end();
    return answer;
  },
});
registerPreCommitCheck(async (change) => {
  // The first moment after the look was committed at which the process does anything.
  if (killed === 'looked' && change.action === 'payments.refund') await end();
});
if (killed === 'settling') onEffect(end);

console.log(`refunding ${process.pid}`);
if (ref === undefined) {
  const actor = { userId, staffId: null, requestId: 'refund-child' };
  const payment = await refundPayment(getTenantDb(tenantId), actor, input);
  if (killed === 'settled') await end();
  console.log(`answered ${payment.state}`);
} else {
  registerServerJobs();
  const outcome = await runOnce({ tenantId } as PayingTenant, PAYMENTS_REFUND_JOB, ref);
  console.log(`answered ${outcome}`);
}
process.exit(0);
