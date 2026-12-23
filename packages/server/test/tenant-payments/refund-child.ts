// A process of its own that makes one refund (refunds.test.ts), so that the test can see what is left
// when it is killed with SIGKILL. Started as `node --import tsx refund-child.ts '<json>'` with the
// environment of the tests and STRIPE_MOCK_URL set to the test's stand-in. `{ tenantId, paymentId,
// amountMinor, commandId, userId, killed }`: the call, and where the process ends: `read` (nothing
// was asked yet), `looked` (the look is stored, nothing is reserved), `reserved` (nothing is
// sent), `sent` (Stripe has answered, nothing is stored), `settling` (in the handler of the
// purpose, with everything written and not committed) or `settled` (the answer has not left the
// process). It prints `refunding <pid>` first; a line `answered` means that nothing killed it.
import { getTenantDb, registerPreCommitCheck } from '@erp/db';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import { onEffect } from './payments-rig.ts';

const { tenantId, userId, killed, ...input } = JSON.parse(process.argv[2] ?? '{}') as {
  tenantId: string;
  paymentId: string;
  amountMinor: number;
  commandId: string;
  userId: string;
  killed: 'read' | 'looked' | 'reserved' | 'sent' | 'settling' | 'settled';
};
/** Not left after the signal: the event loop does not turn again. */
const end = () => {
  process.kill(process.pid, 'SIGKILL');
  return new Promise<void>((resolve) => setTimeout(resolve, 1_000));
};
const real = paymentProvider() as PaymentProvider;
setPaymentProviderForTests({
  ...real,
  async readPayment(i) {
    if (killed === 'read') await end();
    return real.readPayment(i);
  },
  async createRefund(i) {
    if (killed === 'reserved') await end();
    const answer = await real.createRefund(i);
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
const actor = { userId, staffId: null, requestId: 'refund-child' };
const payment = await refundPayment(getTenantDb(tenantId), actor, input);
if (killed === 'settled') await end();
console.log(`answered ${payment.state}`);
process.exit(0);
