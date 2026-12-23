// The four places where purchasing touches stock (design part 17, sections 3 (D4) and 4.3).
// The bodies here are neutral: no stock is checked, moved or reversed. T17S replaces the bodies;
// no other file of purchasing touches stock.

import type { Actor, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import type { RecordRow, RecordStore, SchemaView } from '@erp/records';

/** What a hook gets: the running change, and the caller's store. */
export interface PurchasingChangeCtx {
  tx: TenantWriteTx;
  schema: SchemaView;
  actor: Actor;
  requestId: string;
  db: TenantDb;
  store: RecordStore;
  features: ReadonlySet<string>;
  tenantId: string;
}

/** The stock reasons that refuse placing an order. */
export async function checkOrderStock(
  _c: PurchasingChangeCtx,
  _order: RecordRow,
  _lines: RecordRow[],
): Promise<{ path: string; code: string }[]> {
  return [];
}

/** The stock move of a posted receipt; `values` is by receipt line id. */
export async function receiptStock(
  _c: PurchasingChangeCtx,
  _i: {
    receipt: RecordRow;
    lines: RecordRow[];
    orderLines: Map<string, RecordRow>;
    order: RecordRow;
    number: string;
    exchangeRate?: string;
  },
): Promise<{ moveId: string | null; values: Map<string, number>; events: OutboxEvent[] }> {
  return { moveId: null, values: new Map(), events: [] };
}

/** Takes the stock of a reversed receipt out; `values`: receipt line id to base value taken out. */
export async function reverseReceiptStock(
  _c: PurchasingChangeCtx,
  _i: { receipt: RecordRow; lines: RecordRow[] },
): Promise<{ values: Map<string, number>; events: OutboxEvent[] }> {
  return { values: new Map(), events: [] };
}

/** Which of the products are stock items. */
export async function stockItems(
  _c: PurchasingChangeCtx,
  _productIds: string[],
): Promise<Set<string>> {
  return new Set();
}
