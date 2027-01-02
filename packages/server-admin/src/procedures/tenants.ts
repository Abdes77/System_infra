// `tenants.*` (docs/ARCHITECTURE.md sections 12 and 13): the staff view of every tenant. `list`,
// `get` and `plans` read the platform tables on the admin role; `get` adds the members (through the
// sign-in functions of `@erp/server/auth`, never the `auth` tables) and the pinned template
// versions of the published configuration, as the tenant last reported them
// (`../config/reported.ts`; null for a tenant that never did): no tenant database is opened.
// `create` is a paid signup made by staff: it finds or creates the owner user, makes the signup with
// `signup_create_staff` (`erp_admin` only, status `paid` at once) and stores its region; the staff task
// `tenants.provision` (`../staff-tasks/kinds/provision.ts`) then makes the workspace as for a paid signup.
// `close` ends a tenant; `reopen` (./reopen.ts) opens it again.
import {
  authDb,
  CONTROL_PLANE_REGION,
  isReservedSubdomain,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { ClosingRefused, isPlatformSubdomain, ProvisionError, regionsOffered } from '@erp/server';
import { findOrCreateUser, listTenantMembers } from '@erp/server/auth';
import { chargingSubscriptions, endOf } from '../auth/subscription-end.ts';
import { neverPaid } from '../auth/tenant-data.ts';
import { reportedConfig } from '../config/index.ts';
import type { HealthReasonCode } from '../fleet/rules.ts';
import { endSubscriptions, undoEnds } from '../lifecycle/closing.ts';
import {
  answerOfStaffTask,
  endOverdueTasks,
  needBackground,
  repeatedStaffTask,
  startStaffTask,
} from '../staff-tasks/index.ts';
import { databasesForNew, dropSignup } from '../staff-tasks/kinds/provision.ts';
import { lockTenant } from '../tenant-lock.ts';
import { impl } from './base.ts';
import { effectiveDays } from './overrides.ts';
import { conflict } from './plans.ts';
import { removalBegun } from './reopen.ts';
import { workspaceOrigin } from './support.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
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

type ListSort = 'created_desc' | 'name_asc';
type ListRow = TenantRow & {
  region: string;
  database_id: string;
  created_at: Date;
  created_text: string;
  name_key: string;
  last_active_day: string | null;
  health_state: 'ok' | 'watch' | 'bad' | null;
  health_reasons: HealthReasonRow[] | string | null;
};
type HealthReasonRow = { code: HealthReasonCode; metric?: string; value?: number; limit?: number };

/** Codes and numbers only: the fields of a reason, nothing else of the stored JSON. */
function healthOf(row: ListRow) {
  if (row.health_state === null) return null;
  const stored = row.health_reasons ?? [];
  const reasons = typeof stored === 'string' ? (JSON.parse(stored) as HealthReasonRow[]) : stored;
  return {
    state: row.health_state,
    reasons: reasons.map((r) => ({
      code: r.code,
      ...(typeof r.metric === 'string' ? { metric: r.metric } : {}),
      ...(typeof r.value === 'number' ? { value: r.value } : {}),
      ...(typeof r.limit === 'number' ? { limit: r.limit } : {}),
    })),
  };
}

/** `created_at::text` as PostgreSQL renders it (ISO date style), microseconds and offset kept. */
const PG_TIME =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?[+-]\d{2}(:\d{2}(:\d{2})?)?$/;

function validPgTime(text: string): boolean {
  const m = PG_TIME.exec(text);
  if (!m) return false;
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number) as number[];
  const day = new Date(Date.UTC(y as number, (mo as number) - 1, d as number));
  return (
    day.getUTCFullYear() === y &&
    day.getUTCMonth() === (mo as number) - 1 &&
    day.getUTCDate() === d &&
    (h as number) < 24 &&
    (mi as number) < 60 &&
    (sec as number) < 60
  );
}

/** The list cursor: base64url of `<sort>|<key>|<id>` (the key may itself hold `|`). */
const encodeListCursor = (sort: ListSort, key: string, id: string): string =>
  Buffer.from(`${sort}|${key}|${id}`, 'utf8').toString('base64url');

function decodeListCursor(cursor: string): { sort: ListSort; key: string; id: string } | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const buffer = Buffer.from(cursor, 'base64url');
  // Not base64url when the text does not come back the same (unpadded, no stray bits).
  if (buffer.toString('base64url') !== cursor) return null;
  const text = buffer.toString('utf8');
  const first = text.indexOf('|');
  const last = text.lastIndexOf('|');
  if (first < 0 || last === first) return null;
  const sort = text.slice(0, first);
  const key = text.slice(first + 1, last);
  const id = text.slice(last + 1);
  if (!UUID.test(id)) return null;
  if (sort === 'created_desc') return validPgTime(key) ? { sort, key, id } : null;
  // A NUL byte is no PostgreSQL text value: the query would fail as a 500.
  if (sort === 'name_asc') return key.includes('\0') ? null : { sort, key, id };
  return null;
}

export const tenantsList = impl.tenants.list.handler(async ({ input, errors }) => {
  const sort: ListSort = input.sort ?? 'created_desc';
  const cursor = input.cursor === undefined ? null : decodeListCursor(input.cursor);
  if (input.cursor !== undefined && (!cursor || cursor.sort !== sort)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
  }

  const where: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  if (input.status) where.push(`t.status = ${param(input.status)}`);
  if (input.planKey !== undefined) where.push(`t.plan_key = ${param(input.planKey)}`);
  if (input.region !== undefined) where.push(`t.region = ${param(input.region)}`);
  if (input.databaseId !== undefined) where.push(`t.database_id = ${param(input.databaseId)}`);
  // Only an active tenant's snapshot counts: the filter narrows the rows `tenants.read` shows and
  // never adds one (index `tenant_health_state_idx` on `(state, tenant_id)`).
  if (input.health !== undefined) {
    where.push(
      `(t.status = 'active' and exists (select 1 from platform.tenant_health h
                                         where h.tenant_id = t.id and h.state = ${param(input.health)}))`,
    );
  }
  const search = input.search?.trim() ?? '';
  if (search !== '') {
    const p = param(likePattern(search));
    const byId = UUID.test(search) ? ` or t.id = ${param(search)}::uuid` : '';
    where.push(
      `(t.name ilike ${p} or t.subdomain ilike ${p}
        or exists (select 1 from platform.tenant_domains d
                    where d.tenant_id = t.id and d.hostname ilike ${p})${byId})`,
    );
  }
  const db = authDb('admin');
  const filtered = where.length > 0 ? `where ${where.join(' and ')}` : '';
  const [count] = await db.query<{ n: number }>(
    `select count(*)::int as n from platform.tenants t ${filtered}`,
    params,
  );

  if (cursor) {
    where.push(
      sort === 'created_desc'
        ? `(t.created_at, t.id) < (${param(cursor.key)}::timestamptz, ${param(cursor.id)}::uuid)`
        : `(lower(t.name), t.id) > (${param(cursor.key)}, ${param(cursor.id)}::uuid)`,
    );
  }
  // Fixed fragments; each order is served by its index (`tenants_created_idx`, `tenants_name_idx`).
  const innerOrder =
    sort === 'created_desc' ? 't.created_at desc, t.id desc' : 'lower(t.name), t.id';
  const outerOrder = sort === 'created_desc' ? 'p.created_at desc, p.id desc' : 'p.name_key, p.id';
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = cursor ? 0 : (input.offset ?? 0);
  // The page is cut first (on the index of its order); the last active day is then looked up on
  // the primary key of `usage_daily` for the rows of the page only.
  const rows = await db.query<ListRow>(
    `select p.id::text as id, p.name, p.subdomain, p.status, p.plan_key, p.region, p.database_id,
            p.created_at, p.created_at::text as created_text, p.name_key,
            (select to_char(max(u.day), 'YYYY-MM-DD') from platform.usage_daily u
              where u.tenant_id = p.id and u.metric = 'api_calls') as last_active_day,
            h.state as health_state, h.reasons as health_reasons
       from (select t.id, t.name, t.subdomain, t.status, t.plan_key, t.region, t.database_id,
                    t.created_at, lower(t.name) as name_key
               from platform.tenants t
               ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
              order by ${innerOrder}
              limit ${limit + 1} offset ${offset}) p
       left join platform.tenant_health h on h.tenant_id = p.id
      order by ${outerOrder}`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeListCursor(sort, sort === 'created_desc' ? last.created_text : last.name_key, last.id)
      : null;
  return {
    tenants: page.map((row) => ({
      ...summaryOf(row),
      createdAt: iso(row.created_at) as string,
      region: row.region,
      databaseId: row.database_id,
      ...(row.last_active_day ? { lastActiveDay: row.last_active_day } : {}),
      health: healthOf(row),
    })),
    total: count?.n ?? 0,
    nextCursor,
  };
});

export const tenantsPlans = impl.tenants.plans.handler(async () => {
  const rows = await authDb('admin').query<{ key: string; name: string; status: string }>(
    'select key, name, status from platform.plans order by key',
  );
  return {
    plans: rows.map((r) => ({
      key: r.key,
      name: r.name,
      ...(r.status === 'active' ? {} : { retired: true as const }),
    })),
  };
});

export const tenantsGet = impl.tenants.get.handler(async ({ input, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const id = input.tenantId;
  const db = authDb('admin');
  const [row] = await db.query<
    TenantRow & {
      plan_name: string;
      created_at: Date;
      closed_at: Date | null;
      had_trial: boolean;
      grace_days: number | null;
      shut_days: number | null;
    }
  >(
    `select t.id::text as id, t.name, t.subdomain, t.status, t.plan_key, p.name as plan_name,
            t.created_at, t.closed_at, o.grace_days, o.shut_days,
            exists (select 1 from platform.tenant_billing b
                     where b.tenant_id = t.id and b.trial_ends_at is not null) as had_trial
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
  const { stage, policyKey } = await platformApi('admin').billing_state(id);
  const { graceDays } = await effectiveDays(policyKey, {
    graceDays: row.grace_days,
    shutDays: row.shut_days,
  });
  const end = await endOf({ id, status: row.status });
  const members = await listTenantMembers(id);
  const published = await reportedConfig(db, id);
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
    reopen:
      row.status === 'closed'
        ? {
            needsUntil: row.had_trial && (await neverPaid(db, id)),
            deletionStarted: await removalBegun(db, id),
          }
        : null,
    hostnames: domains.map((d) => ({ ...d, url: workspaceOrigin(d.hostname) })),
    billing: {
      pastDueSince: iso(runtime?.pastDueSince),
      graceDays,
      graceUntil: iso(runtime?.graceUntil),
      locked: stage === 'shut',
      billingUserId: runtime?.billingUserId ?? null,
      ...end,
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

export const tenantsCreate = impl.tenants.create.handler(async ({ input, context, errors }) => {
  const name = input.name.trim();
  const subdomain = input.subdomain.trim().toLowerCase();
  const email = input.ownerEmail.trim().toLowerCase();
  const planKey = input.planKey.trim();
  const issues: Issue[] = [];
  if (name === '') issues.push({ path: 'name', code: 'required' });
  if (!SUBDOMAIN.test(subdomain)) issues.push({ path: 'subdomain', code: 'invalid_subdomain' });
  // In test hosting the platform's own hosts are one label under TENANT_DOMAIN: reserved too.
  else if (isReservedSubdomain(subdomain) || isPlatformSubdomain(subdomain))
    issues.push({ path: 'subdomain', code: 'reserved_subdomain' });
  if (!EMAIL.test(email)) issues.push({ path: 'ownerEmail', code: 'invalid_email' });
  if (planKey === '') issues.push({ path: 'planKey', code: 'required' });
  const region = input.region?.trim().toLowerCase() ?? CONTROL_PLANE_REGION;
  const asks = (signupId: string | null) => ({
    name: 'tenants.provision',
    tenantId: null,
    input: { signupId },
    asked: { name, subdomain, email, planKey, region },
  });
  // A repeated call waits for the workspace the first one began; by now that one's signup has the name.
  if (context.staffTask !== undefined) {
    return madeTenant(await repeatedStaffTask(context, context.staffTask, asks(null)));
  }
  const platform = platformApi('admin');
  if (input.region !== undefined && !(await regionsOffered(platform)).includes(region)) {
    issues.push({ path: 'region', code: 'region_closed' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

  // Checked before the owner user is made, so that a refusal leaves nothing behind.
  const db = authDb('admin');
  const [plan] = await db.query<{ status: string }>(
    'select status from platform.plans where key = $1',
    [planKey],
  );
  if (plan?.status !== 'active') {
    const code = plan ? 'plan_retired' : 'unknown_plan';
    throw errors.VALIDATION({ data: { issues: [{ path: 'planKey', code }] } });
  }
  const isTaken = async (): Promise<boolean> => {
    const rows = await db.query(
      `select 1 from platform.tenants where subdomain = $1
        union all
       select 1 from platform.signups where subdomain = $1 and status in ('paid', 'provisioned')
        union all
       -- A deleted workspace's, until staff give it free (platform.subdomain_held, migration 6011).
       select 1 from platform.deletion_certificates where subdomain = $1 and name_freed_at is null`,
      [subdomain],
    );
    return rows.length > 0;
  };
  if (await isTaken()) {
    // Maybe by an earlier request whose task nobody ran in its time: that ends here and gives the name back.
    await endOverdueTasks();
    if (await isTaken()) {
      throw errors.VALIDATION({
        data: { issues: [{ path: 'subdomain', code: 'subdomain_taken' }] },
      });
    }
  }
  await needBackground(await databasesForNew(region));

  // `provision` refuses a signup without a user, so the owner is found or made first.
  const userId = await findOrCreateUser(email);
  let signupId: string;
  try {
    const signup = await platform.signup_create_staff({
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
  // The signup this call made is `paid` already: left behind without a tenant it would hold the
  // name. Nobody else knows its id, so it is never one a customer paid for. Once there is a task, whatever
  // ends that without a workspace takes the signup away.
  if (region !== CONTROL_PLANE_REGION) {
    try {
      await platform.signup_set_region(signupId, region);
    } catch (error) {
      await dropSignup(db, signupId);
      if (error instanceof PlatformApiError && error.code === 'REGION_CLOSED') {
        throw errors.VALIDATION({ data: { issues: [{ path: 'region', code: 'region_closed' }] } });
      }
      throw error;
    }
  }
  const task = await startStaffTask(context, asks(signupId)).catch(async (error: unknown) => {
    await dropSignup(db, signupId);
    throw error;
  });
  return madeTenant(await answerOfStaffTask(context, asks(signupId), task));
});

/** What `tenants.create` answers of the workspace its task made. */
async function madeTenant({ tenantId }: { tenantId: string }) {
  const [row] = await authDb('admin').query<TenantRow>(
    `select id::text as id, name, subdomain, status, plan_key from platform.tenants
      where id = $1::uuid`,
    [tenantId],
  );
  if (!row) throw new ProvisionError('signup_not_found');
  return summaryOf(row);
}

/** How often a closing starts again because a subscription came, or went on, meanwhile. */
const CLOSE_ROUNDS = 3;

/**
 * Stripe first (../lifecycle/closing.ts): the subscriptions are set to end with their paid period, and only
 * then the workspace is closed, in one transaction that looks once more whether one goes on. So a closed
 * workspace is never one that is still charged; when Stripe does not do it the closing is refused
 * (`CONFLICT` `stripe_no_answer`, `stripe_refused`, `stripe_not_found`, `subscription_changed`) and what was set is taken back.
 */
export const tenantsClose = impl.tenants.close.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const tenantId = input.tenantId.toLowerCase();
  const admin = authDb('admin');
  const [known] = await admin.query('select 1 from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  if (!known) throw errors.NOT_FOUND();
  const by = context.staff.staffId;
  for (let round = 0; round < CLOSE_ROUNDS; round += 1) {
    let ended: Awaited<ReturnType<typeof endSubscriptions>>;
    try {
      ended = await endSubscriptions(tenantId, by);
    } catch (error) {
      if (!(error instanceof ClosingRefused)) throw error;
      await undoEnds(tenantId, by);
      conflict(errors, error.reason, error.subscriptionId ? [error.subscriptionId] : []);
    }
    const row = await admin.transaction(async (tx) => {
      // The tenant's row before everything that names it (tenant-lock.ts).
      if (!(await lockTenant(tx, tenantId))) return null;
      const charging = await chargingSubscriptions(tx, tenantId);
      if (charging.some((id) => !ended.left.includes(id))) return 'changed' as const;
      // A payment page made since could still be paid.
      const [page] = await tx.query<{ id: string | null }>(
        'select checkout_session_id as id from platform.tenant_billing where tenant_id = $1::uuid',
        [tenantId],
      );
      if ((page?.id ?? null) !== ended.page) return 'changed' as const;
      const [found] = await tx.query<TenantRow>(
        `update platform.tenants
            set status = 'closed',
                -- "closed since" (T11FS06): kept while already closed, else now.
                closed_at = case when status = 'closed' then coalesce(closed_at, now()) else now() end
          where id = $1::uuid
        returning id::text as id, name, subdomain, status, plan_key`,
        [tenantId],
      );
      await context.audit.record(tx, {
        target: `tenant:${tenantId}`,
        ...(ended.ending.length + ended.left.length > 0
          ? {
              detail: {
                subscriptionsEnding: ended.ending.map((one) => one.subscriptionId),
                subscriptionsLeft: ended.left,
              },
            }
          : {}),
      });
      return found ?? null;
    });
    if (!row) throw errors.NOT_FOUND();
    if (row !== 'changed') return summaryOf(row);
  }
  await undoEnds(tenantId, by);
  conflict(errors, 'subscription_changed');
});
