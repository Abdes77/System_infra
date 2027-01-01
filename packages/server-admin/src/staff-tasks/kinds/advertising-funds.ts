// The staff tasks of one tenant's advertising money (track T12H; the requests and what they are for are
// in `../../procedures/advertising/funds.ts`): `advertisingFunds.fees.setTenant`, `funds.get`, `list`,
// `adjust`, `refund` and `compare`. The rules are the engine's (`advertising/funds/` of @erp/server); what it
// refuses comes out of the task with the same issue or reason as it came out of the request.
//
// None of it happens twice. A correction is booked under the id of its request, so each request is a
// task of its own (`perRequest`), and the same id sent again after a lost answer books nothing. A refund
// asked for again goes on with the rows of the one before. A runner that died leaves `task_interrupted`:
// nothing runs it again by itself.
//
// Stripe is asked by the process that runs the task, with its `STRIPE_SECRET_KEY`. Hosted without the
// key a refund fails with nothing taken off the ledger, and a correction is booked and leaves Stripe to
// the job. That process must have called `startFundsPort`, so that an alarm reaches a person.
import { getTenantDb } from '@erp/db';
import {
  adjustFunds,
  type checkInvoiced,
  compareSpend,
  FundsError,
  fundsOverview,
  fundsRows,
  ledgerSpendOf,
  setFeeOverride,
  staffRefund,
} from '@erp/server';
import { FUNDS_RESERVE_MS } from '../../lifecycle/open-funds.ts';
import { contractErrors as errors } from '../errors.ts';
import {
  registerStaffTaskKind,
  STAFF_TASK_TAKES_MAX_MS,
  type StaffTaskContext,
  type StaffTaskKind,
} from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

interface OfTenant {
  tenantId: string;
}
interface Page extends OfTenant {
  cursor?: string;
  limit?: number;
}
interface Correction extends OfTenant {
  mediaMinor: number;
  reason: string;
  currency?: string;
}

/** Answers what the engine refuses; `at`: where in the input the member it names stands. */
export async function refusing<T>(work: () => Promise<T>, at = ''): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof FundsError)) throw error;
    const { code, path } = error;
    if (code === 'bad_input' && path) {
      const issues = [{ path: `${at}${path}`, code: 'invalid_value' }];
      throw errors.VALIDATION({ data: { issues } });
    }
    if (code === 'below_zero' || code === 'spend_open') {
      throw errors.CONFLICT({ data: { reason: code } });
    }
    throw error;
  }
}

const opened = (context: StaffTaskContext) => getTenantDb(loggedTenant(context));
const actorOf = ({ staffId, requestId }: StaffTaskContext) => ({
  userId: null,
  staffId,
  requestId,
});

const READS = {
  permission: 'advertising.read',
  access: 'config_read',
  mode: 'read',
  tenantOf: knownTenant,
} as const satisfies Partial<StaffTaskKind<OfTenant>>;
const MONEY = {
  permission: 'advertising.money',
  access: 'config_write',
  mode: 'write',
  tenantOf: knownTenant,
} as const satisfies Partial<StaffTaskKind<OfTenant>>;
/** One call to Stripe may take 8 seconds and is tried again. */
const WITH_STRIPE_MS = STAFF_TASK_TAKES_MAX_MS;

registerStaffTaskKind<OfTenant & { feeBp: number | null }, { feeBp: number | null }>({
  name: 'advertisingFunds.fees.setTenant',
  ...MONEY,
  async run({ feeBp }, context) {
    await setFeeOverride(opened(context), actorOf(context), feeBp);
    return { output: { feeBp } };
  },
});

registerStaffTaskKind<OfTenant, Awaited<ReturnType<typeof fundsOverview>>>({
  name: 'advertisingFunds.funds.get',
  ...READS,
  run: async (_input, context) => ({ output: await fundsOverview(opened(context)) }),
});

registerStaffTaskKind<Page, Awaited<ReturnType<typeof fundsRows>>>({
  name: 'advertisingFunds.funds.list',
  ...READS,
  run: async ({ tenantId: _, ...page }, context) => ({
    output: await refusing(() => fundsRows(opened(context), page)),
  }),
});

registerStaffTaskKind<Correction, { leftMinor: number }>({
  name: 'advertisingFunds.funds.adjust',
  ...MONEY,
  takesMs: WITH_STRIPE_MS,
  perRequest: true,
  // Booked under the request of the task's row, never under an id its input holds.
  run: async ({ mediaMinor, reason, currency }, context) => ({
    output: await refusing(() =>
      adjustFunds(opened(context), actorOf(context), { mediaMinor, reason, currency }),
    ),
  }),
});

registerStaffTaskKind<OfTenant, { refundMinor: number }>({
  name: 'advertisingFunds.funds.refund',
  ...MONEY,
  takesMs: WITH_STRIPE_MS,
  async run(_input, context) {
    // What is begun by then ends within the reserve. What is left over is for the next call.
    const sliceMs = Math.min(context.left(), WITH_STRIPE_MS) - FUNDS_RESERVE_MS;
    return {
      output: await refusing(() => staffRefund(opened(context), actorOf(context), {}, { sliceMs })),
    };
  },
});

/** A month of an account as a platform invoiced it to us, and the tenant whose money it was. */
export type InvoicedLine = OfTenant & Parameters<typeof checkInvoiced>[0];
/** What our ledger says of such a line. */
export type ComparedLine = Pick<InvoicedLine, 'tenantId' | 'accountId' | 'month'> &
  ReturnType<typeof compareSpend>;

// The lines of one tenant; the request has a task for each tenant it names (`runStaffTasksOf`).
registerStaffTaskKind<{ lines: InvoicedLine[] }, { lines: ComparedLine[] }>({
  name: 'advertisingFunds.funds.compare',
  ...READS,
  async tenantOf({ lines }) {
    const [tenantId, ...more] = new Set(lines.map((line) => line.tenantId.toLowerCase()));
    if (tenantId === undefined || more.length > 0) throw errors.NOT_FOUND();
    return knownTenant({ tenantId });
  },
  async run({ lines }, context) {
    const db = opened(context);
    const compared: ComparedLine[] = [];
    for (const line of lines) {
      const { tenantId, accountId, month } = line;
      const spend = await ledgerSpendOf(db, { accountId, month });
      compared.push({ tenantId, accountId, month, ...compareSpend(spend, line) });
    }
    return { output: { lines: compared } };
  },
});
