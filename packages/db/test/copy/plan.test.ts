// What a move will cost (docs/design/part-30.md 2.23): the tenant's rows and bytes on the source,
// and the window that is reckoned from a timed sample. Each case has tenants of its own.
import { describe, expect, it } from 'vitest';
import type { Row, SqlRunner } from '../../src/contract.ts';
import { copiedTables } from '../../src/copy/bulk.ts';
import {
  estimateWindow,
  measureTenant,
  SAMPLED_BUCKETS,
  SAMPLED_TABLES,
  TIMED_PASSES,
  WINDOW_FLOOR_SECONDS,
} from '../../src/copy/plan.ts';
import { type TableName, WHOLE_MAX_ROWS } from '../../src/copy/policies.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import { rowHashSql } from '../../src/copy/verify.ts';
import { newTenantId } from '../../src/testing.ts';
import {
  addRows,
  COPIED_TABLES,
  copyPair,
  newRow,
  rowsByTable,
  seedEveryTable,
  withOneCatalog,
} from './kit.ts';

const pair = copyPair('plan');

/** The source as if it had only these tables. */
const only = (...tables: TableName[]): CopySide => withOneCatalog(pair.source, tables);

const sizeIn = async (side: CopySide, tenantId: string, table: TableName) => {
  const size = await measureTenant({ source: side, tenantId });
  return size.tables.find((t) => t.table === table);
};

/** `n` records whose data is `length` characters that do not compress. */
async function addRecords(tenantId: string, n: number, length: number): Promise<void> {
  await writeTenant(pair.source.lane, tenantId, (tx) =>
    tx.query(
      `insert into tenant.records (tenant_id, id, type_id, data)
       select $1::uuid, gen_random_uuid(), gen_random_uuid(),
              jsonb_build_object('t', (
                select left(string_agg(md5(random()::text || n::text || i::text), ''), $3::int)
                  from generate_series(1, $3::int / 32 + 1) i))
         from generate_series(1, $2::int) n`,
      [tenantId, n, length],
    ),
  );
}

/** A clock that gives each timed pass the next of these durations, in seconds. */
function scripted(passes: readonly number[]) {
  let now = 0;
  let calls = 0;
  const clock = () => {
    // Two calls per pass: its start and its end.
    if (calls % 2 === 1) now += (passes[(calls - 1) / 2] as number) * 1_000;
    calls++;
    return now;
  };
  return { clock, passes: () => calls / 2 };
}

/** The passes of one table that always takes `t0` to count and `t1` to hash its sample. */
const steady = (t0: number, t1 = t0): number[] =>
  Array.from({ length: TIMED_PASSES }, () => [t0, t1]).flat();

/** The statements the side's lanes are given. */
function recorded(side: CopySide): { side: CopySide; texts: string[] } {
  const texts: string[] = [];
  const lanes = side.lanes.map(
    (lane): SqlRunner => ({
      query<R extends Row = Row>(text: string, params?: readonly unknown[]) {
        texts.push(text);
        return lane.query<R>(text, params);
      },
    }),
  );
  return { side: { ...side, lanes }, texts };
}

/** `t0`, `t1` as the arithmetic has them: the share of the sample is 10 of 1,024 buckets. */
const reckoned = (t0: number, t1: number): number => t0 + ((t1 - t0) * 1_024) / SAMPLED_BUCKETS;

describe('measureTenant', () => {
  it('counts the rows of the tenant in every copied table, and none of a neighbour', async () => {
    const tenantId = newTenantId();
    const neighbour = newTenantId();
    await seedEveryTable(pair.source.lane, tenantId);
    await seedEveryTable(pair.source.lane, neighbour);
    for (const [id, n] of [
      [tenantId, 7],
      [neighbour, 11],
    ] as const) {
      await addRows(
        pair.source,
        'tenant.activity',
        Array.from({ length: n }, () => newRow('tenant.activity', id)),
      );
    }
    const planted = await rowsByTable(pair.source, tenantId);

    const size = await measureTenant({ source: withOneCatalog(pair.source), tenantId });

    expect(size.tables.map((t) => t.table)).toEqual(COPIED_TABLES);
    expect(Object.fromEntries(size.tables.map((t) => [t.table, t.rows]))).toEqual(
      Object.fromEntries(Object.entries(planted).map(([name, rows]) => [name, rows.length])),
    );
    expect(size.tables.find((t) => t.table === 'tenant.activity')).toMatchObject({
      policy: 'append',
      rows: 8,
    });
    expect(size.tables.every((t) => t.bytes > 0)).toBe(true);
    expect(size.rows).toBe(size.tables.reduce((sum, t) => sum + t.rows, 0));
    expect(size.bytes).toBe(size.tables.reduce((sum, t) => sum + t.bytes, 0));
    expect(size.refusals).toEqual([]);
  });

  it('weighs a sample of the rows and scales it to all of them', async () => {
    const tenantId = newTenantId();
    await addRecords(tenantId, 12_000, 512);

    const found = await sizeIn(only('tenant.records'), tenantId, 'tenant.records');

    expect(found?.rows).toBe(12_000);
    expect(found?.bytes).toBeGreaterThan(12_000 * 512);
    expect(found?.bytes).toBeLessThan(12_000 * 512 * 2);
  });

  it('refuses a whole table only above the limit', async () => {
    const tenantId = newTenantId();
    const table = 'tenant.integration_connections';
    const add = (from: number, to: number) =>
      writeTenant(pair.source.lane, tenantId, (tx) =>
        tx.query(
          `insert into ${table} (tenant_id, id, key, name, connector, host)
           select $1::uuid, gen_random_uuid(), 'k' || n, 'n', 'http', 'api.example.com'
             from generate_series($2::int, $3::int) n`,
          [tenantId, from, to],
        ),
      );
    const source = only(table, 'tenant.activity');
    await add(1, WHOLE_MAX_ROWS);
    expect((await measureTenant({ source, tenantId })).refusals).toEqual([]);

    await add(WHOLE_MAX_ROWS + 1, WHOLE_MAX_ROWS + 1);
    expect((await measureTenant({ source, tenantId })).refusals).toEqual([table]);
  });

  it('stops when its signal is aborted', async () => {
    const signal = AbortSignal.abort(new Error('stop'));
    const source = only('tenant.activity');
    const options = { source, tenantId: newTenantId(), signal };
    await expect(measureTenant(options)).rejects.toThrow('stop');
    await expect(estimateWindow({ ...options, tables: [] })).rejects.toThrow('stop');
  });
});

describe('estimateWindow', () => {
  it('scales the hashing of the sample and spreads the tables over four lanes', async () => {
    // By bytes, not as listed: records 600, activity 500, audit 400, versions 300, outbox 200.
    const tables = (
      [
        ['tenant.outbox', 200],
        ['tenant.records', 600],
        ['tenant.record_versions', 300],
        ['tenant.activity', 500],
        ['tenant.audit_log', 400],
      ] as const
    ).map(([table, bytes]) => ({ table, rows: 1, bytes }));
    const passes = [
      // records: the quickest of each pass counts, 10 + 0.5 * 102.4 = 61.2
      [12, 10.5, 10, 14, 11, 11],
      steady(2, 2.25), // activity: 27.6
      steady(1, 1.125), // audit_log: 13.8
      steady(4, 3), // record_versions: a faster hashing pass counts as no hashing: 4
      steady(5, 5.25), // outbox: 30.6, on the lane that is free first (record_versions)
    ];
    const { clock, passes: ran } = scripted(passes.flat());

    const window = await estimateWindow({
      source: only(...tables.map((t) => t.table)),
      tenantId: newTenantId(),
      tables,
      clock,
    });

    expect(ran()).toBe(5 * 2 * TIMED_PASSES);
    expect(window.seconds).toBeCloseTo(reckoned(10, 10.5) + WINDOW_FLOOR_SECONDS, 6);
    expect(window.minutes).toBe(2);
  });

  it('adds the tables of one lane and rounds the minutes up', async () => {
    const names = [
      'tenant.records',
      'tenant.activity',
      'tenant.audit_log',
      'tenant.record_versions',
      'tenant.outbox',
    ] as const;
    const tables = names.map((table, i) => ({ table, rows: 1, bytes: 100 - i }));
    const { clock } = scripted([100, 90, 80, 70, 60].flatMap((seconds) => steady(seconds)));

    const window = await estimateWindow({
      source: only(...names),
      tenantId: newTenantId(),
      tables,
      clock,
    });

    // The fifth joins the lane of the fourth: 70 + 60.
    expect(window.seconds).toBeCloseTo(130 + WINDOW_FLOOR_SECONDS, 6);
    expect(window.minutes).toBe(3);
  });

  it('times the largest tables only and reckons the others by their bytes', async () => {
    const names = COPIED_TABLES.slice(0, SAMPLED_TABLES + 4);
    const tables = names.map((table, i) => ({
      table,
      rows: 1,
      // Eight of 1,000 bytes, then four of 500.
      bytes: i < SAMPLED_TABLES ? 1_000 : 500,
    }));
    const timed = 2 * TIMED_PASSES * SAMPLED_TABLES;
    const { clock, passes } = scripted(new Array(timed).fill(8));

    const window = await estimateWindow({
      source: only(...names),
      tenantId: newTenantId(),
      tables: [...tables, { table: 'tenant.records', rows: 0, bytes: 0 }],
      clock,
    });

    expect(passes()).toBe(timed);
    // Two of 8 s on each lane, then one of 4 s.
    expect(window.seconds).toBeCloseTo(20 + WINDOW_FLOOR_SECONDS, 6);
    expect(window.minutes).toBe(1);
  });

  it('finds the bucket of every row and hashes those of ten buckets only', async () => {
    const tenantId = newTenantId();
    await addRecords(tenantId, 3_000, 32);
    const source = only('tenant.records');
    const answers: Row[] = [];
    const lane: SqlRunner = {
      async query<R extends Row = Row>(text: string, params?: readonly unknown[]) {
        const rows = await pair.source.lane.query<R>(text, params);
        if (text.includes('t.ctid')) answers.push(...rows);
        return rows;
      },
    };
    const { tables } = await measureTenant({ source, tenantId });

    await estimateWindow({
      source: withOneCatalog({ ...source, lanes: [lane] }, ['tenant.records']),
      tenantId,
      tables,
    });

    const [table] = await copiedTables({ source, target: source, tenantId });
    if (!table) throw new Error('no tenant.records');
    // The buckets are written out here: `bucketSql` is not checked with itself.
    const [sample] = await readTenant(pair.source.lane, tenantId, (tx) =>
      tx.query<{ rows: string; sum: string }>(
        `select count(*)::text as rows, sum(${rowHashSql(table)}::numeric)::text as sum
           from tenant.records t
          where tenant_id = $1::uuid
            and (hashtextextended(row(t.tenant_id, t.id)::text, 0) & 1023) < 10`,
        [tenantId],
      ),
    );
    expect(Number(sample?.rows)).toBeGreaterThan(0);
    const counting = { rows: '3000', sum: sample?.rows };
    const hashing = { rows: '3000', sum: sample?.sum };
    // One untimed pass, then both in turn.
    expect(answers).toEqual([
      counting,
      ...Array.from({ length: TIMED_PASSES }, () => [counting, hashing]).flat(),
    ]);
  });

  it('gives an empty tenant one minute', async () => {
    const tenantId = newTenantId();
    const source = withOneCatalog(pair.source);
    const { tables, rows, bytes } = await measureTenant({ source, tenantId });
    expect({ rows, bytes }).toEqual({ rows: 0, bytes: 0 });

    const window = await estimateWindow({ source, tenantId, tables });

    expect(window).toEqual({ seconds: WINDOW_FLOOR_SECONDS, minutes: 1 });
  });

  it('measures and samples a tenant in read-only transactions only', async () => {
    const tenantId = newTenantId();
    await seedEveryTable(pair.source.lane, tenantId);
    const { side, texts } = recorded(withOneCatalog(pair.source));

    const { tables } = await measureTenant({ source: side, tenantId });
    const window = await estimateWindow({ source: side, tenantId, tables });

    expect(window.minutes).toBeGreaterThanOrEqual(1);
    expect(window.seconds).toBeGreaterThanOrEqual(WINDOW_FLOOR_SECONDS);
    const openings = texts.filter((text) => text.startsWith('begin'));
    expect(openings.length).toBeGreaterThan(tables.length);
    expect(new Set(openings)).toEqual(new Set(['begin read only']));
  });
});
