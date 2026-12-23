// The one source of the databases the copy tools work on (backup:run, backup:verify,
// backup:restore): the list BACKUP_DATABASES (`name=url`, comma-separated; a comma or `=` inside a
// password is percent-encoded), and the texts of it that no output may hold.

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** A failed copy; its message is clean of secrets. */
export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}

/**
 * The texts of a connection URL (or, with `address`, of a heartbeat address) that must never be
 * printed: the URL, its password as written and decoded and, for an address, host and path (the
 * path and query of a heartbeat carry its token).
 */
export function secretsOf(url, { address = false } = {}) {
  if (!url) return [];
  const out = [url];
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

/**
 * The secrets of BACKUP_DATABASES, also of a malformed list, so a cleaner can be built before
 * anything is parsed. Never throws.
 */
export function backupSecrets(env) {
  return String(env?.BACKUP_DATABASES ?? '')
    .split(',')
    .flatMap((entry) => {
      const at = entry.indexOf('=');
      const out = secretsOf(entry.slice(at + 1).trim());
      // Without a readable name the text before `=` may be part of an address as well.
      if (!NAME.test(entry.slice(0, Math.max(at, 0)).trim())) out.push(...secretsOf(entry.trim()));
      return out;
    });
}

/** `name=url,name=url` to `[{ name, url }]`. Error messages never repeat an entry's text. */
export function parseDatabases(text) {
  const entries = String(text ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new BackupError('BACKUP_DATABASES names no database');
  const seen = new Set();
  return entries.map((entry, i) => {
    const at = entry.indexOf('=');
    const name = at > 0 ? entry.slice(0, at).trim() : '';
    const url = at > 0 ? entry.slice(at + 1).trim() : '';
    if (!NAME.test(name)) {
      throw new BackupError(
        `BACKUP_DATABASES entry ${i + 1} is not name=url with a name matching ^[a-z0-9][a-z0-9-]*$`,
      );
    }
    if (!/^postgres(ql)?:\/\//.test(url)) {
      // A "name" before something that is no address may be a piece of a password that holds an
      // unencoded comma, so the entry is then given by its number.
      const which = url.includes('://') ? `"${name}"` : i + 1;
      throw new BackupError(`BACKUP_DATABASES entry ${which} has no postgres:// URL`);
    }
    if (seen.has(name)) throw new BackupError(`BACKUP_DATABASES names "${name}" twice`);
    seen.add(name);
    return { name, url };
  });
}

/**
 * The databases to work on: `{ databases, secrets }`. An entry of `databases` is `{ name, url }`,
 * or `{ name, error }` for one whose address could not be found (the list form never makes one);
 * `secrets` are further texts, learned on the way, that no output may hold.
 * Rejects for a malformed list and for an unset variable; with `optional` an unset one gives `[]`.
 */
export async function backupSources(env, { optional = false } = {}) {
  const raw = String(env?.BACKUP_DATABASES ?? '');
  const databases = optional && !raw.trim() ? [] : parseDatabases(raw);
  return { databases, secrets: [] };
}
