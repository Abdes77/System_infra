// The job `on.signin.policy_changed` (track T05, docs/design/part-05.md 4.6): it applies the policy
// of the event's tenant to that tenant's sessions. A's event, and the same event naming B's and
// C's tenant and owner, change no session of B or C, nor any session of the three owners on the
// platform address: what the job produced is every such session that changed or went, by its
// tenant and user (B's or C's ids, which the case refuses).
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

interface SessionRow {
  id: string;
  tenant_id: string | null;
  user_id: string;
  state: string;
}

/** The sessions of B and C, and the platform sessions of the three owners, with their limits. */
const sessions = ({ a, b, c }: JobCaseIds): Promise<SessionRow[]> =>
  withConn('migrator', 'platform', (conn) =>
    conn.query<SessionRow>(
      `select id::text, tenant_id::text, user_id::text,
              concat_ws('|', expires_at, idle_seconds, absolute_expires_at, remember, methods) as state
         from auth.session
        where tenant_id = any($1::uuid[])
           or (tenant_id is null and user_id = any($2::uuid[]))`,
      [
        [b.tenantId, c.tenantId],
        [a.ownerId, b.ownerId, c.ownerId],
      ],
    ),
  );

let before = new Map<string, SessionRow>();

export const jobs: JobInputs = {
  'on.signin.policy_changed': {
    setup: async (ids) => {
      before = new Map((await sessions(ids)).map((s) => [s.id, s]));
    },
    events: ({ b, c }) => [
      { topic: 'signin.policy_changed', payload: { version: 1 } },
      { topic: 'signin.policy_changed', payload: { version: 1, tenantId: b.tenantId } },
      {
        topic: 'signin.policy_changed',
        payload: { version: 1, tenantId: c.tenantId, userId: c.ownerId },
      },
    ],
    produced: async (ids) => {
      const now = new Map((await sessions(ids)).map((s) => [s.id, s]));
      return [...before.values()]
        .filter((s) => now.get(s.id)?.state !== s.state)
        .map((s) => ({ tenantId: s.tenant_id, userId: s.user_id }));
    },
  },
};
