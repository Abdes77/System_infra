// The one source of the databases the copy tools work on (backup:run, backup:verify,
// backup:restore), and the texts of it that no output may hold. BACKUP_DATABASES is either the
// list (`name=url`, comma-separated; a comma or `=` inside a password is percent-encoded) or the
// word `registry`: the platform database of BACKUP_PLATFORM_URL and every tenant database of
// `platform.databases` that holds tenant data (kind `shared` or `dedicated`, state `active` or
// `draining`). The address of each is BACKUP_DATABASE_URL_<ID>, else its sealed `backup` credential
// opened with DATABASE_SECRET_KEYS.
import { fileURLToPath } from 'node:url';

const NAME = /^[a-z0-9][a-z0-9-]*$/;
// A registry id (as `pnpm db:databases` accepts it): it has no `-`, so two ids never share a name.
const ID = /^[a-z0-9][a-z0-9_]*$/;
const PLATFORM = 'platform';

/** Whether BACKUP_DATABASES asks for the databases of the registry. */
export const isRegistry = (env) => String(env?.BACKUP_DATABASES ?? '').trim() === 'registry';

/** A failed copy; its message is clean of secrets. */
export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}

/**
 * The pieces of the user part of a connection URL whose password holds an unencoded `/`, `?`, `#`,
 * `@` or `,`: the driver ends the host at such a character, so it takes `user:<first piece>` or a
 * later piece for the host and its error names it (`getaddrinfo ENOTFOUND user:<piece>`). Pieces
 * of one or two characters are left out: removing them would make every line unreadable.
 */
function brokenPassword(url) {
  const rest = url.replace(/^[^:/]*:\/\//, '');
  // An `@` of a real query (`?key=a@b`) ends no user part, unless there is no other one.
  const plain = rest.replace(/\?\w+=.*$/s, '');
  const head = plain.includes('@') ? plain : rest;
  const user = head.slice(0, Math.max(head.lastIndexOf('@'), 0));
  if (!/[/?#@,]/.test(user)) return [];
  const password = user.slice(user.indexOf(':') + 1);
  return [user, password, ...user.split(/[/?#@,]/), ...password.split(/[/?#@,]/)]
    .flatMap((piece) => {
      try {
        return [piece, decodeURIComponent(piece)];
      } catch {
        return [piece];
      }
    })
    .filter((piece) => piece.length > 2);
}

/**
 * The texts of a connection URL (or, with `address`, of a heartbeat address) that must never be
 * printed: the URL, its password as written and decoded and, for an address, host and path (the
 * path and query of a heartbeat carry its token).
 */
export function secretsOf(url, { address = false } = {}) {
  if (!url) return [];
  const out = address ? [url] : [url, ...brokenPassword(url)];
  try {
    const u = new URL(url);
    for (const p of [u.password, u.searchParams.get('password')]) {
      if (!p) continue;
      out.push(p);
      try {
        out.push(decodeURIComponent(p));
      } catch {
        // not percent-encoded
      }
    }
    if (address) out.push(`${u.host}${u.pathname}${u.search}`, `${u.host}${u.pathname}`);
  } catch {
    // not a URL: the text itself is the secret
  }
  return out;
}

/** The secrets of the variables of the registry form; none while they are unset. */
function registrySecrets(env) {
  const urls = Object.entries(env ?? {})
    .filter(([k]) => k === 'BACKUP_PLATFORM_URL' || k.startsWith('BACKUP_DATABASE_URL_'))
    .flatMap(([, v]) => secretsOf(String(v ?? '').trim()));
  // The key ring whole, each entry and each key without its id.
  const ring = String(env?.DATABASE_SECRET_KEYS ?? '').trim();
  const keys = ring
    .split(',')
    .flatMap((entry) => [entry.trim(), entry.slice(entry.indexOf(':') + 1).trim()]);
  return [...urls, ring, ...keys].filter(Boolean);
}

/**
 * The secrets of the variables that hold addresses and keys, also of a malformed list, so a cleaner
 * can be built before anything is parsed. Never throws.
 */
export function backupSecrets(env) {
  const list = (isRegistry(env) ? '' : String(env?.BACKUP_DATABASES ?? ''))
    .split(',')
    .flatMap((entry) => {
      const at = entry.indexOf('=');
      const out = secretsOf(entry.slice(at + 1).trim());
      // Without a readable name the text before `=` may be part of an address as well.
      if (!NAME.test(entry.slice(0, Math.max(at, 0)).trim())) out.push(...secretsOf(entry.trim()));
      return out;
    });
  return [...list, ...registrySecrets(env)];
}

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
      // From the second entry on by number: there the "name" may be a piece of the password before
      // it, when that holds an unencoded comma. Nothing stands before the first one.
      const which = i === 0 ? `"${name}"` : i + 1;
      throw new BackupError(`${label} entry ${which} has no postgres:// URL`);
    }
    if (seen.has(name)) throw new BackupError(`${label} names "${name}" twice`);
    seen.add(name);
    return { name, url };
  });
}

/** The platform database cannot be read, so the databases of the registry are unknown. */
export class RegistryUnreadable extends BackupError {
  constructor(message) {
    super(message);
    this.code = 'PLATFORM_UNREADABLE';
  }
}

const isPostgresUrl = (url) => /^postgres(ql)?:\/\//.test(url);

/** The tenant databases that hold tenant data, each with its sealed `backup` credential or null. */
async function readRegistry(url) {
  // Not `RegistryUnreadable`: a restore takes that for a lost platform and goes on without its sources.
  const { openRegistry } = await loadTypeScript('./registry-connection.ts').catch((e) => {
    throw new BackupError(
      `the registry form needs tsx, which could not load registry-connection.ts: ${e?.message ?? e}; ` +
        'install the packages of the repository, or give BACKUP_DATABASES as a list',
    );
  });
  let sql;
  try {
    sql = openRegistry(url);
    // The tables, not platform_api: the backup role holds pg_read_all_data and needs no EXECUTE.
    return await sql`
      select d.id, c.sealed
        from platform.databases d
        left join platform.database_credentials c on c.database_id = d.id and c.role = 'backup'
       where d.kind in ('shared', 'dedicated') and d.state in ('active', 'draining')
       order by d.id`;
  } catch (e) {
    let why = String(e?.message || e?.code || 'failed');
    for (const s of secretsOf(url)) why = why.replaceAll(s, '***');
    throw new RegistryUnreadable(`the platform database could not be read: ${why}`);
  } finally {
    await sql?.end({ timeout: 1 }).catch(() => {});
  }
}

// Plain node cannot load TypeScript (packages/db/src/contract.ts), and only the registry form needs
// it: its connection carries the product's JSON types and seal.ts opens a credential. So these are
// loaded through tsx when they are asked for, never by the list form.
async function loadTypeScript(path) {
  const { tsImport } = await import('tsx/esm/api');
  return tsImport(fileURLToPath(new URL(path, import.meta.url)), import.meta.url);
}
const loadSeal = () => loadTypeScript('../../packages/db/src/seal.ts');

/** The address of one registry database; throws with a text that holds no secret of its own. */
async function addressOf({ id, sealed }, env, seal) {
  const variable = `BACKUP_DATABASE_URL_${id.toUpperCase()}`;
  const own = String(env[variable] ?? '').trim();
  if (own) {
    if (!isPostgresUrl(own)) throw new BackupError(`${variable} is not a postgres:// URL`);
    return own;
  }
  if (!sealed) {
    throw new BackupError(
      `it has no backup credential: set ${variable}, or seal one for the role backup ` +
        '(pnpm db:databases set-credential)',
    );
  }
  if (!String(env.DATABASE_SECRET_KEYS ?? '').trim()) {
    throw new BackupError(`its credential is sealed and DATABASE_SECRET_KEYS is not set`);
  }
  let url;
  try {
    const { openSecret, credentialAad, loadSecretKeys } = await seal();
    url = openSecret(sealed, credentialAad(id, 'backup'), loadSecretKeys(env));
  } catch (e) {
    throw new BackupError(`its sealed credential could not be opened: ${e?.message ?? e}`);
  }
  if (!isPostgresUrl(url)) throw new BackupError('its sealed credential is no postgres:// URL');
  return url;
}

/** `backupSources` of the registry form; without `addresses` only the names are answered. */
async function registrySources(env, addresses) {
  const platformUrl = String(env.BACKUP_PLATFORM_URL ?? '').trim();
  if (!platformUrl) {
    throw new BackupError('BACKUP_PLATFORM_URL is not set; BACKUP_DATABASES=registry needs it');
  }
  if (!isPostgresUrl(platformUrl)) {
    throw new BackupError('BACKUP_PLATFORM_URL is not a postgres:// URL');
  }
  const rows = await readRegistry(platformUrl);
  const databases = [{ name: PLATFORM, url: platformUrl }];
  const secrets = [];
  let loaded;
  const seal = () => {
    loaded ??= loadSeal();
    return loaded;
  };
  for (const row of rows) {
    const name = row.id.replaceAll('_', '-');
    if (!ID.test(row.id) || name === PLATFORM) {
      // `unnamed`: no name of its own in the store, so no copy can count for it.
      databases.push({
        name: `database ${JSON.stringify(row.id)}`,
        error: 'its id gives no name of its own in the store',
        unnamed: true,
      });
      continue;
    }
    if (!addresses) {
      databases.push({ name });
      continue;
    }
    if (row.sealed) secrets.push(row.sealed);
    try {
      const url = await addressOf(row, env, seal);
      secrets.push(...secretsOf(url));
      databases.push({ name, url });
    } catch (e) {
      databases.push({ name, error: e.message });
    }
  }
  return { databases, secrets };
}

/**
 * The databases to work on: `{ databases, secrets }`. An entry of `databases` is `{ name, url }`,
 * or `{ name, error }` for one whose address could not be found (the list form never makes one);
 * `secrets` are further texts, learned on the way, that no output may hold.
 * Rejects for a malformed list and for an unset variable; with `optional` an unset one gives `[]`.
 * In the registry form it rejects without BACKUP_PLATFORM_URL and, with `RegistryUnreadable`, when
 * the platform database cannot be read; `addresses: false` asks for the names only (`{ name }`),
 * without opening any credential.
 */
export async function backupSources(env, { optional = false, addresses = true } = {}) {
  if (isRegistry(env)) return registrySources(env, addresses);
  const raw = String(env?.BACKUP_DATABASES ?? '');
  const databases = optional && !raw.trim() ? [] : parseDatabases(raw);
  return { databases, secrets: [] };
}
