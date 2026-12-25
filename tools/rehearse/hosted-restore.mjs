// pnpm rehearse:hosted-restore --url <restored> --started <time> [--log]
//
// Checks a restored copy of the hosted database and says how long the restore took
// (docs/RUNBOOK.md, "Timed restore on the hosted database"; docs/REQUIREMENTS.md section 8 sets
// the four hours). The checks only read, in read-only transactions:
//   - every migration file of packages/db/migrations (and of `migrationsDir`) has a row in
//     meta.schema_migrations with its kind, name and checksum;
//   - platform.tenants holds an active tenant;
//   - every table outside the system schemas can be counted.
// `--started` is an ISO 8601 time with a zone (`date -u +%Y-%m-%dT%H:%M:%SZ`). The last line
// printed holds the counts, the minutes since `--started` and "target 240 min: met" or "missed".
// Exit 0 when the checks pass (whatever the time), 1 when one fails, 2 for a wrong command line.
// The URL and its password are never printed.
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { readMigrationFiles } from '../../packages/db/src/migrate.ts';
import { root } from '../db/lib.mjs';
import { logRow } from '../kpi/k3.mjs';
import { isMain } from '../kpi/lib.mjs';

export const TARGET_MINUTES = 240;
export const USAGE =
  'usage: pnpm rehearse:hosted-restore --url <restored database URL> --started <ISO 8601 time, e.g. 2026-01-31T09:30:00Z> [--log]';

const defaultMigrationsDir = fileURLToPath(
  new URL('../../packages/db/migrations', import.meta.url),
);
const SYSTEM_SCHEMAS = `n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'`;

/** Removes the URL, its password and any `user:password@` text from a message. */
function scrub(message, url) {
  let out = String(message);
  const secrets = [url];
  try {
    const parsed = new URL(url);
    secrets.push(parsed.password, decodeURIComponent(parsed.password), parsed.username);
  } catch {}
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('***');
  }
  return out.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s@/]*@?[^\s]*/gi, '***');
}

/** What went wrong with a connection, in words that hold neither the URL nor the password. */
function describeFailure(error, url) {
  const code = error?.code;
  const text = String(error?.message ?? error);
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(text)) {
    return 'the database host refused the connection (wrong host or port, or the database is not running)';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'the database host name was not found';
  if (code === 'ETIMEDOUT' || code === 'CONNECT_TIMEOUT')
    return 'the database host did not answer in time';
  if (code === '28P01' || code === '28000') return 'the database refused the user name or password';
  if (code === '3D000') return 'the database named in the URL does not exist';
  if (error instanceof TypeError || /invalid url/i.test(text))
    return 'the URL is not a database URL';
  return scrub(text, url);
}

/** A failed check: its message names what is wrong and holds no URL or password. */
class CheckError extends Error {}

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

/**
 * Checks a restored database. Resolves to `{ tables, rows, tenants, migrations }`; rejects with a
 * message naming what is wrong. Reads only.
 */
export async function checkRestored({ url, migrationsDir } = {}) {
  if (typeof url !== 'string' || url === '') throw new CheckError('no database URL given');
  let sql;
  try {
    sql = postgres(url, {
      max: 1,
      onnotice: () => {},
      connect_timeout: 15,
      types: JSON_TYPES,
    });
  } catch (error) {
    throw new CheckError(describeFailure(error, url));
  }
  const read = (fn) => sql.begin('read only', fn);
  try {
    // 1. The migrations.
    const dirs = [defaultMigrationsDir, ...(migrationsDir ? [migrationsDir] : [])];
    const expected = new Map();
    for (const dir of dirs) {
      for (const kind of ['platform', 'tenant']) {
        for (const file of readMigrationFiles(dir, kind)) {
          expected.set(`${kind}/${file.name}`, file.checksum);
        }
      }
    }
    let recorded;
    try {
      recorded = await read((tx) => tx`select kind, name, checksum from meta.schema_migrations`);
    } catch (error) {
      if (error?.code === '42P01' || error?.code === '3F000') {
        throw new CheckError('meta.schema_migrations does not exist: no migration is recorded');
      }
      throw error;
    }
    const have = new Map(recorded.map((r) => [`${r.kind}/${r.name}`, String(r.checksum)]));
    const missing = [];
    const changed = [];
    for (const [key, checksum] of expected) {
      if (!have.has(key)) missing.push(key);
      else if (have.get(key) !== checksum) changed.push(key);
    }
    if (missing.length > 0 || changed.length > 0) {
      const parts = [];
      if (missing.length > 0) parts.push(`migrations not recorded: ${missing.join(', ')}`);
      if (changed.length > 0) parts.push(`migrations with another checksum: ${changed.join(', ')}`);
      throw new CheckError(parts.join('; '));
    }

    // 2. An active tenant.
    let tenants;
    try {
      const [row] = await read(
        (tx) => tx`select count(*)::int as n from platform.tenants where status = 'active'`,
      );
      tenants = row.n;
    } catch (error) {
      if (error?.code === '42P01' || error?.code === '3F000') {
        throw new CheckError('platform.tenants does not exist');
      }
      throw error;
    }
    if (tenants === 0) throw new CheckError('platform.tenants has no active tenant');

    // 3. Every table can be counted.
    const list = await read((tx) =>
      tx.unsafe(`select n.nspname as schema, c.relname as name
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where c.relkind in ('r', 'p') and not c.relispartition and ${SYSTEM_SCHEMAS}
         order by 1, 2`),
    );
    let rows = 0;
    for (const { schema, name } of list) {
      try {
        const [row] = await read((tx) =>
          tx.unsafe(`select count(*)::bigint as n from ${quote(schema)}.${quote(name)}`),
        );
        rows += Number(row.n);
      } catch (error) {
        throw new CheckError(
          `table ${schema}.${name} cannot be counted: ${describeFailure(error, url)}`,
        );
      }
    }
    return { tables: list.length, rows, tenants, migrations: expected.size };
  } catch (error) {
    // Our own messages hold no URL; a driver error goes through describeFailure.
    if (error instanceof CheckError) throw error;
    throw new CheckError(describeFailure(error, url));
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/i;

/** A Date from `--started` (ISO 8601 with a zone, not in the future), or null. */
export function parseStarted(value, now = Date.now()) {
  if (typeof value !== 'string' || !ISO.test(value)) return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime()) || at.getTime() > now) return null;
  return at;
}

/** Minutes between `started` and `now`, one decimal, and whether the target of four hours is met. */
export function timing(started, now = Date.now()) {
  const minutes = Math.round(((now - started.getTime()) / 60000) * 10) / 10;
  return { minutes, met: minutes <= TARGET_MINUTES };
}

/** The reading line (also the last line of the command). */
export function summary({ tables, rows, tenants, migrations }, started, { minutes, met }) {
  return `rehearse:hosted-restore: ${tables} tables, ${rows} rows, ${tenants} tenants, ${migrations} migrations; ${minutes} min since ${started.toISOString()}; target ${TARGET_MINUTES} min: ${met ? 'met' : 'missed'}`;
}

/** Appends the row of this restore to docs/KPI_LOG.md under `root`. */
export function logRestore({ root: logRoot, started, tables, tenants, minutes, met, date, step }) {
  const day = date ?? new Date().toISOString().slice(0, 10);
  const stepName = step ?? (process.env.RECOVERY_STEP || 'manual');
  logRow(
    logRoot,
    `| ${day} | ${stepName} | restore-hosted | ${minutes} min since ${started.toISOString()}; ${tables} tables, ${tenants} tenants | target ${TARGET_MINUTES} min: ${met ? 'met' : 'missed'}; pnpm rehearse:hosted-restore |`,
  );
}

function option(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** The command; resolves to the exit code. */
export async function main(argv, { now = () => Date.now(), logRoot = root } = {}) {
  const url = option(argv, '--url');
  const startedText = option(argv, '--started');
  const started = parseStarted(startedText, now());
  if (!url || url.startsWith('--') || !started) {
    if (startedText !== undefined && !started) {
      console.error('rehearse:hosted-restore: --started is missing, unreadable or in the future');
    }
    console.error(USAGE);
    return 2;
  }
  let result;
  try {
    result = await checkRestored({ url });
  } catch (error) {
    console.error(`rehearse:hosted-restore: check failed: ${error.message}`);
    return 1;
  }
  const time = timing(started, now());
  if (argv.includes('--log')) {
    logRestore({ root: logRoot, started, ...result, ...time });
    console.log('rehearse:hosted-restore: row appended to docs/KPI_LOG.md');
  }
  console.log(summary(result, started, time));
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`rehearse:hosted-restore: ${String(error?.message ?? error).split('\n')[0]}`);
      process.exit(1);
    },
  );
}
