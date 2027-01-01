// What the tests of the store of the type moves share (TS10SS04): a platform database of the file's
// own (`createScratchPlatform`) with two database ids, a plan and twenty tenants, planted rows, and
// transactions held open on second connections. Never the shared `erp_test`: TS10A's test reads
// its one settings row and expects the defaults, and files run side by side.
import {
  authDb,
  type DbRole,
  type RecordTypeMoveReport,
  type RecordTypeMoveState,
  type SqlRunner,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { createScratchPlatform, type ScratchPlatform } from '../staff-roles/scratch.ts';

type Row = Record<string, unknown>;

export interface MoveKey {
  tenantId: string;
  typeId: string;
}

export interface PlantedMove extends MoveKey {
  state: RecordTypeMoveState;
  /** ISO 8601 with microseconds. */
  updatedAt: string;
}

/** A transaction left open on a connection of its own; `end` closes it, once. */
export interface HeldTransaction<T> {
  conn: SqlRunner;
  value: T;
  end(how: 'commit' | 'rollback'): Promise<void>;
}

export interface MoveScratch {
  scratch: ScratchPlatform;
  /** The twenty tenants, by id. */
  tenants: Map<string, string>;
  tenantIds: string[];
  /** One statement as erp_migrator, the owner of the tables. */
  sql<R extends Row = Row>(text: string, params?: unknown[]): Promise<R[]>;
  /** Inserts moves with every column filled, times in the past and `BY` as staff id. */
  plant(moves: readonly PlantedMove[]): Promise<void>;
  /** The whole row as JSON (times keep their microseconds), undefined when there is none. */
  rowOf(key: MoveKey): Promise<Row | undefined>;
  /** Deletes every move. */
  clear(): Promise<void>;
  /** Opens a transaction as `role`, runs `work` in it, and hands it to `fn`; rolled back at the end unless `fn` ended it. */
  holding<T, R>(
    role: DbRole,
    work: (conn: SqlRunner) => Promise<T>,
    fn: (held: HeldTransaction<T>) => Promise<R>,
  ): Promise<R>;
  /**
   * Starts `work` as erp_admin on a connection of its own and answers once that connection waits
   * for a lock; `settled` is the outcome of `work`, an error as a value.
   */
  waiting<T>(work: (conn: SqlRunner) => Promise<T>): Promise<{ settled: Promise<T | Error> }>;
}

/** The staff id of every planted request. */
export const BY = newId();

/** `platform_api.record_type_move_report` on an open connection of erp_client. */
export const reportOn = (conn: SqlRunner, tenantId: string, items: RecordTypeMoveReport[]) =>
  conn.query('select platform_api.record_type_move_report($1::uuid, $2::jsonb)', [
    tenantId,
    JSON.stringify(items),
  ]);

export async function createMoveScratch(prefix: string): Promise<MoveScratch> {
  const scratch = createScratchPlatform(prefix);
  try {
    const migrator = authDb('migrator', scratch.env);
    const databases = [`${prefix}a`, `${prefix}b`];
    const ids = Array.from({ length: 20 }, () => newId());
    // As the test of TS10A plants them (packages/db/test/platform/record-type-moves.test.ts).
    await migrator.query(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
    );
    await migrator.query(
      `insert into platform.databases (id, region, note)
       select x.id, d.region, 'record-type-moves test'
         from platform.databases d, unnest($1::text[]) as x(id) where d.id = 'main'`,
      [databases],
    );
    const planted = await migrator.query<{ id: string; name: string }>(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select t.id, 'Moves ' || t.sub, t.sub, 'active', d.region, d.id, 'testing'
         from unnest($1::uuid[], $2::text[], $3::text[]) as t(id, sub, db)
         join platform.databases d on d.id = t.db
       returning id::text as id, name`,
      [ids, ids.map((_, i) => `${prefix}${i}`), ids.map((_, i) => databases[i % 2])],
    );
    expect(planted).toHaveLength(ids.length);

    const connect = <T>(role: DbRole, fn: (conn: SqlRunner) => Promise<T>): Promise<T> =>
      withConn(role, 'platform', fn, scratch.env);

    return {
      scratch,
      tenants: new Map(planted.map((t) => [t.id, t.name])),
      tenantIds: ids,
      sql: (text, params) => migrator.query(text, params),
      async plant(moves) {
        await migrator.query(
          `insert into platform.record_type_moves
             (tenant_id, type_id, type_key, state, ddl_pending, live_count, counted_at, copied,
              total, last_error, window_ms, moved_at, cleaned_at, requested_at, requested_by,
              confirmed_at, confirmed_by, cancel_requested_at, cancel_requested_by,
              retry_requested_at, retry_requested_by, reported_at, updated_at)
           select p.tenant_id, p.type_id, 'big_orders', p.state, true, 3000000000,
                  '2026-01-01T00:00:01Z', 120, 3000000000, '{"code":"check_failed"}'::jsonb, 1250,
                  '2026-01-01T00:00:02Z', '2026-01-01T00:00:03Z', '2026-01-01T00:00:04Z', $5::uuid,
                  '2026-01-01T00:00:05Z', $5::uuid, '2026-01-01T00:00:06Z', $5::uuid,
                  '2026-01-01T00:00:07Z', $5::uuid, '2026-01-01T00:00:08Z', p.updated_at
             from unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[]::timestamptz[])
                  as p(tenant_id, type_id, state, updated_at)`,
          [
            moves.map((m) => m.tenantId),
            moves.map((m) => m.typeId),
            moves.map((m) => m.state),
            moves.map((m) => m.updatedAt),
            BY,
          ],
        );
      },
      async rowOf({ tenantId, typeId }) {
        const [found] = await migrator.query<{ row: Row }>(
          `select to_jsonb(m) as row from platform.record_type_moves m
            where m.tenant_id = $1::uuid and m.type_id = $2::uuid`,
          [tenantId, typeId],
        );
        return found?.row;
      },
      async clear() {
        await migrator.query('delete from platform.record_type_moves');
      },
      holding: (role, work, fn) =>
        connect(role, async (conn) => {
          await conn.query('begin');
          let open = true;
          const end = async (how: 'commit' | 'rollback') => {
            open = false;
            await conn.query(how);
          };
          try {
            return await fn({ conn, value: await work(conn), end });
          } finally {
            if (open) await end('rollback');
          }
        }),
      async waiting<T>(work: (conn: SqlRunner) => Promise<T>) {
        let pid = 0;
        const settled: Promise<T | Error> = connect('admin', async (conn) => {
          const [backend] = await conn.query<{ pid: number }>('select pg_backend_pid() as pid');
          pid = backend?.pid ?? 0;
          return work(conn);
        }).catch((error: Error) => error);
        // Asked as erp_admin: a role sees what its own connections wait for.
        await expect
          .poll(
            async () => {
              const [activity] = await scratch.admin.query<{ wait: string | null }>(
                'select wait_event_type as wait from pg_stat_activity where pid = $1::int',
                [pid],
              );
              return activity?.wait;
            },
            { interval: 10, timeout: 15_000 },
          )
          .toBe('Lock');
        return { settled };
      },
    };
  } catch (error) {
    scratch.drop();
    throw error;
  }
}

/**
 * `count` moves over the tenants and `states`, that share four `updated_at` values a microsecond
 * apart, two on each side of a full second.
 */
export function manyMoves(
  count: number,
  tenantIds: readonly string[],
  states: readonly RecordTypeMoveState[],
): PlantedMove[] {
  const times = [
    '2026-12-01T10:00:00.999998Z',
    '2026-12-01T10:00:00.999999Z',
    '2026-12-01T10:00:01.000000Z',
    '2026-12-01T10:00:01.000001Z',
  ];
  return Array.from({ length: count }, (_, i) => ({
    tenantId: tenantIds[i % tenantIds.length] as string,
    typeId: newId(),
    state: states[Math.floor(i / tenantIds.length) % states.length] as RecordTypeMoveState,
    updatedAt: times[Math.floor(i / 7) % times.length] as string,
  }));
}
