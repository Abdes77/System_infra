// `tenants.*` (docs/ARCHITECTURE.md sections 12 and 13): the staff view of every tenant. `list`,
// `get` and `plans` read the platform tables on the admin role; `get` adds the members (through the
// sign-in functions of `@erp/server/auth`, never the `auth` tables) and the pinned template
// versions of the published configuration. `create` is a paid signup made by staff: it finds or
// creates the owner user, makes the signup with `signup_create_staff` (`erp_admin` only, status
// `paid` at once) and runs the same `provision` as a paid signup. `close` ends a tenant.
import { getPublished } from '@erp/config/server';
import { authDb, getTenantDb, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { ProvisionError, provision } from '@erp/server';
import { findOrCreateUser, listTenantMembers } from '@erp/server/auth';
import { impl } from './base.ts';
import { workspaceOrigin } from './support.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(['admin', 'app', 'api', 'www', 'staging']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_LIMIT = 50;

type Issue = { path: string; code: string };

const iso = (value: unknown): string | null =>
  value === null || value === undefined ? null : new Date(value as string | Date).toISOString();

/** Escapes `%`, `_` and `\` so that a search text matches literally. */
const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

type TenantRow = {
  id: string;
  name: string;
  subdomain: string;
  status: 'active' | 'closed';
  plan_key: string;
};
const summaryOf = (row: TenantRow) => ({
  id: row.id,
  name: row.name,
  subdomain: row.subdomain,
  status: row.status,
  planKey: row.plan_key,
});

export const tenantsList = impl.tenants.list.handler(async ({ input }) => {
  const search = input.search?.trim() ?? '';
  const where = search === '' ? '' : `where name ilike $1 or subdomain ilike $1`;
  const params: unknown[] = search === '' ? [] : [likePattern(search)];
  const db = authDb('admin');
  const [count] = await db.query<{ n: number }>(
    `select count(*)::int as n from platform.tenants ${where}`,
    params,
  );
  const limit = input.limit ?? DEFAULT_LIMIT;
  const rows = await db.query<TenantRow>(
    `select id::text as id, name, subdomain, status, plan_key
       from platform.tenants ${where}
      order by created_at desc, id
      limit ${limit} offset ${input.offset ?? 0}`,
    params,
  );
  return { tenants: rows.map(summaryOf), total: count?.n ?? 0 };
});

export const tenantsPlans = impl.tenants.plans.handler(async () => {
  const rows = await authDb('admin').query<{ key: string; name: string }>(
    'select key, name from platform.plans order by key',
  );
  return { plans: rows.map((r) => ({ key: r.key, name: r.name })) };
});

export const tenantsGet = impl.tenants.get.handler(async ({ input, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const id = input.tenantId;
  const db = authDb('admin');
  const [row] = await db.query<
    TenantRow & { plan_name: string; created_at: Date; closed_at: Date | null; grace_days: number }
  >(
    `select t.id::text as id, t.name, t.subdomain, t.status, t.plan_key, p.name as plan_name,
            t.created_at, t.closed_at, coalesce(o.grace_days, 14) as grace_days
       from platform.tenants t
       join platform.plans p on p.key = t.plan_key
       left join platform.tenant_overrides o on o.tenant_id = t.id
      where t.id = $1::uuid`,
    [id],
  );
  if (!row) throw errors.NOT_FOUND();
  const domains = await db.query<{ hostname: string; kind: string; status: string }>(
    `select hostname, kind, status from platform.tenant_domains
      where tenant_id = $1::uuid order by (kind = 'subdomain') desc, hostname`,
    [id],
  );
  const runtime = await platformApi('admin').tenant_runtime(id);
  const { stage } = await platformApi('admin').billing_stage(id);
  const members = await listTenantMembers(id);
  const published = await getPublished(getTenantDb(id, 'admin'));
  const templates = published?.pins.length
    ? await db.query<{ id: string; key: string }>(
        'select id::text as id, key from platform.templates where id = any($1::uuid[])',
        [published.pins.map((p) => p.templateId)],
      )
    : [];
  const keyOf = new Map(templates.map((t) => [t.id, t.key]));
  return {
    ...summaryOf(row),
    planName: row.plan_name,
    createdAt: iso(row.created_at) as string,
    closedAt: iso(row.closed_at),
    hostnames: domains.map((d) => ({ ...d, url: workspaceOrigin(d.hostname) })),
    billing: {
      pastDueSince: iso(runtime?.pastDueSince),
      graceDays: row.grace_days,
      graceUntil: iso(runtime?.graceUntil),
      locked: stage === 'shut',
      billingUserId: runtime?.billingUserId ?? null,
    },
    features: runtime?.features ?? [],
    limits: runtime?.limits ?? {},
    members: members.map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
      joinedAt: m.joinedAt.toISOString(),
    })),
    config: published
      ? {
          version: published.version,
          pins: published.pins.map((p) => ({
            templateId: p.templateId,
            key: keyOf.get(p.templateId) ?? '',
            version: p.version,
          })),
        }
      : null,
  };
});

export const tenantsCreate = impl.tenants.create.handler(async ({ input, errors }) => {
  const name = input.name.trim();
  const subdomain = input.subdomain.trim().toLowerCase();
  const email = input.ownerEmail.trim().toLowerCase();
  const planKey = input.planKey.trim();
  const issues: Issue[] = [];
  if (name === '') issues.push({ path: 'name', code: 'required' });
  if (!SUBDOMAIN.test(subdomain)) issues.push({ path: 'subdomain', code: 'invalid_subdomain' });
  else if (RESERVED.has(subdomain)) issues.push({ path: 'subdomain', code: 'reserved_subdomain' });
  if (!EMAIL.test(email)) issues.push({ path: 'ownerEmail', code: 'invalid_email' });
  if (planKey === '') issues.push({ path: 'planKey', code: 'required' });
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

  // Checked before the owner user is made, so that a refusal leaves nothing behind.
  const db = authDb('admin');
  const [plan] = await db.query('select 1 from platform.plans where key = $1', [planKey]);
  if (!plan) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'planKey', code: 'unknown_plan' }] } });
  }
  const [taken] = await db.query(
    `select 1 from platform.tenants where subdomain = $1
      union all
     select 1 from platform.signups where subdomain = $1 and status in ('paid', 'provisioned')`,
    [subdomain],
  );
  if (taken) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'subdomain', code: 'subdomain_taken' }] } });
  }

  // `provision` refuses a signup without a user, so the owner is found or made first.
  const userId = await findOrCreateUser(email);
  let signupId: string;
  try {
    const signup = await platformApi('admin').signup_create_staff({
      id: newId(),
      email,
      userId,
      companyName: name,
      subdomain,
      planKey,
      seats: 1,
    });
    signupId = signup.id;
  } catch (error) {
    if (error instanceof PlatformApiError) {
      const path = error.code === 'UNKNOWN_PLAN' ? 'planKey' : 'subdomain';
      throw errors.VALIDATION({
        data: { issues: [{ path, code: error.code.toLowerCase() }] },
      });
    }
    throw error;
  }
  const provisioned = await provision(signupId);
  const [row] = await db.query<TenantRow>(
    `select id::text as id, name, subdomain, status, plan_key from platform.tenants
      where id = $1::uuid`,
    [provisioned.tenantId],
  );
  if (!row) throw new ProvisionError('signup_not_found');
  return summaryOf(row);
});

export const tenantsClose = impl.tenants.close.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const row = await authDb('admin').transaction(async (tx) => {
    const [found] = await tx.query<TenantRow>(
      `update platform.tenants
          set status = 'closed', closed_at = coalesce(closed_at, now())
        where id = $1::uuid
      returning id::text as id, name, subdomain, status, plan_key`,
      [input.tenantId],
    );
    if (!found) return null;
    await context.audit.record(tx, { target: `tenant:${input.tenantId}` });
    return found;
  });
  if (!row) throw errors.NOT_FOUND();
  return summaryOf(row);
});
