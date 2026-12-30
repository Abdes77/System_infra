// The two tables of US sales tax (migrations 1541, 1542 and 1544, docs/design/part-15.md R5), as the app
// roles: each named check refuses a bad row, a document has one open wait, neither app role can
// delete a wait, and two tenants with the same document and entity never see each other's rows.
// The table-driven isolation suite (K1) reads both tables from the catalog as well.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const WAITS = 'invoicing_tax_waits';
const ACCOUNTS = 'tax_provider_accounts';

const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row as JsonObject),
  ...over,
});

/**
 * 'accepted', or what the statement (run in a savepoint) failed with: the name of the constraint
 * that refused it, else its SQLSTATE.
 */
async function run(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name: name } = e as { code?: unknown; constraint_name?: unknown };
    return String(name ?? code);
  }
}

const put = (c: SqlRunner, table: string, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return run(c, text, params);
};

const asClient = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('client', target, tenant, fn);

const USER = newId();
const ROLE = newId();
const HASH = 'a1'.repeat(32);

/** What is wrong, the columns that make it so, the check (without the table's name) that refuses. */
type Bad = [string, JsonObject, string];

const BAD_WAITS: Bad[] = [
  [
    'a user wait with user and role both set',
    { principal_user_id: USER, principal_role_id: ROLE },
    'principal_check',
  ],
  [
    'a role wait with user and role both set',
    { principal_kind: 'role', principal_user_id: USER, principal_role_id: ROLE },
    'principal_check',
  ],
  ['a user wait with neither set', { principal_user_id: null }, 'principal_check'],
  [
    'a role wait with neither set',
    { principal_kind: 'role', principal_user_id: null },
    'principal_check',
  ],
  [
    'a user wait with only the role set',
    { principal_user_id: null, principal_role_id: ROLE },
    'principal_check',
  ],
  ['a role wait with only the user set', { principal_kind: 'role' }, 'principal_check'],
  ['an empty exchange_rate', { exchange_rate: '' }, 'exchange_rate_check'],
  ['a negative exchange_rate', { exchange_rate: '-1.5' }, 'exchange_rate_check'],
  ['an exchange_rate with a comma', { exchange_rate: '1,5' }, 'exchange_rate_check'],
  ['an exchange_rate that ends with the point', { exchange_rate: '1.' }, 'exchange_rate_check'],
  ['an exchange_rate of 13 digits', { exchange_rate: '1'.repeat(13) }, 'exchange_rate_check'],
  [
    'an exchange_rate of 13 decimals',
    { exchange_rate: `1.${'1'.repeat(13)}` },
    'exchange_rate_check',
  ],
  ['an exchange_rate with a line end', { exchange_rate: '1.5\n' }, 'exchange_rate_check'],
  ['a content_hash of 63 characters', { content_hash: HASH.slice(1) }, 'content_hash_check'],
  ['a content_hash of 65 characters', { content_hash: `${HASH}a` }, 'content_hash_check'],
  ['a content_hash in upper case', { content_hash: HASH.toUpperCase() }, 'content_hash_check'],
  ['an unknown state', { state: 'open' }, 'state_check'],
  ['negative attempts', { attempts: -1 }, 'attempts_check'],
  ['a last_issue over 100 characters', { last_issue: 'x'.repeat(101) }, 'last_issue_length'],
  [
    'an expected total without a currency',
    { expected_total_currency: null },
    'expected_total_pair',
  ],
  ['a currency without an expected total', { expected_total_minor: null }, 'expected_total_pair'],
  ...['usd', 'US', 'USDT', 'USD\n', ''].map(
    (currency): Bad => [
      `the expected currency ${JSON.stringify(currency)}`,
      { expected_total_currency: currency },
      'expected_total_currency_check',
    ],
  ),
];

const BAD_ACCOUNTS: Bad[] = [
  ['an unknown provider', { provider: 'avalara' }, 'provider_check'],
  ['an empty account_ref', { account_ref: '' }, 'account_ref_check'],
  ['an account_ref without its prefix', { account_ref: 'A1b2C3d4E5' }, 'account_ref_check'],
  ['an account_ref of 7 characters', { account_ref: 'acct_1234567' }, 'account_ref_check'],
  [
    'an account_ref of 65 characters',
    { account_ref: `acct_${'a'.repeat(65)}` },
    'account_ref_check',
  ],
  ['an account_ref with a dash', { account_ref: 'acct_1234-5678' }, 'account_ref_check'],
  ['an account_ref with a line end', { account_ref: 'acct_12345678\n' }, 'account_ref_check'],
  ['version 0', { version: 0 }, 'version_check'],
];

for (const db of tenantDatabases()) {
  describe(`invoicing_tax_waits as the app roles (${db.id})`, () => {
    it('accepts the row of the factory, with the defaults of design R5', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        const {
          expected_total_minor: _,
          expected_total_currency: __,
          ...row
        } = rowOf(WAITS, tenant);
        expect(await put(c, WAITS, row)).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select principal_role_id, exchange_rate, state, attempts, last_issue,
                  created_at = now() as created_now, updated_at = now() as updated_now,
                  expected_total_minor, expected_total_currency
             from ${tbl(WAITS)}`,
        );
        expect(rows).toEqual([
          {
            principal_role_id: null,
            exchange_rate: null,
            state: 'waiting',
            attempts: 0,
            last_issue: '',
            created_now: true,
            updated_now: true,
            expected_total_minor: null,
            expected_total_currency: null,
          },
        ]);
      });
    });

    it('accepts the edges of each check', async () => {
      const tenant = newTenantId();
      const edges: JsonObject[] = [
        { principal_kind: 'role', principal_user_id: null, principal_role_id: ROLE },
        { exchange_rate: '0' },
        { exchange_rate: `${'9'.repeat(12)}.${'9'.repeat(12)}` },
        { last_issue: 'x'.repeat(100) },
        { state: 'done' },
        { state: 'failed', attempts: 48 },
        { expected_total_minor: null, expected_total_currency: null },
        { expected_total_minor: 0 },
        { expected_total_minor: 9_007_199_254_740_991 },
      ];
      await asClient(db.target, tenant, async (c) => {
        for (const over of edges) {
          expect(await put(c, WAITS, rowOf(WAITS, tenant, over)), JSON.stringify(over)).toBe(
            'accepted',
          );
        }
      });
    });

    it.each(BAD_WAITS)('refuses %s', async (_name, over, check) => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, WAITS, rowOf(WAITS, tenant, over))).toBe(`${WAITS}_${check}`);
      });
    });

    it('refuses an unknown principal_kind', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        // Both principal checks refuse it; which one PostgreSQL names is not part of the contract.
        expect(await put(c, WAITS, rowOf(WAITS, tenant, { principal_kind: 'job' }))).toMatch(
          /^invoicing_tax_waits_principal_(kind_)?check$/,
        );
      });
    });

    it('refuses a second open wait of one document, and takes a new one once the first is done', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        const first = rowOf(WAITS, tenant);
        const again = () => rowOf(WAITS, tenant, { document_id: String(first.document_id) });
        expect(await put(c, WAITS, first)).toBe('accepted');
        expect(await put(c, WAITS, again())).toBe('invoicing_tax_waits_open_key');
        // Another document of the same tenant may wait at the same time.
        expect(await put(c, WAITS, rowOf(WAITS, tenant))).toBe('accepted');
        const end = `update ${tbl(WAITS)} set state = $2 where id = $1::uuid`;
        expect(await run(c, end, [String(first.id), 'done'])).toBe('accepted');
        const second = again();
        expect(await put(c, WAITS, second)).toBe('accepted');
        // An ended wait cannot be opened again beside the new one; a failed one frees the document.
        expect(await run(c, end, [String(first.id), 'waiting'])).toBe(
          'invoicing_tax_waits_open_key',
        );
        expect(await run(c, end, [String(second.id), 'failed'])).toBe('accepted');
        expect(await put(c, WAITS, again())).toBe('accepted');
        const rows = await c.query(
          `select state from ${tbl(WAITS)} where document_id = $1::uuid order by state`,
          [String(first.document_id)],
        );
        expect(rows).toEqual([{ state: 'done' }, { state: 'failed' }, { state: 'waiting' }]);
      });
    });

    it.each(['client', 'admin'] as const)('refuses delete for erp_%s', async (role) => {
      const tenant = newTenantId();
      const row = rowOf(WAITS, tenant, { state: 'done' });
      await inTenant(role, db.target, tenant, async (c) => {
        expect(await put(c, WAITS, row)).toBe('accepted');
        expect(await run(c, `delete from ${tbl(WAITS)}`)).toBe(DENIED);
        expect(
          await run(c, `delete from ${tbl(WAITS)} where id = $1::uuid`, [String(row.id)]),
        ).toBe(DENIED);
        expect(await c.query(`select id::text as id from ${tbl(WAITS)}`)).toEqual([{ id: row.id }]);
      });
    });
  });

  describe(`tax_provider_accounts as the app roles (${db.id})`, () => {
    it('accepts the row of the factory, with the defaults of design R5', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant))).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select provider, version, updated_at = now() as updated_now, updated_by
             from ${tbl(ACCOUNTS)}`,
        );
        expect(rows).toEqual([
          { provider: 'stripe_tax', version: 1, updated_now: true, updated_by: null },
        ]);
      });
    });

    it.each(BAD_ACCOUNTS)('refuses %s', async (_name, over, check) => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, ACCOUNTS, rowOf(ACCOUNTS, tenant, over))).toBe(`${ACCOUNTS}_${check}`);
      });
    });

    it('holds one account per entity, of 8 to 64 characters, which can be changed and removed', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        const row = rowOf(ACCOUNTS, tenant, { account_ref: 'acct_12345678' });
        expect(await put(c, ACCOUNTS, row)).toBe('accepted');
        expect(await put(c, ACCOUNTS, row)).toBe('tax_provider_accounts_pkey');
        const change = `update ${tbl(ACCOUNTS)} set account_ref = $1, version = version + 1`;
        expect(await run(c, change, [`acct_${'Z'.repeat(64)}`])).toBe('accepted');
        expect(await c.query(`select version from ${tbl(ACCOUNTS)}`)).toEqual([{ version: 2 }]);
        expect(await run(c, `delete from ${tbl(ACCOUNTS)}`)).toBe('accepted');
        expect(await c.query(`select version from ${tbl(ACCOUNTS)}`)).toEqual([]);
      });
    });
  });

  describe(`the US sales tax tables in two tenants (${db.id})`, () => {
    it('take the same document id and entity id, and neither tenant sees the other row', async () => {
      const a = newTenantId();
      const b = newTenantId();
      const same = { document_id: newId(), legal_entity_id: newId() };
      const entity = { legal_entity_id: same.legal_entity_id };
      const waits = {
        [a]: rowOf(WAITS, a, same),
        [b]: rowOf(WAITS, b, same),
      };
      const accounts = {
        [a]: rowOf(ACCOUNTS, a, entity),
        [b]: rowOf(ACCOUNTS, b, entity),
      };
      try {
        // Committed, so each tenant's read could find the other's row if nothing hid it.
        for (const tenant of [a, b]) {
          const codes = await inTenant(
            'client',
            db.target,
            tenant,
            async (c) => [
              await put(c, WAITS, waits[tenant] as JsonObject),
              await put(c, ACCOUNTS, accounts[tenant] as JsonObject),
            ],
            true,
          );
          expect(codes).toEqual(['accepted', 'accepted']);
        }
        for (const [tenant, other] of [
          [a, b],
          [b, a],
        ] as const) {
          for (const role of ['client', 'admin'] as const) {
            await inTenant(role, db.target, tenant, async (c) => {
              expect(
                await c.query(
                  `select tenant_id::text as tenant_id, id::text as id from ${tbl(WAITS)}
                    where document_id = $1::uuid`,
                  [same.document_id],
                ),
              ).toEqual([{ tenant_id: tenant, id: waits[tenant]?.id }]);
              expect(
                await c.query(
                  `select tenant_id::text as tenant_id, account_ref from ${tbl(ACCOUNTS)}
                    where legal_entity_id = $1::uuid`,
                  [same.legal_entity_id],
                ),
              ).toEqual([{ tenant_id: tenant, account_ref: accounts[tenant]?.account_ref }]);
              for (const [table, set] of [
                [WAITS, `state = 'done'`],
                [ACCOUNTS, 'version = 9'],
              ] as const) {
                const changed = await c.query(
                  `update ${tbl(table)} set ${set} where tenant_id = $1::uuid returning tenant_id`,
                  [other],
                );
                expect(changed, table).toEqual([]);
                expect(await put(c, table, rowOf(table, other)), table).toBe(DENIED);
              }
            });
          }
        }
      } finally {
        await purgeTenant(a);
        await purgeTenant(b);
      }
    });

    it('have exactly the named checks in the catalog, and no foreign key', async () => {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid in ('tenant.invoicing_tax_waits'::regclass,
                               'tenant.tax_provider_accounts'::regclass)
              and contype in ('c', 'f')
            order by conname`,
        ),
      );
      expect(rows.map((r) => r.name)).toEqual([
        'invoicing_tax_waits_attempts_check',
        'invoicing_tax_waits_content_hash_check',
        'invoicing_tax_waits_exchange_rate_check',
        'invoicing_tax_waits_expected_total_currency_check',
        'invoicing_tax_waits_expected_total_pair',
        'invoicing_tax_waits_last_issue_length',
        'invoicing_tax_waits_principal_check',
        'invoicing_tax_waits_principal_kind_check',
        'invoicing_tax_waits_state_check',
        'tax_provider_accounts_account_ref_check',
        'tax_provider_accounts_provider_check',
        'tax_provider_accounts_version_check',
      ]);
    });
  });
}
