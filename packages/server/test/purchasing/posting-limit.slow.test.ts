// What 1,000 lines cost under the limit the API gives a transaction, 5,000 ms (step T17OS17, review
// S2; autobuild/FINDINGS.md, T17O-F7): a placing, a posting and a reversal. The other tests run under
// the 10,000 ms of `.env.test`, which say nothing of it. A measurement: it prints the statements, how
// many of them are for events, and the milliseconds, and asserts no time. What it does assert is that
// each command is written whole or, when the limit ends it, not at all. Slow by name, and alone:
//   ERP_SLOW_TESTS=1 pnpm test packages/server/test/purchasing/posting-limit.slow.test.ts
import { TransactionTimeoutError } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf } from '../invoicing/support.ts';
import { statementTexts } from '../support/statements.ts';
import {
  expectConsistentOrders,
  fromOrder,
  type PurchasingWorkspace,
  place,
  plantOrders,
  postDraft,
  purchasingWorkspace,
  reversed,
  storedOrder,
  storedReceipt,
  traces,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const LINES = 1_000;
/** The two statements the write path sends for each event of a change (`packages/db`). */
const OF_EVENT = /^\s*insert\s+into\s+(tenant\.outbox(_v2)?|jobs\.due)\b/i;

let w: PurchasingWorkspace;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await purgeTenant(tenantId);
  await closeConnections();
  vi.resetModules();
}, 120_000);

const quantities = (lines: number) => Array.from({ length: lines }, () => 2);
/** The product's own limit: without the variable a process has 5,000 ms (packages/db/src/tenant-db.ts). */
const asInProduction = () => vi.stubEnv('TENANT_TX_LIMIT_MS', '');

/**
 * Runs `command` on the order under the product's limit and prints what it cost. When the limit ends
 * it, nothing may be left; it is then carried out with more time, for the next command needs it.
 */
async function measure(name: string, order: string, command: () => Promise<unknown>) {
  const before = await traces(tenantId, order);
  asInProduction();
  let error: unknown;
  let ms = 0;
  const texts = await statementTexts(async () => {
    const from = performance.now();
    error = await errorOf(command);
    ms = performance.now() - from;
  });
  const ofEvents = texts.filter((text) => OF_EVENT.test(text)).length;
  const ended = error instanceof TransactionTimeoutError;
  process.stdout.write(
    `${name}, ${LINES} lines, limit 5000 ms: ${ended ? 'ENDED BY THE LIMIT' : 'written'} ` +
      `after ${Math.round(ms)} ms; ${texts.length} statements, ${ofEvents} of them for events; ` +
      `at 1 ms and 2 ms a round trip more: ${Math.round(ms + texts.length)} and ` +
      `${Math.round(ms + 2 * texts.length)} ms\n`,
  );
  if (!ended) {
    expect(error).toBe('no error was thrown');
    expect(ofEvents).toBeGreaterThan(LINES);
    return;
  }
  expect(await traces(tenantId, order)).toEqual(before);
  vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
  await command();
}

describe('1,000 lines under the limit of the API', () => {
  it('are placed, received and reversed whole, or not at all', async () => {
    // What a process reads once and keeps is read before anything is measured.
    const [small, order] = await Promise.all([
      plantOrders(w, 1, quantities(2)),
      plantOrders(w, 1, quantities(LINES)),
    ]).then((made) => made.map(([one]) => one?.id ?? ''));
    if (!small || !order) throw new Error('no orders were planted');
    await place(w.admin, small);
    const first = await fromOrder(w.admin, small);
    await postDraft(w.admin, first);
    await reversed(w.admin, first);

    await measure('placing', order, () => place(w.admin, order));
    expect((await storedOrder(tenantId, order)).status).toBe('posted');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    const receipt = await fromOrder(w.admin, order);
    await measure('posting', order, () => postDraft(w.admin, receipt));
    expect((await storedReceipt(tenantId, receipt)).header.status).toBe('posted');
    await measure('reversal', order, () => reversed(w.admin, receipt));
    expect((await storedReceipt(tenantId, receipt)).header.status).toBe('reversed');
  }, 600_000);
});
