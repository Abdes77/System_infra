// The two tables of automatic posting (part 18, migrations 1810 and 1811, docs/design/part-18.md
// 3.2 and L4), as the app roles: every check refuses a bad row, one source has one row per tenant,
// a posting cannot be deleted by either app role, the defaults, the Drizzle names against the
// catalog, and the index the lists of failed and skipped postings read. Every transaction is
// rolled back. The cross-tenant proof is the table-driven isolation suite (K1), which reads these
// tables from the catalog.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { ledgerPostings, ledgerTaxAccounts } from '../../src/schema/tenant.ts';
import { newTenantId, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

const taxAccount = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows.ledger_tax_accounts?.(tenant).row as JsonObject),
  ...over,
});
const posting = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows.ledger_postings?.(tenant).row as JsonObject),
  ...over,
});

interface Refusal {
  code: string;
  constraint?: string;
}

/** 'accepted', or the SQLSTATE and constraint it failed with; undone by a savepoint. */
async function attempt(
  c: SqlRunner,
  text: string,
  params: unknown[] = [],
): Promise<'accepted' | Refusal> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name: constraint } = e as {
      code?: unknown;
      constraint_name?: string;
    };
    return { code: String(code), ...(constraint ? { constraint } : {}) };
  }
}

const put = (c: SqlRunner, table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return attempt(c, text, params);
};

const asClient = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('client', target, tenant, fn);

const BAD_TAX_ACCOUNTS: [string, string, JsonObject][] = [
  ['pack_id in upper case', 'ledger_tax_accounts_pack_id_check', { pack_id: 'XA' }],
  ['pack_id of three letters', 'ledger_tax_accounts_pack_id_check', { pack_id: 'xab' }],
  ['tax_code in lower case', 'ledger_tax_accounts_tax_code_check', { tax_code: 'xa_std' }],
  ['empty tax_code', 'ledger_tax_accounts_tax_code_check', { tax_code: '' }],
  ['tax_code of 13 characters', 'ledger_tax_accounts_tax_code_check', { tax_code: 'A'.repeat(13) }],
];

const BAD_POSTINGS: [string, string, JsonObject][] = [
  ['source in upper case', 'ledger_postings_source_check', { source: 'Invoice' }],
  ['source that starts with _', 'ledger_postings_source_check', { source: '_invoice' }],
  ['source of 31 characters', 'ledger_postings_source_check', { source: 'a'.repeat(31) }],
  ['an unknown state', 'ledger_postings_state_check', { state: 'pending' }],
  ['detail that is an array', 'ledger_postings_detail_check', { detail: [] }],
  ['detail that is a string', 'ledger_postings_detail_check', { detail: 'role' }],
  ['posted without an entry', 'ledger_postings_entry_check', { state: 'posted' }],
  ['failed with an entry', 'ledger_postings_entry_check', { entry_id: newId() }],
  ['skipped with an entry', 'ledger_postings_entry_check', { state: 'skipped', entry_id: newId() }],
];

for (const db of tenantDatabases()) {
  describe(`the tables of automatic posting (${db.id})`, () => {
    const tenant = newTenantId();
    const other = newTenantId();

    it('accepts a row of each factory, with the defaults of design 3.2', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant))).toBe('accepted');
        expect(await put(c, 'ledger_postings', posting(tenant))).toBe('accepted');
        const [a] = await c.query<Record<string, unknown>>(
          `select pack_id, tax_code, output_account_id, input_account_id, reverse_output_account_id,
                  reverse_input_account_id, sales_account_id, version,
                  updated_at = now() as updated_now, updated_by
             from ${tbl('ledger_tax_accounts')}`,
        );
        expect(a).toEqual({
          pack_id: 'xa',
          tax_code: 'XA_STD',
          output_account_id: null,
          input_account_id: null,
          reverse_output_account_id: null,
          reverse_input_account_id: null,
          sales_account_id: null,
          version: 1,
          updated_now: true,
          updated_by: null,
        });
        const [p] = await c.query<Record<string, unknown>>(
          `select document_id, legal_entity_id, source_date, state, entry_id,
                  receivable_base::text as receivable_base, issue, detail::text as detail, attempts,
                  created_at = now() as created_now, updated_at = now() as updated_now, updated_by
             from ${tbl('ledger_postings')}`,
        );
        expect(p).toEqual({
          document_id: null,
          legal_entity_id: null,
          source_date: null,
          state: 'failed',
          entry_id: null,
          receivable_base: '0',
          issue: '',
          detail: '{}',
          attempts: 0,
          created_now: true,
          updated_now: true,
          updated_by: null,
        });
      });
    });

    it('accepts the edges of each check', async () => {
      await asClient(db.target, tenant, async (c) => {
        for (const over of [{ tax_code: 'A' }, { tax_code: 'OSS_DE_19_X9' }, { pack_id: 'se' }])
          expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant, over))).toBe('accepted');
        const edges: JsonObject[] = [
          { source: 'a' },
          { source: `a${'_'.repeat(29)}` },
          { state: 'posted', entry_id: newId(), receivable_base: -125_00 },
          { state: 'skipped', issue: 'zero_total', detail: { role: 'receivable' } },
        ];
        for (const over of edges)
          expect(await put(c, 'ledger_postings', posting(tenant, over))).toBe('accepted');
      });
    });

    it.each(BAD_TAX_ACCOUNTS)('refuses a tax account row with %s', async (_n, constraint, over) => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant, over))).toEqual({
          code: CHECK,
          constraint,
        });
      });
    });

    it.each(BAD_POSTINGS)('refuses a posting with %s', async (_n, constraint, over) => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'ledger_postings', posting(tenant, over))).toEqual({
          code: CHECK,
          constraint,
        });
      });
    });

    it('refuses to mark a failed posting posted without its entry', async () => {
      await asClient(db.target, tenant, async (c) => {
        await put(c, 'ledger_postings', posting(tenant));
        const mark = `update ${tbl('ledger_postings')} set state = 'posted', entry_id = $1::uuid`;
        expect(await attempt(c, mark, [null])).toEqual({
          code: CHECK,
          constraint: 'ledger_postings_entry_check',
        });
        expect(await attempt(c, mark, [newId()])).toBe('accepted');
      });
    });

    it('refuses a second row of one key', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant))).toBe('accepted');
        expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant))).toMatchObject({
          code: UNIQUE,
        });
        const source_id = newId();
        expect(await put(c, 'ledger_postings', posting(tenant, { source_id }))).toBe('accepted');
        expect(await put(c, 'ledger_postings', posting(tenant, { source_id }))).toEqual({
          code: UNIQUE,
          constraint: 'ledger_postings_source_key',
        });
        const second = posting(tenant, { source_id, source: 'payment' });
        expect(await put(c, 'ledger_postings', second)).toBe('accepted');
      });
    });

    it('lets two tenants hold the same source, and shows neither the row of the other', async () => {
      const source_id = newId();
      const ofA = posting(tenant, { source_id });
      const ofB = posting(other, { source_id });
      // One transaction, so both rows are there at once and nothing stays behind.
      await asClient(db.target, tenant, async (c) => {
        const become = (id: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [id]);
        const seen = async () =>
          (
            await c.query<{ id: string }>(
              `select id::text as id from ${tbl('ledger_postings')} where source_id = $1::uuid`,
              [source_id],
            )
          ).map((r) => r.id);
        expect(await put(c, 'ledger_postings', ofA)).toBe('accepted');
        expect(await put(c, 'ledger_postings', posting(other))).toEqual({ code: DENIED });
        await become(other);
        expect(await seen()).toEqual([]);
        expect(await put(c, 'ledger_postings', ofB)).toBe('accepted');
        expect(await seen()).toEqual([ofB.id]);
        await become(tenant);
        expect(await seen()).toEqual([ofA.id]);
      });
    });

    it.each(['client', 'admin'] as const)(
      'refuses delete on ledger_postings for erp_%s, and allows it on ledger_tax_accounts',
      async (role) => {
        await inTenant(role, db.target, tenant, async (c) => {
          expect(await put(c, 'ledger_postings', posting(tenant))).toBe('accepted');
          expect(await attempt(c, `delete from ${tbl('ledger_postings')}`)).toEqual({
            code: DENIED,
          });
          expect(
            await attempt(c, `update ${tbl('ledger_postings')} set attempts = attempts + 1`),
          ).toBe('accepted');
          const rows = await c.query<{ attempts: number }>(
            `select attempts from ${tbl('ledger_postings')}`,
          );
          expect(rows).toEqual([{ attempts: 1 }]);
          expect(await put(c, 'ledger_tax_accounts', taxAccount(tenant))).toBe('accepted');
          expect(await attempt(c, `delete from ${tbl('ledger_tax_accounts')}`)).toBe('accepted');
        });
      },
    );

    it.each(['failed', 'skipped'])(
      'reads the list of %s postings from the state index',
      async (state) => {
        await asClient(db.target, tenant, async (c) => {
          await put(c, 'ledger_postings', posting(tenant, { state }));
          await c.query('set local enable_seqscan = off');
          const plan = await c.query<{ 'QUERY PLAN': unknown }>(
            `explain (format json)
           select id from ${tbl('ledger_postings')}
            where state = $1 and state <> 'posted' order by updated_at, id`,
            [state],
          );
          const text = JSON.stringify(plan[0]?.['QUERY PLAN']);
          expect(text).toContain('"Index Name":"ledger_postings_state_idx"');
          // The index gives the order of the list too.
          expect(text).not.toContain('"Node Type":"Sort"');
        });
      },
    );

    it('describes to Drizzle the columns, checks and indexes the catalog has', async () => {
      for (const table of [ledgerTaxAccounts, ledgerPostings]) {
        const config = getTableConfig(table);
        const [row] = await withConn('migrator', db.target, (c) =>
          c.query<{ columns: string[]; checks: string[]; indexes: string[] }>(
            `select
               (select json_agg(a.attname::text order by a.attnum) from pg_attribute a
                 where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped) as columns,
               (select json_agg(k.conname::text order by k.conname::text collate "C")
                  from pg_constraint k where k.conrelid = t.oid and k.contype = 'c') as checks,
               (select coalesce(json_agg(i.indexrelid::regclass::text
                                order by i.indexrelid::regclass::text collate "C"), '[]'::json)
                  from pg_index i where i.indrelid = t.oid and not i.indisprimary) as indexes
               from (select $1::regclass::oid as oid) t`,
            [`tenant.${config.name}`],
          ),
        );
        expect(row?.columns, config.name).toEqual(config.columns.map((x) => x.name));
        expect(row?.checks, config.name).toEqual(config.checks.map((x) => x.name).sort());
        const named = [
          ...config.indexes.map((x) => x.config.name),
          ...config.uniqueConstraints.map((x) => x.name),
        ];
        expect(row?.indexes, config.name).toEqual(named.map((x) => `tenant.${x}`).sort());
      }
    });
  });
}
