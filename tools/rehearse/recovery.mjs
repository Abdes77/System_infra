// pnpm rehearse:recovery [--log]: the local run of docs/RUNBOOK.md "Come back at another host from
// the nightly copy" (SPEC Q1.11). A second local database stands in for the other host.
//
//  1. Database `erp_rehearsal` is rebuilt (dropped, created, migrated, seeded).
//  2. backupDatabase copies it to a fresh store (file:.tmp/rehearse-recovery/store), as the local
//     superuser (the stand-in for the backup role).
//  3. The empty database `erp_recovery` (owner erp_migrator) gets the copy through restoreCopy, as
//     the local superuser. The clock starts here.
//  4. Every table of both databases has the same row count, and the tables are those of the sidecar.
//  5. The client API starts in this process against `erp_recovery`; /api/health answers 200.
//  6. admin@acme.test signs in on acme.localhost:3000; config.resolved and records.list of one record
//     type return at least one row. The clock stops.
//  7. `erp_recovery` is dropped under the running API; /api/health answers 503
//     `database-unavailable`, not a cached 200 (it asks the database on every call).
//  8. The times of 3 to 6 and the total are printed; `--log` appends a row to docs/KPI_LOG.md.
//  9. `erp_recovery` and .tmp/rehearse-recovery are removed, also after a failure.
// One line per check; exits 1 at the first failure; must be done within 300 seconds.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { checkOptions } from '../backup/args.mjs';
import { restoreCopy } from '../backup/restore.mjs';
import { backupDatabase } from '../backup/run.mjs';
import { latestCopy, openStore } from '../backup/store.mjs';
import { psql, superuser } from '../db/lib.mjs';
import { root } from '../dev/lib.mjs';
import { logRow } from '../kpi/k3.mjs';

const SOURCE = 'erp_rehearsal';
const RECOVERY = 'erp_recovery';
const NAME = 'rehearsal';
const WORK = join(root, '.tmp', 'rehearse-recovery');
const LIMIT_SECONDS = 300;
const HOST = 'acme.localhost:3000';
const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};
const superUrl = (db) => `postgres://${superuser.name}:${superuser.password}@localhost:5432/${db}`;

/** The connection variables of the three roles for one database. */
function roleEnv(db) {
  const out = {};
  for (const [role, password] of Object.entries(PASSWORDS)) {
    const url = `postgres://erp_${role}:${password}@localhost:5432/${db}`;
    out[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
    out[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
  }
  return out;
}

const started = Date.now();
const elapsed = () => Math.round((Date.now() - started) / 100) / 10;

function check(name, ok, detail = '') {
  console.log(`rehearse:recovery ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) throw new Error(`check failed: ${name}`);
}

function run(command, args, env) {
  const r = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${r.status})`);
}

/** Row count of every table outside the system schemas of a database, by name. */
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
  const out = {};
  const q = (name) =>
    name
      .split('.')
      .map((p) => `"${p.replaceAll('"', '""')}"`)
      .join('.');
  for (const t of tables) out[t] = Number(psql(`select count(*) from ${q(t)}`, { db }));
  return out;
}

async function main() {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });

  // 1. The database.
  const rehearsalEnv = {
    ...process.env,
    ...roleEnv(SOURCE),
    APP_ENV: 'development',
    APP_DOMAIN: 'localhost:3000',
  };
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')], rehearsalEnv);
  psql(`drop database if exists ${SOURCE} with (force)`);
  psql(`drop database if exists ${RECOVERY} with (force)`);
  psql(`create database ${SOURCE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'rehearsal'], rehearsalEnv);
  run('pnpm', ['seed', '--target', 'rehearsal'], rehearsalEnv);
  const source = tableCounts(SOURCE);
  check('database seeded', Object.keys(source).length > 0, `${Object.keys(source).length} tables`);

  // 2. The copy.
  const store = openStore(`file:${join(WORK, 'store')}`);
  const copied = await backupDatabase({ name: NAME, url: superUrl(SOURCE), store });
  check('copy written to the store', copied.keys.length > 0, copied.keys.join(', '));

  // 3. The other host.
  psql(`create database ${RECOVERY} owner erp_migrator`);
  const clock = Date.now();
  const restored = await restoreCopy({
    store,
    name: NAME,
    to: superUrl(RECOVERY),
    databases: [{ name: NAME, url: superUrl(SOURCE) }],
    log: () => {},
  });
  check(
    'copy restored into the second database',
    true,
    `${restored.tables} tables, ${restored.rows} rows, ${restored.seconds} s`,
  );

  // 4. The same rows.
  const recovered = tableCounts(RECOVERY);
  const sidecar = (await latestCopy(store, NAME)).sidecar;
  const names = [...new Set([...Object.keys(source), ...Object.keys(recovered)])].sort();
  const different = names.filter((n) => source[n] !== recovered[n]);
  for (const n of different) check(`rows of ${n}`, false, `${source[n]} against ${recovered[n]}`);
  check(
    'row counts of every table equal',
    different.length === 0,
    `${names.length} tables, ${Object.values(source).reduce((a, b) => a + b, 0)} rows`,
  );
  check(
    'the tables are those of the sidecar',
    // Sorted on both sides: psql orders by the database's collation, the sidecar by code point.
    JSON.stringify(Object.keys(sidecar.tables).sort()) ===
      JSON.stringify(Object.keys(recovered).sort()),
    `${Object.keys(sidecar.tables).length} tables`,
  );

  // 5. The API against the restored database, in this process.
  Object.assign(process.env, roleEnv(RECOVERY), {
    APP_ENV: 'development',
    APP_DOMAIN: 'localhost:3000',
    FAKE_INBOX_DIR: join(WORK, 'inbox'),
  });
  // With the tsconfig of the dev stack: `react-jsx`, which the sign-in email templates need.
  const { testApp, signInAs } = await tsImport('../../packages/server/src/testing.ts', {
    parentURL: import.meta.url,
    tsconfig: join(root, 'tools', 'dev', 'tsconfig.json'),
  });
  const app = testApp();
  const health = await app.as(null, HOST).get('/api/health');
  check('/api/health answers 200', health.status === 200, `status ${health.status}`);

  // 6. Sign in and read a record.
  const session = await signInAs('admin@acme.test', HOST);
  const client = app.as(session, HOST);
  const resolved = await client.call('config.resolved');
  check('config.resolved answers 200', resolved.status === 200, `status ${resolved.status}`);
  const types = resolved.data?.config?.recordTypes ?? [];
  const type = types.find((t) => t.key === 'company') ?? types[0];
  check('a record type is configured', Boolean(type), `${types.length} types`);
  const listed = await client.call('records.list', { typeId: type.id, limit: 5 });
  const rows = listed.status === 200 ? listed.data.rows.length : 0;
  check(
    'records.list returns a row',
    rows > 0,
    `${type.key}: ${rows} rows, status ${listed.status}`,
  );
  const recoverySeconds = Math.round((Date.now() - clock) / 100) / 10;

  // 7. The health route asks the database on every call: without it, 503, never a cached 200.
  psql(`drop database if exists ${RECOVERY} with (force)`);
  const down = await app.as(null, HOST).get('/api/health');
  const reason = await down
    .json()
    .then((body) => body?.reason)
    .catch(() => undefined);
  check(
    '/api/health answers 503 database-unavailable once the database is gone',
    down.status === 503 && reason === 'database-unavailable',
    `status ${down.status}, reason ${reason}`,
  );

  // 8. The times.
  const total = elapsed();
  console.log(`rehearse:recovery restore to sign-in (steps 3 to 6): ${recoverySeconds} s`);
  console.log(`rehearse:recovery total: ${total} s`);
  check(`done within ${LIMIT_SECONDS} s`, total <= LIMIT_SECONDS, `${total} s`);
  if (process.argv.includes('--log')) {
    const date = new Date().toISOString().slice(0, 10);
    const step = process.env.RECOVERY_STEP || 'manual';
    logRow(
      root,
      `| ${date} | ${step} | KF | recovered in ${recoverySeconds} s; ${names.length} tables equal; sign-in ok | pnpm rehearse:recovery; a second local database as the other host |`,
    );
    console.log('rehearse:recovery row appended to docs/KPI_LOG.md');
  }
  console.log('rehearse:recovery done');
}

function cleanUp() {
  try {
    psql(`drop database if exists ${RECOVERY} with (force)`);
  } catch (e) {
    console.error(`rehearse:recovery could not drop ${RECOVERY}: ${e.message}`);
  }
  rmSync(WORK, { recursive: true, force: true });
}

if (!checkOptions(process.argv.slice(2), ['--log'], 'pnpm rehearse:recovery [--log]')) {
  process.exit(2);
}

main()
  .then(() => {
    cleanUp();
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    cleanUp();
    process.exit(1);
  });
