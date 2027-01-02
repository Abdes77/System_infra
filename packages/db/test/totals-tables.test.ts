// The tables and functions of stored totals (track TS9B, migration 3200; docs/design/part-32.md
// 3.1) as the app roles see them: the hashed key of a stored row, the exact addition of sums per
// field and currency, the aggregate over it, that the functions read no table, and the grants.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { insertSql } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLES = ['totals_rollups', 'totals_rollup_rows', 'totals_rollup_members'];
const FUNCTIONS = [
  'tenant.totals_key(jsonb,jsonb,jsonb,jsonb)',
  'tenant.totals_add(jsonb,jsonb,integer)',
  'tenant.totals_add_1(jsonb,jsonb)',
  'tenant.totals_sum(jsonb)',
];
const tenant = newTenantId();
afterAll(() => purgeTenant(tenant));

/** Runs `fn` in every tenant database, in a transaction with the tenant set, rolled back. */
async function each(role: DbRole, fn: (c: SqlRunner) => Promise<void>): Promise<void> {
  for (const { target } of tenantDatabases()) {
    await withConn(role, target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        await fn(c);
      } finally {
        await c.query('rollback');
      }
    });
  }
}

/** The SQLSTATE an insert fails with, or 'accepted'; the transaction stays usable. */
async function tryInsert(c: SqlRunner, table: string, over: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, { ...tenantRows[table]?.(tenant).row, ...over });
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
const UNIQUE = '23505';
const CHECK = '23514';

/** A value of the column `v`: per field and currency the sum (as exact text) and the count. */
type Sums = Record<string, Record<string, [sum: string, count: number]>>;
/** As JSON text with the sums as plain numbers, never through a JavaScript number. */
const sums = (v: Sums): string =>
  `{${Object.entries(v)
    .map(
      ([field, byCurrency]) =>
        `${JSON.stringify(field)}:{${Object.entries(byCurrency)
          .map(([currency, [s, n]]) => `${JSON.stringify(currency)}:[${s},${n}]`)
          .join(',')}}`,
    )
    .join(',')}}`;

/** `totals_add(a, b, sign)` equals `want` exactly (PostgreSQL compares jsonb numbers as numeric). */
async function adds(c: SqlRunner, a: Sums, b: Sums, sign: 1 | -1, want: Sums): Promise<void> {
  const [row] = await c.query(
    `select r.v::text as got, r.v = $4::text::jsonb as same
       from (select tenant.totals_add($1::text::jsonb, $2::text::jsonb, $3::int) as v) r`,
    [sums(a), sums(b), sign, sums(want)],
  );
  expect(row?.same, `got ${String(row?.got)}, not ${sums(want)}`).toBe(true);
}

describe('the key of a stored row', () => {
  /** 2,000 characters outside the basic plane: four bytes each in UTF-8. */
  const long = (seed: number, last = 0): string =>
    String.fromCodePoint(
      ...Array.from({ length: 1999 }, (_, i) => 0x20000 + ((i * 7919 + seed * 104729) % 40000)),
      0x20000 + last,
    );
  const insertKeys = async (c: SqlRunner, rollup: string, keys: unknown[]): Promise<void> => {
    await c.query(
      `insert into tenant.totals_rollup_rows (tenant_id, rollup_id, bucket, k1, k2, k3, k4, n)
       values ($1::uuid, $2::uuid, '-infinity', $3::text::jsonb, $4::text::jsonb, $5::text::jsonb,
               $6::text::jsonb, 1)`,
      [tenant, rollup, ...keys.map((k) => JSON.stringify(k))],
    );
  };
  const stored = async (c: SqlRunner, rollup: string) =>
    (
      await c.query(
        `select count(*)::int as n, count(distinct kh)::int as hashes,
                min(octet_length(kh))::int as bytes
           from tenant.totals_rollup_rows where tenant_id = $1::uuid and rollup_id = $2::uuid`,
        [tenant, rollup],
      )
    )[0];

  it('totals-key: four dimensions of 2,000 four-byte characters each are stored', async () => {
    await each('client', async (c) => {
      const rollup = newId();
      const keys = [long(1), long(2), long(3), long(4)];
      for (const k of keys) expect(Buffer.byteLength(k)).toBe(8000);
      await insertKeys(c, rollup, keys);
      expect(await stored(c, rollup)).toEqual({ n: 1, hashes: 1, bytes: 32 });
      const [row] = await c.query(
        `select k1, k2, k3, k4 from tenant.totals_rollup_rows
          where tenant_id = $1::uuid and rollup_id = $2::uuid
            and kh = tenant.totals_key($3::text::jsonb, $4::text::jsonb, $5::text::jsonb,
                                       $6::text::jsonb)`,
        [tenant, rollup, ...keys.map((k) => JSON.stringify(k))],
      );
      expect(Object.values(row ?? {})).toEqual(keys);
      // A member takes the same values, although its key is in an index of its own.
      const member = { rollup_id: rollup, k1: long(1), k2: long(2), k3: long(3), k4: long(4) };
      expect(await tryInsert(c, 'totals_rollup_members', member)).toBe('accepted');
    });
  });

  it('totals-key: two rows that differ only in the last character are two rows', async () => {
    await each('client', async (c) => {
      const rollup = newId();
      const first = [long(1), long(2), long(3), long(4, 1)];
      await insertKeys(c, rollup, first);
      await insertKeys(c, rollup, [long(1), long(2), long(3), long(4, 2)]);
      expect(await stored(c, rollup)).toEqual({ n: 2, hashes: 2, bytes: 32 });
      // The same four values again are the same row.
      const again = Object.fromEntries(first.map((k, i) => [`k${i + 1}`, k]));
      const at = { rollup_id: rollup, bucket: '-infinity' };
      expect(await tryInsert(c, 'totals_rollup_rows', { ...at, ...again })).toBe(UNIQUE);
    });
  });

  it('totals-key: null differs from the text "null", and a value from the same one elsewhere', async () => {
    await each('client', async (c) => {
      const rollup = newId();
      const keys = [
        [null, null, null, null],
        ['null', null, null, null],
        [null, 'null', null, null],
        [1, null, null, null],
        ['1', null, null, null],
        [true, null, null, null],
      ];
      for (const k of keys) await insertKeys(c, rollup, k);
      expect(await stored(c, rollup)).toEqual({ n: 6, hashes: 6, bytes: 32 });
      // The defaults are the row without any value, and the key cannot be written by hand.
      const [bare] = await c.query(
        `insert into tenant.totals_rollup_rows (tenant_id, rollup_id, bucket, n)
         values ($1::uuid, $2::uuid, '-infinity', 1)
         on conflict (tenant_id, rollup_id, bucket, kh) do update set n = excluded.n + 1
         returning n::int as n, k1::text as k1, k4::text as k4`,
        [tenant, rollup],
      );
      expect(bare).toEqual({ n: 2, k1: 'null', k4: 'null' });
      expect(await tryInsert(c, 'totals_rollup_rows', { kh: '\\x00' })).toBe('428C9');
    });
  });
});

describe('totals_add', () => {
  it('totals-add: negative deltas are taken away exactly, below zero too', async () => {
    await each('client', async (c) => {
      const a: Sums = { f: { '': ['10', 3] }, g: { EUR: ['500', 2] } };
      await adds(c, a, { f: { '': ['4', 1] } }, -1, { ...a, f: { '': ['6', 2] } });
      await adds(c, a, { f: { '': ['-4', 1] } }, -1, { ...a, f: { '': ['14', 2] } });
      await adds(c, a, { f: { '': ['-15', 1] } }, 1, { ...a, f: { '': ['-5', 4] } });
      await adds(c, {}, a, -1, { f: { '': ['-10', -3] }, g: { EUR: ['-500', -2] } });
      await adds(c, a, {}, -1, a);
    });
  });

  it('totals-add: a currency that reaches count 0 disappears, one whose sum is 0 stays', async () => {
    await each('client', async (c) => {
      const a: Sums = { m: { EUR: ['500', 2], SEK: ['70', 1] } };
      await adds(c, a, { m: { SEK: ['70', 1] } }, -1, { m: { EUR: ['500', 2] } });
      await adds(c, a, { m: { EUR: ['500', 1] } }, -1, { m: { EUR: ['0', 1], SEK: ['70', 1] } });
    });
  });

  it('totals-add: a field left empty disappears, and with the last one the value is {}', async () => {
    await each('client', async (c) => {
      const a: Sums = { f: { '': ['3', 1] }, m: { EUR: ['5', 1], SEK: ['7', 1] } };
      await adds(c, a, { m: { EUR: ['5', 1], SEK: ['7', 1] } }, -1, { f: { '': ['3', 1] } });
      await adds(c, a, a, -1, {});
      await adds(c, {}, {}, 1, {});
    });
  });

  it('totals-add: 30 currencies of one field are added each on its own', async () => {
    const codes = Array.from({ length: 30 }, (_, i) => `X${String.fromCharCode(65 + i)}`);
    const of = (sum: (i: number) => number, n: number): Sums => ({
      m: Object.fromEntries(codes.map((k, i) => [k, [String(sum(i)), n]])),
    });
    await each('client', async (c) => {
      expect(new Set(codes).size).toBe(30);
      await adds(
        c,
        of((i) => 100 + i, 2),
        of((i) => 7 * i, 1),
        1,
        of((i) => 100 + 8 * i, 3),
      );
      await adds(
        c,
        of((i) => 100 + i, 2),
        of((i) => 7 * i, 1),
        -1,
        of((i) => 100 - 6 * i, 1),
      );
    });
  });

  it('totals-add: values beyond 2^53 and with decimals are exact', async () => {
    await each('client', async (c) => {
      const one = (s: string, n = 1): Sums => ({ f: { '': [s, n] } });
      await adds(
        c,
        one('9007199254740993'),
        one('9007199254740993'),
        1,
        one('18014398509481986', 2),
      );
      await adds(c, one('900719925474099312345', 2), one('1'), -1, one('900719925474099312344'));
      await adds(c, one('0.1'), one('0.2'), 1, one('0.3', 2));
      const big = '123456789012345678901234567890.123456789';
      const next = '123456789012345678901234567890.123456790';
      await adds(c, one(big), one('0.000000001'), 1, one(next, 2));
      await adds(c, one(next, 2), one('0.000000001'), -1, one(big));
    });
  });
});

describe('totals_sum', () => {
  const ROWS = 3000;
  /** Row `i`: a number with decimals, and money beyond 2^53 in one of three currencies. */
  const value = (i: number): string =>
    sums({
      ...(i % 5 === 0
        ? {}
        : { f: { '': [`${(i % 7) - 3}.${String(i % 100).padStart(2, '0')}`, 1] } }),
      m: { [['EUR', 'SEK', 'USD'][i % 3] as string]: [`${9007199254740993n + BigInt(i)}`, 1] },
    });

  it('totals-sum: the aggregate equals adding one by one, also with forced parallel workers', async () => {
    // As the owner, which the tenant policy binds as well: only it may run `analyze`.
    await each('migrator', async (c) => {
      const rollup = newId();
      await c.query(
        `insert into tenant.totals_rollup_rows (tenant_id, rollup_id, bucket, n, v)
         select $1::uuid, $2::uuid, '2026-01-01Z'::timestamptz + x.i * interval '1 hour', 1, x.v
           from jsonb_array_elements($3::text::jsonb) with ordinality x(v, i)`,
        [tenant, rollup, `[${Array.from({ length: ROWS }, (_, i) => value(i)).join(',')}]`],
      );
      const params = [tenant, rollup];
      const FROM = `from tenant.totals_rollup_rows t
                     where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid`;
      const [byOne] = await c.query(
        `with recursive r as materialized (
           select row_number() over (order by t.bucket) as i, t.v ${FROM}
         ), step(i, acc) as (
           select 0::bigint, '{}'::jsonb
           union all
           select r.i, tenant.totals_add(step.acc, r.v, 1) from step join r on r.i = step.i + 1
         ) select i::int as i, acc::text as v from step order by i desc limit 1`,
        params,
      );
      expect(byOne?.i).toBe(ROWS);

      // The money, computed here without the function.
      const usd = Array.from({ length: ROWS }, (_, i) => i).filter((i) => i % 3 === 2);
      const wantUsd = usd.reduce((s, i) => s + 9007199254740993n + BigInt(i), 0n);
      const isRight = `select a.v = $3::text::jsonb as same, a.v #>> '{m,USD,0}' as usd,
          a.v #>> '{m,USD,1}' as n from (select tenant.totals_sum(t.v) as v ${FROM}) a`;
      const right = { same: true, usd: String(wantUsd), n: String(usd.length) };

      await c.query('set local max_parallel_workers_per_gather = 0');
      expect((await c.query(isRight, [...params, byOne?.v]))[0]).toEqual(right);

      // So that the planner knows of the rows; undone with the transaction.
      await c.query('analyze tenant.totals_rollup_rows');
      for (const [name, setting] of [
        ['max_parallel_workers_per_gather', '4'],
        ['parallel_setup_cost', '0'],
        ['parallel_tuple_cost', '0'],
        ['min_parallel_table_scan_size', '0'],
        // With many rows of others in the table the planner takes the index instead.
        ['min_parallel_index_scan_size', '0'],
      ]) {
        await c.query('select set_config($1, $2, true)', [name, setting]);
      }
      const plan = JSON.stringify(
        await c.query(`explain (format json) select tenant.totals_sum(t.v) ${FROM}`, params),
      );
      // Partial sums per worker, put together by the combine function.
      expect(plan).toMatch(/"Workers Planned\\?": *[1-9]/);
      expect(plan).toMatch(/"Partial Mode\\?": *\\?"Partial/);
      expect(plan).toMatch(/"Partial Mode\\?": *\\?"Finalize/);
      expect((await c.query(isRight, [...params, byOne?.v]))[0]).toEqual(right);
    });
  });

  it('totals-sum: the sum of nothing is {}', async () => {
    await each('client', async (c) => {
      const [row] = await c.query(
        `select tenant.totals_sum(v)::text as v from (select '{}'::jsonb where false) x(v)`,
      );
      expect(row?.v).toBe('{}');
    });
  });
});

describe('the functions', () => {
  it('no-table-read: the four functions depend on no table and are not security definer', async () => {
    await each('migrator', async (c) => {
      const rows = await c.query(
        `select p.oid::regprocedure::text as name, p.prosecdef as definer,
                p.provolatile::text as volatile, p.proparallel::text as parallel,
                l.lanname::text as language, p.prosrc::text as src,
                (select count(*)::int from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = p.oid
                    and d.refclassid = 'pg_class'::regclass) as relations
           from pg_proc p join pg_language l on l.oid = p.prolang
          where p.pronamespace = 'tenant'::regnamespace and p.proname like 'totals%'`,
      );
      expect(rows.map((r) => r.name).sort()).toEqual([...FUNCTIONS].sort());
      for (const r of rows) {
        expect(r, String(r.name)).toMatchObject({
          definer: false,
          volatile: 'i',
          parallel: 's',
          relations: 0,
        });
        // PostgreSQL notes no dependency for a body kept as text, so every name in it is looked
        // up as the function would (only pg_catalog is on its path): none is a relation.
        expect(r.language).toBe(
          { 2: 'plpgsql', 3: 'internal' }[FUNCTIONS.indexOf(String(r.name))] ?? 'sql',
        );
        const names = String(r.src).match(/[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?/gi) ?? [];
        expect(names.length).toBeGreaterThan(0);
        await c.query('set local search_path = pg_catalog');
        const found = await c.query(
          'select n as name from unnest($1::text[]) n where to_regclass(n) is not null',
          [names],
        );
        expect(found, String(r.name)).toEqual([]);
      }
      // Control: the look-up does find a relation, of the catalog and of schema tenant.
      const [seen] = await c.query(
        `select to_regclass('pg_class') is not null and to_regclass('tenant.records') is not null as ok`,
      );
      expect(seen?.ok).toBe(true);
    });
  });

  it('grants: erp_client, erp_admin and erp_ops may execute them, public may not', async () => {
    await each('migrator', async (c) => {
      const rows = await c.query(
        `select f.name, array(
            select case when a.grantee = 0 then 'public' else a.grantee::regrole::text end
              from pg_proc p,
                   aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid = f.name::regprocedure and a.privilege_type = 'EXECUTE'
             order by 1)::text[] as who
           from unnest($1::text[]) f(name)`,
        [FUNCTIONS],
      );
      expect(rows).toHaveLength(FUNCTIONS.length);
      for (const r of rows) {
        expect(r.who, String(r.name)).toEqual([
          'erp_admin',
          'erp_client',
          'erp_migrator',
          'erp_ops',
        ]);
      }
    });
    for (const role of ['client', 'admin'] as const) {
      await each(role, async (c) => {
        await adds(c, { f: { '': ['1', 1] } }, { f: { '': ['2', 1] } }, 1, { f: { '': ['3', 2] } });
        const [row] = await c.query(
          `select tenant.totals_add_1(tenant.totals_sum('{}'::jsonb), '{}')::text as v,
                  octet_length(tenant.totals_key('1', '2', '3', '4')) as bytes`,
        );
        expect(row, role).toEqual({ v: '{}', bytes: 32 });
      });
    }
  });
});

describe('the tables', () => {
  it('grants: each table has forced row-level security with the one tenant policy', async () => {
    await each('migrator', async (c) => {
      const rows = await c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                (select json_agg(json_build_array(p.polname, p.polcmd, p.polroles::oid[]::text,
                          pg_get_expr(p.polqual, p.polrelid) = pg_get_expr(p.polwithcheck, p.polrelid),
                          pg_get_expr(p.polqual, p.polrelid) like '%app.tenant_id%'))
                   from pg_policy p where p.polrelid = c.oid)::text as policies,
                has_table_privilege('erp_client', c.oid, 'select, insert, update, delete')
                  and has_table_privilege('erp_admin', c.oid, 'select, insert, update, delete')
                  as granted
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname like 'totals%'
          order by 1`,
      );
      expect(rows.map((r) => r.name)).toEqual([...TABLES].sort());
      for (const r of rows) {
        expect(r).toMatchObject({ rls: true, forced: true, granted: true });
        expect(JSON.parse(String(r.policies)), String(r.name)).toEqual([
          ['tenant_isolation', '*', '{0}', true, true],
        ]);
      }
    });
  });

  it('takes one building or live rollup per definition of a type, and any number switched off', async () => {
    await each('client', async (c) => {
      const same = { type_id: newId(), def_hash: 'h' };
      const add = (over: JsonObject) => tryInsert(c, 'totals_rollups', { ...same, ...over });
      expect(await add({ state: 'building' })).toBe('accepted');
      expect(await add({ state: 'live' })).toBe(UNIQUE);
      expect(await add({ state: 'disabled' })).toBe('accepted');
      expect(await add({ state: 'failed' })).toBe('accepted');
      expect(await add({ def_hash: 'other' })).toBe('accepted');
      expect(await add({ type_id: newId() })).toBe('accepted');
    });
  });

  it('refuses a rollup of another shape than the design allows', async () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `f${i}`);
    await each('client', async (c) => {
      const add = (over: JsonObject) => tryInsert(c, 'totals_rollups', over);
      const dated = { grain: 'day', date_field: 'd' };
      expect(await add({ ...dated, dims: list(4), measures: list(10) })).toBe('accepted');
      expect(await add({ grain: 'hour', date_field: 'd', source: 'staff' })).toBe('accepted');
      expect(await add({ grain: 'week', date_field: 'd' })).toBe(CHECK);
      expect(await add({ grain: 'day' })).toBe(CHECK);
      expect(await add({ grain: 'none', date_field: 'd' })).toBe(CHECK);
      expect(await add({ ...dated, dims: list(5) })).toBe(CHECK);
      expect(await add({ ...dated, measures: list(11) })).toBe(CHECK);
      expect(await add({ source: 'someone' })).toBe(CHECK);
      expect(await add({ state: 'asleep' })).toBe(CHECK);
    });
  });
});
