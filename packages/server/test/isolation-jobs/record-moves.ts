// Isolation entries of the jobs that move large record types (packages/server/src/jobs/
// record-type-moves-*.ts; see README.md; docs/design/part-33.md 5.1).
//
// `recordTypeMoves.watch` runs from its hourly schedule without an event; here it is started by the topic
// `job.recordTypeMoves.watch` of tenant A, once with nothing and once each naming B and C. The job reads
// nothing of the event. Before the case each of A, B and C has a staff request, taken back before
// anyone looked, on a type of its own and on the type whose id B has too: a request that is answered
// without a plan, so that nothing is left to make on this database (a row `ddl_pending` would make its
// next migration create a table). Never the world's shared type: under `pnpm test:moved` that one is
// moved already, in one table for all test tenants.
//
// A run for A answers A's requests and leaves B's and C's as they are: their platform rows still say
// `requested`, and they get no placement. What it produced is A's placements and A's platform rows,
// which hold A's own type key and nothing of B or C.
//
// `recordTypeMoves.run` is started by the topic `job.recordTypeMoves.run`, which the watch writes. Before the
// case each of A, B and C has a cancelled type of its own, all under one id, whose notes are still to be
// deleted: the one piece of the mover's work that needs no generated table, so none is made or planned
// on this database. A run for A deletes A's notes and ends A's cancel; B's and C's stand as they were.

import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

/** A type id each of the three has a request on. */
const SAME_TYPE = newId();
/** A type of C, which has none of its own. */
const TYPE_OF_C = newId();

/** A type id each of the three has a cancelled move of. */
const CANCELLED = newId();

const askedOf = ({ a, b, c }: JobCaseIds): [tenantId: string, typeId: string][] => [
  [a.tenantId, a.typeId],
  [a.tenantId, SAME_TYPE],
  [b.tenantId, b.typeId],
  [b.tenantId, SAME_TYPE],
  [c.tenantId, TYPE_OF_C],
  [c.tenantId, SAME_TYPE],
];

interface Row {
  [column: string]: unknown;
  tenant_id: string;
  type_id: string;
  state: string;
}

const platformRows = (tenantIds: string[]) =>
  withConn('migrator', 'platform', (conn) =>
    conn.query<Row>(
      `select tenant_id::text as tenant_id, type_id::text as type_id, state, type_key, live_count, last_error
         from platform.record_type_moves
        where tenant_id = any($1::uuid[]) order by type_id`,
      [tenantIds],
    ),
  );

/** Runs `fn` as the migrator with the tenant set, in one transaction. */
const inTenant = <T>(
  tenantId: string,
  end: 'commit' | 'rollback',
  fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> =>
  withConn('migrator', 'tenant', async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const result = await fn(conn);
      await conn.query(end);
      return result;
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });

/** The cancelled move of a tenant and how many notes it has left. */
const cancelledOf = (tenantId: string) =>
  inTenant(tenantId, 'rollback', async (conn) => {
    const [row] = await conn.query<{
      state: string;
      emptying: boolean;
      notes: number;
      placement: unknown;
    }>(
      `select p.state, (p.progress->>'emptying')::boolean as emptying, to_jsonb(p) as placement,
              (select count(*)::int from tenant.record_type_move_dirty d
                where d.tenant_id = p.tenant_id and d.type_id = p.type_id) as notes
         from tenant.record_type_placements p where p.tenant_id = $1::uuid and p.type_id = $2::uuid`,
      [tenantId, CANCELLED],
    );
    if (!row) throw new Error(`tenant ${tenantId} has no cancelled move`);
    return row;
  });

export const jobs: JobInputs = {
  'recordTypeMoves.watch': {
    setup: async (ids) => {
      await withConn('admin', 'platform', async (conn) => {
        for (const [tenantId, typeId] of askedOf(ids)) {
          await conn.query(
            `insert into platform.record_type_moves
               (tenant_id, type_id, state, requested_at, cancel_requested_at)
             values ($1::uuid, $2::uuid, 'requested', clock_timestamp(), clock_timestamp())
             on conflict (tenant_id, type_id) do update
                set state = excluded.state, requested_at = excluded.requested_at,
                    cancel_requested_at = excluded.cancel_requested_at`,
            [tenantId, typeId],
          );
        }
      });
    },
    events: ({ b, c }) => [
      { topic: 'job.recordTypeMoves.watch', payload: {} },
      { topic: 'job.recordTypeMoves.watch', payload: { tenantId: b.tenantId, typeId: b.typeId } },
      { topic: 'job.recordTypeMoves.watch', payload: { tenantId: c.tenantId, typeId: TYPE_OF_C } },
    ],
    produced: async (ids) => {
      const { a, b, c } = ids;
      const asked = askedOf(ids);
      const states = (rows: Row[]) =>
        rows
          .filter((r) => asked.some(([t, y]) => t === r.tenant_id && y === r.type_id))
          .map((r) => r.state);
      const own = await platformRows([a.tenantId]);
      if (states(own).join() !== 'cancelled,cancelled') {
        throw new Error(`A's two requests are not answered: ${states(own).join()}`);
      }
      const others = states(await platformRows([b.tenantId, c.tenantId]));
      if (others.length !== 4 || others.some((state) => state !== 'requested')) {
        throw new Error(`a run for A answered a request of B or C: ${others.join()}`);
      }
      const placements = await inTenant(a.tenantId, 'rollback', (conn) =>
        conn.query<Row>(
          `select tenant_id::text as tenant_id, type_id::text as type_id, state, plan, progress
             from tenant.record_type_placements where type_id = any($1::uuid[])`,
          [[a.typeId, SAME_TYPE]],
        ),
      );
      if (placements.length !== 2 || placements.some((p) => p.state !== 'flagged' || p.plan)) {
        throw new Error("A's requests did not end as two types that are not planned");
      }
      return { own, placements };
    },
  },
  'recordTypeMoves.run': {
    setup: async ({ a, b, c }) => {
      const progress = { emptying: true, withdrawn: { code: null, at: new Date(0).toISOString() } };
      for (const { tenantId } of [a, b, c]) {
        await inTenant(tenantId, 'commit', async (conn) => {
          await conn.query(
            `insert into tenant.record_type_placements (tenant_id, type_id, state, flagged_at, progress)
             values ($1::uuid, $2::uuid, 'cancelled', now(), $3::jsonb)`,
            [tenantId, CANCELLED, JSON.stringify(progress)],
          );
          for (let note = 0; note < 2; note++) {
            await conn.query(
              `insert into tenant.record_type_move_dirty (tenant_id, type_id, id)
               values ($1::uuid, $2::uuid, $3::uuid)`,
              [tenantId, CANCELLED, newId()],
            );
          }
        });
      }
    },
    events: ({ b, c }) => [
      { topic: 'job.recordTypeMoves.run', payload: {} },
      { topic: 'job.recordTypeMoves.run', payload: { tenantId: b.tenantId, typeId: CANCELLED } },
      { topic: 'job.recordTypeMoves.run', payload: { tenantId: c.tenantId, typeId: CANCELLED } },
    ],
    produced: async ({ a, b, c }) => {
      const own = await cancelledOf(a.tenantId);
      if (own.state !== 'cancelled' || own.emptying || own.notes !== 0) {
        throw new Error(`A's cancel is not ended: ${own.state}, ${own.notes} notes`);
      }
      for (const { tenantId } of [b, c]) {
        const other = await cancelledOf(tenantId);
        if (!other.emptying || other.notes !== 2) {
          throw new Error(`a run for A worked on the move of B or C: ${other.notes} notes`);
        }
      }
      const mirrored = (await platformRows([a.tenantId, b.tenantId, c.tenantId])).filter(
        (r) => r.type_id === CANCELLED,
      );
      if (mirrored.length !== 1 || mirrored[0]?.tenant_id !== a.tenantId) {
        throw new Error('not exactly the move of A is reported');
      }
      return { own, mirrored };
    },
  },
};
