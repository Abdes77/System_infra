// The Zod forms of the procedures of part 17's purchase orders and goods receipts
// (docs/design/part-17.md 4.2). Shapes only: ids, versions, rules and amounts are judged by the
// server. Codes are plain strings: this package may not import the purchasing or money packages.
import { z } from 'zod';
import { rateSetInputSchema } from './money.ts';
import { moneySchema, recordRowSchema } from './records.ts';

/** A quantity as a decimal string: at most 9 digits before the point and 6 after it. */
export const purchasingQuantitySchema = z.string().regex(/^-?[0-9]{1,9}(\.[0-9]{1,6})?$/);

// The same forms as the records procedures take (`contract/records.ts`).
const id = z.string();
const expectedVersion = z.number().int();
const commandId = z.string().uuid();

/** `orders.calculate`. */
export const purchasingOrdersCalculateInputSchema = z.strictObject({ id });
export const purchasingOrdersCalculateOutputSchema = z.object({
  lines: z.array(
    z.object({ id: z.string(), net: moneySchema.nullable(), issue: z.string().nullable() }),
  ),
  netTotal: moneySchema.nullable(),
  issues: z.array(z.object({ path: z.string(), code: z.string() })),
});

/**
 * `orders.place`. `expectedTotal`: the total the person was shown, in minor units. A screen always
 * sends it; a call of the assistant without it is refused.
 */
export const purchasingOrdersPlaceInputSchema = z.strictObject({
  id,
  expectedVersion,
  commandId,
  expectedTotal: z.strictObject({ amount: z.number(), currency: z.string().max(10) }).optional(),
});
export const purchasingOrdersPlaceOutputSchema = recordRowSchema;

/** `orders.close`: without `lineIds` the whole order, else 1 to 1,000 of its lines, none twice. */
export const purchasingOrdersCloseInputSchema = z.strictObject({
  id,
  commandId,
  lineIds: z
    .array(id)
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate' })
    .optional(),
});
export const purchasingOrdersCloseOutputSchema = recordRowSchema;

/** `orders.cancel`. */
export const purchasingOrdersCancelInputSchema = z.strictObject({ id, commandId });
export const purchasingOrdersCancelOutputSchema = recordRowSchema;

/** `receipts.fromOrder`: the id of the new receipt. */
export const purchasingReceiptsFromOrderInputSchema = z.strictObject({ orderId: id, commandId });
export const purchasingReceiptsFromOrderOutputSchema = z.object({ id: z.string() });

/**
 * `receipts.post`. `expectedLines`: every line the person was shown, with the order line it receives and
 * its quantity, 1 to 1,000 of them, none twice. A screen always sends it; a call of the assistant without it is refused.
 * `exchangeRate` is a decimal string, as a manual rate is.
 */
export const purchasingReceiptsPostInputSchema = z.strictObject({
  id,
  expectedVersion,
  commandId,
  expectedLines: z
    .array(z.strictObject({ id, orderLineId: id, quantity: purchasingQuantitySchema }))
    .min(1)
    .max(1000)
    .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length, {
      message: 'duplicate',
    })
    .optional(),
  exchangeRate: rateSetInputSchema.shape.rate.optional(),
});
export const purchasingReceiptsPostOutputSchema = recordRowSchema;

/** `receipts.reverse`. */
export const purchasingReceiptsReverseInputSchema = z.strictObject({ id, commandId });
export const purchasingReceiptsReverseOutputSchema = recordRowSchema;

export type PurchasingQuantity = z.infer<typeof purchasingQuantitySchema>;
export type PurchasingOrdersCalculateInput = z.infer<typeof purchasingOrdersCalculateInputSchema>;
export type PurchasingOrdersCalculateOutput = z.infer<typeof purchasingOrdersCalculateOutputSchema>;
export type PurchasingOrdersPlaceInput = z.infer<typeof purchasingOrdersPlaceInputSchema>;
export type PurchasingOrdersPlaceOutput = z.infer<typeof purchasingOrdersPlaceOutputSchema>;
export type PurchasingOrdersCloseInput = z.infer<typeof purchasingOrdersCloseInputSchema>;
export type PurchasingOrdersCloseOutput = z.infer<typeof purchasingOrdersCloseOutputSchema>;
export type PurchasingOrdersCancelInput = z.infer<typeof purchasingOrdersCancelInputSchema>;
export type PurchasingOrdersCancelOutput = z.infer<typeof purchasingOrdersCancelOutputSchema>;
export type PurchasingReceiptsFromOrderInput = z.infer<
  typeof purchasingReceiptsFromOrderInputSchema
>;
export type PurchasingReceiptsFromOrderOutput = z.infer<
  typeof purchasingReceiptsFromOrderOutputSchema
>;
export type PurchasingReceiptsPostInput = z.infer<typeof purchasingReceiptsPostInputSchema>;
export type PurchasingReceiptsPostOutput = z.infer<typeof purchasingReceiptsPostOutputSchema>;
export type PurchasingReceiptsReverseInput = z.infer<typeof purchasingReceiptsReverseInputSchema>;
export type PurchasingReceiptsReverseOutput = z.infer<typeof purchasingReceiptsReverseOutputSchema>;
