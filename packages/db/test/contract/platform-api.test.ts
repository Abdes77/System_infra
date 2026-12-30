// Frozen contract test: docs/contracts/tenancy.md §3 (R30). Every function of schema platform_api
// through platformApi(): its result, each error the contract names, idempotency where promised.
// Privilege cases run raw SQL as the role in question; fixtures are inserted as erp_migrator.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  Branding,
  DbRole,
  PlatformErrorCode,
  Signup,
  SignupInput,
  TemplateVersion,
  TestTenant,
  UsageItem,
} from '../../src/contract.ts';
import { PlatformApiError, platformApi, RESERVED_SUBDOMAINS } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { DENIED } from './support.ts';

const words = (s: string): string[] => s.trim().split(/\s+/);
const FUNCTIONS =
  words(`resolve_host tenant_runtime template_version latest_template layer_versions latest_layer
  signup_create signup_create_staff signup_get signup_mark_paid provision_tenant
  billing_set_past_due revenue_put handoff_create handoff_redeem branding_set usage_add usage_now funnel_track
  sweep_tenants job_cursor_get job_cursor_set billing_stage billing_state tenant_set_plan
  plans_public billing_advance billing_notices_claim billing_notice_sent trial_offer_resolve
  signup_set_offer signup_mark_trial billing_subscription_attach meter_open meter_due
  meter_subscribed meter_item_noted meter_claim meter_reported
  experiments_open experiment_unit_note experiment_index_put experiment_off`).sort();
const TABLES = words(`databases tenants tenant_domains features plans plan_features
  tenant_overrides tenant_billing signups funnel_events handoffs usage_daily templates
  template_versions staff_audit job_cursors billing_policy trial_offers trial_uses
  billing_notices meter_reports`);
// The platform rows of one tenant, `table:key` (key tenant_id when not given).
const OWN = words(`tenants:id tenant_domains tenant_billing tenant_overrides signups
  funnel_events handoffs usage_daily trial_uses billing_notices meter_reports`);
const CATALOG = `
  select p.proname::text as name, p.prosecdef as definer, pg_get_userbyid(p.proowner)::text as owner,
         replace(replace(array_to_string(p.proconfig, ';'), ' ', ''), '"', '') as config,
         (select string_agg(distinct a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner) as grantees
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'platform_api' order by 1`;
// $1 feature keys, $2 plan, $3 price, $4 limits, $5 plan features, $6, $7 template ids, $8 versions.
const SETUP = `
  with f as (insert into platform.features (key, description)
              select k, 'contract test' from jsonb_array_elements_text($1::jsonb) k),
       p as (insert into platform.plans (key, name, stripe_price_id, limits)
              values ($2, 'Contract', $3, $4::jsonb)),
       pf as (insert into platform.plan_features (plan_key, feature_key)
              select $2, k from jsonb_array_elements_text($5::jsonb) k),
       t as (insert into platform.templates (id, key, name)
              values ($6::uuid, $2, 'Contract'), ($7::uuid, $2 || '_drafts', 'Drafts'))
  insert into platform.template_versions
         (template_id, version, status, doc, published_at, published_by)
  select (v->>'id')::uuid, (v->>'v')::int, v->>'s', v->'doc',
         case when v->>'s' = 'published' then now() end, null
    from jsonb_array_elements($8::jsonb) v`;
const INSERT_SIGNUP = `insert into platform.signups
  (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
  values ($1::uuid, 'raw@example.test', $2::uuid, 'Raw Co', $3, $4, 1, 'paid', now())`;
const INSERT_HANDOFF = `insert into platform.handoffs
  (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
  values ($1::uuid, $2, $3, $4::uuid, $5::uuid, $6::uuid, now() + $7::interval, $8::timestamptz)`;

const RUN = Math.random().toString(36).slice(2, 10);
const PLAN = `contract_${RUN}`;
const F = (k: string): string => `${PLAN}_${k}`;
const LIMITS = { seats: 5, records: 1000 };
const DOC = { v1: { pages: ['one'] }, v2: { pages: ['two'] }, v3: { pages: ['draft'] } };
const DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
const DAY = '2026-01-02';
let seq = 0;
const sub = (): string => `c${RUN}-${++seq}`;
const ago = (days: number): Date => new Date(Date.now() - days * 86_400_000);
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const json = (v: unknown): string => JSON.stringify(v);
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with; otherwise 'resolved' or what it threw. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
  );
const sqlState = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown }) => String(e.code),
  );
/** Every platform row of one tenant, as JSON text per table. */
const snapshot = async (tenantId: string): Promise<Record<string, unknown>> => {
  const parts = OWN.map((t) => t.split(':')).map(
    ([table, key = 'tenant_id']) => `
    select '${table}' as t, coalesce(jsonb_agg(x order by x::text), '[]')::text as rows
      from platform.${table} x where x.${key} = $1::uuid`,
  );
  const rows = await sql(parts.join(' union all '), [tenantId]);
  return Object.fromEntries(rows.map((r) => [r.t, r.rows]));
};

const input = (over: Partial<SignupInput> = {}): SignupInput => ({
  id: uuid(),
  email: `owner-${RUN}@example.test`,
  userId: uuid(),
  companyName: `Contract ${RUN}`,
  subdomain: sub(),
  planKey: PLAN,
  seats: 3,
  ...over,
});
const paid = async (over: Partial<SignupInput> = {}): Promise<Signup> =>
  pa().signup_mark_paid((await pa().signup_create(input(over))).id);
type Provisioned = { signup: Signup; tenantId: string; owner: string; host: string };
async function provisioned(): Promise<Provisioned> {
  const signup = await paid();
  const [tenantId, owner, host] = [uuid(), uuid(), `${signup.subdomain}.${DOMAIN}`];
  await pa().provision_tenant(signup.id, tenantId, owner, host);
  return { signup, tenantId, owner, host };
}
const fx = {} as Record<'tenant' | 'closed', TestTenant> &
  Record<'a' | 'b', Provisioned> & { paid: Signup; template: string; drafts: string };

describe('platform_api (§3, R30)', () => {
  beforeAll(async () => {
    [fx.template, fx.drafts] = [uuid(), uuid()];
    const versions = [
      { id: fx.template, v: 1, s: 'published', doc: DOC.v1 },
      { id: fx.template, v: 2, s: 'published', doc: DOC.v2 },
      { id: fx.template, v: 3, s: 'draft', doc: DOC.v3 },
      { id: fx.drafts, v: 1, s: 'draft', doc: DOC.v3 },
    ];
    const keys = [[F('a'), F('b'), F('c')], LIMITS, [F('b'), F('a')]].map(json);
    await sql(SETUP, [
      keys[0],
      PLAN,
      `price_${RUN}`,
      keys[1],
      keys[2],
      fx.template,
      fx.drafts,
      json(versions),
    ]);
    fx.tenant = await createTestTenant({ planKey: PLAN });
    fx.closed = await createTestTenant({ planKey: PLAN, status: 'closed' });
    const pending = `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
      values ($1, $2::uuid, 'custom', 'pending', now())`;
    await sql(pending, [`soon-${fx.tenant.subdomain}.example.test`, fx.tenant.tenantId]);
    fx.paid = await paid();
    fx.a = await provisioned();
    fx.b = await provisioned();
  });

  describe('the functions and their grants (§3, §1.2)', () => {
    it('each exists once, SECURITY DEFINER, owned by erp_migrator, search_path fixed', async () => {
      const rows = (await sql(CATALOG)).filter((r) => FUNCTIONS.includes(String(r.name)));
      const grantees = (n: string) =>
        n === 'signup_create_staff' || n === 'branding_set' ? 'erp_admin' : 'erp_admin,erp_client';
      // pg_temp last (migration 0121, T01AS23): a temporary type of the caller shadows nothing.
      const config = 'search_path=pg_catalog,platform,pg_temp';
      const want = (name: string) => ({ name, definer: true, owner: 'erp_migrator', config });
      expect(rows).toEqual(FUNCTIONS.map((name) => ({ ...want(name), grantees: grantees(name) })));
    });

    it('signup_create_staff: erp_client gets 42501, erp_admin a paid signup', async () => {
      const call = `select status, user_id from platform_api.signup_create_staff(
        $1::uuid, $2, $3::uuid, $4, $5, $6, $7::int)`;
      const args = (i: SignupInput) => Object.values(i);
      expect(await sqlState(sql(call, args(input()), 'client'))).toBe(DENIED);
      const rows = await sql(call, args(input({ userId: null })), 'admin');
      expect(rows).toEqual([{ status: 'paid', user_id: null }]);
    });

    it('erp_client gets 42501 on every table of platform', async () => {
      const list = `select tablename::text as t from pg_tables where schemaname = 'platform'`;
      const tables = [...new Set([...TABLES, ...(await sql(list)).map((r) => String(r.t))])];
      const codes = await withConn('client', 'platform', async (c) => {
        const out: Record<string, string> = {};
        for (const t of tables) out[t] = await sqlState(c.query(`select 1 from platform."${t}"`));
        return out;
      });
      expect(codes).toEqual(Object.fromEntries(tables.map((t) => [t, DENIED])));
    });
  });

  describe('resolve_host (§3)', () => {
    const HOSTS: [string, () => string, 'active' | 'closed' | null][] = [
      ['an active hostname', () => fx.tenant.host, 'active'],
      ['the active hostname of a closed tenant', () => fx.closed.host, 'closed'],
      ['a pending hostname: no row', () => `soon-${fx.tenant.subdomain}.example.test`, null],
      ['an unknown hostname: no row', () => `nobody-${RUN}.${DOMAIN}`, null],
      ['the hostname in upper case: no row', () => fx.tenant.host.toUpperCase(), null],
    ];
    it.each(HOSTS)('%s', async (_case, host, status) => {
      expect((await pa().resolve_host(host()))?.status ?? null).toBe(status);
    });

    it('answers tenant id, status, database id, region, name and branding', async () => {
      const { tenantId, databaseId, host } = fx.tenant;
      const row = `select name, region, branding from platform.tenants where id = $1::uuid`;
      const [{ name, region, branding } = {}] = await sql(row, [tenantId]);
      const ref = { tenantId, status: 'active', databaseId, region, name, branding };
      expect(await pa().resolve_host(host)).toEqual(ref);
    });
  });

  describe('tenant_runtime (§3)', () => {
    type Override = { features?: Record<string, boolean>; limits?: object; graceDays?: number };
    const on = (features: Record<string, boolean>) => ({ features });
    // [case, tenant_overrides row or none (grace_until in days ago), past due since N days ago
    // or paid up, keys on, limits, locked]
    const RUNTIME: [
      string,
      (Override & { until?: number }) | null,
      number | null,
      string,
      object,
      boolean,
    ][] = [
      ['the plan alone, paid up', null, null, 'a b', LIMITS, false],
      [
        'overrides on and off, a limit laid over',
        { ...on({ c: true, a: false }), limits: { seats: 9 } },
        null,
        'b c',
        { ...LIMITS, seats: 9 },
        false,
      ],
      ['an override off for a key the plan lacks', on({ c: false }), null, 'a b', LIMITS, false],
      ['past due 3 days: within the default 14 days', null, 3, 'a b', LIMITS, false],
      ['past due 20 days: locked', null, 20, 'a b', LIMITS, true],
      ['past due 20 days, grace_days 30', { graceDays: 30 }, 20, 'a b', LIMITS, false],
      ['past due 3 days, grace_until passed', { until: 1 }, 3, 'a b', LIMITS, true],
      ['past due 20 days, grace_until ahead', { until: -5 }, 20, 'a b', LIMITS, false],
    ];
    it.each(RUNTIME)('%s', async (_case, over, pastDue, keys, limits, locked) => {
      const { tenantId, databaseId } = await createTestTenant({ planKey: PLAN });
      const [billingUserId, pastDueSince] = [uuid(), pastDue === null ? null : ago(pastDue)];
      const graceUntil = over?.until === undefined ? null : ago(over.until);
      const features = Object.entries(over?.features ?? {}).map(([k, v]) => [F(k), v]);
      const billing = `insert into platform.tenant_billing
        (tenant_id, billing_user_id, past_due_since, updated_at) values ($1, $2, $3, now())`;
      await sql(billing, [tenantId, billingUserId, pastDueSince]);
      const override = `insert into platform.tenant_overrides
        (tenant_id, features, limits, grace_days, grace_until) values ($1, $2, $3, $4, $5)`;
      const values = [json(Object.fromEntries(features)), json(over?.limits ?? {})];
      if (over) await sql(override, [tenantId, ...values, over.graceDays ?? 14, graceUntil]);
      const want = { status: 'active', databaseId, planKey: PLAN, features: words(keys).map(F) };
      const clock = { pastDueSince, graceUntil, billingUserId, locked };
      expect(await pa().tenant_runtime(tenantId)).toEqual({ ...want, limits, ...clock });
    });

    it('a closed tenant: status closed; an unknown tenant: no row', async () => {
      expect((await pa().tenant_runtime(fx.closed.tenantId))?.status).toBe('closed');
      expect(await pa().tenant_runtime(uuid())).toBeNull();
    });
  });

  describe('template_version and latest_template (§3)', () => {
    const TEMPLATES: [string, () => Promise<TemplateVersion | null>, number | null][] = [
      ['template_version: a published version', () => pa().template_version(fx.template, 1), 1],
      ['template_version: a draft: no row', () => pa().template_version(fx.template, 3), null],
      ['template_version: a missing version', () => pa().template_version(fx.template, 9), null],
      ['template_version: an unknown template', () => pa().template_version(uuid(), 1), null],
      ['latest_template: the highest published version', () => pa().latest_template(PLAN), 2],
      ['latest_template: drafts only: no row', () => pa().latest_template(`${PLAN}_drafts`), null],
      ['latest_template: an unknown key', () => pa().latest_template(`none_${RUN}`), null],
    ];
    it.each(TEMPLATES)('%s', async (_case, call, version) => {
      expect((await call())?.version ?? null).toBe(version);
    });

    it('answers template id, key, version, doc and published_at', async () => {
      const row = { templateId: fx.template, key: PLAN, publishedAt: expect.any(Date) };
      const v1 = await pa().template_version(fx.template, 1);
      expect(v1).toEqual({ ...row, version: 1, doc: DOC.v1 });
      expect(await pa().latest_template(PLAN)).toEqual({ ...row, version: 2, doc: DOC.v2 });
    });
  });

  describe('layer_versions and latest_layer (§3)', () => {
    const layer = (version: number, doc: object) => ({
      templateId: fx.template,
      key: PLAN,
      kind: 'base',
      version,
      doc,
      manifest: null,
      pack: null,
      publishedAt: expect.any(Date),
    });
    const pin = (version: number, templateId = fx.template) => ({ templateId, version });
    const raw = `select * from platform_api.layer_versions($1::text::jsonb)`;

    it('layer_versions: published versions only, whole rows, fixed errors, for both roles', async () => {
      const pins = [pin(2), pin(3), pin(1), pin(9), pin(1, fx.drafts), pin(1, uuid()), pin(2)];
      for (const role of ['client', 'admin'] as const) {
        expect(await pa(role).layer_versions(pins)).toEqual([layer(2, DOC.v2), layer(1, DOC.v1)]);
      }
      const [row = {}] = await sql(raw, [json([pin(1)])], 'client');
      expect(Object.keys(row).join(' ')).toBe(
        'template_id version kind key doc manifest pack published_at',
      );
      expect(await pa().layer_versions([])).toEqual([]);
      expect(await failure(pa().layer_versions(Array(41).fill(pin(1))))).toBe('TOO_MANY_PINS');
      expect(await failure(pa().layer_versions([pin(1.5)]))).toBe('INVALID_PINS');
      expect(await failure(pa().layer_versions([pin(1, 'no-uuid')]))).toBe('INVALID_PINS');
      expect(await sqlState(sql(raw, [null], 'client'))).toBe('P0001');
    });

    it('latest_layer: the highest published version, no row for drafts only or an unknown key', async () => {
      for (const role of ['client', 'admin'] as const) {
        expect(await pa(role).latest_layer(PLAN)).toEqual(layer(2, DOC.v2));
      }
      expect(await pa().latest_layer(`${PLAN}_drafts`)).toBeNull();
      expect(await pa().latest_layer(`none_${RUN}`)).toBeNull();
    });
  });

  // [case, the change to a valid input, the error]; the fixtures exist when a case runs.
  type SignupError = [string, () => Partial<SignupInput>, PlatformErrorCode];
  const SIGNUP_ERRORS: SignupError[] = [
    ['an upper-case subdomain', () => ({ subdomain: `Up${RUN}` }), 'INVALID_SUBDOMAIN'],
    ['a subdomain of two characters', () => ({ subdomain: 'ab' }), 'INVALID_SUBDOMAIN'],
    ['a subdomain of 41 characters', () => ({ subdomain: 'a'.repeat(41) }), 'INVALID_SUBDOMAIN'],
    ['a leading hyphen', () => ({ subdomain: `-${RUN}` }), 'INVALID_SUBDOMAIN'],
    ['a trailing hyphen', () => ({ subdomain: `${RUN}-` }), 'INVALID_SUBDOMAIN'],
    ['an underscore', () => ({ subdomain: `c_${RUN}` }), 'INVALID_SUBDOMAIN'],
    ...RESERVED_SUBDOMAINS.map(
      (s): SignupError => [`reserved ${s}`, () => ({ subdomain: s }), 'RESERVED_SUBDOMAIN'],
    ),
    ['the subdomain of a tenant', () => ({ subdomain: fx.tenant.subdomain }), 'SUBDOMAIN_TAKEN'],
    ['the subdomain of a paid signup', () => ({ subdomain: fx.paid.subdomain }), 'SUBDOMAIN_TAKEN'],
    ['a provisioned subdomain', () => ({ subdomain: fx.a.signup.subdomain }), 'SUBDOMAIN_TAKEN'],
    ['an unknown plan', () => ({ planKey: `none_${RUN}` }), 'UNKNOWN_PLAN'],
    ['no seats', () => ({ seats: 0 }), 'INVALID_SEATS'],
    ['negative seats', () => ({ seats: -1 }), 'INVALID_SEATS'],
  ];
  describe.each([
    ['signup_create', 'client', 'started'],
    ['signup_create_staff', 'admin', 'paid'],
  ] as const)('%s as erp_%s (§3)', (fn, role, status) => {
    const create = (i: SignupInput) => pa(role)[fn](i);
    it(`inserts the signup with status ${status} and returns its row`, async () => {
      const i = input(role === 'admin' ? { userId: null } : {});
      expect(await create(i)).toEqual({
        ...i,
        status,
        tenantId: null,
        createdAt: expect.any(Date),
      });
      expect((await pa().signup_get(i.id))?.status).toBe(status);
    });
    it('takes the subdomain of a signup that is only started', async () => {
      const first = await pa().signup_create(input());
      expect((await create(input({ subdomain: first.subdomain }))).status).toBe(status);
    });
    it.each(SIGNUP_ERRORS)('refuses %s', async (_case, change, code) => {
      expect(await failure(create(input(change())))).toBe(code);
    });
  });

  describe('signup_create, signup_get and signup_mark_paid (§3)', () => {
    it('signup_create: the same id again returns the existing row unchanged', async () => {
      const first = await pa().signup_create(input());
      const again = input({ id: first.id, companyName: 'Other', seats: 7 });
      expect(await pa().signup_create(again)).toEqual(first);
    });
    it('signup_get: the row; an unknown id: no row', async () => {
      expect(await pa().signup_get(fx.paid.id)).toEqual(fx.paid);
      expect(await pa().signup_get(uuid())).toBeNull();
    });
    const MARK: [string, () => Promise<Signup | null>, 'paid' | 'provisioned'][] = [
      ['started becomes paid', () => pa().signup_create(input()), 'paid'],
      ['paid stays paid', () => paid(), 'paid'],
      [
        'provisioned stays',
        async () => pa().signup_get((await provisioned()).signup.id),
        'provisioned',
      ],
    ];
    it.each(MARK)('signup_mark_paid: %s', async (_case, make, status) => {
      const before = (await make()) as Signup;
      expect(await pa().signup_mark_paid(before.id)).toEqual({ ...before, status });
    });
    it('signup_mark_paid: SIGNUP_NOT_FOUND', async () => {
      expect(await failure(pa().signup_mark_paid(uuid()))).toBe('SIGNUP_NOT_FOUND');
    });
  });

  describe('provision_tenant (§3)', () => {
    it('provisions a paid signup: tenant, domain, billing, signup and its funnel events', async () => {
      const s = await paid();
      expect(await pa().funnel_track(s.id, null, 'payment_completed')).toBe(true);
      const [tenantId, owner, host] = [uuid(), uuid(), `${s.subdomain}.${DOMAIN}`];
      expect(await pa().provision_tenant(s.id, tenantId, owner, host)).toBe(tenantId);
      const rows = `
        select name, subdomain, plan_key, status, database_id,
               region is not distinct from (select region from platform.databases
                                             where id = 'main') as region_of_main,
               (select json_agg(json_build_array(hostname, kind, status, verified_at is not null))
                  from platform.tenant_domains where tenant_id = $1::uuid)::text as domains,
               (select billing_user_id from platform.tenant_billing where tenant_id = $1::uuid),
               (select json_agg(tenant_id) from platform.funnel_events where signup_id = $2::uuid)::text as funnel
          from platform.tenants where id = $1::uuid`;
      const tenant = {
        name: s.companyName,
        subdomain: s.subdomain,
        plan_key: PLAN,
        status: 'active',
      };
      const rest = { database_id: 'main', region_of_main: true, billing_user_id: owner };
      const links = { domains: [[host, 'subdomain', 'active', true]], funnel: [tenantId] };
      const [row = {}] = await sql(rows, [tenantId, s.id]);
      const [domains, funnel] = [row.domains, row.funnel].map((t) => JSON.parse(String(t)));
      expect({ ...row, domains, funnel }).toEqual({ ...tenant, ...rest, ...links });
      expect(await pa().signup_get(s.id)).toEqual({ ...s, status: 'provisioned', tenantId });
    });

    it('provisions a paid signup with a card offer: trial offer on the billing row, one trial_uses row, uses + 1, once', async () => {
      const offer = uuid();
      const code = `c-${RUN}-card`;
      await sql(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
         values ($1::uuid, 'campaign', $2, $3, 14, true, $4::uuid)`,
        [offer, code, PLAN, uuid()],
      );
      const started = await pa().signup_create(input());
      expect(await pa().trial_offer_resolve(PLAN, code.toUpperCase(), started.email)).toEqual({
        id: offer,
        days: 14,
        cardRequired: true,
      });
      expect(await pa().signup_set_offer(started.id, offer)).toEqual(started);
      await pa().signup_mark_paid(started.id);
      const [tenantId, owner] = [uuid(), uuid()];
      const host = `${started.subdomain}.${DOMAIN}`;
      expect(await pa().provision_tenant(started.id, tenantId, owner, host)).toBe(tenantId);
      const read = async () =>
        (
          await sql(
            `select (select trial_offer_id::text from platform.tenant_billing where tenant_id = $1::uuid) as offer,
                  (select uses from platform.trial_offers where id = $2::uuid) as uses,
                  (select json_agg(json_build_array(offer_id, email_hash, ip_hash, card_required))
                     from platform.trial_uses where tenant_id = $1::uuid)::text as used`,
            [tenantId, offer],
          )
        ).map((r) => ({ ...r, used: JSON.parse(String(r.used)) }));
      const want = [{ offer, uses: 1, used: [[offer, sha256(started.email), null, true]] }];
      expect(await read()).toEqual(want);
      expect(await pa().provision_tenant(started.id, uuid(), uuid(), host)).toBe(tenantId);
      expect(await read()).toEqual(want);
    });

    it('provisions a trial signup without payment: trial end and offer on the billing row, its trial_uses row gets the tenant, once', async () => {
      const offer = uuid();
      const code = `c-${RUN}-free`;
      await sql(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
         values ($1::uuid, 'campaign', $2, $3, 21, false, $4::uuid)`,
        [offer, code, PLAN, uuid()],
      );
      // An address of its own: one card-less trial per address ever.
      const started = await pa().signup_create(input({ email: `trial-${RUN}@example.test` }));
      await pa().signup_set_offer(started.id, offer);
      const [tenantId, owner] = [uuid(), uuid()];
      const host = `${started.subdomain}.${DOMAIN}`;
      // Still started: not paid, not a trial.
      expect(await failure(pa().provision_tenant(started.id, tenantId, owner, host))).toBe(
        'SIGNUP_NOT_PAID',
      );
      const ip = sha256(`ip-${RUN}`);
      expect(await pa().signup_mark_trial(started.id, ip)).toBe(true);
      expect(await pa().signup_get(started.id)).toEqual({ ...started, status: 'trial' });
      const before = Date.now();
      expect(await pa().provision_tenant(started.id, tenantId, owner, host)).toBe(tenantId);
      const read = async () =>
        (
          await sql(
            `select b.trial_offer_id::text as offer, b.billing_user_id::text as owner,
                    extract(epoch from b.trial_ends_at) * 1000 as ends,
                    (select uses from platform.trial_offers where id = $2::uuid) as uses,
                    (select json_agg(json_build_array(offer_id, email_hash, ip_hash, card_required))
                       from platform.trial_uses where tenant_id = $1::uuid)::text as used
               from platform.tenant_billing b where b.tenant_id = $1::uuid`,
            [tenantId, offer],
          )
        ).map((r) => ({ ...r, ends: Number(r.ends), used: JSON.parse(String(r.used)) }));
      const [row] = await read();
      const used = [[offer, sha256(started.email), ip, false]];
      expect(row).toMatchObject({ offer, owner, uses: 1, used });
      expect(row?.ends).toBeGreaterThanOrEqual(before + 21 * 86_400_000 - 5_000);
      expect(row?.ends).toBeLessThanOrEqual(Date.now() + 21 * 86_400_000 + 5_000);
      expect(await pa().signup_get(started.id)).toEqual({
        ...started,
        status: 'provisioned',
        tenantId,
      });
      expect(await pa().provision_tenant(started.id, uuid(), uuid(), host)).toBe(tenantId);
      expect(await read()).toEqual([row]);
    });

    it('is idempotent per signup: again it returns the tenant id and changes nothing', async () => {
      const { signup, tenantId } = await provisioned();
      const [before, other] = [await snapshot(tenantId), uuid()];
      const host = `other-${signup.subdomain}.${DOMAIN}`;
      expect(await pa().provision_tenant(signup.id, other, uuid(), host)).toBe(tenantId);
      expect(await snapshot(tenantId)).toEqual(before);
      expect(await snapshot(other)).toMatchObject({ tenants: '[]', tenant_domains: '[]' });
    });

    const at = (s: { id: string; subdomain: string }, host = `${s.subdomain}.${DOMAIN}`) => [
      s.id,
      host,
    ];
    // [case, makes the signup id and the hostname, the error]
    const PROVISION_ERRORS: [string, () => Promise<string[]>, PlatformErrorCode][] = [
      ['an unknown signup', async () => at({ id: uuid(), subdomain: sub() }), 'SIGNUP_NOT_FOUND'],
      ['a started signup', async () => at(await pa().signup_create(input())), 'SIGNUP_NOT_PAID'],
      [
        'a reserved subdomain',
        async () => {
          const id = uuid();
          await sql(INSERT_SIGNUP, [id, uuid(), 'staging', PLAN]);
          return at({ id, subdomain: 'staging' });
        },
        'RESERVED_SUBDOMAIN',
      ],
      [
        'a subdomain provisioned for another signup',
        async () => {
          // Two signups started with one subdomain, then both paid: the first is provisioned.
          const one = await pa().signup_create(input());
          const two = await pa().signup_create(input({ subdomain: one.subdomain }));
          for (const s of [one, two]) await pa().signup_mark_paid(s.id);
          await pa().provision_tenant(one.id, uuid(), uuid(), `${one.subdomain}.${DOMAIN}`);
          return at(two);
        },
        'SUBDOMAIN_TAKEN',
      ],
      [
        'a hostname in upper case',
        async () => {
          const s = await paid();
          return at(s, `${s.subdomain.toUpperCase()}.${DOMAIN}`);
        },
        'INVALID_HOSTNAME',
      ],
      [
        'a hostname of another subdomain',
        async () => {
          const s = await paid();
          return at(s, `x${s.subdomain}.${DOMAIN}`);
        },
        'INVALID_HOSTNAME',
      ],
    ];
    it.each(PROVISION_ERRORS)('refuses %s', async (_case, make, code) => {
      const [signupId = '', host = ''] = await make();
      expect(await failure(pa().provision_tenant(signupId, uuid(), uuid(), host))).toBe(code);
    });
  });

  describe('billing_set_past_due (§3)', () => {
    it('starts the clock, keeps the earlier value while it runs, clears it with null', async () => {
      const { tenantId } = await provisioned();
      const set = (since: Date | null) => pa().billing_set_past_due(tenantId, since);
      const since = async () => (await pa().tenant_runtime(tenantId))?.pastDueSince ?? null;
      const [first, later] = [ago(2), ago(1)];
      const [{ t } = {}] = await sql('select clock_timestamp()::text as t');
      await set(first);
      expect(await since()).toEqual(first);
      const stamp = `select updated_at >= $2::timestamptz as fresh
        from platform.tenant_billing where tenant_id = $1::uuid`;
      expect(await sql(stamp, [tenantId, t])).toEqual([{ fresh: true }]);
      await set(later);
      expect(await since()).toEqual(first);
      await set(null);
      expect(await since()).toBeNull();
      await set(later);
      expect(await since()).toEqual(later);
    });
    it('TENANT_NOT_FOUND', async () => {
      expect(await failure(pa().billing_set_past_due(uuid(), ago(1)))).toBe('TENANT_NOT_FOUND');
    });
  });

  describe('billing_state, billing_stage, tenant_set_plan and plans_public (§3)', () => {
    const DAYS = (n: number): number => n * 86_400_000;
    it('the stage of a trial that ended: restricted, then shut (closed) after the read-only days; paid: ok', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      const trial = async (end: Date) =>
        sql(
          `insert into platform.tenant_billing (tenant_id, trial_ends_at) values ($1::uuid, $2)
           on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at`,
          [tenantId, end],
        );
      const running = new Date(Date.now() + DAYS(2));
      await trial(running);
      expect(await pa().billing_stage(tenantId)).toEqual({
        stage: 'ok',
        restrictedAt: running,
        shutAt: new Date(running.getTime() + DAYS(30)),
      });
      expect((await pa().billing_state(tenantId)).state).toBe('trialing');
      const ended = ago(1);
      await trial(ended);
      const restricted = { restrictedAt: ended, shutAt: new Date(ended.getTime() + DAYS(30)) };
      expect(await pa().billing_stage(tenantId)).toEqual({ stage: 'restricted', ...restricted });
      expect(await pa().billing_state(tenantId)).toMatchObject({
        state: 'restricted',
        stage: 'restricted',
        trialEndsAt: ended,
        closeAt: restricted.shutAt,
        policyKey: 'default',
      });
      const long = ago(31);
      await trial(long);
      expect((await pa().billing_stage(tenantId)).stage).toBe('shut');
      expect((await pa().billing_state(tenantId)).state).toBe('closed');
      await sql(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'C', $2, now())`,
        [tenantId, `contract-${tenantId}`],
      );
      // A checkout whose first payment never came (`incomplete_expired`) leaves the trial unpaid.
      await sql(
        `insert into auth.subscription (id, plan, reference_id, status) values ($1::uuid, $2, $3::uuid, 'incomplete_expired')`,
        [uuid(), PLAN, tenantId],
      );
      expect((await pa().billing_state(tenantId)).state).toBe('closed');
      // Any other subscription row (here a paid one, cancelled since) ends the card-less trial's rule.
      await sql(
        `insert into auth.subscription (id, plan, reference_id, status) values ($1::uuid, $2, $1::uuid, 'canceled')`,
        [tenantId, PLAN],
      );
      expect(await pa().billing_stage(tenantId)).toEqual({
        stage: 'ok',
        restrictedAt: null,
        shutAt: null,
      });
      expect((await pa().billing_state(tenantId)).state).toBe('active');
    });

    it('billing_state and billing_stage: TENANT_NOT_FOUND', async () => {
      expect(await failure(pa().billing_state(uuid()))).toBe('TENANT_NOT_FOUND');
      expect(await failure(pa().billing_stage(uuid()))).toBe('TENANT_NOT_FOUND');
    });

    it('tenant_set_plan: sets the plan; UNKNOWN_PLAN; TENANT_NOT_FOUND', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      await pa().tenant_set_plan(tenantId, PLAN);
      expect((await pa().tenant_runtime(tenantId))?.planKey).toBe(PLAN);
      expect(await failure(pa().tenant_set_plan(tenantId, `${PLAN}_none`))).toBe('UNKNOWN_PLAN');
      expect(await failure(pa().tenant_set_plan(uuid(), PLAN))).toBe('TENANT_NOT_FOUND');
    });

    it('billing_advance and billing_notices_claim: INVALID_LIMIT; billing_notice_sent: an unknown notice changes nothing', async () => {
      expect(await failure(pa().billing_advance(-1))).toBe('INVALID_LIMIT');
      expect(await failure(pa().billing_notices_claim(-1))).toBe('INVALID_LIMIT');
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      const before = await snapshot(tenantId);
      await pa().billing_notice_sent(tenantId, `past_due:${DAY}:d0`);
      expect(await snapshot(tenantId)).toEqual(before);
    });

    it('billing_subscription_attach: the first current subscription of a tenant is saved, another is not, the same one again is', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      await sql(
        `insert into auth.organization (id, name, slug, created_at)
         values ($1::uuid, 'Contract', $2, now())`,
        [tenantId, `ct-${tenantId}`],
      );
      const attach = (sub: string, status: string) =>
        sql(
          'select r from platform_api.billing_subscription_attach($1::jsonb) as r',
          [
            JSON.stringify({
              id: uuid(),
              plan: PLAN,
              reference_id: tenantId,
              stripe_subscription_id: sub,
              status,
              seats: 1,
            }),
          ],
          'client',
        );
      const [first, second] = [`sub_ct_${uuid()}`, `sub_ct_${uuid()}`];
      expect(await attach(first, 'active')).toHaveLength(1);
      expect(await attach(second, 'active')).toEqual([]);
      const [again] = await attach(first, 'past_due');
      expect(again?.r).toMatchObject({ stripe_subscription_id: first, status: 'past_due' });
      const rows = await sql(
        'select stripe_subscription_id as s from auth.subscription where reference_id = $1::uuid',
        [tenantId],
      );
      expect(rows).toEqual([{ s: first }]);
    });

    it('plans_public: only active public plans, never a private one', async () => {
      const keys = (await pa().plans_public()).map((p) => p.key);
      expect(keys).not.toContain(PLAN);
      const hidden = await sql(
        `select key from platform.plans where key = any($1::text[]) and not (status = 'active' and public)`,
        [keys],
      );
      expect(hidden).toEqual([]);
    });
  });

  describe('handoff_create and handoff_redeem (§3)', () => {
    it('handoff_create: a self hand-off for 60 s, stored as the SHA-256 of its token', async () => {
      const { tenantId, owner } = fx.a;
      const before = Date.now();
      const { id, token, expiresAt } = await pa().handoff_create(owner, tenantId);
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 55_000);
      expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 65_000);
      const stored = `select token_hash, kind, user_id, tenant_id, staff_id, used_at,
        position($2 in to_jsonb(h)::text) > 0 as token_kept from platform.handoffs h where id = $1`;
      const row = { token_hash: sha256(token), kind: 'self', user_id: owner, tenant_id: tenantId };
      const rest = { staff_id: null, used_at: null, token_kept: false };
      expect(await sql(stored, [id, token])).toEqual([{ ...row, ...rest }]);
    });
    it.each([
      ['an unknown tenant', () => uuid()],
      ['a closed tenant', () => fx.closed.tenantId],
    ])('handoff_create: TENANT_NOT_FOUND for %s', async (_case, tenantId) => {
      expect(await failure(pa().handoff_create(uuid(), tenantId()))).toBe('TENANT_NOT_FOUND');
    });

    it('handoff_redeem: the hand-off once, then no row', async () => {
      const { tenantId, owner: userId } = fx.a;
      const ticket = await pa().handoff_create(userId, tenantId);
      const hash = sha256(ticket.token);
      const handoff = { id: ticket.id, kind: 'self', userId, tenantId, staffId: null };
      expect(await pa().handoff_redeem(hash)).toEqual(handoff);
      expect(await pa().handoff_redeem(hash)).toBeNull();
    });
    it('handoff_redeem: of two concurrent redeems exactly one gets the row', async () => {
      const hash = sha256((await pa().handoff_create(fx.a.owner, fx.a.tenantId)).token);
      const both = await Promise.all([pa().handoff_redeem(hash), pa().handoff_redeem(hash)]);
      expect(both.filter((h) => h !== null)).toHaveLength(1);
    });
    // [case, kind, expires in, used at, redeemed]; support hand-offs come from the staff side.
    const STORED: [string, string, string, Date | null, boolean][] = [
      ['a support hand-off, with its staff id', 'support', '60 seconds', null, true],
      ['an expired hand-off: no row', 'self', '-1 second', null, false],
      ['a used hand-off: no row', 'self', '60 seconds', new Date(), false],
    ];
    it.each(STORED)('handoff_redeem: %s', async (_case, kind, expires, usedAt, found) => {
      const [id, token, staffId] = [uuid(), uuid(), kind === 'support' ? uuid() : null];
      const { owner: userId, tenantId } = fx.a;
      const row = [id, sha256(token), kind, userId, tenantId, staffId, expires, usedAt];
      await sql(INSERT_HANDOFF, row);
      const handoff = { id, kind, userId, tenantId, staffId };
      expect(await pa().handoff_redeem(sha256(token))).toEqual(found ? handoff : null);
    });
    it('handoff_redeem: an unknown hash: no row', async () => {
      expect(await pa().handoff_redeem(sha256(uuid()))).toBeNull();
    });
  });

  describe('branding_set (§3)', () => {
    it('replaces tenants.branding', async () => {
      const { tenantId, host } = fx.tenant;
      const all: Branding[] = [
        { logoFileId: uuid(), colors: { primary: '#123456' } },
        { colors: {} },
        {},
      ];
      for (const b of all) {
        await pa('admin').branding_set(tenantId, b);
        expect((await pa().resolve_host(host))?.branding).toEqual(b);
      }
    });
    const INVALID: [string, unknown][] = [
      ['an array', []],
      ['a string', 'blue'],
      ['an unknown key', { logo: 'x' }],
      ['a known and an unknown key', { colors: {}, font: 'serif' }],
    ];
    it.each(INVALID)('INVALID_BRANDING for %s', async (_case, branding) => {
      const call = pa('admin').branding_set(fx.tenant.tenantId, branding as Branding);
      expect(await failure(call)).toBe('INVALID_BRANDING');
    });
    it('TENANT_NOT_FOUND', async () => {
      expect(await failure(pa('admin').branding_set(uuid(), {}))).toBe('TENANT_NOT_FOUND');
    });
    it('erp_client gets 42501 and the branding stays as it was', async () => {
      const { tenantId, host } = fx.tenant;
      const was = (await pa().resolve_host(host))?.branding;
      const call = pa().branding_set(tenantId, { colors: { primary: '#abcdef' } });
      expect(await sqlState(call)).toBe(DENIED);
      expect((await pa().resolve_host(host))?.branding).toEqual(was);
    });
  });

  describe('usage_add (§3)', () => {
    const metric = `m_${RUN}`;
    const item = (value: number, set?: boolean): UsageItem =>
      set ? { ...item(value), set } : { tenantId: fx.tenant.tenantId, day: DAY, metric, value };
    const usage = (tenantId: string) => {
      const text = `select value::int as value from platform.usage_daily
        where tenant_id = $1::uuid and day::text = $2 and metric = $3`;
      return sql(text, [tenantId, DAY, metric]);
    };
    it('adds, replaces when set is true, skips items of an unknown tenant', async () => {
      await pa().usage_add([item(3)]);
      await pa().usage_add([item(4)]);
      expect(await usage(fx.tenant.tenantId)).toEqual([{ value: 7 }]);
      await pa().usage_add([item(2, true)]);
      expect(await usage(fx.tenant.tenantId)).toEqual([{ value: 2 }]);
      const stranger = uuid();
      await pa().usage_add([{ ...item(5), tenantId: stranger }, item(1)]);
      expect(await usage(fx.tenant.tenantId)).toEqual([{ value: 3 }]);
      expect(await usage(stranger)).toEqual([]);
    });
    const SHAPES: [string, () => unknown][] = [
      ['an object', () => item(1)],
      ['a string', () => 'batch'],
      ['an item that is null', () => [null]],
      ['an item without a metric', () => [{ ...item(1), metric: undefined }]],
      ['a value that is not a number', () => [{ ...item(1), value: 'three' }]],
    ];
    it.each(SHAPES)('INVALID_BATCH for %s', async (_case, batch) => {
      expect(await failure(pa().usage_add(batch() as UsageItem[]))).toBe('INVALID_BATCH');
    });
  });

  describe('usage_now (§3)', () => {
    const utcDay = (offset: number): string =>
      new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    const monthStart = `${new Date().toISOString().slice(0, 7)}-01`;
    const put = (tenantId: string, offset: number, metric: string, value: number) =>
      sql(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::date, $3, $4::bigint)`,
        [tenantId, utcDay(offset), metric, value],
      );
    const now = async (tenantId: string) =>
      (await pa().usage_now(tenantId)).filter((r) => r.metric.endsWith(RUN));
    it('gives the newest value and its day, and the sum from the first UTC day of the month', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      const metric = `records_${RUN}`;
      const days: [number, number][] = [
        [0, 7],
        [3, 4],
        [20, 10],
        [34, 100],
      ];
      for (const [offset, value] of days) await put(tenantId, offset, metric, value);
      const month = days
        .filter(([offset]) => utcDay(offset) >= monthStart)
        .reduce((sum, [, value]) => sum + value, 0);
      expect(await now(tenantId)).toEqual([
        { metric, latest: 7, latestDay: utcDay(0), monthSum: month },
      ]);
    });
    it('the newest day need not be today, and the month sum counts only days of this month', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      const metric = `storage_${RUN}`;
      await put(tenantId, 34, metric, 9);
      await put(tenantId, 33, metric, 8);
      const [row] = await now(tenantId);
      expect(row).toMatchObject({ metric, latest: 8, latestDay: utcDay(33) });
      const month = [
        [33, 8],
        [34, 9],
      ] as const;
      expect(row?.monthSum).toBe(
        month.filter(([o]) => utcDay(o) >= monthStart).reduce((n, [, v]) => n + v, 0),
      );
    });
    it('leaves out days older than 35 days; a metric with only such days gives no row', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      const kept = `kept_${RUN}`;
      const old = `old_${RUN}`;
      await put(tenantId, 35, kept, 5);
      await put(tenantId, 36, kept, 500);
      await put(tenantId, 36, old, 1);
      await put(tenantId, 90, old, 1);
      expect(await now(tenantId)).toEqual([
        {
          metric: kept,
          latest: 5,
          latestDay: utcDay(35),
          monthSum: utcDay(35) >= monthStart ? 5 : 0,
        },
      ]);
    });
    it("never counts another tenant's rows; an unknown tenant gives no row", async () => {
      const a = await createTestTenant({ planKey: PLAN });
      const b = await createTestTenant({ planKey: PLAN });
      const metric = `shared_${RUN}`;
      await put(a.tenantId, 0, metric, 1);
      await put(b.tenantId, 0, metric, 1000);
      await put(b.tenantId, 1, `only_b_${RUN}`, 3);
      expect(await now(a.tenantId)).toEqual([
        { metric, latest: 1, latestDay: utcDay(0), monthSum: 1 },
      ]);
      expect(await pa().usage_now(uuid())).toEqual([]);
    });
  });

  describe('funnel_track (§3)', () => {
    const events = (signupId: string) => {
      const text = `select event, tenant_id from platform.funnel_events
        where signup_id = $1::uuid order by event`;
      return sql(text, [signupId]);
    };
    it('records an event once per signup: true when inserted, false when it existed', async () => {
      const s = await paid();
      expect(await pa().funnel_track(s.id, null, 'signup_started')).toBe(true);
      expect(await pa().funnel_track(s.id, null, 'signup_started')).toBe(false);
      expect(await pa().funnel_track(s.id, null, 'payment_completed')).toBe(true);
      const rows = ['payment_completed', 'signup_started'].map((event) => ({ event }));
      expect(await events(s.id)).toEqual(rows.map((r) => ({ ...r, tenant_id: null })));
    });
    it('a null signup_id is looked up from tenant_id', async () => {
      const { signup, tenantId } = await provisioned();
      expect(await pa().funnel_track(null, tenantId, 'workspace_first_opened')).toBe(true);
      expect(await pa().funnel_track(null, tenantId, 'workspace_first_opened')).toBe(false);
      const row = { event: 'workspace_first_opened', tenant_id: tenantId };
      expect(await events(signup.id)).toEqual([row]);
    });
    it('no signup found for the tenant: false, nothing recorded', async () => {
      const { tenantId } = await createTestTenant({ planKey: PLAN });
      expect(await pa().funnel_track(null, tenantId, 'workspace_first_opened')).toBe(false);
      expect(await snapshot(tenantId)).toMatchObject({ funnel_events: '[]' });
    });
    it('a given tenant_id fills a null one on the existing row', async () => {
      const [s, { tenantId }] = [await paid(), await createTestTenant({ planKey: PLAN })];
      expect(await pa().funnel_track(s.id, null, 'payment_completed')).toBe(true);
      expect(await pa().funnel_track(s.id, tenantId, 'payment_completed')).toBe(false);
      expect(await events(s.id)).toEqual([{ event: 'payment_completed', tenant_id: tenantId }]);
    });
    it('accepts the trial events trial_started and trial_refused', async () => {
      const s = await pa().signup_create(input());
      expect(await pa().funnel_track(s.id, null, 'trial_started')).toBe(true);
      expect(await pa().funnel_track(s.id, null, 'trial_refused')).toBe(true);
      expect(await pa().funnel_track(s.id, null, 'trial_refused')).toBe(false);
      const rows = ['trial_refused', 'trial_started'].map((event) => ({ event, tenant_id: null }));
      expect(await events(s.id)).toEqual(rows);
    });
    it('UNKNOWN_EVENT', async () => {
      const call = pa().funnel_track(fx.paid.id, null, 'signup_finished' as 'signup_started');
      expect(await failure(call)).toBe('UNKNOWN_EVENT');
      const trial = pa().funnel_track(fx.paid.id, null, 'trial_ended' as 'trial_started');
      expect(await failure(trial)).toBe('UNKNOWN_EVENT');
    });
  });

  describe('sweep_tenants (§3)', () => {
    const mine = () => [fx.tenant.tenantId, fx.a.tenantId, fx.b.tenantId].sort();
    it('pages through the ids of active tenants in ascending order', async () => {
      const all: string[] = [];
      let page = await pa().sweep_tenants(null, 1000);
      for (; page.length > 0; page = await pa().sweep_tenants(page.at(-1) ?? null, 1000)) {
        expect(page.length).toBeLessThanOrEqual(1000);
        all.push(...page);
      }
      expect(all).toEqual([...new Set(all)].sort());
      expect(all).toEqual(expect.arrayContaining(mine()));
      expect(all).not.toContain(fx.closed.tenantId);
    });
    it('answers at most lim ids, each greater than after', async () => {
      const [first = '', second = ''] = mine();
      const two = await pa().sweep_tenants(null, 2);
      expect([two.length, two]).toEqual([2, [...two].sort()]);
      const [next = '', ...rest] = await pa().sweep_tenants(first, 1);
      expect([next > first, next <= second, rest]).toEqual([true, true, []]);
    });
    it.each([0, 1001, -1])('INVALID_LIMIT for %s', async (lim) => {
      expect(await failure(pa().sweep_tenants(null, lim))).toBe('INVALID_LIMIT');
    });
  });

  describe('job_cursor_get and job_cursor_set (§3)', () => {
    it('no cursor: null; set inserts, then updates with updated_at = now()', async () => {
      const name = `contract_${RUN}`;
      expect(await pa().job_cursor_get(name)).toBeNull();
      await pa().job_cursor_set(name, 'first');
      expect(await pa().job_cursor_get(name)).toBe('first');
      const [{ t } = {}] = await sql('select clock_timestamp()::text as t');
      await pa().job_cursor_set(name, 'second');
      expect(await pa().job_cursor_get(name)).toBe('second');
      const stamp = `select updated_at >= $2::timestamptz as fresh
        from platform.job_cursors where name = $1`;
      expect(await sql(stamp, [name, t])).toEqual([{ fresh: true }]);
    });
  });

  // The functions trust the ids they are given (§3), so this pins the other side: a call as
  // erp_client with tenant A's ids answers nothing of tenant B and leaves B's platform rows as
  // they were. template_*, sweep_tenants and job_cursor_* take no tenant's ids.
  describe("erp_client with tenant A's ids gets and changes nothing of tenant B (§3, R30)", () => {
    const use = (tenantId: string, value: number): UsageItem[] => [
      { tenantId, day: DAY, metric: `m_${RUN}`, value },
    ];
    beforeAll(async () => {
      const { tenantId, owner } = fx.b;
      await pa('admin').branding_set(tenantId, { colors: { primary: '#000000' } });
      await pa().billing_set_past_due(tenantId, ago(1));
      await pa().usage_add(use(tenantId, 5));
      await pa().handoff_create(owner, tenantId);
      await pa().funnel_track(null, tenantId, 'workspace_first_opened');
    });
    const redeem = async (a: Provisioned) =>
      pa().handoff_redeem(sha256((await pa().handoff_create(a.owner, a.tenantId)).token));
    const CROSS: [string, (a: Provisioned) => Promise<unknown>][] = [
      ['resolve_host', (a) => pa().resolve_host(a.host)],
      ['tenant_runtime', (a) => pa().tenant_runtime(a.tenantId)],
      ['signup_get', (a) => pa().signup_get(a.signup.id)],
      ['signup_mark_paid', (a) => pa().signup_mark_paid(a.signup.id)],
      ['provision_tenant', (a) => pa().provision_tenant(a.signup.id, uuid(), uuid(), a.host)],
      ['trial_offer_resolve', (a) => pa().trial_offer_resolve(PLAN, null, a.signup.email)],
      ['signup_set_offer', (a) => failure(pa().signup_set_offer(a.signup.id, uuid()))],
      ['billing_set_past_due', (a) => pa().billing_set_past_due(a.tenantId, ago(1))],
      ['billing_state', (a) => pa().billing_state(a.tenantId)],
      ['billing_stage', (a) => pa().billing_stage(a.tenantId)],
      ['tenant_set_plan', (a) => pa().tenant_set_plan(a.tenantId, PLAN)],
      ['handoff_create', (a) => pa().handoff_create(a.owner, a.tenantId)],
      ['handoff_redeem', redeem],
      // granted to erp_admin only: the client role is refused (nothing of B is answered or changed)
      [
        'branding_set (erp_client gets 42501)',
        async (a) => {
          const state = await sqlState(
            pa().branding_set(a.tenantId, { colors: { primary: '#ffffff' } }),
          );
          expect(state).toBe(DENIED);
          return state;
        },
      ],
      ['usage_add', (a) => pa().usage_add(use(a.tenantId, 1))],
      ['usage_now', (a) => pa().usage_now(a.tenantId)],
      ['funnel_track', (a) => pa().funnel_track(null, a.tenantId, 'workspace_first_opened')],
    ];
    it.each(CROSS)('%s', async (_fn, call) => {
      const before = await snapshot(fx.b.tenantId);
      const answer = json((await call(fx.a)) ?? null);
      for (const id of [fx.b.tenantId, fx.b.signup.id, fx.b.owner])
        expect(answer).not.toContain(id);
      expect(await snapshot(fx.b.tenantId)).toEqual(before);
    });
  });
});
