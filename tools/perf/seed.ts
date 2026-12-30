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
//
// `pnpm perf:seed --tenant <subdomain> --records <n>` (T11FS15a) adds one tenant of `n` records of
// the K3 type to a seeded, split data set, written straight into the split tables with its index
// entries, its ready state rows and its `tenant.storage_state` row: what the online step leaves of
// the K3 tenant. It is put in another part of the split tables than the K3 tenant and touches no
// row of the K3 data set or its marker. A tenant of that subdomain that is there is reported, not
// doubled; one an interrupted seed left half written is emptied and written again.
// `pnpm kpi:lifecycle` deletes and removes such tenants. `pnpm kpi:move` (tools/kpi/move.mjs) writes
// its big tenant with the same `seedTenant` into the target `multi`, which has no K3 tenant to follow:
// it gives a `SeedPlace`, and `seedHistory` then adds the log rows that many records leave.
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
  LAYOUT_SQL,
  MARKER_ID,
  migratorUrl,
  type PerfState,
  partOf,
  RECORDS_PER_SMALL_TENANT,
  readMarker,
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

/** A new data set: fresh ids, the options of the K3 type. */
export function newState(): PerfState {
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

/** The tables the seed writes: the old ones for the K3 data set, the split ones for `--tenant`. */
export type SeedLayout = 'legacy' | 'split';
const SEED_TABLES: Record<SeedLayout, { records: string; index: string }> = {
  legacy: { records: 'tenant.records', index: 'tenant.record_index' },
  split: { records: 'tenant.records_v2', index: 'tenant.record_index_v2' },
};

/** One INSERT ... SELECT over generate_series(from, to) for the tenant of the transaction. */
function insertSql(state: PerfState, layout: SeedLayout = 'legacy'): string {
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
    insert into ${SEED_TABLES[layout].records}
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
export function entrySql(
  state: PerfState,
  key: (typeof INDEXED_KEYS)[number],
  layout: SeedLayout = 'legacy',
): string {
  const type = schemaOf(state).types[0];
  const field = type?.fields.find((f) => f.key === key);
  if (!type || !field) throw new Error(`the perf type has no field ${key}`);
  const own = indexColumnOf(field);
  if (own === null) throw new Error(`field ${key} has a type the index does not keep`);
  const value = indexValueSql(type, field);
  const values = VALUE_COLUMNS.map((c) => (c === own ? value : `null::${COLUMN_CAST[c]}`));
  return `
    insert into ${SEED_TABLES[layout].index} (tenant_id, type_id, record_id, field_id, ${VALUE_COLUMNS.join(', ')})
    select r.tenant_id, r.type_id, r.id, '${field.id}'::uuid, ${values.join(', ')}
      from ${SEED_TABLES[layout].records} r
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

const K3_SUBDOMAIN = /^perf-(big|\d{4})$/;
const TENANT_USAGE = `usage: pnpm perf:seed --tenant perf-<name> --records <1..${BIG_TENANT_RECORDS}>`;

/**
 * The `--tenant <subdomain> --records <n>` options, or null without them. The subdomain starts
 * with `perf-`, so a fresh seed of the K3 data set removes the tenant too, and is not one of the
 * data set's own.
 */
export function tenantArgs(argv: string[]): { subdomain: string; records: number } | null {
  const optionOf = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : (argv[i + 1] ?? '');
  };
  const subdomain = optionOf('--tenant');
  const count = optionOf('--records');
  if (subdomain === undefined && count === undefined) return null;
  const records = /^[1-9]\d*$/.test(count ?? '') ? Number(count) : 0;
  if (records < 1 || records > BIG_TENANT_RECORDS) throw new Error(TENANT_USAGE);
  if (!/^perf-[a-z0-9-]{0,33}[a-z0-9]$/.test(subdomain ?? '')) throw new Error(TENANT_USAGE);
  if (K3_SUBDOMAIN.test(subdomain ?? '')) {
    throw new Error(`${subdomain} is a tenant of the K3 data set; ${TENANT_USAGE}`);
  }
  return { subdomain: subdomain as string, records };
}

/** A new tenant id whose rows go to another part of the split tables than those of `other`. */
async function idInAnotherPart(sql: postgres.Sql, other: string): Promise<string> {
  for (;;) {
    const id = newId();
    const [row] = await sql.unsafe(
      `select exists (
         select from pg_partitioned_table p, generate_series(0, 31) as r
          where p.partrelid = 'tenant.records_v2'::regclass
            and satisfies_hash_partition(p.partrelid, 32, r, $1::uuid)
            and satisfies_hash_partition(p.partrelid, 32, r, $2::uuid)) as same`,
      [id, other],
    );
    if (row?.same === false) return id;
  }
}

export interface SeededTenant {
  tenantId: string;
  /** The records the tenant holds. */
  records: number;
  /** False when a tenant of that subdomain was there already: nothing was written. */
  created: boolean;
}

/** Where the tenant is put. `platform`: a migrator connection to the platform database. */
export interface SeedPlace {
  platform: postgres.Sql;
  region: string;
  databaseId: string;
  planKey: string;
}

/** The place of the K3 tenant, whose platform and tenant tables are in one database. */
async function placeOfK3(sql: postgres.Sql, state: PerfState): Promise<SeedPlace> {
  const [row] = await sql.unsafe(
    `select region, database_id as "databaseId", plan_key as "planKey"
       from platform.tenants where id = $1::uuid`,
    [state.bigTenantId],
  );
  if (!row) throw new Error('--tenant: the K3 tenant is not there; run pnpm kpi:k3 first');
  return { ...(row as Omit<SeedPlace, 'platform'>), platform: sql };
}

/**
 * Adds the tenant `subdomain` with `records` records of the type of `state` in the split layout
 * (see the top of this file). `sql` is a migrator connection to the tenant database. The tenant's
 * `storage_state` row is written last: a tenant without one is a seed that was stopped.
 *
 * Without `given` the tenant follows the K3 tenant of `state`: its region, database and plan, and
 * the K3 tenant must be split. With it, `state` needs no tenant in the database: the tenant goes to
 * that place, and the database must keep its new tenants split.
 */
export async function seedTenant(
  sql: postgres.Sql,
  state: PerfState,
  { subdomain, records }: { subdomain: string; records: number },
  log: (line: string) => void = () => {},
  given?: SeedPlace,
): Promise<SeededTenant> {
  const inTenant = <T>(tenantId: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return fn(tx);
    }) as Promise<T>;

  const layout = await inTenant(state.bigTenantId, async (tx) => {
    const [row] = await tx.unsafe(LAYOUT_SQL, [state.bigTenantId]);
    return String(row?.value ?? 'none');
  });
  if (layout !== 'split') {
    // Of a tenant that is not there, `LAYOUT_SQL` answers the default of the database.
    throw new Error(
      given
        ? `the database "${given.databaseId}" keeps new tenants ${layout}, not split`
        : `--tenant: the K3 tenant is ${layout}, not split; run pnpm kpi:k3 first`,
    );
  }
  const place = given ?? (await placeOfK3(sql, state));

  const [found] = await place.platform.unsafe<{ id: string }[]>(
    'select id::text as id from platform.tenants where subdomain = $1',
    [subdomain],
  );
  if (found) {
    const held = await inTenant(found.id, async (tx) => {
      const [row] = await tx.unsafe(
        `select (select count(*)::int from tenant.records_v2 where tenant_id = $1::uuid) as n,
                exists (select from tenant.storage_state
                         where tenant_id = $1::uuid and key = 'records') as finished`,
        [found.id],
      );
      return row?.finished ? Number(row.n) : null;
    });
    if (held !== null) return { tenantId: found.id, records: held, created: false };
    log(`tenant ${subdomain} was left half written; writing it again`);
    await sql.unsafe('select tenant_fn.purge_tenant($1::uuid)', [found.id]);
  }

  const tenantId = found?.id ?? (await idInAnotherPart(sql, state.bigTenantId));
  if (!found) {
    const [placed] = await place.platform.unsafe<{ id: string }[]>(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'Perf ' || $2::text, $2::text, 'active', $3::text, $4::text, $5::text)
       returning database_id as id`,
      [tenantId, subdomain, place.region, place.databaseId, place.planKey],
    );
    // The placement trigger takes another database when this one accepts no tenant.
    if (placed?.id !== place.databaseId) {
      throw new Error(`the tenant was placed in "${placed?.id}", not in "${place.databaseId}"`);
    }
  }
  const rowsSql = insertSql(state, 'split');
  for (let from = 1; from <= records; from += BATCH_ROWS) {
    const to = Math.min(from + BATCH_ROWS - 1, records);
    await inTenant(tenantId, (tx) => tx.unsafe(rowsSql, [tenantId, from, to] as never[]));
    log(`tenant ${subdomain} ${to}/${records}`);
  }
  for (const key of INDEXED_KEYS) {
    await inTenant(tenantId, (tx) => tx.unsafe(entrySql(state, key, 'split'), [tenantId]));
  }
  const parts = await inTenant(tenantId, async (tx) => [
    await partOf(tx, 'tenant.records_v2', tenantId),
    await partOf(tx, 'tenant.record_index_v2', tenantId),
  ]);
  // As the seed and the K3 harness leave the tables they wrote: statistics and visibility.
  for (const part of parts) if (part) await sql.unsafe(`vacuum (analyze) ${part}`);
  await inTenant(tenantId, async (tx) => {
    await tx.unsafe(stateRowsSql(state), [tenantId]);
    await tx.unsafe(
      `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'records', 'split')`,
      [tenantId],
    );
  });
  return { tenantId, records, created: true };
}

/** The rows of `seedHistory` are from the last days, up to an hour ago; its old slice is older. */
export const HISTORY_DAYS = 5;
export const OLD_SLICE_DAYS = 10;
/** The old slice: one row for so many records. */
export const OLD_SLICE_EVERY = 10;

/** An id of UUID version 7 of the time `at`, the same for the same `salt`; both SQL. */
const idAt = (at: string, salt: string): string =>
  `(substr(replace(tenant_fn.uuid7_floor(${at})::text, '-', ''), 1, 12) || '7' ||
    substr(md5(${salt}), 1, 3) || '8' || substr(md5(${salt}), 4, 15))::uuid`;

/**
 * What the creation of the seeded records leaves, for the tenant of the transaction ($1), as seen at
 * the time $2, the same for every table, so that a run names the event it is of: one version,
 * one audit row, one event that is done, one run of a subscriber and one command per record, by the
 * name of the table. The commands and the runs also have an old slice (`OLD_SLICE_DAYS`), whose
 * events are gone: what the daily jobs delete.
 */
export function historySql(state: PerfState): Record<string, string> {
  if (!UUID.test(state.typeId)) throw new Error(`not a UUID: ${state.typeId}`);
  const at = `$2::timestamptz - interval '1 hour' - (r.i::float8 / r.n) * interval '${HISTORY_DAYS} days'`;
  const old = `$2::timestamptz - interval '${OLD_SLICE_DAYS} days' - r.i * interval '1 millisecond'`;
  const event = idAt('r.at', `'event ' || r.id`);
  const rows = `(select x.*, ${at.replaceAll('r.', 'x.')} as at from (
      select r.tenant_id, r.type_id, r.id, r.data, r.created_by, count(*) over () as n,
             row_number() over (order by r.id) as i
        from ${SEED_TABLES.split.records} r
       where r.tenant_id = $1::uuid and r.type_id = '${state.typeId}'::uuid
         and r.deleted_at is null) x) r`;
  const oldRows = `${rows} where r.i % ${OLD_SLICE_EVERY} = 0`;
  const command = `r.tenant_id, gen_random_uuid(), r.created_by, 'record.create', 'record',
             r.id::text, jsonb_build_object('typeId', r.type_id, 'id', r.id, 'version', 1)`;
  return {
    'tenant.record_versions': `
      insert into tenant.record_versions
        (tenant_id, type_id, record_id, version, action, changes, actor_user_id, at)
      select r.tenant_id, r.type_id, r.id, 1, 'create',
             (select jsonb_object_agg(d.key, jsonb_build_array(null, d.value))
                from jsonb_each(r.data) d), r.created_by, r.at
        from ${rows}`,
    'tenant.audit_log_v2': `
      insert into tenant.audit_log_v2
        (tenant_id, id, at, actor_user_id, action, object_kind, object_id, detail, request_id)
      select r.tenant_id, ${idAt('r.at', `'audit ' || r.id`)}, r.at, r.created_by,
             'record.create', 'record', r.id::text,
             jsonb_build_object('typeId', r.type_id, 'version', 1, 'changes', r.data), 'perf-seed'
        from ${rows}`,
    'tenant.outbox_v2': `
      insert into tenant.outbox_v2
        (tenant_id, id, topic, payload, created_at, available_at, attempts, processed_at)
      select r.tenant_id, ${event}, 'record.created',
             jsonb_build_object('typeId', r.type_id, 'id', r.id, 'version', 1),
             r.at, r.at, 1, r.at + interval '1 second'
        from ${rows}`,
    'tenant.jobs_done': `
      insert into tenant.jobs_done (tenant_id, outbox_id, job, done_at)
      select r.tenant_id, ${event}, 'perf.seed', r.at + interval '1 second' from ${rows}
      union all
      select r.tenant_id, gen_random_uuid(), 'perf.seed', ${old} from ${oldRows}`,
    'tenant.command_log': `
      insert into tenant.command_log
        (tenant_id, command_id, actor_user_id, action, object_kind, object_id, result, created_at)
      select ${command}, r.at from ${rows}
      union all
      select ${command}, ${old} from ${oldRows}`,
  };
}

/**
 * Writes the rows of `historySql` for a tenant of `seedTenant`, once; answers the rows per table. The
 * database must have the dated parts of the last `HISTORY_DAYS` days, or its default parts take them.
 */
export async function seedHistory(
  sql: postgres.Sql,
  state: PerfState,
  tenantId: string,
  log: (line: string) => void = () => {},
): Promise<Record<string, number>> {
  const written: Record<string, number> = {};
  const now = new Date().toISOString();
  for (const [table, text] of Object.entries(historySql(state))) {
    written[table] = await sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return (await tx.unsafe(text, [tenantId, now])).count;
    });
    // Statistics and visibility, as after the records.
    await sql.unsafe(`vacuum (analyze) ${table}`);
    log(`${written[table]} rows in ${table}`);
  }
  return written;
}

/** `pnpm perf:seed --tenant <subdomain> --records <n>`: `seedTenant` on the seeded `erp_perf`. */
async function addTenant(options: { subdomain: string; records: number }): Promise<void> {
  const existing = psql('select datname from pg_database').split('\n');
  if (!existing.includes('erp_perf')) {
    throw new Error('--tenant: database erp_perf does not exist; run pnpm kpi:k3 first');
  }
  run('pnpm', ['db:migrate', '--target', 'perf']);
  const state = await readMarker();
  if (!state) {
    throw new Error('--tenant: the data set is not seeded (no marker row); run pnpm kpi:k3 first');
  }
  const started = Date.now();
  const sql = connect(migratorUrl());
  try {
    const t = await seedTenant(sql, state, options, (line) => console.log(`perf:seed: ${line}`));
    console.log(
      t.created
        ? `perf:seed: tenant ${options.subdomain} (${t.tenantId}): ${t.records} records in ${Math.round((Date.now() - started) / 1000)} s`
        : `perf:seed: tenant ${options.subdomain} (${t.tenantId}) is there already with ${t.records} records, nothing to do`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main(): Promise<void> {
  const extra = tenantArgs(process.argv.slice(2));
  if (extra) {
    await addTenant(extra);
    return;
  }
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
