// `purchasing` (docs/design/part-17.md 4.2): what a purchase order comes to, its placing, closing and
// cancelling, and its goods receipts. The request path has already checked the feature
// `purchasing.orders` (else NOT_FOUND). The handlers only map: the rules live in `../purchasing/`,
// and what those refuse becomes the contract's code through `mapped`.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { InvoicingConflict, InvoicingNotFound } from '../invoicing/errors.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { type PurchasingContext, purchasingContext } from '../purchasing/context.ts';
import {
  calculateOrder,
  cancelOrder,
  closeOrder,
  type OrderFigures,
  placeOrder,
} from '../purchasing/orders.ts';
import { postReceipt, receiptFromOrder, reverseReceipt } from '../purchasing/receipts.ts';
import { impl } from './base.ts';
import { mapped as mappedStore } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the figures fit `purchasingOrdersCalculateOutputSchema`. */
const calculationJson = (figures: OrderFigures): schemas.PurchasingOrdersCalculateOutput => figures;

/** What the purchasing functions need of a member, from the procedure context. */
const memberContext = (context: RequestContext): PurchasingContext =>
  purchasingContext(tenantContext(context));

/**
 * Runs a handler and raises the contract error for what the purchasing functions refused; what the
 * record store and the rules of the values refuse is raised as `records.*` raises it.
 */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await mappedStore(raise, run);
  } catch (error) {
    if (error instanceof InvoicingConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (!(error instanceof InvoicingNotFound)) throw error;
    // The one reason a caller is told; any other stays in the server.
    const told = error.reason === 'purchasing_not_installed';
    throw raise.NOT_FOUND?.(told ? { data: { reason: error.reason } } : undefined);
  }
}

export const purchasing = {
  orders: {
    calculate: impl.purchasing.orders.calculate.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        calculationJson(await calculateOrder(memberContext(context), input.id)),
      ),
    ),
    place: impl.purchasing.orders.place.handler(({ input, context, errors }) =>
      mapped(errors, () => {
        // The assistant places only an order whose amount its card showed: without one it has no
        // card, and no confirmation makes up for that. A person places from the page that shows it.
        if (context.toModel === true && input.expectedTotal === undefined) {
          throw new ValidationError([{ path: 'expectedTotal', code: 'required' }]);
        }
        return placeOrder(memberContext(context), input);
      }),
    ),
    close: impl.purchasing.orders.close.handler(({ input, context, errors }) =>
      mapped(errors, () => closeOrder(memberContext(context), input)),
    ),
    cancel: impl.purchasing.orders.cancel.handler(({ input, context, errors }) =>
      mapped(errors, () => cancelOrder(memberContext(context), input)),
    ),
  },
  receipts: {
    fromOrder: impl.purchasing.receipts.fromOrder.handler(({ input, context, errors }) =>
      mapped(errors, () => receiptFromOrder(memberContext(context), input)),
    ),
    post: impl.purchasing.receipts.post.handler(({ input, context, errors }) =>
      mapped(errors, () => {
        // As `orders.place`: the assistant posts only the quantities its card showed.
        if (context.toModel === true && input.expectedLines === undefined) {
          throw new ValidationError([{ path: 'expectedLines', code: 'required' }]);
        }
        return postReceipt(memberContext(context), input);
      }),
    ),
    reverse: impl.purchasing.receipts.reverse.handler(({ input, context, errors }) =>
      mapped(errors, () => reverseReceipt(memberContext(context), input)),
    ),
  },
};
