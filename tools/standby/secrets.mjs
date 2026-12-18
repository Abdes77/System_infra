// The secret handling of the standby commands (docs/design/part-31.md 4.1, KSB5): no URL, password
// or heartbeat address leaves a standby command. A thin module over the backup's rules: `cleaner`
// of tools/backup/run.mjs (every secret replaced by `***`, then every remaining URL by `<url>`) and
// `secretsOf` of tools/backup/restore.mjs (a URL, its password as written and decoded and, for an
// address, its host and path). Nothing here parses a secret a second way.
import { secretsOf } from '../backup/restore.mjs';
import { cleaner } from '../backup/run.mjs';

/** A failed or refused standby command; its message is clean of secrets. */
export class StandbyError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'StandbyError';
    this.code = code;
  }
}

/** A configuration the standby commands refuse (tools/standby/config.mjs); its message names no value. */
export class StandbyConfigError extends StandbyError {
  /** @param {string} message */
  constructor(message) {
    super('CONFIG', message);
    this.name = 'StandbyConfigError';
  }
}

/** The variables that hold a map `name=url,...` of the standby: STANDBY_URLS, STANDBY_<X>_URLS. */
const MAP_NAME = /^STANDBY_(?:[A-Z0-9_]+_)?URLS$/;
/** The connection URLs of docs/ARCHITECTURE.md section 18, of every role and database. */
const DB_URL_NAME = /(?:^|_)DATABASE_URL(?:_[A-Z0-9_]+)?$/;
/** The new values of a switch (design 2.8): `SWITCH_<TARGET>_<VARIABLE>`. */
const SWITCH_NAME = /^SWITCH_[A-Z0-9_]+$/;
/**
 * A `SWITCH_` value that is not a URL counts as a secret from this length on. Shorter plain values
 * (a flag such as `1` or `true`) would blank out every digit or word of the output that equals them.
 */
const MIN_PLAIN_SECRET = 8;

const isUrl = (text) => /^[a-z][a-z0-9+.-]*:\/\//i.test(text);

/** The secrets of one `name=url,...` map: the whole text and each entry's URL. */
function mapSecrets(text) {
  const out = [text];
  for (const entry of text.split(',')) {
    const at = entry.indexOf('=');
    out.push(...secretsOf((at >= 0 ? entry.slice(at + 1) : entry).trim()));
  }
  return out;
}

/** Every secret text of the standby's environment. */
export function standbySecrets(env = process.env) {
  const out = [];
  for (const [name, raw] of Object.entries(env)) {
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    const value = raw.trim();
    if (MAP_NAME.test(name)) out.push(...mapSecrets(value));
    else if (DB_URL_NAME.test(name)) out.push(...secretsOf(value));
    else if (SWITCH_NAME.test(name)) {
      if (isUrl(value)) out.push(...secretsOf(value));
      else if (value.length >= MIN_PLAIN_SECRET) out.push(value);
    } else if (name === 'VERCEL_TOKEN') out.push(value);
    else if (name === 'STANDBY_HEARTBEAT_URL') out.push(...secretsOf(value, { address: true }));
  }
  return out;
}

/**
 * A `cleaner` over every value of `STANDBY_*_URLS`, `SWITCH_*`, the database URL variables,
 * `VERCEL_TOKEN` and `STANDBY_HEARTBEAT_URL` (host and path included) of `env`.
 */
export function standbyCleaner(env = process.env) {
  return cleaner(standbySecrets(env));
}

/**
 * A copy of an error as a StandbyError (a StandbyConfigError stays one) with a clean message and
 * no cause, stack or other property to leak.
 */
export function cleanError(e, clean) {
  const message = clean(e instanceof Error ? e.message : String(e)) || 'failed';
  const out =
    e instanceof StandbyConfigError
      ? new StandbyConfigError(message)
      : new StandbyError(e instanceof StandbyError ? e.code : 'FAILED', message);
  out.stack = `${out.name}: ${out.message}`;
  return out;
}
