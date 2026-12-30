// The Zod forms of part 16's stock types (docs/design/part-16.md 4.3): the warehouse, the input of
// `inventory.warehouses.set` and the preview of a stock move. The rule checks (the unit is a live
// warehouse, the entity is known and live, the length of the address) stay in the server
// (`packages/server/src/inventory`).
import { z } from 'zod';
import { moneySchema } from './records.ts';

/**
 * An org unit of kind `warehouse`; `legalEntityId` is null until it is set up, and so is `version`,
 * except after a restore of the workspace that took the settings away.
 */
export const warehouseSchema = z.object({
  orgUnitId: z.string(),
  code: z.string().nullable(),
  name: z.record(z.string(), z.string()),
  archived: z.boolean(),
  legalEntityId: z.string().nullable(),
  allowNegative: z.boolean(),
  address: z.string(),
  version: z.number().int().nullable(),
});

export const warehouseListSchema = z.object({ warehouses: z.array(warehouseSchema) });

export const warehouseSetInputSchema = z.strictObject({
  orgUnitId: z.string(),
  legalEntityId: z.string(),
  allowNegative: z.boolean(),
  /** At most 1,000 characters, else `VALIDATION` `too_long`; absent keeps the stored address. */
  address: z.string().optional(),
  /** The `version` the caller read; absent when it was null. */
  expectedVersion: z.number().int().optional(),
});

/** A quantity as decimal text: at most nine digits before the point and six after it. */
export const stockQuantitySchema = z.string().regex(/^-?[0-9]{1,9}(\.[0-9]{1,6})?$/);

export const movePreviewInputSchema = z.strictObject({ id: z.string() });

/**
 * What posting a move would do, as far as the caller may see it. A null says "not told" (or, for
 * `issue`, none); `delta` is '0' for a line that does nothing or whose effect is not told.
 */
export const movePreviewSchema = z.object({
  lines: z.array(
    z.object({
      id: z.string(),
      /** The signed effect on the move's warehouse. */
      delta: stockQuantitySchema,
      /** On hand when the line applies, after the lines before it, and after the line itself. */
      onHand: stockQuantitySchema.nullable(),
      after: stockQuantitySchema.nullable(),
      /** The signed value of the effect, in the base currency of the warehouse's legal entity. */
      value: moneySchema.nullable(),
      /** The code of the line's first issue; `issues` has them all. */
      issue: z.string().nullable(),
    }),
  ),
  totalValue: moneySchema.nullable(),
  /** `path` is a field of the move, `lines`, or `lines.<line id>.<field>`. */
  issues: z.array(z.object({ path: z.string(), code: z.string() })),
});

export type Warehouse = z.infer<typeof warehouseSchema>;
export type WarehouseSetInput = z.infer<typeof warehouseSetInputSchema>;
export type MovePreview = z.infer<typeof movePreviewSchema>;
