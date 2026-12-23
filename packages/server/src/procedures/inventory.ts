// `inventory` (docs/design/part-16.md 4.3): the warehouses every member lists and admins set up.
// The request path has already checked the feature `inventory.core` (else NOT_FOUND) and, for
// `warehouses.set`, the grant `customize` (else FORBIDDEN) from the procedure's `meta`. The
// handlers only map: the rules live in `../inventory/warehouses.ts`, and what those refuse becomes
// the contract's code (`VALIDATION` with issues, `CONFLICT` with `reason`), as `money.*` does.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import {
  listWarehouses,
  saveWarehouse,
  type Warehouse,
  WarehouseConflict,
} from '../inventory/warehouses.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the server's `Warehouse` fits `warehouseSchema`. */
const warehouseJson = (warehouse: Warehouse): schemas.Warehouse => warehouse;

/** What the warehouse functions need, from the procedure context. */
function callContext(context: RequestContext): Parameters<typeof saveWarehouse>[0] {
  const t = tenantContext(context);
  return { db: t.db, actor: t.actor };
}

/** Runs a handler and raises the contract error for what the warehouse functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof WarehouseConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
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
};
