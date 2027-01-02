// Migration platform/4220 (TOF2S02) and those that stand on it (4240, 4245, 4246, 4249, 6190), in both orders: on
// a new database they run before 59xx, on one that exists after the 59xx that are applied there. Both end with the
// same tables and functions.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { defaultMigrationsDir, migrate } from '../../src/migrate.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';

const FILE = '4220_plan_prices.sql';
/**
 * They name the lines of `FILE`, or a table of one that does (4249 and 6190 that of 4245), so they cannot run
 * before it (TOF3S04, S06, S07, S08, S09), and come late as well.
 */
const USES_IT = [
  '4240_offer_price.sql',
  '4245_price_for_one.sql',
  '4246_price_for_one_sweep.sql',
  '4249_next_price.sql',
  '6190_offer_after_plan.sql',
  // (It replaces a function of 6190.)
  '6191_offer_after_end.sql',
];
const databases = scratchDatabases('erp_planprices_');
const without = mkdtempSync(join(tmpdir(), 'erp-planprices-'));
afterAll(() => rmSync(without, { recursive: true, force: true }));

/** Columns, constraints, indexes, triggers, rights and functions of what the file makes. */
const PICTURE = `
  select string_agg(x.what, e'\\n' order by x.what) from (
    select table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' '
           || coalesce(column_default, '') as what
      from information_schema.columns
     where table_schema = 'platform'
       and (table_name in ('sellers', 'plan_prices', 'tenant_prices')
            or column_name in ('price_id', 'sale_currency'))
    union all
    select conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
      from pg_constraint
     where conrelid in ('platform.sellers'::regclass, 'platform.plan_prices'::regclass,
                        'platform.tenant_prices'::regclass)
        or confrelid = 'platform.plan_prices'::regclass
    union all
    select indexdef from pg_indexes
     where schemaname = 'platform' and tablename in ('plan_prices', 'tenant_prices')
    union all
    select pg_get_triggerdef(oid) from pg_trigger
     where (tgrelid in ('platform.plan_prices'::regclass, 'platform.tenant_prices'::regclass)
            or tgname like 'tenant\\_prices%')
       and not tgisinternal
    union all
    select relname || ' ' || relacl::text from pg_class
     where oid in ('platform.sellers'::regclass, 'platform.plan_prices'::regclass,
                   'platform.tenant_prices'::regclass)
    union all
    select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('platform', 'platform_api')
       and p.proname ~ '^(plan_price|plan_sale|signup_set_price|tenant_held|tenant_price|billing_price|tenant_next_offer|tenant_offer_)'
  ) x`;

it(
  'a new database migrates from nothing, and one that already has 59xx takes the file afterwards',
  async () => {
    symlinkSync(join(defaultMigrationsDir, 'tenant'), join(without, 'tenant'));
    mkdirSync(join(without, 'platform'));
    for (const f of readdirSync(join(defaultMigrationsDir, 'platform'))) {
      if (f.endsWith('.sql') && f !== FILE && !USES_IT.includes(f)) {
        copyFileSync(join(defaultMigrationsDir, 'platform', f), join(without, 'platform', f));
      }
    }
    const [fresh, existing] = [databases.create(), databases.create()];
    const there = `select to_regclass('platform.plan_prices') is not null
      || ' ' || (to_regprocedure('platform_api.tenant_own_plan(uuid)') is not null)`;
    await fresh.migrate();
    expect(fresh.psql(there)).toBe('true true');

    await migrate({ env: existing.env, migrationsDir: without, log: () => {} });
    expect(existing.psql(there)).toBe('false true');
    // A signup from before: it stays, without a price.
    existing.psql(
      `insert into platform.plans (key, name) values ('before', 'Before');
       insert into platform.signups (id, email, company_name, subdomain, plan_key, seats)
       values (gen_random_uuid(), 'a@example.test', 'A', 'before-4220', 'before', 1)`,
    );
    const { applied } = await existing.migrate();
    expect(applied.map((f) => f.name)).toEqual([FILE, ...USES_IT]);
    expect(existing.psql(`select price_id is null from platform.signups`)).toBe('t');
    const picture = existing.psql(PICTURE);
    expect(picture).toContain('plan_prices_in_use_key');
    expect(picture).toContain('tenant_prices_open_key');
    expect(picture).toContain('TRIGGER tenant_prices_plan_left AFTER UPDATE OF plan_key');
    expect(picture).toContain('FUNCTION platform_api.tenant_price_may_change');
    expect(picture).toBe(fresh.psql(PICTURE));
  },
  2 * SCRATCH_TIMEOUT_MS,
);
