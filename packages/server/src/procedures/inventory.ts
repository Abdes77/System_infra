// `inventory` (docs/design/part-16.md 4.3): the warehouses every member lists and admins set up, and
// the stock moves. The request path has already checked the feature `inventory.core` (else
// NOT_FOUND) and, for `warehouses.set`, the grant `customize` (else FORBIDDEN) from the procedure's
// `meta`. The handlers only map: the rules live in `../inventory/`, and what those refuse becomes
// the contract's code (`VALIDATION` with issues, `CONFLICT` and `NOT_FOUND` with `reason`), as
// `money.*` does; a refusal of the record store becomes what `records.*` answers.
import type { schemas } from '@erp/api-contract';
import { type InventoryCtx, InventoryNotFound } from '../inventory/context.ts';
import { type MovePreview, previewMove } from '../inventory/preview.ts';
import {
  listWarehouses,
  saveWarehouse,
  type Warehouse,
  WarehouseConflict,
} from '../inventory/warehouses.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { mapped as storeMapped } from '../store-errors.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the server's `Warehouse` fits `warehouseSchema`. */
const warehouseJson = (warehouse: Warehouse): schemas.Warehouse => warehouse;
const previewJson = (preview: MovePreview): schemas.MovePreview => preview;

/** What the warehouse functions need, from the procedure context. */
function callContext(context: RequestContext): Parameters<typeof saveWarehouse>[0] {
  const t = tenantContext(context);
  return { db: t.db, actor: t.actor };
}

/** What the functions of stock moves need: the caller's own store, with the policy it applies. */
function moveContext(context: RequestContext): InventoryCtx {
  const { db, store, schema, policy, actor, requestId } = tenantContext(context);
  return { db, store, schema, policy, actor, requestId, person: true };
}

/** Runs a handler and raises the contract error for what the stock functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await storeMapped(raise, run);
  } catch (error) {
    if (error instanceof WarehouseConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof InventoryNotFound) {
      const { reason } = error;
      throw raise.NOT_FOUND?.(reason === undefined ? undefined : { data: { reason } });
    }
    throw error;
  }
}

export const inventory = {
  warehouses: {
    list: impl.inventory.warehouses.list.handler(async ({ context }) => ({
      warehouses: (await listWarehouses(callContext(context).db)).map(warehouseJson),
    })),

    set: impl.inventory.warehouses.set.handler(({ input, context, errors }) =>
      mapped(errors, async () => warehouseJson(await saveWarehouse(callContext(context), input))),
    ),
  },
  moves: {
    preview: impl.inventory.moves.preview.handler(({ input, context, errors }) =>
      mapped(errors, async () => previewJson(await previewMove(moveContext(context), input.id))),
    ),
  },
};
