// The invoicing settings of the legal entities (T15IS02a, docs/design/part-15.md 3.3, tenant
// migration 1521), as erp_client inside a tenant context: the defaults, one case per check, one row
// per entity and tenant, and no way from one tenant to the row of another. Every case runs in a
// transaction that is rolled back, with tenant ids of this file. The table-driven suites (K1, the
// restore manifest) read the table from the catalog and cover the rest.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { invoicingSettings } from '../src/schema/tenant.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const NOT_NULL = '23502';
const UNIQUE = '23505';
const TABLE = 'invoicing_settings';

/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
/** Inserts `row` in a savepoint: 1 or the SQLSTATE. */
const put = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Runs a statement without `returning` in a savepoint: the number of rows it hit, or the SQLSTATE. */
const hit = (c: SqlRunner, text: string, params: unknown[] = []) =>
  countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
const enter = (c: SqlRunner, tenant: string) =>
  c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);

const account = (n: number): JsonObject => ({ kind: 'bankgiro', account: `555-000${n}` });
const accounts = (n: number): JsonObject[] => Array.from({ length: n }, (_, i) => account(i));

const BAD: [string, JsonObject, string][] = [
  ['366 days', { payment_terms_days: 366 }, 'terms_check'],
  ['-1 days', { payment_terms_days: -1 }, 'terms_check'],
  ['four accounts', { accounts: accounts(4) }, 'accounts_check'],
  ['an object as accounts', { accounts: account(1) }, 'accounts_check'],
  ['a text as accounts', { accounts: 'SE00' }, 'accounts_check'],
  ['an array as footer', { footer: [] }, 'footer_check'],
  ['a text as footer', { footer: 'Thank you' }, 'footer_check'],
  ['a peppol_id of 65 characters', { peppol_id: 'x'.repeat(65) }, 'peppol_length'],
  ['a sender_id of 201 characters', { sender_id: 'x'.repeat(201) }, 'sender_length'],
  ['version 0', { version: 0 }, 'version_check'],
];

for (const db of tenantDatabases()) {
  describe(`tenant.invoicing_settings as erp_client (${db.id})`, () => {
    it('has the defaults of design 3.3', async () => {
      const tenant = newTenantId();
      const row = rowOf(tenant);
      expect(Object.keys(row).sort()).toEqual(['legal_entity_id', 'tenant_id']);
      await inTenant('client', db.target, tenant, async (c) => {
        expect(await put(c, row)).toBe(1);
        const [got] = await c.query<Record<string, unknown>>(
          `select to_jsonb(t) - 'updated_at' as row, updated_at = now() as fresh from ${tbl(TABLE)} t`,
        );
        expect(got).toEqual({
          row: {
            ...row,
            payment_terms_days: 30,
            accounts: [],
            ocr: false,
            peppol_id: '',
            print_page_id: null,
            email_page_id: null,
            sender_id: '',
            footer: {},
            version: 1,
            updated_by: null,
          },
          fresh: true,
        });
      });
    });

    it('accepts the edges of each check', async () => {
      const tenant = newTenantId();
      await inTenant('client', db.target, tenant, async (c) => {
        for (const over of [
          { payment_terms_days: 0, accounts: accounts(1) },
          { payment_terms_days: 365, accounts: accounts(3), ocr: true },
          { peppol_id: 'x'.repeat(64), sender_id: 'x'.repeat(200) },
          { footer: { en: 'Thank you' }, version: 2, updated_by: newId() },
          { print_page_id: newId(), email_page_id: newId() },
        ]) {
          expect(await put(c, rowOf(tenant, over))).toBe(1);
        }
      });
    });

    it.each(BAD)('refuses %s, on insert and on update', async (_name, over, constraint) => {
      const tenant = newTenantId();
      await inTenant('client', db.target, tenant, async (c) => {
        expect(await put(c, rowOf(tenant, over))).toBe(CHECK);
        expect(await put(c, rowOf(tenant))).toBe(1);
        const [column] = Object.keys(over);
        const set = `update ${tbl(TABLE)} set ${column} =
          (jsonb_populate_record(null::${tbl(TABLE)}, $1::jsonb)).${column}`;
        const params = [JSON.stringify(over)];
        expect(await hit(c, set, params)).toBe(CHECK);
        // The check that refuses is the one of this column, not another one by accident.
        await expect(c.query(set, params)).rejects.toMatchObject({
          constraint_name: `${TABLE}_${constraint}`,
        });
      });
    });

    it('refuses a missing entity and an SQL null in a column with a default', async () => {
      const tenant = newTenantId();
      await inTenant('client', db.target, tenant, async (c) => {
        for (const column of ['legal_entity_id', 'accounts', 'footer', 'payment_terms_days']) {
          expect(await put(c, rowOf(tenant, { [column]: null })), column).toBe(NOT_NULL);
        }
      });
    });

    it('holds one row per entity and tenant', async () => {
      const a = newTenantId();
      const b = newTenantId();
      const entity = newId();
      await inTenant('client', db.target, a, async (c) => {
        expect(await put(c, rowOf(a, { legal_entity_id: entity }))).toBe(1);
        expect(await put(c, rowOf(a, { legal_entity_id: entity, version: 2 }))).toBe(UNIQUE);
        expect(await put(c, rowOf(a))).toBe(1);
        await enter(c, b);
        expect(await put(c, rowOf(b, { legal_entity_id: entity }))).toBe(1);
      });
    });

    it('lets a tenant change and delete its own row', async () => {
      const tenant = newTenantId();
      await inTenant('client', db.target, tenant, async (c) => {
        expect(await put(c, rowOf(tenant))).toBe(1);
        expect(await hit(c, `update ${tbl(TABLE)} set version = version + 1`)).toBe(1);
        expect(await hit(c, `delete from ${tbl(TABLE)}`)).toBe(1);
      });
    });

    it("tenant A neither reads nor writes B's row, and cannot insert one for B", async () => {
      const a = newTenantId();
      const b = newTenantId();
      const row = rowOf(b, { sender_id: 'of-b' });
      const id = String(row.legal_entity_id);
      await inTenant('client', db.target, b, async (c) => {
        expect(await put(c, row)).toBe(1);
        await enter(c, a);
        expect(await countOrCode(c, `select count(*)::int as n from ${tbl(TABLE)}`)).toBe(0);
        const where = 'where legal_entity_id = $1::uuid';
        expect(await hit(c, `update ${tbl(TABLE)} set ocr = true ${where}`, [id])).toBe(0);
        expect(await hit(c, `delete from ${tbl(TABLE)} ${where}`, [id])).toBe(0);
        expect(await put(c, rowOf(b))).toBe(DENIED);
        // Nor does A hand a row of its own to B.
        expect(await put(c, rowOf(a))).toBe(1);
        expect(await hit(c, `update ${tbl(TABLE)} set tenant_id = $1::uuid`, [b])).toBe(DENIED);
        await enter(c, b);
        const rows = await c.query(`select legal_entity_id, sender_id, ocr from ${tbl(TABLE)}`);
        expect(rows.map((r) => ({ ...r }))).toEqual([
          { legal_entity_id: id, sender_id: 'of-b', ocr: false },
        ]);
      });
    });

    it('the Drizzle table names the columns, the checks and the key of the catalog', async () => {
      const table = getTableConfig(invoicingSettings);
      await inTenant('client', db.target, newTenantId(), async (c) => {
        const columns = await c.query<{ name: string; required: boolean }>(
          `select attname::text as name, attnotnull as required from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum`,
          [tbl(TABLE)],
        );
        expect(table.columns.map((x) => ({ name: x.name, required: x.notNull }))).toEqual(
          columns.map((x) => ({ ...x })),
        );
        const checks = await c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = $1::regclass and contype = 'c' order by conname`,
          [tbl(TABLE)],
        );
        expect(table.checks.map((x) => x.name).sort()).toEqual(checks.map((x) => x.name).sort());
        const [key] = await c.query<{ def: string }>(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'p'`,
          [tbl(TABLE)],
        );
        expect(key?.def).toBe('PRIMARY KEY (tenant_id, legal_entity_id)');
        const [k] = table.primaryKeys;
        expect(k?.columns.map((x) => x.name)).toEqual(['tenant_id', 'legal_entity_id']);
      });
    });
  });
}
