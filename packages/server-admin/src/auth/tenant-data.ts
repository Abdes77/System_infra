// The sign-in rows of one tenant, for its export and its deletion (step S075). Only the auth
// folders may name the `auth` tables, so the staff procedures `tenants.export` and `tenants.delete`
// read and remove them through these two functions. The id of an organization is the tenant id, and
// a subscription's `reference_id` is the tenant id too.
import type { Row, SqlRunner } from '@erp/db';

/** The kinds of sign-in code that are keyed by the email address (`<type>-otp-<email>`). */
const OTP_TYPES = ['sign-in', 'email-verification', 'forget-password'] as const;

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

/**
 * The columns of the sign-in tables that `exportAuthRows` gives. It goes to the customer, so a new
 * column is left out until it is named here (a test compares the lists with the database); of a
 * member it gives the columns of the row and the person's name and address, never the account.
 */
export const AUTH_COLUMNS = {
  organization: ['id', 'name', 'slug', 'logo', 'created_at', 'metadata', 'stripe_customer_id'],
  member: ['id', 'organization_id', 'user_id', 'role', 'created_at'],
  invitation: [
    'id',
    'organization_id',
    'email',
    'role',
    'status',
    'expires_at',
    'created_at',
    'inviter_id',
  ],
  subscription: [
    'id',
    'plan',
    'reference_id',
    'stripe_customer_id',
    'stripe_subscription_id',
    'status',
    'period_start',
    'period_end',
    'trial_start',
    'trial_end',
    'cancel_at_period_end',
    'cancel_at',
    'canceled_at',
    'ended_at',
    'seats',
    'billing_interval',
    'stripe_schedule_id',
  ],
} as const;

const columnsOf = (table: keyof typeof AUTH_COLUMNS): string =>
  AUTH_COLUMNS[table].map((column) => `t."${column}"`).join(', ');

/** The organization, members, invitations and subscriptions of the tenant. */
export async function exportAuthRows(conn: SqlRunner, tenantId: string): Promise<AuthRows> {
  const organization = await conn.query(
    `select ${columnsOf('organization')} from auth.organization t where t.id = $1::uuid`,
    [tenantId],
  );
  const members = await conn.query(
    `select ${columnsOf('member')}, u.name as user_name, u.email as user_email
       from auth.member t
       left join auth."user" u on u.id = t.user_id
      where t.organization_id = $1::uuid
      order by t.created_at, t.id`,
    [tenantId],
  );
  const invitations = await conn.query(
    `select ${columnsOf('invitation')} from auth.invitation t
      where t.organization_id = $1::uuid order by t.created_at, t.id`,
    [tenantId],
  );
  const subscriptions = await conn.query(
    `select ${columnsOf('subscription')} from auth.subscription t
      where t.reference_id = $1::uuid order by t.id`,
    [tenantId],
  );
  return { organization, members, invitations, subscriptions };
}

/** Whether the tenant has a current subscription: one it uses the workspace by. */
export async function hasCurrentSubscription(conn: SqlRunner, tenantId: string): Promise<boolean> {
  const found = await conn.query(
    `select 1 as one from auth.subscription
      where reference_id = $1::uuid and status in ('active', 'trialing', 'past_due') limit 1`,
    [tenantId],
  );
  return found.length > 0;
}

/**
 * The Stripe subscriptions of the tenant that may still charge: every `auth.subscription` row of
 * it with a `stripe_subscription_id` whose status is not `canceled`. `deleteTenant` cancels each
 * at Stripe before it deletes anything (design part-06 4.3).
 */
export async function openStripeSubscriptionIds(
  conn: SqlRunner,
  tenantId: string,
): Promise<string[]> {
  const rows = await conn.query<{ stripe_subscription_id: string }>(
    `select stripe_subscription_id from auth.subscription
      where reference_id = $1::uuid
        and stripe_subscription_id is not null and stripe_subscription_id <> ''
        and status is distinct from 'canceled'
      order by id`,
    [tenantId],
  );
  return [...new Set(rows.map((r) => r.stripe_subscription_id))];
}

/**
 * True while no payment of the tenant ever came: the condition of rule 3 of `billing_state` (0641), a
 * trial without a card. A subscription whose first payment never came does not count as one.
 */
export async function neverPaid(conn: SqlRunner, tenantId: string): Promise<boolean> {
  const [paid] = await conn.query(
    `select 1 from auth.subscription
      where reference_id = $1::uuid and status not in ('incomplete', 'incomplete_expired', 'paused')
      limit 1`,
    [tenantId],
  );
  return paid === undefined;
}

/**
 * Every Stripe subscription the tenant has or had, ended ones too: `deleteTenant` reads their paid
 * invoices a last time before the rows that name them go (track TAB2).
 */
export async function stripeSubscriptionIds(conn: SqlRunner, tenantId: string): Promise<string[]> {
  const rows = await conn.query<{ id: string }>(
    `select distinct stripe_subscription_id as id from auth.subscription
      where reference_id = $1::uuid
        and stripe_subscription_id is not null and stripe_subscription_id <> ''
      order by id`,
    [tenantId],
  );
  return rows.map((row) => row.id);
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

  const users = await conn.query<{ id: string; email: string }>(
    `delete from auth."user" u
      where u.id = any($1::uuid[])
        and not exists (select 1 from auth.member m where m.user_id = u.id)
        and not exists (select 1 from auth.invitation i where i.inviter_id = u.id)
        and not exists (
          select 1 from platform.signups s
           where s.user_id = u.id and s.status <> 'provisioned')
    returning u.id::text as id, u.email`,
    [members.map((m) => m.user_id)],
  );
  if (users.length > 0) {
    // The sign-in codes of exactly these users, as the sign-in library names them
    // (`<type>-otp-<email>`, and `change-email-otp-<user id>:<new email>`): a suffix match on the
    // address would also remove the codes of another user whose address ends with it.
    await conn.query(
      `delete from auth.verification v
        where v.identifier in (
                select t || '-otp-' || e
                  from unnest($1::text[]) e
                 cross join unnest($2::text[]) t)
           or exists (
                select 1 from unnest($3::text[]) id
                 where left(v.identifier, length(id) + 18) = 'change-email-otp-' || id || ':')`,
      [users.map((u) => u.email), [...OTP_TYPES], users.map((u) => u.id)],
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

/** The email address of a user (the tenant's person responsible for payment); null without one. */
export async function userEmail(conn: SqlRunner, userId: string): Promise<string | null> {
  const [row] = await conn.query<{ email: string | null }>(
    'select email from auth."user" where id = $1::uuid',
    [userId],
  );
  return row?.email ?? null;
}

/** What an address may not hold beside its one `@`: `plausibleAddress`'s refusals, for a regex. */
const NOT_IN_ADDRESS =
  '@<>\\u0001-\\u0020\\u007f-\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff';

/** The SQL condition, never null, that the text `email` is an address as `plausibleAddress` says. */
export const usableAddressSql = (email: string): string =>
  `((char_length(${email}) <= 254
     and ${email} ~ '^[^${NOT_IN_ADDRESS}]+@[^${NOT_IN_ADDRESS}]+$') is true)`;

/**
 * The SQL condition that somebody can be told about a deletion of the tenant (an SQL expression of
 * its id): it has a person responsible for payment with a usable address.
 */
export const canBeToldSql = (tenantId: string): string =>
  `exists (select 1 from platform.tenant_billing tb
             join auth."user" bu on bu.id = tb.billing_user_id
            where tb.tenant_id = ${tenantId} and ${usableAddressSql('bu.email')})`;
