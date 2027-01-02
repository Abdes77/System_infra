// Migration platform/4201 on a database that exists (TOF1S06a): every platform file before it is there, and
// those with a higher number that databases had when it came (59xx too), with offers, uses and a company on
// an offer. Each offer becomes a family of one version and keeps its numbers, the company keeps its offer
// and its end, and `pnpm db:repair-5984` still repairs. Then every other file is applied, as on a database
// that goes on: a new migration is among those by itself, so nothing here changes for it. The database is
// this file's own. Left out of `pnpm verify` (`*.slow.test.ts`); `ERP_SLOW_TESTS=1` collects it.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authDb, platformApi } from '../../src/index.ts';
import { defaultMigrationsDir, type MigrateResult, migrate } from '../../src/migrate.ts';
import { repair5984 } from '../../src/repair-5984.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_offers4201_');
const NEW = /^4201_offers.*\.sql$/;
/**
 * The files with a higher number that were in the repository when 4201 came (1 January 2027). History:
 * no file is ever added here. One that came later may build on 4201, and is applied after it.
 */
const THERE_BEFORE = new Set([
  '4300_experiments.sql',
  '4302_experiments_staff_permissions.sql',
  '4303_experiments_functions.sql',
  '4304_experiments_repairs.sql',
  '4310_experiment_totals.sql',
  '4312_revenue_entries.sql',
  '4313_experiment_units_count_idx.sql',
  '4314_deleted_signups.sql',
  '4400_automations.sql',
  '4401_automation_api.sql',
  '4530_payment_accounts.sql',
  '4534_tenant_settles.sql',
  '4578_door_marks.sql',
  '4579_door_count_all.sql',
  '4601_assistant_switch.sql',
  '4701_personal_switch.sql',
  '5980_billing_checkout_once.sql',
  '5981_billing_signup_once.sql',
  '5982_billing_alert_settled.sql',
  '5983_billing_event_order.sql',
  '5984_trial_limits_repair.sql',
  '5985_billing_fixed_dates_settled.sql',
  '5986_billing_plan_by_offer.sql',
  '5987_billing_unmatched.sql',
  '5988_billing_own_plan.sql',
  '5989_closed_workspace.sql',
]);
const platformDir = join(defaultMigrationsDir, 'platform');
const all = readdirSync(platformDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const isBefore = (f: string) => f < '4201_' || THERE_BEFORE.has(f);
const PLAN = 'standard';
let db: ScratchDb;
let before = '';
let applied: MigrateResult['applied'] = [];

const run = (text: string, params: unknown[] = []) =>
  authDb('migrator', db.env).query(text, params);
const ids = { campaign: uuid(), plan: uuid(), ended: uuid(), text: uuid() };
const tenantId = uuid();
const stateOf = async () =>
  (
    await run(
      `select b.trial_offer_id::text as offer, b.trial_ends_at, s.state, s.trial_limits as limits
         from platform.tenant_billing b, platform_api.billing_state(b.tenant_id) s
        where b.tenant_id = $1::uuid`,
      [tenantId],
    )
  )[0];
let was: unknown;

beforeAll(async () => {
  before = mkdtempSync(join(tmpdir(), 'erp-offers-'));
  symlinkSync(join(defaultMigrationsDir, 'tenant'), join(before, 'tenant'));
  mkdirSync(join(before, 'platform'));
  const give = (files: string[]) => {
    for (const f of files) copyFileSync(join(platformDir, f), join(before, 'platform', f));
  };
  give(all.filter(isBefore));
  db = dbs.create();
  await migrate({ env: db.env, migrationsDir: before, log: () => {} });
  await run(`insert into platform.plans (key, name) values ($1, 'S') on conflict do nothing`, [
    PLAN,
  ]);
  const offer = (id: string, scope: string, code: string | null, status: string, limits: string) =>
    run(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, status,
         max_uses, uses, valid_until, limits, created_by)
       values ($1::uuid, $2, $3, $4, 14, false, $5, 9, 4, '2099-05-06T00:00:00Z', $6::text::jsonb, $1::uuid)`,
      [id, scope, code, PLAN, status, limits],
    );
  await offer(ids.campaign, 'campaign', 'of-before', 'active', '{"seats":3}');
  await offer(ids.plan, 'plan', null, 'active', '{"seats":4}');
  await offer(ids.ended, 'plan', null, 'ended', '{}');
  await offer(ids.text, 'campaign', 'of-before-text', 'active', JSON.stringify('{"seats":5}'));
  await run(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'Before', 'of-before', 'active', 'eu', 'main', $2)`,
    [tenantId, PLAN],
  );
  await run(
    `insert into platform.tenant_billing (tenant_id, trial_offer_id, trial_ends_at)
     values ($1::uuid, $2::uuid, now() + interval '5 days')`,
    [tenantId, ids.campaign],
  );
  await run(
    `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id)
     values ($1::uuid, $2::uuid, 'hash', false, $3::uuid)`,
    [uuid(), ids.campaign, tenantId],
  );
  was = await stateOf();
  give(all.filter((f) => NEW.test(f)));
  ({ applied } = await migrate({ env: db.env, migrationsDir: before, log: () => {} }));
}, SCRATCH_TIMEOUT_MS);
afterAll(() => rmSync(before, { recursive: true, force: true }));

describe('4201 on a database with offers and the files of 59xx', () => {
  it('applies its files alone, in their order', () => {
    for (const f of THERE_BEFORE) expect(all).toContain(f);
    expect(applied.map((a) => a.name)).toEqual(all.filter((f) => NEW.test(f)));
    expect(applied[0]?.name).toBe('4201_offers.sql');
  });

  it('every offer is a family with one version, offered, and keeps its numbers and its time', async () => {
    const rows = await run(
      `select count(*)::int as offers, bool_and(family = id and offered and per_person = 1) as own,
              array_agg(distinct uses) as uses, array_agg(distinct max_uses) as most,
              array_agg(distinct valid_until::date::text) as until,
              count(*) filter (where status = 'ended')::int as ended
         from platform.trial_offers`,
    );
    expect(rows).toEqual([
      { offers: 4, own: true, uses: [4], most: [9], until: ['2099-05-06'], ended: 1 },
    ]);
    expect(await run('select no_end from platform.trial_uses')).toEqual([{ no_end: false }]);
  });

  it('a company keeps its offer, its end and its limits; the next visitor gets the same offer', async () => {
    expect(was).toMatchObject({ offer: ids.campaign, state: 'trialing', limits: { seats: 3 } });
    expect(await stateOf()).toEqual(was);
    const api = platformApi('client', db.env);
    expect((await api.trial_offer_resolve(PLAN, 'of-before', 'a@example.test'))?.id).toBe(
      ids.campaign,
    );
    expect((await api.trial_offer_resolve(PLAN, null, 'a@example.test'))?.id).toBe(ids.plan);
    expect(await api.tenant_offer_kinds(tenantId)).toBeNull();
  });

  it('the indexes of before are gone and the new ones valid', async () => {
    const rows = await run(
      `select c.relname::text as name, i.indisvalid as valid, i.indisunique as one
         from pg_index i join pg_class c on c.oid = i.indexrelid
        where i.indrelid in ('platform.trial_offers'::regclass, 'platform.trial_uses'::regclass)
        order by 1`,
    );
    expect(rows).toEqual([
      { name: 'trial_offers_code_offered_key', valid: true, one: true },
      { name: 'trial_offers_family_offered_key', valid: true, one: true },
      { name: 'trial_offers_pkey', valid: true, one: true },
      { name: 'trial_offers_plan_offered_key', valid: true, one: true },
      { name: 'trial_uses_email_hash_idx', valid: true, one: false },
      { name: 'trial_uses_ip_hash_idx', valid: true, one: false },
      { name: 'trial_uses_pkey', valid: true, one: true },
      { name: 'trial_uses_tenant_id_idx', valid: true, one: false },
    ]);
  });

  it('db:repair-5984 repairs limits that are the text of a map, as before', async () => {
    const result = await repair5984({ env: db.env, log: () => {} });
    expect(result).toMatchObject({ state: 'ran', repaired: { offers: 1 } });
    const [row] = await run('select limits from platform.trial_offers where id = $1::uuid', [
      ids.text,
    ]);
    expect(row?.limits).toMatchObject({ seats: 5, 'rate.key': 60 });
  });

  it(
    'every later file goes on from there, in order, and the company keeps its offer and its end',
    async () => {
      const rest = await migrate({ env: db.env, log: () => {} });
      expect(rest.applied.map((a) => a.name)).toEqual(
        all.filter((f) => !isBefore(f) && !NEW.test(f)),
      );
      expect(await stateOf()).toMatchObject({
        offer: ids.campaign,
        state: 'trialing',
        limits: { seats: 3 },
        trial_ends_at: (was as { trial_ends_at: unknown }).trial_ends_at,
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});
