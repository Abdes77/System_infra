// The table of the country pack applied to each legal entity (migration 1420,
// docs/design/part-14.md P10), as the app roles: each check refuses a bad row, an entity has one
// row, tenants never see each other's rows, and neither app role can delete one. The table-driven
// isolation suite (K1) reads the table from the catalog as well.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const TABLE = 'country_pack_entities';
const CHECK = '23514';
const UNIQUE = '23505';

const applied = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenant).row as JsonObject),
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

const put = (c: SqlRunner, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(TABLE, row);
  return run(c, text, params);
};

const asClient = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('client', target, tenant, fn);

const BAD_ROWS: [string, JsonObject][] = [
  ['pack_id in upper case', { pack_id: 'XA' }],
  ['pack_id of one letter', { pack_id: 'x' }],
  ['pack_id of three letters', { pack_id: 'xab' }],
  ['pack_id with a digit', { pack_id: 'x1' }],
  ['empty pack_id', { pack_id: '' }],
  ['parts that is an array', { parts: [] }],
  ['parts that is a string', { parts: 'chart' }],
];

for (const db of tenantDatabases()) {
  describe(`country_pack_entities as the app roles (${db.id})`, () => {
    it('accepts the row of the factory, with the defaults of design P10', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, applied(tenant))).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select pack_id, pack_version, parts::text as parts, applied_at = now() as applied_now,
                  applied_by, version
             from ${tbl(TABLE)}`,
        );
        expect(rows).toEqual([
          {
            pack_id: 'xa',
            pack_version: '2026-01-01',
            parts: '{}',
            applied_now: true,
            applied_by: null,
            version: 1,
          },
        ]);
      });
    });

    it.each(BAD_ROWS)('refuses %s', async (_name, over) => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, applied(tenant, over))).toBe(CHECK);
      });
    });

    it('has exactly the two named checks in the catalog', async () => {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = 'tenant.country_pack_entities'::regclass and contype = 'c'
            order by conname`,
        ),
      );
      expect(rows.map((r) => r.name)).toEqual([
        'country_pack_entities_pack_id_check',
        'country_pack_entities_parts_check',
      ]);
    });

    it('refuses a second row of one entity, and lets the first be updated', async () => {
      const tenant = newTenantId();
      await asClient(db.target, tenant, async (c) => {
        const row = applied(tenant);
        expect(await put(c, row)).toBe('accepted');
        expect(await put(c, { ...row, pack_id: 'xb' })).toBe(UNIQUE);
        expect(
          await run(
            c,
            `update ${tbl(TABLE)} set pack_version = '2026-07-01', parts = $2::text::jsonb,
                    version = version + 1
              where legal_entity_id = $1::uuid`,
            [String(row.legal_entity_id), '{"chart":"2026-07-01"}'],
          ),
        ).toBe('accepted');
        const rows = await c.query<Record<string, unknown>>(
          `select pack_version, parts->>'chart' as chart, version from ${tbl(TABLE)}`,
        );
        expect(rows).toEqual([{ pack_version: '2026-07-01', chart: '2026-07-01', version: 2 }]);
      });
    });

    it('lets two tenants hold the same legal_entity_id, and neither sees the other', async () => {
      const a = newTenantId();
      const b = newTenantId();
      const legalEntityId = newId();
      const rowOf = (tenant: string, packId: string) =>
        applied(tenant, { legal_entity_id: legalEntityId, pack_id: packId });
      try {
        // Committed, so each tenant's read could find the other's row if nothing hid it.
        for (const [tenant, packId] of [
          [a, 'xa'],
          [b, 'xb'],
        ] as const) {
          const code = await inTenant(
            'client',
            db.target,
            tenant,
            (c) => put(c, rowOf(tenant, packId)),
            true,
          );
          expect(code).toBe('accepted');
        }
        for (const [tenant, other, packId] of [
          [a, b, 'xa'],
          [b, a, 'xb'],
        ] as const) {
          await asClient(db.target, tenant, async (c) => {
            const seen = await c.query<Record<string, unknown>>(
              `select tenant_id::text as tenant_id, pack_id from ${tbl(TABLE)}`,
            );
            expect(seen).toEqual([{ tenant_id: tenant, pack_id: packId }]);
            const changed = await c.query(
              `update ${tbl(TABLE)} set pack_version = 'taken' where tenant_id = $1::uuid
               returning pack_id`,
              [other],
            );
            expect(changed).toEqual([]);
            expect(await put(c, applied(other))).toBe(DENIED);
          });
        }
      } finally {
        await purgeTenant(a);
        await purgeTenant(b);
      }
    });

    it.each(['client', 'admin'] as const)('refuses delete for erp_%s', async (role) => {
      const tenant = newTenantId();
      const row = applied(tenant);
      await inTenant(role, db.target, tenant, async (c) => {
        expect(await put(c, row)).toBe('accepted');
        expect(await run(c, `delete from ${tbl(TABLE)}`)).toBe(DENIED);
        expect(
          await run(c, `delete from ${tbl(TABLE)} where legal_entity_id = $1::uuid`, [
            String(row.legal_entity_id),
          ]),
        ).toBe(DENIED);
        const rows = await c.query(`select pack_id from ${tbl(TABLE)}`);
        expect(rows).toEqual([{ pack_id: 'xa' }]);
      });
    });
  });
}
