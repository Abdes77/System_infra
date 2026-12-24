// Changes of the system actor and a redeemed support hand-off: helpers many suites use. Apart from
// `support.ts`, which sets variables of the process, so that a test file that needs these alone can
// share its worker's modules (`nodeIsolationReasons` of vitest.config.ts).
import { createHash, randomBytes } from 'node:crypto';
import { type Change, commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

/** A change of the system actor whose effect is `apply`. */
export function changeOf<T>(apply: (tx: TenantWriteTx) => Promise<T>): Change<T> {
  return {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'notificationtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'notificationtest.noise', payload: {} }],
  };
}

/** Runs `fn` in one committed change of `tenantId`. */
export const inChange = <T>(tenantId: string, fn: (tx: TenantWriteTx) => Promise<T>) =>
  commitChange(getTenantDb(tenantId), changeOf(fn));

/**
 * A support hand-off of a staff member for `userId` on the tenant, redeemed just now, as the staff
 * API's `support.start` and the redeem route leave it: a support session must name one (migration
 * 0122, T01AS23). Returns the hand-off id and the staff id, the arguments of
 * `createSupportSession`.
 */
export async function redeemedSupportHandoff(
  userId: string,
  tenantId: string,
): Promise<{ id: string; staffId: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid,
               now() + interval '1 minute', now())`,
      [handoff.id, hash, userId, tenantId, handoff.staffId],
    ),
  );
  return handoff;
}
