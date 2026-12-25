// pnpm backup:verify [--log] [--registry]: the monthly restore check (SPEC Q1.10). The latest copy of each
// database of BACKUP_DATABASES is restored, one after another, into the scratch database of
// BACKUP_SCRATCH_URL without owners and privileges (the scratch host has no application roles);
// a missing copy, a checksum, size or row-count difference fails the check.
// The scratch database is emptied before each restore and at the end (every schema outside the
// system schemas dropped, `public` made again), but only when it holds no table or holds the marker
// `backup_scratch.marker` that this file wrote itself: a database with tables and no marker is
// refused (SCRATCH_NOT_EMPTY) and left as it is. A scratch URL equal to an entry of
// BACKUP_DATABASES is refused before anything is sent.
// BACKUP_VERIFY_HEARTBEAT_URL is requested (GET) only after every database passed; any failure
// exits 1 without the request. `--log` appends a row to docs/KPI_LOG.md. No secret leaves the
// process: every text is cleaned of connection URLs, passwords and the heartbeat address.
// With `--registry` it restores nothing: it names every database of the registry (and `platform`)
// without a copy younger than 26 hours, whatever BACKUP_DATABASES holds, and requests
// BACKUP_HEARTBEAT_URL only when none is named (the daily schedule of aws/backup.yml).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logRow } from '../kpi/k3.mjs';
import { checkOptions } from './args.mjs';
import { backupSecrets, backupSources } from './databases.mjs';
import { staleCopies } from './fresh.mjs';
import {
  assertRole,
  cleanError,
  RestoreError,
  refuseSource,
  restoreCopy,
  secretsOf,
  tableNames,
  withSql,
} from './restore.mjs';
import { cleaner } from './run.mjs';
import { openStore } from './store.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MARKER = 'backup_scratch.marker';

/** Throws SCRATCH_NOT_EMPTY unless the database holds no table or holds the marker. */
async function assertUsable(url) {
  const tables = await withSql(url, tableNames);
  if (tables.length > 0 && !tables.includes(MARKER)) {
    throw new RestoreError(
      'SCRATCH_NOT_EMPTY',
      `the scratch database holds ${tables.length} table${tables.length === 1 ? '' : 's'} and no ` +
        `${MARKER}, so it is not one this check prepared; it is left as it is. Point ` +
        'BACKUP_SCRATCH_URL at an empty database',
    );
  }
}

/** Drops every schema outside the system schemas, makes `public` again, and writes the marker. */
async function empty(url, { marker }) {
  await withSql(url, async (sql) => {
    await sql.begin(async (tx) => {
      const schemas = await tx`
        select quote_ident(nspname) as ident from pg_namespace
         where nspname not in ('pg_catalog', 'information_schema') and nspname not like 'pg\\_%'`;
      for (const { ident } of schemas) await tx.unsafe(`drop schema ${ident} cascade`);
      await tx.unsafe('create schema public');
      if (marker) {
        await tx.unsafe('create schema backup_scratch');
        await tx.unsafe(
          'create table backup_scratch.marker (written_at timestamptz not null default now())',
        );
        await tx.unsafe('insert into backup_scratch.marker default values');
      }
    });
  });
}

/**
 * The check; resolves to the exit code (0 when every database was restored and equal).
 * `kpi: true` appends the row of `--log` to `<root>/docs/KPI_LOG.md`.
 */
export async function verifyCopies({
  env = process.env,
  fetch = globalThis.fetch,
  log = console.log,
  root = repoRoot,
  kpi = false,
  now = () => new Date(),
  sources = backupSources,
} = {}) {
  const heartbeat = env.BACKUP_VERIFY_HEARTBEAT_URL || '';
  const scratch = env.BACKUP_SCRATCH_URL || '';
  const secrets = [
    ...backupSecrets(env),
    ...secretsOf(scratch),
    ...secretsOf(heartbeat, { address: true }),
  ];
  let clean = cleaner(secrets);
  const say = (line) => log(clean(line));
  const started = Date.now();
  let prepared = false;

  try {
    const found = await sources(env);
    clean = cleaner([...secrets, ...found.secrets]);
    const { databases } = found;
    // Those with an address; one with an `error` fails below.
    const reachable = databases.filter((d) => d.error === undefined);
    if (!env.BACKUP_STORE) throw new RestoreError('FAILED', 'BACKUP_STORE is not set');
    if (!scratch) throw new RestoreError('FAILED', 'BACKUP_SCRATCH_URL is not set');
    const store = openStore(
      env.BACKUP_STORE,
      env.BACKUP_REGION ? { region: env.BACKUP_REGION } : {},
    );
    // Before anything is sent: the scratch database is neither a source nor someone else's.
    refuseSource(scratch, reachable);
    // The role first: one that cannot restore past row-level security never empties anything.
    await withSql(scratch, assertRole);
    await assertUsable(scratch);
    prepared = true;

    const failed = [];
    for (const { name, error } of databases) {
      try {
        if (error !== undefined) throw new RestoreError('FAILED', String(error));
        await empty(scratch, { marker: true });
        const r = await restoreCopy({
          store,
          name,
          to: scratch,
          databases: reachable,
          owners: false,
          ignoreTables: [MARKER],
          log: say,
        });
        say(`verify ${name}: ok, ${r.key} restored, ${r.tables} tables and ${r.rows} rows equal`);
      } catch (e) {
        failed.push(name);
        say(`verify ${name}: FAILED: ${cleanError(e, clean).message}`);
      }
    }
    if (failed.length > 0) {
      say(`verify: FAILED for ${failed.join(', ')}; the heartbeat is not requested`);
      return 1;
    }
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    say(`verify: ${databases.length} databases restored and equal in ${seconds} s`);

    if (kpi) {
      const date = now().toISOString().slice(0, 10);
      const step = env.RECOVERY_STEP || 'manual';
      logRow(
        root,
        `| ${date} | ${step} | restore-check | ${databases.length} databases restored and equal in ${seconds} s | pnpm backup:verify |`,
      );
    }

    if (!heartbeat) {
      say('verify: ok; BACKUP_VERIFY_HEARTBEAT_URL is not set, so no heartbeat');
      return 0;
    }
    try {
      const res = await fetch(heartbeat, { method: 'GET', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        say(`verify: every copy was restored, but the heartbeat answered ${res.status}`);
        return 1;
      }
    } catch (e) {
      say(`verify: every copy was restored, but the heartbeat failed: ${e?.message ?? e}`);
      return 1;
    }
    say('verify: ok; heartbeat sent');
    return 0;
  } catch (e) {
    say(`verify: FAILED: ${cleanError(e, clean).message}`);
    return 1;
  } finally {
    // At the end the scratch database is empty again, but only when this run found it usable.
    if (prepared) {
      try {
        await empty(scratch, { marker: false });
      } catch (e) {
        say(`verify: the scratch database could not be emptied: ${cleanError(e, clean).message}`);
      }
    }
  }
}

/**
 * The daily look of `--registry`; resolves to the exit code (0 when every database of the registry
 * and `platform` has a fresh copy). It needs no scratch database and no database's credential.
 */
export async function verifyRegistry({
  env = process.env,
  fetch = globalThis.fetch,
  log = console.log,
  now = () => new Date(),
  sources = backupSources,
} = {}) {
  const heartbeat = env.BACKUP_HEARTBEAT_URL || '';
  const secrets = [...backupSecrets(env), ...secretsOf(heartbeat, { address: true })];
  let clean = cleaner(secrets);
  const say = (line) => log(clean(line));

  try {
    const found = await sources({ ...env, BACKUP_DATABASES: 'registry' }, { addresses: false });
    clean = cleaner([...secrets, ...found.secrets]);
    if (!env.BACKUP_STORE) throw new RestoreError('FAILED', 'BACKUP_STORE is not set');
    const store = openStore(
      env.BACKUP_STORE,
      env.BACKUP_REGION ? { region: env.BACKUP_REGION } : {},
    );

    const failed = [];
    for (const { name, error, unnamed } of found.databases) {
      let why;
      if (unnamed) why = error;
      else {
        try {
          // One name at a time: a sidecar that is no JSON rejects, and the others are still judged.
          const [stale] = await staleCopies({ store, names: [name], now });
          if (stale) {
            why = stale.takenAt
              ? `no copy younger than 26 hours; the newest was taken ${stale.takenAt}`
              : 'no copy younger than 26 hours; there is no complete copy';
          }
        } catch (e) {
          why = `its copy cannot be read: ${cleanError(e, clean).message}`;
        }
      }
      if (why === undefined) continue;
      failed.push(name);
      say(`verify ${name}: FAILED: ${why}`);
    }
    if (failed.length > 0) {
      say(`verify: FAILED for ${failed.join(', ')}; the heartbeat is not requested`);
      return 1;
    }
    say(`verify: ${found.databases.length} databases have a copy younger than 26 hours`);

    if (!heartbeat) {
      say('verify: ok; BACKUP_HEARTBEAT_URL is not set, so no heartbeat');
      return 0;
    }
    try {
      const res = await fetch(heartbeat, { method: 'GET', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        say(`verify: every copy is fresh, but the heartbeat answered ${res.status}`);
        return 1;
      }
    } catch (e) {
      say(`verify: every copy is fresh, but the heartbeat failed: ${e?.message ?? e}`);
      return 1;
    }
    say('verify: ok; heartbeat sent');
    return 0;
  } catch (e) {
    say(`verify: FAILED: ${cleanError(e, clean).message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const usage = 'pnpm backup:verify [--log] [--registry]';
  const args = process.argv.slice(2);
  if (!checkOptions(args, ['--log', '--registry'], usage)) process.exit(2);
  if (args.includes('--registry')) {
    if (args.includes('--log')) {
      console.log('verify: --log records the restore check; --registry writes no row');
    }
    process.exit(await verifyRegistry());
  }
  process.exit(await verifyCopies({ kpi: args.includes('--log') }));
}
