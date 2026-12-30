// Q17.28 (step T17OS10): goods received and reversed on a workspace with stock granted, a product of
// the kind `goods` among them, move no stock. Purchasing counts on its own lines only, until track
// T17S fills the hooks of `stock-hooks.ts`; no other file of purchasing may move stock.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { overrideFeatures } from '../permissions/support.ts';
import {
  asOwner,
  documentMaker,
  expectConsistentOrders,
  fromOrder,
  type PurchasingWorkspace,
  place,
  postDraft,
  purchasingWorkspace,
  reversed,
  storedLines,
  storedReceipt,
  valuesOf,
} from './support.ts';

let w: PurchasingWorkspace;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  await overrideFeatures(tenantId, { 'inventory.core': true });
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  if (w) await purgeTenant(tenantId);
}, 60_000);

/** The rows of this tenant in every table of stock there is, by the catalog; none is fine. */
const stockRows = (): Promise<Record<string, number>> =>
  asOwner(tenantId, async (c) => {
    const tables = await c.query<{ name: string }>(
      `select c.relname as name from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
          and (c.relname like 'stock\\_%' or c.relname like 'inventory\\_%')
        order by 1`,
    );
    const counts: Record<string, number> = {};
    for (const { name } of tables) {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant."${name}" where tenant_id = $1::uuid`,
        [tenantId],
      );
      counts[name] = row?.n ?? 0;
    }
    return counts;
  });

describe('a receipt of goods', () => {
  it('moves no stock when it is posted, nor when it is reversed', async () => {
    const { product } = w.types;
    const goods = await w.admin.store.create(product.id, {
      values: valuesOf(product, {
        name: 'Screws',
        unit: 'C62',
        kind: 'goods',
        purchase_price: { amount: 6000, currency: 'SEK' },
      }),
    });
    const { id } = await documentMaker(w).order({}, [{ product: goods.id }, {}]);
    await place(w.admin, id);
    const before = await stockRows();
    const receipt = await fromOrder(w.admin, id);
    for (const act of [() => postDraft(w.admin, receipt), () => reversed(w.admin, receipt)]) {
      await act();
      const { header, lines } = await storedReceipt(tenantId, receipt);
      expect(header.stock_move_id).toBeNull();
      expect(lines.map((line) => [line.stock_value, line.stock_value_currency])).toEqual([
        [null, null],
        [null, null],
      ]);
      const worth = (await storedLines(tenantId, id)).map((line) => line.received_value_base);
      expect(worth).toEqual([null, null]);
      expect(await stockRows()).toEqual(before);
    }
  });
});

describe('the code of purchasing', () => {
  it('names the functions that move stock in `stock-hooks.ts` only', () => {
    const folder = fileURLToPath(new URL('../../src/purchasing/', import.meta.url));
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && file !== 'stock-hooks.ts',
    );
    expect(files).toContain('receipts.ts');
    const naming = files.filter((file) =>
      /\b(planMove|planReversal|stockKey|StockState|PlanInput)\b/.test(
        readFileSync(`${folder}${file}`, 'utf8'),
      ),
    );
    expect(naming).toEqual([]);
  });
});
