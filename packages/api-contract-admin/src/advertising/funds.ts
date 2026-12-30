// `advertisingFunds.*` (track TADY, autobuild/SPEC.md Q41.524): our fee on the advertising money
// of tenants (`fees`), and the money of one tenant (`funds`). Fees are whole basis points, 0 to
// 10,000; null is "not set", which is not 0. Amounts are minor units of the currency beside them.
import { z } from 'zod';
import { adminProcedure } from '../meta.ts';

const feeBp = z.number().int().min(0).max(10_000);

const fees = {
  /** Every plan with its fee; null where none is set. */
  list: adminProcedure('advertising.read')
    .input(z.object({}))
    .output(
      z.object({
        plans: z.array(
          z.object({
            planKey: z.string(),
            feeBp: feeBp.nullable(),
            /** ISO time the fee was last set. */
            setAt: z.string().nullable(),
          }),
        ),
      }),
    ),
  /** Sets a plan's fee. An unknown plan: `VALIDATION` `unknown_plan`. */
  setPlan: adminProcedure('advertising.money')
    .input(z.object({ planKey: z.string(), feeBp }))
    .output(z.object({ planKey: z.string(), feeBp })),
  /** Gives one tenant its own fee; null returns it to its plan's. */
  setTenant: adminProcedure('advertising.money')
    .input(z.object({ tenantId: z.string(), feeBp: feeBp.nullable() }))
    .output(z.object({ tenantId: z.string(), feeBp: feeBp.nullable() })),
};

const minor = z.number().int();
/** `YYYY-MM` */
const month = z.string();

/** What a row of the ledger is, by its code. */
const ledgerKind = z.enum([
  'received',
  'refunded',
  'disputed',
  'spent',
  'corrected',
  'absorbed',
  'adjusted',
  // Lead finding: what it used of the budget. Never a correction, also not in a sum or a label.
  'shared',
]);

const ledgerRow = z.object({
  id: z.string(),
  kind: ledgerKind,
  /** The row only remembers something (all amounts are 0): show it as a note, not as its kind. */
  isMarker: z.boolean(),
  /** Signed as it changes what is left; so are fee and tax. */
  mediaMinor: minor,
  feeMinor: minor,
  taxMinor: minor,
  currency: z.string(),
  accountId: z.string().nullable(),
  /** `YYYY-MM-DD`: the day the row is about. */
  day: z.string().nullable(),
  chargeId: z.string().nullable(),
  /** The reason staff gave for a correction; on a marker its code. */
  note: z.string().nullable(),
  createdAt: z.string(),
});

const unpaidCharge = z.object({
  id: z.string(),
  purpose: z.enum(['first', 'renewal', 'raise']),
  /** Here never `paid` or `void`. */
  state: z.enum(['draft', 'open', 'paid', 'failed', 'void']),
  /** The last month it pays for, `YYYY-MM`. */
  throughMonth: month,
  budgetMinor: minor,
  mediaMinor: minor,
  feeMinor: minor,
  feeBp,
  /** Null until Stripe worked it out. */
  taxMinor: minor.nullable(),
  currency: z.string(),
  tries: z.number().int(),
  nextAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  stripeInvoiceId: z.string().nullable(),
  createdAt: z.string(),
});

const unfinishedRefund = z.object({
  id: z.string(),
  chargeId: z.string(),
  via: z.enum(['credit_note', 'refund']),
  cause: z.enum(['stopped', 'asked', 'staff', 'deleted']),
  /** Here never `done`. */
  state: z.enum(['sending', 'waiting', 'done', 'failed']),
  mediaMinor: minor,
  feeMinor: minor,
  taxMinor: minor,
  /** The part to the card, and the part to the customer's credit balance. */
  refundMinor: minor,
  creditMinor: minor,
  currency: z.string(),
  errorCode: z.string().nullable(),
  stripeCreditNoteId: z.string().nullable(),
  stripeRefundId: z.string().nullable(),
  createdAt: z.string(),
});

const standingAlarm = z.object({
  /** The invoice does not fit its charge, or counts as paid without money for it. */
  code: z.enum(['invoice_mismatch', 'paid_without_money']),
  invoiceId: z.string(),
});

/**
 * One tenant's advertising money, also a closed one's and without the feature key. A malformed id,
 * number or text answers `VALIDATION` with its path, an unknown tenant `NOT_FOUND`.
 */
const funds = {
  /** Ids, amounts, states and codes; no name and no address of a payment page. */
  get: adminProcedure('advertising.read')
    .input(z.object({ tenantId: z.string() }))
    .output(
      z.object({
        /** The monthly budget that holds now; null: none. */
        budgetMinor: minor.nullable(),
        /** The one asked for; above `budgetMinor` it is not paid yet. */
        wantedMinor: minor.nullable(),
        /** The one that takes over when the month `nextFrom` begins. */
        nextBudgetMinor: minor.nullable(),
        nextFrom: month.nullable(),
        /** Null: the tenant has none yet, and `adjust` must be given one. */
        currency: z.string().nullable(),
        feeBp: feeBp.nullable(),
        feeSource: z.enum(['tenant', 'plan']).nullable(),
        agreedAt: z.string().nullable(),
        renew: z.boolean(),
        stoppedAt: z.string().nullable(),
        /** From when on the rest goes back by itself. */
        refundAfter: z.string().nullable(),
        /** What `refund` could pay back once no spending is open. */
        refundableMinor: minor,
        ledger: z.object({
          receivedMinor: minor,
          spentMinor: minor,
          leftMinor: minor,
          absorbedMinor: minor,
          feeMinor: minor,
          taxMinor: minor,
          currency: z.string().nullable(),
        }),
        /** Not paid yet, oldest first. */
        charges: z.array(unpaidCharge),
        /** On their way or failed, oldest first. A failed one stays when it was tried again. */
        refunds: z.array(unfinishedRefund),
        /** What staff were told of an invoice and nothing has put right yet, by invoice. */
        alarms: z.array(standingAlarm),
      }),
    ),
  /** The ledger, newest row first; at most 100 rows, 50 when `limit` is left out. */
  list: adminProcedure('advertising.read')
    .input(
      z.object({
        tenantId: z.string(),
        cursor: z.string().optional(),
        limit: z.number().optional(),
      }),
    )
    .output(z.object({ rows: z.array(ledgerRow), nextCursor: z.string().nullable() })),
  /**
   * Puts money in (above 0) or takes some out, once for each request id (`x-request-id`). Never
   * below 0: `CONFLICT` with the reason `below_zero`. The reason has 3 to 500 characters.
   * `currency` (`EUR`) is needed only while the tenant has none (`get` answers null); another than
   * the tenant's is refused.
   */
  adjust: adminProcedure('advertising.money')
    .input(
      z.object({
        tenantId: z.string(),
        mediaMinor: z.number(),
        reason: z.string(),
        currency: z.string().optional(),
      }),
    )
    .output(z.object({ leftMinor: minor })),
  /**
   * Pays back what is left, also what failed before; answers the media that went back. `CONFLICT`
   * with the reason `spend_open` while spending may still come or lead finding is under way.
   */
  refund: adminProcedure('advertising.money')
    .input(z.object({ tenantId: z.string() }))
    .output(z.object({ refundMinor: minor })),
  /**
   * What platforms invoiced for an account and month, at most 500 lines, against the spending in our
   * ledger. The answer has the lines in the order given.
   */
  compare: adminProcedure('advertising.read')
    .input(
      z.object({
        lines: z.array(
          z.object({
            tenantId: z.string(),
            accountId: z.string(),
            month,
            invoicedMinor: z.number(),
            currency: z.string(),
          }),
        ),
      }),
    )
    .output(
      z.object({
        lines: z.array(
          z.object({
            tenantId: z.string(),
            accountId: z.string(),
            month,
            /** 0 when our ledger is in another currency; then `ok` is false. */
            ledgerMinor: minor,
            /** Our ledger less the invoice. */
            diffMinor: minor,
            /** The same in basis points of the invoice; null when that is 0 and we booked some. */
            diffBp: z.number().int().nullable(),
            /** At most 100 basis points off. */
            ok: z.boolean(),
          }),
        ),
      }),
    ),
};

export const advertisingFunds = { fees, funds };
