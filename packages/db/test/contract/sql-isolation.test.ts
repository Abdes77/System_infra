// Frozen contract test: docs/contracts/tenancy.md §2.4 (R28, R29). By plain SQL, on every table
// the catalog lists in schema `tenant`: no rows without a tenant, and no read, insert, update
// or delete of another tenant's rows although their ids are known. Rows come from the registry
// packages/db/test/tenant-rows.ts; a table without an entry fails the suite.
// Each context runs in cases of SLICE tables, so a new table makes a new case, never a longer one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, SqlRunner } from '../../src/contract.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import { countOrCode, DENIED, insertSql, inTenant, sameRow, tbl } from './support.ts';

const REQUIRED = ['audit_log', 'files', 'outbox', 'user_roles'];
const KEYS = `
  select c.relname::text as name,
         (select string_agg(a.attname::text, ',' order by k.pos)
            from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
            join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary) as key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by c.relname`;
const SETTING = `select current_setting('app.tenant_id', true) as value`;
const SET = `select set_config('app.tenant_id', $1, true)`;

// One table with a row of tenant A (`mine`) and one of tenant B (`theirs`), both as JSON.
type Seeded = {
  db: string;
  target: DbTarget;
  table: string;
  row: string;
  mine: string;
  theirs: string;
};
// The owner may do everything, so it gets exact answers; erp_client may also be refused.
const roles: DbRole[] = ['client', 'migrator'];
// Seeded tables per case: about 0.4 s where a table and role take 9 ms, 1 s where they take 24.
const SLICE = 20;
// The slices are made before the catalog is read. Only a table with a factory is seeded, once per
// database, so this many slices always hold them all; the case after the slices proves it.
const SLICES = Math.ceil((Object.keys(tenantRows).length * tenantDatabases().length) / SLICE);
// Statements that answer `n`, the number of rows they reached; $1 picks one row by its key.
const counted = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
const reach = (s: Seeded): Record<string, string> => ({
  read: `select count(*)::int as n from ${tbl(s.table)} t where ${s.row}`,
  update: counted(`update ${tbl(s.table)} t set tenant_id = t.tenant_id where ${s.row}`),
  delete: counted(`delete from ${tbl(s.table)} t where ${s.row}`),
});

describe('plain SQL on schema tenant', () => {
  let a = '';
  let b = '';
  const seeded: Seeded[] = [];
  const unregistered: string[] = [];
  const insert = async (
    c: SqlRunner,
    table: string,
    tenant: string,
  ): Promise<[string, unknown]> => {
    const made = tenantRows[table]?.(tenant) ?? { row: {} };
    let answer: unknown;
    for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
      const { text, params } = insertSql(p.table, p.row);
      answer = await countOrCode(c, text, params);
    }
    return [JSON.stringify(made.row), answer];
  };

  beforeAll(async () => {
    a = newTenantId();
    b = newTenantId();
    for (const { id: db, target } of tenantDatabases()) {
      const tables = await withConn('migrator', target, (c) => c.query(KEYS));
      for (const { name, key } of tables as { name: string; key: string }[]) {
        if (!tenantRows[name]) unregistered.push(name);
        if (!tenantRows[name]) continue;
        const seed = (t: string) =>
          inTenant('migrator', target, t, (c) => insert(c, name, t), true);
        const [[mine], [theirs]] = [await seed(a), await seed(b)];
        seeded.push({ db, target, table: name, row: sameRow(name, key.split(',')), mine, theirs });
      }
    }
  });
  afterAll(async () => {
    for (const tenant of [a, b]) if (tenant) await purgeTenant(tenant);
  });

  it('covers every table of the catalog, the four base tables among them (§2.3, R28)', () => {
    expect(unregistered, 'tables without a factory in packages/db/test/tenant-rows.ts').toEqual([]);
    for (const { id } of tenantDatabases()) {
      const tables = seeded.filter((s) => s.db === id).map((s) => s.table);
      expect(tables, `database ${id}`).toEqual(expect.arrayContaining(REQUIRED));
    }
  });

  // One committed transaction with a tenant set, as a pooled connection has behind it.
  const serve = async (c: SqlRunner, tenant: string) => {
    for (const text of ['begin', SET, 'commit']) await c.query(text, text === SET ? [tenant] : []);
  };
  // [the tenant set, what the connection did before]
  const contexts: [string, () => string | null, boolean][] = [
    ['no tenant set, on a fresh connection', () => null, false],
    ['no tenant set, on a connection that just served a tenant', () => null, true],
    ['tenant A set', () => a, false],
    ['a tenant without rows set', () => newTenantId(), false],
  ];
  // What one case runs: the seeded tables of its slice, each as both roles.
  const work = (slice: number) =>
    seeded
      .slice(slice * SLICE, (slice + 1) * SLICE)
      .flatMap((s) => roles.map((role) => ({ ...s, role })));
  // [the context, the places of the slice in the seeded list, the slice, the context's own two]
  type Case = [string, string, number, () => string | null, boolean];
  const cases = contexts.flatMap(([context, id, served]) =>
    Array.from({ length: SLICES }, (_, slice): Case => {
      const places = `${slice * SLICE + 1} to ${(slice + 1) * SLICE}`;
      return [context, places, slice, id, served];
    }),
  );
  it.each(cases)(
    'with %s, only rows of that tenant are reached (§2.4, R29), tables %s',
    async (_c, _places, slice, id, served) => {
      const tenant = id();
      const found: string[] = [];
      const todo = work(slice);
      // Only a slice that starts beyond the last seeded table may be empty.
      expect(todo.length > 0, `slice ${slice} of ${seeded.length} seeded tables has work`).toBe(
        slice * SLICE < seeded.length,
      );
      for (const s of todo) {
        const is = (n: unknown, want: number) =>
          n === want || (s.role === 'client' && n === DENIED);
        const say = (what: string) =>
          found.push(`${s.db}: tenant.${s.table} as ${s.role}: ${what}`);
        await withConn(s.role, s.target, async (c) => {
          if (served) await serve(c, b);
          await c.query('begin');
          if (tenant) await c.query(SET, [tenant]);
          // After serving a tenant the setting is an empty string, not null: no rows and no error.
          const [setting] = await c.query(SETTING);
          if (setting?.value !== (tenant ?? (served ? '' : null))) say(`setting ${setting?.value}`);
          const total = await countOrCode(c, `select count(*)::int as n from ${tbl(s.table)}`);
          if (tenant !== a && !is(total, 0)) say(`a read of the whole table gave ${total}`);
          const own = await countOrCode(c, reach(s).read ?? '', [s.mine]);
          if (!is(own, tenant === a ? 1 : 0)) say(`a read of the row of tenant A gave ${own}`);
          for (const [verb, text] of Object.entries(reach(s))) {
            const n = await countOrCode(c, text, [s.theirs]);
            if (!is(n, 0)) say(`${verb} of the row of tenant B gave ${n}`);
          }
          const [, inserted] = await insert(c, s.table, b);
          if (inserted !== DENIED) say(`an insert for tenant B answered ${inserted}`);
          const move = `update ${tbl(s.table)} t set tenant_id = $2::uuid where ${s.row}`;
          const moved = tenant === a ? await countOrCode(c, move, [s.mine, b]) : DENIED;
          if (moved !== DENIED) say(`moving a row to tenant B answered ${moved}`);
          await c.query('rollback');
        });
      }
      expect(found).toEqual([]);
    },
  );

  it('the slices of every context are every seeded table as both roles, each once (§2.4, R29)', () => {
    expect(seeded.length, 'seeded tables').toBeGreaterThan(0);
    expect(
      seeded.length,
      `${seeded.length} seeded tables, room for ${SLICES * SLICE} in ${SLICES} slices`,
    ).toBeLessThanOrEqual(SLICES * SLICE);
    const name = (s: Seeded, role: DbRole) => `${s.db}: tenant.${s.table} as ${role}`;
    const all = seeded.flatMap((s) => [name(s, 'client'), name(s, 'migrator')]).sort();
    expect(new Set(all).size, 'a table seeded twice in one database').toBe(all.length);
    expect(contexts.length).toBe(4);
    for (const [context] of contexts) {
      const reached = cases
        .filter(([of]) => of === context)
        .flatMap(([, , slice]) => work(slice).map((s) => name(s, s.role)));
      expect(reached.sort(), `with ${context}`).toEqual(all);
    }
  });
});
