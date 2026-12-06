// The sign-in rows of one tenant, for its export and its deletion (step S075). Only the auth
// folders may name the `auth` tables, so the staff procedures `tenants.export` and `tenants.delete`
// read and remove them through these two functions. The id of an organization is the tenant id, and
// a subscription's `reference_id` is the tenant id too.
import type { Row, SqlRunner } from '@erp/db';

/** The sign-in rows of a tenant, as the export writes them (one array per file). */
export interface AuthRows {
  organization: Row[];
  /** Each member with the name and email address of its user. */
  members: Row[];
  invitations: Row[];
  subscriptions: Row[];
}

/** What deleting the sign-in rows removed, and the Stripe ids the staff must cancel by hand. */
export interface DeletedAuthRows {
  stripeCustomerId: string | null;
  stripeSubscriptionIds: string[];
  /** Users who belonged to no other tenant: their accounts went too. */
  deletedUsers: number;
}

/** The organization, members, invitations and subscriptions of the tenant. */
export async function exportAuthRows(conn: SqlRunner, tenantId: string): Promise<AuthRows> {
  const organization = await conn.query('select * from auth.organization where id = $1::uuid', [
    tenantId,
  ]);
  const members = await conn.query(
    `select m.id, m.organization_id, m.user_id, m.role, m.created_at,
            u.name as user_name, u.email as user_email
       from auth.member m
       left join auth."user" u on u.id = m.user_id
      where m.organization_id = $1::uuid
      order by m.created_at, m.id`,
    [tenantId],
  );
  const invitations = await conn.query(
    'select * from auth.invitation where organization_id = $1::uuid order by created_at, id',
    [tenantId],
  );
  const subscriptions = await conn.query(
    'select * from auth.subscription where reference_id = $1::uuid order by id',
    [tenantId],
  );
  return { organization, members, invitations, subscriptions };
}

/**
 * Removes the sign-in rows of the tenant on `conn` (call it inside the transaction that removes
 * the platform rows): its subscriptions first (they reference the organization), then invitations,
 * members, sessions issued for it and the organization. A user who then belongs to no tenant, who
 * invited nobody still waiting elsewhere and who has no signup in progress is deleted with the
 * account, sessions and sign-in codes; any other user keeps the account.
 */
export async function deleteAuthRows(conn: SqlRunner, tenantId: string): Promise<DeletedAuthRows> {
  const [organization] = await conn.query<{ stripe_customer_id: string | null }>(
    'select stripe_customer_id from auth.organization where id = $1::uuid',
    [tenantId],
  );
  const subscriptions = await conn.query<{ stripe_subscription_id: string | null }>(
    `delete from auth.subscription where reference_id = $1::uuid
     returning stripe_subscription_id`,
    [tenantId],
  );
  await conn.query('delete from auth.invitation where organization_id = $1::uuid', [tenantId]);
  const members = await conn.query<{ user_id: string }>(
    'delete from auth.member where organization_id = $1::uuid returning user_id',
    [tenantId],
  );
  await conn.query(
    'delete from auth.session where tenant_id = $1::uuid or active_organization_id = $1::uuid',
    [tenantId],
  );
  await conn.query('delete from auth.organization where id = $1::uuid', [tenantId]);

  const users = await conn.query<{ email: string }>(
    `delete from auth."user" u
      where u.id = any($1::uuid[])
        and not exists (select 1 from auth.member m where m.user_id = u.id)
        and not exists (select 1 from auth.invitation i where i.inviter_id = u.id)
        and not exists (
          select 1 from platform.signups s
           where s.user_id = u.id and s.status <> 'provisioned')
    returning u.email`,
    [members.map((m) => m.user_id)],
  );
  if (users.length > 0) {
    await conn.query(
      `delete from auth.verification v
        where exists (
          select 1 from unnest($1::text[]) e
           where right(v.identifier, length(e)) = e)`,
      [users.map((u) => u.email)],
    );
  }
  return {
    stripeCustomerId: organization?.stripe_customer_id ?? null,
    stripeSubscriptionIds: subscriptions
      .map((s) => s.stripe_subscription_id)
      .filter((id): id is string => typeof id === 'string' && id !== ''),
    deletedUsers: users.length,
  };
}
