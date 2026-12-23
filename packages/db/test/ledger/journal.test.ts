// The journal of part 18 (migration 1802, docs/design/part-18.md D4 to D7, 3.1), as the app roles
// with plain SQL: an entry that balances is posted and its lines reach the monthly balances; one
// that breaks a rule is refused with the code of that rule; an account in use keeps its place; a
// tenant with posted entries is exported, restored and purged by the engines there are. The full
// attack list on the same tables is guards.test.ts (T18LS03).
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportTenant } from '../../../server-admin/src/procedures/export.ts';
import type { DbRole, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { getTenantDb } from '../../src/index.ts';
import { RESTORE_SWAP_SQL, restoreStagePut } from '../../src/restore.ts';
import {
  createTestTenant,
  newTenantId,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../../src/testing.ts';
import { DENIED, insertSql, inTenant } from '../contract/support.ts';
import {
  columnsOf,
  documentWrite,
  lockPeriod,
  must,
  OK,
  otherValue,
  outcome,
  putOutcome,
  setTenant,
} from '../documents/support.ts';
import { superuserQuery } from '../superuser.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  ACCOUNTS,
  type Books,
  balances,
  type Draft,
  type DraftLine,
  draftEntry,
  draftRows,
  ENTRIES,
  ENTRY_DAY,
  LINES,
  mustPost,
  newAccount,
  newBooksEntity,
  openBooks,
  POST,
  postEntry,
  sale,
  summedLines,
} from './support.ts';

const TOO_LARGE = '22003';
const MAX = '9223372036854775807';
const balanceSetting = async (c: SqlRunner): Promise<string | null> => {
  const [row] = await c.query<{ value: string | null }>(
    `select current_setting('erp.ledger_balance', true) as value`,
  );
  return row?.value ?? null;
};

for (const db of tenantDatabases()) {
  /** One case as an app role in a transaction that is rolled back, with books of its own. */
  const withBooks = (
    fn: (c: SqlRunner, books: Books) => Promise<void>,
    role: DbRole = 'client',
  ): Promise<void> => {
    const tenant = newTenantId();
    return inTenant(role, db.target, tenant, async (c) => fn(c, await openBooks(c, tenant)));
  };

  describe(`posting a journal entry (${db.id})`, () => {
    it.each(['client', 'admin'] as const)(
      'as erp_%s adds the lines to the month, and a second entry adds up',
      (role) =>
        withBooks(async (c, books) => {
          // Another tenant with books and a posted entry of its own, in the same months.
          const other = newTenantId();
          await setTenant(c, other);
          await mustPost(c, await sale(c, await openBooks(c, other), 700));
          const before = await balances(c);
          expect(before).toHaveLength(2);

          await setTenant(c, books.tenant);
          const first = await draftEntry(c, books, [
            { account: books.bank, debit: 12_500 },
            { account: books.sales, credit: 10_000 },
            { account: books.vat, credit: 2_500 },
          ]);
          expect(await balances(c)).toEqual([]);
          expect(await postEntry(c, first)).toBe(OK);
          const month = '2026-03-01';
          const one = [
            { account: books.bank, month, debit: '12500', credit: '0', lines: 1 },
            { account: books.sales, month, debit: '0', credit: '10000', lines: 1 },
            { account: books.vat, month, debit: '0', credit: '2500', lines: 1 },
          ];
          const byAccount = (rows: typeof one) =>
            [...rows].sort((x, y) => (x.account < y.account ? -1 : 1));
          expect(await balances(c)).toEqual(byAccount(one));

          // The same month, the bank on both sides and twice, and a zero side in place of a null.
          const second = await draftEntry(
            c,
            books,
            [
              { account: books.bank, debit: 300, credit: 0 },
              { account: books.bank, debit: 200 },
              { account: books.bank, credit: 100 },
              { account: books.sales, credit: 400 },
            ],
            { entry_date: '2026-03-31' },
          );
          expect(await postEntry(c, second)).toBe(OK);
          expect(await balances(c)).toEqual(
            byAccount([
              { account: books.bank, month, debit: '13000', credit: '100', lines: 4 },
              { account: books.sales, month, debit: '0', credit: '10400', lines: 2 },
              { account: books.vat, month, debit: '0', credit: '2500', lines: 1 },
            ]),
          );
          expect(await balances(c)).toEqual(await summedLines(c));

          await setTenant(c, other);
          expect(await balances(c)).toEqual(before);
        }, role),
    );

    it('switches the balance setting off again, also when the trigger fails', () =>
      withBooks(async (c, books) => {
        expect(await balanceSetting(c)).not.toBe('on');
        await mustPost(c, await sale(c, books, MAX));
        expect(await balanceSetting(c)).toBe('off');
        const before = await balances(c);
        // The month's sum would pass the largest bigint: refused, never wrapped.
        expect(await postEntry(c, await sale(c, books, 1))).toBe(TOO_LARGE);
        expect(await balanceSetting(c)).toBe('off');
        expect(await balances(c)).toEqual(before);
        expect(
          await outcome(c, 'update tenant.ledger_balances set debit = 0'),
          'a statement of the session',
        ).toBe(DENIED);
      }));

    it('takes several entries in one statement, and the month from the day alone', () =>
      withBooks(async (c, books) => {
        await c.query(`select set_config('TimeZone', 'Pacific/Kiritimati', true)`);
        const drafts: Draft[] = [];
        for (const entry_date of ['2026-03-31', '2026-04-01', '2026-04-30']) {
          drafts.push(await sale(c, books, 10, { entry_date }));
        }
        await documentWrite(c, true);
        const rows = await c.query(
          `update tenant.${ENTRIES} e set status = 'posted', posted_at = now(), number =
             (select min(l.entry_number) from tenant.${LINES} l where l.entry_id = e.id)
            where id = any ($1::uuid[]) returning 1 as done`,
          [drafts.map((d) => d.id)],
        );
        expect(rows).toHaveLength(3);
        const found = await balances(c);
        expect(found.map((b) => [b.month, b.lines]).sort()).toEqual([
          ['2026-03-01', 1],
          ['2026-03-01', 1],
          ['2026-04-01', 2],
          ['2026-04-01', 2],
        ]);
        expect(found).toEqual(await summedLines(c));
      }));

    it('takes 1,000 lines', () =>
      withBooks(async (c, books) => {
        const lines = Array.from({ length: 1000 }, (_, i) =>
          i % 2 ? { account: books.sales, credit: 5 } : { account: books.bank, debit: 5 },
        );
        expect(await postEntry(c, await draftOf(c, books, lines))).toBe(OK);
        expect((await balances(c)).map((b) => b.lines)).toEqual([500, 500]);
        const tooMany = [...lines, ...lines.slice(0, 2)];
        expect(await postEntry(c, await draftOf(c, books, tooMany))).toBe('LEDGER_UNBALANCED');
      }));

    it.each(['posted', 'reversed'])('refuses a new entry that is %s already', (status) =>
      withBooks(async (c, books) => {
        const row = {
          ...draftRows(books, [{ account: books.bank, debit: 5 }]).entry,
          status,
          number: 'JE-1',
          posted_at: '2026-03-15T10:00:00Z',
        };
        for (const on of [true, false]) {
          await documentWrite(c, on);
          expect(await putOutcome(c, ENTRIES, row), `setting ${on}`).toBe('DOCUMENT_TRANSITION');
        }
        const { text, params } = insertSql(ENTRIES, { ...row, status: 'draft', number: null });
        await documentWrite(c, true);
        await c.query(text, params);
        // An upsert that posts goes through the check like any update.
        expect(
          await outcome(
            c,
            `${text} on conflict (tenant_id, id) do update
               set status = 'posted', number = 'JE-1', posted_at = now()`,
            params,
          ),
        ).toBe('LEDGER_UNBALANCED');
      }),
    );
  });

  /** A draft with many lines in one statement each for the entry and the lines. */
  const draftOf = async (
    c: SqlRunner,
    books: Books,
    lines: readonly DraftLine[],
  ): Promise<Draft> => {
    const rows = draftRows(books, lines);
    const { text, params } = insertSql(ENTRIES, rows.entry);
    await documentWrite(c, true);
    await c.query(text, params);
    const columns = [...new Set(rows.lines.flatMap((l) => Object.keys(l)))].join(', ');
    await c.query(
      `insert into tenant.${LINES} (${columns}) select ${columns}
         from jsonb_populate_recordset(null::tenant.${LINES}, $1::text::jsonb)`,
      [JSON.stringify(rows.lines)],
    );
    await documentWrite(c, false);
    return { id: rows.entry.id, number: rows.number, lines: rows.lines.map((l) => l.id) };
  };

  describe(`the check of a posting (${db.id})`, () => {
    /** Two lines that balance, the second spoiled by `over`. */
    const pair = (books: Books, over: JsonObject): DraftLine[] => [
      { account: books.bank, debit: 100 },
      { account: books.sales, credit: 100, over },
    ];
    type Case = [
      name: string,
      code: string,
      make: (c: SqlRunner, books: Books) => DraftLine[] | Promise<DraftLine[]>,
      entry?: JsonObject,
    ];
    const account =
      (over: JsonObject): Case[2] =>
      async (c, books) => [
        { account: books.bank, debit: 100 },
        { account: await newAccount(c, books.tenant, over), credit: 100 },
      ];
    const cases: Case[] = [
      ['no line', 'LEDGER_UNBALANCED', () => []],
      ['one line', 'LEDGER_UNBALANCED', (_, b) => [{ account: b.bank, debit: 100 }]],
      [
        'a second line that is deleted',
        'LEDGER_UNBALANCED',
        (_, b) => pair(b, { deleted_at: '2026-03-15T10:00:00Z' }),
      ],
      [
        'unequal sides',
        'LEDGER_UNBALANCED',
        (_, b) => [
          { account: b.bank, debit: 100 },
          { account: b.sales, credit: 99 },
        ],
      ],
      [
        'sums that pass the largest bigint',
        'LEDGER_UNBALANCED',
        (_, b) => [
          { account: b.bank, debit: MAX },
          { account: b.bank, debit: MAX },
          { account: b.sales, credit: MAX },
          { account: b.sales, credit: MAX },
        ],
        { total: '-2' },
      ],
      ['another total', 'LEDGER_UNBALANCED', (_, b) => pair(b, {}), { total: 101 }],
      [
        'no total',
        'LEDGER_UNBALANCED',
        (_, b) => pair(b, {}),
        { total: null, total_currency: null },
      ],
      [
        'a total in another currency',
        'LEDGER_UNBALANCED',
        (_, b) => pair(b, {}),
        { total_currency: 'EUR' },
      ],
      ['a line without an account', 'LEDGER_LINE', (_, b) => pair(b, { account_id: null })],
      [
        'both sides',
        'LEDGER_LINE',
        (_, b) => pair(b, { debit: 100, debit_currency: 'SEK', balance: 0 }),
      ],
      [
        'no side',
        'LEDGER_LINE',
        (_, b) => pair(b, { credit: null, credit_currency: null, balance: 0 }),
      ],
      [
        'two sides of zero',
        'LEDGER_LINE',
        (_, b) => pair(b, { credit: 0, debit: 0, debit_currency: 'SEK', balance: 0 }),
      ],
      [
        'a negative side',
        'LEDGER_LINE',
        (_, b) =>
          pair(b, { credit: null, credit_currency: null, debit: -100, debit_currency: 'SEK' }),
      ],
      [
        'the lowest bigint',
        'LEDGER_LINE',
        (_, b) => pair(b, { credit: '-9223372036854775808', balance: 0 }),
      ],
      [
        'a credit in another currency',
        'LEDGER_LINE',
        (_, b) => pair(b, { credit_currency: 'EUR' }),
      ],
      [
        'a zero debit in another currency',
        'LEDGER_LINE',
        (_, b) => pair(b, { debit: 0, debit_currency: 'EUR' }),
      ],
      [
        'a balance in another currency',
        'LEDGER_LINE',
        (_, b) => pair(b, { balance_currency: 'EUR' }),
      ],
      ['an entry without a currency', 'LEDGER_LINE', (_, b) => pair(b, {}), { currency: null }],
      ['another balance', 'LEDGER_LINE', (_, b) => pair(b, { balance: 100 })],
      ['no balance', 'LEDGER_LINE', (_, b) => pair(b, { balance: null, balance_currency: null })],
      ['another entity', 'LEDGER_LINE', (_, b) => pair(b, { legal_entity_id: newId() })],
      ['another day', 'LEDGER_LINE', (_, b) => pair(b, { entry_date: '2026-03-16' })],
      ['another kind', 'LEDGER_LINE', (_, b) => pair(b, { entry_kind: 'opening' })],
      ['another number', 'LEDGER_LINE', (_, b) => pair(b, { entry_number: 'JE-0' })],
      ['no number', 'LEDGER_LINE', (_, b) => pair(b, { entry_number: null })],
      ['a line not marked posted', 'LEDGER_LINE', (_, b) => pair(b, { posted: false })],
      ['an unknown account', 'LEDGER_ACCOUNT', (_, b) => pair(b, { account_id: newId() })],
      ['a deleted account', 'LEDGER_ACCOUNT', account({ deleted_at: '2026-03-15T10:00:00Z' })],
      ['an inactive account', 'LEDGER_ACCOUNT', account({ active: false })],
      ['an account of another pack', 'LEDGER_ACCOUNT_PACK', account({ pack_id: 'us' })],
      ['an endless day', 'DOCUMENT_TRANSITION', (_, b) => pair(b, {}), { entry_date: 'infinity' }],
    ];

    it('refuses each breach with its code, and leaves no balance', () =>
      withBooks(async (c, books) => {
        const got: Record<string, string> = {};
        for (const [name, , make, entry] of cases) {
          got[name] = await postEntry(c, await draftEntry(c, books, await make(c, books), entry));
        }
        expect(got).toEqual(Object.fromEntries(cases.map(([name, code]) => [name, code])));
        expect(await balances(c)).toEqual([]);
        expect(await postEntry(c, await draftEntry(c, books, pair(books, {})))).toBe(OK);
      }));

    it('refuses the account of another tenant as one that does not exist', () =>
      withBooks(async (c, books) => {
        const other = newTenantId();
        await setTenant(c, other);
        const foreign = await newAccount(c, other);
        await setTenant(c, books.tenant);
        const draft = await draftEntry(c, books, pair(books, { account_id: foreign }));
        expect(await postEntry(c, draft)).toBe('LEDGER_ACCOUNT');
      }));

    it('refuses an entity without a pack, or with another than its accounts', () =>
      withBooks(async (c, books) => {
        for (const pack of [null, 'us']) {
          const entity = await newBooksEntity(c, books.tenant, pack);
          const draft = await sale(c, { ...books, entity }, 100);
          expect(await postEntry(c, draft), String(pack)).toBe('LEDGER_ACCOUNT_PACK');
        }
      }));

    it('leaves the number, the setting and the period to the document guard', () =>
      withBooks(async (c, books) => {
        const draft = await sale(c, books, 100);
        expect(await outcome(c, POST, [draft.id, draft.number])).toBe('DOCUMENT_SYSTEM_COLUMN');
        await documentWrite(c, true);
        expect(await outcome(c, POST, [draft.id, null])).toBe('DOCUMENT_TRANSITION');
        for (const area of ['sales', 'ledger']) {
          await lockPeriod(c, books.tenant, books.entity, ENTRY_DAY, area);
          expect(await postEntry(c, draft), area).toBe(area === 'ledger' ? 'PERIOD_LOCKED' : OK);
          if (area === 'sales') Object.assign(draft, await sale(c, books, 100));
        }
      }));
  });

  describe(`a posted entry (${db.id})`, () => {
    it('never changes, nor do its lines; only its reversal is noted', () =>
      withBooks(async (c, books) => {
        const draft = await sale(c, books, 100);
        await mustPost(c, draft);
        const line = draft.lines[0];
        const change = (table: string, id: unknown, what: string) =>
          outcome(c, `update tenant.${table} set ${what} where id = $1::uuid`, [id]);
        const free = ['status', 'reversed_by_id', 'version', 'updated_at', 'updated_by'];
        for (const on of [true, false]) {
          await documentWrite(c, on);
          for (const table of [ENTRIES, LINES]) {
            for (const column of await columnsOf(c, table)) {
              if (
                column.name === 'tenant_id' ||
                (table === ENTRIES && free.includes(column.name))
              ) {
                continue;
              }
              expect(
                await change(
                  table,
                  table === ENTRIES ? draft.id : line,
                  `"${column.name}" = ${otherValue(column)}`,
                ),
                `${table}.${column.name}, setting ${on}`,
                // A line cannot be moved to an entry that is not there either.
              ).toBe(column.name === 'entry_id' ? 'DOCUMENT_PARENT' : 'DOCUMENT_POSTED');
            }
            expect(await outcome(c, `delete from tenant.${table}`)).toBe(DENIED);
          }
          const added = draftRows(books, [{ account: books.bank, debit: 5 }]).lines[0];
          expect(await putOutcome(c, LINES, { ...(added as JsonObject), entry_id: draft.id })).toBe(
            'DOCUMENT_POSTED',
          );
        }
        const reversed = `status = 'reversed', reversed_by_id = '${newId()}'`;
        expect(await change(ENTRIES, draft.id, reversed)).toBe('DOCUMENT_SYSTEM_COLUMN');
        await documentWrite(c, true);
        expect(await change(ENTRIES, draft.id, `status = 'draft'`)).toBe('DOCUMENT_TRANSITION');
        const before = await balances(c);
        expect(await change(ENTRIES, draft.id, reversed)).toBe(OK);
        expect(await change(ENTRIES, draft.id, `status = 'posted'`)).toBe('DOCUMENT_TRANSITION');
        expect(await balances(c)).toEqual(before);
      }));

    it('has its number once per entity and its source once per kind', () =>
      withBooks(async (c, books) => {
        const first = await sale(c, books, 100);
        await mustPost(c, first);
        await documentWrite(c, true);
        const again = { ...draftRows(books, []).entry, number: first.number };
        expect(await putOutcome(c, ENTRIES, again)).toBe('23505');
        const entity = await newBooksEntity(c, books.tenant);
        expect(await putOutcome(c, ENTRIES, { ...again, legal_entity_id: entity })).toBe(OK);
        const source = { source: 'invoice', source_id: newId(), kind: 'invoice' };
        const from = (over: JsonObject) => putOutcome(c, ENTRIES, draftRows(books, [], over).entry);
        expect(await from(source)).toBe(OK);
        expect(await from(source)).toBe('23505');
        expect(await from({ ...source, kind: 'reversal' })).toBe(OK);
      }));
  });

  describe(`the columns of the journal (${db.id})`, () => {
    it('a system column of a draft is written with the setting only', () =>
      withBooks(async (c, books) => {
        const system: Record<string, string[]> = {
          [ENTRIES]: [
            ...['kind', 'number', 'source', 'source_id', 'source_ref', 'reverses_id'],
            ...['reversed_by_id', 'currency', 'total', 'total_currency', 'posted_at', 'posted_by'],
          ],
          [LINES]: [
            ...['legal_entity_id', 'entry_date', 'entry_kind', 'entry_number', 'posted', 'balance'],
            ...['balance_currency', 'vat_role'],
          ],
        };
        const draft = await sale(c, books, 100);
        for (const [table, names] of Object.entries(system)) {
          const all = await columnsOf(c, table);
          for (const column of all.filter((x) => !['tenant_id', 'id'].includes(x.name))) {
            const got = await outcome(
              c,
              `update tenant.${table} set "${column.name}" = ${otherValue(column)}
                where id = $1::uuid`,
              [table === ENTRIES ? draft.id : draft.lines[0]],
            );
            const due = names.includes(column.name);
            // `status` has its own answer: a value that is no state leaves the draft.
            if (column.name === 'status') expect(got).toBe('DOCUMENT_TRANSITION');
            else
              expect(got === 'DOCUMENT_SYSTEM_COLUMN', `${table}.${column.name}: ${got}`).toBe(due);
          }
        }
      }));

    it('take only their values, each refused by the check of its name', () =>
      inTenant('migrator', db.target, newTenantId(), async (c) => {
        const tenant = String(
          (await c.query(`select current_setting('app.tenant_id') as t`))[0]?.t,
        );
        const amounts = ['debit', 'credit', 'amount_currency', 'balance'];
        const bad: [string, JsonObject, string][] = [
          [ENTRIES, { version: 0 }, 'version_min'],
          [ENTRIES, { extra: [] }, 'extra_object'],
          [ENTRIES, { kind: 'Manual' }, 'kind_check'],
          [ENTRIES, { kind: 'a'.repeat(31) }, 'kind_check'],
          [ENTRIES, { status: 'open' }, 'status_check'],
          [ENTRIES, { source: 'in-voice' }, 'source_check'],
          [ENTRIES, { source_id: 'F-1' }, 'source_id_check'],
          [ENTRIES, { source_id: newId().toUpperCase() }, 'source_id_check'],
          [ENTRIES, { currency: 'sek' }, 'currency_check'],
          [ENTRIES, { total: 1 }, 'total_pair'],
          [ENTRIES, { total_currency: 'SEK' }, 'total_pair'],
          [LINES, { version: 0 }, 'version_min'],
          [LINES, { extra: [] }, 'extra_object'],
          [LINES, { tax_code: 'se-25' }, 'tax_code_check'],
          [LINES, { tax_code: 'A'.repeat(13) }, 'tax_code_check'],
          [LINES, { vat_role: 'sales' }, 'vat_role_check'],
          ...amounts.flatMap((name): [string, JsonObject, string][] => [
            [LINES, { [name]: 1 }, `${name}_pair`],
            [LINES, { [`${name}_currency`]: 'SEK' }, `${name}_pair`],
          ]),
        ];
        for (const [table, over, check] of bad) {
          const made = tenantRows[table]?.(tenant).row as JsonObject;
          const { text, params } = insertSql(table, { ...made, ...over });
          await c.query('savepoint attempt');
          const refused = await c.query(text, params).then(
            () => null,
            (e: { constraint_name?: string }) => e.constraint_name,
          );
          await c.query('rollback to savepoint attempt');
          expect(refused, JSON.stringify(over)).toBe(`${table}_${check}`);
        }
        const rows = await c.query<{ name: string }>(
          `select conname::text as name from pg_constraint where contype = 'c'
              and conrelid = any (array['tenant.${ENTRIES}', 'tenant.${LINES}']::regclass[])`,
        );
        expect(rows.map((r) => r.name).sort()).toEqual(
          [...new Set(bad.map(([table, , check]) => `${table}_${check}`))].sort(),
        );
      }));
  });

  describe(`an account of the chart (${db.id})`, () => {
    const change = (c: SqlRunner, id: string, what: string) =>
      outcome(c, `update tenant.${ACCOUNTS} set ${what} where id = $1::uuid`, [id]);
    const FIXED = [
      `number = 'X1'`,
      `kind = 'liability'`,
      `kind = 'expense', report_line = 'pl.goods'`,
      `report_line = 'pl.goods'`,
      `pack_id = 'us'`,
      'deleted_at = now()',
    ];

    it('with a posted line keeps its number, kind, statement and pack, and is not removed', () =>
      withBooks(async (c, books) => {
        await mustPost(c, await sale(c, books, 100));
        for (const what of [...FIXED, `id = '${newId()}'`]) {
          expect(await change(c, books.bank, what), what).toBe('ACCOUNT_IN_USE');
        }
        for (const what of [
          `name = 'Renamed'`,
          `report_line = 'bs.assets.receivables'`,
          'active = false',
          `number = number, kind = kind, pack_id = pack_id, deleted_at = null`,
        ]) {
          expect(await change(c, books.bank, what), what).toBe(OK);
        }
      }));

    it('without one takes them all, whatever drafts and other tenants hold', () =>
      withBooks(async (c, books) => {
        // A draft of a person: its lines are not marked posted.
        const unposted = { over: { posted: false } };
        await draftEntry(c, books, [
          { account: books.bank, debit: 5, ...unposted },
          { account: books.bank, credit: 5, ...unposted },
        ]);
        const other = newTenantId();
        await setTenant(c, other);
        await mustPost(c, await sale(c, await openBooks(c, other), 5));
        await setTenant(c, books.tenant);
        for (const what of FIXED) {
          if (what === `report_line = 'pl.goods'`) continue; // The pair rule of 1800 needs its kind.
          expect(await change(c, books.bank, what), what).toBe(OK);
          await must(
            c,
            `update tenant.${ACCOUNTS} set number = 'X0', kind = 'asset', pack_id = 'se',
               report_line = 'bs.assets.cash', deleted_at = null where id = $1::uuid`,
            [books.bank],
          );
        }
      }));

    it('counts as used where a snapshot could hide a posting', () =>
      withConn('client', db.target, async (c) => {
        await c.query('begin isolation level repeatable read');
        const tenant = newTenantId();
        await setTenant(c, tenant);
        const id = await newAccount(c, tenant);
        expect(await change(c, id, 'deleted_at = now()')).toBe('ACCOUNT_IN_USE');
        expect(await change(c, id, `name = 'Renamed'`)).toBe(OK);
        await c.query('rollback');
      }));
  });

  // On copies of the tables in the session's temporary schema, with one trigger each: whatever other
  // guard or missing grant refuses the same on the real tables is not there.
  it(`the state and delete rules hold on their own (${db.id})`, async () => {
    const tenant = newTenantId();
    const tried = async (table: string, trigger: string, statement: string, row: JsonObject) => {
      const columns = Object.keys(row).join(', ');
      const insert = `insert into copy (${columns}) select ${columns}
        from jsonb_populate_record(null::copy, '${JSON.stringify(row)}')`;
      return superuserQuery(
        db.id,
        `begin;
         create temporary table copy (like tenant.${table} including defaults);
         grant select, insert, delete on copy to erp_client;
         ${statement === 'insert' ? '' : `${insert};`}
         create trigger t before ${statement} on copy for each row
           execute function tenant_fn.${trigger}();
         set local role erp_client;
         ${statement === 'insert' ? insert : 'delete from copy'};
         rollback;`,
      ).then(
        () => OK,
        (e: { message?: string }) => String(e.message),
      );
    };
    const entry = tenantRows[ENTRIES]?.(tenant).row as JsonObject;
    const insertAs = (status: string) =>
      tried(ENTRIES, 'ledger_entry_state', 'insert', { ...entry, status });
    expect(await insertAs('draft')).toBe(OK);
    expect(await insertAs('posted')).toBe('DOCUMENT_TRANSITION');
    expect(await insertAs('reversed')).toBe('DOCUMENT_TRANSITION');
    const row = tenantRows[ACCOUNTS]?.(tenant).row as JsonObject;
    expect(await tried(ACCOUNTS, 'ledger_account_guard', 'delete', row)).toBe('DOCUMENT_DELETE');
  });

  it(`the document guard is the first trigger of an entry (${db.id})`, async () => {
    // So the entity's lock comes before the accounts' (the head of 1802).
    const rows = await withConn('migrator', db.target, (c) =>
      c.query<{ name: string }>(
        `select tgname::text as name from pg_trigger
          where tgrelid = 'tenant.${ENTRIES}'::regclass and not tgisinternal
          order by tgname collate "C"`,
      ),
    );
    expect(rows.map((r) => r.name)).toEqual([
      'rt_ledger_entry_a_guard',
      'rt_ledger_entry_balances',
      'rt_ledger_entry_check',
      'rt_ledger_entry_state',
    ]);
  });

  describe(`two sessions at once (${db.id})`, () => {
    /** Committed books with a draft; `first` holds its transaction open while `second` runs. */
    const race = async (
      first: (c: SqlRunner, books: Books, draft: Draft) => Promise<string>,
      second: (c: SqlRunner, books: Books, draft: Draft) => Promise<string>,
    ) => {
      const tenant = newTenantId();
      try {
        const { books, draft } = await inTenant(
          'client',
          db.target,
          tenant,
          async (c) => {
            const made = await openBooks(c, tenant);
            // As a person leaves it: its lines are marked posted by the posting itself.
            const draft = await draftEntry(c, made, [
              { account: made.bank, debit: 100, over: { posted: false } },
              { account: made.sales, credit: 100, over: { posted: false } },
            ]);
            return { books: made, draft };
          },
          true,
        );
        return await withConn('client', db.target, async (one) => {
          await one.query('begin');
          await setTenant(one, tenant);
          const got = await first(one, books, draft);
          const [me] = await one.query<{ pid: number }>('select pg_backend_pid() as pid');
          const waiting = inTenant(
            'client',
            db.target,
            tenant,
            async (two) => [await second(two, books, draft), await balances(two)] as const,
            true,
          );
          // Settled before the first session commits, or never waiting: both are failures below.
          waiting.catch(() => {});
          // Asked from outside: inside a transaction the list of sessions would stay as first read.
          await withConn('migrator', db.target, (watch) =>
            pollUntil(async () => {
              const [row] = await watch.query<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity
                  where $1::int = any (pg_blocking_pids(pid))`,
                [me?.pid],
              );
              return Number(row?.n) > 0;
            }),
          );
          await one.query('commit');
          const [answer, left] = await waiting;
          return { first: got, second: answer, balances: left.length };
        });
      } finally {
        await purgeTenant(tenant);
      }
    };
    const post = async (c: SqlRunner, _books: Books, draft: Draft) => {
      await documentWrite(c, true);
      await must(c, `update tenant.${LINES} set posted = true where entry_id = $1::uuid`, [
        draft.id,
      ]);
      return postEntry(c, draft);
    };
    const account = (what: string) => (c: SqlRunner, books: Books) =>
      outcome(c, `update tenant.${ACCOUNTS} set ${what} where id = $1::uuid`, [books.sales]);

    it('an account removed while a posting that uses it is open is refused', async () => {
      expect(await race(post, account('deleted_at = now()'))).toEqual({
        first: OK,
        second: 'ACCOUNT_IN_USE',
        balances: 2,
      });
    });

    it.each(['deleted_at = now()', 'active = false'])(
      'a posting waits for an account changed by %s and is refused',
      async (what) => {
        expect(await race(account(what), post)).toEqual({
          first: OK,
          second: 'LEDGER_ACCOUNT',
          balances: 0,
        });
      },
    );
  });

  it(`a tenant with posted entries is exported, restored and purged (${db.id})`, async () => {
    const { tenantId: tenant } = await createTestTenant({ database: db.id });
    const other = newTenantId();
    const TABLES = [
      ...['legal_entities', 'country_pack_entities', ACCOUNTS],
      ...['ledger_balances', ENTRIES, LINES],
    ];
    const as = <T>(id: string, fn: (c: SqlRunner) => Promise<T>) =>
      inTenant('client', db.target, id, fn, true);
    /** Every row of the tables as text, by table. */
    const state = (id: string) =>
      as(id, async (c) => {
        const out: Record<string, string[]> = {};
        for (const table of TABLES) {
          const rows = await c.query<{ row: string }>(
            `select t::text as row from tenant.${table} t order by 1`,
          );
          out[table] = rows.map((r) => r.row);
        }
        return out;
      });
    try {
      const books = await as(tenant, async (c) => {
        const made = await openBooks(c, tenant);
        const reversed = await sale(c, made, MAX);
        await mustPost(c, reversed);
        await mustPost(c, await sale(c, made, 100, { entry_date: '2026-04-02' }));
        await documentWrite(c, true);
        await must(c, `update tenant.${ENTRIES} set status = 'reversed' where id = $1::uuid`, [
          reversed.id,
        ]);
        await documentWrite(c, false);
        await sale(c, made, 7);
        return made;
      });
      await as(other, async (c) => mustPost(c, await sale(c, await openBooks(c, other), 9)));
      const before = await state(tenant);
      const theirs = await state(other);
      expect(before[ENTRIES]).toHaveLength(3);
      expect(before[LINES]).toHaveLength(6);
      expect(before.ledger_balances).toHaveLength(4);

      // The archive of `tenants.export`.
      const sink = new PassThrough();
      const chunks: Buffer[] = [];
      sink.on('data', (chunk: Buffer) => chunks.push(chunk));
      const ended = new Promise((resolve) => sink.on('end', resolve));
      await exportTenant(tenant, sink, getTenantDb(tenant, 'admin'));
      await ended;
      const archive = entriesOf(gunzipSync(Buffer.concat(chunks)));
      for (const table of TABLES) {
        const rows = archive.get(`tenant/${table}.jsonl`)?.trimEnd().split('\n') ?? [];
        expect(rows, table).toHaveLength(before[table]?.length ?? 0);
        expect(rows.every((r) => JSON.parse(r).tenant_id === tenant)).toBe(true);
      }
      const statuses = archive
        .get(`tenant/${ENTRIES}.jsonl`)
        ?.match(/"status":"\w+"/g)
        ?.sort();
      expect(statuses).toEqual(['draft', 'posted', 'reversed'].map((s) => `"status":"${s}"`));

      // The stage and the swap of a tenant restore, over rows written since.
      const run = newId();
      for (const table of TABLES) {
        const [page] = await as(tenant, async (c) =>
          c.query<{ rows: string }>(
            `select jsonb_agg(to_jsonb(t))::text as rows from tenant.${table} t`,
          ),
        );
        const columns = await as(tenant, (c) => columnsOf(c, table));
        const names = columns.map((x) => x.name);
        await restoreStagePut(tenant, run, table, 0, names, page?.rows ?? '[]');
      }
      await as(tenant, async (c) =>
        mustPost(c, await sale(c, books, 5, { entry_date: '2026-04-03' })),
      );
      expect(await state(tenant)).not.toEqual(before);
      await withConn('admin', db.target, (c) =>
        c.query(RESTORE_SWAP_SQL, [tenant, run, TABLES, '{}']),
      );
      expect(await state(tenant)).toEqual(before);

      // The books go on from the restored balances.
      await as(tenant, async (c) => {
        await mustPost(c, await sale(c, books, 11, { entry_date: '2026-04-04' }));
        expect(await balances(c)).toEqual(await summedLines(c));
      });

      await purgeTenant(tenant);
      expect(await state(tenant)).toEqual(Object.fromEntries(TABLES.map((name) => [name, []])));
      expect(await state(other)).toEqual(theirs);
    } finally {
      await purgeTenant(tenant);
      await purgeTenant(other);
    }
  });
}

/** The entries of a tar archive: name to text. */
function entriesOf(tar: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const text = (from: number, to: number) =>
      tar.toString('utf8', at + from, at + to).replace(/\0.*$/s, '');
    const size = Number.parseInt(text(124, 136), 8);
    out.set(text(0, 100), tar.toString('utf8', at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
