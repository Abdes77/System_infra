// pnpm perf:seed: the K3 volume data set on database `erp_perf` (docs/SPEC.md K3): 1,000 small
// tenants with 200 records each and one tenant with 2,000,000 records of one json-storage
// type with eight fields. Rows are written with INSERT ... SELECT ... FROM generate_series,
// one transaction per batch, the tenant set with set_config('app.tenant_id', ..., true);
// COPY FROM is refused on tables with forced row-level security. After a tenant's rows, its
// index entries (tenant.record_index) are written by one INSERT ... SELECT per indexed field,
// built from `indexValueSql` and `indexColumnOf` of the record store, and a ready state row per
// field is added (tenant.record_index_fields). Skips the work when the
// marker row says it is done. Tools only; run as the table owner (erp_migrator).
//
// The data set is written in the old layout (`tenant.records`, `tenant.record_index`) and moved
// by the real online step (T02BS18): before a fresh seed writes rows, `resetSplit` sets the
// records default of `erp_perf` to `legacy`, empties the split tables and the state, dirty and
// counts tables, and clears the progress of the online step `0250_records_split`, so the next
// `pnpm db:online --target perf` moves every tenant again. `pnpm perf:seed --resplit` does only
// that reset on a seeded data set (its old tables keep their rows and entries), so the next
// `pnpm kpi:k3` measures a split (KS2) without seeding again.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { newId } from '../../packages/db/src/id.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import {
  COLUMN_CAST,
  type IndexColumn,
  indexColumnOf,
  indexValueSql,
} from '../../packages/records/src/store/index-entries.ts';
import { psql } from '../db/lib.mjs';
import { isMain } from '../kpi/lib.mjs';
import {
  BATCH_ROWS,
  BIG_TENANT_RECORDS,
  INDEXED_KEYS,
  MARKER_ID,
  migratorUrl,
  type PerfState,
  RECORDS_PER_SMALL_TENANT,
  SMALL_TENANTS,
  schemaOf,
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

/** The ids of the three indexed fields of the perf type. */
function indexedIds(state: PerfState): string[] {
  const type = schemaOf(state).types[0];
  return INDEXED_KEYS.map((k) => type?.fields.find((f) => f.key === k)?.id as string);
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

const VALUE_COLUMNS = Object.keys(COLUMN_CAST) as IndexColumn[];

/**
 * One INSERT ... SELECT that writes the index entries of one indexed field (`status`, `amount`
 * or `day`) of every live record of the type, for the tenant of the transaction ($1). The value
 * expression and the column are the record store's (`indexValueSql`, `indexColumnOf`); a record
 * without a value gets no entry, as `maintainIndex` writes it.
 */
export function entrySql(state: PerfState, key: (typeof INDEXED_KEYS)[number]): string {
  const type = schemaOf(state).types[0];
  const field = type?.fields.find((f) => f.key === key);
  if (!type || !field) throw new Error(`the perf type has no field ${key}`);
  const own = indexColumnOf(field);
  if (own === null) throw new Error(`field ${key} has a type the index does not keep`);
  const value = indexValueSql(type, field);
  const values = VALUE_COLUMNS.map((c) => (c === own ? value : `null::${COLUMN_CAST[c]}`));
  return `
    insert into tenant.record_index (tenant_id, type_id, record_id, field_id, ${VALUE_COLUMNS.join(', ')})
    select r.tenant_id, r.type_id, r.id, '${field.id}'::uuid, ${values.join(', ')}
      from tenant.records r
     where r.tenant_id = $1::uuid and r.type_id = '${type.id}'::uuid and r.deleted_at is null
       and ${value} is not null`;
}

/** The ready state rows of the indexed fields for the tenant of the transaction ($1). */
export function stateRowsSql(state: PerfState): string {
  const type = schemaOf(state).types[0];
  const ids = INDEXED_KEYS.map((k) => type?.fields.find((f) => f.key === k)?.id as string);
  for (const id of ids) if (!UUID.test(id ?? '')) throw new Error(`not a UUID: ${id}`);
  return `
    insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
    select $1::uuid, '${state.typeId}'::uuid, f.id, true, now()
      from unnest(array[${ids.map((id) => `'${id}'`).join(',')}]::uuid[]) as f(id)`;
}

/** The online step that moves the records, and the job cursor of its tenant walk (online.ts). */
export const SPLIT_STEP_ID = '0250_records_split';
export const SPLIT_CURSOR = `online:meta:${SPLIT_STEP_ID}`;
/** The tables a resplit empties: the split home, the state rows, the noted ids and the counts. */
export const RESPLIT_TABLES = [
  'tenant.records_v2',
  'tenant.record_index_v2',
  'tenant.storage_state',
  'tenant.records_copy_dirty',
  'tenant.record_counts',
] as const;

/**
 * The statements of the reset, in order: the records default `legacy`, the tables of
 * `RESPLIT_TABLES` emptied, the online step's row and its tenant cursor removed (a step without
 * a row runs from the start; a walk without a cursor starts at the first tenant).
 */
export function resetSplitStatements(): { text: string; params: string[] }[] {
  return [
    {
      text: `insert into storage.defaults (key, value, updated_at) values ('records', 'legacy', now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
      params: [],
    },
    { text: `truncate ${RESPLIT_TABLES.join(', ')}`, params: [] },
    { text: 'delete from meta.online_steps where id = $1', params: [SPLIT_STEP_ID] },
    { text: 'delete from platform.job_cursors where name = $1', params: [SPLIT_CURSOR] },
  ];
}

/**
 * Puts the data set of `sql` (a migrator connection to `erp_perf`, one database for platform and
 * tenant tables) back before the split, in one transaction. The old tables are not touched.
 */
export async function resetSplit(sql: postgres.Sql): Promise<void> {
  await sql.begin(async (tx) => {
    for (const s of resetSplitStatements()) await tx.unsafe(s.text, s.params);
  });
}

/** `pnpm perf:seed --resplit`: the reset alone, on a seeded `erp_perf`. */
async function resplit(): Promise<void> {
  const existing = psql('select datname from pg_database').split('\n');
  if (!existing.includes('erp_perf')) {
    throw new Error('--resplit: database erp_perf does not exist; run pnpm perf:seed first');
  }
  run('pnpm', ['db:migrate', '--target', 'perf']);
  const sql = connect(migratorUrl());
  try {
    const exists = await sql.unsafe(`select to_regclass('perf_seed.marker') as t`);
    const found = exists[0]?.t
      ? await sql.unsafe(`select 1 from perf_seed.marker where id = $1`, [MARKER_ID])
      : [];
    if (!found[0]) {
      throw new Error('--resplit: the data set is not seeded (no marker row); run pnpm perf:seed');
    }
    await resetSplit(sql);
    console.log(
      `perf:seed: --resplit: records default legacy, ${RESPLIT_TABLES.join(', ')} emptied, progress of ${SPLIT_STEP_ID} cleared`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--resplit')) {
    await resplit();
    return;
  }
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
        const records = await tx.unsafe(`select count(*)::int as n from tenant.records`);
        // The entries of the three fields, each as many as there are records (every seeded
        // record has a value for each), and a ready state row for each.
        const entries = await tx.unsafe(
          `select count(*) filter (where field_id = any($1::uuid[]))::int as n,
                  count(distinct field_id) filter (where field_id = any($1::uuid[]))::int as fields
             from tenant.record_index where type_id = $2::uuid`,
          [indexedIds(old) as never, old.typeId],
        );
        const ready = await tx.unsafe(
          `select count(*)::int as n from tenant.record_index_fields
            where type_id = $1::uuid and ready and field_id = any($2::uuid[])`,
          [old.typeId, indexedIds(old) as never],
        );
        return {
          records: records[0]?.n,
          entries: entries[0]?.n,
          fields: entries[0]?.fields,
          ready: ready[0]?.n,
        };
      });
      const kept = INDEXED_KEYS.length;
      if (
        counted.records === old.bigRecords &&
        counted.fields === kept &&
        counted.entries === old.bigRecords * kept &&
        counted.ready === kept
      ) {
        console.log(`perf:seed: already done (${old.bigRecords} records), nothing to do`);
        return;
      }
      console.log('perf:seed: the marker is there but the rows or entries are not; seeding again');
    }

    // A fresh start: whatever an interrupted run left is removed first. The rows go to the old
    // tables, so the default is `legacy` before any is written, and the split starts over.
    const started = Date.now();
    await resetSplit(sql);
    await sql.unsafe('truncate tenant.records, tenant.record_index, tenant.record_index_fields');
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

    // A tenant's entries: one statement per indexed field (one transaction each for the big
    // tenant, one for all three of a small tenant), then the ready state rows.
    const entrySqls = INDEXED_KEYS.map((k) => entrySql(state, k));
    const stateSql = stateRowsSql(state);
    const writeEntries = async (tenantId: string, together: boolean): Promise<void> => {
      const groups = together ? [entrySqls] : entrySqls.map((q) => [q]);
      for (const group of groups) {
        await sql.begin(async (tx) => {
          await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
          for (const q of group) await tx.unsafe(q, [tenantId] as never[]);
        });
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await tx.unsafe(stateSql, [tenantId] as never[]);
      });
    };

    for (let from = 1; from <= BIG_TENANT_RECORDS; from += BATCH_ROWS) {
      const to = Math.min(from + BATCH_ROWS - 1, BIG_TENANT_RECORDS);
      await insertRows(state.bigTenantId, from, to);
      console.log(
        `perf:seed: big tenant ${to}/${BIG_TENANT_RECORDS} (${Math.round((Date.now() - started) / 1000)} s)`,
      );
    }
    await writeEntries(state.bigTenantId, false);
    console.log(`perf:seed: big tenant entries (${Math.round((Date.now() - started) / 1000)} s)`);
    // A small tenant is one transaction of its own: the row-level policy allows one tenant
    // per transaction, so its 200 rows cannot share a batch with another tenant's.
    for (let i = 0; i < state.smallTenantIds.length; i++) {
      await insertRows(state.smallTenantIds[i] as string, 1, RECORDS_PER_SMALL_TENANT);
      await writeEntries(state.smallTenantIds[i] as string, true);
      if ((i + 1) % 100 === 0) console.log(`perf:seed: small tenants ${i + 1}/${SMALL_TENANTS}`);
    }

    await sql.unsafe('vacuum (analyze) tenant.records');
    await sql.unsafe('vacuum (analyze) tenant.record_index');
    await sql.unsafe('vacuum (analyze) tenant.record_index_fields');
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

if (isMain(import.meta.url)) {
  try {
    await main();
  } catch (e) {
    console.error(`perf:seed: ${(e as Error).message}`);
    process.exit(1);
  }
}
