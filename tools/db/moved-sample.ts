// The one generated table of a run of `pnpm test:moved`: the global setup makes it on the target
// `moved` for the fourteen fields of the sample json type, every test tenant's placement points at it
// (`createTestTenant`, docs/contracts/tenancy.md §9), row security keeps the tenants apart, and the
// teardown drops it (docs/design/part-33.md 2.15).
//
// Runs may overlap: moved-sample.test.ts starts a short one beside whatever runs. Each holds a
// shared lock while it uses the table. Who holds it alone makes the table at the start and drops it
// at the end; a run beside another takes the table that is there.
import type { SqlRunner } from '../../packages/db/src/contract.ts';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { planHash, type TypeTablePlan } from '../../packages/db/src/generated/plan.ts';
import { type BaseColumn, renderCreate } from '../../packages/db/src/generated/render.ts';
import { MOVED_SAMPLE_TENANT, movedSampleTable, withConn } from '../../packages/db/src/testing.ts';
import { tableShape, underGeneratedLock } from '../../packages/db/test/generated/support.ts';
import type { RecordTypeDef } from '../../packages/records/src/contract.ts';
import { columnsOf } from '../../packages/records/src/move/columns.ts';
import { sampleSchema } from '../../packages/records/src/testing.ts';
import { TEST_LOCKS } from './lib.mjs';

/** The sample json type with every field flagged `indexed`: its table has each index there can be. */
function indexedSample(): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === 'json');
  if (!type) throw new Error('sampleSchema() has no json type');
  return { ...type, fields: type.fields.map((f) => ({ ...f, indexed: true })) };
}

/** The plan of the table: a column for each field, an index for each kind that has one. */
export function movedSamplePlan(): TypeTablePlan {
  const type = indexedSample();
  return { v: 1, typeId: type.id, columns: columnsOf(type, { types: [type] }) };
}

const setTenant = (conn: SqlRunner, id: string) =>
  conn.query(`select set_config('app.tenant_id', $1, true)`, [id]);

async function inTransaction(conn: SqlRunner, fn: () => Promise<void>): Promise<void> {
  await conn.query('begin');
  try {
    await fn();
    await conn.query('commit');
  } catch (error) {
    await conn.query('rollback');
    throw error;
  }
}

/** Drops the table and the rows `createTestTenant` copies; inside a transaction. */
async function remove(conn: SqlRunner, typeId: string): Promise<void> {
  await setTenant(conn, MOVED_SAMPLE_TENANT);
  for (const table of ['record_type_columns', 'record_type_placements']) {
    await conn.query(`delete from tenant.${table} where tenant_id = $1::uuid`, [
      MOVED_SAMPLE_TENANT,
    ]);
  }
  await conn.query(`drop table if exists tenant."${movedSampleTable(typeId)}"`);
}

/** Makes the table and the rows to copy: the placement `moved`, every column `live`. */
async function create(conn: SqlRunner, plan: TypeTablePlan): Promise<void> {
  const shared = (await tableShape(conn, 'records_v2')) as { columns: BaseColumn[] };
  const base = shared.columns.filter((c) => c.name !== 'data' && c.name !== 'data_long');
  const table = renderCreate({ tenantId: MOVED_SAMPLE_TENANT, plan, base, n: 1 });
  await conn.query(table.sql);
  await setTenant(conn, MOVED_SAMPLE_TENANT);
  for (const c of plan.columns) {
    // The renderer makes no index for these two kinds.
    const indexed = c.indexed && c.kind !== 'boolean' && c.kind !== 'jsonb';
    await conn.query(
      `insert into tenant.record_type_columns
         (tenant_id, type_id, field_id, kind, text_class, state, index_state)
       values ($1, $2, $3, $4, $5, 'live', $6)`,
      [MOVED_SAMPLE_TENANT, plan.typeId, c.fieldId, c.kind, c.text, indexed ? 'ready' : 'none'],
    );
  }
  await conn.query(
    `insert into tenant.record_type_placements
       (tenant_id, type_id, state, table_name, plan, flagged_at, planned_at, table_created_at,
        copy_started_at, ready_at, switch_started_at, moved_at, cleaned_at)
     values ($1, $2, 'moved', $3, $4::text::jsonb, now(), now(), now(), now(), now(), now(), now(),
             now())`,
    [MOVED_SAMPLE_TENANT, plan.typeId, table.tableName, JSON.stringify(plan)],
  );
}

/** Refuses the table of a run beside this one when it was made for other fields. */
async function assertSamePlan(conn: SqlRunner, plan: TypeTablePlan): Promise<void> {
  const [row] = await conn.query<{ comment: string | null }>(
    `select obj_description(to_regclass($1), 'pg_class') as comment`,
    [`tenant.${movedSampleTable(plan.typeId)}`],
  );
  if (!row?.comment?.includes(planHash(plan))) {
    throw new Error('another moved run uses a table for other sample fields: let it end first');
  }
}

/**
 * Makes the table ready for this run and answers what ends its use. Making and dropping happen
 * under the lock of the generated phase, so no phase and no purge under it meets them half way.
 */
export async function useMovedSample(): Promise<() => Promise<void>> {
  const plan = movedSamplePlan();
  const key = [TEST_LOCKS.namespace, TEST_LOCKS.movedSample];
  const alone = async (conn: SqlRunner): Promise<boolean> => {
    const [row] = await conn.query<{ got: boolean }>(
      'select pg_try_advisory_lock($1, $2) as got',
      key,
    );
    return row?.got === true;
  };
  let finish = (): void => {};
  const finished = new Promise<void>((done) => {
    finish = done;
  });
  let session: Promise<void> = Promise.resolve();
  await new Promise<void>((ready, failed) => {
    // One connection for the whole run: the lock is the session's.
    session = withConn(
      'migrator',
      'tenant',
      async (conn) => {
        await underGeneratedLock(conn, async () => {
          if (await alone(conn)) {
            await inTransaction(conn, async () => {
              await remove(conn, plan.typeId); // what a killed run left
              await create(conn, plan);
            });
            await conn.query('select pg_advisory_lock_shared($1, $2)', key);
            await conn.query('select pg_advisory_unlock($1, $2)', key);
          } else {
            await conn.query('select pg_advisory_lock_shared($1, $2)', key);
            await assertSamePlan(conn, plan);
          }
        });
        ready();
        await finished;
        await underGeneratedLock(conn, async () => {
          await conn.query('select pg_advisory_unlock_shared($1, $2)', key);
          if (await alone(conn)) await inTransaction(conn, () => remove(conn, plan.typeId));
        });
      },
      localDbEnv('moved'),
    );
    session.catch(failed);
  });
  return () => {
    finish();
    return session;
  };
}
