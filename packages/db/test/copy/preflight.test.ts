// Why two databases may not be used for a move (`databaseRefusals`): each code with one planted
// cause, none without. What a case plants in a database it takes out again; the rest is keyed by
// a tenant of its own.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { MOVE_POLICIES, type TableName, WHOLE_MAX_ROWS } from '../../src/copy/policies.ts';
import { databaseRefusals, type Refusal } from '../../src/copy/preflight.ts';
import { type CopySide, writeTenant } from '../../src/copy/session.ts';
import { newTenantId } from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import { COPIED_TABLES, copyPair, insertRow, seedEveryTable, type TestSide } from './kit.ts';

const pair = copyPair('preflight');

const refusals = (
  tenantId: string,
  { source = pair.source, target = pair.target }: { source?: CopySide; target?: CopySide } = {},
  resuming = false,
): Promise<Refusal[]> => databaseRefusals(source, target, tenantId, { resuming });
const codes = (found: Refusal[]) => found.map((r) => r.code);

/** Runs `fn` between two statements on one database, the second one always. */
async function planted<T>(side: TestSide, plant: string, undo: string, fn: () => Promise<T>) {
  await side.lane.query(plant);
  try {
    return await fn();
  } finally {
    await side.lane.query(undo);
  }
}

const state = (lane: SqlRunner, tenantId: string, value: string) =>
  writeTenant(lane, tenantId, (tx) =>
    insertRow(tx, 'tenant.storage_state', { tenant_id: tenantId, key: 'records', value }),
  );

describe('databaseRefusals', () => {
  it('finds nothing for a tenant with rows in every table and an empty target', async () => {
    const tenantId = newTenantId();
    await seedEveryTable(pair.source.lane, tenantId);
    // A neighbour in the target is no row of the tenant.
    await seedEveryTable(pair.target.lane, newTenantId());
    expect(await refusals(tenantId)).toEqual([]);
  });

  it('replica_refused, stats_refused: a role without the grants', async () => {
    const source = await refusals(newTenantId(), { source: pair.source.as('admin') });
    expect(codes(source)).toEqual(['replica_refused', 'stats_refused']);
    expect(source[0]?.detail).toEqual(['source']);
    expect(source[0]?.message).toBe(
      "On each hosted database, as the owner role: `grant set on parameter session_replication_role to erp_migrator;` Check Neon's documentation that its owner role may grant it; if it may not, ask Neon support, because moves need it.",
    );
    expect(source[1]?.message).toContain('grant pg_read_all_stats to erp_migrator');
    const target = await refusals(newTenantId(), { target: pair.target.as('admin') });
    expect(target.map((r) => [r.code, r.detail])).toEqual([['replica_refused', ['target']]]);
  });

  it('version_differs', async () => {
    const { lane } = pair.target;
    const newer: SqlRunner = {
      query: (text, params) =>
        text.includes('server_version_num')
          ? Promise.resolve([{ major: 99 }] as never)
          : lane.query(text, params),
    };
    const found = await refusals(newTenantId(), {
      target: { databaseId: 'target', lanes: [newer] },
    });
    expect(codes(found)).toEqual(['version_differs']);
    expect(found[0]?.detail?.[1]).toBe('target: 99');
  });

  it('migrations_differ: a file on one side, another checksum; platform files do not count', async () => {
    const add = (kind: string) =>
      `insert into meta.schema_migrations (kind, name, checksum) values ('${kind}', '9999_x.sql', 'c')`;
    const remove = `delete from meta.schema_migrations where name = '9999_x.sql'`;
    for (const [side, id] of [
      [pair.source, 'source'],
      [pair.target, 'target'],
    ] as const) {
      const found = await planted(side, add('tenant'), remove, () => refusals(newTenantId()));
      expect(codes(found)).toEqual(['migrations_differ']);
      expect(found[0]?.detail).toEqual([`9999_x.sql: only in "${id}"`]);
    }
    const file = `kind = 'tenant' and name like '0250%'`;
    const [applied] = await pair.target.lane.query<{ checksum: string }>(
      `select checksum from meta.schema_migrations where ${file}`,
    );
    const mark = (checksum: unknown) =>
      `update meta.schema_migrations set checksum = '${checksum}' where ${file}`;
    const changed = await planted(pair.target, mark('other'), mark(applied?.checksum), () =>
      refusals(newTenantId()),
    );
    expect(codes(changed)).toEqual(['migrations_differ']);
    expect(changed[0]?.message).toMatch(/0250_\w+\.sql: another checksum/);
    const platform = await planted(pair.target, add('platform'), remove, () =>
      refusals(newTenantId()),
    );
    expect(platform).toEqual([]);
  });

  it('policy_missing: a tenant table without a move policy, on either side', async () => {
    for (const side of [pair.source, pair.target]) {
      const found = await planted(
        side,
        'create table tenant.unlisted (tenant_id uuid primary key)',
        'drop table tenant.unlisted',
        () => refusals(newTenantId()),
      );
      expect(codes(found)).toEqual(['policy_missing']);
      expect(found[0]?.detail).toHaveLength(1);
      expect(found[0]?.message).toContain(`${side.databaseId}: tenant.unlisted`);
    }
  });

  it('columns_differ: a column on one side, another type; another order is no difference', async () => {
    const add = (columns: string) => `alter table tenant.comments ${columns}`;
    const [a, b] = ['add column extra_a int', 'add column extra_b text'];
    const drop = add('drop column if exists extra_a, drop column if exists extra_b');
    const extra = (source: string | null, target: string | null) => {
      const run = () => refusals(newTenantId());
      const inner = target ? () => planted(pair.target, add(target), drop, run) : run;
      return source ? planted(pair.source, add(source), drop, inner) : inner();
    };
    const details = async (source: string | null, target: string | null) => {
      const found = await extra(source, target);
      expect(codes(found)).toEqual(['columns_differ']);
      return found[0]?.detail;
    };
    expect(await details(a, null)).toEqual(['tenant.comments.extra_a: only in "source"']);
    expect(await details(null, b)).toEqual(['tenant.comments.extra_b: only in "target"']);
    expect(await details(a, 'add column extra_a bigint')).toEqual([
      'tenant.comments.extra_a: integer in "source", bigint in "target"',
    ]);
    const generated = 'add column extra_a int generated always as (1) stored';
    expect(await details(a, generated)).toEqual([
      'tenant.comments.extra_a: integer in "source", integer generated in "target"',
    ]);
    expect(await extra(`${a}, ${b}`, `${b}, ${a}`)).toEqual([]);
  });

  it('whole_too_large: one row more than the limit', async () => {
    const { lane } = pair.source;
    const tenantId = newTenantId();
    const add = (rows: number) =>
      writeTenant(lane, tenantId, (tx) =>
        tx.query(
          `insert into tenant.user_roles (tenant_id, user_id, role_id)
           select $1::uuid, gen_random_uuid(), $1::uuid from generate_series(1, $2::int)`,
          [tenantId, rows],
        ),
      );
    expect(MOVE_POLICIES['tenant.user_roles']?.policy).toBe('whole');
    await add(WHOLE_MAX_ROWS);
    expect(await refusals(tenantId)).toEqual([]);
    await add(1);
    const found = await refusals(tenantId);
    expect(codes(found)).toEqual(['whole_too_large']);
    expect(found[0]?.detail).toEqual(['tenant.user_roles']);
  });

  it('storage_copying: the state, a noted record, a staged restore', async () => {
    const { lane } = pair.source;
    const copying = newTenantId();
    await state(lane, copying, 'copying');
    const places: [string, TableName][] = [[copying, 'tenant.storage_state']];
    for (const table of ['records_copy_dirty', 'restore_stage']) {
      const tenantId = newTenantId();
      const row = tenantRows[table]?.(tenantId).row ?? {};
      await writeTenant(lane, tenantId, (tx) => insertRow(tx, `tenant.${table}`, row));
      places.push([tenantId, `tenant.${table}`]);
    }
    for (const [tenantId, place] of places) {
      const found = await refusals(tenantId);
      expect(codes(found)).toEqual(['storage_copying']);
      expect(found[0]?.detail).toEqual([place]);
    }
  });

  it('storage_default_differs: only for a tenant that follows the default', async () => {
    const flip = `update storage.defaults
      set value = case value when 'split' then 'legacy' else 'split' end where key = 'records'`;
    const own = newTenantId();
    await state(pair.source.lane, own, 'split');
    const [follows, has] = await planted(pair.target, flip, flip, async () => [
      await refusals(newTenantId()),
      await refusals(own),
    ]);
    expect(codes(follows)).toEqual(['storage_default_differs']);
    expect(follows[0]?.detail).toEqual(['records']);
    expect(has).toEqual([]);
  });

  it('logs_flag_differs', async () => {
    const flip = `update lifecycle.settings
      set value = case value when 'v2' then 'legacy' else 'v2' end where key = 'logs'`;
    const found = await planted(pair.target, flip, flip, () => refusals(newTenantId()));
    expect(codes(found)).toEqual(['logs_flag_differs']);
  });

  it('target_not_empty: every copied table is looked at, and none when the move resumes', async () => {
    const tenantId = newTenantId();
    await seedEveryTable(pair.target.lane, tenantId);
    const found = await refusals(tenantId);
    expect(codes(found)).toEqual(['target_not_empty']);
    expect(found[0]?.detail).toEqual(COPIED_TABLES);
    expect(found[0]?.message).toMatch(/; and \d+ more$/);
    expect(await refusals(tenantId, {}, true)).toEqual([]);
  });

  it('target_not_empty: a target role that only lacks the statistics leaves no table out', async () => {
    const { lane } = pair.target;
    const tenantId = newTenantId();
    await state(lane, tenantId, 'legacy');
    // Only the source needs the statistics, so no refusal would tell that tables were left out.
    const noStats: SqlRunner = {
      query: (text, params) => {
        if (text.includes('pg_read_all_stats')) return Promise.resolve([{ stats: false }] as never);
        if (text.includes('has_table_privilege')) return Promise.resolve([]);
        return lane.query(text, params);
      },
    };
    const found = await refusals(tenantId, { target: { databaseId: 'target', lanes: [noStats] } });
    expect(found.map((r) => [r.code, r.detail])).toEqual([
      ['target_not_empty', ['tenant.storage_state']],
    ]);
  });

  it('answers every refusal, not the first, and no value of a row', async () => {
    const tenantId = newTenantId();
    await state(pair.source.lane, tenantId, 'copying');
    await state(pair.target.lane, tenantId, 'legacy');
    const found = await planted(
      pair.target,
      'alter table tenant.comments add column extra_a int',
      'alter table tenant.comments drop column extra_a',
      () => refusals(tenantId, { source: pair.source.as('admin') }),
    );
    expect(codes(found)).toEqual([
      'replica_refused',
      'stats_refused',
      'columns_differ',
      'storage_copying',
      'target_not_empty',
    ]);
    expect(JSON.stringify(found)).not.toContain(tenantId);
  });

  it('an error that is no refusal comes out, and a side without a lane is one', async () => {
    const lost: SqlRunner = { query: () => Promise.reject(new Error('connection lost')) };
    await expect(
      refusals(newTenantId(), { source: { databaseId: 'source', lanes: [lost] } }),
    ).rejects.toThrow('connection lost');
    await expect(
      refusals(newTenantId(), { target: { databaseId: 'target', lanes: [] } }),
    ).rejects.toThrow('database "target" has no lane');
  });
});
