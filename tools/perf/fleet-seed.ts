// pnpm perf:fleet-seed --tenants <level>: the fleet of KF1 and KF2 on database `erp_perf`
// (docs/design/part-11.md section 9). Makes sure `erp_perf` exists and is migrated, then tops
// `platform.tenants` up to the level with fleet tenants. Fleet tenants have subdomains `fleet-<n>`
// (five digits), a `tenant_domains` row `fleet-<n>.localhost` (one in fifty also a custom
// hostname), names from a small word list, `created_at` spread over two years, one in ten closed,
// the plans of `platform.plans` (`fleet-basic` and `fleet-pro` are created when missing), database
// `main` and its region, `api_calls` usage on some of the last 14 days for four in five of them,
// and a `platform.tenant_health` snapshot (five in seven `ok`, one `watch`, one `bad`) for the
// `health` filter of `tenants.list`. Written as erp_migrator in one transaction of a few
// INSERT ... SELECT ... FROM generate_series statements; ids come from newId().
//
// Every fleet tenant also gets a real published configuration (T11DS05b), so the health pass's
// `getPublished` loads a document per tenant: the lowest-numbered fleet tenant is provisioned the
// way `provision` (packages/server/src/provision.ts) writes a new tenant's first version
// (`commitVersion` through `getTenantDb`, source `provision`, pinned to the newest `crm` template,
// rows form), and the config store's rows of that tenant are copied to every other fleet tenant by
// INSERT ... SELECT with `tenant_id` replaced (as the database superuser, since row-level security
// binds erp_migrator to one tenant). The `crm` template is published into `erp_perf` once by the
// seed's own `seedTemplate` and stays there: a published template version is never deleted.
// `pnpm kpi:fleet` removes the rest of it again (fleet.mjs).
//
// `--template <key>[@<version>]` (KF3, T11ES05b, `pnpm kpi:rollout`): the fleet is pinned to that
// published template version (default its newest) instead of `crm`: the reference tenant's first
// version, so every copied configuration, and every health snapshot (`pins`), so the rollout's
// pins pre-filter sees the real pin. The template must already
// be published (the seed publishes only `crm`). With it, `--tenants` counts the fleet tenants
// only, none is closed, and the lowest-numbered one gets the feature `staff`
// (`tenant_overrides`), the tenant number one of a rollout.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_SCHEMA_VERSION } from '../../packages/config/src/index.ts';
import {
  commitVersion,
  getPublished,
  layerRefsOf,
  MissingLayerError,
} from '../../packages/config/src/server/index.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb, platformApi } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { psql } from '../db/lib.mjs';
import { connectSeed } from '../seed/connect.mjs';
import { seedTemplate, templatesDir } from '../seed/templates.mjs';
import { migratorUrl, usePerfEnv } from './model.ts';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');

/** The `application_name` of the seed's connection: an interrupted run's cleanup ends it. */
const FLEET_SEED_APP = 'erp-fleet-seed';
/** Digits of the zero-padded number of a fleet subdomain. */
const WIDTH = 5;
const MAX_LEVEL = 10 ** WIDTH - 1;

const ADJECTIVES = [
  'Amber',
  'Bright',
  'Copper',
  'Daring',
  'Eastern',
  'Golden',
  'Hidden',
  'Iron',
  'Lunar',
  'Maple',
  'Northern',
  'Silver',
];
const NOUNS = [
  'Anchor',
  'Bakery',
  'Consulting',
  'Dental',
  'Electric',
  'Foods',
  'Garden',
  'Holdings',
  'Logistics',
  'Media',
  'Studio',
  'Works',
];
const SUFFIXES = ['Ltd', 'GmbH', 'Oy', 'AB', 'Inc', 'and Sons'];

function run(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed with ${r.status}`);
}

/** Creates `erp_perf` (owner erp_migrator) when it is missing, then migrates it. */
function ensureDatabase(): void {
  run('node', ['tools/db/ensure.mjs']);
  const existing = psql('select datname from pg_database').split('\n');
  if (!existing.includes('erp_perf')) {
    psql('create database erp_perf owner erp_migrator');
    console.log('perf:fleet-seed: created database erp_perf');
  }
  run('pnpm', ['db:migrate', '--target', 'perf']);
}

/** The `--template <key>[@<version>]` option, or null for the `crm` fleet of KF1 and KF2. */
export function templateOf(argv: string[]): { key: string; version: number | null } | null {
  const i = argv.indexOf('--template');
  if (i < 0) return null;
  const m = /^([a-z][a-z0-9_]{0,39})(?:@([1-9][0-9]{0,8}))?$/.exec(argv[i + 1] ?? '');
  if (!m?.[1]) throw new Error('usage: --template <key>[@<version>]');
  return { key: m[1], version: m[2] === undefined ? null : Number(m[2]) };
}

function levelOf(argv: string[]): number {
  const i = argv.indexOf('--tenants');
  const level = Number(i >= 0 ? argv[i + 1] : Number.NaN);
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    throw new Error(`usage: pnpm perf:fleet-seed --tenants <1..${MAX_LEVEL}>`);
  }
  return level;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The fleet tenants by their number: `fleet-<n>` of five digits. */
const FLEET_TENANTS = `select t.id from platform.tenants t where t.subdomain ~ '^fleet-[0-9]+$'`;
/** The config store's tables of a tenant (packages/config/src/server), with their columns. */
const CONFIG_TABLES: Record<string, string[]> = {
  config_state: [
    'published_version',
    'draft',
    'draft_pins',
    'draft_base_version',
    'draft_rev',
    'draft_updated_by',
    'draft_updated_at',
    'storage',
  ],
  config_versions: ['version', 'doc', 'pins', 'source', 'note', 'created_by', 'created_at'],
  config_object_revs: ['object_id', 'from_version', 'format', 'entry'],
  config_draft_entries: ['object_id', 'format', 'entry'],
};

interface Pin {
  templateId: string;
  version: number;
}

/**
 * The pin of `--template`: the template of that key, already published in `erp_perf`, at the
 * version given or its newest.
 */
async function templatePin(option: { key: string; version: number | null }): Promise<Pin> {
  const api = platformApi('admin');
  const newest = await api.latest_template(option.key);
  if (!newest) throw new Error(`the template ${option.key} is not published in erp_perf`);
  if (option.version === null) return { templateId: newest.templateId, version: newest.version };
  const pin = { templateId: newest.templateId, version: option.version };
  await layerRefsOf([pin], { role: 'admin' }).catch((error: unknown) => {
    if (!(error instanceof MissingLayerError)) throw error;
    throw new Error(`the template ${option.key} has no version ${option.version}`);
  });
  return pin;
}

/**
 * The `crm` template in `erp_perf` (published by the seed's `seedTemplate` as erp_admin when it is
 * missing or differs) and the pin of its newest version.
 */
async function crmPin(): Promise<Pin> {
  const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
  try {
    const conn = {
      query: async (text: string, params: unknown[] = []) =>
        (await sql.unsafe(text, params as never[])).map((r: Record<string, unknown>) => ({ ...r })),
    };
    await seedTemplate(
      conn,
      { userId: null, staffId: null, requestId: 'perf-fleet-seed' },
      join(templatesDir, 'crm'),
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
  const crm = await platformApi('admin').latest_template('crm');
  if (!crm) throw new Error('the crm template is not published in erp_perf');
  return { templateId: crm.templateId, version: crm.version };
}

/**
 * Gives every fleet tenant a published configuration: the reference tenant (the lowest-numbered
 * fleet tenant) gets its first version as `provision` writes it, then its config rows are copied
 * to every fleet tenant that has none. Returns how many tenants got a copy.
 */
async function seedConfigs(sql: ReturnType<typeof connect>, pin: Pin | null): Promise<number> {
  const [ref] = await sql.unsafe<{ id: string }[]>(`${FLEET_TENANTS} order by t.subdomain limit 1`);
  if (!ref) return 0;
  if (!UUID.test(ref.id)) throw new Error('the reference tenant has no uuid');
  const db = getTenantDb(ref.id, 'client');
  if (!(await getPublished(db))) {
    await commitVersion(
      db,
      { userId: null, staffId: null, requestId: 'perf-fleet-seed' },
      {
        source: 'provision',
        expectedVersion: null,
        pins: [pin ?? (await crmPin())],
        doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
        storage: 2,
      },
    );
  }
  const published = await getPublished(db);
  if (!published) throw new Error('the reference tenant has no configuration');
  // The copies carry the reference's pins: a fleet seeded for another template is refused, never
  // mixed (an interrupted run's fleet is removed by the KPI command first).
  if (
    pin &&
    !published.pins.some((p) => p.templateId === pin.templateId && p.version === pin.version)
  ) {
    throw new Error('the fleet tenants carry another template: remove the fleet first');
  }
  const missing = `${FLEET_TENANTS} and t.id <> '${ref.id}'::uuid
     and not exists (select 1 from tenant.config_state c where c.tenant_id = t.id)`;
  const copies = Object.entries(CONFIG_TABLES)
    .map(
      ([table, columns]) =>
        `insert into tenant.${table} (tenant_id, ${columns.join(', ')})
         select m.id, ${columns.map((c) => `r.${c}`).join(', ')}
           from tmp_fleet_missing m
          cross join tenant.${table} r
          where r.tenant_id = '${ref.id}'::uuid;`,
    )
    .join('\n');
  // One transaction as the superuser: the tenants without a configuration are fixed first, so
  // every table gets the same tenants.
  const out = psql(
    `begin;
     create temporary table tmp_fleet_missing on commit drop as ${missing};
     ${copies}
     select count(*) from tmp_fleet_missing;
     commit;
     analyze tenant.config_state;
     analyze tenant.config_versions;`,
    { db: 'erp_perf' },
  );
  return Number(
    out
      .split('\n')
      .filter((l: string) => /^\d+$/.test(l))
      .pop() ?? 0,
  );
}

const textArray = (words: string[]): string =>
  `array[${words.map((w) => `'${w.replaceAll("'", "''")}'`).join(',')}]::text[]`;

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const level = levelOf(argv);
  const template = templateOf(argv);
  ensureDatabase();
  usePerfEnv();
  const pin = template ? await templatePin(template) : null;
  const sql = connect(migratorUrl());
  try {
    await sql.unsafe(`set application_name = '${FLEET_SEED_APP}'`);
    const started = Date.now();
    const added = await sql.begin(async (tx) => {
      // One run at a time: a second one waits instead of numbering the same tenants.
      await tx.unsafe(`select pg_advisory_xact_lock(hashtextextended('erp-fleet-seed', 0))`);
      await tx.unsafe(
        `insert into platform.plans (key, name) values
           ('fleet-basic', 'Fleet Basic'), ('fleet-pro', 'Fleet Pro')
         on conflict (key) do nothing`,
      );
      // With `--template` the level counts the fleet tenants only.
      const [count] = await tx.unsafe<{ total: number; last: number }[]>(
        `select (count(*) filter (where ${pin ? `subdomain ~ '^fleet-[0-9]+$'` : 'true'}))::int as total,
                coalesce(max(substr(subdomain, 7)::int)
                  filter (where subdomain ~ '^fleet-[0-9]+$'), 0)::int as last
           from platform.tenants`,
      );
      const need = level - (count?.total ?? 0);
      if (need <= 0) return 0;
      const first = (count?.last ?? 0) + 1;
      if (first + need - 1 > MAX_LEVEL) throw new Error('fleet numbers would exceed five digits');
      const ids = Array.from({ length: need }, () => newId());

      // n numbers the fleet tenant; the words, the plan, the status and the time follow from it.
      await tx.unsafe(
        `with p as (select array_agg(key order by key) as keys from platform.plans),
              d as (select id, region from platform.databases where id = 'main')
         insert into platform.tenants
           (id, name, subdomain, status, region, database_id, plan_key, created_at, closed_at)
         select ($1::uuid[])[s.n - $2 + 1],
                (${textArray(ADJECTIVES)})[1 + s.n % ${ADJECTIVES.length}] || ' ' ||
                  (${textArray(NOUNS)})[1 + (s.n / ${ADJECTIVES.length}) % ${NOUNS.length}] || ' ' ||
                  (${textArray(SUFFIXES)})[1 + (s.n / ${ADJECTIVES.length * NOUNS.length}) % ${SUFFIXES.length}],
                'fleet-' || lpad(s.n::text, ${WIDTH}, '0'),
                case when s.n % 10 = 3 and not $4::bool then 'closed' else 'active' end,
                d.region, d.id,
                p.keys[1 + (s.n / 7) % cardinality(p.keys)],
                c.at,
                case when s.n % 10 = 3 and not $4::bool then least(now(), c.at + interval '30 days') end
           from generate_series($2::int, $3::int) as s(n)
          cross join p cross join d
          cross join lateral (
            select now() - make_interval(secs => (s.n::bigint * 7919) % (730 * 86400))
                         - (s.n % 997) * interval '1 microsecond' as at) c`,
        [ids as never, first, first + need - 1, pin !== null],
      );
      const fleetFrom = `from platform.tenants t
          where t.subdomain ~ '^fleet-[0-9]+$' and substr(t.subdomain, 7)::int >= $1`;
      await tx.unsafe(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         select t.subdomain || '.localhost', t.id, 'subdomain', 'active', t.created_at
           ${fleetFrom}
         union all
         select t.subdomain || '-shop.example.test', t.id, 'custom', 'active', t.created_at
           ${fleetFrom} and substr(t.subdomain, 7)::int % 50 = 0`,
        [first],
      );
      await tx.unsafe(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         select t.id, (now() at time zone 'utc')::date - g.d, 'api_calls',
                1 + (substr(t.subdomain, 7)::int * 31 + g.d * 17) % 500
           from platform.tenants t cross join generate_series(0, 13) as g(d)
          where t.subdomain ~ '^fleet-[0-9]+$' and substr(t.subdomain, 7)::int >= $1
            and substr(t.subdomain, 7)::int % 5 <> 0
            and (substr(t.subdomain, 7)::int + g.d) % 3 = 0`,
        [first],
      );
      // The snapshot the `health` filter of `tenants.list` reads; the health pass rewrites it.
      // With `--template` it carries the pin every fleet tenant's configuration gets.
      await tx.unsafe(
        `insert into platform.tenant_health
           (tenant_id, refreshed_at, state, reasons, pins)
         select t.id, now(), s.state, s.reasons::jsonb, $2::text::jsonb
           from platform.tenants t
          cross join lateral (
            select case substr(t.subdomain, 7)::int % 7 when 5 then 'watch' when 6 then 'bad'
                        else 'ok' end as state,
                   case substr(t.subdomain, 7)::int % 7 when 5 then '[{"code":"inactive"}]'
                        when 6 then '[{"code":"jobs_failing","value":12}]' else '[]' end as reasons) s
          where t.subdomain ~ '^fleet-[0-9]+$' and substr(t.subdomain, 7)::int >= $1`,
        [first, JSON.stringify(pin ? [pin] : [])],
      );
      if (pin) {
        // Tenant number one of a rollout: the lowest-numbered fleet tenant has the feature `staff`.
        await tx.unsafe(
          `insert into platform.tenant_overrides (tenant_id, features)
           select t.id, '{"staff": true}'::jsonb from platform.tenants t
            where t.subdomain ~ '^fleet-[0-9]+$'
            order by t.subdomain limit 1
           on conflict (tenant_id) do nothing`,
        );
      }
      return need;
    });
    await sql.unsafe('analyze platform.tenants');
    await sql.unsafe('analyze platform.tenant_domains');
    await sql.unsafe('analyze platform.usage_daily');
    await sql.unsafe('analyze platform.tenant_health');
    const configured = await seedConfigs(sql, pin);
    console.log(
      `perf:fleet-seed: ${added} fleet tenants added, ${level} ${pin ? 'fleet tenants' : 'tenants in all'}, ${configured} configurations copied (${Date.now() - started} ms)`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  await main();
  // The tenant database pools of `getTenantDb` stay open; the work is done.
  process.exit(0);
} catch (e) {
  console.error(`perf:fleet-seed: ${(e as Error).message}`);
  process.exit(1);
}
