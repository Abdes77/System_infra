// The table of what each version of an automation did (TSI1S04, migration 4402):
// `tenant.automation_units`, written as erp_client inside a tenant context. Each check refuses a
// bad row and accepts the value at its limit; one row per unit, version and trial, one per side of
// a trial; another tenant and a connection without a tenant neither see nor write a row.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { automationUnits } from '../src/schema/tenant.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'automation_units';
const ZERO = '00000000-0000-0000-0000-000000000000';
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';

/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** The answers for `rows`, stored one after the other in one transaction that is rolled back. */
const codes = (target: DbTarget, tenant: string, rows: JsonObject[]) =>
  inTenant('client', target, tenant, async (c) => {
    const out: (number | string)[] = [];
    for (const row of rows) out.push(await code(c, row));
    return out;
  });
/** `{"f": "xxx"}` is 9 bytes besides the text, as PostgreSQL prints it. */
const figuresOf = (bytes: number) => ({ f: 'x'.repeat(bytes - 9) });

describe('the checks of tenant.automation_units', () => {
  // Each bad value with the one check it breaks.
  const bad: [string, string, JsonObject][] = [
    ['an empty key', 'key_check', { key: '' }],
    ['a key of 61 characters', 'key_check', { key: `k.${'u'.repeat(59)}` }],
    ['a unit of 0 characters', 'unit_check', { unit: '' }],
    ['a unit of 121 characters', 'unit_check', { unit: 'u'.repeat(121) }],
    ['number 0', 'number_check', { number: 0 }],
    ['an unknown arm', 'arm_check', { arm: 'both', trial_id: newId() }],
    ['the arm new with the zero trial', 'arm_trial_check', { arm: 'new' }],
    ['the arm old with the zero trial', 'arm_trial_check', { arm: 'old' }],
    ['a stage below 0', 'stage_check', { stage: -1 }],
    ['a stage of 5', 'stage_check', { stage: 5 }],
    ['a share below 0', 'share_check', { share: -1 }],
    ['a share of 101', 'share_check', { share: 101 }],
    ['negative runs', 'counts_check', { runs: -1 }],
    ['negative failures', 'counts_check', { failures: -1 }],
    ['negative touches', 'counts_check', { touches: -1 }],
    ['negative mosts', 'counts_check', { mosts: -1 }],
    ['negative tokens', 'counts_check', { tokens: -1 }],
    ['a third quiet reason', 'quiet_check', { quiet: ['stop', 'taken_over', 'other'] }],
    ['figures that are no object', 'figures_check', { figures: [1] }],
    ['figures of 4,097 bytes', 'figures_size', { figures: figuresOf(4097) }],
  ];
  it.each(bad)('refuse %s (%s)', async (_what, name, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, rowOf(tenant, over));
        return c.query(text, params).then(
          () => 'stored',
          (e: unknown) => {
            const { code, constraint_name } = e as { code?: string; constraint_name?: string };
            return { code, constraint_name };
          },
        );
      });
      expect(got, id).toEqual({ code: CHECK, constraint_name: `automation_units_${name}` });
    }
  });

  it('accept the factory row and every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: JsonObject[] = [
      {},
      { key: `k.${'u'.repeat(58)}` },
      { unit: 'u' },
      { unit: 'é'.repeat(120) },
      { trial_id: newId(), arm: 'new', stage: 1, share: 0 },
      { trial_id: newId(), arm: 'old', stage: 4, share: 100 },
      { quiet: [] },
      { quiet: ['stop', 'taken_over'] },
      { runs: 3, failures: 1, touches: 2, mosts: 1, tokens: 5_000_000_000 },
      { figures: figuresOf(4096) },
      { figures: { useful: { value: null, at: '2026-12-24T00:00:00.000Z' } } },
      { last_run: null },
      { last_run: newId() },
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await codes(
        target,
        tenant,
        good.map((over) => rowOf(tenant, over)),
      );
      expect(got, id).toEqual(good.map(() => 1));
    }
  });

  it('give the defaults of the contract: no trial, nothing counted, no last run', async () => {
    const tenant = newTenantId();
    const { trial_id: _, ...row } = rowOf(tenant);
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, row);
        await c.query(text, params);
        return c.query(
          `select trial_id::text as trial_id, arm, stage, share, runs, failures, touches, mosts,
                  quiet, tokens::int as tokens, figures, last_run, began_at = now() as began,
                  updated_at = now() as updated
             from tenant.automation_units`,
        );
      });
      expect(rows, id).toEqual([
        {
          trial_id: ZERO,
          arm: null,
          stage: 0,
          share: null,
          runs: 0,
          failures: 0,
          touches: 0,
          mosts: 0,
          quiet: [],
          tokens: 0,
          figures: {},
          last_run: null,
          began: true,
          updated: true,
        },
      ]);
    }
  });

  it('refuse a null in every column but arm, share and last_run', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const columns = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = 'tenant.automation_units'::regclass and attnum > 0
              and not attisdropped and attname <> 'tenant_id'
            order by attnum`,
        ),
      );
      const names = columns.map((r) => r.name);
      const got = await codes(
        target,
        tenant,
        names.map((name) => rowOf(tenant, { [name]: null })),
      );
      const nullable = ['arm', 'share', 'last_run'];
      expect(got, id).toEqual(names.map((n) => (nullable.includes(n) ? 1 : NOT_NULL)));
      expect(names, id).toHaveLength(17);
    }
  });
});

describe('the keys of tenant.automation_units', () => {
  it('one unit has a row per version, and one per version and trial', async () => {
    const tenant = newTenantId();
    const unit = newId();
    const trial_id = newId();
    const rows = [
      { unit },
      { unit, number: 2 },
      { unit, runs: 1 },
      // It ran before the trial: a new row on either side.
      { unit, trial_id, arm: 'old' },
      { unit, trial_id, arm: 'old', runs: 1 },
      { unit, key: 'k1.other' },
    ].map((over) => rowOf(tenant, over));
    for (const { id, target } of tenantDatabases()) {
      expect(await codes(target, tenant, rows), id).toEqual([1, 1, UNIQUE, 1, UNIQUE, 1]);
    }
  });

  it('in a trial a unit has one row per arm, whatever its number; without an arm the rule rests', async () => {
    const tenant = newTenantId();
    const same = { unit: newId(), trial_id: newId() };
    const rows = [
      { ...same, arm: 'old', number: 1 },
      // The same side once more, with another version.
      { ...same, arm: 'old', number: 3 },
      // A tenant that moves to the new version has two rows.
      { ...same, arm: 'new', number: 2 },
      { ...same, arm: 'new', number: 3 },
      { ...same, arm: 'new', number: 2, trial_id: newId() },
      { ...same, arm: 'new', number: 2, unit: newId() },
      { ...same, arm: 'new', number: 2, key: 'k1.other' },
      { ...same, number: 4 },
      { ...same, number: 5 },
    ].map((over) => rowOf(tenant, over));
    for (const { id, target } of tenantDatabases()) {
      const got = await codes(target, tenant, rows);
      expect(got, id).toEqual([1, UNIQUE, 1, UNIQUE, 1, 1, 1, 1, 1]);
    }
  });

  it('has the indexes that its readers need, each from tenant_id on, and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'automation_units'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.automation_units'::regclass in (conrelid, confrelid)`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')]),
      );
      expect(defs, id).toEqual({
        automation_units_pkey: 'btree (tenant_id, key, unit, number, trial_id)',
        automation_units_arm_key:
          'btree (tenant_id, key, trial_id, unit, arm) WHERE (arm IS NOT NULL)',
        automation_units_began_idx: 'btree (tenant_id, key, began_at)',
        automation_units_updated_idx: 'btree (tenant_id, key, updated_at)',
        automation_units_old_idx: 'btree (tenant_id, began_at)',
      });
      expect(fks, id).toEqual([]);
    }
  });

  it('the Drizzle definition names the columns of the table, with their nulls', async () => {
    const drizzle = getTableConfig(automationUnits).columns.map((c) => ({
      name: c.name,
      type: c.getSQLType(),
      required: c.notNull,
    }));
    for (const { id, target } of tenantDatabases()) {
      const columns = await withConn('migrator', target, (c) =>
        c.query(
          `select attname::text as name, attnotnull as required,
                  format_type(atttypid, atttypmod) as type
             from pg_attribute
            where attrelid = 'tenant.automation_units'::regclass and attnum > 0
              and not attisdropped
            order by attnum`,
        ),
      );
      expect(drizzle, id).toEqual(columns);
    }
  });
});

describe('the isolation of tenant.automation_units', () => {
  it('a row is seen and written only in the context of its tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const same = { unit: newId() };
    const COUNT = 'select count(*)::int as n from tenant.automation_units where unit = $1';
    const UPDATE = `with u as (update tenant.automation_units set runs = runs + 1 where unit = $1
                    returning 1) select count(*)::int as n from u`;
    const DELETE = `with d as (delete from tenant.automation_units where unit = $1 returning 1)
                    select count(*)::int as n from d`;
    for (const { id, target } of tenantDatabases()) {
      /** Read, insert a row of `a`, update and delete, in the context of `tenant`; rolled back. */
      const acts = (role: 'client' | 'admin', tenant: string | null) =>
        inTenant(role, target, tenant, async (c) => [
          await countOrCode(c, COUNT, [same.unit]),
          await code(c, rowOf(a)),
          await countOrCode(c, UPDATE, [same.unit]),
          await countOrCode(c, DELETE, [same.unit]),
        ]);
      try {
        const put = await inTenant('client', target, a, (c) => code(c, rowOf(a, same)), true);
        expect(put, id).toBe(1);
        for (const role of ['client', 'admin'] as const) {
          expect(await acts(role, a), `${id}: ${role}, its tenant`).toEqual([1, 1, 1, 1]);
          expect(await acts(role, b), `${id}: ${role}, another`).toEqual([0, DENIED, 0, 0]);
          expect(await acts(role, null), `${id}: ${role}, none`).toEqual([0, DENIED, 0, 0]);
        }
        // The same unit in another tenant is a row of its own: nobody learns that it exists.
        expect(await codes(target, b, [rowOf(b, same)]), id).toEqual([1]);
      } finally {
        await inTenant(
          'migrator',
          target,
          a,
          (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [a]),
          true,
        );
      }
    }
  });

  it('a restore never rewinds it', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
  });
});
