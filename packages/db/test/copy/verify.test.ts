// The verification of a tenant move (docs/design/part-30.md 2.21, step 3): equal sides are equal in
// every table, any difference is found in its own bucket and copied again, and one that cannot be
// repaired is an answer. Each case has tenants of its own.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Row, SqlRunner } from '../../src/contract.ts';
import { copiedTables, copyTable, copyTenant } from '../../src/copy/bulk.ts';
import {
  type CatalogTable,
  MOVE_POLICIES,
  type MovePolicy,
  type TableName,
} from '../../src/copy/policies.ts';
import { type CopySide, writeTenant } from '../../src/copy/session.ts';
import {
  bucketCount,
  MANY_ROWS,
  repairBuckets,
  type TableCheck,
  tenantSums,
  verifyAndRepair,
  verifyTable,
  verifyTenant,
} from '../../src/copy/verify.ts';
import { newTenantId } from '../../src/testing.ts';
import {
  addRows,
  COPIED_TABLES,
  copyPair,
  FAST,
  newRow,
  rowsByTable,
  rowsOf,
  sameRows,
  sameTenant,
  seedEveryTable,
  withOneCatalog,
} from './kit.ts';

const pair = copyPair('verify');

/** The databases as if they had only these tables. */
const only = (...tables: TableName[]) => ({
  source: withOneCatalog(pair.source, tables),
  target: withOneCatalog(pair.target, tables),
});

let all: CatalogTable[];
const tableOf = (name: TableName): CatalogTable => {
  const table = all.find((t) => t.name === name);
  if (!table) throw new Error(`${name} is not copied`);
  return table;
};
beforeAll(async () => {
  all = await copiedTables({ ...pair, tenantId: newTenantId() });
});

const query = (side: CopySide, tenantId: string, text: string, ...params: unknown[]) =>
  writeTenant(side.lanes[0] as SqlRunner, tenantId, (tx) => tx.query(text, params));

/** Buckets by the rule itself: the hash of the key as a text the test writes. */
async function bucketsOf(rows: readonly Row[], buckets = 64): Promise<number[]> {
  const keys = rows.map((row) => `(${row.tenant_id},${row.id})`);
  const found = await pair.source.lane.query<{ bucket: number }>(
    `select mod(mod(hashtextextended(key, 0), $2::int) + $2::int, $2::int)::int as bucket
       from json_array_elements_text($1::text::json) with ordinality as t(key, at) order by at`,
    [JSON.stringify(keys), buckets],
  );
  return found.map((row) => row.bucket);
}

/** `n` new rows of a table with `(tenant_id, id)` as its key, the same on both sides. */
async function equalRows(
  name: TableName,
  tenantId: string,
  n: number,
  extra: (i: number) => Row = () => ({}),
): Promise<Row[]> {
  const unique = (i: number) => (name === 'tenant.integration_connections' ? { key: `k${i}` } : {});
  const rows = Array.from({ length: n }, (_, i) => ({
    ...newRow(name, tenantId),
    ...unique(i),
    ...extra(i),
  }));
  await addRows(pair.source, name, rows);
  const onBatch = async () => {};
  await copyTable({ ...pair, tenantId, table: tableOf(name), throttle: FAST, onBatch });
  return rows;
}

const check = (name: TableName, tenantId: string, manyRows?: number) =>
  verifyTable({ ...pair, tenantId, table: tableOf(name), manyRows });

describe('equal sides', () => {
  const [tenantId, atSource, atTarget] = [newTenantId(), newTenantId(), newTenantId()];

  beforeAll(async () => {
    await seedEveryTable(pair.source.lane, tenantId);
    await copyTenant({ ...pair, tenantId, throttle: FAST, save: async () => {} });
  });

  it('have no bucket that differs, in every copied table, beside neighbours', async () => {
    const rows = await rowsByTable(pair.source, tenantId);
    const before = [
      await tenantSums(pair.source, tenantId),
      await tenantSums(pair.target, tenantId),
    ];
    // Neighbours that only one side has.
    await seedEveryTable(pair.source.lane, atSource);
    await seedEveryTable(pair.target.lane, atTarget);
    const seen: TableCheck[] = [];
    const checks = await verifyTenant({
      ...pair,
      tenantId,
      onTable: (table) => void seen.push(table),
    });
    const byName = (a: TableCheck, b: TableCheck) => (a.table < b.table ? -1 : 1);
    expect(seen.sort(byName)).toEqual(checks.sort(byName));
    expect(checks).toEqual(
      COPIED_TABLES.map((table) => ({
        table,
        buckets: 64,
        rows: rows[table]?.length,
        differing: [],
      })),
    );
    for (const { table, rows: n } of checks) expect(n, table).toBeGreaterThan(0);

    const sums = await tenantSums(pair.source, tenantId);
    expect(Object.entries(sums).map(([table, { rows: n }]) => [table, n])).toEqual(
      COPIED_TABLES.map((table) => [table, rows[table]?.length]),
    );
    expect(before).toEqual([sums, sums]);
    expect(await tenantSums(pair.target, tenantId)).toEqual(sums);
  });

  it('of an empty tenant are equal', async () => {
    const result = await verifyAndRepair({ ...pair, tenantId: newTenantId() });
    expect(result).toEqual({ ok: true, rounds: 0, repaired: [], differing: [] });
  });
});

// ---------- planted differences ----------

interface Planted {
  name: TableName;
  policy: MovePolicy['policy'];
  /** A column of text, of a time and of JSON, each null in the rows. */
  text: string;
  time: string;
  json: string;
}
const PLANTED: Planted[] = [
  {
    name: 'tenant.rt_sample',
    policy: 'record',
    text: 'c_text',
    time: 'c_timestamptz',
    json: 'c_jsonb',
  },
  {
    name: 'tenant.notifications',
    policy: 'append',
    text: 'dedupe_key',
    time: 'read_at',
    json: 'text',
  },
  {
    name: 'tenant.integration_connections',
    policy: 'whole',
    text: 'last_test_code',
    time: 'last_test_at',
    json: 'secret_box',
  },
];
const DIFFERENCES = {
  'a missing row': ({ name }: Planted) => `delete from ${name} where id = $1::uuid`,
  'an extra row': ({ name, policy }: Planted) => {
    const extra: Row = policy === 'whole' ? { key: 'extra' } : {};
    const columns = (row: Row) => Object.keys(row).join(', ');
    return (tenantId: string, id: string) => {
      const row: Row = { ...newRow(name, tenantId), ...extra, id };
      return `insert into ${name} (${columns(row)})
        values (${Object.values(row).map((value) => `'${value}'`)})`;
    };
  },
  'one changed value': ({ name, text }: Planted) =>
    `update ${name} set ${text} = 'x' where id = $1::uuid`,
  'one microsecond': ({ name, time }: Planted) =>
    `update ${name} set ${time} = ${time} + interval '1 microsecond' where id = $1::uuid`,
  'a JSON null for an SQL null': ({ name, json }: Planted) =>
    `update ${name} set ${json} = 'null' where id = $1::uuid`,
};

describe('a difference is found in its bucket and repaired', () => {
  it('for one table of each policy', () => {
    for (const { name, policy } of PLANTED) expect(MOVE_POLICIES[name]?.policy).toBe(policy);
  });

  describe.each(PLANTED)('$name', (planted) => {
    const { name, time } = planted;
    const neighbour = newTenantId();
    beforeAll(async () => {
      await addRows(pair.target, name, [newRow(name, neighbour)]);
    });

    it.each(Object.entries(DIFFERENCES))('%s', async (_, plant) => {
      const tenantId = newTenantId();
      const rows = await equalRows(name, tenantId, 40, () => ({
        [time]: '2026-01-02T03:04:05.678901Z',
      }));
      const before = await rowsOf(pair.target, neighbour, name);
      const statement = plant(planted);
      let row = rows[17] as Row;
      if (typeof statement === 'string') {
        await query(pair.target, tenantId, statement, row.id);
      } else {
        row = newRow(name, tenantId);
        await query(pair.target, tenantId, statement(tenantId, row.id as string));
      }
      expect(await rowsOf(pair.target, tenantId, name)).not.toEqual(
        await rowsOf(pair.source, tenantId, name),
      );
      const differing = await bucketsOf([row]);
      expect(await check(name, tenantId)).toEqual({
        table: name,
        buckets: 64,
        rows: 40,
        differing,
      });
      expect(await verifyAndRepair({ ...only(name), tenantId, throttle: FAST })).toEqual({
        ok: true,
        rounds: 1,
        repaired: [{ table: name, buckets: differing }],
        differing: [],
      });
      expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(40);
      expect(await rowsOf(pair.target, neighbour, name)).toEqual(before);
    });
  });

  it('also when two rows of one bucket differ in opposite ways', async () => {
    const [tenantId, name] = [newTenantId(), 'tenant.rt_sample'] as const;
    const rows = await equalRows(name, tenantId, 65, (i) => ({
      c_money: i,
      c_money_currency: 'EUR',
    }));
    // 65 rows in 64 buckets: two of them share one.
    const buckets = await bucketsOf(rows);
    const second = buckets.findIndex((bucket, i) => buckets.indexOf(bucket) < i);
    const bucket = buckets[second] as number;
    const first = buckets.indexOf(bucket);
    const ids = [first, second].map((i) => rows[i]?.id);
    // They swap their values, so count and total stay.
    await query(
      pair.target,
      tenantId,
      `update ${name} set c_money = $3::int - c_money where id in ($1::uuid, $2::uuid)`,
      ...ids,
      first + second,
    );
    expect((await check(name, tenantId)).differing).toEqual([bucket]);
    expect(await verifyAndRepair({ ...only(name), tenantId, throttle: FAST })).toMatchObject({
      ok: true,
      rounds: 1,
    });
    await sameRows(pair.source, pair.target, tenantId, name);
  });

  it('in every copied table at once', async () => {
    const [tenantId, neighbour] = [newTenantId(), newTenantId()];
    for (const { lane } of [pair.source, pair.target]) await seedEveryTable(lane, tenantId);
    await seedEveryTable(pair.target.lane, neighbour);
    const before = await tenantSums(pair.target, neighbour);
    const [here, there] = [
      await rowsByTable(pair.source, tenantId),
      await rowsByTable(pair.target, tenantId),
    ];
    const different = COPIED_TABLES.filter((name) => String(here[name]) !== String(there[name]));
    expect(different.length).toBeGreaterThan(COPIED_TABLES.length / 2);
    const result = await verifyAndRepair({ ...pair, tenantId, throttle: FAST });
    expect(result).toMatchObject({ ok: true, rounds: 1, differing: [] });
    expect(result.repaired.map(({ table }) => table).sort()).toEqual(different);
    expect(await rowsByTable(pair.source, tenantId)).toEqual(here);
    await sameTenant(pair.source, pair.target, tenantId);
    expect(await tenantSums(pair.target, neighbour)).toEqual(before);
  });
});

describe('verifyTable', () => {
  it('finds a table equal whose columns have another order on the target', async () => {
    const [tenantId, name] = [newTenantId(), 'tenant.rt_sample'] as const;
    pair.target.db.psql(
      `alter table ${name} drop column c_text; alter table ${name} add column c_text text`,
    );
    const [here, there] = [pair.source, pair.target].map((side) =>
      side.db
        .psql(
          `select string_agg(attname, ',' order by attnum) from pg_attribute
            where attrelid = '${name}'::regclass and attnum > 0 and not attisdropped`,
        )
        .split(','),
    ) as [string[], string[]];
    expect(there).not.toEqual(here);
    expect(there.at(-1)).toBe('c_text');
    expect([...there].sort()).toEqual([...here].sort());
    const rows = await equalRows(name, tenantId, 10, (i) => ({
      c_text: `text ${i}`,
      c_date: '2026-01-02',
    }));
    expect(await check(name, tenantId)).toMatchObject({ rows: 10, differing: [] });
    const id = rows[0]?.id;
    await query(pair.target, tenantId, `update ${name} set c_text = 'x' where id = $1::uuid`, id);
    expect((await check(name, tenantId)).differing).toEqual(await bucketsOf(rows.slice(0, 1)));
  });

  it('uses 1,024 buckets above the limit, by the side with more rows', async () => {
    expect([MANY_ROWS, bucketCount(MANY_ROWS), bucketCount(MANY_ROWS + 1)]).toEqual([
      1_000_000, 64, 1_024,
    ]);
    const [tenantId, name] = [newTenantId(), 'tenant.rt_sample'] as const;
    const rows = await equalRows(name, tenantId, 40);
    const extra = newRow(name, tenantId);
    await addRows(pair.target, name, [extra]);
    const changed = rows[3] as Row;
    await query(
      pair.target,
      tenantId,
      `update ${name} set version = 2 where id = $1::uuid`,
      changed.id,
    );
    const sorted = async (buckets: number) =>
      [...new Set(await bucketsOf([extra, changed], buckets))].sort((a, b) => a - b);
    const [few, many] = [await sorted(64), await sorted(1_024)];
    const found = { table: name, rows: 40 };
    expect(await check(name, tenantId, 41)).toEqual({ ...found, buckets: 64, differing: few });
    expect(await check(name, tenantId, 40)).toEqual({ ...found, buckets: 1_024, differing: many });
    const repair = { ...only(name), tenantId, throttle: FAST, manyRows: 40 };
    expect((await verifyAndRepair(repair)).repaired).toEqual([{ table: name, buckets: many }]);
    await sameRows(pair.source, pair.target, tenantId, name);
  });
});

describe('verifyTenant', () => {
  /** A side with more lanes than are used, which counts its open transactions. */
  function counted(side: CopySide) {
    const seen = { open: 0, most: 0, tables: [] as string[][] };
    const lanes = [...side.lanes, ...side.lanes].map((lane, at): SqlRunner => {
      seen.tables[at] = [];
      return {
        async query(text, params) {
          if (text.startsWith('begin')) seen.most = Math.max(seen.most, ++seen.open);
          if (text === 'commit' || text === 'rollback') seen.open--;
          const [, table] = text.match(/ from ("tenant"."\w+") t /) ?? [];
          if (table) seen.tables[at]?.push(table.replaceAll('"', ''));
          return lane.query(text, params);
        },
      };
    });
    return { seen, side: { ...side, lanes } };
  }

  it('checks one table per pair of lanes, four at once, the largest first', async () => {
    const tenantId = newTenantId();
    const large = 'tenant.record_versions';
    for (const side of [pair.source, pair.target]) {
      await query(
        side,
        tenantId,
        `insert into ${large} (tenant_id, type_id, record_id, version, action, at, changes)
         select $1::uuid, $1::uuid, md5(n::text)::uuid, 1, 'create', '2026-01-02',
                (select jsonb_object_agg(i, md5(n::text || i)) from generate_series(1, 60) i)
           from generate_series(1, 1500) n`,
        tenantId,
      );
    }
    const [source, target] = [counted(pair.source), counted(pair.target)];
    const checks = await verifyTenant({ source: source.side, target: target.side, tenantId });
    expect(checks[0]).toMatchObject({ table: large, rows: 1_500, differing: [] });
    expect(source.seen.tables).toEqual(target.seen.tables);
    expect(source.seen.tables.flat().sort()).toEqual(COPIED_TABLES);
    expect(source.seen.tables[0]?.[0]).toBe(large);
    for (const { seen } of [source, target]) {
      expect(seen.most).toBe(4);
      expect(seen.open).toBe(0);
      expect(seen.tables.map((tables) => tables.length > 0)).toEqual([
        ...Array(4).fill(true),
        ...Array(4).fill(false),
      ]);
    }
    // As many pairs as the side with fewer lanes has.
    const one = { ...pair.target, lanes: [pair.target.lane] };
    expect(await verifyTenant({ ...pair, target: one, tenantId, tables: all.slice(0, 3) })).toEqual(
      expect.arrayContaining(
        checks.filter(({ table }) => all.slice(0, 3).some((t) => t.name === table)),
      ),
    );
  });

  it('reads each side without parallel workers, which would take the processors of others', async () => {
    const tenantId = newTenantId();
    const settings: unknown[] = [];
    const asked = (side: CopySide): CopySide => ({
      ...side,
      lanes: side.lanes.map((lane) => ({
        async query(text, params) {
          if (text.includes('hashtextextended')) {
            const [row] = await lane.query('show max_parallel_workers_per_gather');
            settings.push(row?.max_parallel_workers_per_gather);
          }
          return lane.query(text, params);
        },
      })),
    });
    await verifyTenant({ source: asked(pair.source), target: asked(pair.target), tenantId });
    expect(settings).toEqual(new Array(2 * COPIED_TABLES.length).fill('0'));
  });

  it('rejects at a lost lane or a signal, and leaves every lane free', async () => {
    const tenantId = newTenantId();
    const lost = new Error('lost');
    const [first, ...others] = pair.target.lanes as [SqlRunner, ...SqlRunner[]];
    const failing: SqlRunner = {
      query: async (text, params) => {
        if (text.includes('hashtextextended')) throw lost;
        return first.query(text, params);
      },
    };
    const target = { ...pair.target, lanes: [failing, ...others] };
    let checked = 0;
    const onTable = () => void checked++;
    await expect(verifyTenant({ ...pair, target, tenantId, onTable })).rejects.toBe(lost);
    expect(checked).toBeLessThan(all.length - 1);

    const stop = new AbortController();
    const reason = new Error('stopped');
    checked = 0;
    const stopped = verifyTenant({
      ...pair,
      tenantId,
      signal: stop.signal,
      onTable: () => {
        checked++;
        stop.abort(reason);
      },
    });
    await expect(stopped).rejects.toBe(reason);
    // The tables that were being checked come to their end.
    expect(checked).toBeLessThanOrEqual(4);
    expect(await verifyTenant({ ...pair, tenantId })).toHaveLength(all.length);
  });

  it('in ranges it finds the same as in one statement, for a key of one column and of several', async () => {
    const tenantId = newTenantId();
    await equalRows('tenant.records', tenantId, 23);
    await equalRows('tenant.user_roles', tenantId, 7);
    const [changed, gone] = await equalRows('tenant.records', tenantId, 2);
    const onTarget = (what: string, id: unknown) =>
      query(pair.target, tenantId, `${what} where tenant_id = $1::uuid and id = $2`, tenantId, id);
    await onTarget(`update tenant.records set data = '{"other": 1}'`, changed?.id);
    await onTarget('delete from tenant.records', gone?.id);
    for (const name of ['tenant.records', 'tenant.user_roles'] as const) {
      const whole = await check(name, tenantId);
      expect(whole.differing.length > 0).toBe(name === 'tenant.records');
      // One row a range, ranges that end with the last row, one that does not, and one for all.
      for (const rangeRows of [1, 5, 7, 25, 100]) {
        const options = { ...pair, tenantId, table: tableOf(name), rangeRows };
        expect(await verifyTable(options), `${name}, ${rangeRows}`).toEqual(whole);
      }
    }
    const table = tableOf('tenant.records');
    await expect(verifyTable({ ...pair, tenantId, table, rangeRows: 0 })).rejects.toThrow(
      TypeError,
    );
  });

  it('stops at a signal between two ranges of one table', async () => {
    const tenantId = newTenantId();
    await equalRows('tenant.records', tenantId, 6);
    const stop = new AbortController();
    const reason = new Error('stopped');
    let ranges = 0;
    const lane: SqlRunner = {
      query(text, params) {
        if (text.includes('group by bucket') && ++ranges === 2) stop.abort(reason);
        return pair.source.lane.query(text, params);
      },
    };
    const source = { ...pair.source, lanes: [lane] };
    const tables = [tableOf('tenant.records')];
    const options = { ...pair, source, tenantId, tables, rangeRows: 1, signal: stop.signal };
    await expect(verifyTenant(options)).rejects.toBe(reason);
    expect(ranges).toBe(2);
  });
});

describe('a repair', () => {
  const name = 'tenant.integration_connections';

  it('writes only the buckets that differ, in transactions of the batch size', async () => {
    const tenantId = newTenantId();
    const rows = await equalRows(name, tenantId, 40);
    const buckets = await bucketsOf(rows);
    const bucket = buckets[0] as number;
    const own = rows.filter((_, i) => buckets[i] === bucket);
    // More rows of the same bucket: seven that the target lacks and seven that only it has.
    const more: Row[] = [];
    while (more.length < 14) {
      const some = Array.from({ length: 1_000 }, () => newRow(name, tenantId));
      const found = await bucketsOf(some);
      more.push(...some.filter((_, i) => found[i] === bucket));
    }
    const keyed = more.slice(0, 14).map((row, i) => ({ ...row, key: `more${i % 7}` }));
    await addRows(pair.source, name, keyed.slice(0, 7));
    await addRows(pair.target, name, keyed.slice(7));

    const writers = () =>
      query(pair.target, tenantId, `select id::text, xmin::text as by from ${name}`);
    const before = new Map((await writers()).map((row) => [row.id, row.by]));
    await repairBuckets({
      ...pair,
      tenantId,
      table: tableOf(name),
      buckets: 64,
      differing: [bucket],
      batchRows: 3,
      throttle: FAST,
    });
    expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(47);
    const after = await writers();
    const written = after.filter((row) => before.get(row.id) !== row.by);
    expect(written.map((row) => row.id).sort()).toEqual(
      [...own, ...keyed.slice(0, 7)].map((row) => row.id).sort(),
    );
    for (const { by } of written) {
      expect(written.filter((row) => row.by === by).length).toBeLessThanOrEqual(3);
    }
  });

  it('that was killed anywhere is found by the next check', async () => {
    const tenantId = newTenantId();
    await addRows(
      pair.source,
      name,
      Array.from({ length: 5 }, (_, i) => ({ ...newRow(name, tenantId), key: `k${i}` })),
    );
    const stale = () =>
      Array.from({ length: 5 }, (_, i) => ({ ...newRow(name, tenantId), key: `k${i}` }));
    const kill = new Error('killed');
    const { source, target } = only(name);
    let kills = 0;
    for (let at = 1; ; at++) {
      await query(
        pair.target,
        tenantId,
        `delete from ${name} where tenant_id = $1::uuid`,
        tenantId,
      );
      await addRows(pair.target, name, stale());
      let commits = 0;
      let writes = false;
      const killing = target.lanes.map(
        (lane): SqlRunner => ({
          async query(text, params) {
            if (text === 'begin') writes = true;
            if (text !== 'commit' || !writes) return lane.query(text, params);
            writes = false;
            const result = await lane.query(text, params);
            if (++commits === at) throw kill;
            return result as never;
          },
        }),
      );
      const options = { source, tenantId, batchRows: 2, throttle: FAST };
      try {
        await verifyAndRepair({ ...options, target: { ...target, lanes: killing } });
        break;
      } catch (error) {
        if (error !== kill) throw error;
        kills++;
      }
      expect(await verifyAndRepair({ ...options, target })).toMatchObject({ ok: true });
      await sameRows(pair.source, pair.target, tenantId, name);
    }
    // Three batches to empty the target and three to fill it.
    expect(kills).toBe(6);
  });

  it('whose difference comes back ends after its rounds and names the table', async () => {
    const tenantId = newTenantId();
    const rows = await equalRows(name, tenantId, 10);
    const [bucket] = await bucketsOf(rows.slice(0, 1));
    await query(
      pair.target,
      tenantId,
      `update ${name} set name = 'other' where id = $1::uuid`,
      rows[0]?.id,
    );
    pair.target.db.psql(
      `create function public.spoil() returns trigger language plpgsql as
         $$ begin new.name := new.name || ' again'; return new; end $$;
       create trigger spoil before insert or update on ${name} for each row
         when (new.id = '${rows[0]?.id}') execute function public.spoil();
       alter table ${name} enable always trigger spoil`,
    );
    const differing = [{ table: name, buckets: [bucket] }];
    const options = { ...only(name, 'tenant.currencies'), tenantId, throttle: FAST };
    const checked: string[] = [];
    const onTable = ({ table }: TableCheck) => void checked.push(table);
    expect(await verifyAndRepair({ ...options, onTable })).toEqual({
      ok: false,
      rounds: 3,
      repaired: differing,
      differing,
    });
    // After a repair only the repaired table is checked again.
    expect(checked.sort()).toEqual(['tenant.currencies', name, name, name, name].sort());
    expect(await verifyAndRepair({ ...options, rounds: 1 })).toMatchObject({
      ok: false,
      rounds: 1,
    });
    pair.target.db.psql(`drop trigger spoil on ${name}; drop function public.spoil()`);
    expect(await verifyAndRepair(options)).toMatchObject({ ok: true, rounds: 1 });
  });

  it('stops at a signal with its reason, also between two batches', async () => {
    const tenantId = newTenantId();
    const rows = Array.from({ length: 6 }, (_, i) => ({ ...newRow(name, tenantId), key: `k${i}` }));
    await addRows(pair.source, name, rows);
    const stop = new AbortController();
    const reason = new Error('stopped');
    const sleep = async () => stop.abort(reason);
    const stopped = verifyAndRepair({
      ...only(name),
      tenantId,
      batchRows: 2,
      throttle: { rowsPerSecond: 1, sleep },
      signal: stop.signal,
    });
    await expect(stopped).rejects.toBe(reason);
    expect(await rowsOf(pair.target, tenantId, name)).toHaveLength(2);
    await expect(verifyAndRepair({ ...pair, tenantId, signal: stop.signal })).rejects.toBe(reason);
  });

  it('keeps to the rate in every batch it deletes', async () => {
    const tenantId = newTenantId();
    const rows = Array.from({ length: 5 }, (_, i) => ({ ...newRow(name, tenantId), key: `k${i}` }));
    await addRows(pair.target, name, rows);
    // A clock that stands still but for the sleeps; the source has no row to write.
    let now = 0;
    const sleeps: number[] = [];
    const sleep = async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    };
    await repairBuckets({
      ...pair,
      tenantId,
      table: tableOf(name),
      buckets: 64,
      differing: Array.from({ length: 64 }, (_, i) => i),
      batchRows: 2,
      throttle: { rowsPerSecond: 100, clock: () => now, sleep },
    });
    expect(sleeps).toEqual([20, 20, 10]);
    expect(await rowsOf(pair.target, tenantId, name)).toEqual([]);
  });

  it('refuses a bucket that is none', async () => {
    const bucket = '1) or (1 = 1' as never;
    const options = { ...pair, tenantId: newTenantId(), table: tableOf(name), buckets: 64 };
    await expect(repairBuckets({ ...options, differing: [bucket] })).rejects.toBeInstanceOf(
      TypeError,
    );
    await repairBuckets({ ...options, differing: [] });
  });

  it.each(['tenant.record_index_v2', 'tenant.notifications'] as const)(
    'of %s reads by its key and deletes by address, with old statistics',
    async (table) => {
      const [tenantId, other] = [newTenantId(), newTenantId()];
      const many = (tenant: string, n: number, extra: Row = {}) => {
        const [typeId, userId] = ['type_id', 'user_id'].map(() => newTenantId());
        const same = table === 'tenant.notifications' ? { user_id: userId } : { type_id: typeId };
        return Array.from({ length: n }, () => ({ ...newRow(table, tenant), ...same, ...extra }));
      };
      for (const side of [pair.source, pair.target]) {
        await addRows(side, table, many(other, 500));
        await side.lane.query(`analyze ${table}`);
        await addRows(side, table, many(tenantId, 3_000));
      }

      // The statements of the repair, explained where they run.
      interface Node extends Row {
        'Node Type': string;
        'Index Name'?: string;
        Plans?: Node[];
      }
      const flat = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(flat)];
      const seen: string[] = [];
      const explaining = (side: CopySide): CopySide => {
        const lane = side.lanes[0] as SqlRunner;
        const query: SqlRunner['query'] = async (text, params) => {
          const statement = text.replace(/^declare copy_batch .*? for (?=select)/, '');
          if (/^delete/.test(text) || statement !== text) {
            const [row] = await lane.query<{ 'QUERY PLAN': [{ Plan: Node }] }>(
              `explain (format json) ${statement}`,
              params,
            );
            const nodes = flat(row?.['QUERY PLAN'][0].Plan as Node);
            const how = nodes
              .map((node) => `${node['Node Type']} ${node['Index Name']?.replace(/.*_/, '') ?? ''}`)
              .filter((node) => /Scan|Sort/.test(node));
            seen.push(`${side.databaseId} ${[...new Set(how)].join(', ').trim()}`);
          }
          return lane.query(text, params);
        };
        return { ...side, lanes: [{ query }] };
      };
      await repairBuckets({
        source: explaining(pair.source),
        target: explaining(pair.target),
        tenantId,
        table: tableOf(table),
        buckets: 64,
        differing: Array.from({ length: 64 }, (_, i) => i),
        batchRows: 1_000,
        throttle: FAST,
      });
      expect([...new Set(seen)]).toEqual(['target Tid Scan', 'source Index Scan pkey']);
      // Three full batches; the source is asked once more for what follows them.
      expect(seen).toHaveLength(3 + 4);
      expect(await sameRows(pair.source, pair.target, tenantId, table)).toBe(3_000);
    },
  );
});
