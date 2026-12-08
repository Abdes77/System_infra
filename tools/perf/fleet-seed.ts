// pnpm perf:fleet-seed --tenants <level>: the KF1 fleet on database `erp_perf`
// (docs/design/part-11.md section 9). Makes sure `erp_perf` exists and is migrated, then tops
// `platform.tenants` up to the level with fleet tenants: platform rows and usage rows only, no
// tenant data. Fleet tenants have subdomains `fleet-<n>` (five digits), a `tenant_domains` row
// `fleet-<n>.localhost` (one in fifty also a custom hostname), names from a small word list,
// `created_at` spread over two years, one in ten closed, the plans of `platform.plans`
// (`fleet-basic` and `fleet-pro` are created when missing), database `main` and its region, and
// `api_calls` usage on some of the last 14 days for four in five of them. Written as
// erp_migrator in one transaction of a few INSERT ... SELECT ... FROM generate_series
// statements; ids come from newId(). `pnpm kpi:fleet` removes all of it again (fleet.mjs).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '../../packages/db/src/id.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { psql } from '../db/lib.mjs';
import { migratorUrl } from './model.ts';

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

function levelOf(argv: string[]): number {
  const i = argv.indexOf('--tenants');
  const level = Number(i >= 0 ? argv[i + 1] : Number.NaN);
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    throw new Error(`usage: pnpm perf:fleet-seed --tenants <1..${MAX_LEVEL}>`);
  }
  return level;
}

const textArray = (words: string[]): string =>
  `array[${words.map((w) => `'${w.replaceAll("'", "''")}'`).join(',')}]::text[]`;

async function main(): Promise<void> {
  const level = levelOf(process.argv.slice(2));
  ensureDatabase();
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
      const [count] = await tx.unsafe<{ total: number; last: number }[]>(
        `select count(*)::int as total,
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
                case when s.n % 10 = 3 then 'closed' else 'active' end,
                d.region, d.id,
                p.keys[1 + (s.n / 7) % cardinality(p.keys)],
                c.at,
                case when s.n % 10 = 3 then least(now(), c.at + interval '30 days') end
           from generate_series($2::int, $3::int) as s(n)
          cross join p cross join d
          cross join lateral (
            select now() - make_interval(secs => (s.n::bigint * 7919) % (730 * 86400))
                         - (s.n % 997) * interval '1 microsecond' as at) c`,
        [ids as never, first, first + need - 1],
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
      return need;
    });
    await sql.unsafe('analyze platform.tenants');
    await sql.unsafe('analyze platform.tenant_domains');
    await sql.unsafe('analyze platform.usage_daily');
    console.log(
      `perf:fleet-seed: ${added} fleet tenants added, ${level} tenants in all (${Date.now() - started} ms)`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  await main();
} catch (e) {
  console.error(`perf:fleet-seed: ${(e as Error).message}`);
  process.exit(1);
}
