// KL4 (step T18LS10; autobuild/SPEC.md "KPIs of this track"; docs/design/part-18.md section 9): how long
// a person waits for the posting of an entry of 50 lines (`postManualEntry`, from the call to the
// answer): 5 warm-up runs, then 100 measured ones, one after another, each of another entry; the p95
// (nearest rank) is at most 800 ms.
//
// Without `KL_RUN` one entry is posted and its result checked, not its time: `pnpm verify` runs this
// file beside others, where a time says nothing. The reading is
//   node autobuild/steps/t18l-checks.mjs kl KL4
import { performance } from 'node:perf_hooks';
import type { TestTenant } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  type Books,
  type DraftLine,
  draft,
  keyed,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  sql,
} from './support.ts';

vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.KL_RUN === '1';
const LINES = 50;
const WARMUPS = FULL ? 5 : 0;
const RUNS = FULL ? 100 : 1;
const TARGET_MS = 800;

const tenants: TestTenant[] = [];
let w: LedgerWorld;
beforeAll(async () => {
  w = await ledgerWorld(tenants);
}, 120_000);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 120_000);

/** Ten accounts in turn; the lines balance in pairs, and half of them carry a tax code. */
function fifty(books: Books): DraftLine[] {
  const debits = ['1930', '1510', '4010', '5010', '6530'].map(books.account);
  const credits = ['3001', '2611', '2440', '2641', '6990'].map(books.account);
  return Array.from({ length: LINES }, (_, i) => {
    const pair = Math.floor(i / 2);
    const side = i % 2 === 0 ? 'debit' : 'credit';
    return {
      account: (side === 'debit' ? debits : credits)[pair % 5],
      ...{ [side]: money(1_000 + pair), description: `Line ${i + 1}` },
      ...(pair % 2 === 0 ? { tax_code: 'S25' } : {}),
    };
  });
}

/** The 95th percentile (nearest rank). */
const p95 = (samples: readonly number[]): number =>
  [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1] as number;

it('an entry of 50 lines is posted', async () => {
  const books = await openBooks(w);
  const ids: string[] = [];
  for (let i = 0; i < WARMUPS + RUNS; i++) ids.push((await draft(w, books, fifty(books))).id);
  const times: number[] = [];
  let last = '';
  for (const id of ids) {
    const start = performance.now();
    const row = await post(w.ctx, id);
    times.push(performance.now() - start);
    last = String(keyed(w.types.entry, row).number);
  }
  expect(last).toBe(`JE-2026-${String(ids.length).padStart(6, '0')}`);
  const [sum] = await sql<Record<string, number>>(
    w,
    `select count(*)::int as lines, count(*) filter (where posted and entry_number is not null)::int
              as posted, sum(debit)::int as debit, sum(credit)::int as credit
       from tenant.rt_ledger_line where entry_id = any($1::uuid[])`,
    [ids],
  );
  const each = 25 * 1_000 + (24 * 25) / 2;
  const n = ids.length;
  expect(sum).toEqual({
    ...{ lines: LINES * n, posted: LINES * n, debit: each * n, credit: each * n },
  });

  const reading = p95(times.slice(WARMUPS));
  process.stdout.write(
    `KL4${FULL ? '' : ' small'}: ${RUNS} runs, ${LINES} lines, p95 ${reading.toFixed(1)} ms\n`,
  );
  if (FULL) expect(reading).toBeLessThanOrEqual(TARGET_MS);
}, 300_000);
