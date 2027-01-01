// Helpers of the tests of the jobs that move large record types (`recordTypeMoves.watch`,
// `recordTypeMoves.run`). Their tenants live on the local target `moved`, never on `test`: a row left
// `ddl_pending` there would make its next migration create a table. The support of the engine's own
// tests points `process.env` at `moved` when it is imported, and so does this file.
import type { ConfigDoc, ConfigObject } from '@erp/config';
import { commitVersion, publishedVersionIn } from '@erp/config/server';
import { commitChange, type TenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { type RanJob, runJobsUntilIdle } from '@erp/jobs/testing';
import type { FieldDef, RecordTypeDef } from '@erp/records';
import {
  ensureMoved,
  movedEnv,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
} from '../../../db/test/generated/support.ts';
import {
  asMigrator,
  flushCommits,
  named,
  newTenant,
  placementOf,
  runPhase,
  seed,
} from '../../../records/test/move/support.ts';
import type { MoverContext } from '../../src/jobs/record-type-moves-run.ts';
import {
  type ComparedVersions,
  RECORD_TYPE_MOVES_RUN_JOB,
  type WatchContext,
  watchRecordTypeMoves,
} from '../../src/jobs/record-type-moves-watch.ts';

export {
  asMigrator,
  contextOf,
  type Extra,
  emptyShared,
  expectSame,
  fid,
  jsonType,
  moveType,
  named,
  placementOf,
  runPhase,
  SHARED,
  seed,
  setState,
  storeOf,
  tracesOf,
  vals,
} from '../../../records/test/move/support.ts';

// ---------- the database and its tenants ----------

/**
 * A tenant database of the test file's own, so that the number of generated tables is its own too, and an
 * index is not built beside the transactions of other files. `prefix` is `erp_t10a_<letters>_`; the
 * file calls `drop()` at its end.
 */
export async function movesDatabase(prefix: string): Promise<ScratchTenantDatabase> {
  await ensureMoved();
  const scratch = await scratchTenantDatabase(prefix);
  // A copy of the template says it is `main`; a transaction routed to it is refused until it does not.
  await withConn(
    'migrator',
    scratch.target,
    (c) =>
      c.query(`update hosting.settings set value = $1 where key = 'database_id'`, [scratch.id]),
    scratch.env,
  );
  return {
    ...scratch,
    drop: async () => {
      await withConn(
        'migrator',
        'platform',
        (c) =>
          c.query(
            `delete from platform.tenant_overrides o using platform.tenants t
              where t.id = o.tenant_id and t.database_id = $1`,
            [scratch.id],
          ),
        movedEnv(),
      );
      await scratch.drop();
    },
  };
}

const actor = { userId: null, staffId: null, requestId: 'test.watch' };
const en = (text: string) => ({ en: text });

const fieldObject = (typeId: string, field: FieldDef, order: number): ConfigObject => {
  const { id, key, ...more } = field;
  const body = { typeId, name: en(`Label ${key}`), order, ...more };
  return { id, kind: 'field', key, rev: 1, body } as ConfigObject;
};

/** Publishes these types as the whole configuration of the tenant; the version. */
export async function publishTypes(db: TenantDb, types: readonly RecordTypeDef[]): Promise<number> {
  const objects = types.flatMap(({ id, key, storage, labelFieldId, fields }) => [
    {
      id,
      kind: 'record_type',
      key,
      rev: 1,
      body: { name: en(`Label ${key}`), pluralName: en(`Labels ${key}`), storage, labelFieldId },
    } as ConfigObject,
    ...fields.map((field, i) => fieldObject(id, field, i)),
  ]);
  const expectedVersion = await db.read(publishedVersionIn);
  const { version } = await commitVersion(db, actor, {
    source: expectedVersion === null ? 'provision' : 'upgrade',
    expectedVersion,
    pins: [],
    doc: { schemaVersion: 1, objects } as ConfigDoc,
  });
  return version;
}

/** A tenant in the split layout with these types published. */
export async function movesTenant(
  scratch: ScratchTenantDatabase,
  types: readonly RecordTypeDef[],
): Promise<TenantDb> {
  const db = await newTenant(scratch);
  // What every plan gives: the queue drops the jobs of a tenant without the feature they name.
  await withConn(
    'migrator',
    'platform',
    async (c) => {
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, '{"core": true}')`,
        [db.tenantId],
      );
    },
    movedEnv(),
  );
  await publishTypes(db, types);
  return db;
}

/** What `records.counts` would have found. */
export const setCount = (db: TenantDb, type: { id: string }, n: number): Promise<unknown> =>
  asMigrator(db, (c) =>
    c.query(
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [db.tenantId, type.id, n],
    ),
  );

// ---------- the platform row ----------

export type StaffRequest = 'requested' | 'confirmed' | 'cancel_requested' | 'retry_requested';

/** What staff click, written as `erp_admin`: this package may not use the staff procedures. */
export async function staffRequest(
  db: TenantDb,
  type: { id: string },
  kind: StaffRequest,
): Promise<Date> {
  // Two requests are never of one millisecond, as two clicks are not.
  await new Promise((r) => setTimeout(r, 3));
  return withConn(
    'admin',
    'platform',
    async (c) => {
      const state = kind === 'requested' ? `state = 'requested',` : '';
      const [row] = await c.query<{ at: Date }>(
        `insert into platform.record_type_moves as m (tenant_id, type_id, state, ${kind}_at)
         values ($1::uuid, $2::uuid, 'requested', clock_timestamp())
         on conflict (tenant_id, type_id) do update set ${state} ${kind}_at = clock_timestamp()
         returning ${kind}_at as at`,
        [db.tenantId, type.id],
      );
      return new Date(row?.at as Date);
    },
    movedEnv(),
  );
}

export interface PlatformRow {
  [column: string]: unknown;
  state: string;
  type_key: string | null;
  ddl_pending: boolean;
  live_count: string | null;
  last_error: { code: string } | null;
  moved_at: Date | null;
  cleaned_at: Date | null;
  reported_at: Date | null;
}

/** The mirror of the type; null when it was never reported nor asked for. */
export const platformRow = (db: TenantDb, type: { id: string }): Promise<PlatformRow | null> =>
  withConn(
    'migrator',
    'platform',
    async (c) =>
      (
        await c.query<PlatformRow>(
          'select * from platform.record_type_moves where tenant_id = $1::uuid and type_id = $2::uuid',
          [db.tenantId, type.id],
        )
      )[0] ?? null,
    movedEnv(),
  );

// ---------- the tenant's rows ----------

/** The whole row of the placement as text, `rev` and `updated_at` too; null without one. */
export const wholePlacement = (db: TenantDb, type: { id: string }): Promise<string | null> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ row: string }>(
      `select to_jsonb(p)::text as row from tenant.record_type_placements p where p.type_id = $1::uuid`,
      [type.id],
    );
    return row?.row ?? null;
  });

/**
 * Sets members of the placement whatever they were, `updated_at` too, which no update can: the row is
 * taken out and written again in one transaction.
 */
export const rewritePlacement = (
  db: TenantDb,
  type: { id: string },
  members: Record<string, unknown>,
): Promise<unknown> =>
  asMigrator(db, async (c) => {
    await c.query('begin');
    const [row] = await c.query<{ row: object }>(
      `delete from tenant.record_type_placements p where p.type_id = $1::uuid returning to_jsonb(p) as row`,
      [type.id],
    );
    if (!row) throw new Error('rewritePlacement: no placement');
    await c.query(
      `insert into tenant.record_type_placements
       select (jsonb_populate_record(null::tenant.record_type_placements, $1::jsonb)).*`,
      [JSON.stringify({ ...row.row, ...members })],
    );
    await c.query('commit');
  });

/**
 * As if the column rows of the type had last changed `seconds` ago: they are taken out and written
 * again, as in `rewritePlacement`.
 */
export const ageColumns = (db: TenantDb, type: { id: string }, seconds: number): Promise<unknown> =>
  asMigrator(db, async (c) => {
    await c.query('begin');
    const rows = await c.query<{ row: object }>(
      `delete from tenant.record_type_columns c where c.type_id = $1::uuid returning to_jsonb(c) as row`,
      [type.id],
    );
    await c.query(
      `insert into tenant.record_type_columns
       select r.* from jsonb_populate_recordset(null::tenant.record_type_columns, $1::jsonb) r`,
      [
        JSON.stringify(
          rows.map(({ row }) => ({
            ...row,
            updated_at: new Date(Date.now() - seconds * 1_000).toISOString(),
          })),
        ),
      ],
    );
    await c.query('commit');
  });

/** The plan's columns and the column rows, by field id. */
export async function columnsAsked(db: TenantDb, type: { id: string }) {
  return asMigrator(db, async (c) => {
    const [plan] = await c.query<{
      columns: { fieldId: string; kind: string; text: boolean; indexed: boolean }[] | null;
    }>(
      `select plan->'columns' as columns from tenant.record_type_placements where type_id = $1::uuid`,
      [type.id],
    );
    const rows = await c.query<{ id: string; kind: string; state: string; index: string }>(
      `select field_id::text as id, kind, state, index_state as "index"
         from tenant.record_type_columns where type_id = $1::uuid`,
      [type.id],
    );
    return {
      plan: new Map((plan?.columns ?? []).map((x) => [x.fieldId, x])),
      rows: new Map(rows.map((r) => [r.id, r])),
    };
  });
}

/** How many audit rows the tenant has, and how often the mover was asked to start. */
export const writtenOf = (db: TenantDb): Promise<{ audits: number; starts: number }> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ audits: number; starts: number }>(
      `select (select count(*)::int from (select 1 from tenant.audit_log
                union all select 1 from tenant.audit_log_v2) a) as audits,
              (select count(*)::int from (select topic from tenant.outbox
                union all select topic from tenant.outbox_v2) o
                where o.topic = 'job.recordTypeMoves.run') as starts`,
    );
    if (!row) throw new Error('writtenOf: no answer');
    return row;
  });

// ---------- a run ----------

/** What a run of the job gets; `db` can be a counted one. */
export const watchContext = (db: TenantDb): WatchContext => ({
  db,
  actor,
  signal: new AbortController().signal,
  remainingMs: () => 20_000,
});

/** What a run of the mover gets; with `remainingMs` the time that is left of it. */
export const moverContext = (db: TenantDb, over: Partial<MoverContext> = {}): MoverContext => ({
  ...watchContext(db),
  ...over,
});

/** Writes the event that starts the mover, as the watch does. */
export const startMover = (db: TenantDb): Promise<unknown> =>
  commitChange(db, {
    actor,
    action: 'test.start',
    object: { kind: 'test', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(RECORD_TYPE_MOVES_RUN_JOB, {})],
  });

/** Starts the mover and runs the jobs of the tenants until none is due; the runs of the mover. */
export async function runMover(...dbs: TenantDb[]): Promise<RanJob[]> {
  for (const db of dbs) await startMover(db);
  const ran = await runJobsUntilIdle({ tenantIds: dbs.map((db) => db.tenantId) });
  return ran.filter((r) => r.job === RECORD_TYPE_MOVES_RUN_JOB);
}

/** The generated phase, which also vacuums the tables whose rows were written since. */
export async function phaseAndVacuum(db: TenantDb): Promise<void> {
  await flushCommits(db);
  const { failed } = await runPhase(db);
  if (failed.length > 0) throw new Error(`the phase failed: ${JSON.stringify(failed)}`);
}

/** Asks for the types as staff do and lets the watch plan them. */
export async function askedFor(db: TenantDb, ...types: RecordTypeDef[]): Promise<void> {
  for (const type of types) {
    await setCount(db, type, 30_000);
    await staffRequest(db, type, 'requested');
  }
  await watchRecordTypeMoves(watchContext(db), { compared: newProcess() });
}

/** Gives each type `n` records and brings it to `created`, by the watch and the phase. */
export async function createdTypes(
  db: TenantDb,
  n: number,
  ...types: RecordTypeDef[]
): Promise<void> {
  for (const type of types) await seed(db, type, named(type, n, type.fields[0]?.key));
  await askedFor(db, ...types);
  await phaseAndVacuum(db);
}

/** Runs the mover and the phase in turn until every type is in `state`; at most 60 s. */
export async function moveUntil(
  db: TenantDb,
  state: string,
  ...types: RecordTypeDef[]
): Promise<void> {
  const end = Date.now() + 60_000;
  for (;;) {
    await runMover(db);
    const states = await Promise.all(types.map(async (t) => (await stateOf(db, t)).state));
    if (states.every((s) => s === state)) return;
    if (Date.now() > end) throw new Error(`not ${state}: ${states.join()}`);
    await phaseAndVacuum(db);
  }
}

/** The name of the type's own table. */
export const tableOfType = (db: TenantDb, type: { id: string }): Promise<string> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ name: string }>(
      `select table_name as name from tenant.record_type_placements where type_id = $1::uuid`,
      [type.id],
    );
    return row?.name as string;
  });

/** How many rows of the type a table of the tenant holds. */
export const rowsIn = (db: TenantDb, type: { id: string }, table: string): Promise<number> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from tenant."${table}" r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid`,
      [db.tenantId, type.id],
    );
    return row?.n as number;
  });

/** The memory of a process of its own. */
export const newProcess = (): ComparedVersions => new Map();

/** A handle that counts the reads and the statements inside them. */
export function countedDb(db: TenantDb): {
  db: TenantDb;
  seen: { reads: number; statements: number };
} {
  const seen = { reads: 0, statements: 0 };
  return {
    seen,
    db: {
      ...db,
      read: (fn) => {
        seen.reads += 1;
        return db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params) => {
              seen.statements += 1;
              return tx.query(text, params);
            },
          }),
        );
      },
    },
  };
}

/** The state and the error the placement has, for a short comparison. */
export async function stateOf(db: TenantDb, type: RecordTypeDef) {
  const { state, last_error, progress } = await placementOf(db, type);
  return { state, code: (last_error as { code?: string } | null)?.code ?? null, progress };
}
