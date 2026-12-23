// The standby's configuration (docs/design/part-31.md 4.1): `loadStandbyConfig(env)` turns the
// environment into pairs of primary and standby, and refuses anything the later commands could not
// run safely, before any connection is made. Every message names variables and pair names, never a
// value, so it is clean of URLs and passwords as it is (KSB5).
//
// The maps STANDBY_URLS (the standbys, as erp_migrator), STANDBY_REPLICATOR_URLS (erp_replicator at
// the standby) and STANDBY_SOURCE_URLS (erp_replicator at the primary as the standby reaches it) are
// `name=url,...` as BACKUP_DATABASES, parsed by the backup's `parseDatabases`. The primaries come
// from the migrator's database environment (`loadDbEnv`): `platform`, `main` and every further
// tenant database by its id, lowercased with `_` written `-`; when the platform URL and `main` name
// one database, only `main` exists. With STANDBY_URLS set it is all or nothing: every primary has a
// standby and a replicator URL and every name has a primary, because the standbys are migrated as
// one environment that mirrors the primaries' (`standbyEnv`).
import { DbEnvError, loadDbEnv } from '../../packages/db/src/env.ts';
import { assertDirectUrl } from '../../packages/db/src/migrate.ts';
import { placeOf } from '../backup/restore.mjs';
import { BackupError, parseDatabases } from '../backup/run.mjs';
import { StandbyConfigError, standbyCleaner } from './secrets.mjs';

export { StandbyConfigError };

export const DEFAULT_LAG_LIMIT_SECONDS = 60;
export const DEFAULT_SEQUENCE_MARGIN = 1000;

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const MAPS = ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS'];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A positive integer from `name`, or `fallback` when the variable is unset or empty. */
function positiveInteger(env, name, fallback) {
  const raw = text(env[name]);
  if (raw === '') return fallback;
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new StandbyConfigError(`${name} is not a positive integer`);
  }
  return Number(raw);
}

/**
 * One map as `Map(name -> url)`; an unset or empty variable is an empty map. The parser's own
 * messages name the variable and an entry's name or position only; its phrase "postgres:// URL"
 * is said without the scheme, so no message carries URL text at all.
 */
function readMap(env, label) {
  const raw = text(env[label]);
  if (raw === '') return new Map();
  let entries;
  try {
    entries = parseDatabases(raw, label);
  } catch (e) {
    if (e instanceof BackupError) {
      throw new StandbyConfigError(e.message.replaceAll('postgres:// URL', 'PostgreSQL URL'));
    }
    throw new StandbyConfigError(`${label} could not be read`);
  }
  for (const { name, url } of entries) direct(url, `${label} entry "${name}"`);
  return new Map(entries.map((e) => [e.name, e.url]));
}

/**
 * Refuses a pooler or malformed URL; `what` names the variable and the entry. A URL that passes has
 * a place (`placeOf` of the restore: host, port and database, every local host as `localhost`), so
 * two URLs that name one database compare equal however they write it.
 */
export function direct(url, what) {
  try {
    assertDirectUrl(url);
    if (placeOf(url) === null) throw new Error('not a postgres:// URL');
  } catch (e) {
    const why = e instanceof Error && e.name === 'PoolerUrlError' ? 'a pooler' : 'not a valid';
    throw new StandbyConfigError(
      `${what} is ${why} database URL; the standby commands need the direct URL ` +
        '(replication, advisory locks and per-file transactions do not pass a pooler)',
    );
  }
}

/**
 * The pair name of the tenant database `id`, with `_` written `-`; `source` says where the id comes
 * from (a variable, a registry row).
 */
export function pairNameOf(id, source) {
  const name = id.replaceAll('_', '-');
  // `platform` names the platform database's pair (standbyEnv); a tenant database of that name
  // would replace it or be left without a standby.
  if (name === 'platform') {
    throw new StandbyConfigError(
      `the tenant database of ${source} gives the pair name "platform", which is the platform database's`,
    );
  }
  if (!NAME.test(name)) {
    throw new StandbyConfigError(
      `the tenant database of ${source} gives the pair name "${name}", which does not match ^[a-z0-9][a-z0-9-]*$`,
    );
  }
  return name;
}

/** Every two of `entries` (`[name, url]`) that reach one database, as `[earlier name, name]`. */
export function samePlaces(entries) {
  const seen = new Map();
  const out = [];
  for (const [name, url] of entries) {
    const place = placeOf(url);
    if (seen.has(place)) out.push([seen.get(place), name]);
    else seen.set(place, name);
  }
  return out;
}

/** The primaries of the migrator's environment by pair name: `platform`, `main`, the others. */
export function primariesOf(env) {
  let db;
  try {
    db = loadDbEnv('migrator', env);
  } catch (e) {
    // DbEnvError names the missing variables only.
    if (e instanceof DbEnvError) throw new StandbyConfigError(e.message);
    throw new StandbyConfigError('the database environment could not be read');
  }
  const primaries = new Map();
  const add = (name, url) => {
    direct(url, `the primary "${name}"`);
    primaries.set(name, url);
  };
  const { platformUrl, tenantUrls } = db;
  add('main', tenantUrls.main);
  for (const [id, url] of Object.entries(tenantUrls)) {
    if (id !== 'main') add(pairNameOf(id, `TENANT_DATABASE_URL_${id.toUpperCase()}`), url);
  }
  direct(platformUrl, 'the primary "platform"');
  const shared = placeOf(platformUrl) === placeOf(tenantUrls.main);
  if (!shared) add('platform', platformUrl);
  // Two pairs on one primary database would publish and copy it twice.
  const [clash] = samePlaces(primaries);
  if (clash) {
    throw new StandbyConfigError(
      `the primaries "${clash[0]}" and "${clash[1]}" name the same database; give each database one URL variable`,
    );
  }
  return { primaries, shared };
}

/**
 * The standby configuration of `env`: `{ pairs, lagLimitSeconds, sequenceMargin, heartbeatUrl,
 * hostingRegion, clean }`. `pairs` is empty when STANDBY_URLS is unset or empty (CI passes an unset
 * secret as an empty string); each pair is `{ name, primaryUrl, standbyUrl, replicatorUrl,
 * sourceUrl? }`, in the order platform, main, the other tenant databases. Throws
 * StandbyConfigError, whose message is clean.
 */
export function loadStandbyConfig(env = process.env) {
  const clean = standbyCleaner(env);
  const lagLimitSeconds = positiveInteger(
    env,
    'STANDBY_LAG_LIMIT_SECONDS',
    DEFAULT_LAG_LIMIT_SECONDS,
  );
  const sequenceMargin = positiveInteger(env, 'STANDBY_SEQUENCE_MARGIN', DEFAULT_SEQUENCE_MARGIN);
  const heartbeatUrl = text(env.STANDBY_HEARTBEAT_URL) || undefined;
  const hostingRegion = text(env.STANDBY_HOSTING_REGION) || undefined;
  const base = { lagLimitSeconds, sequenceMargin, heartbeatUrl, hostingRegion, clean };

  const [standbys, replicators, sources] = MAPS.map((label) => readMap(env, label));
  if (standbys.size === 0) return { pairs: [], ...base };

  const { primaries, shared } = primariesOf(env);
  const order = [...primaries.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  for (const [label, map] of [
    ['STANDBY_URLS', standbys],
    ['STANDBY_REPLICATOR_URLS', replicators],
    ['STANDBY_SOURCE_URLS', sources],
  ]) {
    for (const name of map.keys()) {
      if (primaries.has(name)) continue;
      const why =
        name === 'platform' && shared
          ? 'the platform URL and "main" name one database, so only the pair "main" exists'
          : `no primary database of the environment is named "${name}" (the names are ${order.join(', ')})`;
      throw new StandbyConfigError(`${label} names "${name}": ${why}`);
    }
  }
  const pairs = order.map((name) => {
    const primaryUrl = primaries.get(name);
    const standbyUrl = standbys.get(name);
    const replicatorUrl = replicators.get(name);
    if (!standbyUrl) {
      throw new StandbyConfigError(
        `STANDBY_URLS has no entry for the primary "${name}"; every primary needs a standby`,
      );
    }
    if (!replicatorUrl) {
      throw new StandbyConfigError(`STANDBY_REPLICATOR_URLS has no entry for "${name}"`);
    }
    if (placeOf(standbyUrl) === placeOf(primaryUrl)) {
      throw new StandbyConfigError(`STANDBY_URLS entry "${name}" names its primary database`);
    }
    const pair = { name, primaryUrl, standbyUrl, replicatorUrl };
    const sourceUrl = sources.get(name);
    if (sourceUrl) pair.sourceUrl = sourceUrl;
    return pair;
  });
  const [clash] = samePlaces(pairs.map((p) => [p.name, p.standbyUrl]));
  if (clash) {
    throw new StandbyConfigError(
      `STANDBY_URLS entries "${clash[0]}" and "${clash[1]}" name the same database`,
    );
  }
  return { pairs, ...base };
}

const rank = (name) => (name === 'platform' ? 0 : name === 'main' ? 1 : 2);

/**
 * The URL by which the standby of `pair` reaches its primary as erp_replicator (STANDBY_SOURCE_URLS):
 * only `init` and the watcher's beat need it, so it is checked where they use it.
 */
export function requireSource(pair) {
  if (!pair.sourceUrl) {
    throw new StandbyConfigError(
      `STANDBY_SOURCE_URLS has no entry for "${pair.name}"; this command needs the primary's address as the standby reaches it`,
    );
  }
  return pair.sourceUrl;
}

/**
 * The migrator's variables of the standbys, in the layout of the primaries: the platform URL and
 * `main` are one standby when only `main` exists, else the standbys of `platform` and `main`; every
 * further pair is the tenant database of its id (`b-2` is `..._B_2`). A list without `main` gives the
 * variables of what it holds, and none of the rest. For `migrate({ env })`.
 */
export function standbyEnv(config) {
  if (config.pairs.length === 0) {
    throw new StandbyConfigError('no standby is configured (STANDBY_URLS is empty)');
  }
  const pairs = new Map(config.pairs.map((p) => [p.name, p]));
  const main = pairs.get('main');
  const platform = pairs.get('platform') ?? main;
  const out = {};
  if (platform) out.MIGRATOR_PLATFORM_DATABASE_URL = platform.standbyUrl;
  if (main) out.MIGRATOR_TENANT_DATABASE_URL = main.standbyUrl;
  for (const [name, pair] of pairs) {
    if (name === 'platform' || name === 'main') continue;
    out[`MIGRATOR_TENANT_DATABASE_URL_${name.toUpperCase().replaceAll('-', '_')}`] =
      pair.standbyUrl;
  }
  return out;
}
