// What the tests of the websites (track TWS1) make: a site with versions, decisions and names, and
// the state of its tenant. Names go through the functions of migration 4500, rows of the tenant's
// database are written as `erp_client` (so the triggers of the yes agree) unless a case plants one
// the triggers refuse: then as `erp_migrator`, whom they let through.
import { type DbRole, type JsonObject, platformApi, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

export const SHA = 'a'.repeat(64);
export const OTHER_SHA = 'b'.repeat(64);

type Params = readonly unknown[];
type Row = Record<string, unknown>;

export const platformSql = (text: string, params: Params = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Statements in one transaction in the tenant's database. */
export function tenantSql(
  t: Pick<TestTenant, 'tenantId' | 'target'>,
  role: DbRole,
  statements: readonly (readonly [string, Params])[],
): Promise<void> {
  return withConn(role, t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      for (const [text, params] of statements) await c.query(text, params);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

export interface MadeSite {
  siteId: string;
  versionId: string;
  approvalId: string;
}

type Statement = readonly [string, Params];

export const siteStatement = (tenantId: string, siteId: string): Statement => [
  `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
  [tenantId, siteId],
];
export const versionStatement = (
  tenantId: string,
  siteId: string,
  versionId: string,
  number = 1,
  sha256 = SHA,
): Statement => [
  `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
   values ($1::uuid, $2::uuid, $3::uuid, $4, 'person', $5::jsonb, $6)`,
  [tenantId, versionId, siteId, number, JSON.stringify({ format: 1 } satisfies JsonObject), sha256],
];
/** A decision; `ago` (an interval) counts only for the migrator: the trigger sets `at` itself. */
export const decisionStatement = (
  tenantId: string,
  siteId: string,
  versionId: string,
  approvalId: string,
  decision: 'yes' | 'feedback' | 'withdrawn' = 'yes',
  over: { sha256?: string; ago?: string } = {},
): Statement => [
  `insert into tenant.site_approvals
     (tenant_id, id, site_id, version_id, decision, purpose, sha256, feedback, user_id, at)
   values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9::uuid, now() - $10::interval)`,
  [
    tenantId,
    approvalId,
    siteId,
    versionId,
    decision,
    decision === 'yes' ? 'go_live' : null,
    decision === 'yes' ? (over.sha256 ?? SHA) : null,
    decision === 'feedback' ? 'The phone number is wrong' : null,
    newId(),
    over.ago ?? '0 seconds',
  ],
];
export const liveStatement = (tenantId: string, siteId: string, approvalId: string): Statement => [
  `update tenant.sites set live_approval_id = $3::uuid, status = 'live'
    where tenant_id = $1::uuid and id = $2::uuid`,
  [tenantId, siteId, approvalId],
];

/** A site with one version a person said yes to; live unless `status` is `new`. */
export async function makeSite(
  t: Pick<TestTenant, 'tenantId' | 'target'>,
  opts: { siteId?: string; status?: 'new' | 'live' } = {},
): Promise<MadeSite> {
  const made = { siteId: opts.siteId ?? newId(), versionId: newId(), approvalId: newId() };
  await tenantSql(t, 'client', [
    siteStatement(t.tenantId, made.siteId),
    versionStatement(t.tenantId, made.siteId, made.versionId),
    decisionStatement(t.tenantId, made.siteId, made.versionId, made.approvalId),
    ...(opts.status === 'new' ? [] : [liveStatement(t.tenantId, made.siteId, made.approvalId)]),
  ]);
  return made;
}

/**
 * The site's status: `live` as the company sets it, after staff ended a stop; every other as staff
 * set it.
 */
export async function setStatus(
  t: Pick<TestTenant, 'tenantId' | 'target'>,
  siteId: string,
  status: 'new' | 'live' | 'paused' | 'stopped',
): Promise<void> {
  const set = (role: DbRole, to: string, where = '') =>
    tenantSql(t, role, [
      [
        `update tenant.sites
            set status = $3, stopped_code = case when $3 = 'stopped' then 'fake_bank' end
          where tenant_id = $1::uuid and id = $2::uuid ${where}`,
        [t.tenantId, siteId, to],
      ],
    ]);
  if (status !== 'live') return set('admin', status);
  await set('admin', 'paused', `and status = 'stopped'`);
  await set('client', 'live');
}

const names: { tenantId: string; hostname: string }[] = [];

/** Gives the site a name: the free address is active at once, an own domain unless `pending`. */
export async function nameSite(
  tenantId: string,
  siteId: string,
  hostname: string,
  kind: 'subdomain' | 'custom' = 'subdomain',
  status: 'active' | 'pending' = 'active',
): Promise<string> {
  await platformApi().site_domain_request(tenantId, siteId, hostname, kind);
  names.push({ tenantId, hostname });
  if (kind === 'custom' && status === 'active') {
    await platformApi().site_domain_activate(tenantId, hostname);
  }
  return hostname;
}

/** Removes every name `nameSite` gave; register it with `afterAll`. */
export async function removeSiteNames(): Promise<void> {
  const mine = names.splice(0);
  await platformSql(
    'delete from platform.site_domains where hostname = any($1::text[]) and tenant_id = any($2::uuid[])',
    [mine.map((n) => n.hostname), mine.map((n) => n.tenantId)],
  );
}

/** Turns features of one tenant on or off by its overrides. */
export async function setFeatures(
  tenantId: string,
  features: Record<string, boolean>,
): Promise<void> {
  for (const key of Object.keys(features)) {
    await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
      key,
    ]);
  }
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, JSON.stringify(features)],
  );
}

/** An overdue payment since so many days (15: `restricted`, 31: `shut`); null: none. */
export async function setOverdue(tenantId: string, days: number | null): Promise<void> {
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, now() - $2::int * '1 day'::interval, now())
     on conflict (tenant_id) do update
       set past_due_since = excluded.past_due_since, updated_at = now()`,
    [tenantId, days],
  );
}

export const setTenantStatus = (tenantId: string, status: 'active' | 'closed'): Promise<Row[]> =>
  platformSql(
    `update platform.tenants
        set status = $2, closed_at = case when $2 = 'closed' then now() end
      where id = $1::uuid`,
    [tenantId, status],
  );

const chosen = new Set<string>();
const choicePreset = (tenantId: string): string => `u${tenantId.replaceAll('-', '')}`;

/**
 * What staff chose for the websites of this company when it does not pay (`sites.unpaid.website`), in
 * a named preset of its own; undefined takes the choice and the preset away. The value is stored as
 * it is, also one that is no choice.
 */
export const chooseUnpaid = (tenantId: string, value: unknown): Promise<void> =>
  chooseForPlan(tenantId, 'unpaid.website', value);

/** The same for any setting of the websites that staff can choose. */
export async function chooseForPlan(tenantId: string, key: string, value: unknown): Promise<void> {
  const preset = choicePreset(tenantId);
  chosen.add(preset);
  if (value === undefined) {
    await platformSql('delete from platform.module_setting_presets where preset = $1', [preset]);
  } else {
    await platformSql(
      `insert into platform.module_setting_presets (preset, module, key, value)
       values ($1, 'sites', $3, $2::jsonb)
       on conflict (preset, module, key) do update set value = excluded.value`,
      [preset, JSON.stringify(value), key],
    );
  }
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)
     on conflict (tenant_id) do update set setting_preset = excluded.setting_preset`,
    [tenantId, value === undefined ? null : preset],
  );
}

/** Removes the presets of `chooseUnpaid`, by their names; register it with `afterAll`. */
export async function removeUnpaidChoices(): Promise<void> {
  const mine = [...chosen];
  chosen.clear();
  await platformSql(
    'update platform.tenant_overrides set setting_preset = null where setting_preset = any($1::text[])',
    [mine],
  );
  await platformSql('delete from platform.module_setting_presets where preset = any($1::text[])', [
    mine,
  ]);
}
