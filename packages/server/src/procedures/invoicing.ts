// `invoicing` (docs/design/part-15.md 4.6): what an invoice amounts to, and the invoicing settings
// of a legal entity. The request path has already checked the feature `invoicing.core` (else
// NOT_FOUND) and, for a procedure with a grant, the grant (else FORBIDDEN) from its `meta`. The
// handlers only map: the rules live in `../invoicing/`, and what those refuse becomes the
// contract's code through `mapped`.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { type CalculatedInvoice, calculateInvoice, quoteInvoice } from '../invoicing/calculate.ts';
import type { InvoicingContext } from '../invoicing/context.ts';
import { creditInvoice } from '../invoicing/credit.ts';
import { InvoicingConflict, InvoicingNotFound } from '../invoicing/errors.ts';
import { listPayments, type Payment, recordPayment, voidPayment } from '../invoicing/payments.ts';
import { postInvoice, type WaitingPosting } from '../invoicing/post.ts';
import {
  type InvoicingSettings,
  invoicingSettingsOf,
  setInvoicingSettings,
} from '../invoicing/settings.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { type MoneyCallContext, MoneyEntityNotFound } from '../money/entities.ts';
import { impl } from './base.ts';
import { mapped as mappedStore } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the settings fit `invoicingSettingsSchema`. */
const settingsJson = (settings: InvoicingSettings): schemas.InvoicingSettingsJson => settings;
/** The same for the figures of a document and `invoicingCalculationSchema`. */
const calculationJson = (figures: CalculatedInvoice): schemas.InvoicingCalculationJson => figures;

/** The same for a draft that waits and `invoicingWaitingSchema`; a posted record goes as it is. */
const postedJson = <T extends object>(
  answer: T | WaitingPosting,
): T | schemas.InvoicingWaitingJson => answer;

/** The same for a payment and `invoicingPaymentSchema`. */
const paymentJson = (payment: Payment): schemas.InvoicingPaymentJson => payment;

/** What the invoicing functions need, from the procedure context. */
function callContext(context: RequestContext): MoneyCallContext {
  const t = tenantContext(context);
  return {
    db: t.db,
    actor: t.actor,
    tenant: { id: t.tenant.id, name: t.tenant.name },
    limits: t.limits,
  };
}

/** The same with the caller's own store and what it was made with. */
function memberContext(context: RequestContext): InvoicingContext {
  const { schema, policy, store } = tenantContext(context);
  return { ...callContext(context), schema, policy, store };
}

/**
 * Runs a handler and raises the contract error for what the invoicing functions refused; what the
 * record store and the rules of the values refuse is raised as `records.*` raises it.
 */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await mappedStore(raise, run);
  } catch (error) {
    // The one reason a caller is told; any other stays in the server.
    if (error instanceof InvoicingNotFound && error.reason === 'invoicing_not_installed') {
      throw raise.NOT_FOUND?.({ data: { reason: error.reason } });
    }
    if (error instanceof InvoicingNotFound || error instanceof MoneyEntityNotFound) {
      throw raise.NOT_FOUND?.();
    }
    if (error instanceof InvoicingConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    throw error;
  }
}

export const invoicing = {
  documents: {
    calculate: impl.invoicing.documents.calculate.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        calculationJson(await calculateInvoice(memberContext(context), input.id)),
      ),
    ),
    quote: impl.invoicing.documents.quote.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        calculationJson(await quoteInvoice(memberContext(context), input.id)),
      ),
    ),
    post: impl.invoicing.documents.post.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        // The assistant posts only an amount that its card showed: without one it has no card, and
        // no confirmation makes up for that. A person posts from the page that shows it.
        if (context.toModel === true && input.expectedTotal === undefined) {
          throw new ValidationError([{ path: 'expectedTotal', code: 'required' }]);
        }
        return postedJson(await postInvoice(memberContext(context), input));
      }),
    ),
    credit: impl.invoicing.documents.credit.handler(({ input, context, errors }) =>
      mapped(errors, () => creditInvoice(memberContext(context), input)),
    ),
  },

  payments: {
    list: impl.invoicing.payments.list.handler(({ input, context, errors }) =>
      mapped(errors, async () => ({
        payments: (await listPayments(memberContext(context), input)).map(paymentJson),
      })),
    ),
    record: impl.invoicing.payments.record.handler(({ input, context, errors }) =>
      mapped(errors, async () => paymentJson(await recordPayment(memberContext(context), input))),
    ),
    void: impl.invoicing.payments.void.handler(({ input, context, errors }) =>
      mapped(errors, async () => paymentJson(await voidPayment(memberContext(context), input))),
    ),
  },

  settings: {
    get: impl.invoicing.settings.get.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        settingsJson(await invoicingSettingsOf(callContext(context).db, input.legalEntityId)),
      ),
    ),

    set: impl.invoicing.settings.set.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        settingsJson(await setInvoicingSettings(callContext(context), input)),
      ),
    ),
  },
};
