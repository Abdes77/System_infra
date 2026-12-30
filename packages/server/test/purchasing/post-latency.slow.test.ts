// KP2 (step T17OS11; design part 17, section 9): placing an order of 50 lines and posting a receipt
// of 50 lines through the procedure, 100 times each, one after another, after five that are not
// counted: the p95 of each is at most 800 ms. A time taken beside the whole suite says nothing, so
// this file is slow by name and runs alone:
//   ERP_SLOW_TESTS=1 pnpm test packages/server/test/purchasing/post-latency.slow.test.ts
// `concurrency.test.ts` counts the statements of both in every `pnpm verify`.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  expectConsistentOrders,
  type Planted,
  type PurchasingWorkspace,
  plantOrders,
  plantReceipts,
  purchasingWorkspace,
  storedOrder,
  storedReceipt,
} from './support.ts';

const LINES = 50;
const WARM_UP = 5;
const RUNS = 100;
const TARGET_MS = 800;

let w: PurchasingWorkspace;
let tenantId = '';
let orders: Planted[] = [];

beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  orders = await plantOrders(
    w,
    WARM_UP + RUNS,
    Array.from({ length: LINES }, () => 10),
  );
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
}, 120_000);

/** The value at fraction `p` of the list, sorted (nearest rank). */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(p * sorted.length)) - 1] as number;
}

/**
 * Calls `path` for each draft in turn, with what a screen sends of what it shows; the p95 of the
 * calls after the warm-up, in milliseconds.
 */
async function p95Of(
  path: string,
  drafts: Planted[],
  shown: (draft: Planted, at: number) => object,
): Promise<number> {
  const client = testApp().as(w.ws.members.admin.session, w.ws.host);
  const times: number[] = [];
  for (const [at, draft] of drafts.entries()) {
    const input = { id: draft.id, expectedVersion: 1, commandId: newId(), ...shown(draft, at) };
    const from = performance.now();
    const answer = await client.call(path, input);
    times.push(performance.now() - from);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  }
  expect(times).toHaveLength(WARM_UP + RUNS);
  return percentile(times.slice(WARM_UP), 0.95);
}

describe('KP2: 50 lines, 100 times', () => {
  it('the p95 of a placing and of a receipt posting is at most 800 ms', async () => {
    const place = await p95Of('purchasing.orders.place', orders, () => ({
      expectedTotal: { amount: LINES * 10 * 6000, currency: 'SEK' },
    }));
    process.stdout.write(`KP2 place p95 ${Math.round(place)} ms\n`);
    const receipts = await plantReceipts(
      w,
      orders.map(({ id, lines }) => ({
        order: id,
        lines: lines.map((line) => [line, 4] as const),
      })),
    );
    const receipt = await p95Of('purchasing.receipts.post', receipts, ({ lines }, at) => ({
      expectedLines: lines.map((id, i) => ({
        id,
        orderLineId: orders[at]?.lines[i],
        quantity: '4',
      })),
    }));
    process.stdout.write(`KP2 receipt p95 ${Math.round(receipt)} ms\n`);

    // They did the work they are timed for.
    const [order, posted] = [orders.at(-1) as Planted, receipts.at(-1) as Planted];
    expect(await storedOrder(tenantId, order.id)).toMatchObject({
      status: 'posted',
      net_total: LINES * 10 * 6000,
      receipt_state: 'partial',
    });
    expect((await storedReceipt(tenantId, posted.id)).lines).toHaveLength(LINES);
    expect(place).toBeLessThanOrEqual(TARGET_MS);
    expect(receipt).toBeLessThanOrEqual(TARGET_MS);
  }, 600_000);
});
