// pnpm rehearse:tenant-restore [--log] [--gate]: a tenant restore of a realistic tenant, timed
// (docs/design/part-38.md §9; TRST1S11b). It measures; it changes nothing of the restore.
//
//  1. Database `erp_rehearsal` (target `rehearsal`) is rebuilt (dropped, migrated, seeded with
//     `pnpm seed`: `acme`, `globex`, the staff owner) as tools/rehearse/restore.mjs does. Never run
//     it at the same time as `rehearse:upgrade` or `rehearse:restore`: they use the same database.
//  2. `acme` gets 20,000 records, 60 files of 128 kB and 40 members, `globex` 2,000 records; both tenants get a session
//     of a shared user. `captureFakeSnapshot` (tag `rehearsal`) copies the database.
//  3. After the capture both tenants change (records changed, removed and added, files, a member
//     added to both, an invitation in both, a pending event in both); the feature `tenant_restore`
//     is switched on for `acme`.
//  4. A fingerprint of every row of every schema is taken (primary key, `xmin`, `md5(row::text)`),
//     then the command's code (`main(argv)` of tools/tenant-restore/cli.ts, as the staff owner)
//     previews and starts the restore of `acme`; the real run and its swap are timed.
//  5. KR1: every row that is not `acme`'s keeps its key, `xmin` and `md5`; the only new or changed
//     rows not `acme`'s are those of `platform.tenant_restore_runs` and the staff owner's rows of
//     `platform.staff_audit`. KR2: `acme`'s `restore` tables equal the capture (per table, the
//     count and a hash of `md5(row)` per primary key; the republished configuration version and
//     its state columns left out as `other-tenants.test.ts` compares them). KR4: the real run at
//     most 120 s and its swap (`report.swap.ms`) at most 10 s.
// One line per check and a last line `rehearse:tenant-restore ok|FAIL ...` (counts and times
// only). The captures and run copies are dropped at the end, also after a failure.
// `--gate`: exit 1 when KR1, KR2 or KR4 misses. `--log`: a row each of KR1, KR2 and KR4 is added to
// docs/KPI_LOG.md (step from KR_STEP, default TRST1S11b) and the readings go to autobuild/kpi.json.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { psql, superuser } from '../db/lib.mjs';
import { logRow } from '../kpi/k3.mjs';
import { isMain, repoRoot, writeReading } from '../kpi/lib.mjs';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const DATABASE = 'erp_rehearsal';
const TAG = 'rehearsal';
const RECORDS = 20_000;
const OTHER_RECORDS = 2_000;
const FILES = 60;
const FILE_CHARS = 131_072;
const MEMBERS = 40;
const BATCH = 5_000;
const REAL_MAX_S = 120;
const SWAP_MAX_MS = 10_000;
const REASON = 'rehearsal of a tenant restore';
const TARGETS = {
  KR1: '0 rows of another tenant changed, added or removed',
  KR2: '0 differences between the restored tenant and the snapshot',
  KR4: 'real run <= 120 s, swap <= 10 s (20,000 records)',
};
/** The only tables whose new or changed rows may be other than A's: the run's own records. */
const ALLOWED_NOT_A = ['platform.tenant_restore_runs', 'platform.staff_audit'];

let gate = false;
let log = false;

const rehearsalEnv = localDbEnv('rehearsal');
const env: Record<string, string | undefined> = {
  ...process.env,
  ...rehearsalEnv,
  APP_ENV: 'development',
  APP_DOMAIN: 'localhost:3000',
  RESTORE_SOURCE: 'fake',
};

const superUrl = (db: string): string =>
  `postgres://${superuser.name}:${superuser.password}@localhost:5432/${db}`;
const migratorUrl = rehearsalEnv.MIGRATOR_TENANT_DATABASE_URL as string;

/** A step of the rehearsal itself failed (not a KPI reading that missed its target). */
let failed = false;
/**
 * Prints one check line. A missed KPI reading (`kpi`) does not count as a failed rehearsal: the
 * rehearsal measured, and only `--gate` turns the miss into exit 1.
 */
function check(name: string, ok: boolean, detail = '', kpi = false): boolean {
  console.log(
    `rehearse:tenant-restore ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`,
  );
  if (!ok && !kpi) failed = true;
  return ok;
}

/**
 * The exit code: 1 when the rehearsal itself failed; with `--gate`, also 1 when KR1, KR2 or KR4
 * missed. A measured miss without `--gate` exits 0 (as the other KPI tools do).
 */
export function exitCode(r: { failed: boolean; gate: boolean; met: boolean }): 0 | 1 {
  return r.failed || (r.gate && !r.met) ? 1 : 0;
}

function run(command: string, args: string[]): void {
  const r = spawnSync(command, args, {
    cwd: root,
    env: env as NodeJS.ProcessEnv,
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${r.status})`);
}

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const secs = (ms: number): string => (ms / 1000).toFixed(1);

type Sql = ReturnType<typeof import('../../packages/db/src/migrate.ts').connect>;
type Rows = Record<string, unknown>[];

// ---- the fingerprint of every row (KR1) ----

export interface Print {
  table: string;
  /** `xmin` and `md5(row::text)`. */
  print: string;
  /** The row is A's: its tenant column holds A, or (a queue job) its data names A. */
  isA: boolean;
}
export type Fingerprint = Map<string, Print>;

async function fingerprintOf(
  sql: Sql,
  tenantId: string,
  outsideColumns: readonly string[],
): Promise<Fingerprint> {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error('not a tenant id');
  const tables = (await sql.unsafe(
    `select n.nspname as schema, c.relname as name,
            coalesce((select string_agg(format('t.%I', a.attname), ', ' order by k.ord)
                        from pg_catalog.pg_index i
                        cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
                        join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                       where i.indrelid = c.oid and i.indisprimary), '') as key,
            coalesce((select string_agg(a.attname, ',' order by a.attname)
                        from pg_catalog.pg_attribute a
                       where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                         and a.attname = any(array[${outsideColumns.map((x) => `'${x}'`).join(', ')}])),
                     '') as cols,
            exists (select 1 from pg_catalog.pg_attribute a
                     where a.attrelid = c.oid and a.attname = 'data' and not a.attisdropped
                       and a.atttypid in ('json'::regtype, 'jsonb'::regtype)) as has_data
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
      order by 1, 2`,
  )) as Rows;
  const out: Fingerprint = new Map();
  for (const t of tables) {
    const schema = String(t.schema);
    const name = `${schema}.${String(t.name)}`;
    const key = String(t.key);
    const keyExpr = key ? `json_build_array(${key})::text` : `'md5:' || md5(t::text)`;
    const mine = String(t.cols)
      .split(',')
      .filter(Boolean)
      .map((col) => `t.${quote(col)}::text = '${tenantId}'`);
    if (t.has_data === true && schema === 'pgboss') {
      mine.push(`position('${tenantId}' in coalesce(t.data::text, '')) > 0`);
    }
    const isA = mine.length > 0 ? `coalesce(${mine.join(' or ')}, false)` : 'false';
    const rows = (await sql.unsafe(
      `select ${keyExpr} as k, t.xmin::text || '|' || md5(t::text) as p, (${isA}) as a
         from ${quote(schema)}.${quote(String(t.name))} t`,
    )) as Rows;
    const seen = new Map<string, number>();
    for (const r of rows) {
      // A table without a primary key keys a row by its md5: identical rows are counted apart.
      const base = `${name}|${String(r.k)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      out.set(n === 1 ? base : `${base}#${n}`, {
        table: name,
        print: String(r.p),
        isA: r.a === true,
      });
    }
  }
  return out;
}

interface Comparison {
  /** Rows not A's that are gone or changed, or new outside the allowed tables. */
  violations: string[];
  /** New or changed rows not A's of the allowed tables, by table. */
  allowed: Record<string, number>;
}

export function compare(then: Fingerprint, now: Fingerprint): Comparison {
  const violations: string[] = [];
  const allowed: Record<string, number> = {};
  const allow = (table: string) => {
    allowed[table] = (allowed[table] ?? 0) + 1;
  };
  for (const [key, row] of then) {
    if (row.isA) continue;
    const after = now.get(key);
    if (!after) violations.push(`removed ${key}`);
    else if (after.print === row.print) continue;
    else if (ALLOWED_NOT_A.includes(row.table)) allow(row.table);
    else violations.push(`changed ${key}`);
  }
  for (const [key, row] of now) {
    if (row.isA || then.has(key)) continue;
    if (ALLOWED_NOT_A.includes(row.table)) allow(row.table);
    else violations.push(`added ${key}`);
  }
  return { violations: violations.sort(), allowed };
}

/** Staff log rows written since `then` that are not the staff owner's rows about A. */
async function strayStaffRows(
  sql: Sql,
  then: Fingerprint,
  staffId: string,
  tenantId: string,
): Promise<string[]> {
  const known = new Set<string>();
  for (const key of then.keys()) {
    const [table, id] = key.split('|');
    if (table === 'platform.staff_audit' && id) known.add(String(JSON.parse(id)[0]));
  }
  const rows = (await sql.unsafe(
    'select id::text as id, staff_id::text as staff_id, target from platform.staff_audit',
  )) as Rows;
  return rows
    .filter((r) => !known.has(String(r.id)))
    .filter(
      (r) => r.staff_id !== staffId || (r.target !== tenantId && r.target !== `tenant:${tenantId}`),
    )
    .map((r) => `${String(r.id)} ${String(r.staff_id ?? '')} ${String(r.target ?? '')}`);
}

// ---- KR2 ----

interface Compare {
  leaveOut?: readonly string[];
  where?: string;
}

/** Per table of kind `restore`: the tenant's row count and one hash over primary key and row hash. */
async function tableHashes(
  sql: Sql,
  tenantId: string,
  tables: Record<string, Compare>,
): Promise<Record<string, string>> {
  await sql.unsafe(`select set_config('TimeZone', 'UTC', false)`);
  const keys = (await sql.unsafe(
    `select c.relname::text as name,
            (select string_agg(format('t.%I', a.attname), ', ' order by k.ord)
               from pg_catalog.pg_index i
               cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
               join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
              where i.indrelid = c.oid and i.indisprimary) as key
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition`,
  )) as Rows;
  const keyOf = new Map(keys.map((r) => [String(r.name), String(r.key)]));
  const out: Record<string, string> = {};
  for (const [table, cmp] of Object.entries(tables)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error(`not a plain name: ${table}`);
    if (!keyOf.has(table)) {
      out[table] = 'absent';
      continue;
    }
    const key = keyOf.get(table) || 't.tenant_id';
    const rows = (await sql.unsafe(
      `select count(*)::text as n,
              md5(coalesce(string_agg(s.k || ':' || s.h, ',' order by s.k), '')) as h
         from (select json_build_array(${key})::text as k,
                      md5((to_jsonb(t) - $2::text[])::text) as h
                 from tenant."${table}" t
                where t.tenant_id = $1::uuid ${cmp.where ? `and (${cmp.where})` : ''}) s`,
      [tenantId, [...(cmp.leaveOut ?? [])]] as never[],
    )) as Rows;
    out[table] = `${String(rows[0]?.n)}:${String(rows[0]?.h)}`;
  }
  return out;
}

// ---- the data of the rehearsal ----

/** Runs `fn` in one transaction as the migrator with the tenant set (as tools/perf/seed.ts). */
async function inTenant<T>(
  sql: Sql,
  tenantId: string,
  fn: (q: (text: string, params?: unknown[]) => Promise<Rows>) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(
      `select set_config('app.tenant_id', $1, true), set_config('TimeZone', 'UTC', true)`,
      [tenantId] as never[],
    );
    return fn(async (text, params) => (await tx.unsafe(text, (params ?? []) as never[])) as Rows);
  }) as Promise<T>;
}

/**
 * The record table of the tenant's layout (design part-02 2.15): `records_v2` once its records are
 * `split`, else `records`; its `storage_state` row, else the database's default.
 */
async function recordTable(sql: Sql, tenantId: string): Promise<'records' | 'records_v2'> {
  const [row] = await inTenant(sql, tenantId, (q) =>
    q(
      `select coalesce(
         (select s.value from tenant.storage_state s
           where s.tenant_id = $1::uuid and s.key = 'records'),
         (select d.value from storage.defaults d where d.key = 'records')) as layout`,
      [tenantId],
    ),
  );
  return row?.layout === 'split' ? 'records_v2' : 'records';
}

/** Records of the tenant's first record type, made from one of its records, up to `total`. */
async function addRecords(sql: Sql, tenantId: string, count: number): Promise<void> {
  const table = await recordTable(sql, tenantId);
  for (let from = 1; from <= count; from += BATCH) {
    const to = Math.min(count, from + BATCH - 1);
    await inTenant(sql, tenantId, async (q) => {
      await q(
        `insert into tenant.${table}
           (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by, version, data)
         select $1::uuid, gen_random_uuid(), t.type_id, t.owner_id, now(), t.created_by, now(), t.updated_by,
                1, t.data || jsonb_build_object('rehearsal', g.i, 'note', 'Rehearsal record ' || g.i)
           from generate_series($2::int, $3::int) as g(i),
                (select type_id, owner_id, created_by, updated_by, data from tenant.${table}
                  where tenant_id = $1::uuid and deleted_at is null order by id limit 1) t`,
        [tenantId, from, to],
      );
    });
  }
}

async function addFiles(sql: Sql, tenantId: string, count: number): Promise<void> {
  await inTenant(sql, tenantId, async (q) => {
    await q(
      `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
       select $1::uuid, gen_random_uuid(), 'rehearsal', 'application/octet-stream',
              octet_length(b.bytes), b.bytes
         from generate_series(1, $2::int) g(i),
              lateral (select convert_to(repeat(md5(g.i::text), $3::int / 32), 'UTF8') as bytes) b`,
      [tenantId, count, FILE_CHARS],
    );
  });
}

const countOf = async (sql: Sql, tenantId: string, table: string): Promise<number> =>
  inTenant(sql, tenantId, async (q) =>
    Number(
      (
        await q(`select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`, [
          tenantId,
        ])
      )[0]?.n,
    ),
  );

async function main(): Promise<void> {
  const began = performance.now();
  // 1. The database.
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')]);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'rehearsal']);
  run('pnpm', ['seed', '--target', 'rehearsal']);

  const { connect } = await import('../../packages/db/src/migrate.ts');
  const { newId } = await import('../../packages/db/src/id.ts');
  const { commitChange, getTenantDb, closeSnapshot } = await import(
    '../../packages/db/src/index.ts'
  );
  const { listFakeCaptures, listFakeRunCopies, fakeSnapshotDatabases } = await import(
    '../../packages/db/src/snapshot-fake.ts'
  );
  const { captureFakeSnapshot } = await import('../tenant-restore/capture.ts');
  const { main: command } = await import('../tenant-restore/cli.ts');
  const { fakeSource } = await import('../../packages/server-admin/src/restore/fake.ts');
  const { loadRestoreRun } = await import('../../packages/server-admin/src/restore/engine.ts');
  const { OUTSIDE_TENANT_COLUMNS } = await import(
    '../../packages/server-admin/src/restore/outside.ts'
  );
  const { TENANT_TABLES } = await import('../../packages/db/src/tenant-tables.ts');
  const { findOrCreateUser, addOrganizationMember } = await import(
    '../../packages/server/src/auth/index.ts'
  );
  type RestoreRun = NonNullable<Awaited<ReturnType<typeof loadRestoreRun>>>;

  const source = fakeSource({ tag: TAG });
  const sup = connect(superUrl(DATABASE));
  const mig = connect(migratorUrl);
  let capture: Sql | undefined;
  const hex = () => newId().replaceAll('-', '').slice(-10);

  const cleanUp = async (): Promise<string[]> => {
    if (capture) await capture.end({ timeout: 5 });
    capture = undefined;
    const copies = (await listFakeRunCopies({ tag: TAG })).map((c) => c.name);
    for (const database of copies) await closeSnapshot({ database }).catch(() => {});
    await source.sweep(new Date(Date.now() + 86_400_000));
    return [
      ...(await listFakeCaptures({ tag: TAG })).map((c) => c.name),
      ...(await listFakeRunCopies({ tag: TAG })).map((c) => c.name),
    ];
  };

  let result: { kr1: Reading; kr2: Reading; kr4: Reading; line: string } | undefined;
  try {
    const idOf = async (sub: string): Promise<string> =>
      String(
        (
          (await sup.unsafe('select id::text as id from platform.tenants where subdomain = $1', [
            sub,
          ] as never[])) as Rows
        )[0]?.id,
      );
    const acme = await idOf('acme');
    const globex = await idOf('globex');
    if (
      !check(
        'tenants found',
        Boolean(acme) && Boolean(globex) && acme !== globex,
        'acme and globex',
      )
    ) {
      throw new Error('no tenants');
    }
    // The tenant is older than the restore point: its creation set back by 10 minutes.
    await sup.unsafe(
      `update platform.tenants set created_at = now() - interval '10 minutes' where id = any($1::uuid[])`,
      [[acme, globex]] as never[],
    );

    // 2. The data: 20,000 records, files and members for acme.
    const existing = await countOf(mig, acme, await recordTable(mig, acme));
    await addRecords(mig, acme, Math.max(0, RECORDS - existing));
    await addFiles(mig, acme, FILES);
    // The other tenant is no empty one: its rows are what KR1 compares.
    await addRecords(mig, globex, OTHER_RECORDS);
    await addFiles(mig, globex, 5);
    const members: string[] = [];
    for (let i = 0; i < MEMBERS; i++) {
      const userId = await findOrCreateUser(`member${i}.${hex()}@rehearsal.test`);
      await addOrganizationMember(acme, userId);
      members.push(userId);
    }
    const shared = await findOrCreateUser(`shared.${hex()}@rehearsal.test`);
    for (const t of [acme, globex]) {
      await addOrganizationMember(t, shared);
      await mig.unsafe(
        `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, active_organization_id)
         values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $4::uuid)`,
        [newId(), `tok-${newId()}`, shared, t] as never[],
      );
    }
    const recordsBefore = await countOf(mig, acme, await recordTable(mig, acme));
    const filesBefore = await countOf(mig, acme, 'files');
    check(
      'acme seeded',
      recordsBefore >= RECORDS && filesBefore >= FILES,
      `${recordsBefore} records, ${filesBefore} files, ${members.length + 1} members added`,
    );

    // The capture, named for a moment 3 minutes ago; the restore point is 30 seconds after it.
    const takenAt = new Date(Date.now() - 180_000);
    const at = new Date(takenAt.getTime() + 30_000);
    const captures = await captureFakeSnapshot({ tag: TAG, takenAt });
    check('captured', captures.length > 0, `${captures.length} database(s)`);

    // 3. After the capture: both tenants change; the feature goes on for acme.
    const newcomer = await findOrCreateUser(`newcomer.${hex()}@rehearsal.test`);
    const [anyUser] = (await sup.unsafe(
      `select id::text as id from auth."user" order by id limit 1`,
    )) as Rows;
    for (const t of [acme, globex]) {
      const table = await recordTable(mig, t);
      await inTenant(mig, t, async (q) => {
        await q(
          `update tenant.${table} set data = data || '{"changed": true}'::jsonb, version = version + 1
            where tenant_id = $1::uuid and id in
              (select id from tenant.${table} where tenant_id = $1::uuid order by id limit 2000)`,
          [t],
        );
        await q(
          `delete from tenant.${table} where tenant_id = $1::uuid and id in
              (select id from tenant.${table} where tenant_id = $1::uuid order by id desc limit 500)`,
          [t],
        );
      });
      await addRecords(mig, t, 1000);
      await addFiles(mig, t, 10);
      await addOrganizationMember(t, newcomer);
      await mig.unsafe(
        `insert into auth.invitation (id, organization_id, email, role, expires_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', now() + interval '7 days', $4::uuid)`,
        [newId(), t, `invited.${hex()}@rehearsal.test`, shared] as never[],
      );
      await commitChange(getTenantDb(t), {
        actor: { userId: String(anyUser?.id), staffId: null, requestId: newId() },
        action: 'rehearsal.mail',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({}),
        events: () => [{ topic: 'rehearsal.mail.send', payload: {} }],
      });
    }
    await sup.unsafe(
      `insert into platform.features (key) values ('tenant_restore') on conflict do nothing`,
    );
    const feature = (await sup.unsafe(
      `update platform.tenant_overrides
          set features = features || jsonb_build_object('tenant_restore', true)
        where tenant_id = $1::uuid returning 1`,
      [acme] as never[],
    )) as Rows;
    if (!check('feature on for acme', feature.length === 1, 'tenant_restore'))
      throw new Error('no overrides row');
    const [staff] = (await sup.unsafe(
      `select id::text as id from staff."user" where email = 'owner@staff.test'`,
    )) as Rows;
    const staffId = String(staff?.id);

    // 4. The fingerprint, then the restore through the command's code.
    const before = await fingerprintOf(sup, acme, OUTSIDE_TENANT_COLUMNS);
    check('fingerprint taken', before.size > 0, `${before.size} rows`);
    const lines: string[] = [];
    const errors: string[] = [];
    const call = async (args: string[]): Promise<number> => {
      lines.length = 0;
      errors.length = 0;
      return command([...args, '--target', 'rehearsal', '--staff', 'owner@staff.test'], {
        source,
        io: { out: (l) => void lines.push(l), err: (l) => void errors.push(l) },
      });
    };
    const runIdOf = (): string => {
      const m = /^tenant:restore ([0-9a-f-]{36}): /.exec(lines.at(-1) ?? '');
      if (!m?.[1]) throw new Error('the command printed no run id');
      return m[1];
    };

    const dryStart = performance.now();
    const dryCode = await call([
      'preview',
      '--tenant',
      acme,
      '--at',
      at.toISOString(),
      '--reason',
      REASON,
    ]);
    const dryMs = performance.now() - dryStart;
    const dry = (await loadRestoreRun(runIdOf())) as RestoreRun;
    check(
      'preview (dry run) done',
      dryCode === 0 && dry.state === 'done' && dry.dryRun,
      `${secs(dryMs)} s`,
    );
    if (dryCode !== 0) throw new Error(`the preview ended ${dry.state} ${errors.join(' ')}`);
    const dryDiff = compare(before, await fingerprintOf(sup, acme, OUTSIDE_TENANT_COLUMNS));
    check(
      'preview changed no other tenant',
      dryDiff.violations.length === 0,
      `${dryDiff.violations.length} rows`,
    );

    const realStart = performance.now();
    const realCode = await call([
      'start',
      '--preview',
      dry.id,
      '--confirm',
      'acme',
      '--confirm-access-changes',
    ]);
    const realMs = performance.now() - realStart;
    const real = (await loadRestoreRun(runIdOf())) as RestoreRun;
    const swapMs = Number((real.report.swap as { ms?: number } | undefined)?.ms ?? Number.NaN);
    const durations = (real.report.durations ?? {}) as Record<string, number>;
    const phases = Object.entries(durations)
      .map(([k, v]) => `${k} ${secs(Number(v))} s`)
      .join(', ');
    if (
      !check(
        'real run done',
        realCode === 0 && real.state === 'done' && !real.dryRun,
        `${secs(realMs)} s; ${phases}`,
      )
    ) {
      throw new Error(
        `the real run ended ${real.state} ${real.errorCode ?? ''} ${errors.join(' ')}`,
      );
    }

    // 5a. KR1.
    const after = await fingerprintOf(sup, acme, OUTSIDE_TENANT_COLUMNS);
    const { violations, allowed } = compare(before, after);
    const stray = await strayStaffRows(sup, before, staffId, acme);
    const outside = [...before.values()].filter((r) => !r.isA).length;
    const onlyAllowed = Object.keys(allowed).every((t) => ALLOWED_NOT_A.includes(t));
    const kr1Ok =
      violations.length === 0 &&
      onlyAllowed &&
      (allowed['platform.staff_audit'] ?? 0) > 0 &&
      stray.length === 0;
    check(
      "KR1 every row that is not acme's is unchanged",
      kr1Ok,
      `${outside} rows compared, ${violations.length} violations, new: ${
        Object.entries(allowed)
          .map(([t, n]) => `${t} ${n}`)
          .join(', ') || 'none'
      }, ${stray.length} stray staff rows`,
      true,
    );
    for (const v of violations.slice(0, 10)) console.log(`rehearse:tenant-restore     ${v}`);

    // 5b. KR2.
    const applied = (await sup.unsafe(
      `select detail from tenant.audit_log_v2
        where tenant_id = $1::uuid and object_id = $2 and action = 'tenant.restore.applied'
       union all
       select detail from tenant.audit_log o
        where tenant_id = $1::uuid and object_id = $2 and action = 'tenant.restore.applied'
          and not exists (select from tenant.audit_log_v2 t where t.tenant_id = o.tenant_id and t.id = o.id)`,
      [acme, real.id] as never[],
    )) as Rows;
    const config = (applied[0]?.detail as { config?: { version?: unknown } | null } | undefined)
      ?.config;
    const version = config && typeof config.version === 'number' ? config.version : null;
    // The version the swap gave every row of a table that has one (docs/DECISIONS.md KR3-2).
    const raised = (applied[0]?.detail as { versions?: Record<string, number> } | undefined)
      ?.versions;
    const recordsIn = await recordTable(mig, acme);
    if (raised?.[recordsIn] === undefined) {
      throw new Error(`the swap's entry names no version of tenant.${recordsIn}`);
    }
    const restoreTables = Object.entries(TENANT_TABLES)
      .filter(([, info]) => info.restore === 'restore')
      .map(([name]) => name)
      .sort();
    const cmp: Record<string, Compare> = {};
    for (const t of restoreTables)
      cmp[t] = raised[t] === undefined ? {} : { leaveOut: ['version'] };
    if (version !== null) {
      cmp.config_versions = { where: `t.version <> ${Number(version)}` };
      cmp.config_state = { leaveOut: ['published_version', 'draft_base_version', 'draft_rev'] };
    }
    const dbTag = fakeSnapshotDatabases().find((d) => d.ids.includes('main'))?.dbTag;
    const captureName = captures.find((c) => c.endsWith(`_${dbTag}`));
    if (!captureName) throw new Error('no capture of the main database');
    capture = connect(superUrl(captureName));
    const live = await tableHashes(sup, acme, cmp);
    const snap = await tableHashes(capture, acme, cmp);
    const different = restoreTables.filter((t) => live[t] !== snap[t]);
    const wrong: string[] = [];
    for (const [t, given] of Object.entries(raised)) {
      if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error(`not a plain name: ${t}`);
      const [row] = (await sup.unsafe(
        `select count(*)::int as n from tenant."${t}"
          where tenant_id = $1::uuid and version is distinct from $2::int`,
        [acme, given] as never[],
      )) as Rows;
      if (Number(row?.n) > 0) wrong.push(t);
    }
    check(
      "acme's rows have the version the swap's entry names",
      wrong.length === 0,
      `${Object.keys(raised).length} tables, wrong: ${wrong.join(', ') || 'none'}`,
    );
    check(
      "KR2 acme's restore tables equal the capture",
      different.length === 0,
      `${restoreTables.length} tables, ${different.length} differ${different.length ? `: ${different.join(', ')}` : ''}`,
      true,
    );

    // 5c. KR4.
    const realS = realMs / 1000;
    const kr4Ok = realS <= REAL_MAX_S && swapMs <= SWAP_MAX_MS;
    check(
      'KR4 time',
      kr4Ok,
      `real run ${secs(realMs)} s (at most ${REAL_MAX_S} s), swap ${Math.round(swapMs)} ms (at most ${SWAP_MAX_MS} ms), ${recordsBefore} records`,
      true,
    );

    const counts = `${recordsBefore} records, ${filesBefore} files`;
    result = {
      kr1: {
        pass: kr1Ok,
        value: violations.length + stray.length,
        shown: `${violations.length + stray.length} rows of ${outside} changed outside acme`,
        note: `${Object.entries(allowed)
          .map(([t, n]) => `${t} ${n}`)
          .join(', ')} new; ${before.size} rows fingerprinted in every schema`,
      },
      kr2: {
        pass: different.length === 0,
        value: different.length,
        shown: `${different.length} of ${restoreTables.length} restore tables differ from the capture`,
        note: `${counts}; config version ${version ?? 'none'} left out`,
      },
      kr4: {
        pass: kr4Ok,
        value: Number(realS.toFixed(1)),
        shown: `real run ${secs(realMs)} s, swap ${Math.round(swapMs)} ms`,
        note: `${counts}; dry run ${secs(dryMs)} s; phases: ${phases}`,
      },
      line: `${counts}, dry ${secs(dryMs)} s, real ${secs(realMs)} s, swap ${Math.round(swapMs)} ms, total ${secs(performance.now() - began)} s`,
    };
  } finally {
    await sup.end({ timeout: 5 }).catch(() => {});
    await mig.end({ timeout: 5 }).catch(() => {});
    const left = await cleanUp().catch((e: unknown) => [`cleanup failed: ${String(e)}`]);
    check('captures and copies dropped', left.length === 0, left.join(', '));
  }
  if (!result) throw new Error('the rehearsal did not finish');

  const met = result.kr1.pass && result.kr2.pass && result.kr4.pass;
  const ok = !failed && met;
  console.log(`rehearse:tenant-restore ${ok ? 'ok' : 'FAIL'} ${result.line}`);
  if (log) {
    const date = new Date().toISOString().slice(0, 10);
    const step = process.env.KR_STEP || 'TRST1S11b';
    for (const [id, r] of [
      ['KR1', result.kr1],
      ['KR2', result.kr2],
      ['KR4', result.kr4],
    ] as const) {
      writeReading(id, {
        value: r.value,
        target: TARGETS[id],
        pass: r.pass,
        detail: `${r.shown}; ${r.note}`,
      });
      logRow(
        repoRoot,
        `| ${date} | ${step} | ${id} | ${r.shown} | ${r.pass ? 'target met' : 'target missed'}; ${r.note}; pnpm rehearse:tenant-restore |`,
      );
    }
  }
  process.exit(exitCode({ failed, gate, met }));
}

interface Reading {
  pass: boolean;
  value: number;
  shown: string;
  note: string;
}

if (isMain(import.meta.url)) {
  const flags = new Set(process.argv.slice(2));
  gate = flags.has('--gate');
  log = flags.has('--log');
  for (const a of flags) {
    if (a !== '--gate' && a !== '--log') {
      console.error('usage: pnpm rehearse:tenant-restore [--log] [--gate]');
      process.exit(1);
    }
  }
  // The connections of `@erp/db` read the process environment when they open: set it first.
  Object.assign(process.env, env);
  main().catch((e: unknown) => {
    console.error(e);
    console.log('rehearse:tenant-restore FAIL (the rehearsal stopped before its checks ended)');
    process.exit(1);
  });
}
