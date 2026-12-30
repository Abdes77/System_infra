// K1, the tenant tables: every table of schema `tenant` the catalog lists, in every tenant
// database, as `erp_client` by plain SQL. Rows of tenants A and B come from the row factories of
// packages/db/test/tenant-rows.ts; a table without one fails. Per table: with A's tenant set,
// B's rows are not read, changed, deleted, and no row of B is inserted; with no tenant set, and
// with the empty setting an earlier transaction left, no row is reached; with the setting changed
// in the middle of a transaction, only the new tenant's rows are reached.
import './faults.ts';
import type { DbTarget, SqlRunner } from '@erp/db';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countOrCode, DENIED, insertSql, sameRow, tbl } from '../../../db/test/contract/support.ts';
import { OWN_TABLES } from './own-tables.ts';
import { tenantRows } from './registry.ts';

const SET = `select set_config('app.tenant_id', $1, true)`;
const KEYS = `
  select c.relname::text as name,
         (select string_agg(a.attname::text, ',' order by k.pos)
            from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
            join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary) as key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p')${OWN_TABLES} order by c.relname`;

interface Seeded {
  target: DbTarget;
  db: string;
  /** Picks the row given as $1 by its primary key. */
  row: string;
  mine: string;
  theirs: string;
  /** Why a seeded row is not there; empty when both are. */
  missing: string[];
}

// The catalog is read before the cases are made, so every table gets its own cases.
const catalog = await withConn('migrator', 'tenant', (c) => c.query(KEYS));
const tables = catalog.map((r) => ({ name: String(r.name), key: String(r.key) }));

let a = '';
let b = '';
const seeded = new Map<string, Seeded[]>();

/** Inserts a new row of the factory for `tenant` with its parents; the row as JSON. */
async function insertRow(c: SqlRunner, table: string, tenant: string) {
  const made = tenantRows[table]?.(tenant) ?? { row: {} };
  let answer: number | string = 0;
  for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
    const { text, params } = insertSql(p.table, p.row);
    answer = await countOrCode(c, text, params);
  }
  return { json: JSON.stringify(made.row), answer };
}

beforeAll(async () => {
  a = newTenantId();
  b = newTenantId();
  for (const { id: db, target } of tenantDatabases()) {
    // One connection of the migrator seeds every table; the cases open their own as erp_client.
    await withConn('migrator', target, async (c) => {
      const here = await c.query<{ name: string; key: string }>(KEYS);
      for (const { name, key } of here) {
        if (!tenantRows[name]) continue;
        const row = sameRow(name, key.split(','));
        const missing: string[] = [];
        // Without its row in the table "B's row is not reached" holds for nothing: the row is read
        // back, and a factory whose insert fails or writes nothing makes the table's cases red.
        const seed = async (whose: 'A' | 'B', t: string) => {
          await c.query('begin');
          await c.query(SET, [t]);
          const { json, answer } = await insertRow(c, name, t);
          const n = await countOrCode(c, verbs(name, row).select ?? '', [json]);
          if (n !== 1) missing.push(`${db}: ${whose}'s row: insert ${answer}, read back ${n}`);
          await c.query('commit');
          return json;
        };
        const list = seeded.get(name) ?? [];
        list.push({
          target,
          db,
          row,
          mine: await seed('A', a),
          theirs: await seed('B', b),
          missing,
        });
        seeded.set(name, list);
      }
    });
  }
}, 120_000);
afterAll(async () => {
  for (const tenant of [a, b]) if (tenant) await purgeTenant(tenant);
});

/** Statements that answer `n`, the rows they reached of the row given as $1. */
const counted = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
const verbs = (table: string, row: string): Record<string, string> => ({
  select: `select count(*)::int as n from ${tbl(table)} t where ${row}`,
  update: counted(`update ${tbl(table)} t set tenant_id = t.tenant_id where ${row}`),
  delete: counted(`delete from ${tbl(table)} t where ${row}`),
});
/** Zero rows reached, or refused outright (the client may read audit_log only for its tenant). */
const none = (n: number | string) => n === 0 || n === DENIED;

/**
 * What one table allows that it must not, after `setup` set the tenant (`own`, or null for none):
 * a row of another tenant read, B's row read, changed or deleted, a row inserted for B.
 */
async function reached(
  s: Seeded,
  table: string,
  own: string | null,
  setup: (c: SqlRunner) => Promise<void>,
): Promise<string[]> {
  const found: string[] = [];
  await withConn('client', s.target, async (c) => {
    await setup(c);
    const others = await countOrCode(
      c,
      `select count(*)::int as n from ${tbl(table)} t where t.tenant_id is distinct from $1::uuid`,
      [own],
    );
    if (!none(others)) found.push(`${s.db}: rows of other tenants read: ${others}`);
    for (const [verb, text] of Object.entries(verbs(table, s.row))) {
      const n = await countOrCode(c, text, [s.theirs]);
      if (!none(n)) found.push(`${s.db}: ${verb} of B's row reached ${n}`);
    }
    const inserted = await insertRow(c, table, b);
    if (inserted.answer !== DENIED) {
      found.push(`${s.db}: an insert for B answered ${inserted.answer}`);
    }
    await c.query('rollback');
  });
  return found;
}

describe('the tenant tables, as erp_client', () => {
  for (const { name } of tables) {
    if (!tenantRows[name]) {
      it(`tenant table ${name}: has a row factory in packages/db/test/tenant-rows.ts`, () => {
        expect.fail(`no row factory for tenant.${name}`);
      });
      continue;
    }
    const each = async (fn: (s: Seeded) => Promise<string[]>) => {
      const found: string[] = [];
      for (const s of seeded.get(name) ?? []) found.push(...(await fn(s)));
      expect(seeded.get(name)?.length ?? 0, 'seeded in every tenant database').toBe(
        tenantDatabases().length,
      );
      expect(
        (seeded.get(name) ?? []).flatMap((s) => s.missing),
        "A's and B's rows were seeded",
      ).toEqual([]);
      expect(found).toEqual([]);
    };

    it(`tenant table ${name}: with A's tenant set, B's rows are not read, changed, deleted or added to`, async () => {
      await each((s) =>
        reached(s, name, a, async (c) => {
          await c.query('begin');
          await c.query(SET, [a]);
        }),
      );
    });

    it(`tenant table ${name}: with no tenant set, no row is reached`, async () => {
      await each((s) =>
        reached(s, name, null, async (c) => {
          await c.query('begin');
        }),
      );
    });

    it(`tenant table ${name}: with the empty setting an earlier transaction left, no row is reached`, async () => {
      await each((s) =>
        reached(s, name, null, async (c) => {
          for (const text of ['begin', SET, 'commit']) {
            await c.query(text, text === SET ? [b] : []);
          }
          const [setting] = await c.query(`select current_setting('app.tenant_id', true) as v`);
          if (setting?.v !== '') throw new Error(`the setting is ${setting?.v}, not empty`);
          await c.query('begin');
        }),
      );
    });

    it(`tenant table ${name}: with the setting changed in the middle of a transaction, only the new tenant's rows are reached`, async () => {
      await each(async (s) => {
        const found: string[] = [];
        await withConn('client', s.target, async (c) => {
          await c.query('begin');
          await c.query(SET, [a]);
          const select = verbs(name, s.row).select ?? '';
          const before = await countOrCode(c, select, [s.mine]);
          if (before !== 1 && before !== DENIED) found.push(`${s.db}: A's own row read ${before}`);
          // To a tenant without rows: neither A's row nor B's is reached any more.
          await c.query(SET, [newTenantId()]);
          for (const [verb, text] of Object.entries(verbs(name, s.row))) {
            for (const [whose, row] of [
              ['A', s.mine],
              ['B', s.theirs],
            ] as const) {
              const n = await countOrCode(c, text, [row]);
              if (!none(n))
                found.push(`${s.db}: after the change, ${verb} of ${whose}'s row reached ${n}`);
            }
          }
          // To the empty setting: nothing either.
          await c.query(SET, ['']);
          const n = await countOrCode(c, select, [s.mine]);
          if (!none(n)) found.push(`${s.db}: with the setting emptied, A's row read ${n}`);
          // To B: A's row is gone, only B's is there.
          await c.query(SET, [b]);
          const mine = await countOrCode(c, select, [s.mine]);
          if (!none(mine)) found.push(`${s.db}: with B set, A's row read ${mine}`);
          await c.query('rollback');
        });
        return found;
      });
    });
  }
});
