// K1, the cases of design docs/design/part-33.md 5.1 (track TS10A, step TS10AS09): one `describe`
// per bullet, against the code as built (migrations 3300 and 3301, `packages/db/src/generated`).
//
//   1. the three tenant tables of 3301 are reached by the table cases of tables.test.ts through
//      their row factories (packages/db/test/tenant-rows.ts);
//   2. `platform_api.record_type_move_report` never writes a request or confirmation column and
//      refuses a malformed batch; `record_type_moves_for(A)` answers rows of A only;
//   3. `erp_client` holds no privilege on the two platform tables;
//   4. the transition triggers of 3301 refuse each change the app roles may not make;
//   5. the renderer refuses hostile plans, and every identifier it renders keeps the pattern;
//   6. on the target `moved`, a generated table made by the phase is a tenant table like any
//      other: the isolation probe finds no defect in it, the app roles hold exactly the default
//      privileges of schema `tenant` (`erp_dispatch` none), row security keeps tenant B's rows
//      from A, and `tenant_fn.purge_tenant` removes one tenant's rows;
//   7. on `moved`, a forged platform row naming tenant B for a type placed only in A makes no
//      table named for B; and a tenant's own `last_error` neither stops the phase for another
//      tenant nor reaches the platform row unless it has the shape the report function takes; and
//      a lock a tenant holds on its own platform row fails that tenant's item alone;
//   8. the guard of TS10AS01 (`generatedTablesIn`) finds a planted generated table.
//
// The isolation-probe job (`probeIsolation`, part 11) and `tenant_fn.purge_tenant` (0003) reach
// `rt_m_` tables unchanged: both walk schema `tenant` from the catalog, so a generated table is
// examined and purged with no change to either (design 2.3); case 6 proves it on a real one.
//
// Cases 1 to 4 run on the test target, inside transactions that are rolled back or on tenants
// purged afterwards; case 5 is pure. Generated tables are made only on `moved` (design 2.3: never
// on `test`) and dropped in `afterAll` through `dropGeneratedTables`, under the lock of the
// migration runner (test cleanup only; product code never drops one); case 8 uses a scratch copy
// of the template under a prefix of its own, dropped at the end of the case. Fixtures are written
// as `erp_migrator`; every id comes from `newId()`.
import './faults.ts';
import {
  applyGeneratedMigrations,
  type BaseColumn,
  checkRenderedSql,
  GeneratedPlanError,
  generatedTableName,
  probeIsolation,
  renderColumns,
  renderCreate,
  renderIndex,
  renderParity,
  type SqlRunner,
  type TypeTablePlan,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  generatedTablesIn,
  movedEnv,
  movedPlatformRow,
  movedTenant,
  SCRATCH_K1_PREFIX,
  scratchGuardDatabase,
  scratchTenantDatabases,
  seedPlanned,
  underGeneratedLock,
} from '../../../db/test/generated/support.ts';
import { tenantRows } from './registry.ts';

const SET = `select set_config('app.tenant_id', $1, true)`;
const APP_ROLES = ['client', 'admin'] as const;
const quiet = (): void => {};

/** A refusal as PostgreSQL gives it: SQLSTATE, message and, when there is one, the detail. */
interface Refusal {
  code: string;
  message: string;
  detail?: string;
}

/**
 * The rows a statement answers (`n` of its first row, else the number of rows), or its refusal;
 * in a savepoint, so the transaction goes on after a refusal.
 */
async function attempt(
  c: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<number | Refusal> {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(text, params);
    await c.query('release savepoint attempt');
    const first = rows[0];
    return first && 'n' in first ? Number(first.n) : rows.length;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const error = e as { code?: unknown; message?: unknown; detail?: unknown };
    return {
      code: String(error.code ?? ''),
      message: String(error.message ?? e),
      ...(typeof error.detail === 'string' && error.detail !== '' ? { detail: error.detail } : {}),
    };
  }
}

/** A DML statement that answers `n`, the rows it reached. */
const counted = (dml: string): string =>
  `with x as (${dml} returning 1) select count(*)::int as n from x`;

/**
 * Both refusals are SQLSTATE 42501, so each case names the one it means: a missing grant must not
 * pass for row security, nor the other way round.
 */
const rowSecurity = (table: string): Refusal => ({
  code: '42501',
  message: `new row violates row-level security policy for table "${table}"`,
});
const NO_PRIVILEGE: Refusal = {
  code: '42501',
  message: expect.stringMatching(/^permission denied for (schema platform|table record_type_move)/),
};

// ---------------------------------------------------------------------------------------------
// 1. The three tenant tables of 3301 and the table cases

const MOVE_TABLES = ['record_type_placements', 'record_type_columns', 'record_type_move_dirty'];

describe('1. the tenant tables of 3301 are reached by the table cases through their row factories', () => {
  it('every tenant database of the run lists the three tables in schema tenant, and each has a row factory', async () => {
    for (const db of tenantDatabases()) {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select c.relname::text as name from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any ($1::text[])
            order by 1`,
          [MOVE_TABLES],
        ),
      );
      expect(
        rows.map((r) => r.name),
        db.name,
      ).toEqual([...MOVE_TABLES].sort());
    }
    expect(MOVE_TABLES.filter((t) => typeof tenantRows[t] !== 'function')).toEqual([]);
  });

  for (const role of APP_ROLES) {
    it(`as erp_${role}, each factory row passes the transition trigger for its own tenant, and for another tenant row security refuses it (42501), as the table cases expect`, async () => {
      const own = newId();
      const other = newId();
      for (const db of tenantDatabases()) {
        const answers = await withConn(role, db.target, async (c) => {
          await c.query('begin');
          await c.query(SET, [own]);
          const out: Record<string, unknown> = {};
          for (const table of MOVE_TABLES) {
            const factory = tenantRows[table];
            if (!factory) throw new Error(`no row factory for tenant.${table}`);
            const mine = insertSql(table, factory(own).row);
            const theirs = insertSql(table, factory(other).row);
            out[table] = {
              own: await attempt(c, counted(mine.text), mine.params),
              other: await attempt(c, counted(theirs.text), theirs.params),
            };
          }
          await c.query('rollback');
          return out;
        });
        expect(answers, db.name).toEqual(
          Object.fromEntries(MOVE_TABLES.map((t) => [t, { own: 1, other: rowSecurity(t) }])),
        );
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------
// 2. The two platform functions

const STAFF_COLUMNS = [
  'requested_at',
  'requested_by',
  'confirmed_at',
  'confirmed_by',
  'cancel_requested_at',
  'cancel_requested_by',
  'retry_requested_at',
  'retry_requested_by',
] as const;

/** The request and confirmation columns of one platform row, as staff wrote them. */
function staffValues(day: number): Record<(typeof STAFF_COLUMNS)[number], string> {
  const at = (hour: number) => new Date(Date.UTC(2026, 2, day, hour)).toISOString();
  return {
    requested_at: at(1),
    requested_by: newId(),
    confirmed_at: at(2),
    confirmed_by: newId(),
    cancel_requested_at: at(3),
    cancel_requested_by: newId(),
    retry_requested_at: at(4),
    retry_requested_by: newId(),
  };
}

describe('2. record_type_move_report writes no request or confirmation column and refuses a malformed batch; record_type_moves_for answers one tenant', () => {
  let a = '';
  let b = '';
  const typeT = newId(); // planted for A and for B: a template type keeps its id in every tenant
  const typeU = newId(); // planted for B only
  const typeV = newId(); // reported by A, new
  const staffA = staffValues(1);
  const staffBT = staffValues(2);
  const staffBU = staffValues(3);

  /** The platform rows of a tenant, whole, by type id (as the migrator). */
  const rowsOf = (tenantId: string) =>
    withConn('migrator', 'platform', async (c) => {
      const rows = await c.query<{ type_id: string; row: Record<string, unknown> }>(
        `select m.type_id::text as type_id, to_jsonb(m) as row
           from platform.record_type_moves m where m.tenant_id = $1::uuid order by m.type_id`,
        [tenantId],
      );
      return Object.fromEntries(rows.map((r) => [r.type_id, r.row]));
    });

  /** The request and confirmation columns of a row, each as an ISO time or an id (or null). */
  const staffOf = (row: Record<string, unknown> | undefined) =>
    Object.fromEntries(
      STAFF_COLUMNS.map((k) => {
        const v = row?.[k];
        return [k, typeof v === 'string' && k.endsWith('_at') ? new Date(v).toISOString() : v];
      }),
    );

  /** One report as erp_client, committed: its answer, or its refusal. */
  const report = (tenantId: string, items: unknown) =>
    withConn('client', 'platform', async (c) => {
      await c.query('begin');
      const answer = await attempt(
        c,
        'select platform_api.record_type_move_report($1::uuid, $2::jsonb)',
        [tenantId, items === null ? null : JSON.stringify(items)],
      );
      await c.query('commit');
      return answer;
    });

  const movesFor = (tenantId: string) =>
    withConn('client', 'platform', async (c) => {
      const [row] = await c.query<{ v: unknown }>(
        'select platform_api.record_type_moves_for($1::uuid) as v',
        [tenantId],
      );
      const v = typeof row?.v === 'string' ? JSON.parse(row.v) : row?.v;
      return v as {
        settings: Record<string, unknown>;
        tablesInDatabase: number;
        items: Record<string, string | null>[];
      };
    });

  beforeAll(async () => {
    a = (await createTestTenant()).tenantId;
    b = (await createTestTenant()).tenantId;
    await withConn('migrator', 'platform', async (c) => {
      for (const [tenant, type, state, staff] of [
        [a, typeT, 'flagged', staffA],
        [b, typeT, 'planned', staffBT],
        [b, typeU, 'flagged', staffBU],
      ] as const) {
        await c.query(
          `insert into platform.record_type_moves (tenant_id, type_id, state, ${STAFF_COLUMNS.join(', ')})
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [tenant, type, state, ...STAFF_COLUMNS.map((k) => staff[k])],
        );
      }
    });
  }, 60_000);

  afterAll(async () => {
    const ids = [a, b].filter(Boolean);
    if (ids.length === 0) return;
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.record_type_moves where tenant_id = any ($1::uuid[])', [ids]),
    );
    for (const id of ids) await purgeTenant(id);
  }, 30_000);

  it("a valid report of A changes A's reported columns only: A's request and confirmation columns, and every row of B, stay", async () => {
    const before = await rowsOf(b);
    const countedAt = '2026-03-05T06:07:08.000Z';
    const answer = await report(a, [
      {
        typeId: typeT,
        typeKey: 'orders',
        state: 'copying',
        ddlPending: false,
        liveCount: 900_000,
        countedAt,
        copied: 5,
        total: 10,
        lastError: null,
        windowMs: null,
        movedAt: null,
        cleanedAt: null,
      },
      { typeId: typeV, state: 'flagged' },
    ]);
    expect(answer).toBe(1);
    const mine = await rowsOf(a);
    expect(Object.keys(mine).sort()).toEqual([typeT, typeV].sort());
    expect(staffOf(mine[typeT]), 'the request and confirmation columns of A').toEqual(staffA);
    expect(mine[typeT]).toMatchObject({
      type_key: 'orders',
      state: 'copying',
      ddl_pending: false,
      live_count: 900_000,
      copied: 5,
      total: 10,
    });
    expect(new Date(String(mine[typeT]?.counted_at)).toISOString()).toBe(countedAt);
    expect(mine[typeT]?.reported_at).not.toBeNull();
    expect(staffOf(mine[typeV]), 'a reported new type carries no request').toEqual(
      Object.fromEntries(STAFF_COLUMNS.map((k) => [k, null])),
    );
    expect(await rowsOf(b), 'the rows of B').toEqual(before);
  });

  it('a malformed batch is refused with INVALID_BATCH and writes nothing, also its valid items', async () => {
    const iso = '2026-03-05T06:07:08.000Z';
    const batches: Record<string, unknown> = {
      'no batch': null,
      'not a list': { typeId: typeT, state: 'ready' },
      '51 items': Array.from({ length: 51 }, () => ({ typeId: newId(), state: 'flagged' })),
      'a request column': [{ typeId: typeT, state: 'ready', requestedAt: iso }],
      'a confirmation column': [{ typeId: typeT, state: 'switching', confirmedBy: newId() }],
      'a request column by its column name': [
        { typeId: typeT, state: 'ready', cancel_requested_at: iso },
      ],
      'a tenant member': [{ typeId: typeT, state: 'ready', tenantId: b }],
      'an upper-case type id': [{ typeId: typeT.toUpperCase(), state: 'ready' }],
      'a quote in the type id': [{ typeId: `${typeT}'`, state: 'ready' }],
      'a semicolon in the type key': [
        { typeId: typeT, state: 'ready', typeKey: 'orders; drop table x' },
      ],
      'a state outside the list': [{ typeId: typeT, state: 'deleted' }],
      'a repeated type id': [
        { typeId: typeT, state: 'ready' },
        { typeId: typeT, state: 'moved' },
      ],
      'a negative count': [{ typeId: typeT, state: 'ready', copied: -1 }],
      'a window beyond int4': [{ typeId: typeT, state: 'ready', windowMs: 2_147_483_648 }],
      'a time without a zone': [{ typeId: typeT, state: 'moved', movedAt: '2026-03-05 06:07:08' }],
      'an error with text': [
        { typeId: typeT, state: 'failed', lastError: { code: 'copy_failed', message: 'x' } },
      ],
      'a valid item before a malformed one': [
        { typeId: typeT, state: 'ready', copied: 10, total: 10 },
        { typeId: typeV, state: 'nope' },
      ],
    };
    const beforeA = await rowsOf(a);
    const beforeB = await rowsOf(b);
    const answers: Record<string, unknown> = {};
    for (const [name, items] of Object.entries(batches)) answers[name] = await report(a, items);
    expect(answers).toEqual(
      Object.fromEntries(
        Object.keys(batches).map((k) => [k, { code: 'P0001', message: 'INVALID_BATCH' }]),
      ),
    );
    expect(await rowsOf(a), 'the rows of A').toEqual(beforeA);
    expect(await rowsOf(b), 'the rows of B').toEqual(beforeB);
  });

  it("record_type_moves_for(A) answers A's types with A's requests only, though B has a row of the same type id", async () => {
    const at = (s: string | null | undefined) => (s ? new Date(s).toISOString() : null);
    const shape = (items: Record<string, string | null>[]) =>
      items.map((i) => ({
        typeId: i.typeId,
        requestedAt: at(i.requestedAt),
        confirmedAt: at(i.confirmedAt),
        cancelRequestedAt: at(i.cancelRequestedAt),
        retryRequestedAt: at(i.retryRequestedAt),
      }));
    const asItem = (typeId: string, s: Record<string, string> | null) => ({
      typeId,
      requestedAt: s?.requested_at ?? null,
      confirmedAt: s?.confirmed_at ?? null,
      cancelRequestedAt: s?.cancel_requested_at ?? null,
      retryRequestedAt: s?.retry_requested_at ?? null,
    });
    const byType = (x: { typeId: unknown }, y: { typeId: unknown }) =>
      String(x.typeId).localeCompare(String(y.typeId));

    // A's rows: the planted one and the one its report of the first case added.
    const ofA = await movesFor(a);
    expect(Object.keys(ofA).sort()).toEqual(['items', 'settings', 'tablesInDatabase']);
    expect(shape(ofA.items)).toEqual([asItem(typeT, staffA), asItem(typeV, null)].sort(byType));
    const ofB = await movesFor(b);
    expect(shape(ofB.items)).toEqual([asItem(typeT, staffBT), asItem(typeU, staffBU)].sort(byType));
    // An id of no tenant: the settings, and no item of anyone.
    expect((await movesFor(newId())).items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. erp_client and the two platform tables

describe('3. erp_client holds no privilege on platform.record_type_moves and platform.record_type_move_settings', () => {
  const TABLES = ['platform.record_type_moves', 'platform.record_type_move_settings'];

  it('the catalog grants erp_client (or PUBLIC) nothing on either table, nor on any of their columns', async () => {
    const held = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select t.name, p.priv
           from unnest($1::text[]) t(name),
                unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                             'TRIGGER']) p(priv)
          where has_table_privilege('erp_client', t.name, p.priv)
             or (p.priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                 and has_any_column_privilege('erp_client', t.name, p.priv))
         union all
         select t.name, 'column grant ' || a.attname
           from unnest($1::text[]) t(name)
           join pg_attribute a on a.attrelid = t.name::regclass
          where a.attacl is not null`,
        [TABLES],
      ),
    );
    expect(held).toEqual([]);
  });

  it('as erp_client, a read, an insert, an update and a delete of either table are refused with 42501', async () => {
    const answers = await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      const out: Record<string, unknown> = {};
      for (const table of TABLES) {
        out[`select ${table}`] = await attempt(c, `select count(*)::int as n from ${table}`);
        out[`update ${table}`] = await attempt(
          c,
          counted(`update ${table} set updated_at = now()`),
        );
        out[`delete ${table}`] = await attempt(c, counted(`delete from ${table}`));
      }
      out['insert platform.record_type_moves'] = await attempt(
        c,
        counted(
          `insert into platform.record_type_moves (tenant_id, type_id, state, requested_at)
           values ($1, $2, 'requested', now())`,
        ),
        [newId(), newId()],
      );
      out['insert platform.record_type_move_settings'] = await attempt(
        c,
        counted('insert into platform.record_type_move_settings (id) values (2)'),
      );
      await c.query('rollback');
      return out;
    });
    const expected: Record<string, Refusal> = {};
    for (const key of Object.keys(answers)) expected[key] = NO_PRIVILEGE;
    expect(Object.keys(answers)).toHaveLength(8);
    expect(answers).toEqual(expected);
  });
});

// ---------------------------------------------------------------------------------------------
// 4. The transition triggers of 3301, as an app role

describe('4. the transition triggers refuse what an app role may not do', () => {
  const tenant = newId();
  const typeT = newId();
  const fieldRequested = newId();
  const fieldLive = newId();
  const migratorOnly = (detail: string): Refusal => ({
    code: 'P0001',
    message: 'RECORD_TYPE_MIGRATOR_ONLY',
    detail,
  });
  const transition = (detail: string): Refusal => ({
    code: 'P0001',
    message: 'RECORD_TYPE_TRANSITION',
    detail,
  });
  const deleteRefused = (detail: string): Refusal => ({
    code: 'P0001',
    message: 'RECORD_TYPE_DELETE',
    detail,
  });

  /** The fixtures, as they stand after every case (each case is rolled back). */
  const fixtures = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(SET, [tenant]);
      const placements = await c.query(
        `select type_id::text as type_id, state, table_name from tenant.record_type_placements
          order by 1`,
      );
      const columns = await c.query(
        `select field_id::text as field_id, state, index_state from tenant.record_type_columns
          order by 1`,
      );
      await c.query('rollback');
      return { placements, columns };
    });
  const FIXTURES = {
    placements: [{ type_id: typeT, state: 'planned', table_name: null }],
    columns: [
      { field_id: fieldRequested, state: 'requested', index_state: 'requested' },
      { field_id: fieldLive, state: 'live', index_state: 'none' },
    ].sort((x, y) => x.field_id.localeCompare(y.field_id)),
  };

  beforeAll(async () => {
    // As the migrator, which may write any state: a placement `planned`, a column row
    // `requested` with its index `requested`, and a column row `live`.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(SET, [tenant]);
      await c.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state, flagged_at, planned_at)
         values ($1, $2, 'planned', now(), now())`,
        [tenant, typeT],
      );
      await c.query(
        `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state, index_state)
         values ($1, $2, $3, 'text', 'requested', 'requested'), ($1, $2, $4, 'numeric', 'live', 'none')`,
        [tenant, typeT, fieldRequested, fieldLive],
      );
      await c.query('commit');
    });
    expect(await fixtures()).toEqual(FIXTURES);
  }, 30_000);

  afterAll(async () => {
    await purgeTenant(tenant);
  }, 30_000);

  for (const role of APP_ROLES) {
    it(`as erp_${role}: a table name, a column added, an index ready, a placement inserted past flagged, a transition outside 2.10 and a delete outside the allowed states are each refused by the trigger`, async () => {
      const table = generatedTableName(tenant, typeT);
      const answers = await withConn(role, 'tenant', async (c) => {
        await c.query('begin');
        await c.query(SET, [tenant]);
        const placement = (set: string) =>
          attempt(
            c,
            counted(`update tenant.record_type_placements set ${set} where type_id = $1`),
            [typeT],
          );
        const column = (set: string, fieldId: string) =>
          attempt(
            c,
            counted(
              `update tenant.record_type_columns set ${set} where type_id = $1 and field_id = $2`,
            ),
            [typeT, fieldId],
          );
        const insertPlacement = (state: string, tableName: string | null = null) =>
          attempt(
            c,
            counted(
              `insert into tenant.record_type_placements (tenant_id, type_id, state, table_name)
               values ($1, $2, $3, $4)`,
            ),
            [tenant, newId(), state, tableName],
          );
        return {
          setTableName: await placement(`table_name = '${table}'`),
          setTableCreatedAt: await placement('table_created_at = now()'),
          insertWithTableName: await insertPlacement('flagged', table),
          columnAdded: await column(`state = 'added'`, fieldRequested),
          columnLive: await column(`state = 'live'`, fieldRequested),
          indexReady: await column(`index_state = 'ready'`, fieldRequested),
          indexFailed: await column(`index_state = 'failed'`, fieldRequested),
          insertPlanned: await insertPlacement('planned'),
          insertMoved: await insertPlacement('moved'),
          insertColumnAdded: await attempt(
            c,
            counted(
              `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
               values ($1, $2, $3, 'text', 'added')`,
            ),
            [tenant, typeT, newId()],
          ),
          plannedToCreated: await placement(`state = 'created'`),
          plannedToMoved: await placement(`state = 'moved'`),
          plannedToCopying: await placement(`state = 'copying'`),
          liveToRequested: await column(`state = 'requested'`, fieldLive),
          deletePlanned: await attempt(
            c,
            counted('delete from tenant.record_type_placements where type_id = $1'),
            [typeT],
          ),
          deleteLiveColumn: await attempt(
            c,
            counted('delete from tenant.record_type_columns where field_id = $1'),
            [fieldLive],
          ),
          // What the role may do, in the same transaction: the refusals above are the trigger's.
          allowedProgress: await placement(`progress = '{"cursor": 1}'`),
          allowedInsertFlagged: await insertPlacement('flagged'),
          allowedIndexBack: await column(`index_state = 'none'`, fieldRequested),
          allowedDeleteRequestedColumn: await attempt(
            c,
            counted('delete from tenant.record_type_columns where field_id = $1'),
            [fieldRequested],
          ),
          allowedPlannedToCancelled: await placement(`state = 'cancelled'`),
          allowedDeleteCancelled: await attempt(
            c,
            counted('delete from tenant.record_type_placements where type_id = $1'),
            [typeT],
          ),
        };
      });
      expect(answers).toEqual({
        setTableName: migratorOnly(
          'placement: table_name and table_created_at are set by the migrator',
        ),
        setTableCreatedAt: migratorOnly(
          'placement: table_name and table_created_at are set by the migrator',
        ),
        insertWithTableName: migratorOnly(
          'placement: table_name and table_created_at are set by the migrator',
        ),
        columnAdded: migratorOnly('column: requested -> added'),
        columnLive: migratorOnly('column: requested -> live'),
        indexReady: migratorOnly('index: requested -> ready'),
        indexFailed: migratorOnly('index: requested -> failed'),
        insertPlanned: transition('placement: none -> planned'),
        insertMoved: transition('placement: none -> moved'),
        insertColumnAdded: migratorOnly('column: none -> added'),
        plannedToCreated: migratorOnly('placement: planned -> created'),
        plannedToMoved: transition('placement: planned -> moved'),
        plannedToCopying: transition('placement: planned -> copying'),
        liveToRequested: transition('column: live -> requested'),
        deletePlanned: deleteRefused('placement: planned'),
        deleteLiveColumn: deleteRefused('column: live'),
        allowedProgress: 1,
        allowedInsertFlagged: 1,
        allowedIndexBack: 1,
        allowedDeleteRequestedColumn: 1,
        allowedPlannedToCancelled: 1,
        allowedDeleteCancelled: 1,
      });
      // Every case ran in a transaction that was rolled back.
      expect(await fixtures()).toEqual(FIXTURES);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// 5. The renderer

const TENANT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const TYPE = '0190a1b2-c3d4-7e5f-8a9b-1c1d2e3f4a5b';
const field = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-${n.toString(16).padStart(12, '0')}`;
/** The base columns the renderer needs (those of `tenant.records_v2` but `data` and `data_long`). */
const BASE: BaseColumn[] = [
  { name: 'tenant_id', type: 'uuid', notNull: true, default: null },
  { name: 'id', type: 'uuid', notNull: true, default: null },
  { name: 'type_id', type: 'uuid', notNull: true, default: null },
  { name: 'owner_id', type: 'uuid', notNull: false, default: null },
  { name: 'created_at', type: 'timestamp with time zone', notNull: true, default: 'now()' },
  { name: 'created_by', type: 'uuid', notNull: false, default: null },
  { name: 'updated_at', type: 'timestamp with time zone', notNull: true, default: 'now()' },
  { name: 'updated_by', type: 'uuid', notNull: false, default: null },
  { name: 'version', type: 'integer', notNull: true, default: '1' },
  { name: 'deleted_at', type: 'timestamp with time zone', notNull: false, default: null },
];
const KINDS = ['text', 'numeric', 'money', 'date', 'timestamptz', 'boolean', 'jsonb', 'uuid'];
/** Design 5.1: every identifier of rendered SQL is a generated name, or a fixed word. */
const IDENTIFIER = /^(rt_m_[0-9a-f]{40}(_[a-z0-9]+)?|f_[0-9a-f]{32}(_currency)?)$/;
const FIXED_WORDS = new Set([...BASE.map((c) => c.name), 'extra', 'tenant', 'C', 'und-x-icu']);

/** A small deterministic generator (mulberry32), so the seeded set is the same at every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A lower-case UUID of the generator. */
function uuidOf(next: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(next() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A plan of the generator: 1 to 40 columns of any kind, some indexed, some with a sort index. */
function planOf(next: () => number): TypeTablePlan {
  const columns = Array.from({ length: 1 + Math.floor(next() * 40) }, () => {
    const kind = KINDS[
      Math.floor(next() * KINDS.length)
    ] as TypeTablePlan['columns'][number]['kind'];
    return {
      fieldId: uuidOf(next),
      kind,
      text: kind === 'text' && next() < 0.5,
      indexed: next() < 0.5,
    };
  });
  return { v: 1, typeId: uuidOf(next), columns };
}

/** What the renderer refused `fn` with: the error's class, code and message. */
function refusal(fn: () => unknown): { error: string; code: string; message: string } | 'accepted' {
  try {
    fn();
    return 'accepted';
  } catch (e) {
    const error = e as GeneratedPlanError;
    return {
      error: e instanceof GeneratedPlanError ? 'GeneratedPlanError' : String(e),
      code: error.code,
      message: error.message,
    };
  }
}
const planRefused = (message: string) => ({
  error: 'GeneratedPlanError',
  code: 'generated_plan_invalid',
  message,
});
const idRefused = (message: string) => ({
  error: 'GeneratedPlanError',
  code: 'generated_id_invalid',
  message,
});

/** Every double-quoted identifier of `sql` that is neither a generated name nor a fixed word. */
function strayIdentifiers(sql: string): string[] {
  const out: string[] = [];
  // Without its string literals: the JSON of the table comment holds double quotes, no identifiers.
  for (const [, name = ''] of sql.replace(/'[^']*'/g, "''").matchAll(/"([^"]*)"/g)) {
    if (!(IDENTIFIER.test(name) || FIXED_WORDS.has(name)) || name.length > 63) out.push(name);
  }
  for (const [, name = ''] of sql.matchAll(/tenant_fn\.protect\('tenant\.([^']*)'\)/g)) {
    if (!/^rt_m_[0-9a-f]{40}$/.test(name)) out.push(name);
  }
  return out;
}

describe('5. the renderer refuses hostile plans, and the identifier pattern holds for a seeded set', () => {
  const col = (n: number, over: Record<string, unknown> = {}) => ({
    fieldId: field(n),
    kind: 'text',
    text: false,
    indexed: false,
    ...over,
  });
  const plan = (over: Record<string, unknown> = {}) =>
    ({ v: 1, typeId: TYPE, columns: [col(1)], ...over }) as unknown as TypeTablePlan;
  const create = (p: unknown, tenantId = TENANT, base: unknown = BASE) =>
    renderCreate({ tenantId, plan: p as TypeTablePlan, base: base as BaseColumn[], n: 1 });
  const baseWith = (column: Record<string, unknown>) => [...BASE, column];

  it('refuses quotes, semicolons, upper case and 64-character names, an unknown kind, 401 columns, a repeated field and any extra member, each with its own code and reason', () => {
    const cases: Record<string, () => unknown> = {
      'a quote in the tenant id': () => create(plan(), `${TENANT}'`),
      'a quote in the type id': () => create(plan({ typeId: `${TYPE}"` })),
      'a semicolon in a field id': () =>
        create(plan({ columns: [col(1, { fieldId: `${field(1)};` })] })),
      'an upper-case tenant id': () => create(plan(), TENANT.toUpperCase()),
      'an upper-case type id': () => create(plan({ typeId: TYPE.toUpperCase() })),
      'a 64-character field id': () =>
        create(plan({ columns: [col(1, { fieldId: 'a'.repeat(64) })] })),
      'a 64-character base column name': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'a'.repeat(64), type: 'text', notNull: false, default: null }),
        ),
      'a quote in a base column name': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'a"b', type: 'text', notNull: false, default: null }),
        ),
      'an upper-case base column name': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'Abc', type: 'text', notNull: false, default: null }),
        ),
      'a semicolon in a base default': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'abc', type: 'integer', notNull: false, default: '1; drop table x' }),
        ),
      'a quote in a base type': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'abc', type: "text'", notNull: false, default: null }),
        ),
      'an unknown kind': () => create(plan({ columns: [col(1, { kind: 'text; drop table x' })] })),
      '401 columns': () =>
        create(plan({ columns: Array.from({ length: 401 }, (_, i) => col(i + 1)) })),
      'a repeated field': () => create(plan({ columns: [col(1), col(1)] })),
      'an extra member of the plan': () => create(plan({ sql: 'drop table x' })),
      'an extra member of a column': () => create(plan({ columns: [col(1, { name: 'x' })] })),
      'an extra member of a base column': () =>
        create(
          plan(),
          TENANT,
          baseWith({ name: 'abc', type: 'text', notNull: false, default: null, collate: 'x' }),
        ),
      'an extra member of the input': () =>
        renderCreate({
          tenantId: TENANT,
          plan: plan(),
          base: BASE,
          n: 1,
          schema: 'public',
        } as never),
      'a quote in a field id to add': () =>
        renderColumns({ tenantId: TENANT, plan: plan(), fieldIds: [`${field(1)}'`], n: 2 }),
      'a 64-character field id to index': () =>
        renderIndex({
          tenantId: TENANT,
          plan: plan({ columns: [col(1, { indexed: true })] }),
          fieldId: 'a'.repeat(64),
          n: 2,
        }),
      'a 64-character parity column': () =>
        renderParity({
          tenantId: TENANT,
          typeId: TYPE,
          missing: [{ name: 'b'.repeat(64), type: 'text', notNull: false, default: null }],
          n: 2,
        }),
    };
    const answers = Object.fromEntries(Object.entries(cases).map(([k, fn]) => [k, refusal(fn)]));
    expect(answers).toEqual({
      'a quote in the tenant id': idRefused('tenant id is not a lower-case uuid'),
      'a quote in the type id': planRefused('plan refused (invalid_format at typeId)'),
      'a semicolon in a field id': planRefused(
        'plan refused (invalid_format at columns.[0].fieldId)',
      ),
      'an upper-case tenant id': idRefused('tenant id is not a lower-case uuid'),
      'an upper-case type id': planRefused('plan refused (invalid_format at typeId)'),
      'a 64-character field id': planRefused(
        'plan refused (invalid_format at columns.[0].fieldId)',
      ),
      'a 64-character base column name': planRefused('base[10] name outside the pattern'),
      'a quote in a base column name': planRefused('base[10] name outside the pattern'),
      'an upper-case base column name': planRefused('base[10] name outside the pattern'),
      'a semicolon in a base default': planRefused('base[10] default outside the fixed set'),
      'a quote in a base type': planRefused('base[10] type outside the fixed map'),
      'an unknown kind': planRefused('plan refused (invalid_value at columns.[0].kind)'),
      '401 columns': planRefused('plan refused (too_big at columns)'),
      'a repeated field': planRefused('plan refused (custom at columns)'),
      'an extra member of the plan': planRefused('plan refused (unrecognized_keys)'),
      'an extra member of a column': planRefused('plan refused (unrecognized_keys at columns.[0])'),
      'an extra member of a base column': planRefused('base[10] has an unknown member'),
      'an extra member of the input': planRefused('input has an unknown member'),
      'a quote in a field id to add': idRefused('fieldIds[0] is not a lower-case uuid'),
      'a 64-character field id to index': idRefused('fieldId is not a lower-case uuid'),
      'a 64-character parity column': planRefused('missing[0] name outside the pattern'),
    });
    // A refusal never repeats the input: no hostile text reaches a message.
    for (const answer of Object.values(answers)) {
      if (answer === 'accepted') continue;
      expect(answer.message).not.toMatch(/drop|;|'|"|aaaa|bbbb|Abc/);
    }
    // The final check refuses rendered text that is not the templates', whatever its origin.
    const sql = create(plan()).sql;
    for (const hostile of [
      `${sql}drop table tenant.records_v2;\n`,
      `${sql}grant all on all tables in schema tenant to public;\n`,
      sql.replace('create table', 'create unlogged table'),
    ]) {
      expect(refusal(() => checkRenderedSql(hostile))).toEqual(
        planRefused('rendered sql refused (statement outside the templates)'),
      );
    }
  });

  it('for 60 seeded plans and tenants, every identifier rendered by create, columns, index and parity keeps the pattern, and a hostile change of each plan is refused', () => {
    const next = seeded(0x51a09);
    const stray: string[] = [];
    // Each change with the reason the renderer must give for it: another error is no refusal.
    const reasons = [
      'plan refused (invalid_format at columns.[0].fieldId)',
      'plan refused (invalid_format at typeId)',
      'plan refused (invalid_value at columns.[0].kind)',
      'plan refused (custom at columns)',
      'plan refused (unrecognized_keys at columns.[0])',
    ];
    const picked = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const tenantId = uuidOf(next);
      const p = planOf(next);
      const rendered = [
        renderCreate({ tenantId, plan: p, base: BASE, n: 1 }),
        renderColumns({ tenantId, plan: p, fieldIds: p.columns.map((c) => c.fieldId), n: 2 }),
        renderParity({
          tenantId,
          typeId: p.typeId,
          missing: [
            {
              name: 'archived_at',
              type: 'timestamp with time zone',
              notNull: false,
              default: null,
            },
          ],
          n: 3,
        }),
        ...p.columns
          .filter((c) => c.indexed && c.kind !== 'boolean' && c.kind !== 'jsonb')
          .map((c, k) => renderIndex({ tenantId, plan: p, fieldId: c.fieldId, n: 4 + k })),
      ];
      for (const m of rendered) {
        expect(m.tableName).toBe(generatedTableName(tenantId, p.typeId));
        expect(m.name).toMatch(/^g_rt_m_[0-9a-f]{40}_(create|columns|index|parity)_[1-9][0-9]*$/);
        stray.push(...strayIdentifiers(m.sql).filter((n) => n !== 'archived_at'));
      }
      // One hostile change per plan, chosen by the generator.
      const pick = Math.floor(next() * reasons.length);
      picked.add(pick);
      const hostile = structuredClone(p) as unknown as Record<string, unknown> & {
        columns: Record<string, unknown>[];
      };
      const first = hostile.columns[0] as Record<string, unknown>;
      if (pick === 0) first.fieldId = `${String(first.fieldId)}"`;
      if (pick === 1) hostile.typeId = String(hostile.typeId).toUpperCase().replace(/[0-9]/, 'A');
      if (pick === 2) first.kind = 'text); drop table x; --';
      if (pick === 3) hostile.columns.push({ ...first });
      if (pick === 4) first.collate = 'C';
      expect(
        refusal(() => create(hostile)),
        `plan ${i}, change ${pick}`,
      ).toEqual(planRefused(reasons[pick] as string));
    }
    expect(stray).toEqual([]);
    expect(picked.size, 'every change was tried').toBe(reasons.length);
  });
});

// ---------------------------------------------------------------------------------------------
// 6 and 7. Generated tables on `moved`

interface MovedWorld {
  a: string;
  b: string;
  typeId: string;
  tableA: string;
  tableB: string;
  /** A's row in A's table; B's row in B's table; a row of B planted in A's table. */
  rowA: string;
  rowB: string;
  rowBInA: string;
}

const movedTenants: string[] = [];
const movedTables: string[] = [];
let movedWorld: Promise<MovedWorld> | undefined;

/** A plan of a text field with both indexes and a money field. */
const movedPlan = (typeId: string): TypeTablePlan => ({
  v: 1,
  typeId,
  columns: [
    { fieldId: newId(), kind: 'text', text: true, indexed: true },
    { fieldId: newId(), kind: 'money', text: false, indexed: false },
  ],
});

/**
 * Tenants A and B of `moved`, each with its own generated table for the same type id (a template
 * type keeps its id in every tenant), made by the phase; a row of each, and a row of B planted
 * in A's table (as the migrator with B set: the table's policy, not its name, keeps it from A).
 */
async function makeMovedWorld(): Promise<MovedWorld> {
  await ensureMoved();
  const a = await movedTenant();
  movedTenants.push(a);
  const b = await movedTenant();
  movedTenants.push(b);
  const typeId = newId();
  const plan = movedPlan(typeId);
  const tableA = await seedPlanned(a, plan);
  movedTables.push(tableA);
  const tableB = await seedPlanned(b, plan);
  movedTables.push(tableB);
  const result = await applyGeneratedMigrations({
    env: movedEnv(),
    tenantIds: [a, b],
    log: quiet,
    retryPauseMs: 50,
  });
  expect({ applied: [...result.applied].sort(), failed: result.failed }).toEqual({
    applied: [`g_${tableA}_create_1`, `g_${tableB}_create_1`].sort(),
    failed: [],
  });
  const world = { a, b, typeId, tableA, tableB, rowA: newId(), rowB: newId(), rowBInA: newId() };
  const insert = (table: string) =>
    `insert into tenant."${table}" (tenant_id, id, type_id) values ($1, $2, $3)`;
  await asMovedTenant(a, (c) => c.query(insert(tableA), [a, world.rowA, typeId]));
  await asMovedTenant(b, async (c) => {
    await c.query(insert(tableB), [b, world.rowB, typeId]);
    await c.query(insert(tableA), [b, world.rowBInA, typeId]);
  });
  return world;
}

const moved = (): Promise<MovedWorld> => {
  movedWorld ??= makeMovedWorld();
  return movedWorld;
};

afterAll(async () => {
  if (!movedWorld) return;
  await movedWorld.catch(() => undefined);
  await dropGeneratedTables(movedTables);
  await deleteMovedRows(movedTenants);
  await deleteMovedTenants(movedTenants);
}, 60_000);

describe('6. on moved, a generated table made by the phase is a tenant table: probed, granted, confined and purged like any other', () => {
  let w: MovedWorld;
  beforeAll(async () => {
    w = await moved();
  }, 120_000);

  it('probeIsolation({ env: movedEnv() }) reports no defect for either table, none naming it as owned by an app role; with row security not forced on one, it reports exactly that', async () => {
    // The defects of the two tables: those of the relation (row security, forced, the one
    // policy, `tenant_id` first, the grants of erp_client) and an app role owning one. Other
    // files make and drop their own generated tables on `moved` meanwhile: theirs are not read.
    const mine = (report: Awaited<ReturnType<typeof probeIsolation>>) =>
      report.databases
        .flatMap((d) => d.defects)
        .filter((d) =>
          [w.tableA, w.tableB].some(
            (t) => d.relation === `tenant.${t}` || (d.code === 'role_owns' && d.detail.includes(t)),
          ),
        );
    const report = await probeIsolation({ env: movedEnv() });
    expect(report.databases.map((d) => d.id)).toEqual(['main']);
    expect(mine(report)).toEqual([]);
    // The probe walks the generated tables: a broken one is found.
    const forced = (on: boolean) =>
      withConn(
        'migrator',
        'tenant',
        (c) =>
          c.query(`alter table tenant."${w.tableA}" ${on ? '' : 'no '}force row level security`),
        movedEnv(),
      );
    await forced(false);
    try {
      const broken = await probeIsolation({ env: movedEnv() });
      expect(mine(broken)).toEqual([
        {
          code: 'rls_not_forced',
          relation: `tenant.${w.tableA}`,
          detail: `tenant.${w.tableA} does not force row-level security on its owner (§2.1).`,
        },
      ]);
    } finally {
      await forced(true);
    }
  }, 30_000);

  it('the app roles hold exactly the default privileges of schema tenant on each table, no column grant; erp_dispatch holds nothing in schema tenant', async () => {
    const facts = await withConn(
      'migrator',
      'tenant',
      async (c) => {
        const acl = async (table: string) =>
          c.query(
            `select coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') as role,
                    a.privilege_type as privilege
               from pg_class t, aclexplode(t.relacl) a
              where t.oid = ('tenant.' || $1)::regclass and a.grantee <> t.relowner
              order by 1, 2`,
            [table],
          );
        const defaults = await c.query(
          `select coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') as role,
                  a.privilege_type as privilege
             from pg_default_acl d
             join pg_namespace n on n.oid = d.defaclnamespace, aclexplode(d.defaclacl) a
            where n.nspname = 'tenant' and d.defaclobjtype = 'r'
              and d.defaclrole = 'erp_migrator'::regrole
            order by 1, 2`,
        );
        const [columnGrants] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_attribute
            where attrelid in (('tenant.' || $1)::regclass, ('tenant.' || $2)::regclass)
              and attacl is not null`,
          [w.tableA, w.tableB],
        );
        const [dispatch] = await c.query(
          `select has_schema_privilege('erp_dispatch', 'tenant', 'USAGE') as usage,
                  (select count(*)::int from pg_class t join pg_namespace n on n.oid = t.relnamespace
                    where n.nspname = 'tenant'
                      and (has_table_privilege('erp_dispatch', t.oid, 'SELECT')
                           or has_table_privilege('erp_dispatch', t.oid, 'INSERT')
                           or has_table_privilege('erp_dispatch', t.oid, 'UPDATE')
                           or has_table_privilege('erp_dispatch', t.oid, 'DELETE'))) as tables`,
        );
        return {
          tableA: await acl(w.tableA),
          tableB: await acl(w.tableB),
          defaults,
          columnGrants: columnGrants?.n,
          dispatch,
        };
      },
      movedEnv(),
    );
    // erp_ops holds what erp_admin holds in state A, by the default privileges as well (T12HS02a).
    const expected = ['erp_admin', 'erp_client', 'erp_ops'].flatMap((role) =>
      ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((privilege) => ({ role, privilege })),
    );
    expect(facts).toEqual({
      tableA: expected,
      tableB: expected,
      defaults: expected,
      columnGrants: 0,
      dispatch: { usage: false, tables: 0 },
    });
    const asDispatch = await withConn(
      'dispatch',
      'tenant',
      async (c) => {
        await c.query('begin');
        await c.query(SET, [w.a]);
        const read = await attempt(c, `select count(*)::int as n from tenant."${w.tableA}"`);
        await c.query('rollback');
        return read;
      },
      movedEnv(),
    );
    expect(asDispatch).toEqual({
      code: '42501',
      message: 'permission denied for schema tenant',
    });
  });

  for (const role of APP_ROLES) {
    it(`as erp_${role} with A set: A's own row is reached, and no row of B is read, inserted or updated, in B's table or in A's`, async () => {
      const answers = await withConn(
        role,
        'tenant',
        async (c) => {
          await c.query('begin');
          await c.query(SET, [w.a]);
          const A = `tenant."${w.tableA}"`;
          const B = `tenant."${w.tableB}"`;
          const insert = (table: string, tenant: string) =>
            attempt(
              c,
              counted(`insert into ${table} (tenant_id, id, type_id) values ($1, $2, $3)`),
              [tenant, newId(), w.typeId],
            );
          const out = {
            readA: await attempt(c, `select count(*)::int as n from ${A}`),
            readAOwnRow: await attempt(c, `select count(*)::int as n from ${A} where id = $1`, [
              w.rowA,
            ]),
            readB: await attempt(c, `select count(*)::int as n from ${B}`),
            readBRowInA: await attempt(c, `select count(*)::int as n from ${A} where id = $1`, [
              w.rowBInA,
            ]),
            readOtherTenants: await attempt(
              c,
              `select (select count(*) from ${A} where tenant_id <> $1)::int
                    + (select count(*) from ${B} where tenant_id <> $1)::int as n`,
              [w.a],
            ),
            updateB: await attempt(c, counted(`update ${B} set version = version + 1`)),
            updateBRowInA: await attempt(
              c,
              counted(`update ${A} set version = version + 1 where id = $1`),
              [w.rowBInA],
            ),
            deleteB: await attempt(c, counted(`delete from ${B}`)),
            moveOwnRowToB: await attempt(
              c,
              counted(`update ${A} set tenant_id = $2 where id = $1`),
              [w.rowA, w.b],
            ),
            insertBIntoB: await insert(B, w.b),
            insertBIntoA: await insert(A, w.b),
            insertOwn: await insert(A, w.a),
          };
          await c.query('rollback');
          return out;
        },
        movedEnv(),
      );
      expect(answers).toEqual({
        readA: 1,
        readAOwnRow: 1,
        readB: 0,
        readBRowInA: 0,
        readOtherTenants: 0,
        updateB: 0,
        updateBRowInA: 0,
        deleteB: 0,
        moveOwnRowToB: rowSecurity(w.tableA),
        insertBIntoB: rowSecurity(w.tableB),
        insertBIntoA: rowSecurity(w.tableA),
        insertOwn: 1,
      });
    });
  }

  it("tenant_fn.purge_tenant(A) on moved removes A's rows from A's table and leaves every row of B", async () => {
    const rowsIn = (table: string, tenant: string) =>
      asMovedTenant(tenant, async (c) =>
        (
          await c.query<{ id: string }>(`select id::text as id from tenant."${table}" order by 1`)
        ).map((r) => r.id),
      );
    expect(await rowsIn(w.tableA, w.a)).toEqual([w.rowA]);
    // Under the lock of the phase: the purge walks every table of schema `tenant`, and a drop of
    // another file's generated table half way would fail it.
    await withConn(
      'admin',
      'tenant',
      async (c) => {
        // The admin role may empty only a tenant that a deletion closed in this database.
        await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [w.a]);
        await underGeneratedLock(c, () =>
          c.query('select tenant_fn.purge_tenant($1::uuid)', [w.a]),
        );
      },
      movedEnv(),
    );
    expect({
      aInA: await rowsIn(w.tableA, w.a),
      bInA: await rowsIn(w.tableA, w.b),
      bInB: await rowsIn(w.tableB, w.b),
    }).toEqual({ aInA: [], bInA: [w.rowBInA], bInB: [w.rowB] });
  }, 30_000);
});

describe("7. on moved, a forged platform row with tenant B's id for a type placed only in A makes no table named for B", () => {
  it("the phase, run for A and B, makes A's table from A's placement and skips B's row: no table is named for B", async () => {
    const { a, b } = await moved();
    const typeId = newId();
    // A's placement and A's own platform row: A's work runs in the same phase call.
    const tableOfA = await seedPlanned(a, movedPlan(typeId));
    movedTables.push(tableOfA);
    // The forged row: B's tenant id, A's type, and B has no placement of it.
    await movedPlatformRow(b, typeId, 'planned');
    const log: string[] = [];
    const result = await applyGeneratedMigrations({
      env: movedEnv(),
      tenantIds: [a, b],
      log: (line) => log.push(line),
      retryPauseMs: 50,
    });
    expect(result).toEqual({ applied: [`g_${tableOfA}_create_1`], failed: [] });
    expect(log).toContain(`migrate: generated ${b}/${typeId} skipped: no placement`);
    const present = await withConn('migrator', 'tenant', generatedTablesIn, movedEnv());
    expect(present).toContain(tableOfA);
    expect(present).not.toContain(generatedTableName(b, typeId));
    // B's placement table holds nothing of the type; A's placement names A's table.
    const placements = async (tenant: string) =>
      asMovedTenant(tenant, (c) =>
        c.query(`select state, table_name from tenant.record_type_placements where type_id = $1`, [
          typeId,
        ]),
      );
    expect(await placements(b)).toEqual([]);
    expect(await placements(a)).toEqual([{ state: 'created', table_name: tableOfA }]);
    const [platformRowOfB] = await withConn(
      'migrator',
      'platform',
      (c) =>
        c.query(
          'select state, ddl_pending from platform.record_type_moves where tenant_id = $1 and type_id = $2',
          [b, typeId],
        ),
      movedEnv(),
    );
    // Nothing of B needs DDL: the row no longer waits (TS10AS17, review S5); its state stays.
    expect(platformRowOfB).toEqual({ state: 'planned', ddl_pending: false });
  }, 60_000);
});

describe("7b. on moved, what a tenant writes into its placement's last_error neither stops the phase for another tenant nor reaches the platform row", () => {
  it('a text, and an object with text in it, written as erp_client: the tables of A and B are made, and the platform rows of A hold no such error; one of the reported shape is mirrored', async () => {
    const { a, b } = await moved();
    const mirrored = { code: 'value_not_castable', recordId: newId(), fieldId: newId() };
    // Each last_error A writes, and what the platform row may hold of it.
    const written: { typeId: string; value: unknown; expected: unknown }[] = [
      { typeId: newId(), value: 'Jane Doe owes 500', expected: null },
      { typeId: newId(), value: { code: 'x', message: 'Jane Doe owes 500' }, expected: null },
      { typeId: newId(), value: { code: 'Jane Doe owes 500' }, expected: null },
      { typeId: newId(), value: mirrored, expected: mirrored },
    ];
    const tables: string[] = [];
    for (const { typeId, value } of written) {
      const table = await seedPlanned(a, movedPlan(typeId));
      movedTables.push(table);
      tables.push(table);
      const set = await withConn(
        'client',
        'tenant',
        async (c) => {
          await c.query('begin');
          await c.query(SET, [a]);
          const n = await attempt(
            c,
            counted(
              'update tenant.record_type_placements set last_error = $2::text::jsonb where type_id = $1',
            ),
            [typeId, JSON.stringify(value)],
          );
          await c.query('commit');
          return n;
        },
        movedEnv(),
      );
      expect(set, 'erp_client may write last_error').toBe(1);
    }
    // B's item comes after A's: the phase takes the tenants of a database by id.
    expect(a < b).toBe(true);
    const tableOfB = await seedPlanned(b, movedPlan(newId()));
    movedTables.push(tableOfB);
    tables.push(tableOfB);
    const result = await applyGeneratedMigrations({
      env: movedEnv(),
      tenantIds: [a, b],
      log: quiet,
      retryPauseMs: 50,
    });
    expect({ applied: [...result.applied].sort(), failed: result.failed }).toEqual({
      applied: tables.map((t) => `g_${t}_create_1`).sort(),
      failed: [],
    });
    const rows = await withConn(
      'migrator',
      'platform',
      (c) =>
        c.query<{ type_id: string; ddl_pending: boolean; last_error: unknown }>(
          `select type_id::text as type_id, ddl_pending, last_error from platform.record_type_moves
            where tenant_id = $1 and type_id = any ($2::uuid[])`,
          [a, written.map((w) => w.typeId)],
        ),
      movedEnv(),
    );
    expect(Object.fromEntries(rows.map((r) => [r.type_id, r]))).toEqual(
      Object.fromEntries(
        written.map((w) => [
          w.typeId,
          { type_id: w.typeId, ddl_pending: false, last_error: w.expected },
        ]),
      ),
    );
  }, 60_000);
});

describe('7c. on moved, a lock one tenant holds on its platform row neither stops nor stalls the phase for another tenant', () => {
  it("erp_client keeps a report of A's type open: the phase ends, A's item is in failed, B's table is made and B's row cleared; the next run settles A's row", async () => {
    const { a, b } = await moved();
    // A's item comes before B's: the phase takes the tenants of a database by id.
    expect(a < b).toBe(true);
    const typeA = newId();
    const typeB = newId();
    const tableOfA = await seedPlanned(a, movedPlan(typeA));
    movedTables.push(tableOfA);
    const tableOfB = await seedPlanned(b, movedPlan(typeB));
    movedTables.push(tableOfB);
    const rows = async () => {
      const found = await withConn(
        'migrator',
        'platform',
        (c) =>
          c.query<{ type_id: string; state: string; ddl_pending: boolean }>(
            `select type_id::text as type_id, state, ddl_pending from platform.record_type_moves
              where type_id = any ($1::uuid[])`,
            [[typeA, typeB]],
          ),
        movedEnv(),
      );
      return Object.fromEntries(found.map((r) => [r.type_id === typeA ? 'A' : 'B', r]));
    };
    const outcome = await withConn(
      'client',
      'platform',
      async (c) => {
        await c.query('begin');
        await c.query('select platform_api.record_type_move_report($1::uuid, $2::jsonb)', [
          a,
          JSON.stringify([{ typeId: typeA, state: 'planned', ddlPending: true }]),
        ]);
        let made = (): void => {};
        const tableMade = new Promise<void>((resolve) => {
          made = resolve;
        });
        const phase = applyGeneratedMigrations({
          env: movedEnv(),
          tenantIds: [a, b],
          log: (line) => {
            if (line === `migrate: generated applied g_${tableOfA}_create_1`) made();
          },
          lockTimeoutMs: 500,
          retries: 0,
        });
        try {
          // The clock starts at A's table, not at the wait for the migration lock other files share.
          await Promise.race([tableMade, phase]);
          return await Promise.race([
            phase,
            new Promise<'still waiting'>((resolve) => {
              setTimeout(() => resolve('still waiting'), 10_000).unref();
            }),
          ]);
        } finally {
          await c.query('rollback');
          await phase.catch(() => undefined);
        }
      },
      movedEnv(),
    );
    expect(outcome).toEqual({
      applied: [`g_${tableOfA}_create_1`, `g_${tableOfB}_create_1`],
      failed: [{ name: `g_${tableOfA}`, error: 'ddl_failed' }],
    });
    expect(await rows()).toMatchObject({
      A: { state: 'planned', ddl_pending: true },
      B: { state: 'created', ddl_pending: false },
    });
    // Stop point (a): A's table is made and recorded, so the next run only settles the row.
    expect(
      await applyGeneratedMigrations({
        env: movedEnv(),
        tenantIds: [a, b],
        log: quiet,
        retryPauseMs: 50,
      }),
    ).toEqual({ applied: [], failed: [] });
    expect(await rows()).toMatchObject({ A: { state: 'created', ddl_pending: false } });
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------
// 8. The guard of TS10AS01

describe('8. generatedTablesIn reports a generated table planted on a scratch database', () => {
  it('on a copy of the template, dropped afterwards, it answers nothing, then the planted rt_m_ table', async () => {
    const scratch = await scratchGuardDatabase(SCRATCH_K1_PREFIX);
    const planted = generatedTableName(newId(), newId());
    const seen = await withConn(
      'migrator',
      scratch.target,
      async (c) => {
        const before = await generatedTablesIn(c);
        await c.query(
          `create table tenant."${planted}" (tenant_id uuid not null, id uuid not null,
             primary key (tenant_id, id))`,
        );
        return { before, after: await generatedTablesIn(c) };
      },
      scratch.env,
    ).finally(() => scratch.drop());
    expect(seen).toEqual({ before: [], after: [planted] });
    expect(scratchTenantDatabases(SCRATCH_K1_PREFIX)).toEqual([]);
  }, 60_000);
});
