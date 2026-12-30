// What a platform bills on top of the ads, per day and country (`tenant.ads_platform_fee_days`,
// migration 4116, step TADSS04b, autobuild/SPEC.md Q41.1115 and Q41.1116), written as the app roles
// inside a tenant context: every check of the catalog refuses its wrong value and accepts the values
// at its limits; nothing is filled in for an amount or a rate; tenant B sees, writes and deletes
// nothing of tenant A; `erp_client` may delete and `erp_admin` may not. The columns that 4116 adds to
// older tables are in `ads-accounts-tables.test.ts` and `ads-objects-tables.test.ts`.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'ads_platform_fee_days';
const ROLES: DbRole[] = ['client', 'admin'];

/** The factory's valid row for `tenant`: 100.00 in Austria at 5 %, all of it our cost. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
/** The customer pays 4.99 of the 5.00. */
const PAID = { customer_minor: 499, customer_rate_ppm: 50_000 };

/** 'accepted', or the name of the constraint that refused it (else the SQLSTATE). */
async function tryIn(c: SqlRunner, text: string, params: readonly unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    // postgres.js names the constraint of a refused row in `constraint_name`.
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name ?? String(code);
  }
}
const put = (c: SqlRunner, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(TABLE, row);
  return tryIn(c, text, params);
};

// [constraint without the table's name, what is wrong, the wrong values]
const BAD: [string, string, JsonObject][] = [
  ...['at', 'AUT', '', 'AT\n', 'UNASSIGNED', 'other'].map(
    (country): [string, string, JsonObject] => [
      'country_check',
      `the country ${JSON.stringify(country)}`,
      { country },
    ],
  ),
  ['spend_min', 'a spend below 0', { spend_minor: -1 }],
  ['rate_check', 'a rate below 0', { rate_ppm: -1 }],
  ['rate_check', 'a rate above the whole', { rate_ppm: 1_000_001 }],
  ['fee_min', 'a fee below 0', { fee_minor: -1 }],
  ['currency_check', 'a currency in small letters', { currency: 'eur' }],
  ['customer_together', "the customer's part without its rate", { customer_minor: 1 }],
  ['customer_together', "the customer's rate without its part", { customer_rate_ppm: 1 }],
  ['customer_minor_check', 'a part above the fee', { ...PAID, customer_minor: 501 }],
  ['customer_minor_check', 'a part below 0', { ...PAID, customer_minor: -1 }],
  ['customer_rate_check', 'a rate of 0 for the customer', { ...PAID, customer_rate_ppm: 0 }],
  [
    'customer_rate_check',
    'a rate above the whole for the customer',
    { ...PAID, customer_rate_ppm: 1_000_001 },
  ],
  ['customer_known', 'a part of what no country explains', { ...PAID, country: 'unassigned' }],
  ['customer_known', 'a part where the platform names no country', { ...PAID, known: false }],
];

const GOOD: JsonObject[] = [
  {},
  PAID,
  // The whole fee, and one that was rounded to nothing.
  { ...PAID, customer_minor: 500 },
  { ...PAID, customer_minor: 0, customer_rate_ppm: 1 },
  { fee_minor: 0, customer_minor: 0, customer_rate_ppm: 1_000_000 },
  { country: 'unassigned', known: false, rate_ppm: 1_000_000 },
  { country: 'unassigned' },
  { known: false, rate_ppm: 0, fee_minor: 0, spend_minor: 0 },
  // Far beyond an integer.
  { spend_minor: 1e15, fee_minor: 1e15, customer_minor: 1e15, customer_rate_ppm: 1_000_000 },
];

describe("the checks of the days of a platform's fee", () => {
  it.each(BAD)('%s refuses %s', async (constraint, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) => put(c, rowOf(tenant, over)));
      expect(got, id).toBe(`${TABLE}_${constraint}`);
    }
  });

  it('no check of the catalog is without a case above', async () => {
    const tested = [...new Set(BAD.map(([name]) => `${TABLE}_${name}`))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where contype = 'c' and conrelid = $1::regclass`,
          [`tenant.${TABLE}`],
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(tested);
    }
  });

  it('accept every value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const over of GOOD) out.push(await put(c, rowOf(tenant, over)));
        return out;
      });
      expect(got, id).toEqual(GOOD.map(() => 'accepted'));
    }
  });

  it("refuse an update that leaves a customer's part where none may be", async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        await put(c, rowOf(tenant, PAID));
        const out: string[] = [];
        for (const set of [
          'fee_minor = 498',
          'known = false',
          `country = 'unassigned'`,
          'customer_minor = null',
          'known = false, customer_minor = null, customer_rate_ppm = null',
        ]) {
          out.push(await tryIn(c, `update ${tbl(TABLE)} set ${set}`));
        }
        return out;
      });
      expect(got, id).toEqual([
        `${TABLE}_customer_minor_check`,
        `${TABLE}_customer_known`,
        `${TABLE}_customer_known`,
        `${TABLE}_customer_together`,
        'accepted',
      ]);
    }
  });

  it('fill nothing in: a row needs each amount and rate, and what is left out is null', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rest = await inTenant('client', target, tenant, async (c) => {
        const given = rowOf(tenant);
        for (const column of Object.keys(given).filter((name) => name !== 'tenant_id')) {
          const { [column]: _left, ...row } = given;
          expect(await put(c, row), `${id}: ${column}`).toBe('23502');
        }
        expect(await put(c, given), id).toBe('accepted');
        const [row] = await c.query<{ row: JsonObject }>(
          `select to_jsonb(t) - $1::text[] as row from ${tbl(TABLE)} t
            where created_at is not null and updated_at is not null`,
          [[...Object.keys(given), 'created_at', 'updated_at']],
        );
        return row?.row;
      });
      expect(rest, id).toEqual({ customer_minor: null, customer_rate_ppm: null });
    }
  });

  it('are all validated, those of the older tables too', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o join pg_class c on c.oid = o.conrelid
            where c.relnamespace = 'tenant'::regnamespace and c.relname like 'ads\\_%'
              and not o.convalidated`,
        ),
      );
      expect(rows, id).toEqual([]);
    }
  });
});

describe("isolation, key and rights of the days of a platform's fee", () => {
  it('one row per account, day and country; the key starts with the tenant, no foreign key', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const account_id = newId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const over of [{}, {}, { country: 'unassigned' }, { day: '2030-01-02' }]) {
          out.push(await put(c, rowOf(a, { account_id, ...over })));
        }
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(await put(c, rowOf(b, { account_id })));
        return out;
      });
      expect(got, id).toEqual(['accepted', `${TABLE}_pkey`, 'accepted', 'accepted', 'accepted']);
      const keys = await withConn('migrator', target, (c) =>
        c.query<{ def: string }>(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype in ('p', 'f', 'u')`,
          [`tenant.${TABLE}`],
        ),
      );
      expect(keys, id).toEqual([{ def: 'PRIMARY KEY (tenant_id, account_id, day, country)' }]);
    }
  });

  it.each(ROLES)('erp_%s holds exactly the rights named for it', async (role) => {
    for (const { id, target } of tenantDatabases()) {
      const [row] = await withConn('migrator', target, (c) =>
        c.query<{ held: string }>(
          `select string_agg(v, ',' order by v) as held
             from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                               'TRIGGER']) v
            where has_table_privilege($1, $2, v)`,
          [`erp_${role}`, `tenant.${TABLE}`],
        ),
      );
      expect(row?.held, id).toBe(
        role === 'client' ? 'DELETE,INSERT,SELECT,UPDATE' : 'INSERT,SELECT,UPDATE',
      );
    }
  });

  it.each(ROLES)('erp_%s: tenant B sees, writes and deletes nothing of tenant A', async (role) => {
    const [a, b] = [newTenantId(), newTenantId()];
    const counted = (dml: string) =>
      `with x as (${dml} returning 1) select count(*)::int as n from x`;
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, a, async (c) => {
        const row = rowOf(a, PAID);
        expect(await put(c, row), id).toBe('accepted');
        const as = (tenant: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const reach = async () => [
          await countOrCode(c, `select count(*)::int as n from ${tbl(TABLE)}`),
          await countOrCode(c, counted(`update ${tbl(TABLE)} set customer_minor = 0`)),
          await countOrCode(c, counted(`delete from ${tbl(TABLE)}`)),
        ];
        await as(b);
        const foreign = await reach();
        const planted = await put(c, rowOf(a));
        const { text, params } = insertSql(TABLE, row);
        const upsert = `${text} on conflict on constraint ${TABLE}_pkey do update set fee_minor = 0`;
        const taken = await tryIn(c, upsert, params);
        await as('');
        const none = await reach();
        await as(a);
        const moved = await countOrCode(
          c,
          counted(`update ${tbl(TABLE)} set tenant_id = $1::uuid`),
          [b],
        );
        const kept = await c.query(
          `select fee_minor::int as fee, customer_minor::int as paid from ${tbl(TABLE)}`,
        );
        return { foreign, planted, taken, none, moved, kept, own: await reach() };
      });
      const deleted = (n: number) => (role === 'client' ? n : DENIED);
      expect(got, id).toEqual({
        foreign: [0, 0, deleted(0)],
        planted: DENIED,
        taken: DENIED,
        none: [0, 0, deleted(0)],
        moved: DENIED,
        kept: [{ fee: 500, paid: 499 }],
        own: [1, 1, deleted(1)],
      });
    }
  });

  it('row security is on and forced, with the one policy of protect', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relrowsecurity as "on", c.relforcerowsecurity as forced,
                  (select string_agg(p.polname::text, ',') from pg_policy p
                    where p.polrelid = c.oid) as policies
             from pg_class c where c.oid = $1::regclass`,
          [`tenant.${TABLE}`],
        ),
      );
      expect(rows, id).toEqual([{ on: true, forced: true, policies: 'tenant_isolation' }]);
    }
  });
});
