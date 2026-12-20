// The push subscriptions of a tenant's users (docs/design/part-07.md 2.6 to 2.8, 3.1, 4.1): one row
// per browser endpoint, keyed in the tenant by `endpoint_hash` (sha256 hex of the endpoint). One
// device belongs to one user: an endpoint another user of the tenant holds moves to the caller,
// the same user again refreshes the row. Every statement names the tenant and the caller's
// `user_id` (a move names the endpoint's hash, which only the device knows), and every write is
// one `commitChange` whose audit row and events carry ids only, never the endpoint.
//
// Whether the server may call the endpoint (`pushAllowed`, a host on `PUSH_HOSTS` with public
// addresses) is the caller's check: it looks the host up, which does not belong inside the
// write transaction. `push.subscribe` makes it before calling `subscribePush`.
import { createHash } from 'node:crypto';
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';

/** Characters of `user_agent` kept (the column's limit). */
export const PUSH_USER_AGENT_MAX = 300;

/** The sha256 hex of an endpoint: the row's key in the tenant. */
export const endpointHash = (endpoint: string): string =>
  createHash('sha256').update(endpoint, 'utf8').digest('hex');

export interface Subscribed {
  /** The subscription's id (kept when the row moves or is refreshed). */
  id: string;
  /** True when the endpoint belonged to another user of the tenant before. */
  moved: boolean;
}

/**
 * Stores `endpoint` as a push subscription of `userId`, as `actor`. A new endpoint gets a new
 * row; one that `userId` holds is refreshed (user agent, `failures` 0); one another user of the
 * tenant holds moves to `userId` (its delivery history starts again). Audit `push.subscribed`,
 * event `push.subscribed` with the subscription and user ids.
 */
export async function subscribePush(
  db: TenantDb,
  actor: Actor,
  userId: string,
  endpoint: string,
  userAgent?: string,
): Promise<Subscribed> {
  const hash = endpointHash(endpoint);
  const agent = userAgent ? userAgent.slice(0, PUSH_USER_AGENT_MAX) : null;
  // The audit row names the row the change ended on: its id is known once `apply` ran.
  const object = { kind: 'push_subscription', id: newId() };
  return commitChange<Subscribed>(db, {
    actor,
    action: 'push.subscribed',
    object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [before] = await tx.query<{ user_id: string }>(
        `select user_id::text as user_id from tenant.push_subscriptions
          where tenant_id = $1::uuid and endpoint_hash = $2
          for update`,
        [tx.tenantId, hash],
      );
      const [row] = await tx.query<{ id: string }>(
        `insert into tenant.push_subscriptions
           (tenant_id, id, user_id, endpoint, endpoint_hash, user_agent)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)
         on conflict (tenant_id, endpoint_hash) do update
           set user_id = excluded.user_id,
               endpoint = excluded.endpoint,
               user_agent = excluded.user_agent,
               failures = 0,
               last_ok_at = case when tenant.push_subscriptions.user_id = excluded.user_id
                                 then tenant.push_subscriptions.last_ok_at end,
               created_at = case when tenant.push_subscriptions.user_id = excluded.user_id
                                 then tenant.push_subscriptions.created_at else now() end
         returning id::text as id`,
        [tx.tenantId, object.id, userId, endpoint, hash, agent],
      );
      const id = String(row?.id);
      object.id = id;
      return { id, moved: before !== undefined && before.user_id !== userId };
    },
    audit: (r) => ({ moved: r.moved }),
    events: (r) => [{ topic: 'push.subscribed', payload: { subscriptionId: r.id, userId } }],
  });
}

/**
 * Deletes the subscription of `endpoint` if `userId` holds it; another user's row stays. Resolves
 * to the deleted row's id, or null. Audit `push.unsubscribed`, event `push.unsubscribed`.
 */
export async function unsubscribePush(
  db: TenantDb,
  actor: Actor,
  userId: string,
  endpoint: string,
): Promise<string | null> {
  const hash = endpointHash(endpoint);
  const object = { kind: 'push_subscription', id: newId() };
  return commitChange<string | null>(db, {
    actor,
    action: 'push.unsubscribed',
    object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ id: string }>(
        `delete from tenant.push_subscriptions
          where tenant_id = $1::uuid and user_id = $2::uuid and endpoint_hash = $3
          returning id::text as id`,
        [tx.tenantId, userId, hash],
      );
      if (row) object.id = row.id;
      return row?.id ?? null;
    },
    audit: (id) => ({ removed: id === null ? 0 : 1 }),
    events: (id) => [{ topic: 'push.unsubscribed', payload: { subscriptionId: id, userId } }],
  });
}
