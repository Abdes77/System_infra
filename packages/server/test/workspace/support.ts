// Helpers of the staff workspace's tests (track T19W): tenants with and without the tenant
// entitlement `staff`, and workspace hostnames, which lie outside TENANT_DOMAIN; the session rows
// of a user and hand-offs of both kinds.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { supportStaffMember } from '../support/staff-member.ts';

/** A workspace hostname of its own: `work-<unique>.example.test`. */
export const workspaceHostname = (): string => `${unique('work-')}.example.test`;

/**
 * A tenant with one owner and, given `members`, those addresses as further members; `staff`
 * switches the entitlement on (by override) or leaves it off.
 */
export async function seedWorkspaceTenant(
  staff: boolean,
  members: readonly string[] = [],
): Promise<SeededTenant & { owner: string }> {
  const owner = `${unique('owner')}@example.test`;
  const users = [owner, ...members];
  const tenant = await seedTenant({ subdomain: unique('ws'), plan: 'standard', users });
  if (staff) await overrideFeatures(tenant.tenantId, { staff: true });
  return { ...tenant, owner };
}

/** The tenant (null for none) and host of each session row of a user, oldest first. */
export async function sessionRows(
  userId: string,
): Promise<{ tenant: string | null; host: string | null }[]> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select tenant_id::text as tenant, host from auth.session
        where user_id = $1::uuid order by created_at, id`,
      [userId],
    ),
  );
  return rows.map((r) => ({
    tenant: (r.tenant as string | null) ?? null,
    host: (r.host as string | null) ?? null,
  }));
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * A hand-off of `kind` for a user and tenant, valid 60 s, as `tenants.handoff` (`self`) and the
 * staff API's `support.start` (`support`, with a staff member and display name) write it; its token.
 */
export async function handoffTicket(
  kind: 'self' | 'support',
  userId: string,
  tenantId: string,
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const staffId = kind === 'support' ? await supportStaffMember() : null;
  const staffName = kind === 'support' ? 'Test staff' : null;
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, now() + interval '60 seconds')`,
      [newId(), sha256(token), kind, userId, tenantId, staffId, staffName],
    ),
  );
  return token;
}

/** Whether the hand-off of a token has been spent. */
export async function handoffUsed(token: string): Promise<boolean> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select used_at is not null as used from platform.handoffs where token_hash = $1', [
      sha256(token),
    ]),
  );
  return row?.used === true;
}
