// pnpm perf:seed: the K3 volume data set on database `erp_perf` (docs/SPEC.md K3): 1,000 small
// tenants with 200 records each and one tenant with 2,000,000 records of one json-storage
// type with eight fields. Rows are written with INSERT ... SELECT ... FROM generate_series,
// one transaction per batch, the tenant set with set_config('app.tenant_id', ..., true);
// COPY FROM is refused on tables with forced row-level security. Skips the work when the
// marker row says it is done. Tools only; run as the table owner (erp_migrator).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '../../packages/db/src/id.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { psql } from '../db/lib.mjs';
import {
  BATCH_ROWS,
  BIG_TENANT_RECORDS,
  MARKER_ID,
  migratorUrl,
  type PerfState,
  RECORDS_PER_SMALL_TENANT,
  SMALL_TENANTS,
  USER_COUNT,
} from './model.ts';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLAIN = /^[a-z][a-z0-9_]*$/;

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
    console.log('perf:seed: created database erp_perf');
  }
  run('pnpm', ['db:migrate', '--target', 'perf']);
}

const arrayLiteral = (ids: string[], check: RegExp): string => {
  for (const id of ids) if (!check.test(id)) throw new Error(`not a plain id: ${id}`);
  return `array[${ids.map((id) => `'${id}'`).join(',')}]::text[]`;
};

function newState(): PerfState {
  return {
    bigTenantId: newId(),
    smallTenantIds: Array.from({ length: SMALL_TENANTS }, () => newId()),
    typeId: newId(),
    fields: {
      status: newId(),
      category: newId(),
      amount: newId(),
      price: newId(),
      day: newId(),
      moment: newId(),
      title: newId(),
      assignee: newId(),
    },
    statusOptions: Array.from({ length: 8 }, (_, i) => `status_${i + 1}`),
    categoryOptions: Array.from({ length: 9 }, (_, i) => `category_${i + 1}`),
    unusedCategory: 'category_archived',
    userIds: Array.from({ length: USER_COUNT }, () => newId()),
    bigRecords: BIG_TENANT_RECORDS,
    smallTenants: SMALL_TENANTS,
    perSmallTenant: RECORDS_PER_SMALL_TENANT,
    seededAt: new Date().toISOString(),
  };
}

/** One INSERT ... SELECT over generate_series(from, to) for the tenant of the transaction. */
function insertSql(state: PerfState): string {
  const f = state.fields;
  for (const id of [state.typeId, ...Object.values(f), ...state.userIds]) {
    if (!UUID.test(id)) throw new Error(`not a UUID: ${id}`);
  }
  const statuses = arrayLiteral(state.statusOptions, PLAIN);
  const categories = arrayLiteral(state.categoryOptions, PLAIN);
  const users = `array[${state.userIds.map((u) => `'${u}'`).join(',')}]::uuid[]`;
  // r(salt, m): a repeatable pseudo-random integer in [0, m) for row i.
  const r = (salt: number, m: number): string =>
    `((abs(hashtextextended(g.i::text, ${salt})) % ${m})::int)`;
  return `
    insert into tenant.records
      (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by, version, data)
    select $1::uuid, gen_random_uuid(), '${state.typeId}'::uuid,
           (${users})[1 + ${r(8, USER_COUNT)}], now(), (${users})[1 + ${r(8, USER_COUNT)}],
           now(), (${users})[1 + ${r(8, USER_COUNT)}], 1,
           jsonb_build_object(
             '${f.status}', (${statuses})[1 + ${r(1, state.statusOptions.length)}],
             '${f.category}', (${categories})[1 + ${r(2, state.categoryOptions.length)}],
             '${f.amount}', ${r(3, 10001)},
             '${f.price}', jsonb_build_object(
               'amount', 100 + ${r(4, 1000000)},
               'currency', case when ${r(5, 4)} = 0 then 'USD' else 'EUR' end),
             '${f.day}', to_char(date '2020-01-01' + ${r(6, 2200)}, 'YYYY-MM-DD'),
             '${f.moment}', to_char(timestamp '2020-01-01' + ${r(7, 2200 * 86400)} * interval '1 second',
                                    'YYYY-MM-DD"T"HH24:MI:SS".000Z"'),
             '${f.title}', 'Record ' || g.i,
             '${f.assignee}', (${users})[1 + ${r(8, USER_COUNT)}]
           )
    from generate_series($2::int, $3::int) as g(i)`;
}

async function main(): Promise<void> {
  ensureDatabase();
  const sql = connect(migratorUrl());
  try {
    await sql.unsafe('create schema if not exists perf_seed');
    await sql.unsafe(
      `create table if not exists perf_seed.marker (id text primary key, state jsonb not null, done_at timestamptz not null default now())`,
    );
    const found = await sql.unsafe(`select state from perf_seed.marker where id = $1`, [MARKER_ID]);
    if (found[0]) {
      const old = (
        typeof found[0].state === 'string' ? JSON.parse(found[0].state) : found[0].state
      ) as PerfState;
      const counted = await sql.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [old.bigTenantId]);
        return tx.unsafe(`select count(*)::int as n from tenant.records`);
      });
      if (counted[0]?.n === old.bigRecords) {
        console.log(`perf:seed: already done (${old.bigRecords} records), nothing to do`);
        return;
      }
      console.log('perf:seed: the marker is there but the rows are not; seeding again');
    }

    // A fresh start: whatever an interrupted run left is removed first.
    const started = Date.now();
    await sql.unsafe('truncate tenant.records');
    await sql.unsafe(`delete from perf_seed.marker`);
    await sql.unsafe(`delete from platform.tenant_domains where tenant_id in
      (select id from platform.tenants where subdomain like 'perf-%')`);
    await sql.unsafe(`delete from platform.tenants where subdomain like 'perf-%'`);

    const state = newState();
    await sql.unsafe(
      `insert into platform.plans (key, name) values ('perf', 'Performance data set')
       on conflict (key) do nothing`,
    );
    const tenantIds = [state.bigTenantId, ...state.smallTenantIds];
    const subdomains = [
      'perf-big',
      ...state.smallTenantIds.map((_, i) => `perf-${String(i + 1).padStart(4, '0')}`),
    ];
    await sql.unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select t.id, 'Perf ' || t.sub, t.sub, 'active', d.region, d.id, 'perf'
         from unnest($1::uuid[], $2::text[]) as t(id, sub), platform.databases d
        where d.id = 'main'`,
      [tenantIds as never, subdomains as never],
    );
    console.log(`perf:seed: ${tenantIds.length} tenants created`);

    const sqlText = insertSql(state);
    const insertRows = (tenantId: string, from: number, to: number): Promise<unknown> =>
      sql.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await tx.unsafe(sqlText, [tenantId, from, to] as never[]);
      });

    for (let from = 1; from <= BIG_TENANT_RECORDS; from += BATCH_ROWS) {
      const to = Math.min(from + BATCH_ROWS - 1, BIG_TENANT_RECORDS);
      await insertRows(state.bigTenantId, from, to);
      console.log(
        `perf:seed: big tenant ${to}/${BIG_TENANT_RECORDS} (${Math.round((Date.now() - started) / 1000)} s)`,
      );
    }
    // A small tenant is one transaction of its own: the row-level policy allows one tenant
    // per transaction, so its 200 rows cannot share a batch with another tenant's.
    for (let i = 0; i < state.smallTenantIds.length; i++) {
      await insertRows(state.smallTenantIds[i] as string, 1, RECORDS_PER_SMALL_TENANT);
      if ((i + 1) % 100 === 0) console.log(`perf:seed: small tenants ${i + 1}/${SMALL_TENANTS}`);
    }

    await sql.unsafe('vacuum (analyze) tenant.records');
    await sql.unsafe('analyze platform.tenants');
    await sql.unsafe(`insert into perf_seed.marker (id, state) values ($1, $2::text::jsonb)`, [
      MARKER_ID,
      JSON.stringify(state),
    ]);
    console.log(`perf:seed: done in ${Math.round((Date.now() - started) / 1000)} s`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  await main();
} catch (e) {
  console.error(`perf:seed: ${(e as Error).message}`);
  process.exit(1);
}
