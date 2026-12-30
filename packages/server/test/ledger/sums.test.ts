// The figures of the ledger (ledger/balances.ts, step T18LS12b; docs/design/part-18.md D9, D10;
// docs/contracts/permissions.md §5.2; autobuild/SPEC.md Q18.28): both engines give the same rows, the
// balances never answer a restricted reader or a query with a dimension, and every answer is one
// picture of the books while postings commit. Entries are posted by plain SQL with the helpers of
// packages/db/test/ledger/support.ts, so nothing here depends on post.ts writing them right. Nothing
// called here is behind a feature key.
import { ForbiddenError, type SqlRunner, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { SumRow } from '@erp/ledger';
import type { ExprNode, TotalsOptions, TotalsQuery, TypePolicy } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { put } from '../../../db/test/documents/support.ts';
import {
  draftEntry,
  mustPost,
  newBooksEntity,
  type Books as SqlBooks,
  type DraftLine as SqlLine,
} from '../../../db/test/ledger/support.ts';
import {
  LedgerBusy,
  ledgerSums,
  ledgerSumsSystem,
  SUM_ACCOUNTS_MAX,
  type SumsQuery,
  verifyBalances,
} from '../../src/ledger/balances.ts';
import { type LedgerCallContext, LedgerNotInstalled } from '../../src/ledger/context.ts';
import { MoneyEntityNotFound } from '../../src/money/entities.ts';
import { type Books, type LedgerWorld, ledgerWorld, openBooks } from './support.ts';

vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
}, 120_000);

// ---------- helpers ----------

/** Plain SQL in the tenant, committed. */
const write = <T>(
  w: LedgerWorld,
  fn: (c: SqlRunner) => Promise<T>,
  role: 'admin' | 'migrator' = 'admin',
): Promise<T> => inTenant(role, w.t.target, w.t.tenantId, fn, true);

/** Posts one entry by SQL, with the type ids the record store looks for. */
async function enter(
  c: SqlRunner,
  w: LedgerWorld,
  entity: string,
  day: string,
  lines: readonly SqlLine[],
): Promise<void> {
  const books = { tenant: w.t.tenantId, entity } as SqlBooks;
  const typed = lines.map((l) => ({ ...l, over: { type_id: w.types.line.type.id, ...l.over } }));
  const header = { type_id: w.types.entry.type.id, entry_date: day };
  await mustPost(c, await draftEntry(c, books, typed, header));
}
/** `amount` from the account `debit` to the account `credit`. */
const pair = (
  debit: string,
  credit: string,
  amount: number | string,
  over: SqlLine['over'] = {},
): SqlLine[] => [
  { account: debit, debit: amount, over },
  { account: credit, credit: amount, over },
];

const only = (root: ExprNode): Pick<TypePolicy, 'read'> => ({
  read: { allow: true, when: { v: 1, root } },
});
/** A person whose rule on lines has a condition that every posted line passes: not a full reader. */
const restricted = (w: LedgerWorld): LedgerCallContext =>
  w.as({
    [w.types.line.type.id]: only({
      op: 'eq',
      left: { field: w.types.line.f.posted },
      right: { value: true },
    }),
  });

/** The calls of `ctx` with `spy` told of each `totals`, before it runs. */
const watched = (
  ctx: LedgerCallContext,
  spy: (q: TotalsQuery, options: TotalsOptions | undefined) => Promise<void> | void,
): LedgerCallContext => ({
  ...ctx,
  store: {
    ...ctx.store,
    totals: async (q, options) => {
      await spy(q, options);
      return ctx.store.totals(q, options);
    },
  },
});

const byId = (rows: readonly SumRow[]) =>
  [...rows].sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
const row = (accountId: string, debit: number, credit: number): SumRow => ({
  ...{ accountId, debit, credit },
});
const total = (rows: readonly SumRow[]) => ({
  debit: rows.reduce((sum, r) => sum + r.debit, 0),
  credit: rows.reduce((sum, r) => sum + r.credit, 0),
});

const errorOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) => e,
  );
const issuesOf = async (run: Promise<unknown>) => {
  const e = await errorOf(run);
  if (!(e instanceof ValidationError)) throw e;
  return e.issues.map(({ path, code }) => ({ path, code }));
};

/** Numbers from a fixed start, so a failure comes again. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}
const dayAt = (offset: number) =>
  new Date(Date.UTC(2025, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);

// ---------- both engines ----------

describe('both engines', () => {
  let w: LedgerWorld;
  let books: Books;
  let accounts: string[];
  /** Every posted line, kept beside the database: what an answer must add up to. */
  const lines: { day: string; account: string; debit: number; credit: number }[] = [];
  const own: TestTenant[] = [];

  beforeAll(async () => {
    w = await ledgerWorld(own);
    // The fiscal year starts in July.
    books = await openBooks(w, { startMonth: 7 });
    accounts = ['1930', '1510', '2440', '3001', '4010'].map((n) => books.account(n));
    const random = randomFrom(18_12);
    // 2025-01-01 to 2026-12-31, and the days on both sides of month and year borders.
    const days = [
      ...Array.from({ length: 90 }, () => dayAt(random(730))),
      ...['2025-06-30', '2025-07-01', '2025-12-31', '2026-01-01', '2026-02-28', '2026-03-01'],
      ...['2026-03-31', '2026-04-01', '2026-06-30', '2026-07-01'],
    ];
    await write(w, async (c) => {
      for (const day of days) {
        const from = random(accounts.length);
        const to = (from + 1 + random(accounts.length - 1)) % accounts.length;
        const [debit, credit] = [accounts[from] as string, accounts[to] as string];
        const amount = 1 + random(1_000_000);
        await enter(c, w, books.entity, day, pair(debit, credit, amount));
        lines.push({ day, account: debit, debit: amount, credit: 0 });
        lines.push({ day, account: credit, debit: 0, credit: amount });
      }
    });
  }, 180_000);
  afterAll(async () => {
    for (const t of own) await purgeTenant(t.tenantId);
  }, 120_000);

  const expected = (from: string | null, to: string, among = accounts): SumRow[] =>
    byId(
      among
        .map((id) => {
          const mine = lines.filter(
            (l) => l.account === id && l.day <= to && (from === null || l.day >= from),
          );
          return { accountId: id, ...total(mine.map((l) => ({ ...l, accountId: id }))) };
        })
        .filter((r) => r.debit !== 0 || r.credit !== 0),
    );

  it('give a full reader the same rows on 40 ranges', async () => {
    const random = randomFrom(40);
    const ranges: [string | null, string][] = [
      ['2025-07-01', '2026-06-30'],
      ['2025-07-01', '2026-02-14'],
      ['2026-03-01', '2026-03-31'],
      ['2026-02-28', '2026-03-01'],
      ['2026-01-31', '2026-04-01'],
      ['2026-03-01', '2026-04-15'],
      ['2026-02-15', '2026-03-31'],
      ['2026-03-10', '2026-03-20'],
      ['2025-12-31', '2025-12-31'],
      ['2026-01-01', '2026-01-01'],
      [null, '2026-06-30'],
      [null, '2026-03-01'],
      [null, '2025-01-01'],
      [null, '2026-12-31'],
      ['2027-01-01', '2027-12-31'],
      ['0001-01-01', '9999-12-31'],
    ];
    while (ranges.length < 40) {
      const [a, b] = [dayAt(random(730)), dayAt(random(730))].sort() as [string, string];
      ranges.push([random(5) === 0 ? null : a, b]);
    }
    const records = restricted(w);
    for (const [from, to] of ranges) {
      const q = { legalEntityId: books.entity, from, to };
      const rows = expected(from, to);
      const where = `${from} to ${to}`;
      expect(await ledgerSums(w.ctx, q), where).toEqual({
        ...{ engine: 'balances', currency: 'SEK', rows },
      });
      expect(await ledgerSums(records, q), where).toEqual({
        ...{ engine: 'records', currency: 'SEK', rows },
      });
      expect(
        await w.db.read((tx) => ledgerSumsSystem({ tx, schema: w.ctx.schema }, q)),
        where,
      ).toEqual(rows);
    }
  });

  it('take only the accounts asked for, however their ids are written', async () => {
    const [a, b] = accounts as [string, string];
    const q = { legalEntityId: books.entity.toUpperCase(), from: '2025-03-10', to: '2026-05-20' };
    const asked = { ...q, accountIds: [b, a.toUpperCase(), a, newId()] };
    for (const ctx of [w.ctx, restricted(w)]) {
      expect((await ledgerSums(ctx, asked)).rows).toEqual(expected(q.from, q.to, [a, b]));
      expect((await ledgerSums(ctx, { ...q, accountIds: [] })).rows).toEqual([]);
      // More ids than one list of a filter takes: as many as a query may name.
      const many = [...Array.from({ length: SUM_ACCOUNTS_MAX - 1 }, () => newId()), a];
      expect((await ledgerSums(ctx, { ...q, accountIds: many })).rows).toEqual(
        expected(q.from, q.to, [a]),
      );
    }
  });

  it('refuse a query that is none, before a figure is read', async () => {
    const q = { legalEntityId: books.entity, from: '2026-01-01', to: '2026-01-31' };
    for (const ctx of [w.ctx, restricted(w)]) {
      const issues = (over: Partial<SumsQuery>) => issuesOf(ledgerSums(ctx, { ...q, ...over }));
      expect(await issues({ from: '2026-02-30' })).toEqual([{ path: 'from', code: 'invalid_day' }]);
      expect(await issues({ from: 'x', to: '0000-01-01' })).toEqual([
        { path: 'from', code: 'invalid_day' },
        { path: 'to', code: 'invalid_day' },
      ]);
      expect(await issues({ from: '2026-02-01' })).toEqual([{ path: 'to', code: 'invalid_range' }]);
      expect(await issues({ accountIds: ["x' or true"] })).toEqual([
        { path: 'accountIds', code: 'invalid_id' },
      ]);
      const many = Array.from({ length: SUM_ACCOUNTS_MAX + 1 }, () => newId());
      expect(await issues({ accountIds: many })).toEqual([
        { path: 'accountIds', code: 'out_of_range' },
      ]);
      for (const legalEntityId of [newId(), 'x', '']) {
        expect(await errorOf(ledgerSums(ctx, { ...q, legalEntityId }))).toBeInstanceOf(
          MoneyEntityNotFound,
        );
      }
      const bare = { ...ctx, schema: { types: [] } };
      expect(await errorOf(ledgerSums(bare, q))).toBeInstanceOf(LedgerNotInstalled);
    }
    const bareEntity = await write(w, (c) => newBooksEntity(c, w.t.tenantId, null));
    expect(await issuesOf(ledgerSums(w.ctx, { ...q, legalEntityId: bareEntity }))).toEqual([
      { path: 'legalEntityId', code: 'entity_country_missing' },
    ]);
  });

  it('as the system: no dimension, no unknown entity', async () => {
    const q = { legalEntityId: books.entity, from: null, to: '2026-01-31' };
    const system = (over: Partial<SumsQuery>) =>
      errorOf(w.db.read((tx) => ledgerSumsSystem({ tx, schema: w.ctx.schema }, { ...q, ...over })));
    for (const key of ['costCenterId', 'projectId', 'partnerId', 'taxCode'] as const) {
      expect(String(await system({ [key]: newId() }))).toContain('dimension');
    }
    for (const legalEntityId of [newId(), 'x']) {
      expect(await system({ legalEntityId })).toBeInstanceOf(MoneyEntityNotFound);
      expect(await errorOf(verifyBalances(w.db, legalEntityId))).toBeInstanceOf(
        MoneyEntityNotFound,
      );
    }
  });
});

// ---------- who gets which engine ----------

describe('who asks', () => {
  /** Two sales in March: 100 on a cost centre, project, partner and tax code of its own, and 40. */
  async function sold() {
    const w = await ledgerWorld(tenants);
    const books = await openBooks(w);
    const [bank, sales] = [books.account('1930'), books.account('3001')];
    const [center, project, partner] = [newId(), newId(), newId()];
    const over = {
      ...{ cost_center_id: center, project_id: project, partner_id: partner, tax_code: 'SE25' },
    };
    await write(w, async (c) => {
      await enter(c, w, books.entity, '2026-03-15', pair(bank, sales, 100, over));
      await enter(c, w, books.entity, '2026-03-16', pair(bank, sales, 40));
    });
    const q = { legalEntityId: books.entity, from: '2026-03-01', to: '2026-03-31' };
    const rows = (n: number) => byId([row(bank, n, 0), row(sales, 0, n)]);
    return { w, q, bank, sales, center, project, partner, rows };
  }

  it('a role with a condition gets the records, and the sum of its own lines', async () => {
    const { w, q, center, rows } = await sold();
    const { type, f } = w.types.line;
    const mine = w.as({
      [type.id]: only({ op: 'eq', left: { field: f.cost_center }, right: { value: center } }),
    });
    const all = { engine: 'balances', currency: 'SEK', rows: rows(140) };
    const own = { engine: 'records', currency: 'SEK', rows: rows(100) };
    expect(await ledgerSums(w.ctx, q)).toEqual(all);
    expect(await ledgerSums(mine, q)).toEqual(own);
    // The same call object with another policy and store: nothing of the first answer is kept.
    const call = { ...w.ctx };
    expect(await ledgerSums(call, q)).toEqual(all);
    Object.assign(call, { policy: mine.policy, store: mine.store });
    expect(await ledgerSums(call, q)).toEqual(own);
    Object.assign(call, { policy: w.ctx.policy, store: w.ctx.store });
    expect(await ledgerSums(call, q)).toEqual(all);
    // No read of accounts, and a hidden field the sums do not need, are no full reader's either.
    const account = w.types.account;
    for (const own of [
      { [account.type.id]: { read: { allow: false } } },
      { [account.type.id]: { hidden: [account.f.name] } },
      { [type.id]: { hidden: [f.balance] } },
    ]) {
      expect(await ledgerSums(w.as(own), q)).toEqual({ ...all, engine: 'records' });
    }
  });

  it('a line that is not posted is in no figure, also for a reader who may see it', async () => {
    const { w, q, bank, sales, center, rows } = await sold();
    const { type, f } = w.types.line;
    // The rule does not speak of `posted`, so only the engine keeps the draft out.
    const mine = w.as({
      [type.id]: only({ op: 'eq', left: { field: f.cost_center }, right: { value: center } }),
    });
    const over = { type_id: type.id, cost_center_id: center, posted: false };
    await write(w, (c) =>
      draftEntry(
        c,
        { tenant: w.t.tenantId, entity: q.legalEntityId } as SqlBooks,
        pair(bank, sales, 5_000, over),
        { type_id: w.types.entry.type.id, entry_date: '2026-03-17' },
      ),
    );
    const seen = await mine.store.totals({ typeId: type.id, measures: [{ fn: 'count' }] });
    expect(seen.groups[0]?.values).toEqual([4]);
    expect((await ledgerSums(mine, q)).rows).toEqual(rows(100));
    expect((await ledgerSums(w.ctx, { ...q, costCenterId: center })).rows).toEqual(rows(100));
    for (const to of [q.to, '2026-03-20']) {
      expect((await ledgerSums(w.ctx, { ...q, to })).rows).toEqual(rows(140));
    }
  });

  it('who may read no line gets no figure', async () => {
    const { w, q, bank } = await sold();
    const none = w.as({ [w.types.line.type.id]: { read: { allow: false } } });
    expect(await errorOf(ledgerSums(none, q))).toBeInstanceOf(ForbiddenError);
    expect(await errorOf(ledgerSums(none, { ...q, accountIds: [bank] }))).toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('a hidden field the sums need refuses, whatever is asked', async () => {
    const { w, q, center } = await sold();
    const { type, f } = w.types.line;
    const refusal = { code: 'FORBIDDEN', reason: 'ledger_fields_hidden' };
    const needed = ['account', 'debit', 'credit', 'posted', 'legal_entity', 'entry_date'] as const;
    for (const key of needed) {
      const ctx = w.as({ [type.id]: { hidden: [f[key]] } });
      expect(await errorOf(ledgerSums(ctx, q)), key).toMatchObject(refusal);
      expect(await errorOf(ledgerSums(ctx, { ...q, accountIds: [] })), key).toMatchObject(refusal);
    }
    // A hidden dimension matters only to a query by it: its sums would tell which lines carry it.
    const ctx = w.as({ [type.id]: { hidden: [f.cost_center] } });
    expect(await errorOf(ledgerSums(ctx, { ...q, costCenterId: center }))).toMatchObject(refusal);
    expect((await ledgerSums(ctx, q)).engine).toBe('balances');
  });

  it('a dimension is answered from the records, also for a full reader', async () => {
    const { w, q, center, project, partner, rows } = await sold();
    for (const [key, value] of [
      ['costCenterId', center],
      ['projectId', project],
      ['partnerId', partner],
      ['taxCode', 'SE25'],
    ] as const) {
      expect(await ledgerSums(w.ctx, { ...q, [key]: value }), key).toEqual({
        ...{ engine: 'records', currency: 'SEK', rows: rows(100) },
      });
      const other = key === 'taxCode' ? 'SE12' : newId();
      expect((await ledgerSums(w.ctx, { ...q, [key]: other })).rows, key).toEqual([]);
    }
  });

  it('a sum a number does not hold exactly is refused by both engines', async () => {
    const { w, q, bank, sales } = await sold();
    await write(w, (c) =>
      enter(c, w, q.legalEntityId, '2026-03-20', pair(bank, sales, Number.MAX_SAFE_INTEGER)),
    );
    for (const ctx of [w.ctx, restricted(w)]) {
      expect(await issuesOf(ledgerSums(ctx, q))).toEqual([{ path: 'to', code: 'out_of_range' }]);
    }
  });

  it('a second entity and a second tenant with the same ids are never counted', async () => {
    const { w, q, bank, sales, rows } = await sold();
    const other = await ledgerWorld(tenants);
    const second = await openBooks(w);
    await write(w, (c) => enter(c, w, second.entity, '2026-03-15', pair(bank, sales, 7_000)));
    // The other tenant's entity and accounts carry the ids of the first.
    const theirs = await openBooks(other);
    const moved: [string, string, string, string][] = [
      ['legal_entities', 'id', q.legalEntityId, theirs.entity],
      ['country_pack_entities', 'legal_entity_id', q.legalEntityId, theirs.entity],
      ['rt_ledger_account', 'id', bank, theirs.account('1930')],
      ['rt_ledger_account', 'id', sales, theirs.account('3001')],
    ];
    await write(
      other,
      async (c) => {
        for (const [table, column, mine, id] of moved) {
          await c.query(
            `update tenant.${table} set ${column} = $1::uuid where ${column} = $2::uuid`,
            [mine, id],
          );
        }
      },
      'migrator',
    );
    await write(other, (c) =>
      enter(c, other, q.legalEntityId, '2026-03-15', pair(bank, sales, 90_000)),
    );
    // An open start and a part of the month: balances and lines of both.
    for (const range of [q, { ...q, from: null }, { ...q, to: '2026-03-20' }]) {
      for (const ctx of [w.ctx, restricted(w)]) {
        expect((await ledgerSums(ctx, range)).rows).toEqual(rows(140));
        expect((await ledgerSums(ctx, { ...range, legalEntityId: second.entity })).rows).toEqual(
          rows(7_000),
        );
      }
      for (const ctx of [other.ctx, restricted(other)]) {
        expect((await ledgerSums(ctx, range)).rows).toEqual(rows(90_000));
      }
    }
    // What is wrong in the other tenant is not this one's.
    await write(
      other,
      (c) => c.query('update tenant.ledger_balances set debit = debit + 1'),
      'migrator',
    );
    expect(await verifyBalances(w.db)).toEqual([]);
    expect(await verifyBalances(w.db, q.legalEntityId)).toEqual([]);
    expect(await verifyBalances(other.db)).toHaveLength(2);
  });
});

// ---------- more accounts than one answer holds ----------

describe('1,050 used accounts', () => {
  const COUNT = 1_050;
  let w: LedgerWorld;
  let books: Books;
  let ids: string[];
  const own: TestTenant[] = [];
  const amountOf = (i: number) => i + 1;

  beforeAll(async () => {
    w = await ledgerWorld(own);
    books = await openBooks(w);
    const { type } = w.types.account;
    ids = Array.from({ length: COUNT }, () => newId());
    await write(w, async (c) => {
      await c.query(
        `insert into tenant.rt_ledger_account
           (tenant_id, id, type_id, number, name, kind, report_line, pack_id)
         select $1::uuid, a.id, $2::uuid, 'X' || a.n, 'Account ' || a.n, 'asset', 'bs.assets.cash',
                (select p.pack_id from tenant.country_pack_entities p where p.legal_entity_id = $4::uuid)
           from unnest($3::uuid[]) with ordinality as a(id, n)`,
        [w.t.tenantId, type.id, ids, books.entity],
      );
      // Each account has its own amount; the bank holds the other side.
      for (let from = 0; from < COUNT; from += 525) {
        const part = ids.slice(from, from + 525);
        const sum = part.reduce((n, _, i) => n + amountOf(from + i), 0);
        await enter(c, w, books.entity, '2026-03-15', [
          ...part.map((account, i) => ({ account, debit: amountOf(from + i) })),
          { account: books.account('1930'), credit: sum },
        ]);
      }
    });
  }, 180_000);
  afterAll(async () => {
    for (const t of own) await purgeTenant(t.tenantId);
  }, 120_000);

  const q = (over: Partial<SumsQuery> = {}): SumsQuery => ({
    ...{ legalEntityId: books.entity, from: '2026-03-01', to: '2026-03-20', ...over },
  });
  const allOf = (accountIds: readonly string[]) =>
    accountIds.map((id) => row(id, amountOf(ids.indexOf(id)), 0));

  it('a restricted reader gets every account and the right total, from fresh reads only', async () => {
    const options: (TotalsOptions | undefined)[] = [];
    const ctx = watched(restricted(w), (_, o) => void options.push(o));
    const sum = (COUNT * (COUNT + 1)) / 2;
    const answer = await ledgerSums(ctx, q());
    expect(answer.engine).toBe('records');
    expect(answer.rows).toEqual(byId([...allOf(ids), row(books.account('1930'), 0, sum)]));
    expect(total(answer.rows)).toEqual({ debit: sum, credit: sum });
    // The first try, six blocks at least (the chart of the pack is among them), and the total.
    expect(options.length).toBeGreaterThanOrEqual(8);
    expect(options.every((o) => o?.fresh === true)).toBe(true);
    expect((await ledgerSums(w.ctx, q())).rows).toEqual(answer.rows);

    // The same, asked by name: more than one answer holds, and a few.
    const named = { ...q(), accountIds: ids };
    expect((await ledgerSums(ctx, named)).rows).toEqual(byId(allOf(ids)));
    const few = ids.slice(100, 350);
    expect((await ledgerSums(ctx, { ...q(), accountIds: few })).rows).toEqual(byId(allOf(few)));
    expect(options.every((o) => o?.fresh === true)).toBe(true);
  });

  it('a restricted reader gets the sums of their own lines, not of the accounts the system read', async () => {
    const { type, f } = w.types.line;
    const hidden = ids.slice(0, 10);
    const ctx = w.as({
      [type.id]: only({
        op: 'not',
        arg: {
          ...{ op: 'in', left: { field: f.account }, right: hidden.map((value) => ({ value })) },
        },
      }),
    });
    const { rows } = await ledgerSums(ctx, q());
    expect(rows).toHaveLength(COUNT - 10 + 1);
    expect(rows.some((r) => hidden.includes(r.accountId))).toBe(false);
  });

  it('a posting between two blocks never shows in half', async () => {
    // It touches the account of the first block and one of the last, in either order of the blocks.
    const [first, last] = [ids[0] as string, ids[COUNT - 1] as string];
    // On a day no other case of this block asks for.
    const range = { to: '2026-04-20' };
    const post = (amount: number) =>
      write(w, (c) => enter(c, w, books.entity, '2026-04-10', pair(first, last, amount)));
    for (const accountIds of [undefined, ids]) {
      const before = await ledgerSums(w.ctx, q({ ...range, ...(accountIds && { accountIds }) }));
      let calls = 0;
      const ctx = watched(restricted(w), async () => {
        calls += 1;
        // After the first try and the first block.
        if (calls === 3) await post(1_000);
      });
      const { rows } = await ledgerSums(ctx, q({ ...range, ...(accountIds && { accountIds }) }));
      const added = before.rows.map((r) => ({
        accountId: r.accountId,
        debit: r.debit + (r.accountId === first ? 1_000 : 0),
        credit: r.credit + (r.accountId === last ? 1_000 : 0),
      }));
      expect(rows).toEqual(added);
      expect(calls).toBeGreaterThan(9);
    }

    // One posting in every reading: refused after the third time it read again, with no figure.
    let totals = 0;
    const ctx = watched(restricted(w), async (query) => {
      if (query.exactCount !== true) return;
      totals += 1;
      await post(1);
    });
    const e = await errorOf(ledgerSums(ctx, q(range)));
    expect(e).toBeInstanceOf(LedgerBusy);
    expect(e).toMatchObject({ code: 'CONFLICT', reason: 'ledger_busy' });
    expect(totals).toBe(4);
    const { rows } = await ledgerSums(restricted(w), q(range));
    expect(rows).toEqual((await ledgerSums(w.ctx, q(range))).rows);
  }, 120_000);
});

// ---------- the balances against the lines ----------

describe('verifyBalances', () => {
  it('is empty, and names exactly the row somebody changed', async () => {
    const w = await ledgerWorld(tenants);
    const books = await openBooks(w);
    const [bank, sales] = [books.account('1930'), books.account('3001')];
    await write(w, async (c) => {
      for (const day of ['2026-01-31', '2026-02-01', '2026-02-28']) {
        await enter(c, w, books.entity, day, pair(bank, sales, 250));
      }
    });
    expect(await verifyBalances(w.db)).toEqual([]);
    expect(await verifyBalances(w.db, books.entity)).toEqual([]);
    await write(
      w,
      (c) =>
        c.query(
          `update tenant.ledger_balances set credit = credit - 1
            where account_id = $1::uuid and month = '2026-02-01'`,
          [sales],
        ),
      'migrator',
    );
    const changed = [
      {
        ...{ legalEntityId: books.entity, accountId: sales, month: '2026-02-01' },
        ...{ stored: [0, 499], lines: [0, 500] },
      },
    ];
    expect(await verifyBalances(w.db)).toEqual(changed);
    expect(await verifyBalances(w.db, books.entity)).toEqual(changed);
    // Another entity of the tenant has no part in it; a balance without lines is a difference.
    const second = await openBooks(w);
    expect(await verifyBalances(w.db, second.entity)).toEqual([]);
    await write(
      w,
      (c) =>
        put(c, 'ledger_balances', {
          ...{ tenant_id: w.t.tenantId, legal_entity_id: second.entity, account_id: bank },
          ...{ month: '2026-05-01', debit: 5, lines: 1 },
        }),
      'migrator',
    );
    expect(await verifyBalances(w.db, second.entity)).toEqual([
      {
        ...{ legalEntityId: second.entity, accountId: bank, month: '2026-05-01' },
        ...{ stored: [5, 0], lines: [0, 0] },
      },
    ]);
  });
});

describe('while postings commit', () => {
  it('every answer is one picture: no difference, no half of an entry', async () => {
    const w = await ledgerWorld(tenants);
    const books = await openBooks(w);
    // Two entries in each change: 100 in a month the balances answer, and 100 on an edge day, on other
    // accounts. So in any one picture both pairs stand at the same amount.
    const [a, b] = [books.account('1930'), books.account('3001')];
    const [c, d] = [books.account('1510'), books.account('2440')];
    const q = { legalEntityId: books.entity, from: '2026-02-01', to: '2026-03-15' };
    let reading = true;
    let posted = 0;
    const poster = async () => {
      while (reading) {
        await write(w, async (tx) => {
          await enter(tx, w, books.entity, '2026-02-10', pair(a, b, 100));
          await enter(tx, w, books.entity, '2026-03-10', pair(c, d, 100));
        });
        posted += 1;
      }
    };
    const seen = new Set<number>();
    const reader = restricted(w);
    const sums = async () => {
      for (let i = 0; i < 100; i += 1) {
        for (const ctx of [w.ctx, reader]) {
          const { rows } = await ledgerSums(ctx, q);
          const amount = rows[0] ? Math.max(rows[0].debit, rows[0].credit) : 0;
          expect(rows).toEqual(
            amount === 0
              ? []
              : byId([row(a, amount, 0), row(b, 0, amount), row(c, amount, 0), row(d, 0, amount)]),
          );
          seen.add(amount);
        }
      }
    };
    const verifies = async () => {
      for (let i = 0; i < 100; i += 1) expect(await verifyBalances(w.db)).toEqual([]);
    };
    const posting = poster();
    try {
      await Promise.all([sums(), verifies()]);
    } finally {
      reading = false;
      await posting;
    }
    // The readers and the poster did run beside each other.
    expect(posted).toBeGreaterThan(10);
    expect(seen.size).toBeGreaterThan(5);
    expect(total((await ledgerSums(w.ctx, q)).rows)).toEqual({
      debit: posted * 200,
      credit: posted * 200,
    });
  }, 120_000);
});
