// The Zod forms of part 16's stock types (docs/design/part-16.md 4.3): the warehouse and the input
// of `inventory.warehouses.set`. The rule checks (the unit is a live warehouse, the entity is known
// and live, the length of the address) stay in the server (`packages/server/src/inventory`).
import { z } from 'zod';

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

export type Warehouse = z.infer<typeof warehouseSchema>;
export type WarehouseSetInput = z.infer<typeof warehouseSetInputSchema>;
