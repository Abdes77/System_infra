// pnpm backup:restore --to <url> [--date YYYY-MM-DD|YYYY-MM] [--name <name>]: puts the latest copy
// of a database from the store (BACKUP_STORE, BACKUP_REGION) into an empty database (SPEC Q1.10 and
// Q1.11, docs/RUNBOOK.md "Come back at another host from the nightly copy").
// Every refusal comes before the first statement that changes the target, and exits 1:
//  - the target is a database that is being copied (host, port and name equal those of an entry of
//    BACKUP_DATABASES, or of the registry when that says `registry`): TARGET_IS_SOURCE. When the
//    platform database cannot be read, `--name` is needed and only BACKUP_PLATFORM_URL is compared;
//  - the role of the target neither is a superuser nor has BYPASSRLS (the tenant tables force
//    row-level security, so it would restore and count no tenant rows): TARGET_ROLE;
//  - the dump differs in size or sha256 from its sidecar: BAD_COPY;
//  - the target holds a table: TARGET_NOT_EMPTY;
//  - a role the copy names (owners, grantees) does not exist at the target: ROLES_MISSING.
// After `pg_restore` PUBLIC loses the right to create temporary objects in the target, as migration 0095
// takes it away in every database of ours: a dump carries no rights on the database itself, and with this one
// the staff roles are refused there (`may-create`). Where the role of the target does not own the database a
// line says what its owner runs. Then every table is counted and compared with the sidecar (ROW_COUNT).
// pg_restore and psql get the connection through pgEnv, never in an argument; the temporary dump is
// private (0600) and removed, also after a failure; every message is cleaned of URLs and passwords.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { backupSecrets, backupSources, secretsOf } from './databases.mjs';
import { pgChildEnv, pgEnv } from './pg.mjs';
import { cleaner } from './run.mjs';
import { latestCopy, openStore, StoreError } from './store.mjs';

/** A refused or failed restore; its message is clean of secrets. */
export class RestoreError extends Error {
  /**
   * @param {'TARGET_IS_SOURCE'|'TARGET_ROLE'|'NO_COPY'|'BAD_COPY'|'TARGET_NOT_EMPTY'|'ROLES_MISSING'|'ROW_COUNT'|'SCRATCH_NOT_EMPTY'|'FAILED'} code
   */
  constructor(code, message) {
    super(message);
    this.name = 'RestoreError';
    this.code = code;
  }
}

export { secretsOf };

// ---- Secrets ----

/** A copy of an error with a clean message and no cause, stack or other properties to leak. */
export function cleanError(e, clean) {
  const message = clean(e instanceof Error ? e.message : String(e)) || 'failed';
  const out =
    e instanceof RestoreError
      ? new RestoreError(e.code, message)
      : e instanceof StoreError
        ? new StoreError(e.code, message)
        : new RestoreError('FAILED', message);
  out.stack = `${out.name}: ${out.message}`;
  return out;
}

// ---- The database ----

export function connect(url) {
  return postgres(url, {
    max: 1,
    max_lifetime: null,
    idle_timeout: 0,
    connect_timeout: 15,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: 'erp-restore' },
  });
}

/** Runs `fn(sql)` on a connection of its own, closed afterwards. */
export async function withSql(url, fn) {
  const sql = connect(url);
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

// Every ordinary and partitioned table outside the system schemas, as tableCounts of run.mjs.
const TABLES = `
  select n.nspname || '.' || c.relname as name,
         quote_literal(n.nspname || '.' || c.relname) as literal,
         quote_ident(n.nspname) || '.' || quote_ident(c.relname) as ident
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
   order by 1`;

/** The tables of a database by name, with their row counts (`null` for a count that is not asked). */
export async function tableNames(sql) {
  return (await sql.unsafe(TABLES)).map((t) => t.name);
}

export async function tableCounts(sql) {
  return sql.begin('read only', async (tx) => {
    // Fail rather than count fewer rows should row-level security apply after all.
    await tx`set local row_security = off`;
    const tables = await tx.unsafe(TABLES);
    if (tables.length === 0) return {};
    const query = tables
      .map((t) => `select ${t.literal}::text as t, count(*) as n from ${t.ident}`)
      .join(' union all ');
    const rows = (await tx.unsafe(query)).map((r) => [r.t, Number(r.n)]);
    return Object.fromEntries(rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

/** Throws TARGET_ROLE unless the role is a superuser or has BYPASSRLS. */
export async function assertRole(sql) {
  const [row] = await sql`
    select current_user as role, rolsuper as super, rolbypassrls as bypass
      from pg_roles where rolname = current_user`;
  if (!row || !(row.super || row.bypass)) {
    throw new RestoreError(
      'TARGET_ROLE',
      `role "${row?.role ?? 'unknown'}" is neither a superuser nor has BYPASSRLS: under forced ` +
        'row-level security it would restore and count no tenant rows, so nothing is restored. ' +
        'Connect as a role that is a superuser or has BYPASSRLS (and, to keep owners and ' +
        'privileges, may set the roles the copy names).',
    );
  }
}

/** Takes TEMPORARY on the database away from PUBLIC; what its owner must run when this role may not, else null. */
async function revokeTemporary(sql) {
  // A role that does not own the database gets a warning and changes nothing.
  await sql.unsafe(`do $$ begin
    execute pg_catalog.format('revoke temporary on database %I from public',
      pg_catalog.current_database());
  end $$`);
  const [left] = await sql`
    select pg_catalog.has_database_privilege('public', current_database(), 'TEMPORARY') as temp,
           pg_catalog.quote_ident(current_database()) as db`;
  return left.temp ? `REVOKE TEMPORARY ON DATABASE ${left.db} FROM PUBLIC;` : null;
}

// ---- The target is not a source ----

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** Host, port and database name of a URL as one comparable text; null when it is not a URL. */
export function placeOf(url) {
  let env;
  try {
    env = pgEnv(url);
  } catch {
    return null;
  }
  const host = (env.PGHOST ?? 'localhost').toLowerCase();
  // A socket folder is this machine as well.
  const local = LOCAL_HOSTS.has(host) || host.startsWith('/');
  return `${local ? 'localhost' : host}:${env.PGPORT ?? '5432'}/${
    env.PGDATABASE ?? env.PGUSER ?? ''
  }`;
}

/** Throws TARGET_IS_SOURCE when `to` is a database that `databases` (`[{ name, url }]`) copies. */
export function refuseSource(to, databases) {
  const target = placeOf(to);
  if (target === null) throw new RestoreError('FAILED', 'the target is not a postgres:// URL');
  for (const d of databases ?? []) {
    if (placeOf(d.url) === target) {
      throw new RestoreError(
        'TARGET_IS_SOURCE',
        `the target is the database "${d.name}" of BACKUP_DATABASES, which is being copied: a ` +
          'restore never runs into a database that is copied. Give the URL of another database.',
      );
    }
  }
}

// ---- pg_restore ----

function runTool(command, args, env, clean) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let stderr = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    child.on('error', (e) =>
      reject(new RestoreError('FAILED', `${command} could not start: ${clean(e.message)}`)),
    );
    child.on('close', (code, signal) => {
      if (code === 0) resolvePromise(Buffer.concat(out).toString('utf8'));
      else {
        const why = clean(stderr.trim()) || (signal ? `signal ${signal}` : `exit ${code}`);
        reject(new RestoreError('FAILED', `${command} failed: ${why}`));
      }
    });
  });
}

const ident = (text) => {
  const t = text.trim();
  return t.startsWith('"') ? t.slice(1, -1).replaceAll('""', '"') : t;
};

/** Splits a role list at commas outside double quotes. */
function splitRoles(text) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((r) => r.trim()).filter(Boolean);
}

const NOT_A_ROLE = new Set(['public', 'current_user', 'current_role', 'session_user']);
const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_$]*$/;
const QUOTED_OR_PLAIN = '("(?:[^"]|"")+"|[^\\s,;"]+)';

/**
 * The roles a dump names: the owner column of `pg_restore --list` and the `OWNER TO`, `GRANT ... TO`,
 * `REVOKE ... FROM` and `FOR ROLE` clauses of its schema script. PUBLIC and the CURRENT_* keywords
 * are no roles.
 */
export function rolesOfScripts(list, schema) {
  const roles = new Set();
  for (const raw of list.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || line.startsWith(';')) continue;
    // The owner is the text after the last space; an object without an owner (an extension, the
    // comment on one) ends with a space, so its name is never taken for a role.
    const last = line.slice(line.lastIndexOf(' ') + 1);
    // A name with a space is not read from this column; its OWNER TO line holds it whole.
    if (last && last !== '-' && SIMPLE_NAME.test(last)) roles.add(last);
  }
  const owner = new RegExp(`^ALTER .* OWNER TO ${QUOTED_OR_PLAIN};$`);
  const forRole = new RegExp(`^ALTER DEFAULT PRIVILEGES FOR ROLE ${QUOTED_OR_PLAIN}`);
  const grant =
    /^(?:GRANT|ALTER DEFAULT PRIVILEGES .*\bGRANT) .*? TO (.+?)(?: WITH GRANT OPTION)?(?: GRANTED BY .+)?;$/;
  const revoke =
    /^(?:REVOKE|ALTER DEFAULT PRIVILEGES .*\bREVOKE) .*? FROM (.+?)(?: GRANTED BY .+)?;$/;
  for (const line of schema.split('\n')) {
    const found = [];
    const o = owner.exec(line);
    if (o) found.push(o[1]);
    const f = forRole.exec(line);
    if (f) found.push(f[1]);
    for (const re of [grant, revoke]) {
      const g = re.exec(line);
      if (g) found.push(...splitRoles(g[1]));
    }
    for (const name of found) {
      const role = ident(name.replace(/^GROUP\s+/i, ''));
      if (!(NOT_A_ROLE.has(role.toLowerCase()) && !name.startsWith('"'))) roles.add(role);
    }
  }
  return [...roles].sort();
}

function sha256(file) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => resolvePromise(hash.digest('hex')));
  });
}

/** The sidecar must have what the checks read. */
function assertSidecar(sidecar, key) {
  const ok =
    sidecar &&
    typeof sidecar === 'object' &&
    Number.isInteger(sidecar.size) &&
    typeof sidecar.sha256 === 'string' &&
    sidecar.tables &&
    typeof sidecar.tables === 'object';
  if (!ok) throw new RestoreError('BAD_COPY', `the sidecar of ${key} is not a sidecar of a copy`);
}

const isoSeconds = (ms) => Math.round(ms / 100) / 10;

/**
 * Restores the latest copy of `name` (or that of `date`) into the empty database `to`.
 * `databases` is `[{ name, url }]` of BACKUP_DATABASES (the sources). `owners: false` restores
 * without owners and privileges (the scratch host has no application roles); `ignoreTables` are
 * tables of the target that neither count as content nor are compared (the scratch marker).
 * Resolves to `{ key, takenAt, tables, rows, seconds }`; rejects, naming the first difference.
 */
export async function restoreCopy({
  store,
  name,
  date,
  to,
  databases = [],
  log = () => {},
  owners = true,
  ignoreTables = [],
  tmpDir = tmpdir(),
}) {
  const clean = cleaner([...secretsOf(to), ...databases.flatMap((d) => secretsOf(d.url))]);
  const started = Date.now();
  const ignored = new Set(ignoreTables);
  let work;
  try {
    refuseSource(to, databases);
    await withSql(to, assertRole);

    const copy = await latestCopy(store, name, date);
    if (!copy) {
      throw new RestoreError(
        'NO_COPY',
        `no complete copy of "${name}"${date ? ` for ${date}` : ''} is in the store`,
      );
    }
    const { key, sidecar } = copy;
    assertSidecar(sidecar, key);

    work = await mkdtemp(join(resolve(tmpDir), 'erp-restore-'));
    const file = join(work, `${name}.dump`);
    await writeFile(file, '', { mode: 0o600, flag: 'wx' });
    await store.get(key, file);
    const size = (await stat(file)).size;
    if (size !== sidecar.size) {
      throw new RestoreError(
        'BAD_COPY',
        `${key} is ${size} bytes but its sidecar says ${sidecar.size}; nothing was restored`,
      );
    }
    if ((await sha256(file)) !== sidecar.sha256) {
      throw new RestoreError(
        'BAD_COPY',
        `${key} differs from its sidecar (sha256): it changed after it was written; nothing was restored`,
      );
    }

    const present = (await withSql(to, async (sql) => tableNames(sql))).filter(
      (t) => !ignored.has(t),
    );
    if (present.length > 0) {
      throw new RestoreError(
        'TARGET_NOT_EMPTY',
        `the target is not empty (it holds ${present.length} table${present.length === 1 ? '' : 's'}, ` +
          `for example ${present[0]}); restore into a new, empty database`,
      );
    }

    const tool = pgChildEnv(to);
    if (owners) {
      const listing = await runTool('pg_restore', ['--list', file], tool, clean);
      const schema = await runTool('pg_restore', ['--schema-only', '--file=-', file], tool, clean);
      const named = rolesOfScripts(listing, schema);
      if (named.length > 0) {
        const have = await withSql(to, async (sql) =>
          (await sql`select rolname from pg_roles where rolname in ${sql(named)}`).map(
            (r) => r.rolname,
          ),
        );
        const missing = named.filter((r) => !have.includes(r));
        if (missing.length > 0) {
          throw new RestoreError(
            'ROLES_MISSING',
            `the copy names roles that do not exist at the target: ${missing.join(', ')}. ` +
              'Create them first (docs/RUNBOOK.md); nothing was restored',
          );
        }
      }
    }

    // One transaction: a failure leaves the target as it was. Without it part of the tables would stay,
    // nothing in the database would say so, and the next try would end with TARGET_NOT_EMPTY. A
    // server with no room for its locks (some 6,000 at a time) refuses it whole: give that server more
    // (`max_locks_per_transaction`), do not take the flag away. The database is named as a
    // connection string of its own so that a name with a `=` is not read as one.
    const dbname = tool.PGDATABASE ?? tool.PGUSER ?? '';
    const conninfo = `dbname='${dbname.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
    const args = [
      '--exit-on-error',
      '--single-transaction',
      '--no-password',
      ...(owners ? [] : ['--no-owner', '--no-privileges']),
      `--dbname=${conninfo}`,
      file,
    ];
    await runTool('pg_restore', args, tool, clean);
    const owed = await withSql(to, revokeTemporary);
    if (owed !== null) log(clean(`restore ${name}: the owner of the database runs there: ${owed}`));

    const counts = await withSql(to, tableCounts);
    const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !ignored.has(k)));
    const got = strip(counts);
    const want = strip(sidecar.tables);
    for (const table of [...new Set([...Object.keys(want), ...Object.keys(got)])].sort()) {
      if (!(table in got)) {
        throw new RestoreError(
          'ROW_COUNT',
          `table ${table} of the copy is missing after the restore`,
        );
      }
      if (!(table in want)) {
        throw new RestoreError('ROW_COUNT', `table ${table} is restored but not in the sidecar`);
      }
      if (got[table] !== want[table]) {
        throw new RestoreError(
          'ROW_COUNT',
          `table ${table} has ${got[table]} rows after the restore but the sidecar says ${want[table]}`,
        );
      }
    }

    const rows = Object.values(got).reduce((a, b) => a + b, 0);
    const result = {
      key,
      takenAt: sidecar.takenAt,
      tables: Object.keys(got).length,
      rows,
      seconds: isoSeconds(Date.now() - started),
    };
    log(
      clean(
        `restore ${name}: ok, ${key} (taken ${result.takenAt}): ${result.tables} tables and ` +
          `${result.rows} rows, all equal to the copy, in ${result.seconds} s`,
      ),
    );
    return result;
  } catch (e) {
    throw cleanError(e, clean);
  } finally {
    if (work) await rm(work, { recursive: true, force: true });
  }
}

// ---- The command line ----

const USAGE = 'usage: pnpm backup:restore --to <url> [--name <name>] [--date YYYY-MM-DD | YYYY-MM]';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const m = /^--(to|date|name)(?:=(.*))?$/.exec(arg);
    if (!m)
      throw new RestoreError(
        'FAILED',
        `unknown argument ${JSON.stringify(arg.slice(0, 20))}; ${USAGE}`,
      );
    const value = m[2] ?? argv[++i];
    if (value === undefined || value.startsWith('--')) {
      throw new RestoreError('FAILED', `--${m[1]} needs a value; ${USAGE}`);
    }
    out[m[1]] = value;
  }
  return out;
}

/** The command; resolves to the exit code. */
export async function runRestore({
  argv = [],
  env = process.env,
  log = console.log,
  sources = backupSources,
} = {}) {
  const secrets = [
    ...backupSecrets(env),
    ...argv.flatMap((a) => (a.startsWith('--to=') ? secretsOf(a.slice(5)) : [])),
    ...argv.flatMap((a, i) => (argv[i - 1] === '--to' ? secretsOf(a) : [])),
  ];
  let clean = cleaner(secrets);
  const say = (line) => log(clean(line));
  try {
    const args = parseArgs(argv);
    if (!args.to) throw new RestoreError('FAILED', `--to <url> is needed; ${USAGE}`);
    let found;
    try {
      found = await sources(env, { optional: true });
    } catch (e) {
      // A lost platform is when a restore is needed: go on, comparing with its address only.
      if (e?.code !== 'PLATFORM_UNREADABLE') throw e;
      if (!args.name) {
        throw new RestoreError(
          'FAILED',
          `--name <name> is needed while the platform cannot be read: ${e.message}`,
        );
      }
      say(
        `restore: sources could not be checked (${e.message}); ` +
          'the target is compared with BACKUP_PLATFORM_URL only',
      );
      found = {
        databases: [{ name: 'platform', url: env.BACKUP_PLATFORM_URL.trim() }],
        secrets: [],
      };
    }
    clean = cleaner([...secrets, ...found.secrets]);
    const { databases } = found;
    let name = args.name;
    if (!name) {
      if (databases.length !== 1) {
        throw new RestoreError(
          'FAILED',
          databases.length === 0
            ? '--name <name> is needed (BACKUP_DATABASES is not set)'
            : `--name <name> is needed: BACKUP_DATABASES names ${databases.map((d) => d.name).join(', ')}`,
        );
      }
      name = databases[0].name;
    }
    if (!env.BACKUP_STORE) throw new RestoreError('FAILED', 'BACKUP_STORE is not set');
    const store = openStore(
      env.BACKUP_STORE,
      env.BACKUP_REGION ? { region: env.BACKUP_REGION } : {},
    );
    // A source without an address cannot be compared with the target. The restore goes on (the
    // target must be empty anyway, and a lost database is when a restore is needed), but exits 1.
    const unknown = databases.filter((d) => d.error !== undefined);
    for (const d of unknown) {
      say(`restore: FAILED: cannot compare the target with ${d.name}: ${d.error}`);
    }
    await restoreCopy({
      store,
      name,
      date: args.date,
      to: args.to,
      databases: databases.filter((d) => d.error === undefined),
      log: say,
    });
    return unknown.length > 0 ? 1 : 0;
  } catch (e) {
    say(`restore: FAILED: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await runRestore({ argv: process.argv.slice(2) }));
}
