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
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

/** A type id each of the three has a request on. */
const SAME_TYPE = newId();
/** A type of C, which has none of its own. */
const TYPE_OF_C = newId();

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
      const placements = await withConn('migrator', 'tenant', async (conn) => {
        await conn.query('begin');
        try {
          await conn.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
          return await conn.query<Row>(
            `select tenant_id::text as tenant_id, type_id::text as type_id, state, plan, progress
               from tenant.record_type_placements where type_id = any($1::uuid[])`,
            [[a.typeId, SAME_TYPE]],
          );
        } finally {
          await conn.query('rollback');
        }
      });
      if (placements.length !== 2 || placements.some((p) => p.state !== 'flagged' || p.plan)) {
        throw new Error("A's requests did not end as two types that are not planned");
      }
      return { own, placements };
    },
  },
};
