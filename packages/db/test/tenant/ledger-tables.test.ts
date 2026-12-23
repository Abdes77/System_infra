// The chart of accounts, the monthly balances and the ledger settings of part 18 (migrations 1800,
// 1801 and 1803, docs/design/part-18.md 3.1), as the app roles: each check refuses a bad row and
// is named in the refusal, an account number is used once per country pack while it is live, an
// account and a balance cannot be deleted, and the balances cannot be written by a statement an
// app role sends. That the posting trigger does write them is shown with the journal (1802).
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  newTenantId,
  purgeTenant,
  tenantDatabases,
  withConn,
  withTempObjects,
} from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const UNIQUE = '23505';
const ACCOUNTS = 'rt_ledger_account';
const BALANCES = 'ledger_balances';
const SETTINGS = 'ledger_settings';
const TABLES = [ACCOUNTS, BALANCES, SETTINGS] as const;
type Table = (typeof TABLES)[number];
const APP_ROLES = ['client', 'admin'] as const;
const GUARDED = `${DENIED} LEDGER_BALANCE_WRITE`;

const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row as JsonObject),
  ...over,
});

interface Refusal {
  code?: unknown;
  message?: unknown;
  constraint_name?: unknown;
}

/**
 * 'accepted', the name of the check that refused the statement, or its SQLSTATE (with the
 * message when the balance guard raised it). A failed statement is undone by a savepoint.
 */
async function run(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, message, constraint_name } = e as Refusal;
    if (code === '23514') return String(constraint_name);
    return message === 'LEDGER_BALANCE_WRITE' ? `${code} ${message}` : String(code);
  }
}

const put = (c: SqlRunner, table: Table, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return run(c, text, params);
};

const count = async (c: SqlRunner, table: Table): Promise<number | undefined> =>
  (await c.query<{ n: number }>(`select count(*)::int as n from ${tbl(table)}`))[0]?.n;

const BALANCE_ON = `select set_config('erp.ledger_balance', 'on', true)`;

const BAD_ACCOUNTS: [string, JsonObject, string][] = [
  ['an empty number', { number: '' }, 'number_check'],
  ['a number of 21 characters', { number: '1'.repeat(21) }, 'number_check'],
  ['a number that starts with a dot', { number: '.1910' }, 'number_check'],
  ['a number with a space', { number: '19 10' }, 'number_check'],
  ['a number with a backslash', { number: '19\\10' }, 'number_check'],
  ['a number that ends with a line break', { number: '1910\n' }, 'number_check'],
  ['an unknown kind', { kind: 'cash' }, 'kind_check'],
  ['an unknown kind on a pl line', { kind: 'cash', report_line: 'pl.revenue' }, 'kind_check'],
  ['a report line of no statement', { report_line: 'cf.cash' }, 'report_line_check'],
  ['a report line without a key', { report_line: 'bs.' }, 'report_line_check'],
  ['a report line of four parts', { report_line: 'bs.a.b.c' }, 'report_line_check'],
  ['a report line in upper case', { report_line: 'bs.Cash' }, 'report_line_check'],
  ['an asset on a pl line', { kind: 'asset', report_line: 'pl.goods' }, 'kind_report_line'],
  ['a liability on a pl line', { kind: 'liability', report_line: 'pl.tax' }, 'kind_report_line'],
  ['equity on a pl line', { kind: 'equity', report_line: 'pl.tax' }, 'kind_report_line'],
  ['income on a bs line', { kind: 'income' }, 'kind_report_line'],
  ['an expense on a bs line', { kind: 'expense' }, 'kind_report_line'],
  ['an sru_code of five digits', { sru_code: '72810' }, 'sru_code_check'],
  ['an sru_code with a letter', { sru_code: '72a' }, 'sru_code_check'],
  ['a pack_id in upper case', { pack_id: 'SE' }, 'pack_id_check'],
  ['a pack_id of three letters', { pack_id: 'swe' }, 'pack_id_check'],
  ['a pack_id with an empty suffix', { pack_id: 'se-' }, 'pack_id_check'],
  ['a pack_id with a suffix of nine', { pack_id: 'se-abcdefghi' }, 'pack_id_check'],
  ['version 0', { version: 0 }, 'version_min'],
  ['extra that is an array', { extra: [] }, 'extra_object'],
];

const BAD_BALANCES: [string, JsonObject, string][] = [
  ['a month that is not its first day', { month: '2026-01-02' }, 'month_check'],
  ['a negative debit', { debit: -1 }, 'debit_check'],
  ['a negative credit', { credit: -1 }, 'credit_check'],
  ['a negative number of lines', { lines: -1 }, 'lines_check'],
];

const BAD_SETTINGS: [string, JsonObject, string][] = [
  ['a chart in upper case', { chart: 'SE-BAS' }, 'chart_check'],
  ['a chart of 21 characters', { chart: 'a'.repeat(21) }, 'chart_check'],
  ['accounts that are an array', { accounts: [] }, 'accounts_check'],
  ['accounts that are a string', { accounts: 'bank' }, 'accounts_check'],
];

for (const db of tenantDatabases()) {
  const as = <T>(role: DbRole, tenant: string, fn: (c: SqlRunner) => Promise<T>, commit = false) =>
    inTenant(role, db.target, tenant, fn, commit);

  describe(`the chart of accounts as the app roles (${db.id})`, () => {
    it('accepts the row of the factory, with the defaults of design 3.1', async () => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant))).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select owner_id, version, deleted_at, sru_code, tax_code, active, note,
                  extra::text as extra from ${tbl(ACCOUNTS)}`,
        );
        expect(rows).toEqual([
          {
            owner_id: null,
            version: 1,
            deleted_at: null,
            sru_code: '',
            tax_code: null,
            active: true,
            note: null,
            extra: '{}',
          },
        ]);
      });
    });

    it('accepts the edges of each check', async () => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        const edges: JsonObject[] = [
          { number: '1' },
          { number: 'A.1-b' },
          { number: '9'.repeat(20) },
          { kind: 'liability', report_line: 'bs.untaxed' },
          { kind: 'equity', report_line: 'bs.equity.result' },
          { kind: 'income', report_line: 'pl.revenue' },
          { kind: 'expense', report_line: 'pl.goods' },
          { sru_code: '7281' },
          { pack_id: 'us-ca' },
          { pack_id: 'se-a1b2c3d4' },
        ];
        for (const over of edges) {
          expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant, over)), JSON.stringify(over)).toBe(
            'accepted',
          );
        }
      });
    });

    it.each(BAD_ACCOUNTS)('refuses %s', async (_name, over, check) => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant, over))).toBe(`${ACCOUNTS}_${check}`);
      });
    });

    it.each(['number', 'name', 'kind', 'report_line', 'pack_id'])(
      'refuses an account without %s',
      async (column) => {
        const tenant = newTenantId();
        await as('client', tenant, async (c) => {
          expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant, { [column]: null }))).toBe('23502');
        });
      },
    );

    it('uses a number once per pack, and again after a soft delete', async () => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        const first = rowOf(ACCOUNTS, tenant, { number: '1910' });
        const again = () => rowOf(ACCOUNTS, tenant, { number: '1910' });
        expect(await put(c, ACCOUNTS, first)).toBe('accepted');
        expect(await put(c, ACCOUNTS, { ...again(), pack_id: 'us' })).toBe('accepted');
        expect(await put(c, ACCOUNTS, again())).toBe(UNIQUE);
        expect(
          await run(c, `update ${tbl(ACCOUNTS)} set deleted_at = now() where id = $1::uuid`, [
            first.id,
          ]),
        ).toBe('accepted');
        expect(await put(c, ACCOUNTS, again())).toBe('accepted');
        // The deleted account cannot come back beside the one that took its number.
        expect(
          await run(c, `update ${tbl(ACCOUNTS)} set deleted_at = null where id = $1::uuid`, [
            first.id,
          ]),
        ).toBe(UNIQUE);
      });
    });
  });

  describe(`the ledger settings as erp_client (${db.id})`, () => {
    it('accepts the row of the factory, with the defaults of design 3.1, and lets it go', async () => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        const row = rowOf(SETTINGS, tenant);
        expect(await put(c, SETTINGS, row)).toBe('accepted');
        expect(await put(c, SETTINGS, row)).toBe(UNIQUE);
        expect(await put(c, SETTINGS, rowOf(SETTINGS, tenant, { chart: 'se-bas' }))).toBe(
          'accepted',
        );
        const rows = await c.query<Record<string, unknown>>(
          `select chart, accounts::text as accounts, auto_post, autopost_from, version, updated_by
             from ${tbl(SETTINGS)} where legal_entity_id = $1::uuid`,
          [row.legal_entity_id],
        );
        expect(rows).toEqual([
          {
            chart: '',
            accounts: '{}',
            auto_post: true,
            autopost_from: null,
            version: 1,
            updated_by: null,
          },
        ]);
        expect(await run(c, `delete from ${tbl(SETTINGS)}`)).toBe('accepted');
        expect(await count(c, SETTINGS)).toBe(0);
      });
    });

    it.each(BAD_SETTINGS)('refuses %s', async (_name, over, check) => {
      const tenant = newTenantId();
      await as('client', tenant, async (c) => {
        expect(await put(c, SETTINGS, rowOf(SETTINGS, tenant, over))).toBe(`${SETTINGS}_${check}`);
      });
    });
  });

  describe(`the ledger balances (${db.id})`, () => {
    it('are written by the owner, with the defaults of design 3.1', async () => {
      const tenant = newTenantId();
      await as('migrator', tenant, async (c) => {
        const { debit: _debit, lines: _lines, ...row } = rowOf(BALANCES, tenant);
        expect(await put(c, BALANCES, row)).toBe('accepted');
        expect(await put(c, BALANCES, row)).toBe(UNIQUE);
        expect(await run(c, `update ${tbl(BALANCES)} set credit = credit + 5`)).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select debit::int as debit, credit::int as credit, lines from ${tbl(BALANCES)}`,
        );
        expect(rows).toEqual([{ debit: 0, credit: 5, lines: 0 }]);
      });
    });

    it.each(BAD_BALANCES)('refuse %s, for the owner too', async (_name, over, check) => {
      const tenant = newTenantId();
      await as('migrator', tenant, async (c) => {
        expect(await put(c, BALANCES, rowOf(BALANCES, tenant, over))).toBe(`${BALANCES}_${check}`);
      });
    });

    it.each(APP_ROLES)('refuse a statement of erp_%s, whatever the setting says', async (role) => {
      const tenant = newTenantId();
      const row = rowOf(BALANCES, tenant);
      const upsert = insertSql(BALANCES, row);
      const attempts = async (c: SqlRunner) => [
        await put(c, BALANCES, rowOf(BALANCES, tenant)),
        await run(c, `update ${tbl(BALANCES)} set debit = debit + 1`),
        await run(
          c,
          `${upsert.text} on conflict (tenant_id, legal_entity_id, account_id, month)
             do update set debit = excluded.debit + 1`,
          upsert.params,
        ),
        // A block and a function called by the statement run at the same trigger depth.
        await run(c, `do $do$ begin update tenant.ledger_balances set debit = 7; end $do$`),
      ];
      const refused = [GUARDED, GUARDED, GUARDED, GUARDED];
      try {
        expect(await as('migrator', tenant, (c) => put(c, BALANCES, row), true)).toBe('accepted');
        await withConn(role, db.target, async (c) => {
          const begin = async () => {
            await c.query('begin');
            await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
          };
          await begin();
          expect(await attempts(c), 'never set').toEqual(refused);
          await c.query(BALANCE_ON);
          expect(await attempts(c), 'on').toEqual(refused);
          await c.query('commit');
          await begin();
          const [left] = await c.query<{ value: string }>(
            `select current_setting('erp.ledger_balance', true) as value`,
          );
          expect(left?.value).toBe('');
          expect(await attempts(c), 'after a transaction that had it on').toEqual(refused);
          await c.query('commit');
          // Set for the whole session, so it is still on in the next transaction.
          await c.query(`select set_config('erp.ledger_balance', 'on', false)`);
          await begin();
          expect(await attempts(c), 'on for the session').toEqual(refused);
          const rows = await c.query(
            `select debit::int as debit, credit::int as credit, lines from ${tbl(BALANCES)}`,
          );
          expect(rows, 'the balance is unchanged').toEqual([{ debit: 100, credit: 0, lines: 1 }]);
          await c.query('rollback');
        });
      } finally {
        await purgeTenant(tenant);
      }
    });

    it('refuse a write from inside a trigger while the setting is not on, and pass one while it is', async () => {
      const tenant = newTenantId();
      await withTempObjects('client', db.target, async (c) => {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        await c.query('create temporary table posting (tenant uuid, entity uuid, account uuid)');
        await c.query(
          `create function pg_temp.post_balance() returns trigger language plpgsql as $fn$
           begin
             insert into tenant.ledger_balances (tenant_id, legal_entity_id, account_id, month)
             values (new.tenant, new.entity, new.account, '2026-01-01');
             return new;
           end $fn$`,
        );
        await c.query(
          `create trigger post_balance after insert on posting
             for each row execute function pg_temp.post_balance()`,
        );
        const post = () =>
          c.attempt('insert into posting values ($1::uuid, $2::uuid, $3::uuid)', [
            tenant,
            newId(),
            newId(),
          ]);
        const refused = { ok: false, code: DENIED, message: 'LEDGER_BALANCE_WRITE' };
        expect(await post(), 'never set').toEqual(refused);
        for (const value of ['off', '', 'ON']) {
          await c.query(`select set_config('erp.ledger_balance', $1, true)`, [value]);
          expect(await post(), `"${value}"`).toEqual(refused);
        }
        await c.query(BALANCE_ON);
        expect(await post()).toEqual({ ok: true, rows: [] });
      });
    }, 60_000);
  });

  describe(`the three ledger tables together (${db.id})`, () => {
    it('have exactly the named checks of design 3.1', async () => {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = any (array['tenant.rt_ledger_account', 'tenant.ledger_balances',
                                        'tenant.ledger_settings']::regclass[])
              and contype = 'c'`,
        ),
      );
      const named = [
        ...BAD_ACCOUNTS.map(([, , check]) => `${ACCOUNTS}_${check}`),
        ...BAD_BALANCES.map(([, , check]) => `${BALANCES}_${check}`),
        ...BAD_SETTINGS.map(([, , check]) => `${SETTINGS}_${check}`),
      ];
      expect(rows.map((r) => r.name).sort()).toEqual([...new Set(named)].sort());
    });

    it('show a tenant only its own rows, and a purge removes only those', async () => {
      const a = newTenantId();
      const b = newTenantId();
      try {
        for (const tenant of [a, b]) {
          for (const table of TABLES) {
            const row = rowOf(table, tenant);
            const role = table === BALANCES ? 'migrator' : 'client';
            expect(await as(role, tenant, (c) => put(c, table, row), true)).toBe('accepted');
          }
        }
        const seen = (tenant: string) =>
          as('client', tenant, async (c) => {
            const out: unknown[] = [];
            for (const table of TABLES) {
              out.push(await c.query(`select distinct tenant_id from ${tbl(table)}`));
            }
            return out;
          });
        expect(await seen(a)).toEqual(TABLES.map(() => [{ tenant_id: a }]));
        expect(await seen(b)).toEqual(TABLES.map(() => [{ tenant_id: b }]));
        expect(await seen(newTenantId())).toEqual(TABLES.map(() => []));
        await as('client', a, async (c) => {
          for (const table of [ACCOUNTS, SETTINGS] as const) {
            expect(await put(c, table, rowOf(table, b))).toBe(DENIED);
          }
        });
        await purgeTenant(a);
        expect(await seen(a)).toEqual(TABLES.map(() => []));
        expect(await seen(b)).toEqual(TABLES.map(() => [{ tenant_id: b }]));
      } finally {
        await purgeTenant(a);
        await purgeTenant(b);
      }
    });

    it.each(APP_ROLES)('refuse erp_%s to delete an account or a balance', async (role) => {
      const tenant = newTenantId();
      try {
        for (const table of [ACCOUNTS, BALANCES] as const) {
          const row = rowOf(table, tenant);
          expect(await as('migrator', tenant, (c) => put(c, table, row), true)).toBe('accepted');
          await as(role, tenant, async (c) => {
            expect(await run(c, `delete from ${tbl(table)}`)).toBe(DENIED);
            expect(await count(c, table)).toBe(1);
          });
        }
      } finally {
        await purgeTenant(tenant);
      }
    });
  });
}
