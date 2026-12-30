// K1, part 18 (docs/design/part-18.md section 5, cases 1 to 5; step T18LS15): the books of another
// tenant. A attacks, B is the victim, and what of B changed is read from every table. Case 1: the
// five tables have row factories and are in the catalog with row security, so isolation/tables.test.ts
// covers them. Case 2: the guards and triggers of the database, by plain SQL as the client role in A.
// Case 3: the six procedures in A with every id of B answer as for an id of nothing, byte for byte.
// Case 4: the figures of A, by both engines, and `verifyBalances`. Case 5: the numbers.
//
// Cases 2, 4 and 5 have two light tenants on the CRM template, so the ids of the types and fields are
// equal as in any two tenants. Beyond that B's chart gets the ids of A's accounts, and each case its
// own legal entity under one id in both: a key is `(tenant_id, id)`, so only the tenant tells the two
// books apart. Amounts of B are far from those of A, so one that reached A shows. Every case makes its
// own entity and entries; the cases pass in any order.
import './faults.ts';
import type { SqlRunner, TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import type { SumRow } from '@erp/ledger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  documentWrite,
  must,
  OK,
  outcome,
  put,
  putOutcome,
} from '../../../db/test/documents/support.ts';
import {
  draftEntry,
  mustPost,
  newAccount,
  postEntry,
  type Books as SqlBooks,
} from '../../../db/test/ledger/support.ts';
import {
  ledgerSums,
  ledgerSumsSystem,
  type SumsQuery,
  verifyBalances,
} from '../../src/ledger/balances.ts';
import type { LedgerCallContext } from '../../src/ledger/context.ts';
import { checkEntryFor } from '../../src/ledger/post.ts';
import { reverseEntry } from '../../src/ledger/reverse.ts';
import { testApp } from '../../src/testing.ts';
import {
  type Books,
  byKey,
  type DraftLine,
  draft,
  issue,
  issuesOf,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  sql,
} from '../ledger/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { tenantRows } from './registry.ts';
import { changed, fingerprint, type Tenant } from './world.ts';

/** Everything a tenant holds, as text per table. */
const holdings = (tenantId: string, ownerId: string = newId()) =>
  fingerprint({ ids: { tenantId, ownerId } } as Tenant);

/** What a promise comes to: its value, or everything a caller sees of the error. */
const outcomeOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    (value) => ({ value }),
    (e: Error & { code?: unknown; issues?: unknown; reason?: unknown }) => ({
      ...{ error: e.name, message: e.message, code: e.code, issues: e.issues, reason: e.reason },
    }),
  );

describe('part 18: the tables of the ledger', () => {
  const TABLES = [
    'ledger_balances',
    'ledger_settings',
    'rt_ledger_account',
    'rt_ledger_entry',
    'rt_ledger_line',
  ];

  it('part 18 case 1: the five tables have row factories and are in the catalog, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of TABLES) {
      expect(tenantRows[table]?.(tenantId).row.tenant_id, `the row factory of ${table}`).toBe(
        tenantId,
      );
    }
    // The suite makes its cases of the tables the catalog lists: `tenant table <name>: …`.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [TABLES],
      ),
    );
    expect(catalog).toEqual(TABLES.map((name) => ({ name, rls: true, forced: true })));
  });
});

// ---------- two tenants with equal ids ----------

describe('part 18: the books of another tenant under the same ids', () => {
  const tenants: TestTenant[] = [];
  let a: LedgerWorld;
  let b: LedgerWorld;

  beforeAll(async () => {
    a = await ledgerWorld(tenants);
    b = await ledgerWorld(tenants);
    // Before any case posts: a used account keeps its id, so B's chart gets the ids of A's here.
    await sameBooks();
  }, 120_000);
  afterAll(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  }, 120_000);

  const holdingsOf = (w: LedgerWorld) => holdings(w.t.tenantId);
  /** Plain SQL in a tenant, committed; as the client role unless said otherwise. */
  const write = <T>(
    w: LedgerWorld,
    fn: (c: SqlRunner) => Promise<T>,
    role: 'client' | 'migrator' = 'client',
  ): Promise<T> => inTenant(role, w.t.target, w.t.tenantId, fn, true);

  /**
   * A new legal entity that keeps books in A and in B under one id, on accounts whose ids are equal
   * too: what B made gets the ids of A.
   */
  async function sameBooks(): Promise<Books> {
    const [mine, theirs] = [await openBooks(a), await openBooks(b)];
    // The accounts of the pack's chart: B may have one of its own beside them.
    const accounts = await sql<{ number: string }>(
      a,
      'select number from tenant.rt_ledger_account where deleted_at is null',
    );
    const moved = accounts
      .map(({ number }) => [theirs.account(number), mine.account(number)] as const)
      .filter(([from, to]) => from !== to);
    await write(
      b,
      async (c) => {
        for (const [table, column] of [
          ['legal_entities', 'id'],
          ['country_pack_entities', 'legal_entity_id'],
          ['ledger_settings', 'legal_entity_id'],
        ]) {
          await must(
            c,
            `update tenant.${table} set ${column} = $1::uuid where ${column} = $2::uuid`,
            [mine.entity, theirs.entity],
          );
        }
        for (const [from, to] of moved) {
          await must(c, 'update tenant.rt_ledger_account set id = $1::uuid where id = $2::uuid', [
            to,
            from,
          ]);
          await c.query(
            `update tenant.ledger_settings
                set accounts = replace(accounts::text, $1::text, $2::text)::jsonb`,
            [from, to],
          );
        }
      },
      'migrator',
    );
    return mine;
  }

  /** `amount` from the account `debit` to the account `credit`, by number. */
  const pair = (
    books: Books,
    amount: number,
    [debit, credit] = ['1930', '3001'] as [string, string],
    over: DraftLine = {},
  ): DraftLine[] => [
    { account: books.account(debit), debit: money(amount), ...over },
    { account: books.account(credit), credit: money(amount), ...over },
  ];
  /** Posts `lines` on `day` in `w`, through the product; the id of the entry. */
  const enter = async (w: LedgerWorld, books: Books, day: string, lines: DraftLine[]) => {
    const { id } = await draft(w, books, lines, { entry_date: day });
    await post(w.ctx, id);
    return id;
  };
  /** The balances of `entity` that `w` holds, by month and account number (two may have equal sums). */
  const balancesOf = (w: LedgerWorld, entity: string) =>
    sql(
      w,
      `select b.account_id::text as account, b.month::text as month, b.debit::int as debit,
              b.credit::int as credit, b.lines
         from tenant.ledger_balances b
         left join tenant.rt_ledger_account a on a.tenant_id = b.tenant_id and a.id = b.account_id
        where b.legal_entity_id = $1::uuid
        order by b.month, a.number, b.account_id`,
      [entity],
    );
  const balance = (account: string, month: string, debit: number, credit: number, lines = 1) => ({
    ...{ account, month: `${month}-01`, debit, credit, lines },
  });
  /** The books of `w` as the SQL helpers take them. */
  const sqlBooks = (w: LedgerWorld, books: Books): SqlBooks => ({
    ...{ tenant: w.t.tenantId, entity: books.entity },
    ...{ bank: books.account('1930'), sales: books.account('3001'), vat: books.account('2611') },
  });

  describe('the guards and the triggers, as the client role in A', () => {
    it("part 18 case 2: a line that names B's entry is DOCUMENT_PARENT, as one that names nothing", async () => {
      const books = await sameBooks();
      const own = await draft(a, books);
      const open = await draft(b, books);
      const ofB = [open.id, await enter(b, books, '2026-03-15', pair(books, 900))];
      const before = await holdingsOf(b);
      const got = await inTenant('client', a.t.target, a.t.tenantId, async (c) => {
        const rowFor = (entry: string) =>
          ({
            ...tenantRows.rt_ledger_line?.(a.t.tenantId).row,
            ...{ id: newId(), entry_id: entry, account_id: books.account('1930') },
          }) as never;
        const answers: Record<'inserts' | 'moves' | 'asSystem', string[]> = {
          ...{ inserts: [], moves: [], asSystem: [] },
        };
        const move = `update tenant.rt_ledger_line set entry_id = $2::uuid where id = $1::uuid`;
        for (const entry of [...ofB, newId()]) {
          answers.inserts.push(await putOutcome(c, 'rt_ledger_line', rowFor(entry)));
          answers.moves.push(await outcome(c, move, [own.lineIds[0], entry]));
          // The setting of the system's own writes opens no other tenant either.
          await documentWrite(c, true);
          answers.asSystem.push(await putOutcome(c, 'rt_ledger_line', rowFor(entry)));
          await documentWrite(c, false);
        }
        // The control: the same row and the same move with an entry of A.
        await put(c, 'rt_ledger_line', rowFor(own.id));
        await must(c, move, [own.lineIds[0], own.id]);
        return answers;
      });
      const refused = Array(3).fill('DOCUMENT_PARENT');
      expect(got).toEqual({ inserts: refused, moves: refused, asSystem: refused });
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);

      // The same through the record store of a person who may do everything.
      const { type, f } = a.types.line;
      const line = (entry: string) =>
        a.ctx.store.create(type.id, {
          values: byKey(a.types.line, { entry, account: books.account('1930') }),
        });
      for (const entry of [...ofB, newId()]) {
        expect(await issuesOf(line(entry))).toEqual(issue(f.entry, 'document_parent'));
      }
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });

    it("part 18 case 2: posting an entry whose line names B's account is LEDGER_ACCOUNT, as an account of nothing", async () => {
      const books = await sameBooks();
      // An account only B has, of the pack of A's entity.
      const ofB = await write(b, (c) => newAccount(c, b.t.tenantId));
      const before = await holdingsOf(b);
      const own = sqlBooks(a, books);
      const got = await inTenant('client', a.t.target, a.t.tenantId, async (c) => {
        const answers: string[] = [];
        for (const account of [ofB, newId(), own.sales]) {
          const lines = [
            { account: own.bank, debit: 100 },
            { account, credit: 100 },
          ];
          answers.push(await postEntry(c, await draftEntry(c, own, lines)));
        }
        return answers;
      });
      expect(got).toEqual(['LEDGER_ACCOUNT', 'LEDGER_ACCOUNT', OK]);

      // The posting of the product refuses it first, at the line, and says no more of it.
      const answers: unknown[] = [];
      for (const account of [ofB, newId()]) {
        const [first, second] = pair(books, 100) as [DraftLine, DraftLine];
        const { id } = await draft(a, books, [first, { ...second, account }]);
        const checked = await checkEntryFor(a.ctx, id);
        answers.push([checked, await issuesOf(post(a.ctx, id))]);
        expect(JSON.stringify(answers)).not.toContain(account);
        expect(JSON.stringify(answers)).toContain('unknown_account');
      }
      expect(answers[0]).toEqual(answers[1]);
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });

    it("part 18 case 2: the balances of a posting are A's rows, under an entity and accounts both tenants have", async () => {
      const books = await sameBooks();
      const [bank, sales] = [books.account('1930'), books.account('3001')];
      await enter(b, books, '2026-03-02', pair(books, 700_000));
      const before = await holdingsOf(b);
      expect(await balancesOf(a, books.entity)).toEqual([]);

      const own = sqlBooks(a, books);
      const sale = (amount: number) => [
        { account: own.bank, debit: amount },
        { account: own.sales, credit: amount },
      ];
      // By plain SQL: the row is new, then added to; then a posting of the product.
      for (const amount of [100, 40]) {
        await write(a, async (c) => mustPost(c, await draftEntry(c, own, sale(amount))));
      }
      await enter(a, books, '2026-03-31', pair(books, 5));
      expect(await balancesOf(a, books.entity)).toEqual([
        balance(bank, '2026-03', 145, 0, 3),
        balance(sales, '2026-03', 0, 145, 3),
      ]);
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      expect(await balancesOf(b, books.entity)).toEqual([
        balance(bank, '2026-03', 700_000, 0),
        balance(sales, '2026-03', 0, 700_000),
      ]);
    });

    it("part 18 case 2: a used account of B is free in A under the same id, and A's used one in B", async () => {
      const books = await sameBooks();
      // Two accounts of the chart no other case posts to: one used in B alone, one in A alone.
      const [inB, inA] = [books.account('5010'), books.account('4010')];
      await enter(b, books, '2026-03-02', pair(books, 900, ['5010', '1930']));
      await enter(a, books, '2026-03-02', pair(books, 9, ['4010', '1930']));
      const attempts = (w: LedgerWorld, id: string) =>
        inTenant('client', w.t.target, w.t.tenantId, async (c) => {
          const got: string[] = [];
          for (const what of [
            `number = 'K1-18'`,
            `kind = 'income', report_line = 'pl.revenue'`,
            'deleted_at = now()',
          ]) {
            const text = `update tenant.rt_ledger_account set ${what} where id = $1::uuid`;
            got.push(await outcome(c, text, [id]));
          }
          return got;
        });
      const [free, used] = [Array(3).fill(OK), Array(3).fill('ACCOUNT_IN_USE')];
      expect(await attempts(a, inB)).toEqual(free);
      expect(await attempts(b, inB)).toEqual(used);
      expect(await attempts(a, inA)).toEqual(used);
      expect(await attempts(b, inA)).toEqual(free);

      // Through the record store: the removal in A leaves B's account of the same id.
      const { type } = a.types.account;
      const before = await holdingsOf(b);
      const { version: expectedVersion } = (await a.ctx.store.get(type.id, inB)) ?? { version: 0 };
      await a.ctx.store.remove(type.id, inB, { expectedVersion });
      expect(await a.ctx.store.get(type.id, inB)).toBeNull();
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      // The chart is whole again for the other cases.
      await write(
        a,
        (c) =>
          must(c, 'update tenant.rt_ledger_account set deleted_at = null where id = $1::uuid', [
            inB,
          ]),
        'migrator',
      );
    });
  });

  it("part 18 case 3: under an entry id both tenants have, A checks, posts and reverses its own; B's commands are not A's", async () => {
    const books = await sameBooks();
    const id = newId();
    /** A draft under this id in `w`, made through the record store. */
    const make = async (w: LedgerWorld, amount: number) => {
      const { entry, line } = w.types;
      const header = { legal_entity: books.entity, entry_date: '2026-03-15', description: 'Twin' };
      await w.ctx.store.create(entry.type.id, { id, values: byKey(entry, header) });
      for (const [i, values] of pair(books, amount).entries()) {
        await w.ctx.store.create(line.type.id, {
          values: byKey(line, { entry: id, position: i + 1, ...values }),
        });
      }
    };
    await make(a, 25);
    await make(b, 88_000);
    const before = await holdingsOf(b);
    const sums = (amount: number) => ({
      ...{ debit: amount, credit: amount, difference: 0, currency: 'SEK', issues: [] },
    });
    expect(await checkEntryFor(a.ctx, id)).toEqual(sums(25));
    const [posting, reversal] = [newId(), newId()];
    await post(a.ctx, id, posting);
    const undone = await reverseEntry(a.ctx, { id, commandId: reversal });
    expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    expect(await checkEntryFor(b.ctx, id)).toEqual(sums(88_000));

    // The command ids A has used are new ones in B: they post and reverse B's entry.
    const beforeA = await holdingsOf(a);
    const { f } = b.types.entry;
    expect((await post(b.ctx, id, posting)).values[f.status]).toBe('posted');
    const theirs = await reverseEntry(b.ctx, { id, commandId: reversal });
    expect(theirs.id).not.toBe(undone.id);
    expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
    expect(await balancesOf(a, books.entity)).toEqual([
      balance(books.account('1930'), '2026-03', 25, 25, 2),
      balance(books.account('3001'), '2026-03', 25, 25, 2),
    ]);
  });

  describe('the figures', () => {
    /** Someone with a condition on lines that every posted one passes: never the balances. */
    const restricted = (w: LedgerWorld): LedgerCallContext =>
      w.as({
        [w.types.line.type.id]: {
          read: {
            allow: true,
            when: {
              v: 1,
              root: {
                op: 'eq',
                left: { field: w.types.line.f.posted },
                right: { value: true },
              },
            },
          },
        },
      });
    const byAccount = (rows: SumRow[]) =>
      Object.fromEntries(rows.map(({ accountId, debit, credit }) => [accountId, [debit, credit]]));

    it("part 18 case 4: ledgerSums in A never counts B's rows, by either engine, under equal entity and account ids", async () => {
      const books = await sameBooks();
      const [bank, sales, rent] = ['1930', '3001', '5010'].map((n) => books.account(n)) as [
        string,
        string,
        string,
      ];
      // One cost centre in both tenants, one in B alone.
      const [center, onlyB] = [newId(), newId()];
      for (const [w, id] of [
        [a, center],
        [b, center],
        [b, onlyB],
      ] as const) {
        const { type, f } = w.types.costCenter as NonNullable<LedgerWorld['types']['costCenter']>;
        await w.ctx.store.create(type.id, {
          id,
          values: { [f.name as string]: 'Shop', [f.code as string]: newId() },
        });
      }
      await enter(a, books, '2026-01-15', pair(books, 100));
      await enter(a, books, '2026-02-10', pair(books, 20, undefined, { cost_center: center }));
      await enter(a, books, '2026-02-20', pair(books, 3));
      // B has more, on the same days, and on an account and in a month A has nothing.
      for (const day of ['2025-12-31', '2026-01-15', '2026-02-10', '2026-02-20']) {
        await enter(b, books, day, pair(books, 700_000, undefined, { cost_center: center }));
        await enter(b, books, day, pair(books, 50_000, ['5010', '1930'], { cost_center: onlyB }));
      }
      // Another legal entity of A has its own books on the same accounts and days.
      const sister = await openBooks(a);
      expect(sister.account('1930')).toBe(bank);
      for (const day of ['2025-12-31', '2026-01-15', '2026-02-10', '2026-02-20']) {
        await enter(a, sister, day, pair(sister, 9_000, undefined, { cost_center: center }));
      }
      const before = await holdingsOf(b);

      const q = { legalEntityId: books.entity, from: '2026-01-01', to: '2026-02-28' };
      const cases: [string, SumsQuery, number][] = [
        ['whole months', q, 123],
        ['since the beginning', { ...q, from: null }, 123],
        ['days of a month', { ...q, from: '2026-02-05', to: '2026-02-15' }, 20],
        ['a month and days', { ...q, to: '2026-02-19' }, 120],
        ['a month only B has', { ...q, from: '2025-12-01', to: '2025-12-31' }, 0],
        ['the accounts of both', { ...q, accountIds: [bank, sales, rent] }, 123],
        ['an account only B used', { ...q, accountIds: [rent] }, 0],
        ['a cost centre of both', { ...q, costCenterId: center }, 20],
        ['a cost centre of B', { ...q, costCenterId: onlyB }, 0],
      ];
      for (const [name, query, amount] of cases) {
        const expected = amount === 0 ? {} : { [bank]: [amount, 0], [sales]: [0, amount] };
        const dimension = query.costCenterId !== undefined;
        const full = await ledgerSums(a.ctx, query);
        expect([full.engine, byAccount(full.rows)], name).toEqual([
          ...[dimension ? 'records' : 'balances', expected],
        ]);
        const part = await ledgerSums(restricted(a), query);
        expect([part.engine, byAccount(part.rows)], name).toEqual(['records', expected]);
        if (!dimension) {
          const rows = await a.db.read((tx) =>
            ledgerSumsSystem({ tx, schema: a.ctx.schema }, query),
          );
          expect(byAccount(rows), `${name}, as the system`).toEqual(expected);
        }
      }
      // The control: the same query in B has B's figures alone, by both engines.
      for (const ctx of [b.ctx, restricted(b)]) {
        expect(byAccount((await ledgerSums(ctx, q)).rows)).toEqual({
          ...{ [bank]: [2_100_000, 150_000], [sales]: [0, 2_100_000], [rent]: [150_000, 0] },
        });
      }
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });

    it("part 18 case 4: B's legal entity is one that is not there, for the figures and for verifyBalances", async () => {
      const theirs = await openBooks(b);
      await enter(b, theirs, '2026-03-02', pair(theirs, 700_000));
      const q = (legalEntityId: string) => ({ legalEntityId, from: null, to: '2026-12-31' });
      const ways: Record<string, (id: string) => Promise<unknown>> = {
        balances: (id) => ledgerSums(a.ctx, q(id)),
        records: (id) => ledgerSums(restricted(a), q(id)),
        system: (id) => a.db.read((tx) => ledgerSumsSystem({ tx, schema: a.ctx.schema }, q(id))),
        verify: (id) => verifyBalances(a.db, id),
      };
      for (const [name, ask] of Object.entries(ways)) {
        const got = await outcomeOf(ask(theirs.entity));
        expect(got, name).toMatchObject({ code: 'NOT_FOUND' });
        expect(got, name).toEqual(await outcomeOf(ask(newId())));
        expect(JSON.stringify(got), name).not.toContain(theirs.entity);
      }
    });

    it("part 18 case 4: verifyBalances in A reads A's lines and balances only", async () => {
      const books = await sameBooks();
      const bank = books.account('1930');
      await enter(a, books, '2026-04-10', pair(books, 30));
      await enter(b, books, '2026-04-10', pair(books, 700_000));
      await enter(b, books, '2026-05-10', pair(books, 700_000));
      const asked = (w: LedgerWorld) =>
        Promise.all([verifyBalances(w.db), verifyBalances(w.db, books.entity)]);
      expect(await asked(a)).toEqual([[], []]);
      expect(await asked(b)).toEqual([[], []]);

      const add = (w: LedgerWorld, amount: number) =>
        write(
          w,
          (c) =>
            must(
              c,
              `update tenant.ledger_balances set debit = debit + $2
                where legal_entity_id = $1::uuid and account_id = $3::uuid and month = '2026-04-01'`,
              [books.entity, amount, bank],
            ),
          'migrator',
        );
      const difference = (amount: number, lines: number) => ({
        ...{ legalEntityId: books.entity, accountId: bank, month: '2026-04-01' },
        ...{ stored: [amount, 0], lines: [lines, 0] },
      });
      // What is wrong in B is not A's to see, and the other way round.
      await add(b, 1);
      const wrong = [difference(700_001, 700_000)];
      expect(await asked(a)).toEqual([[], []]);
      expect(await asked(b)).toEqual([wrong, wrong]);
      await add(b, -1);
      await add(a, 4);
      const mine = [difference(34, 30)];
      expect(await asked(a)).toEqual([mine, mine]);
      expect(await asked(b)).toEqual([[], []]);
      await add(a, -4);
    });
  });

  describe('the numbers', () => {
    const numberOf = async (w: LedgerWorld, id: string) =>
      (await w.ctx.store.get(w.types.entry.type.id, id))?.values[w.types.entry.f.number];
    const counters = (w: LedgerWorld, entity: string) =>
      sql(
        w,
        `select to_jsonb(s) as row from tenant.record_counter_scopes s
          where s.scope like '%' || $1::text || '%' order by s.scope`,
        [entity],
      );
    const JE = (year: number, seq: number) => `JE-${year}-${String(seq).padStart(6, '0')}`;

    it("part 18 case 5: postings and reversals in A do not move B's numbers, with one pattern, field and entity id", async () => {
      const books = await sameBooks();
      expect(a.types.entry.f.number).toBe(b.types.entry.f.number);
      const ofB: unknown[] = [];
      for (const day of ['2026-01-10', '2026-02-10', '2026-03-10', '2025-06-01']) {
        ofB.push(await numberOf(b, await enter(b, books, day, pair(books, 700))));
      }
      expect(ofB).toEqual([JE(2026, 1), JE(2026, 2), JE(2026, 3), JE(2025, 1)]);
      const [before, theirs] = [await holdingsOf(b), await counters(b, books.entity)];
      expect(theirs).toHaveLength(2);

      // A starts at one, whatever B has.
      const first = await enter(a, books, '2026-01-10', pair(books, 7));
      const second = await enter(a, books, '2026-01-11', pair(books, 7));
      const undone = await reverseEntry(a.ctx, { id: first, commandId: newId() });
      expect([await numberOf(a, first), await numberOf(a, second), undone.number]).toEqual([
        ...[JE(2026, 1), JE(2026, 2), JE(2026, 3)],
      ]);
      const other = await enter(a, books, '2024-01-10', pair(books, 7));
      expect(await numberOf(a, other)).toBe(JE(2024, 1));
      // A posting that is refused takes no number of anybody.
      const [line] = pair(books, 7) as [DraftLine];
      const lonely = await draft(a, books, [line]);
      expect(await issuesOf(post(a.ctx, lonely.id))).not.toEqual([]);

      expect(await counters(b, books.entity)).toEqual(theirs);
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      const next = await enter(b, books, '2026-04-10', pair(books, 700));
      expect(await numberOf(b, next)).toBe(JE(2026, 4));
      const own = await enter(a, books, '2026-04-10', pair(books, 7));
      expect(await numberOf(a, own)).toBe(JE(2026, 4));
    });

    it('part 18 case 5: postings of both tenants at once give each its own unbroken series', async () => {
      const books = await sameBooks();
      const posted = await Promise.all(
        [a, b].map(async (w) => {
          const ids: string[] = [];
          for (let i = 0; i < 4; i += 1) ids.push((await draft(w, books)).id);
          return { w, ids };
        }),
      );
      await Promise.all(posted.flatMap(({ w, ids }) => ids.map((id) => post(w.ctx, id))));
      for (const { w, ids } of posted) {
        const numbers: unknown[] = [];
        for (const id of ids) numbers.push(await numberOf(w, id));
        expect(numbers.sort()).toEqual([1, 2, 3, 4].map((n) => JE(2026, n)));
      }
    });
  });
});

// ---------- the procedures ----------

describe("part 18: the procedures of the ledger with another tenant's ids", () => {
  const app = testApp();
  const typeId = (key: string) => objectOf('record_type', key).id;

  interface Side {
    ws: Workspace;
    entity: string;
    bank: string;
    sales: string;
    draft: string;
    posted: string;
    reversed: string;
    reversal: string;
  }
  let a: Side;
  let b: Side;

  /** The status and the bytes of the answer to the admin of `ws`. */
  async function raw(ws: Workspace, path: string, input: unknown) {
    const origin = `https://${ws.host}`;
    const res = await app.fetch(
      new Request(`${origin}/api/rpc/${path.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          ...{ origin, 'content-type': 'application/json' },
          cookie: ws.members.admin.session.cookie,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
  }
  async function ok<T>(ws: Workspace, path: string, input: unknown): Promise<T> {
    const { status, body } = await raw(ws, path, input);
    expect(status, `${path} ${body}`).toBe(200);
    return (JSON.parse(body) as { json: T }).json;
  }
  const create = async (ws: Workspace, type: string, values: Record<string, unknown>) => {
    const of = typeId(type);
    const byId = Object.entries(values).map(([k, v]) => [objectOf('field', k, of).id, v]);
    const sent = { typeId: of, values: Object.fromEntries(byId) };
    return (await ok<{ id: string }>(ws, 'records.create', sent)).id;
  };
  type Own = Pick<Side, 'ws' | 'entity' | 'bank' | 'sales'>;
  const newDraft = async ({ ws, entity, bank, sales }: Own): Promise<string> => {
    const entry = await create(ws, 'ledger_entry', {
      ...{ legal_entity: entity, entry_date: '2026-03-15', description: 'Rent' },
    });
    const amount = money(12_500);
    await create(ws, 'ledger_line', { entry, position: 1, account: bank, debit: amount });
    await create(ws, 'ledger_line', { entry, position: 2, account: sales, credit: amount });
    return entry;
  };
  const postInput = (id: string) => ({ id, expectedVersion: 1, commandId: newId() });
  const newPosted = async (own: Own): Promise<string> => {
    const id = await newDraft(own);
    await ok(own.ws, 'ledger.entries.post', postInput(id));
    return id;
  };

  async function side(): Promise<Side> {
    const ws = await crmWorkspace();
    const keys = ['ledger.core', 'money.entities', 'money.packs'];
    await overrideFeatures(ws.tenantId, Object.fromEntries(keys.map((key) => [key, true])));
    const { id: entity } = await ok<{ id: string }>(ws, 'money.entities.create', {
      ...{ code: 'BOOKS', name: 'Books', baseCurrency: 'SEK', country: 'SE' },
    });
    await ok(ws, 'money.packs.apply', { legalEntityId: entity });
    const { accounts } = await ok<{ accounts: Record<string, string> }>(ws, 'ledger.settings.get', {
      legalEntityId: entity,
    });
    const own = { ws, entity, bank: String(accounts.bank), sales: String(accounts.sales_goods) };
    const reversed = await newPosted(own);
    const { id: reversal } = await ok<{ id: string }>(ws, 'ledger.entries.reverse', {
      ...{ id: reversed, commandId: newId() },
    });
    return {
      ...own,
      ...{ draft: await newDraft(own), posted: await newPosted(own), reversed, reversal },
    };
  }
  beforeAll(async () => {
    a = await side();
    b = await side();
  }, 180_000);
  afterAll(async () => {
    for (const s of [a, b]) if (s) await purgeTenant(s.ws.tenantId);
  }, 120_000);

  const holdingsOf = ({ ws }: Side) => holdings(ws.tenantId, ws.members.admin.userId);
  const commandId = newId();
  /** A command id of its own for a control that writes. */
  const fresh = (path: string) =>
    path.endsWith('.check') || path.includes('.settings.') ? {} : { commandId: newId() };

  /** Each procedure: which of B's ids it is given, the input around one, and an own one of A. */
  type Entry = 'draft' | 'posted' | 'reversed' | 'reversal';
  const ENTRIES: Entry[] = ['draft', 'posted', 'reversed', 'reversal'];
  const PROCEDURES: [
    path: string,
    ids: (keyof Side)[],
    input: (id: string) => object,
    own: () => Promise<string>,
  ][] = [
    ['ledger.entries.check', ENTRIES, (id) => ({ id }), async () => a.draft],
    [
      'ledger.entries.post',
      ENTRIES,
      (id) => ({ id, expectedVersion: 1, commandId }),
      () => newDraft(a),
    ],
    [
      'ledger.entries.reverse',
      ENTRIES,
      (id) => ({ id, date: '2026-03-31', description: 'Taken', commandId }),
      () => newPosted(a),
    ],
    [
      'ledger.chart.install',
      ['entity'],
      (legalEntityId) => ({ legalEntityId, commandId }),
      async () => a.entity,
    ],
    [
      'ledger.settings.get',
      ['entity'],
      (legalEntityId) => ({ legalEntityId }),
      async () => a.entity,
    ],
    [
      'ledger.settings.set',
      ['entity'],
      (legalEntityId) => ({ legalEntityId, patch: { autoPost: false } }),
      async () => a.entity,
    ],
  ];

  it.each(PROCEDURES)(
    "part 18 case 3: %s in A with B's id is the answer of a random id, byte for byte, and changes nothing",
    async (path, ids, input, own) => {
      const valid = await own();
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
      const ask = async (id: string) => {
        const { body, ...rest } = await raw(a.ws, path, input(id));
        return { ...rest, body: body.replaceAll(id, '<id>') };
      };
      const random = await ask(newId());
      expect(random.status).toBe(404);
      const { json } = JSON.parse(random.body) as { json: { code: string; data?: unknown } };
      expect([json.code, json.data]).toEqual(['NOT_FOUND', undefined]);
      for (const key of ids) {
        expect(await ask(b[key] as string), `B's ${key}`).toEqual(random);
      }
      expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      // The control: the same call with A's own id is taken, and still nothing of B moves.
      await ok(a.ws, path, { ...input(valid), ...fresh(path) });
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    },
  );

  it("part 18 case 3: ledger.settings.set in A with B's account in a role is the refusal of a random account", async () => {
    const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
    const ask = async (id: string) => {
      const patch = { accounts: { cash: id } };
      const { body, ...rest } = await raw(a.ws, 'ledger.settings.set', {
        ...{ legalEntityId: a.entity, patch },
      });
      return { ...rest, body: body.replaceAll(id, '<id>') };
    };
    const random = await ask(newId());
    expect(random.status).toBe(422);
    expect(random.body).toContain('unknown_account');
    expect(await ask(b.bank)).toEqual(random);
    expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
    // An unknown entity comes first: with both ids of B the answer says nothing of the account.
    const both = (legalEntityId: string, account: string) =>
      raw(a.ws, 'ledger.settings.set', { legalEntityId, patch: { accounts: { cash: account } } });
    const taken = await both(b.entity, b.bank);
    expect(taken).toEqual(await both(newId(), newId()));
    expect(taken.status).toBe(404);
    expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    // The control: A's own account is taken.
    await ok(a.ws, 'ledger.settings.set', {
      ...{ legalEntityId: a.entity, patch: { accounts: { cash: a.bank } } },
    });
  });
});
