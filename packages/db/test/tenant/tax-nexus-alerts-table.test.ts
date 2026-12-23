// The table of the sales tax nexus alerts (migration 1545, docs/design/part-15.md R6), as the app
// roles: every check refuses a bad row, one alert per entity, region and period start in a tenant,
// tenants never meet, no app role deletes an alert, and no column holds an amount or a count.
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const TABLE = 'tax_nexus_alerts';

const alert = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenant).row as JsonObject),
  ...over,
});

/** The SQLSTATE of the statement, or 'accepted'; a failed statement is undone by a savepoint. */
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

/** Each bad row with the name of the one check it breaks. */
const BAD: [string, string, JsonObject][] = [
  ['a region of one letter', 'tax_nexus_alerts_region_check', { region: 'T' }],
  ['a region of three letters', 'tax_nexus_alerts_region_check', { region: 'TEX' }],
  ['a region in lower case', 'tax_nexus_alerts_region_check', { region: 'tx' }],
  ['an empty pack_version', 'tax_nexus_alerts_pack_version_length', { pack_version: '' }],
  [
    'a pack_version over 40 characters',
    'tax_nexus_alerts_pack_version_length',
    { pack_version: 'x'.repeat(41) },
  ],
  [
    'a period that ends before it starts',
    'tax_nexus_alerts_period_check',
    { period_from: '2026-02-01', period_to: '2026-01-31', reached_on: '2026-02-01' },
  ],
  [
    'a day reached before the period',
    'tax_nexus_alerts_reached_check',
    { period_from: '2026-01-01', reached_on: '2025-12-31' },
  ],
  [
    'an acknowledger without a time',
    'tax_nexus_alerts_acknowledged_check',
    { acknowledged_by: newId() },
  ],
];

const REQUIRED = [
  'tenant_id',
  'id',
  'legal_entity_id',
  'region',
  'reached_on',
  'period_from',
  'period_to',
  'pack_version',
  'created_at',
];

const COLUMNS = [
  ['tenant_id', 'uuid', true],
  ['id', 'uuid', true],
  ['legal_entity_id', 'uuid', true],
  ['region', 'text', true],
  ['reached_on', 'date', true],
  ['period_from', 'date', true],
  ['period_to', 'date', true],
  ['pack_version', 'text', true],
  ['notified_at', 'timestamp with time zone', false],
  ['acknowledged_at', 'timestamp with time zone', false],
  ['acknowledged_by', 'uuid', false],
  ['created_at', 'timestamp with time zone', true],
].map(([name, type, required]) => ({ name, type, required }));

for (const db of tenantDatabases()) {
  describe(`tenant.tax_nexus_alerts (${db.id})`, () => {
    const tenant = newTenantId();
    const other = newTenantId();

    it('has exactly the twelve columns of the design, none of them an amount or a count', async () => {
      const columns = await withConn('migrator', db.target, (c) =>
        c.query(
          `select attname::text as name, format_type(atttypid, atttypmod) as type,
                  attnotnull as required
             from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped
            order by attnum`,
          [`tenant.${TABLE}`],
        ),
      );
      expect(columns).toEqual(COLUMNS);
    });

    it('accepts the row of the factory, not yet notified or acknowledged', async () => {
      await inTenant('client', db.target, tenant, async (c) => {
        expect(await put(c, alert(tenant))).toBe('accepted');
        const rows = await c.query(
          `select notified_at, acknowledged_at, acknowledged_by, created_at = now() as now
             from ${tbl(TABLE)}`,
        );
        expect(rows).toEqual([
          { notified_at: null, acknowledged_at: null, acknowledged_by: null, now: true },
        ]);
      });
    });

    it('accepts the edges of each check', async () => {
      await inTenant('client', db.target, tenant, async (c) => {
        const at = '2026-04-01T00:00:00Z';
        const day = '2026-01-01';
        const edges: JsonObject[] = [
          { pack_version: 'x' },
          { pack_version: 'x'.repeat(40) },
          { period_from: day, period_to: day, reached_on: day },
          { acknowledged_at: at },
          { notified_at: at, acknowledged_at: at, acknowledged_by: newId() },
        ];
        for (const over of edges) expect(await put(c, alert(tenant, over))).toBe('accepted');
      });
    });

    it.each(BAD)('refuses %s (%s)', async (_name, constraint, over) => {
      await inTenant('client', db.target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, alert(tenant, over));
        await expect(c.query(text, params)).rejects.toMatchObject({
          code: CHECK,
          constraint_name: constraint,
        });
        await c.query('rollback');
      });
    });

    it.each(REQUIRED.filter((name) => name !== 'tenant_id'))(
      'refuses a row whose %s is null',
      async (name) => {
        await inTenant('client', db.target, tenant, async (c) => {
          expect(await put(c, alert(tenant, { [name]: null }))).toBe(NOT_NULL);
        });
      },
    );

    it('refuses the same entity, region and period start twice in one tenant', async () => {
      await inTenant('client', db.target, tenant, async (c) => {
        const first = alert(tenant);
        const again = { ...first, id: newId(), reached_on: '2026-06-01', pack_version: '2026.2' };
        expect(await put(c, first)).toBe('accepted');
        expect(await put(c, again)).toBe(UNIQUE);
        expect(await put(c, { ...again, region: 'CA' })).toBe('accepted');
        const later = { period_from: '2027-01-01', period_to: '2027-12-31' };
        expect(await put(c, { ...again, id: newId(), ...later, reached_on: '2027-01-01' })).toBe(
          'accepted',
        );
        expect(await put(c, { ...again, id: newId(), legal_entity_id: newId() })).toBe('accepted');
      });
    });

    it('accepts the same key in two tenants, and neither sees or changes the row of the other', async () => {
      // One transaction, so both rows are there at once and nothing is left behind.
      await inTenant('client', db.target, tenant, async (c) => {
        const as = (id: string) => c.query(`select set_config('app.tenant_id', $1, true)`, [id]);
        const mine = alert(tenant);
        const theirs = { ...mine, tenant_id: other };
        expect(await put(c, mine)).toBe('accepted');
        expect(await put(c, theirs)).toBe(DENIED);
        await as(other);
        expect(await put(c, theirs)).toBe('accepted');
        for (const [own, foreign] of [
          [other, tenant],
          [tenant, other],
        ] as const) {
          await as(own);
          const seen = await c.query(`select tenant_id::text as tenant from ${tbl(TABLE)}`);
          expect(seen).toEqual([{ tenant: own }]);
          const changed = await c.query(
            `update ${tbl(TABLE)} set notified_at = now() where tenant_id = $1::uuid returning id`,
            [foreign],
          );
          expect(changed).toEqual([]);
        }
      });
    });

    it.each(['client', 'admin'] as const)(
      'lets erp_%s update an alert but refuses delete',
      async (role) => {
        await inTenant(role, db.target, tenant, async (c) => {
          const row = alert(tenant);
          const id = [String(row.id)];
          expect(await put(c, row)).toBe('accepted');
          const changed = await c.query(
            `update ${tbl(TABLE)} set acknowledged_at = now(), acknowledged_by = id
              where id = $1::uuid returning id::text as id`,
            id,
          );
          expect(changed).toEqual([{ id: row.id }]);
          expect(await run(c, `delete from ${tbl(TABLE)}`)).toBe(DENIED);
          expect(await run(c, `delete from ${tbl(TABLE)} where id = $1::uuid`, id)).toBe(DENIED);
          const [left] = await c.query(`select count(*)::int as n from ${tbl(TABLE)}`);
          expect(left).toEqual({ n: 1 });
        });
      },
    );
  });
}
