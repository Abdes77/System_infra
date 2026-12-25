// The three tax tables (migrations 1500 to 1502, docs/design/part-15.md R1), as the app roles:
// each check refuses a bad row, an entity has one settings row and one registration per country,
// region and scheme, tenants never see each other's rows, neither app role can change or delete a
// VAT check, and no table holds a rate. The table-driven isolation suite (K1) reads the tables
// from the catalog as well.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const SETTINGS = 'tax_entity_settings';
const REGISTRATIONS = 'tax_registrations';
const VAT_CHECKS = 'tax_vat_checks';
const TABLES = [SETTINGS, REGISTRATIONS, VAT_CHECKS];
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';

/** The factory's row of `table` for `tenant`, with `over` on top. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row as JsonObject),
  ...over,
});

/** The SQLSTATE of a statement run in a savepoint, or 'accepted'. */
async function run(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

const put = (c: SqlRunner, table: string, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return run(c, text, params);
};

const asClient = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('client', target, tenant, fn);

const US = { country: 'US', region: 'TX', scheme: 'us_sales_tax' };

const BAD_ROWS: [string, string, JsonObject, string][] = [
  [SETTINGS, 'pack_id in upper case', { pack_id: 'SE' }, CHECK],
  [SETTINGS, 'pack_id of one letter', { pack_id: 's' }, CHECK],
  [SETTINGS, 'pack_id of three letters', { pack_id: 'swe' }, CHECK],
  [SETTINGS, 'empty pack_id', { pack_id: '' }, CHECK],
  [SETTINGS, 'null exemption_options', { exemption_options: null }, NOT_NULL],
  [SETTINGS, 'null known_codes', { known_codes: null }, NOT_NULL],
  [REGISTRATIONS, 'country in lower case', { country: 'se' }, CHECK],
  [REGISTRATIONS, 'country of three letters', { country: 'SWE' }, CHECK],
  [REGISTRATIONS, 'empty country', { country: '' }, CHECK],
  [REGISTRATIONS, 'region in lower case', { ...US, region: 'tx' }, CHECK],
  [REGISTRATIONS, 'region of three letters', { ...US, region: 'TEX' }, CHECK],
  [REGISTRATIONS, 'empty region', { ...US, region: '' }, CHECK],
  [REGISTRATIONS, 'a scheme outside the list', { scheme: 'ioss' }, CHECK],
  [REGISTRATIONS, 'us_sales_tax without a region', { ...US, region: null }, CHECK],
  [REGISTRATIONS, 'vat with a region', { country: 'US', region: 'TX' }, CHECK],
  [REGISTRATIONS, 'oss with a region', { scheme: 'oss', region: 'TX' }, CHECK],
  [REGISTRATIONS, 'no valid_from', { valid_from: null }, NOT_NULL],
  [VAT_CHECKS, 'a status outside the list', { status: 'unavailable' }, CHECK],
  [VAT_CHECKS, 'a source outside the list', { source: 'manual' }, CHECK],
  [VAT_CHECKS, 'no checked_at', { checked_at: null }, NOT_NULL],
];

for (const db of tenantDatabases()) {
  describe(`the tax tables as the app roles (${db.id})`, () => {
    it('accepts the rows of the factories, with the defaults of design R1', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        for (const table of TABLES) {
          expect(await put(c, table, rowOf(table, tenant)), table).toBe('accepted');
        }
        expect(await put(c, REGISTRATIONS, rowOf(REGISTRATIONS, tenant, US))).toBe('accepted');
        const settings = await c.query<Record<string, unknown>>(
          `select pack_id, offered_codes, default_sales_code, default_purchase_code,
                  exemption_options, known_codes, version, updated_at = now() as updated_now,
                  updated_by
             from ${tbl(SETTINGS)}`,
        );
        expect(settings).toEqual([
          {
            pack_id: 'xa',
            offered_codes: null,
            default_sales_code: null,
            default_purchase_code: null,
            exemption_options: [],
            known_codes: [],
            version: 1,
            updated_now: true,
            updated_by: null,
          },
        ]);
        const registrations = await c.query<Record<string, unknown>>(
          `select region, vat_number, valid_to, version, created_at = now() as created_now,
                  updated_at = now() as updated_now
             from ${tbl(REGISTRATIONS)} order by region nulls first`,
        );
        const defaults = {
          vat_number: '',
          valid_to: null,
          version: 1,
          created_now: true,
          updated_now: true,
        };
        expect(registrations).toEqual([
          { region: null, ...defaults },
          { region: 'TX', ...defaults },
        ]);
        const checks = await c.query<Record<string, unknown>>(
          `select name, address, request_identifier, requester, checked_by from ${tbl(VAT_CHECKS)}`,
        );
        expect(checks).toEqual([
          { name: '', address: '', request_identifier: '', requester: '', checked_by: null },
        ]);
      });
    });

    it.each(BAD_ROWS)('%s refuses %s', async (table, _name, over, code) => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, table, rowOf(table, tenant, over))).toBe(code);
      });
    });

    it('has exactly the named checks in the catalog, and no foreign key', async () => {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name
             from pg_constraint o join pg_class c on c.oid = o.conrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = any($1::text[]) and o.contype in ('c', 'f')
            order by o.conname`,
          [TABLES],
        ),
      );
      expect(rows.map((r) => r.name)).toEqual([
        'tax_entity_settings_pack_id_check',
        'tax_registrations_country_check',
        'tax_registrations_region_check',
        'tax_registrations_region_scheme_check',
        'tax_registrations_scheme_check',
        'tax_vat_checks_source_check',
        'tax_vat_checks_status_check',
      ]);
    });

    it('has no column named like a rate: rates stay in the country pack', async () => {
      const columns = await withConn('migrator', db.target, (c) =>
        c.query<{ table: string; name: string }>(
          `select table_name::text as table, column_name::text as name
             from information_schema.columns
            where table_schema = 'tenant' and table_name = any($1::text[])`,
          [TABLES],
        ),
      );
      expect([...new Set(columns.map((r) => r.table))].sort()).toEqual(TABLES);
      expect(columns.filter((r) => /rate|percent/i.test(r.name))).toEqual([]);
    });

    it('refuses a second settings row of one entity, and lets the first be updated and deleted', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        const row = rowOf(SETTINGS, tenant);
        expect(await put(c, SETTINGS, row)).toBe('accepted');
        expect(await put(c, SETTINGS, { ...row, pack_id: 'xb' })).toBe(UNIQUE);
        const changed = await c.query<Record<string, unknown>>(
          `update ${tbl(SETTINGS)}
              set offered_codes = '{A,B}', known_codes = '{A,B,C}', version = version + 1
            returning offered_codes, known_codes, version`,
        );
        expect(changed).toEqual([
          { offered_codes: ['A', 'B'], known_codes: ['A', 'B', 'C'], version: 2 },
        ]);
        expect(await run(c, `delete from ${tbl(SETTINGS)}`)).toBe('accepted');
        expect(await c.query(`select pack_id from ${tbl(SETTINGS)}`)).toEqual([]);
      });
    });

    it('refuses a second registration of one key, with a region and with none', async () => {
      const tenant = newTenantId();
      const legalEntityId = newId();
      const registration = (over: JsonObject = {}) =>
        rowOf(REGISTRATIONS, tenant, { legal_entity_id: legalEntityId, ...over });
      await asClient(db.target, tenant, async (c) => {
        // Every row has an id of its own, so only `tax_registrations_key` can refuse one.
        expect(await put(c, REGISTRATIONS, registration())).toBe('accepted');
        expect(await put(c, REGISTRATIONS, registration({ valid_from: '2027-01-01' }))).toBe(
          UNIQUE,
        );
        expect(await put(c, REGISTRATIONS, registration(US))).toBe('accepted');
        expect(await put(c, REGISTRATIONS, registration({ ...US, vat_number: '1' }))).toBe(UNIQUE);
        // Another state, scheme, country or entity is another registration.
        for (const other of [
          { ...US, region: 'CA' },
          { scheme: 'oss' },
          { country: 'DE' },
          { legal_entity_id: newId() },
        ]) {
          expect(await put(c, REGISTRATIONS, registration(other)), JSON.stringify(other)).toBe(
            'accepted',
          );
        }
      });
    });

    it('lets two tenants hold the same entity id and the same ids, and neither sees the other', async () => {
      const a = newTenantId();
      const b = newTenantId();
      const legalEntityId = newId();
      const id = newId();
      // The same keys in both tenants; `mark` is a text column whose value tells them apart.
      const shared: { table: string; ids: JsonObject; mark: string }[] = [
        { table: SETTINGS, ids: { legal_entity_id: legalEntityId }, mark: 'default_sales_code' },
        { table: REGISTRATIONS, ids: { id, legal_entity_id: legalEntityId }, mark: 'vat_number' },
        { table: VAT_CHECKS, ids: { id }, mark: 'name' },
      ];
      try {
        // Committed, so each tenant's read could find the other's row if nothing hid it.
        for (const tenant of [a, b]) {
          for (const { table, ids, mark } of shared) {
            const row = rowOf(table, tenant, { ...ids, [mark]: `of ${tenant}` });
            const code = await inTenant(
              'client',
              db.target,
              tenant,
              (c) => put(c, table, row),
              true,
            );
            expect(code, table).toBe('accepted');
          }
        }
        for (const [tenant, other] of [
          [a, b],
          [b, a],
        ] as const) {
          await asClient(db.target, tenant, async (c) => {
            for (const { table, mark } of shared) {
              const seen = await c.query<Record<string, unknown>>(
                `select tenant_id::text as tenant_id, ${mark} as mark from ${tbl(table)}`,
              );
              expect(seen, table).toEqual([{ tenant_id: tenant, mark: `of ${tenant}` }]);
              expect(await put(c, table, rowOf(table, other)), table).toBe(DENIED);
              if (table === VAT_CHECKS) continue; // no app role can update or delete one at all
              for (const statement of [
                `update ${tbl(table)} set ${mark} = 'taken' where tenant_id = $1::uuid`,
                `delete from ${tbl(table)} where tenant_id = $1::uuid`,
              ]) {
                expect(await c.query(`${statement} returning tenant_id`, [other]), table).toEqual(
                  [],
                );
              }
            }
          });
        }
      } finally {
        await purgeTenant(a);
        await purgeTenant(b);
      }
    });

    it.each(['client', 'admin'] as const)(
      'refuses update and delete of a VAT check for erp_%s',
      async (role) => {
        const tenant = newTenantId();
        const row = rowOf(VAT_CHECKS, tenant);
        await inTenant(role, db.target, tenant, async (c) => {
          expect(await put(c, VAT_CHECKS, row)).toBe('accepted');
          for (const text of [
            `update ${tbl(VAT_CHECKS)} set status = 'invalid'`,
            `update ${tbl(VAT_CHECKS)} set name = 'changed' where id = '${String(row.id)}'`,
            `delete from ${tbl(VAT_CHECKS)}`,
            `delete from ${tbl(VAT_CHECKS)} where id = '${String(row.id)}'`,
          ]) {
            expect(await run(c, text), text).toBe(DENIED);
          }
          const rows = await c.query(`select status, name from ${tbl(VAT_CHECKS)}`);
          expect(rows).toEqual([{ status: 'valid', name: '' }]);
        });
      },
    );
  });
}
