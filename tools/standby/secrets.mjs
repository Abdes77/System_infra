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
 * The keys of the sealed database credentials: a switch needs the first ring once region `na` has
 * tenants or with `--registry`, which also opens the queue's credential with the second one.
 */
const KEY_RINGS = ['DATABASE_SECRET_KEYS', 'DATABASE_DISPATCH_SECRET_KEYS'];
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

/**
 * The secrets of a key ring `<kid>:<key>,...`, also of a malformed one: the whole text, each entry,
 * each entry's key, and the same key in hexadecimal.
 */
function ringSecrets(text) {
  const entries = text.split(',').map((entry) => entry.trim());
  const keys = entries.map((entry) => entry.slice(entry.indexOf(':') + 1).trim());
  const bytes = keys.map((key) => Buffer.from(key, 'base64').toString('hex'));
  return [text, ...entries, ...keys, ...bytes].filter((s) => s.length >= MIN_PLAIN_SECRET);
}

/** Whether the variable `name` holds a secret of the standby or of a switch (`standbySecrets`). */
const isSecretName = (name) =>
  MAP_NAME.test(name) ||
  DB_URL_NAME.test(name) ||
  SWITCH_NAME.test(name) ||
  KEY_RINGS.includes(name) ||
  name === 'VERCEL_TOKEN' ||
  name === 'STANDBY_HEARTBEAT_URL';

/** `env` without those variables: for a command that needs none of them (a build, an install). */
export function withoutSecrets(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !isSecretName(name)));
}

/**
 * An argument of the command line as a message may show it: an option's name, never a value. A cut
 * text (`checkOptions` cuts at 20 characters) would hold the start of a password no cleaner finds.
 */
export function shownArg(arg) {
  const option = /^(--[a-z][a-z-]*)(=.*)?$/s.exec(arg);
  if (!option) return 'a value';
  return option[2] === undefined ? arg : `${option[1]}=...`;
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
    } else if (KEY_RINGS.includes(name)) out.push(...ringSecrets(value));
    else if (name === 'VERCEL_TOKEN') out.push(value);
    else if (name === 'STANDBY_HEARTBEAT_URL') out.push(...secretsOf(value, { address: true }));
  }
  return out;
}

/**
 * A `cleaner` over every value of `STANDBY_*_URLS`, `SWITCH_*`, the database URL variables,
 * the two key rings, `VERCEL_TOKEN` and `STANDBY_HEARTBEAT_URL` (host and path included) of `env`.
 */
export function standbyCleaner(env = process.env) {
  return cleaner(standbySecrets(env));
}

/**
 * An unexpected error as text for the terminal: its stack, its plain properties and its causes, clean.
 * Not `console.error(e)`: Node prints an invalid URL whole (`input`), with its password.
 */
export function errorText(e, clean, depth = 0) {
  if (!(e instanceof Error)) return clean(String(e));
  const lines = [e.stack ?? `${e.name}: ${e.message}`];
  for (const [key, value] of Object.entries(e)) {
    if (typeof value === 'string' || typeof value === 'number') lines.push(`  ${key}: ${value}`);
  }
  if (e.cause !== undefined && depth < 3) {
    lines.push(`  cause: ${errorText(e.cause, clean, depth + 1)}`);
  }
  return clean(lines.join('\n'));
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
