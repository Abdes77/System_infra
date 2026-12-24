// pnpm backup:run: the nightly copy (SPEC Q1.10, docs/design/part-01.md section 2.9). Each
// database of BACKUP_DATABASES (`name=url`, comma-separated; a comma or `=` inside a password is
// percent-encoded) is copied to BACKUP_STORE under the keys of today (keysFor of store.mjs):
// pg_dump in custom format inside one exported snapshot, then a sidecar `<key>.json` with size,
// sha256, server version and the row count of every table taken in the same snapshot.
// BACKUP_HEARTBEAT_URL is requested only after every database succeeded; any failure exits 1.
// No secret leaves the process: a database is named by its name, and every error text is cleaned
// of connection URLs, passwords and the heartbeat address before it is printed or thrown.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { checkOptions } from './args.mjs';
import { pgChildEnv } from './pg.mjs';
import { keysFor, openStore, StoreError, sidecarKey } from './store.mjs';

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The role cannot read past row-level security, so the copy would miss tenant rows. */
export class BackupRoleError extends Error {
  constructor(role) {
    super(
      `role "${role}" is neither a superuser nor has BYPASSRLS: under forced row-level security ` +
        'it would copy no tenant rows, so nothing is dumped. Use the backup role (erp_backup: ' +
        'login, BYPASSRLS, member of pg_read_all_data).',
    );
    this.name = 'BackupRoleError';
    this.role = role;
  }
}

/** A failed copy; its message is clean of secrets. */
export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}

// ---- Secrets ----

const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;

/**
 * The texts of a connection or heartbeat URL that must never be printed; for a heartbeat
 * (`address`) also its host and path, which are the secret there.
 */
function secretsOf(url, { address = false } = {}) {
  if (!url) return [];
  const out = [url];
  try {
    const u = new URL(url);
    for (const p of [u.password, u.searchParams.get('password')]) {
      if (p) out.push(p);
      try {
        if (p) out.push(decodeURIComponent(p));
      } catch {
        // not percent-encoded
      }
    }
    if (address) {
      // The path and query of a heartbeat carry its token.
      out.push(`${u.host}${u.pathname}${u.search}`, `${u.host}${u.pathname}`);
    }
  } catch {
    // not a URL: the text itself is the secret
  }
  return out;
}

/** A function that removes every secret and every URL from a text. */
export function cleaner(secrets) {
  const list = [...new Set(secrets.filter((s) => typeof s === 'string' && s.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  return (text) => {
    let out = String(text ?? '');
    for (const s of list) out = out.replaceAll(s, '***');
    return out.replace(URL_PATTERN, '<url>');
  };
}

/** A copy of an error with a clean message and no cause, stack or other properties to leak. */
function cleanError(e, clean) {
  if (e instanceof BackupRoleError) return e;
  const message = clean(e instanceof Error ? e.message : String(e));
  const out =
    e instanceof StoreError
      ? new StoreError(e.code, message)
      : new BackupError(message || 'failed');
  out.stack = `${out.name}: ${out.message}`;
  return out;
}

// ---- Configuration ----

/**
 * `name=url,name=url` to `[{ name, url }]`. Error messages never repeat an entry's text; they name
 * the variable as `label` (the standby's maps reuse this parser, tools/standby/config.mjs).
 */
export function parseDatabases(text, label = 'BACKUP_DATABASES') {
  const entries = String(text ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new BackupError(`${label} names no database`);
  const seen = new Set();
  return entries.map((entry, i) => {
    const at = entry.indexOf('=');
    const name = at > 0 ? entry.slice(0, at).trim() : '';
    const url = at > 0 ? entry.slice(at + 1).trim() : '';
    if (!NAME.test(name)) {
      throw new BackupError(
        `${label} entry ${i + 1} is not name=url with a name matching ^[a-z0-9][a-z0-9-]*$`,
      );
    }
    if (!/^postgres(ql)?:\/\//.test(url)) {
      throw new BackupError(`${label} entry "${name}" has no postgres:// URL`);
    }
    if (seen.has(name)) throw new BackupError(`${label} names "${name}" twice`);
    seen.add(name);
    return { name, url };
  });
}

// ---- The database ----

function connect(url) {
  return postgres(url, {
    max: 1,
    max_lifetime: null,
    idle_timeout: 0,
    connect_timeout: 15,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: 'erp-backup' },
  });
}

async function checkRole(sql) {
  const [row] = await sql`
    select current_user as role, rolsuper as super, rolbypassrls as bypass
      from pg_roles where rolname = current_user`;
  if (!row || !(row.super || row.bypass)) throw new BackupRoleError(row?.role ?? 'unknown');
}

/** Throws BackupRoleError when the role of `url` can neither bypass row-level security nor is a superuser. */
export async function assertCanReadAll(url) {
  const clean = cleaner(secretsOf(url));
  const sql = connect(url);
  try {
    await checkRole(sql);
  } catch (e) {
    throw cleanError(e, clean);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

// Every ordinary and partitioned table outside the system schemas (as tableCounts of
// tools/rehearse/restore.mjs selects them).
// Each name is quoted by the server, so a schema or table whose name holds a dot or a quote is
// counted like any other.
const TABLES = `
  select n.nspname || '.' || c.relname as name,
         quote_literal(n.nspname || '.' || c.relname) as literal,
         quote_ident(n.nspname) || '.' || quote_ident(c.relname) as ident
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
   order by 1`;

async function tableCounts(tx) {
  const tables = await tx.unsafe(TABLES);
  if (tables.length === 0) return {};
  const query = tables
    .map((t) => `select ${t.literal}::text as t, count(*) as n from ${t.ident}`)
    .join(' union all ');
  const rows = (await tx.unsafe(query)).map((r) => [r.t, Number(r.n)]);
  return Object.fromEntries(rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function runPgDump(url, snapshot, file, clean) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      'pg_dump',
      ['--format=custom', `--snapshot=${snapshot}`, '--no-password', '--file', file],
      { env: pgChildEnv(url), stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    child.on('error', (e) =>
      reject(new BackupError(`pg_dump could not start: ${clean(e.message)}`)),
    );
    child.on('close', (code, signal) => {
      if (code === 0) resolvePromise();
      else {
        const why = clean(stderr.trim()) || (signal ? `signal ${signal}` : `exit ${code}`);
        reject(new BackupError(`pg_dump failed: ${why}`));
      }
    });
  });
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

/**
 * Copies one database to the store under the keys of today that are not complete yet.
 * Resolves to `{ name, keys }` (`keys` empty when today's copies were complete already).
 * `onSnapshot` (tests only) runs after the counts are taken and before pg_dump starts.
 */
export async function backupDatabase({ name, url, store, now = () => new Date(), ...rest }) {
  const clean = cleaner(secretsOf(url));
  const sql = connect(url);
  let work;
  try {
    // The role first: under forced row-level security another role would copy no tenant rows.
    await checkRole(sql);

    const at = now();
    const needed = [];
    for (const key of keysFor(name, at)) {
      const [dump, side] = await Promise.all([store.head(key), store.head(sidecarKey(key))]);
      if (dump && !side) {
        throw new BackupError(
          `${key} is in the store without its sidecar (an earlier run stopped half-way); a key ` +
            'is never overwritten, so this copy cannot be replaced and needs a look',
        );
      }
      if (!dump && side) {
        throw new BackupError(`${sidecarKey(key)} is in the store without its dump`);
      }
      if (!dump) needed.push(key);
    }
    if (needed.length === 0) return { name, keys: [] };

    work = await mkdtemp(join(resolve(rest.tmpDir ?? tmpdir()), 'erp-backup-'));
    const file = join(work, `${name}.dump`);
    await writeFile(file, '', { mode: 0o600, flag: 'wx' });
    await chmod(file, 0o600);

    const takenAt = at.toISOString();
    const { tables, pgVersion } = await sql.begin(
      'isolation level repeatable read read only',
      async (tx) => {
        // Fail rather than count fewer rows should row-level security apply after all.
        await tx`set local row_security = off`;
        const [{ snapshot }] = await tx`select pg_export_snapshot() as snapshot`;
        const counts = await tableCounts(tx);
        const [{ version }] = await tx`select current_setting('server_version') as version`;
        if (rest.onSnapshot) await rest.onSnapshot();
        // The transaction stays open while pg_dump reads the same snapshot.
        await runPgDump(url, snapshot, file, clean);
        return { tables: counts, pgVersion: version };
      },
    );

    const size = (await stat(file)).size;
    const digest = await sha256(file);
    for (const key of needed) {
      await store.put(key, { file });
      const sidecar = {
        version: 1,
        database: name,
        key,
        takenAt,
        size,
        sha256: digest,
        pgVersion,
        tables,
      };
      await store.put(sidecarKey(key), { body: `${JSON.stringify(sidecar, null, 2)}\n` });
    }
    return { name, keys: needed };
  } catch (e) {
    throw cleanError(e, clean);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
    if (work) await rm(work, { recursive: true, force: true });
  }
}

// ---- The run ----

/** The whole run; resolves to the exit code (0 when every database and the heartbeat succeeded). */
export async function runBackup({
  env = process.env,
  now = () => new Date(),
  fetch = globalThis.fetch,
  log = console.log,
  ...rest
} = {}) {
  const raw = String(env.BACKUP_DATABASES ?? '');
  const heartbeat = env.BACKUP_HEARTBEAT_URL || '';
  const clean = cleaner([
    ...raw.split(',').flatMap((entry) => secretsOf(entry.slice(entry.indexOf('=') + 1).trim())),
    ...secretsOf(heartbeat, { address: true }),
  ]);
  const say = (line) => log(clean(line));

  try {
    const databases = parseDatabases(raw);
    if (!env.BACKUP_STORE) throw new BackupError('BACKUP_STORE is not set');
    const store = openStore(env.BACKUP_STORE, { now });

    const failed = [];
    for (const { name, url } of databases) {
      try {
        const { keys } = await backupDatabase({ name, url, store, now, ...rest });
        say(
          keys.length === 0
            ? `backup ${name}: today's copies are complete; nothing to do`
            : `backup ${name}: ok, wrote ${keys.join(', ')}`,
        );
      } catch (e) {
        failed.push(name);
        say(`backup ${name}: FAILED: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (failed.length > 0) {
      say(`backup: FAILED for ${failed.join(', ')}; the heartbeat is not requested`);
      return 1;
    }

    if (!heartbeat) {
      say('backup: ok; BACKUP_HEARTBEAT_URL is not set, so no heartbeat');
      return 0;
    }
    try {
      const res = await fetch(heartbeat, { method: 'GET', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        say(`backup: every copy is written, but the heartbeat answered ${res.status}`);
        return 1;
      }
    } catch (e) {
      say(`backup: every copy is written, but the heartbeat failed: ${e?.message ?? e}`);
      return 1;
    }
    say('backup: ok; heartbeat sent');
    return 0;
  } catch (e) {
    say(`backup: FAILED: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const usage =
    'pnpm backup:run (no options: it reads BACKUP_DATABASES, BACKUP_STORE, BACKUP_HEARTBEAT_URL)';
  if (!checkOptions(process.argv.slice(2), [], usage)) process.exit(2);
  process.exit(await runBackup());
}
