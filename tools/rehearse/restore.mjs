// pnpm rehearse:restore: a backup can be restored, and one tenant can be exported and deleted
// (SPEC R52, docs/RUNBOOK.md gives the same steps for the hosted database).
//
//  1. Database `erp_rehearsal` is rebuilt (dropped, migrated, seeded).
//  2. pg_dump, run as the local superuser (under forced row-level security any other role would
//     dump no tenant rows or fail), writes a dump; pg_restore, also as the superuser, restores it
//     into `erp_rehearsal_copy`; the row count of every table in every schema must match. Then
//     `pnpm feed:reset -- --all` (tools/db/feed-reset.mjs) runs against the copy, and every
//     tenant's feed epoch there must be above the source's.
//  3. Tenant `acme` is exported by an export operation (T11FS07) run to its end in this process,
//     into the local ops store under the work folder; the archive (format 2) is read back from
//     there, and its manifest must match the live counts and the lines of each table's entries.
//     It is closed and deleted with `deleteTenant`; its rows must be gone and `globex` must be
//     unchanged.
// One line per check; exits 1 on the first failure.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  TRANSIENT_TABLES,
  UNEXPORTED_PERSONAL_TABLES,
} from '../../packages/db/src/tenant-tables.ts';
import { psql, superuser } from '../db/lib.mjs';
import { root } from '../dev/lib.mjs';

const SOURCE = 'erp_rehearsal';
const COPY = 'erp_rehearsal_copy';
const WORK = join(root, '.tmp', 'rehearse-restore');
const DUMP = join(WORK, 'backup.dump');
const SUPERUSER_URL = (db) =>
  `postgres://${superuser.name}:${superuser.password}@localhost:5432/${db}`;
const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};

const rehearsalEnv = {};
for (const [role, password] of Object.entries(PASSWORDS)) {
  const url = `postgres://erp_${role}:${password}@localhost:5432/${SOURCE}`;
  rehearsalEnv[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
  rehearsalEnv[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
}
const env = {
  ...process.env,
  ...rehearsalEnv,
  APP_ENV: 'development',
  APP_DOMAIN: 'localhost:3000',
};
// The restored copy has no target of its own (env.ts knows `rehearsal` only): the same role URLs
// with the copy's database, for tools/db/feed-reset.mjs run without `--target`.
const copyEnv = { ...env };
for (const [role, password] of Object.entries(PASSWORDS)) {
  const url = `postgres://erp_${role}:${password}@localhost:5432/${COPY}`;
  copyEnv[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
  copyEnv[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
}

let failed = false;
function check(name, ok, detail = '') {
  console.log(`rehearse:restore ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed = true;
}
function finishOnFailure() {
  if (failed) {
    console.error('rehearse:restore failed');
    process.exit(1);
  }
}

function run(command, args, runEnv = env) {
  const r = spawnSync(command, args, {
    cwd: root,
    env: runEnv,
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${r.status})`);
}

/** Row count of every table of every schema (system schemas left out) of a database. */
function tableCounts(db) {
  const tables = psql(
    `select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and not c.relispartition
        and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
      order by 1`,
    { db },
  )
    .split('\n')
    .filter(Boolean);
  const out = new Map();
  if (tables.length === 0) return out;
  const q = (name) =>
    name
      .split('.')
      .map((p) => `"${p.replaceAll('"', '""')}"`)
      .join('.');
  const sql = tables
    .map((t) => `select '${t.replaceAll("'", "''")}' as t, count(*) as n from ${q(t)}`)
    .join(' union all ');
  for (const line of psql(sql, { db }).split('\n').filter(Boolean)) {
    const i = line.lastIndexOf('|');
    out.set(line.slice(0, i), Number(line.slice(i + 1)));
  }
  return out;
}

/** The entries of a tar archive (ustar, as the export operation writes it) by name. */
function readTar(buffer) {
  const entries = new Map();
  let at = 0;
  while (at + 512 <= buffer.length) {
    const head = buffer.subarray(at, at + 512);
    if (head.every((b) => b === 0)) break;
    const name = head.toString('utf8', 0, 100).replace(/\0.*$/s, '');
    const size = Number.parseInt(head.toString('ascii', 124, 135).replace(/\0.*$/s, '').trim(), 8);
    entries.set(name, buffer.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

/**
 * Derived index tables (rebuilt by the fill) and the copy bookkeeping of the split table: the
 * export leaves them out.
 */
const DERIVED = ['record_index', 'record_index_v2', 'record_index_fields', 'records_copy_dirty'];

const PLATFORM_COLUMN = {
  tenants: 'id',
  tenant_domains: 'tenant_id',
  tenant_overrides: 'tenant_id',
  tenant_billing: 'tenant_id',
  usage_daily: 'tenant_id',
};

/** Live row counts of one tenant, by the keys of the export manifest (tenant.* and platform.*). */
function liveCounts(tenantId, { all = false } = {}) {
  const out = {};
  const tables = psql(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    { db: SOURCE },
  )
    .split('\n')
    .filter(Boolean);
  for (const t of tables) {
    // The export leaves out the derived tables and the transient ones (a restore run's own
    // working rows, `tenant.restore_stage`); `all` counts them too.
    if (!all && (DERIVED.includes(t) || TRANSIENT_TABLES.includes(t))) continue;
    out[`tenant.${t}`] = Number(
      psql(`select count(*) from tenant."${t}" where tenant_id = '${tenantId}'`, { db: SOURCE }),
    );
  }
  for (const [t, column] of Object.entries(PLATFORM_COLUMN)) {
    out[`platform.${t}`] = Number(
      psql(`select count(*) from platform.${t} where ${column} = '${tenantId}'`, { db: SOURCE }),
    );
  }
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The tables whose manifest count differs from the live one, for the detail of a failed check. */
function manifestDiff(listed, live) {
  const keys = [...new Set([...Object.keys(listed), ...Object.keys(live)])].sort();
  const off = keys
    .filter((k) => listed[k] !== live[k])
    .map((k) => `${k} ${listed[k]} against ${live[k]}`);
  return off.length > 0 ? `; differ: ${off.join(', ')}` : '';
}

/**
 * The feed's epoch of every active tenant of a database (no row means 1), read as the superuser
 * in two statements: the tenants from the platform schema, the epochs from the tenant schema.
 */
function epochs(db) {
  const rows = (sql) =>
    psql(sql, { db })
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('|'));
  const stored = new Map(
    rows('select tenant_id, epoch from tenant.change_feed_epoch').map(([id, n]) => [id, Number(n)]),
  );
  const out = new Map();
  for (const [id] of rows(`select id from platform.tenants where status = 'active' order by id`)) {
    out.set(id, stored.get(id) ?? 1);
  }
  return out;
}

async function main() {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });

  // 1. The database.
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')]);
  psql(`drop database if exists ${SOURCE} with (force)`);
  psql(`drop database if exists ${COPY} with (force)`);
  psql(`create database ${SOURCE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'rehearsal']);
  run('pnpm', ['seed', '--target', 'rehearsal']);
  const source = tableCounts(SOURCE);
  check('database seeded', source.size > 0, `${source.size} tables`);

  // 2. Dump, restore, compare.
  run('pg_dump', ['--format=custom', '--file', DUMP, SUPERUSER_URL(SOURCE)]);
  check('dump written', true, DUMP.slice(root.length + 1));
  psql(`create database ${COPY} owner erp_migrator`);
  run('pg_restore', ['--exit-on-error', '--dbname', SUPERUSER_URL(COPY), DUMP]);
  check('dump restored', true, COPY);
  const copy = tableCounts(COPY);
  const names = [...new Set([...source.keys(), ...copy.keys()])].sort();
  const different = names.filter((n) => source.get(n) !== copy.get(n));
  for (const n of different)
    check(`rows of ${n}`, false, `${source.get(n)} against ${copy.get(n)}`);
  check(
    'row counts of every table equal',
    different.length === 0,
    `${names.length} tables, ${[...source.values()].reduce((a, b) => a + b, 0)} rows`,
  );
  finishOnFailure();

  // 2b. The feed's epoch after the restore (docs/design/part-06.md 2.2): transaction numbers can
  // repeat on a restored database, so `pnpm feed:reset -- --all` (tools/db/feed-reset.mjs, run
  // here with the copy's environment and no `--target`) raises every active tenant's epoch on the
  // copy, and each must then be above the source's.
  const sourceEpochs = epochs(SOURCE);
  run('pnpm', ['exec', 'tsx', 'tools/db/feed-reset.mjs', '--all'], copyEnv);
  const copyEpochs = epochs(COPY);
  const notRaised = [...copyEpochs.keys()].filter(
    (id) => !(copyEpochs.get(id) > (sourceEpochs.get(id) ?? 1)),
  );
  check(
    'feed epoch of every tenant of the copy above the source',
    copyEpochs.size > 0 && notRaised.length === 0,
    notRaised.length > 0 ? notRaised.join(', ') : `${copyEpochs.size} tenants`,
  );
  finishOnFailure();

  // 3. Export, close, delete one tenant. The export's file goes to a local ops store of its own.
  Object.assign(process.env, rehearsalEnv, { OPS_S3_BUCKET: '', OPS_DIR: join(WORK, 'ops') });
  const { createOperation, deleteTenant, getOperation, runOperationInline } = await import(
    '../../packages/server-admin/src/index.ts'
  );
  const { opsStore } = await import('../../packages/server-admin/src/lifecycle/ops-store.ts');
  const idOf = (sub) =>
    psql(`select id from platform.tenants where subdomain = '${sub}'`, {
      db: SOURCE,
    });
  const acme = idOf('acme');
  const globex = idOf('globex');
  check('tenants found', Boolean(acme) && Boolean(globex), 'acme and globex');
  finishOnFailure();

  const beforeAcme = liveCounts(acme);
  // The archive holds only the record table of acme's storage state (design part-02 2.15):
  // `records_v2` when it is `split`, `records` otherwise; the other one is not compared.
  const layout = psql(
    `select coalesce((select value from tenant.storage_state
                       where tenant_id = '${acme}' and key = 'records'),
                     (select value from storage.defaults where key = 'records'))`,
    { db: SOURCE },
  );
  delete beforeAcme[layout === 'split' ? 'tenant.records' : 'tenant.records_v2'];
  // Nor does it hold the stage of a tenant restore (part 38): the export leaves it out too.
  delete beforeAcme['tenant.restore_stage'];
  // Only the person who spoke knows of a kept voice recording, so the archive leaves its table out
  // on purpose (TAS3S05).
  const { RECORDINGS_TABLE } = await import('../../packages/server-admin/src/lifecycle/export.ts');
  // Nor the personal tables that say whose workspace layer is whose (part 47): left out the same way.
  const leftOut = [RECORDINGS_TABLE, ...UNEXPORTED_PERSONAL_TABLES];
  for (const t of leftOut) delete beforeAcme[`tenant.${t}`];
  // Globex is compared on every table, the index tables included: deleting acme touches none.
  const beforeGlobex = liveCounts(globex, { all: true });
  const exportStarted = Date.now();
  const operation = await createOperation(acme, 'export', { notBefore: new Date() });
  let state = null;
  let runs = 0;
  // Each run after a stop is a minute later on the tick's time line, past a lease a throw kept.
  while (runs < 100 && !['done', 'failed', 'cancelled'].includes(state)) {
    state = await runOperationInline(operation.id, 20_000, {
      now: new Date(Date.now() + runs * 61_000),
    });
    runs += 1;
  }
  const exported = await getOperation(operation.id);
  check(
    'export operation done',
    state === 'done',
    `${state}${exported?.errorCode ? ` ${exported.errorCode}` : ''}, ${runs} runs, ${Date.now() - exportStarted} ms`,
  );
  finishOnFailure();
  const file = await opsStore()?.read(String(exported?.result?.key));
  check('export file in the ops store', Boolean(file), String(exported?.result?.key));
  finishOnFailure();
  const entries = readTar(gunzipSync(Buffer.from(file)));
  /** The lines of a table: every entry `tenant/<table>/<n>.jsonl`, or `<schema>/<table>.jsonl`. */
  const linesOf = (schema, table) => {
    const names =
      schema === 'tenant'
        ? [...entries.keys()].filter((n) => n.startsWith(`tenant/${table}/`))
        : [`${schema}/${table}.jsonl`].filter((n) => entries.has(n));
    if (names.length === 0 && schema !== 'tenant') return -1;
    return names
      .map((n) => entries.get(n).toString('utf8').split('\n').filter(Boolean).length)
      .reduce((x, y) => x + y, 0);
  };
  const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}');
  check(
    'export has a manifest of acme, format 2',
    manifest.tenantId === acme && manifest.format === 2,
    `${entries.size} entries`,
  );
  const live = Object.fromEntries(
    Object.entries(manifest.counts ?? {})
      .filter(([k]) => k in beforeAcme)
      .map(([k]) => [k, beforeAcme[k]]),
  );
  const listed = Object.fromEntries(
    Object.entries(manifest.counts ?? {}).filter(([k]) => k in beforeAcme),
  );
  check(
    'no index table, voice recording or personal table left out is in the archive or manifest',
    [...DERIVED, ...leftOut].every(
      (t) =>
        ![...entries.keys()].some((n) => n.startsWith(`tenant/${t}/`)) &&
        !(`tenant.${t}` in (manifest.counts ?? {})),
    ),
    [...DERIVED, ...leftOut].join(', '),
  );
  check(
    'manifest matches the live counts',
    same(listed, live) && same(Object.keys(listed).sort(), Object.keys(beforeAcme).sort()),
    `${Object.keys(listed).length} tables${manifestDiff(listed, beforeAcme)}`,
  );
  const lineCounts = Object.entries(manifest.counts ?? {}).filter(([key]) => {
    const [schema, table] = key.split('.');
    return linesOf(schema, table) !== manifest.counts[key];
  });
  check(
    'each file of the archive has the rows of the manifest',
    lineCounts.length === 0,
    lineCounts.map(([k]) => k).join(', '),
  );

  psql(`update platform.tenants set status = 'closed', closed_at = now() where id = '${acme}'`, {
    db: SOURCE,
  });
  const deleted = await deleteTenant(acme);
  check('acme deleted', typeof deleted === 'object');
  const afterAcme = liveCounts(acme, { all: true });
  const left = Object.entries(afterAcme)
    .filter(([, n]) => n > 0)
    .map(([k]) => k);
  check('no row of acme is left', left.length === 0, left.join(', '));
  check('globex is unchanged', same(liveCounts(globex, { all: true }), beforeGlobex));
  finishOnFailure();

  psql(`drop database if exists ${COPY} with (force)`);
  rmSync(WORK, { recursive: true, force: true });
  console.log('rehearse:restore done');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
