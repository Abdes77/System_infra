// TS10BS12: a type that was cancelled or moved back is prepared a second time (design
// docs/design/part-33.md 2.6, 2.10, 2.11): the phase keeps its table, adds what the plan has and the
// table lacks, and leaves every column row `live`; it makes no table beyond
// `max_tables_per_database`. On a scratch database of `moved`, never in `erp_moved_tenant` itself:
// what other files could meet there (a table without its policy, an old snapshot, a lower cap) is one
// reason; the index builds of nearly every case are the other. A build waits for the transactions
// other files hold open there while it holds the lock those files' phase waits for: both stand
// still until the build gives up, after more than the time limit of a test.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { fieldColumn, type TypeTablePlan } from '../../src/generated/plan.ts';
import { replayGeneratedMigrations } from '../../src/generated/replay.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedTenants,
  dropStaleGeneratedTables,
  ensureMoved,
  generatedTablesIn,
  movedEnv,
  movedPlatformRow,
  movedTenant,
  requestPlanChange,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
  seedPlanned,
  tableShape,
} from './support.ts';

const SCRATCH_PREFIX = 'erp_t10a_again_';
/** The target of the replay; neither prefix begins with the other. */
const REPLAY_PREFIX = 'erp_t10a_againto_';

/** Where a type lives: a tenant database, and the variables that lead the phase to it. */
interface Place {
  target: DbTarget;
  env: Env;
  /** The `platform.databases` id of its tenants on `moved`. */
  databaseId: string;
  /** The platform tables are in the scratch database too, not on `moved`. */
  ownPlatform?: boolean;
}

let db: ScratchTenantDatabase | undefined;
let replayDb: ScratchTenantDatabase | undefined;
const scratch = (of = db): Place => {
  const { target, env, id } = of as ScratchTenantDatabase;
  return { target, env, databaseId: id };
};
/** The scratch database as a deployment of its own, whose cap concerns no other test file. */
const scratchUrl = (of = db): string => {
  const { env, id } = of as ScratchTenantDatabase;
  return String(env[`MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`]);
};
const alone = (): Place => ({
  target: 'tenant',
  env: {
    MIGRATOR_PLATFORM_DATABASE_URL: scratchUrl(),
    MIGRATOR_TENANT_DATABASE_URL: scratchUrl(),
  },
  databaseId: 'main',
  ownPlatform: true,
});

const tenants: string[] = [];

type Column = TypeTablePlan['columns'][number];
const col = (kind: Column['kind'], indexed = false, text = false): Column => ({
  fieldId: newId(),
  kind,
  text,
  indexed,
});

interface Type {
  place: Place;
  tenantId: string;
  typeId: string;
  plan: TypeTablePlan;
  table: string;
}

const sql = (place: Place, text: string, params: unknown[] = []) =>
  withConn('migrator', place.target, (c) => c.query(text, params), place.env);
const onPlatform = (place: Place, text: string, params: unknown[] = []) =>
  withConn(
    'migrator',
    'platform',
    (c) => c.query(text, params),
    place.ownPlatform ? place.env : movedEnv(),
  );
const asTenant = <T>(type: Type, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  asMovedTenant(type.tenantId, fn, type.place.target, type.place.env);

async function newTenant(place = scratch()): Promise<string> {
  const id = await movedTenant(place.databaseId);
  tenants.push(id);
  if (place.ownPlatform) {
    await onPlatform(
      place,
      `insert into platform.plans (key, name) values ('testing', 'Testing')
       on conflict (key) do nothing`,
    );
    await onPlatform(
      place,
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1::uuid, 'Again', $2, 'active', d.region, d.id, 'testing'
         from platform.databases d where d.id = 'main'`,
      [id, `a${id.replaceAll('-', '').slice(-14)}`],
    );
  }
  return id;
}

/** The platform row of a type, `ddl_pending`, where its phase looks for it. */
async function pending(type: Type, state: string): Promise<void> {
  if (!type.place.ownPlatform) return movedPlatformRow(type.tenantId, type.typeId, state);
  await onPlatform(
    type.place,
    `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
     values ($1, $2, $3, true)
     on conflict (tenant_id, type_id) do update set ddl_pending = true, state = $3`,
    [type.tenantId, type.typeId, state],
  );
}

async function planned(tenantId: string, columns: Column[], place = scratch()): Promise<Type> {
  const plan: TypeTablePlan = { v: 1, typeId: newId(), columns };
  const table = await seedPlanned(tenantId, plan, place.target, place.env);
  const type = { place, tenantId, typeId: plan.typeId, plan, table };
  if (place.ownPlatform) await pending(type, 'planned');
  return type;
}

/** Writes `plan` on the placement and asks for what it adds, where the type lives. */
const changePlan = (type: Type, plan = type.plan) =>
  requestPlanChange(type.tenantId, plan, type.place.target, type.place.env);

const run = (
  types: Type[],
  options: { log?: string[]; lockTimeoutMs?: number; retries?: number } = {},
) => {
  const { log, ...rest } = options;
  return applyGeneratedMigrations({
    env: (types[0] as Type).place.env,
    tenantIds: [...new Set(types.map((t) => t.tenantId))],
    log: (line) => log?.push(line),
    retryPauseMs: 50,
    ...rest,
  });
};
const IMPATIENT = { lockTimeoutMs: 300, retries: 0 };
const NOTHING = { applied: [], failed: [] };

async function created(tenantId: string, columns: Column[], place = scratch()): Promise<Type> {
  const type = await planned(tenantId, columns, place);
  expect(await run([type])).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
  return type;
}

/** Takes the placement through `states`, one update each, as 3301 asks. */
const walk = (type: Type, ...states: string[]) =>
  asTenant(type, async (c) => {
    for (const state of states) {
      await c.query('update tenant.record_type_placements set state = $2 where type_id = $1', [
        type.typeId,
        state,
      ]);
    }
  });
const MOVED = ['copying', 'ready', 'switching', 'moved'];

/**
 * A `cancelled` or `reverted` type planned anew, as the watch job does: existing rows stay, a new
 * field gets a row `requested`, a field indexed since gets its index asked.
 */
async function plannedAgain(type: Type, columns = type.plan.columns): Promise<Type> {
  const plan = { ...type.plan, columns };
  await walk(type, 'flagged');
  await changePlan(type, plan);
  await asTenant(type, async (c) => {
    for (const { fieldId, indexed } of columns) {
      if (!indexed) continue;
      await c.query(
        `update tenant.record_type_columns set index_state = 'requested'
          where type_id = $1 and field_id = $2 and index_state = 'none'`,
        [type.typeId, fieldId],
      );
    }
  });
  await walk(type, 'planned');
  const next = { ...type, plan };
  await pending(next, 'planned');
  return next;
}

const placement = (type: Type) =>
  asTenant(type, async (c) => {
    const [row] = await c.query<{
      state: string;
      table_name: string | null;
      table_created_at: Date | null;
      last_error: unknown;
      rev: string;
      updated_at: Date;
    }>(
      `select state, table_name, table_created_at, last_error, rev::text as rev, updated_at
         from tenant.record_type_placements where type_id = $1`,
      [type.typeId],
    );
    return row;
  });

/** Per field of the plan its column row, as `<kind><+ when text class> <state> <index state>`. */
const rowsOf = (type: Type) =>
  asTenant(type, async (c) => {
    const rows = await c.query<{ id: string; shown: string }>(
      `select field_id::text as id,
              kind || case when text_class then '+' else '' end || ' ' || state || ' ' || index_state
                || case when index_attempts > 0 then ' ' || index_attempts else '' end as shown
         from tenant.record_type_columns where type_id = $1`,
      [type.typeId],
    );
    const shown = new Map(rows.map((r) => [r.id, r.shown]));
    expect(shown.size).toBe(type.plan.columns.length);
    return type.plan.columns.map((x) => shown.get(x.fieldId));
  });

async function mirror(type: Type) {
  const [row] = await onPlatform(
    type.place,
    `select state, ddl_pending, last_error from platform.record_type_moves
      where tenant_id = $1 and type_id = $2`,
    [type.tenantId, type.typeId],
  );
  return row;
}

const ledger = async (type: Type): Promise<string[]> =>
  (
    await sql(
      type.place,
      `select name from meta.generated_migrations where tenant_id = $1 and type_id = $2
        order by substring(name from '[0-9]+$')::int`,
      [type.tenantId, type.typeId],
    )
  ).map((r) => String(r.name).slice(`g_${type.table}_`.length));

const shape = (type: Type) =>
  withConn('migrator', type.place.target, (c) => tableShape(c, type.table), type.place.env);
const oid = async (type: Type) =>
  (await sql(type.place, `select ('tenant.' || $1)::regclass::oid::int as oid`, [type.table]))[0];
const indexesOf = async (type: Type): Promise<string[]> =>
  (
    await sql(
      type.place,
      `select c.relname::text as name from pg_index i join pg_class c on c.oid = i.indexrelid
        where i.indrelid = ('tenant.' || $1)::regclass and i.indisvalid order by 1`,
      [type.table],
    )
  )
    .map((r) => String(r.name).slice(type.table.length + 1))
    .filter((name) => /^i[0-9]/.test(name));

/** Runs `fn` while a session holds what `take` took in an open transaction. */
const whileHolding = <T>(
  place: Place,
  take: (c: SqlRunner) => Promise<unknown>,
  fn: () => Promise<T>,
): Promise<T> =>
  withConn(
    'migrator',
    place.target,
    async (c) => {
      await c.query('begin');
      try {
        await take(c);
        return await fn();
      } finally {
        await c.query('rollback');
      }
    },
    place.env,
  );

/**
 * A type whose table grew after its `create`: a column with an index of its own, and a system
 * column by parity. Its ledger: `create_1`, `columns_2`, `index_3`, `parity_4`.
 */
async function grown(tenantId: string, place = scratch()): Promise<Type> {
  let type = await created(tenantId, [col('text', true, true), col('money', true)], place);
  const plan = { ...type.plan, columns: [...type.plan.columns, col('numeric', true)] };
  await changePlan(type, plan);
  // The helper asks the index of a field it knows already.
  await changePlan(type, plan);
  type = { ...type, plan };
  await pending(type, 'created');
  // As if the records table had gained this column since.
  await sql(place, `alter table tenant."${type.table}" drop column updated_by`);
  expect((await run([type])).failed).toEqual([]);
  expect(await ledger(type)).toEqual(['create_1', 'columns_2', 'index_3', 'parity_4']);
  return type;
}

beforeAll(async () => {
  await ensureMoved();
  db = await scratchTenantDatabase(SCRATCH_PREFIX);
  replayDb = await scratchTenantDatabase(REPLAY_PREFIX);
}, 120_000);

afterAll(async () => {
  await deleteMovedTenants(tenants);
  await db?.drop();
  await replayDb?.drop();
}, 60_000);

describe('a type is prepared a second time', () => {
  it('a cancelled type is prepared again after its table grew: the table stays, what it lacks is added', async () => {
    let type = await grown(await newTenant());
    const before = { oid: await oid(type), at: (await placement(type))?.table_created_at };
    await walk(type, 'cancelled');
    // Meanwhile the records table gained another column, and the type two fields.
    await sql(type.place, `alter table tenant."${type.table}" drop column updated_at`);
    type = await plannedAgain(type, [...type.plan.columns, col('money', true), col('jsonb')]);
    expect(await run([type])).toEqual({
      applied: ['columns_5', 'index_6', 'parity_7'].map((x) => `g_${type.table}_${x}`),
      failed: [],
    });
    expect(await rowsOf(type)).toEqual([
      'text+ live ready',
      'money live ready',
      'numeric live ready',
      'money live ready',
      'jsonb live none',
    ]);
    expect(await indexesOf(type)).toEqual(['i1', 'i1u', 'i2', 'i3', 'i4']);
    expect(await oid(type)).toEqual(before.oid);
    expect(await placement(type)).toMatchObject({
      state: 'created',
      table_name: type.table,
      table_created_at: before.at,
      last_error: null,
    });
    expect(await mirror(type)).toEqual({ state: 'created', ddl_pending: false, last_error: null });
    const { columns } = (await shape(type)) as { columns: { name: string; type: string }[] };
    const [, , , money, json] = type.plan.columns as [Column, Column, Column, Column, Column];
    expect(columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'updated_at' }),
        expect.objectContaining({ name: fieldColumn(money.fieldId), type: 'bigint' }),
        expect.objectContaining({ name: `${fieldColumn(money.fieldId)}_currency`, type: 'text' }),
        expect.objectContaining({ name: fieldColumn(json.fieldId), type: 'jsonb' }),
      ]),
    );
  });

  it('a type moved back while a field was added or filling has only live columns when it is created again', async () => {
    let type = await created(await newTenant(), [col('numeric')]);
    await walk(type, ...MOVED);
    const [added, filling] = [col('date'), col('text', false, true)];
    type = { ...type, plan: { ...type.plan, columns: [...type.plan.columns, added, filling] } };
    await changePlan(type);
    expect((await run([type])).applied).toEqual([`g_${type.table}_columns_2`]);
    await asTenant(type, (c) =>
      c.query(`update tenant.record_type_columns set state = 'filling' where field_id = $1`, [
        filling.fieldId,
      ]),
    );
    expect(await rowsOf(type)).toEqual([
      'numeric live none',
      'date added none',
      'text+ filling none',
    ]);
    await walk(type, 'reverting', 'reverted');
    const before = await shape(type);
    type = await plannedAgain(type);
    expect(await run([type])).toEqual(NOTHING);
    expect(await rowsOf(type)).toEqual(['numeric live none', 'date live none', 'text+ live none']);
    expect((await placement(type))?.state).toBe('created');
    expect(await shape(type)).toEqual(before);
  });

  it('a column that was asked for and never made before the cancel is made and live', async () => {
    let type = await created(await newTenant(), [col('numeric')]);
    type = { ...type, plan: { ...type.plan, columns: [...type.plan.columns, col('uuid', true)] } };
    await changePlan(type);
    await walk(type, 'cancelled');
    type = await plannedAgain(type);
    expect((await run([type])).applied).toEqual([
      `g_${type.table}_columns_2`,
      `g_${type.table}_index_3`,
    ]);
    expect(await rowsOf(type)).toEqual(['numeric live none', 'uuid live ready']);
  });

  it('a plan that disagrees with a made column runs no DDL', async () => {
    const tenantId = await newTenant();
    const extra = col('date');
    const [text, number] = [col('text', false, true), col('numeric')];
    const cases: { what: string; columns: Column[]; fieldId: string }[] = [
      {
        what: 'another kind',
        columns: [text, { ...number, kind: 'date' }, extra],
        fieldId: number.fieldId,
      },
      {
        what: 'another text flag',
        columns: [{ ...text, text: false }, number, extra],
        fieldId: text.fieldId,
      },
      {
        what: 'a column row outside the plan',
        columns: [text, extra],
        fieldId: number.fieldId,
      },
    ];
    let type = await created(tenantId, [text, number]);
    const [before, made] = [await shape(type), type.plan.columns];
    for (const { what, columns, fieldId } of cases) {
      await walk(type, 'cancelled');
      type = await plannedAgain(type, columns);
      const error = { code: 'plan_mismatch', fieldId };
      expect(await run([type]), what).toEqual({
        applied: [],
        failed: [{ name: `g_${type.table}_columns_2`, error: 'plan_mismatch' }],
      });
      expect(await shape(type), what).toEqual(before);
      expect(await placement(type), what).toMatchObject({ state: 'planned', last_error: error });
      expect(await mirror(type), what).toEqual({
        state: 'planned',
        ddl_pending: true,
        last_error: error,
      });
    }
    // A field of the plan nobody wrote a row for: the copy would leave its column empty.
    const rowless = col('uuid');
    const written = [...made, extra];
    const setPlan = (columns: Column[]) =>
      asTenant(type, (c) =>
        c.query('update tenant.record_type_placements set plan = $2::jsonb where type_id = $1', [
          type.typeId,
          JSON.stringify({ ...type.plan, columns }),
        ]),
      );
    await setPlan([...written, rowless]);
    expect((await run([type])).failed.map((f) => f.error)).toEqual(['plan_mismatch']);
    expect((await placement(type))?.last_error).toEqual({
      code: 'plan_mismatch',
      fieldId: rowless.fieldId,
    });
    expect(await shape(type)).toEqual(before);
    // The plan is right again: the type goes on and the error is gone.
    await setPlan(written);
    type = { ...type, plan: { ...type.plan, columns: written } };
    expect(await run([type])).toEqual({ applied: [`g_${type.table}_columns_2`], failed: [] });
    expect(await placement(type)).toMatchObject({ state: 'created', last_error: null });
    expect(await rowsOf(type)).toEqual(['text+ live none', 'numeric live none', 'date live none']);
  });

  it('a plan that disagrees with a made column adds no column and builds no index to a type that has its table either', async () => {
    for (const asks of ['a column', 'an index'] as const) {
      const tenantId = await newTenant();
      const [first, second] = [col('numeric'), col('date')];
      const type = await created(tenantId, [first, second]);
      const before = await shape(type);
      const wrong: Column[] = [
        { ...first, kind: 'text' },
        { ...second, indexed: asks === 'an index' },
        ...(asks === 'a column' ? [col('uuid')] : []),
      ];
      await changePlan(type, { ...type.plan, columns: wrong });
      const result = await run([type]);
      expect(result.applied, asks).toEqual([]);
      expect(
        result.failed.map((f) => f.error),
        asks,
      ).toEqual(['plan_mismatch']);
      expect(await shape(type), asks).toEqual(before);
      expect((await placement(type))?.last_error, asks).toEqual({
        code: 'plan_mismatch',
        fieldId: first.fieldId,
      });
    }
  });

  it('a column row says what the phase made, also when it was asked for as something else', async () => {
    const made = await planned(await newTenant(), [col('text', false, true)]);
    const wrong = (type: Type, fieldId?: string) =>
      asTenant(type, (c) =>
        c.query(
          `update tenant.record_type_columns set kind = 'numeric', text_class = false
            where type_id = $1 and field_id = $2`,
          [type.typeId, fieldId],
        ),
      );
    await wrong(made, made.plan.columns[0]?.fieldId);
    expect((await run([made])).failed).toEqual([]);
    expect(await rowsOf(made)).toEqual(['text+ live none']);
    const later = col('text', false, true);
    const plan = { ...made.plan, columns: [...made.plan.columns, later] };
    await changePlan(made, plan);
    await wrong(made, later.fieldId);
    expect((await run([made])).failed).toEqual([]);
    expect(await rowsOf({ ...made, plan })).toEqual(['text+ live none', 'text+ added none']);
  });

  it('a table that lost its policy is refused, and so is one with another key, column type, row security or persistence', async () => {
    const place = scratch();
    const tenantId = await newTenant(place);
    const field = col('numeric');
    const column = fieldColumn(field.fieldId);
    const changes: Record<string, (t: string) => string[]> = {
      'no policy': (t) => [`drop policy tenant_isolation on ${t}`],
      'an open policy': (t) => [
        `drop policy tenant_isolation on ${t}`,
        `create policy tenant_isolation on ${t} using (true) with check (true)`,
      ],
      'a second policy': (t) => [`create policy another on ${t} using (true)`],
      'row security not forced': (t) => [`alter table ${t} no force row level security`],
      'row security off': (t) => [`alter table ${t} disable row level security`],
      'another key': (t) => [
        `alter table ${t} drop constraint "${t.slice(8, -1)}_pkey"`,
        `alter table ${t} add primary key (id)`,
      ],
      'another type of a column': (t) => [`alter table ${t} alter column "${column}" type text`],
      unlogged: (t) => [`alter table ${t} set unlogged`],
    };
    for (const [what, change] of Object.entries(changes)) {
      // One field in every type: a field id is unique within its type only.
      let type = await created(tenantId, [field], place);
      await walk(type, 'cancelled');
      for (const statement of change(`tenant."${type.table}"`)) await sql(place, statement);
      const before = await shape(type);
      type = await plannedAgain(type, [field, col('date')]);
      expect(await run([type]), what).toEqual({
        applied: [],
        failed: [{ name: `g_${type.table}_columns_2`, error: 'table_mismatch' }],
      });
      expect(await shape(type), what).toEqual(before);
      expect((await placement(type))?.state, what).toBe('planned');
      // Out of the way of the next one.
      await walk(type, 'cancelled');
      await onPlatform(
        place,
        'update platform.record_type_moves set ddl_pending = false where type_id = $1',
        [type.typeId],
      );
      await sql(place, `drop table tenant."${type.table}"`);
    }
  });

  it('a table the ledger knows and the database lost is not made a second time', async () => {
    const place = scratch();
    let type = await created(await newTenant(place), [col('numeric')], place);
    await walk(type, 'cancelled');
    await sql(place, `drop table tenant."${type.table}"`);
    type = await plannedAgain(type);
    expect(await run([type])).toEqual({
      applied: [],
      failed: [{ name: `g_${type.table}_columns_2`, error: 'table_missing' }],
    });
    expect(await ledger(type)).toEqual(['create_1']);
  });

  it('a second run changes nothing after a second preparation', async () => {
    let type = await grown(await newTenant());
    await walk(type, 'cancelled');
    type = await plannedAgain(type, [...type.plan.columns, col('date', true)]);
    expect((await run([type])).failed).toEqual([]);
    const state = async () => ({
      shape: await shape(type),
      placement: await placement(type),
      rows: await rowsOf(type),
      ledger: await ledger(type),
    });
    const before = await state();
    await pending(type, 'planned');
    expect(await run([type])).toEqual(NOTHING);
    expect(await state()).toEqual(before);
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: false });
    // And a third preparation with the same plan needs no DDL.
    await walk(type, 'cancelled');
    type = await plannedAgain(type);
    expect(await run([type])).toEqual(NOTHING);
    expect(await state()).toMatchObject({
      shape: before.shape,
      rows: before.rows,
      ledger: before.ledger,
      placement: { state: 'created' },
    });
  });

  it('a new table is made as before', async () => {
    const type = await planned(await newTenant(), [
      col('text', true, true),
      col('money', true),
      col('boolean', true),
      col('numeric'),
    ]);
    // An index asked under an earlier plan, for a field this plan does not index.
    await asTenant(type, (c) =>
      c.query(
        `update tenant.record_type_columns set index_state = 'requested'
          where type_id = $1 and kind = 'numeric'`,
        [type.typeId],
      ),
    );
    expect(await run([type])).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
    expect(await rowsOf(type)).toEqual([
      'text+ live ready',
      'money live ready',
      'boolean live none',
      'numeric live none',
    ]);
    expect(await indexesOf(type)).toEqual(['i1', 'i1u', 'i2']);
    expect(await placement(type)).toMatchObject({
      state: 'created',
      table_name: type.table,
      table_created_at: expect.any(Date),
      last_error: null,
    });
    expect(await mirror(type)).toEqual({ state: 'created', ddl_pending: false, last_error: null });
  });

  it('the ledger of a type prepared twice replays on another database', async () => {
    let type = await created(await newTenant(), [col('text', true, true), col('money', true)]);
    const wider = { ...type.plan, columns: [...type.plan.columns, col('numeric', true)] };
    await changePlan(type, wider);
    expect((await run([type])).failed).toEqual([]);
    await walk(type, 'cancelled');
    type = await plannedAgain({ ...type, plan: wider }, [...wider.columns, col('money', true)]);
    expect((await run([type])).failed).toEqual([]);
    const twice = ['create_1', 'columns_2', 'columns_3', 'index_4', 'index_5'];
    expect(await ledger(type)).toEqual(twice);
    const replayed = await replayGeneratedMigrations({
      tenantId: type.tenantId,
      from: scratchUrl(),
      to: scratchUrl(replayDb),
      log: () => {},
    });
    expect(replayed).toEqual({
      applied: twice.map((x) => `g_${type.table}_${x}`),
      present: [],
    });
    expect(await shape({ ...type, place: scratch(replayDb) })).toEqual(await shape(type));
  });

  it('a missing index of a kept table is built and only then ready', async () => {
    const place = scratch();
    let type = await grown(await newTenant(place), place);
    await walk(type, 'cancelled');
    // One of the two indexes the `create` made for the text, and the one of an `index` entry.
    for (const name of ['i1u', 'i3']) {
      await sql(place, `drop index tenant."${type.table}_${name}"`);
    }
    // The index of the money field was given up earlier; here it is there after all.
    await asTenant(type, (c) =>
      c.query(
        `update tenant.record_type_columns set index_state = 'failed', index_attempts = 3
          where type_id = $1 and kind in ('money', 'numeric')`,
        [type.typeId],
      ),
    );
    type = await plannedAgain(type);
    // An old snapshot stops every concurrent build: the table is there, the indexes are not.
    const waiting = await whileHolding(
      place,
      async (c) => {
        await c.query('set transaction isolation level repeatable read');
        await c.query('select count(*) from meta.schema_migrations');
      },
      () => run([type], IMPATIENT),
    );
    // `i1` stands since the `create`; it gets an entry of its own, as at stop point (b).
    expect(waiting).toEqual({
      applied: [`g_${type.table}_index_5`],
      failed: [{ name: `g_${type.table}_index_6`, error: 'ddl_failed' }],
    });
    expect((await placement(type))?.state).toBe('created');
    expect(await indexesOf(type)).toEqual(['i1', 'i2']);
    // Given up before, asked anew: with new attempts.
    expect(await rowsOf(type)).toEqual([
      'text+ live requested',
      'money live ready 3',
      'numeric live requested',
    ]);
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: true });

    // Both are built; `i3` has its entry in the ledger already.
    expect(await run([type])).toEqual({ applied: [`g_${type.table}_index_6`], failed: [] });
    expect(await indexesOf(type)).toEqual(['i1', 'i1u', 'i2', 'i3']);
    expect((await rowsOf(type)).map((x) => x?.split(' ')[2])).toEqual(['ready', 'ready', 'ready']);
    expect(await mirror(type)).toMatchObject({ ddl_pending: false, last_error: null });
  });

  it('an index of a kept table that a killed build left invalid is built anew, never called ready as it is', async () => {
    let type = await created(await newTenant(), [col('numeric', true)]);
    const index = `${type.table}_i1`;
    const column = fieldColumn((type.plan.columns[0] as Column).fieldId);
    await sql(type.place, `drop index tenant."${index}"`);
    // Two rows with one value: a unique build of that name fails and leaves its index behind.
    await asTenant(type, async (c) => {
      for (let i = 0; i < 2; i++) {
        await c.query(
          `insert into tenant."${type.table}" (tenant_id, id, type_id, "${column}")
           values ($1, $2, $3, 7)`,
          [type.tenantId, newId(), type.typeId],
        );
      }
    });
    await expect(
      sql(
        type.place,
        `create unique index concurrently "${index}" on tenant."${type.table}" ("${column}")`,
      ),
    ).rejects.toMatchObject({ code: '23505' });
    const [left] = await sql(
      type.place,
      `select indisvalid as valid from pg_index where indexrelid = ('tenant.' || $1)::regclass`,
      [index],
    );
    expect(left?.valid).toBe(false);
    await walk(type, 'cancelled');
    type = await plannedAgain(type);
    expect(await run([type])).toEqual({ applied: [`g_${type.table}_index_2`], failed: [] });
    expect(await indexesOf(type)).toEqual(['i1']);
    expect(await rowsOf(type)).toEqual(['numeric live ready']);
    expect(await mirror(type)).toEqual({ state: 'created', ddl_pending: false, last_error: null });
  });

  it('an index that is no longer asked for is not built, and one given up is no error any more', async () => {
    const [ready, failed, asked] = [col('numeric', true), col('date', true), col('uuid', true)];
    let type = await created(await newTenant(), [ready, failed, asked]);
    await asTenant(type, async (c) => {
      for (const [fieldId, ...states] of [
        [failed.fieldId, 'failed'],
        [asked.fieldId, 'failed', 'requested'],
      ] as string[][]) {
        for (const state of states) {
          await c.query(
            'update tenant.record_type_columns set index_state = $2 where field_id = $1',
            [fieldId, state],
          );
        }
      }
      await c.query(
        'update tenant.record_type_placements set last_error = $2::jsonb where type_id = $1',
        [type.typeId, JSON.stringify({ code: 'index_failed', fieldId: failed.fieldId })],
      );
    });
    await walk(type, 'cancelled');
    const plain = type.plan.columns.map((x) => ({ ...x, indexed: false }));
    type = await plannedAgain(type, plain);
    expect(await run([type])).toEqual(NOTHING);
    // Nothing is dropped: an index that stands goes on being used.
    expect(await rowsOf(type)).toEqual(['numeric live ready', 'date live none', 'uuid live none']);
    expect(await placement(type)).toMatchObject({ state: 'created', last_error: null });
    expect(await mirror(type)).toEqual({ state: 'created', ddl_pending: false, last_error: null });
  });

  it('a plan in another order meets the index of another field: refused, nothing runs', async () => {
    const [a, b] = [col('numeric', true), col('date', true)];
    let type = await created(await newTenant(), [a, b]);
    await walk(type, 'cancelled');
    const before = await shape(type);
    type = await plannedAgain(type, [b, a, col('uuid')]);
    expect((await run([type])).failed.map((f) => f.error)).toEqual(['index_mismatch']);
    expect(await shape(type)).toEqual(before);
    expect((await placement(type))?.state).toBe('planned');
  });

  it('a tenant that holds its kept table open delays only its own preparation', async () => {
    const place = scratch();
    let [slow, other] = [
      await created(await newTenant(place), [col('numeric')], place),
      await created(await newTenant(place), [col('numeric')], place),
    ];
    for (const type of [slow, other]) await walk(type, 'cancelled');
    slow = await plannedAgain(slow, [...slow.plan.columns, col('date')]);
    other = await plannedAgain(other, [...other.plan.columns, col('date')]);
    const before = await shape(slow);
    const result = await whileHolding(
      place,
      async (c) => {
        await c.query("select set_config('app.tenant_id', $1, true)", [slow.tenantId]);
        await c.query(`select count(*) from tenant."${slow.table}"`);
      },
      () => run([slow, other], IMPATIENT),
    );
    expect(result).toEqual({
      applied: [`g_${other.table}_columns_2`],
      failed: [{ name: `g_${slow.table}_columns_2`, error: 'ddl_failed' }],
    });
    expect(await shape(slow)).toEqual(before);
    // It only waited: that is no error of the type.
    expect(await placement(slow)).toMatchObject({ state: 'planned', last_error: null });
    expect((await placement(other))?.state).toBe('created');
    expect(await run([slow, other])).toEqual({
      applied: [`g_${slow.table}_columns_2`],
      failed: [],
    });
  });
});

describe('the cap on generated tables', () => {
  const count = async (): Promise<number> =>
    (await withConn('migrator', 'tenant', generatedTablesIn, alone().env)).length;
  const setCap = (cap: number) =>
    onPlatform(
      alone(),
      'update platform.record_type_move_settings set max_tables_per_database = $1 where id = 1',
      [cap],
    );
  /** The database holds at least one table, and exactly as many as staff allow. */
  const full = async (place: Place): Promise<Type> => {
    await setCap(1000);
    const type = await created(await newTenant(place), [col('numeric')], place);
    await setCap(await count());
    return type;
  };
  const CAPPED = { code: 'table_cap' };

  it('at the cap no table is made and the type waits', async () => {
    const place = alone();
    await full(place);
    const tenantId = await newTenant(place);
    const types = [
      await planned(tenantId, [col('numeric', true)], place),
      await planned(tenantId, [col('date')], place),
    ];
    const before = await count();
    const log: string[] = [];
    // It waits: neither applied nor failed, so `--generated` does not exit 1 for it.
    expect(await run(types, { log })).toEqual(NOTHING);
    expect(await count()).toBe(before);
    expect(log.filter((line) => line.includes('waits: its database has'))).toHaveLength(2);
    for (const type of types) {
      expect(await placement(type)).toMatchObject({
        state: 'planned',
        table_name: null,
        last_error: CAPPED,
      });
      expect(await mirror(type)).toEqual({
        state: 'planned',
        ddl_pending: true,
        last_error: CAPPED,
      });
      expect(await ledger(type)).toEqual([]);
    }
    expect(await rowsOf(types[0] as Type)).toEqual(['numeric requested requested']);

    // Room for one: many types can be planned between two runs, one table is made.
    await setCap(before + 1);
    expect((await run(types)).applied).toHaveLength(1);
    expect(await count()).toBe(before + 1);
    await setCap(before + 2);
    expect((await run(types)).applied).toHaveLength(1);
    for (const type of types) {
      expect(await placement(type)).toMatchObject({ state: 'created', last_error: null });
      expect(await mirror(type)).toEqual({
        state: 'created',
        ddl_pending: false,
        last_error: null,
      });
    }
  });

  it('without the row of the settings no table is made', async () => {
    const place = alone();
    await setCap(1000);
    const type = await planned(await newTenant(place), [col('numeric')], place);
    await onPlatform(place, 'delete from platform.record_type_move_settings');
    try {
      expect(await run([type])).toEqual(NOTHING);
      expect((await placement(type))?.last_error).toEqual(CAPPED);
    } finally {
      await onPlatform(place, 'insert into platform.record_type_move_settings default values');
    }
  });

  it('a type whose table exists passes the cap in the phase', async () => {
    const place = alone();
    await setCap(1000);
    const tenantId = await newTenant(place);
    let kept = await created(tenantId, [col('numeric')], place);
    let adopted = await created(tenantId, [col('date', true)], place);
    await full(place);
    for (const type of [kept, adopted]) await walk(type, 'cancelled');
    kept = await plannedAgain(kept, [...kept.plan.columns, col('uuid')]);
    adopted = await plannedAgain(adopted);
    // Stop point (c): the table of this one has no ledger row.
    await sql(place, 'delete from meta.generated_migrations where type_id = $1', [adopted.typeId]);
    const result = await run([kept, adopted]);
    expect(result.failed).toEqual([]);
    expect(result.applied.sort()).toEqual(
      [`g_${kept.table}_columns_2`, `g_${adopted.table}_create_1`].sort(),
    );
    for (const type of [kept, adopted]) {
      expect(await placement(type)).toMatchObject({ state: 'created', last_error: null });
    }
  });

  it('the tables a killed test run left do not fill the database for the next one', async () => {
    const place = scratch();
    const type = await created(await newTenant(), [col('numeric')]);
    const left = `rt_m_${'0'.repeat(40)}`;
    const old = '01900000-0000-7000-8000-000000000000';
    await sql(place, `create table tenant."${left}" (id int)`);
    await sql(place, `comment on table tenant."${left}" is '{"tenantId":"${old}"}'`);
    expect(await dropStaleGeneratedTables(place.target, place.env)).toEqual([left]);
    const there = await withConn('migrator', place.target, generatedTablesIn, place.env);
    expect(there).not.toContain(left);
    expect(there).toContain(type.table);
  });

  it('a second run at the cap leaves rev as it is', async () => {
    const place = alone();
    await full(place);
    const type = await planned(await newTenant(place), [col('numeric')], place);
    expect(await run([type])).toEqual(NOTHING);
    const before = await placement(type);
    expect(before?.last_error).toEqual(CAPPED);
    expect(await run([type])).toEqual(NOTHING);
    expect(await placement(type)).toEqual(before);
    expect(await mirror(type)).toMatchObject({ ddl_pending: true, last_error: CAPPED });
  });
});
