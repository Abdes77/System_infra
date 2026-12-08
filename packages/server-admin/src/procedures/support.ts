// `support.start` (docs/ARCHITECTURE.md sections 11 and 13): a staff member with `support.signin`
// opens a tenant's workspace as one of its users. In one transaction on the admin role it checks
// the tenant (active, with its active workspace hostname `<subdomain>.<TENANT_DOMAIN>`) and the
// membership, inserts a `support` row in
// `platform.handoffs` that is valid for 60 seconds and names the staff member (id, and the display
// name the tenant will see in `tenant.staff_access`: never the email or the reason), and writes the
// `platform.staff_audit` row (with the reason). It returns the redemption URL on the tenant's
// hostname; the token is shown once, only its SHA-256 is stored.
import { createHash, randomBytes } from 'node:crypto';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { tenantDomain } from '@erp/server';
import { isTenantMember } from '../auth/members.ts';
import { staffDisplayName } from '../auth/names.ts';
import { impl } from './base.ts';

/** A support hand-off is valid this long, like a `self` one. */
export const SUPPORT_HANDOFF_SECONDS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The address of a workspace hostname. A hosted domain gets `https://<host>` with no port; a local
 * one (`localhost`, `*.localhost` in `TENANT_DOMAIN`, else in `APP_DOMAIN`) is plain HTTP on the
 * port of that setting, so that the link opens the local client app.
 */
export function workspaceOrigin(hostname: string): string {
  // A blank TENANT_DOMAIN counts as unset, as in `tenantDomain()`.
  const configured = (process.env.TENANT_DOMAIN?.trim() || process.env.APP_DOMAIN || '')
    .trim()
    .toLowerCase();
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
  // The link opens the workspace address, `<subdomain>.<TENANT_DOMAIN>`; a row under another
  // domain (the address before TENANT_DOMAIN was set) no longer resolves.
  const domain = tenantDomain();
  const hostname = await authDb('admin').transaction(async (tx) => {
    const [tenant] = await tx.query<{ hostname: string }>(
      `select d.hostname
         from platform.tenants t
         join platform.tenant_domains d
           on d.tenant_id = t.id and d.status = 'active' and d.kind = 'subdomain'
          and d.hostname = t.subdomain || '.' || $2
        where t.id = $1::uuid and t.status = 'active'`,
      [input.tenantId, domain],
    );
    if (!tenant) return null;
    if (!(await isTenantMember(tx, input.tenantId, input.userId))) return null;
    // Only the name reaches the tenant. A staff member without one gets a hand-off the tenant host
    // refuses (no row in `tenant.staff_access`, no session).
    const staffName = await staffDisplayName(tx, context.staff.staffId);
    await tx.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at, used_at)
       values ($1, $2, 'support', $3::uuid, $4::uuid, $5::uuid, $6,
               now() + make_interval(secs => $7), null)`,
      [
        newId(),
        sha256(token),
        input.userId,
        input.tenantId,
        context.staff.staffId,
        staffName,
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
