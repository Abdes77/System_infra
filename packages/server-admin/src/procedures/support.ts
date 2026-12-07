// `support.start` (docs/ARCHITECTURE.md sections 11 and 13): a staff member with `support.signin`
// opens a tenant's workspace as one of its users. In one transaction on the admin role it checks
// the tenant (active, with an active hostname) and the membership, inserts a `support` row in
// `platform.handoffs` that is valid for 60 seconds and names the staff member, and writes the
// `platform.staff_audit` row (with the reason). It returns the redemption URL on the tenant's
// hostname; the token is shown once, only its SHA-256 is stored.
import { createHash, randomBytes } from 'node:crypto';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { isTenantMember } from '../auth/members.ts';
import { impl } from './base.ts';

/** A support hand-off is valid this long, like a `self` one. */
export const SUPPORT_HANDOFF_SECONDS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The address of a workspace hostname. A hosted domain gets `https://<host>` with no port; a local
 * one (`localhost`, `*.localhost` in `APP_DOMAIN`) is plain HTTP on the port of `APP_DOMAIN`, so
 * that the link opens the local client app.
 */
export function workspaceOrigin(hostname: string): string {
  const configured = (process.env.APP_DOMAIN ?? '').trim().toLowerCase();
  const domain = configured.replace(/:\d+$/, '');
  const local = domain === 'localhost' || domain.endsWith('.localhost');
  const port = local ? (configured.match(/:(\d+)$/)?.[1] ?? '') : '';
  return `${local ? 'http' : 'https'}://${hostname}${port ? `:${port}` : ''}`;
}

/** The redemption URL on a tenant's hostname. */
export function redeemUrl(hostname: string, token: string): string {
  return `${workspaceOrigin(hostname)}/api/handoff/redeem?token=${token}`;
}

export const supportStart = impl.support.start.handler(async ({ input, context, errors }) => {
  const reason = input.reason.trim();
  if (reason === '') {
    throw errors.VALIDATION({ data: { issues: [{ path: 'reason', code: 'required' }] } });
  }
  const malformed = (['tenantId', 'userId'] as const).filter((k) => !UUID.test(input[k]));
  if (malformed.length > 0) {
    throw errors.VALIDATION({
      data: { issues: malformed.map((path) => ({ path, code: 'invalid_id' })) },
    });
  }
  const token = randomBytes(32).toString('hex');
  const hostname = await authDb('admin').transaction(async (tx) => {
    const [tenant] = await tx.query<{ hostname: string }>(
      `select d.hostname
         from platform.tenants t
         join platform.tenant_domains d on d.tenant_id = t.id and d.status = 'active'
        where t.id = $1::uuid and t.status = 'active'
        order by (d.kind = 'subdomain') desc, d.hostname
        limit 1`,
      [input.tenantId],
    );
    if (!tenant) return null;
    if (!(await isTenantMember(tx, input.tenantId, input.userId))) return null;
    await tx.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1, $2, 'support', $3::uuid, $4::uuid, $5::uuid,
               now() + make_interval(secs => $6), null)`,
      [
        newId(),
        sha256(token),
        input.userId,
        input.tenantId,
        context.staff.staffId,
        SUPPORT_HANDOFF_SECONDS,
      ],
    );
    await context.audit.record(tx, { target: `tenant:${input.tenantId}` });
    return tenant.hostname;
  });
  // An unknown or closed tenant and a user who is not its member look the same.
  if (!hostname) throw errors.NOT_FOUND();
  return { url: redeemUrl(hostname, token) };
});
