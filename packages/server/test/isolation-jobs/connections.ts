// The isolation entry of `connections.oauth.refresh` (packages/server/test/isolation-jobs/README.md;
// autobuild/SPEC.md Q37.64, step TOAUS07): the schedule runs on its queued topic
// `job.connections.oauth.refresh` with an empty payload (a schedule gives it none and the job reads
// none), here once with an empty payload and once each with B's and C's ids in it, the same naming
// B's and C's ids as every job's events do. The job reads the OAuth rows and connections of the run's
// tenant only (`ctx.db`), refreshes the connections it finds due through the egress gate and
// writes their tokens, leases and failure marks in A only; the administrators it may notify are
// A's members. `prepare` gives A's OAuth connection (the world's `oauthConnectionId`) a stored
// token whose row expires within the hour and was stored an hour ago, so the run has something to
// refresh. The vendor's host in this suite (`oauth-probe.example.test`) answers nothing, so the
// refresh ends with a vendor error code; the run itself ends `done` however that goes, or `failed`
// when the gate throws something else, and nothing of B or C is read or changed either way. The
// run produces nothing outside the tenant tables.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { storeTokens } from '../../src/connectors/index.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.connections.oauth.refresh';

export const jobs: JobInputs = {
  'connections.oauth.refresh': {
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId, connectionId: b.oauthConnectionId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    prepare: async ({ a }) => {
      const db = getTenantDb(a.tenantId);
      await storeTokens(
        db,
        { userId: null, staffId: null, requestId: newId() },
        {
          connectionId: a.oauthConnectionId,
          flow: 'code',
          tokens: {
            accessToken: 'isolation-access-token',
            refreshToken: 'isolation-refresh-token',
            expiresAt: new Date(Date.now() + 30 * 60_000),
            scopes: ['me.read'],
          },
          kind: 'connect',
        },
      );
      await withConn('migrator', 'tenant', async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        await conn.query(
          `update tenant.integration_oauth
              set connected_at = now() - interval '1 hour'
            where connection_id = $1::uuid`,
          [a.oauthConnectionId],
        );
        await conn.query('commit');
      });
    },
    outcomes: ['done', 'failed'],
  },
};
