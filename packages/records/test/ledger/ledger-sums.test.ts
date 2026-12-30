// The two statements over the ledger's balances and its posted lines (store/ledger-sums.ts, step
// T18LS12b; docs/design/part-18.md D5, D10): what they count, that each is one statement, that they
// keep to one tenant and one entity, and that they are exact above 2^53. Entries are posted by plain
// SQL, so the triggers of 1802 write the balances. Each case has a tenant of its own.
import { getTenantDb, type TenantReadTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  type Books,
  type DraftLine,
  draftEntry,
  mustPost,
  newBooksEntity,
  openBooks,
  sale,
} from '../../../db/test/ledger/support.ts';
import {
  type BalanceDifference,
  balanceDifferences,
  type PostedSumsQuery,
  postedSums,
} from '../../src/system.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

async function world() {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const write = <T>(fn: Parameters<typeof inTenant<T>>[3], role: 'admin' | 'migrator' = 'admin') =>
    inTenant(role, t.target, t.tenantId, fn, true);
  const books = await write((c) => openBooks(c, t.tenantId));
  return {
    ...{ t, db, write, books },
    /** Posts a sale of `amount` on `day`. */
    sell: (day: string, amount: number | string, own: Books = books) =>
      write(async (c) => mustPost(c, await sale(c, own, amount, { entry_date: day }))),
    enter: (day: string, lines: DraftLine[], own: Books = books) =>
      write(async (c) => mustPost(c, await draftEntry(c, own, lines, { entry_date: day }))),
    sums: (q: Partial<PostedSumsQuery>, own: Books = books) =>
      db.read((tx) => postedSums(tx, { legalEntityId: own.entity, months: null, edges: [], ...q })),
    differences: (entity?: string) => db.read((tx) => balanceDifferences(tx, entity)),
  };
}
type World = Awaited<ReturnType<typeof world>>;

/** The sums as `[debit, credit]` by the name of the account in `books`. */
const named = (books: Books, rows: Awaited<ReturnType<World['sums']>>) =>
  Object.fromEntries(
    rows.map((r) => [
      (['bank', 'sales', 'vat'] as const).find((k) => books[k] === r.accountId) ?? r.accountId,
      [r.debit, r.credit],
    ]),
  );
const month = (first: string, last = first) => ({ first: `${first}-01`, last: `${last}-01` });

describe('postedSums', () => {
  it('takes whole months from the balances and edge days from the lines, once each', async () => {
    const w = await world();
    const days: [string, number][] = [
      ['2025-12-31', 1],
      ['2026-01-01', 10],
      ['2026-01-30', 100],
      ['2026-01-31', 1_000],
      ['2026-02-01', 10_000],
      ['2026-02-28', 100_000],
      ['2026-03-01', 1_000_000],
      ['2026-03-02', 10_000_000],
    ];
    for (const [day, amount] of days) await w.sell(day, amount);
    const both = (n: bigint) => ({ bank: [n, 0n], sales: [0n, n] });
    const of = async (q: Partial<PostedSumsQuery>) => named(w.books, await w.sums(q));

    expect(await of({ months: month('2026-01', '2026-02') })).toEqual(both(111_110n));
    expect(await of({ edges: [{ from: '2026-01-31', to: '2026-02-01' }] })).toEqual(both(11_000n));
    expect(
      await of({
        months: month('2026-02'),
        edges: [
          { from: '2026-01-31', to: '2026-01-31' },
          { from: '2026-03-01', to: '2026-03-01' },
        ],
      }),
    ).toEqual(both(1_111_000n));
    expect(await of({ months: month('0001-01', '2026-03') })).toEqual(both(11_111_111n));
    expect(await of({ months: month('2027-01') })).toEqual({});
    expect(await of({})).toEqual({});
  });

  it('answers by account id, for the accounts asked for only', async () => {
    const w = await world();
    const { bank, sales, vat } = w.books;
    const lines = [
      { account: bank, debit: 125 },
      { account: sales, credit: 100 },
      { account: vat, credit: 25 },
    ];
    await w.enter('2026-01-10', lines);
    await w.enter('2026-02-10', lines);
    const q = { months: month('2026-01'), edges: [{ from: '2026-02-01', to: '2026-02-20' }] };
    const all = await w.sums(q);
    expect(all.map((r) => r.accountId)).toEqual([bank, sales, vat].sort());
    expect(named(w.books, all)).toEqual({ bank: [250n, 0n], sales: [0n, 200n], vat: [0n, 50n] });
    expect(named(w.books, await w.sums({ ...q, accountIds: [vat, newId()] }))).toEqual({
      vat: [0n, 50n],
    });
    expect(await w.sums({ ...q, accountIds: [] })).toEqual([]);
  });

  it('counts no draft, no other entity and no other tenant with the same ids', async () => {
    const w = await world();
    const other = await world();
    const q = { months: month('2026-01'), edges: [{ from: '2026-02-01', to: '2026-02-20' }] };
    // A second entity on the same accounts, and another tenant whose entity and accounts have the
    // ids of this one.
    const second = {
      ...w.books,
      entity: await w.write((c) => newBooksEntity(c, w.t.tenantId)),
    };
    const { tenant: _, ...ids } = w.books;
    await other.write(async (c) => {
      for (const [mine, theirs] of [
        [ids.entity, other.books.entity],
        [ids.bank, other.books.bank],
        [ids.sales, other.books.sales],
      ]) {
        for (const [table, column] of [
          ['legal_entities', 'id'],
          ['country_pack_entities', 'legal_entity_id'],
          ['rt_ledger_account', 'id'],
        ]) {
          await c.query(
            `update tenant.${table} set ${column} = $1::uuid where ${column} = $2::uuid`,
            [mine, theirs],
          );
        }
      }
    }, 'migrator');
    const twin: Books = { ...other.books, ...ids };
    // A line gets `posted` with the posting only.
    const draft: DraftLine[] = [
      { account: ids.bank, debit: 3, over: { posted: false } },
      { account: ids.sales, credit: 3, over: { posted: false } },
    ];

    for (const day of ['2026-01-10', '2026-02-10']) {
      await w.sell(day, 7);
      await w.sell(day, 500, second);
      await other.sell(day, 90_000, twin);
      await w.write((c) => draftEntry(c, w.books, draft, { entry_date: day }));
    }
    expect(named(w.books, await w.sums(q))).toEqual({ bank: [14n, 0n], sales: [0n, 14n] });
    expect(named(w.books, await w.sums(q, second))).toEqual({
      bank: [1_000n, 0n],
      sales: [0n, 1_000n],
    });
    expect(named(twin, await other.sums(q, twin))).toEqual({
      bank: [180_000n, 0n],
      sales: [0n, 180_000n],
    });
  });

  it('is exact above 2^53, and above what one column holds', async () => {
    const w = await world();
    const big = '9007199254740993';
    const huge = '9223372036854775807';
    await w.sell('2026-01-10', big);
    expect(named(w.books, await w.sums({ months: month('2026-01') }))).toEqual({
      bank: [BigInt(big), 0n],
      sales: [0n, BigInt(big)],
    });
    await w.sell('2026-02-10', huge);
    expect(named(w.books, await w.sums({ months: month('2026-01', '2026-02') })).bank).toEqual([
      BigInt(big) + BigInt(huge),
      0n,
    ]);
  });
});

describe('balanceDifferences', () => {
  it('is empty after postings, and names what was changed behind them', async () => {
    const w = await world();
    const second = {
      ...w.books,
      entity: await w.write((c) => newBooksEntity(c, w.t.tenantId)),
    };
    for (const day of ['2026-01-01', '2026-01-31', '2026-02-28', '2026-03-01']) {
      await w.sell(day, 100);
      await w.sell(day, 30, second);
    }
    expect(await w.differences()).toEqual([]);
    expect(await w.differences(w.books.entity)).toEqual([]);

    const ghost = newId();
    const { entity, bank, sales } = w.books;
    const at = `legal_entity_id = $1::uuid and account_id = $2::uuid and month = $3::date`;
    await w.write(async (c) => {
      await c.query(`update tenant.ledger_balances set debit = debit + 1 where ${at}`, [
        entity,
        bank,
        '2026-01-01',
      ]);
      await c.query(`delete from tenant.ledger_balances where ${at}`, [
        entity,
        sales,
        '2026-02-01',
      ]);
      // A balance of nothing on an account without a line.
      await c.query(
        `insert into tenant.ledger_balances (tenant_id, legal_entity_id, account_id, month)
         values ($1::uuid, $2::uuid, $3::uuid, '2026-03-01')`,
        [w.t.tenantId, second.entity, ghost],
      );
    }, 'migrator');
    const own: BalanceDifference[] = [
      {
        ...{ legalEntityId: entity, accountId: bank, month: '2026-01-01' },
        stored: { debit: 201n, credit: 0n },
        lines: { debit: 200n, credit: 0n },
      },
      {
        ...{ legalEntityId: entity, accountId: sales, month: '2026-02-01' },
        stored: null,
        lines: { debit: 0n, credit: 100n },
      },
    ];
    const others: BalanceDifference[] = [
      {
        ...{ legalEntityId: second.entity, accountId: ghost, month: '2026-03-01' },
        stored: { debit: 0n, credit: 0n },
        lines: null,
      },
    ];
    const sorted = (rows: BalanceDifference[]) =>
      [...rows].sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
    expect(sorted(await w.differences(entity))).toEqual(sorted(own));
    expect(await w.differences(second.entity)).toEqual(others);
    expect(sorted(await w.differences())).toEqual(sorted([...own, ...others]));
  });
});

describe('the statements', () => {
  it('one each, and every table in them is held to the tenant of the transaction', async () => {
    const seen: { text: string; params: unknown[] }[] = [];
    const tenantId = newId();
    const tx = {
      tenantId,
      query: async (text: string, params: unknown[] = []) => {
        seen.push({ text, params });
        return [];
      },
    } as unknown as TenantReadTx;
    await postedSums(tx, {
      legalEntityId: newId(),
      months: month('2026-02'),
      edges: [
        { from: '2026-01-31', to: '2026-01-31' },
        { from: '2026-03-01', to: '2026-03-01' },
      ],
      accountIds: [newId()],
    });
    await balanceDifferences(tx);
    await balanceDifferences(tx, newId());
    expect(seen).toHaveLength(3);
    for (const { text, params } of seen) {
      const tables = [...text.matchAll(/\btenant\.\w+ (\w)\b/g)];
      expect(tables.length).toBeGreaterThan(1);
      const held = [...text.matchAll(/\b(\w)\.tenant_id = \$1::uuid/g)];
      expect(held.map((m) => m[1])).toEqual(tables.map((m) => m[1]));
      expect(params[0]).toBe(tenantId);
    }
  });
});
