// KL3 (step T18LS10; autobuild/SPEC.md "KPIs of this track"; docs/design/part-18.md D6, section 9): 200
// postings at once in one entity and fiscal year, 20 of them of entries that do not balance: the 180
// good ones have consecutive numbers from the first, none twice.
//
// The 20 fail at two moments. Ten are refused by the checks, before the number. For the other ten the
// checks are switched off in this test alone (a mock of `postingIssues`), so the database refuses them
// when the header is written, after the number was taken; the test sees which number that was, and
// that another entry has it at the end. `commitChange` is wrapped to see the numbers.
//
// It runs at its full size in every `pnpm test`; the reading is
//   node autobuild/steps/t18l-checks.mjs kl KL3
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  draft,
  issue,
  issuesOf,
  keyed,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  sql,
  traceOf,
} from './support.ts';

vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const seen = vi.hoisted(() => ({
  /** The entries whose posting the checks let pass. */
  unchecked: new Set<string>(),
  /** The numbers each entry's posting took from the counter, committed or not. */
  taken: new Map<string, number[]>(),
}));
vi.mock('../../src/ledger/lines.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ledger/lines.ts')>();
  return {
    ...real,
    postingIssues: (input: Parameters<typeof real.postingIssues>[0]) => {
      const entry = input.lines[0]?.values[input.types.line.f.entry];
      return seen.unchecked.has(String(entry)) ? [] : real.postingIssues(input);
    },
  };
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        apply: (tx: TenantWriteTx) =>
          change.action !== 'ledger.entry.post'
            ? change.apply(tx)
            : change.apply({
                tenantId: tx.tenantId,
                storage: tx.storage,
                query: (async (text: string, params?: unknown[]) => {
                  const rows = await tx.query<{ n: string }>(text, params as never);
                  if (text.includes('into tenant.record_counter_scopes')) {
                    const { id } = change.object;
                    seen.taken.set(id, [...(seen.taken.get(id) ?? []), Number(rows[0]?.n)]);
                  }
                  return rows;
                }) as TenantWriteTx['query'],
              }),
      }),
  };
});

const POSTINGS = 200;
/** Every tenth entry does not balance; every second one of these passes the checks. */
const isBad = (i: number) => i % 10 === 4;
const isUnchecked = (i: number) => i % 20 === 4;

const tenants: TestTenant[] = [];
let w: LedgerWorld;
beforeAll(async () => {
  w = await ledgerWorld(tenants);
}, 120_000);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 120_000);

it('200 postings at once, 20 refused: 180 numbers in a row', async () => {
  const books = await openBooks(w);
  const ids: string[] = [];
  for (let i = 0; i < POSTINGS; i++) {
    const { id } = await draft(w, books, [
      { account: books.account('1930'), debit: money(1_000 + i) },
      { account: books.account('3001'), credit: money(1_000 + i - (isBad(i) ? 1 : 0)) },
    ]);
    ids.push(id);
    if (isUnchecked(i)) seen.unchecked.add(id);
  }

  const answers = await Promise.allSettled(ids.map((id) => post(w.ctx, id)));

  let refused = 0;
  const lost: number[] = [];
  for (const [i, answer] of answers.entries()) {
    const id = ids[i] as string;
    if (!isBad(i)) {
      if (answer.status === 'rejected') throw answer.reason;
      continue;
    }
    expect(answer.status).toBe('rejected');
    const why = await issuesOf(Promise.reject((answer as PromiseRejectedResult).reason));
    if (isUnchecked(i)) {
      expect(why).toEqual(issue('id', 'entry_unbalanced'));
      expect(seen.taken.get(id)).toHaveLength(1);
      lost.push(...(seen.taken.get(id) as number[]));
    } else {
      expect(why).toEqual(issue('lines', 'unbalanced'));
      expect(seen.taken.has(id)).toBe(false);
    }
    refused += 1;
  }

  const stored = await sql<{ id: string; status: string; version: number; number: string | null }>(
    w,
    `select id::text, status, version, number from tenant.rt_ledger_entry
      where legal_entity_id = $1::uuid order by number`,
    [books.entity],
  );
  const posted = stored.filter((r) => r.number !== null);
  // What was refused is the draft it was.
  expect(stored.filter((r) => r.number === null)).toEqual(
    expect.arrayContaining(
      ids
        .filter((_, i) => isBad(i))
        .map((id) => ({ id, status: 'draft', version: 1, number: null })),
    ),
  );
  expect(stored).toHaveLength(POSTINGS);

  const numbers = posted.map((r) => Number(/^JE-2026-(\d{6})$/.exec(r.number ?? '')?.[1]));
  const different = new Set(numbers);
  const duplicates = numbers.length - different.size;
  let gaps = 0;
  for (let n = 1; n <= Math.max(...numbers); n++) if (!different.has(n)) gaps += 1;
  // A number a refused posting had taken went to another entry, or is the next one.
  expect(lost).toHaveLength(POSTINGS / 20);
  for (const n of lost) expect(different.has(n) || n === numbers.length + 1, `${n}`).toBe(true);
  expect(lost.some((n) => different.has(n))).toBe(true);
  // Each entry has the number its own posting took.
  for (const r of posted) expect(seen.taken.get(r.id)).toEqual([Number(r.number?.slice(-6))]);

  expect({ refused, numbers: numbers.length, gaps, duplicates }).toEqual({
    ...{ refused: 20, numbers: 180, gaps: 0, duplicates: 0 },
  });
  const { id } = await draft(w, books);
  const next = keyed(w.types.entry, await post(w.ctx, id));
  expect(next.number).toBe('JE-2026-000181');
  expect((await traceOf(w))?.commands).toBe(181);
  process.stdout.write(
    `KL3: ${POSTINGS} postings, ${refused} refused, ${numbers.length} numbers, ${gaps} gaps, ` +
      `${duplicates} duplicates\n`,
  );
}, 120_000);
