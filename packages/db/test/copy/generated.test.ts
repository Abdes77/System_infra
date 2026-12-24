// The generated tables of a tenant that moves (TS6DS01c, docs/design/part-33.md section 10): the
// replay makes them in the target, the engine copies them like every record table, and the
// generated tables of other tenants are neither read nor written. Two databases of this file, each
// platform and tenant database in one, so the phase makes real tables in them.
import { inspect } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { copiedTables, copyTenant } from '../../src/copy/bulk.ts';
import { catchUpRound, readHorizon } from '../../src/copy/catchup.ts';
import { GeneratedFailedError, replayGenerated } from '../../src/copy/generated.ts';
import { measureTenant } from '../../src/copy/plan.ts';
import { comparePolicies, policyOf, type TableName } from '../../src/copy/policies.ts';
import { databaseRefusals } from '../../src/copy/preflight.ts';
import { readTenant, writeTenant } from '../../src/copy/session.ts';
import { verifyAndRepair } from '../../src/copy/verify.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { fieldColumn, generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, pollUntil } from '../../src/testing.ts';
import { requestPlanChange, seedPlanned, tableShape } from '../generated/support.ts';
import {
  addRows,
  copyPair,
  FAST,
  horizonPassed,
  insertRow,
  migratorUrl,
  newRow,
  recording,
  registerTenant,
  rowsOf,
  sameRows,
  type TestSide,
} from './kit.ts';

const pair = copyPair('generated');
const quiet = () => {};
const PLACEMENTS: TableName = 'tenant.record_type_placements';
const COLUMNS: TableName = 'tenant.record_type_columns';

type Column = TypeTablePlan['columns'][number];
const numeric = (indexed = false): Column => ({
  fieldId: newId(),
  kind: 'numeric',
  text: false,
  indexed,
});

const phase = async (side: TestSide, tenantId: string) => {
  const options = { env: side.db.env, tenantIds: [tenantId], log: quiet, retryPauseMs: 50 };
  expect((await applyGeneratedMigrations(options)).failed).toEqual([]);
};
/** A type of the tenant with a table of its own in the side's database, made by the phase. */
async function generated(side: TestSide, tenantId: string, columns = [numeric()]) {
  const plan: TypeTablePlan = { v: 1, typeId: newId(), columns };
  const name = await seedPlanned(tenantId, plan, 'tenant', side.db.env);
  await phase(side, tenantId);
  return { plan, table: `tenant.${name}` as TableName };
}
const rowOf = (tenantId: string, plan: TypeTablePlan, value: number) => ({
  ...newRow('tenant.records_v2', tenantId),
  type_id: plan.typeId,
  ...Object.fromEntries(plan.columns.map((c) => [fieldColumn(c.fieldId), value])),
});
const ledger = (side: TestSide, tenantId: string) =>
  side.lane.query<{ name: string; checksum: string }>(
    `select name, checksum from meta.generated_migrations where tenant_id = $1::uuid
      order by substring(name from '[0-9]+$')::int, name`,
    [tenantId],
  );
const hasTable = async (side: TestSide, table: TableName) =>
  (await side.lane.query('select 1 where to_regclass($1) is not null', [table])).length === 1;

const replay = (tenantId: string, log = quiet, env = {}) =>
  replayGenerated({
    from: migratorUrl(pair.source),
    to: migratorUrl(pair.target),
    tenantId,
    log,
    env,
  });
const failure = async (running: Promise<unknown>): Promise<GeneratedFailedError> => {
  const error = await running.then(
    () => new Error('it did not fail'),
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GeneratedFailedError);
  return error as GeneratedFailedError;
};
const refusals = async (tenantId: string, resuming = false) =>
  (await databaseRefusals(pair.source, pair.target, tenantId, { resuming })).map((r) => [
    r.code,
    r.detail,
  ]);

// The tables of others, in the source, in the target and in both, each with a row of its tenant.
const [here, there, both] = [newTenantId(), newTenantId(), newTenantId()];
const others: { side: 'source' | 'target'; tenantId: string; table: TableName }[] = [];

beforeAll(async () => {
  registerTenant(pair.source, here);
  registerTenant(pair.target, there);
  registerTenant(pair.source, both);
  for (const [side, tenantId] of [
    ['source', here],
    ['target', there],
    ['source', both],
  ] as const) {
    const { plan, table } = await generated(pair[side], tenantId);
    others.push({ side, tenantId, table });
    await addRows(pair[side], table, [rowOf(tenantId, plan, 1)]);
    if (tenantId !== both) continue;
    await replay(both);
    others.push({ side: 'target', tenantId, table });
    await addRows(pair.target, table, [rowOf(tenantId, plan, 2)]);
  }
}, 60_000);

const rowsOfOthers = async () => {
  const found: string[][] = [];
  for (const { side, tenantId, table } of others) {
    found.push(await rowsOf(pair[side], tenantId, table));
  }
  return found;
};

describe('policyOf', () => {
  it('gives a generated table the policy of a record table, by its name alone', () => {
    const table: TableName = `tenant.${generatedTableName(newId(), newId())}`;
    expect(policyOf(table)).toEqual({ policy: 'record', keys: [{ id: 'id', type: 'type_id' }] });
    expect(policyOf('tenant.records')?.policy).toBe('record');
    for (const name of [
      table.replace('tenant.', 'other.'),
      `${table}0`,
      table.slice(0, -1),
      'tenant.rt_m_x',
      'tenant.toString',
    ] as TableName[]) {
      expect(policyOf(name), name).toBeUndefined();
    }
  });

  it('asks a generated table for no entry, but for a primary key, its columns and no sequence', () => {
    const name: TableName = `tenant.${generatedTableName(newId(), newId())}`;
    const table = {
      name,
      columns: ['id', 'tenant_id', 'type_id'].map((c) => ({
        name: c,
        type: 'uuid',
        generated: false,
      })),
      primaryKey: ['tenant_id', 'id'],
      uniqueIndexes: [],
      sequences: [],
    };
    expect(comparePolicies([table], {})).toEqual([]);
    expect(comparePolicies([{ ...table, primaryKey: [] }], {})).toEqual([
      `${name}: no primary key`,
    ]);
    expect(comparePolicies([{ ...table, sequences: ['id'] }], {})).toEqual([
      `${name}: column "id" has a sequence the entry does not declare`,
    ]);
  });
});

describe('a tenant with a placed type', () => {
  const tenantId = newTenantId();
  const [first, added] = [numeric(true), numeric()];
  let plan: TypeTablePlan;
  let table: TableName;
  let rows: ReturnType<typeof rowOf>[];
  let from: bigint;
  let before: string[][];
  const texts: string[] = [];
  const sides = () => ({
    source: recording(pair.source, texts),
    target: recording(pair.target, texts),
  });

  beforeAll(async () => {
    registerTenant(pair.source, tenantId);
    ({ plan, table } = await generated(pair.source, tenantId, [first]));
    for (const column of [added, { ...added, indexed: true }]) {
      plan = { ...plan, columns: [first, column] };
      await requestPlanChange(tenantId, plan, 'tenant', pair.source.db.env);
      await phase(pair.source, tenantId);
    }
    await writeTenant(pair.source.lane, tenantId, (tx) =>
      tx.query(`update ${PLACEMENTS} set state = 'moved', rev = 41 where tenant_id = $1::uuid`, [
        tenantId,
      ]),
    );
    rows = [1, 2, 3].map((n) => rowOf(tenantId, plan, n));
    await addRows(pair.source, table, rows);
    before = await rowsOfOthers();
    // Here and not in the case that copies: the wait depends on the open transactions of every
    // other test file and may take longer than a case.
    await horizonPassed(pair.source.lane);
    from = await readHorizon(pair.source.lane);
  }, 60_000);

  it('is not refused for a table only the source has, but when the move resumes', async () => {
    expect(await refusals(tenantId)).toEqual([]);
    expect(await refusals(tenantId, true)).toEqual([
      ['columns_differ', [`${table}: only in "source"`]],
    ]);
  });

  it('gets its table in the target: a replay that stopped after its first entry goes on, a later one does nothing', async () => {
    const names = (await ledger(pair.source, tenantId)).map((r) => r.name);
    expect(names.map((name) => name.split('_').slice(-2).join('_'))).toEqual([
      'create_1',
      'columns_2',
      'index_3',
    ]);
    const stop = (line: string) => {
      if (line.includes('applied')) throw new Error('stopped');
    };
    await failure(replay(tenantId, stop));
    expect((await ledger(pair.target, tenantId)).map((r) => r.name)).toEqual(names.slice(0, 1));
    const column = `${table}.${fieldColumn(added.fieldId)}: only in "source"`;
    expect(await refusals(tenantId)).toEqual([]);
    expect(await refusals(tenantId, true)).toEqual([['columns_differ', [column]]]);

    expect(await replay(tenantId)).toEqual({ applied: names.slice(1), present: names.slice(0, 1) });
    expect(await ledger(pair.target, tenantId)).toEqual(await ledger(pair.source, tenantId));
    const shape = (side: TestSide) => tableShape(side.lane, table.slice('tenant.'.length));
    expect(await shape(pair.target)).toEqual(await shape(pair.source));
    expect((await replay(tenantId)).applied).toEqual([]);
    for (const resuming of [false, true]) expect(await refusals(tenantId, resuming)).toEqual([]);
  });

  it('is copied with its rows, and a change the change log names comes with the next round', async () => {
    const roundStart = Date.now();
    expect(await copyTenant({ ...sides(), tenantId, throttle: FAST, save: async () => {} })).toBe(
      true,
    );
    expect(await sameRows(pair.source, pair.target, tenantId, table)).toBe(3);
    expect(await refusals(tenantId)).toEqual([['target_not_empty', [COLUMNS, PLACEMENTS, table]]]);

    const [changed, removed] = rows as [ReturnType<typeof rowOf>, ReturnType<typeof rowOf>];
    const fresh = rowOf(tenantId, plan, 4);
    await writeTenant(pair.source.lane, tenantId, async (tx) => {
      await tx.query(
        `update ${table} set ${fieldColumn(first.fieldId)} = 9 where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, changed.id],
      );
      await tx.query(`delete from ${table} where tenant_id = $1::uuid and id = $2::uuid`, [
        tenantId,
        removed.id,
      ]);
      await insertRow(tx, table, fresh);
      await tx.query(
        `insert into tenant.change_log (tenant_id, id, type_id, record_id, kind)
         select $1::uuid, gen_random_uuid(), $2::uuid, id::uuid, 'updated'
           from json_array_elements_text($3::text::json) id`,
        [tenantId, plan.typeId, JSON.stringify([changed.id, removed.id, fresh.id])],
      );
    });
    const round = await catchUpRound({
      ...sides(),
      tenantId,
      from,
      roundStart,
      final: true,
      throttle: FAST,
    });
    expect(round).toMatchObject({ recordIds: 3, rows: { [table]: 2 } });
  });

  it('is the same on both sides then, and the source keeps its rows', async () => {
    expect(await verifyAndRepair({ ...sides(), tenantId, throttle: FAST })).toEqual({
      ok: true,
      rounds: 0,
      repaired: [],
      differing: [],
    });
    for (const name of [table, PLACEMENTS, COLUMNS]) {
      expect(await sameRows(pair.source, pair.target, tenantId, name), name).toBeGreaterThan(0);
    }
    expect(await rowsOf(pair.source, tenantId, table)).toHaveLength(3);
    const size = await measureTenant({ source: sides().source, tenantId });
    expect(size.tables.find((t) => t.table === table)).toMatchObject({ policy: 'record', rows: 3 });
  });

  it('left the generated tables of the others alone: no statement names one', async () => {
    expect(texts.some((text) => text.includes(table.slice('tenant.'.length)))).toBe(true);
    for (const other of others) {
      const name = other.table.slice('tenant.'.length);
      expect(texts.filter((text) => text.includes(name))).toEqual([]);
    }
    expect(await rowsOfOthers()).toEqual(before);
  });
});

describe('a replay beside the hourly phase', () => {
  /** Resolves once a backend of the source, other than the one asking, is as `where` says. */
  const seen = (lane: SqlRunner, where: string) =>
    pollUntil(async () => {
      const rows = await lane.query(
        `select 1 from pg_stat_activity
          where datname = current_database() and pid <> pg_backend_pid() and ${where}`,
      );
      return rows.length > 0;
    });

  it('waits for a first table the phase is just making, whose ledger row nobody sees yet', async () => {
    const tenantId = newTenantId();
    registerTenant(pair.source, tenantId);
    const plan: TypeTablePlan = { v: 1, typeId: newId(), columns: [numeric()] };
    const name = await seedPlanned(tenantId, plan, 'tenant', pair.source.db.env);
    const [, holder, watcher] = pair.source.lanes as [SqlRunner, SqlRunner, SqlRunner];
    // The phase makes the table, then stops before its commit: it may not write the placement.
    await holder.query('begin');
    await holder.query(`lock table ${PLACEMENTS} in share mode`);
    let making: Promise<void> | undefined;
    let running: ReturnType<typeof replay> | undefined;
    try {
      making = phase(pair.source, tenantId);
      await seen(watcher, `wait_event_type = 'Lock'`);
      expect(await ledger(pair.source, tenantId)).toEqual([]);
      running = replay(tenantId);
      const first = await Promise.race([
        running.then(() => 'it ended'),
        seen(watcher, `query like '%pg_try_advisory_lock%'`).then(() => 'it waits'),
      ]);
      expect(first).toBe('it waits');
    } finally {
      await holder.query('commit');
      await Promise.allSettled([making, running]);
    }
    await making;
    expect(await running).toEqual({ applied: [`g_${name}_create_1`], present: [] });
    expect(await hasTable(pair.target, `tenant.${name}`)).toBe(true);
    expect(await refusals(tenantId, true)).toEqual([]);
  });

  it('beside a standby refuses for such a table too, once it is made', async () => {
    const tenantId = newTenantId();
    registerTenant(pair.source, tenantId);
    const plan: TypeTablePlan = { v: 1, typeId: newId(), columns: [numeric()] };
    const name = await seedPlanned(tenantId, plan, 'tenant', pair.source.db.env);
    const standby = { STANDBY_URLS: 'main=postgres://nobody@127.0.0.1:1/none' };
    // Planned, and nothing makes it now: nothing to replay.
    expect(await replay(tenantId, quiet, standby)).toEqual({ applied: [], present: [] });
    const lock = "hashtextextended('erp:migrate:meta', 0)";
    const [, holder, watcher] = pair.source.lanes as [SqlRunner, SqlRunner, SqlRunner];
    await holder.query(`select pg_advisory_lock(${lock})`);
    let refused: Promise<GeneratedFailedError> | undefined;
    try {
      refused = failure(replay(tenantId, quiet, standby));
      await seen(watcher, `query like '%pg_try_advisory_lock%'`);
      // What the phase leaves in the ledger when it ends.
      await holder.query(
        `insert into meta.generated_migrations (name, tenant_id, type_id, kind, sql, checksum)
         values ($1, $2::uuid, $3::uuid, 'create', 'select 1', 'x')`,
        [`g_${name}_create_1`, tenantId, plan.typeId],
      );
    } finally {
      await holder.query(`select pg_advisory_unlock(${lock})`);
      await Promise.allSettled([refused]);
    }
    expect((await refused)?.detail).toEqual(['standby_configured']);
    expect(await ledger(pair.target, tenantId)).toEqual([]);
  });
});

describe('the generated tables of other tenants', () => {
  it('refuse nothing, and are no table of the copy, wherever they are', async () => {
    const tenantId = newTenantId();
    for (const resuming of [false, true]) expect(await refusals(tenantId, resuming)).toEqual([]);
    const names = (await copiedTables({ ...pair, tenantId })).map((t) => t.name);
    expect(names.filter((name) => name.startsWith('tenant.rt_m_'))).toEqual([]);
  });

  it('refuse the move when one holds a row of the tenant, on either side', async () => {
    for (const { side, table } of others) {
      const tenantId = newTenantId();
      const row = { ...newRow('tenant.records_v2', tenantId), type_id: newId() };
      await addRows(pair[side], table, [row]);
      const detail = `${side}: ${table}: holds rows of the tenant, but is no table of it`;
      for (const resuming of [false, true]) {
        expect(await refusals(tenantId, resuming)).toEqual([['policy_missing', [detail]]]);
      }
    }
  });
});

describe('a type that is being moved', () => {
  const plant = (tenantId: string, table: TableName, rows: Record<string, unknown>[]) =>
    addRows(
      pair.source,
      table,
      rows.map((row) => ({ ...newRow(table, tenantId), ...row })),
    );

  it.each([
    [PLACEMENTS, 'copying'],
    [PLACEMENTS, 'switching'],
    [PLACEMENTS, 'reverting'],
    [COLUMNS, 'filling'],
  ] as const)('refuses the move of its tenant: %s in %s', async (table, state) => {
    const [tenantId, neighbour] = [newTenantId(), newTenantId()];
    await plant(tenantId, table, [{ state }]);
    for (const resuming of [false, true]) {
      expect(await refusals(tenantId, resuming)).toEqual([['type_move_running', [table]]]);
    }
    expect(await refusals(neighbour)).toEqual([]);
  });

  it('in any other state it is copied as it is, `rev` included', async () => {
    const tenantId = newTenantId();
    const states = [
      'flagged',
      'planned',
      'created',
      'ready',
      'moved',
      'failed',
      'cancelled',
      'reverted',
    ];
    await plant(
      tenantId,
      PLACEMENTS,
      states.map((state, i) => ({ state, rev: 11 + i, updated_at: '2026-01-02T03:04:05Z' })),
    );
    const columns = ['requested', 'added', 'live'];
    await plant(
      tenantId,
      COLUMNS,
      columns.map((state) => ({ state, index_state: 'failed', index_attempts: 3 })),
    );
    expect(await refusals(tenantId)).toEqual([]);
    await copyTenant({ ...pair, tenantId, throttle: FAST, save: async () => {} });
    expect(await sameRows(pair.source, pair.target, tenantId, PLACEMENTS)).toBe(states.length);
    expect(await sameRows(pair.source, pair.target, tenantId, COLUMNS)).toBe(columns.length);
    const revs = await readTenant(pair.target.lane, tenantId, (tx) =>
      tx.query(
        `select rev::int as rev from ${PLACEMENTS} where tenant_id = $1::uuid order by rev`,
        [tenantId],
      ),
    );
    expect(revs).toEqual(states.map((_, i) => ({ rev: 11 + i })));
  });
});

describe('replayGenerated refuses', () => {
  const SECRET = 'postgres://somebody:secret@127.0.0.1:1/none';
  const STANDBY = { STANDBY_URLS: `main=${SECRET}` };
  const tenantId = newTenantId();
  let table: TableName;
  const nothingMade = async () => {
    expect(await hasTable(pair.target, table)).toBe(false);
    expect(await ledger(pair.target, tenantId)).toEqual([]);
  };
  beforeAll(async () => {
    registerTenant(pair.source, tenantId);
    ({ table } = await generated(pair.source, tenantId));
  });

  it('a forged ledger row, with the code of the replay and no URL', async () => {
    const [row] = await ledger(pair.source, tenantId);
    const set = (sql: string) =>
      pair.source.lane.query(
        `update meta.generated_migrations set sql = ${sql} where tenant_id = $1::uuid and name = $2`,
        [tenantId, row?.name],
      );
    await set(`sql || '-- ${SECRET}'`);
    const error = await failure(replay(tenantId));
    await set(`replace(sql, '-- ${SECRET}', '')`);
    expect(error).toMatchObject({ code: 'generated_failed', detail: ['checksum_mismatch'] });
    expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(/postgres:|secret/);
    await nothingMade();
  });

  it('a database that does not answer, or a URL that is none, and names neither', async () => {
    const from = migratorUrl(pair.source);
    for (const [to, detail] of [
      [SECRET, 'ECONNREFUSED'],
      ['no url: secret', 'unknown'],
    ]) {
      const error = await failure(replayGenerated({ from, to: to as string, tenantId, env: {} }));
      expect(error).toMatchObject({ code: 'generated_failed', detail: [detail] });
      expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(
        /postgres:|secret|127\.0\.0\.1/,
      );
    }
    await nothingMade();
  });

  it('beside a standby, before anything runs, unless nothing is left to replay', async () => {
    const error = await failure(replay(tenantId, quiet, STANDBY));
    expect(error).toMatchObject({ code: 'generated_failed', detail: ['standby_configured'] });
    expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(/postgres:|secret/);
    await nothingMade();
    expect((await replay(tenantId)).applied).toHaveLength(1);
    expect((await replay(tenantId, quiet, STANDBY)).applied).toEqual([]);
  });

  it('nothing for a tenant without a ledger row: the target is not opened', async () => {
    const from = migratorUrl(pair.source);
    const options = { from, to: SECRET, tenantId: newTenantId(), env: STANDBY };
    expect(await replayGenerated(options)).toEqual({ applied: [], present: [] });
  });
});
