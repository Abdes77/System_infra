// The isolation entry of `ai.conversations.expire` (packages/server/test/isolation-jobs/README.md,
// docs/design/part-13.md 5.2, T13D case 8). The scheduled job runs on its queued topic with an
// empty payload. `setup` gives tenants B and C an expired conversation with a message each, which
// A's run must leave; `prepare` gives A an expired conversation and one that has not expired, so
// the run has something to delete.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.ai.conversations.expire';

/** A conversation of `tenantId` with a question and its answer, expiring at `expiresAt`. */
async function conversation(tenantId: string, expiresAt: string): Promise<void> {
  const id = newId();
  await commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'k1jobs.write',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.ai_conversations
           (tenant_id, id, user_id, title, access_digest, message_count, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, 'Seeded', repeat('0', 64), 2, $4::timestamptz)`,
        [tx.tenantId, id, newId(), expiresAt],
      );
      await tx.query(
        `insert into tenant.ai_messages (tenant_id, conversation_id, seq, id, role, parts)
         values ($1::uuid, $2::uuid, 1, $3::uuid, 'user', '[]'::jsonb),
                ($1::uuid, $2::uuid, 2, $4::uuid, 'assistant', '[]'::jsonb)`,
        [tx.tenantId, id, newId(), newId()],
      );
      return null;
    },
    audit: () => ({}),
    events: () => [{ topic: 'k1jobs.noise', payload: {} }],
  });
}

const PAST = '2020-01-01T00:00:00Z';
const FUTURE = '2999-01-01T00:00:00Z';

export const jobs: JobInputs = {
  'ai.conversations.expire': {
    setup: async ({ b, c }) => {
      await conversation(b.tenantId, PAST);
      await conversation(c.tenantId, PAST);
    },
    prepare: async ({ a }) => {
      await conversation(a.tenantId, PAST);
      await conversation(a.tenantId, FUTURE);
    },
    events: () => [{ topic: TOPIC, payload: {} }],
  },
};
