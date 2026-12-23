// The pairs of the registry (track TS7C, docs/design/part-31.md 2.13): `loadRegistryConfig(env)` is
// the configuration of `loadStandbyConfig` with the standbys of the registry databases beside the
// environment's. A registry database is a row of `platform.databases`, its standby a row of
// `platform.database_standbys`, and the four URLs of its pair are sealed credentials opened with
// DATABASE_SECRET_KEYS: the registry's `migrator` and `replicator` reach the primary, the standby's
// `migrator` and `replicator` the standby. A database the environment names belongs to the
// environment, as in `databaseUrl` of @erp/db: a registry standby of its id is never a pair.
//
// The registry is read on the side of the platform database that is the primary now
// (`choosePlatformSide`), so it is right after a switch as well, and in a disaster on the copy.
//
// No message holds a URL, a password, a key or a sealed value. An opened URL is unknown to the
// cleaner of the environment, so whoever loads this configuration prints through its `clean`.
//
// `CONTROL_PLANE_REGION` and `servingRegion` are the one answer of today; track TS7B replaces both by
// its table of regions.
import { DbEnvError } from '../../packages/db/src/env.ts';
import { loadSecretKeys } from '../../packages/db/src/seal.ts';
import {
  listStandbyRows,
  openCredentials,
  StandbyRegistryError,
} from '../../packages/db/src/standby-registry.ts';
import { secretsOf } from '../backup/restore.mjs';
import { cleaner } from '../backup/run.mjs';
import { direct, loadStandbyConfig, pairNameOf, primariesOf, samePlaces } from './config.mjs';
import { closeDb, connectDb, withDeadline } from './roles.mjs';
import { cleanError, StandbyConfigError, StandbyError, standbySecrets } from './secrets.mjs';

/** The region of the platform database and of every database the environment names. */
export const CONTROL_PLANE_REGION = 'eu';

/** The region whose programs serve a database of `region`: Canada is served by North America. */
export const servingRegion = (region) => (region === 'ca' ? 'na' : region);

/** How long a side of the platform database may take to answer, and each later read of it. */
export const SIDE_TIMEOUT_MS = 5_000;

const APP = 'erp-standby-registry';
const KINDS = ['shared', 'dedicated'];
const SERVING = ['active', 'draining'];
/** The states of a standby that stands for something; `preparing`, `switched`, `retired` do not. */
const USABLE = ['copying', 'streaming', 'disabled'];
/** The roles a pair works with, on both sides. */
const PAIR_ROLES = ['migrator', 'replicator'];

const databaseIdOf = (pairName) => pairName.replaceAll('-', '_');

/**
 * @typedef {'use' | 'rebuild'} Purpose `rebuild` also loads the pairs whose standby is `switched`
 * @typedef {{ region?: string, disaster?: boolean, purpose?: Purpose }} Selection
 * @typedef {{ name: string, databaseId: string, registered: boolean, state: string | null,
 *   primaryUrl: string, standbyUrl: string, replicatorUrl: string, sourceUrl?: string }} RegistryPair
 * @typedef {{ silent: string } | { role: string, pair: string | null, changedAt: Date | null }} SideState
 */

// ---------- secrets ----------

/** Every text of DATABASE_SECRET_KEYS that must not be printed, also of a malformed list. */
function keySecrets(env) {
  const raw = (env.DATABASE_SECRET_KEYS ?? '').trim();
  if (raw === '') return [];
  const out = [raw];
  for (const entry of raw.split(',').map((e) => e.trim())) {
    out.push(entry, entry.slice(entry.indexOf(':') + 1));
  }
  try {
    out.push(...loadSecretKeys(env).map((k) => k.key.toString('hex')));
  } catch (e) {
    // Refused where a credential must be opened, not here: without one no key is needed.
    if (!(e instanceof DbEnvError)) throw e;
  }
  // A cut or misplaced value of a few letters is no key and would blank out ordinary words.
  return out.filter((text) => text.length >= 8);
}

const environmentSecrets = (env) => [...standbySecrets(env), ...keySecrets(env)];

// ---------- which side of the platform database is read ----------

/**
 * Which side of the platform's pair `name` holds the registry of now: `{ side, warning }`, or a
 * StandbyError with nothing read. `primary` and `standby` are what the two databases the environment
 * names say of themselves (`standby.state`), `{ silent: <reason> }` for one that did not answer;
 * `standby` is left out when the platform database has no pair. Pure. After a switch, until the
 * operator has changed the variables, the environment's primary is the old one: the side whose role
 * is `primary` counts, of two the one that became it later (as `cleanupDecision` of switch.mjs
 * tells an old primary from the live one). A copy is read in a disaster only.
 *
 * @param {string} name
 * @param {SideState} primary
 * @param {SideState} [standby]
 * @param {{ disaster?: boolean }} [options]
 * @returns {{ side: 'primary' | 'standby', warning: string | null }}
 */
export function choosePlatformSide(name, primary, standby, { disaster = false } = {}) {
  const refuse = (message) =>
    new StandbyError('PLATFORM', `${message}; the registry was not read and nothing was changed`);
  const own = `the primary of "${name}"`;
  const other = `the standby of "${name}"`;
  const silent = (what, state) => `${what} does not answer (${state.silent})`;
  const isSilent = (state) => state?.silent !== undefined;
  const ofPair = (role) => !isSilent(standby) && standby?.role === role && standby.pair === name;
  const old = `${other} was opened as the primary: the registry is read there, and the variables of the environment still name the old side`;

  if (isSilent(primary)) {
    if (ofPair('primary')) return { side: 'standby', warning: old };
    if (standby === undefined) throw refuse(silent('the platform database', primary));
    if (isSilent(standby)) throw refuse(`${silent(own, primary)} and ${silent(other, standby)}`);
    if (disaster && ofPair('standby')) {
      return {
        side: 'standby',
        warning: `${silent(own, primary)}: the registry is read from the copy at its standby`,
      };
    }
    throw refuse(
      `${silent(own, primary)} and its standby was not opened as the primary (standby.state.role is ${standby.role})`,
    );
  }
  if (ofPair('primary') && (primary.role !== 'primary' || primary.changedAt < standby.changedAt)) {
    return { side: 'standby', warning: old };
  }
  if (primary.role === 'standby') {
    const why = isSilent(standby)
      ? silent(other, standby)
      : 'no side the environment names is the primary';
    throw refuse(`${own} is itself a standby (standby.state.role is standby) and ${why}`);
  }
  return {
    side: 'primary',
    warning: isSilent(standby)
      ? `${silent(other, standby)}: the registry is read from the primary`
      : null,
  };
}

/** `standby.state` over `sql`; role `none` in a database that never got schema `standby`. */
async function readState(sql) {
  const [{ exists }] = await sql`
    select pg_catalog.to_regclass('standby.state') is not null as exists`;
  const [state] = exists
    ? await sql`select role, pair, changed_at as "changedAt" from standby.state where id = 1`
    : [];
  return {
    role: state?.role ?? 'none',
    pair: state?.pair ?? null,
    changedAt: state?.changedAt ?? null,
  };
}

/**
 * The platform database to read the registry from: `{ name, side, url, warning, sql }`, `sql` open.
 * Both sides are asked at once and have SIDE_TIMEOUT_MS each. Any failure to say what it is counts
 * as silence, with its reason: a side that refuses the login tells as little as one that is gone.
 */
async function openPlatform(env, { disaster, connect, clean }) {
  const { primaries } = primariesOf(env);
  const name = primaries.has('platform') ? 'platform' : 'main';
  const pair = loadStandbyConfig(env).pairs.find((p) => p.name === name);
  const urls = pair ? [pair.primaryUrl, pair.standbyUrl] : [primaries.get(name)];
  const sides = await Promise.all(
    urls.map(async (url) => {
      const sql = connect(url, APP);
      try {
        const state = await withDeadline(
          SIDE_TIMEOUT_MS,
          'the connection',
          () => readState(sql),
          () => closeDb(sql),
        );
        return { url, sql, state };
      } catch (e) {
        return { url, sql, state: { silent: cleanError(e, clean).message } };
      }
    }),
  );
  let chosen;
  try {
    const { side, warning } = choosePlatformSide(name, sides[0].state, sides[1]?.state, {
      disaster,
    });
    const { url, sql } = sides[side === 'primary' ? 0 : 1];
    chosen = { name, side, url, warning, sql };
    return chosen;
  } finally {
    // Not awaited: a side that hangs would take another second.
    for (const { sql } of sides) if (sql !== chosen?.sql) void closeDb(sql);
  }
}

// ---------- the pairs ----------

/** The four URLs of the pair of `id`, each a direct URL; `open` as in `registryConfigOf`. */
async function openPair(id, open, remember) {
  const sides = {};
  for (const [side, table] of [
    ['registry', 'database_credentials'],
    ['standby', 'standby_credentials'],
  ]) {
    const urls = await open(id, table);
    for (const url of urls.values()) remember(url);
    for (const role of PAIR_ROLES) {
      const what = `the ${side} credential of ${id} for role ${role}`;
      const url = urls.get(role);
      if (url === undefined) throw new StandbyConfigError(`${what} is missing`);
      direct(url, what);
    }
    sides[side] = urls;
  }
  return {
    primaryUrl: sides.registry.get('migrator'),
    standbyUrl: sides.standby.get('migrator'),
    replicatorUrl: sides.standby.get('replicator'),
    sourceUrl: sides.registry.get('replicator'),
  };
}

/** The pair name of a registry id; an id that does not come back from its name would mix up two. */
function registryNameOf(id) {
  const name = pairNameOf(id, `the registry row "${id}"`);
  if (databaseIdOf(name) !== id) {
    throw new StandbyConfigError(`the registry row "${id}" has an id that makes no pair name`);
  }
  return name;
}

/**
 * The configuration of `loadRegistryConfig` from the rows: `databases` (`{ id, kind, region, state }`
 * of `platform.databases`), `standbys` (`listStandbyRows`) and `open(id, table)`, which gives a
 * `Map(role -> url)` of the opened credentials. Reaches no database itself.
 *
 * With `disaster` a registry database that cannot be a pair goes to `lost` with its reason, because
 * one bad database must not stop the switch of its region; an error that is not about one database
 * (the platform's connection) is thrown all the same.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ databases: any[], standbys: any[], open: (id: string, table: any) => Promise<Map<string, string>> }} rows
 * @param {Selection} [selection]
 */
export async function registryConfigOf(
  env,
  { databases, standbys, open },
  { region, disaster = false, purpose = 'use' } = {},
) {
  const { pairs: configured, ...base } = loadStandbyConfig(env);
  const { primaries } = primariesOf(env);
  const secrets = environmentSecrets(env);
  const stateOf = new Map(standbys.map((s) => [s.id, s.state]));
  const loads = (state) => state !== 'switched' || purpose === 'rebuild';

  // The environment's own: its databases, their pairs, and all of it in the control plane's region.
  const named = new Set([...primaries.keys()].filter((n) => n !== 'platform').map(databaseIdOf));
  const environment = configured.map((pair) => {
    const databaseId = databaseIdOf(pair.name);
    return { ...pair, databaseId, registered: false, state: stateOf.get(databaseId) ?? null };
  });
  const inRegion = (r) => region === undefined || region === r;
  const here = inRegion(CONTROL_PLANE_REGION) ? environment : [];

  const served = databases
    .filter((d) => KINDS.includes(d.kind) && SERVING.includes(d.state))
    .filter((d) => inRegion(named.has(d.id) ? CONTROL_PLANE_REGION : servingRegion(d.region)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  /** @type {Map<string, string>} */
  const lost = new Map();
  const registered = [];
  for (const { id } of served) {
    const state = stateOf.get(id);
    const isPair = USABLE.includes(state) || (state === 'switched' && loads(state));
    if (named.has(id) || !isPair) continue;
    try {
      const name = registryNameOf(id);
      const urls = await openPair(id, open, (url) => secrets.push(...secretsOf(url)));
      registered.push({ name, databaseId: id, registered: true, state, ...urls });
    } catch (e) {
      if (!(e instanceof StandbyConfigError || e instanceof StandbyRegistryError)) throw e;
      if (!disaster) throw new StandbyConfigError(e.message);
      lost.set(id, e.message);
    }
  }

  // No two databases of all pairs on one place, those the environment names included, whatever the
  // region: a standby that is another pair's database would be emptied and overwritten.
  const places = [
    ...[...primaries].map(([name, url]) => [{ name, side: 'primary' }, url]),
    ...environment.map((p) => [{ name: p.name, side: 'standby' }, p.standbyUrl]),
    ...registered.flatMap((p) => [
      [{ name: p.name, side: 'primary', id: p.databaseId }, p.primaryUrl],
      [{ name: p.name, side: 'standby', id: p.databaseId }, p.standbyUrl],
    ]),
  ];
  for (const [a, b] of samePlaces(places)) {
    const message =
      a.name === b.name
        ? `the standby of "${b.name}" names its primary database`
        : `the ${a.side} of "${a.name}" and the ${b.side} of "${b.name}" name the same database`;
    // In a disaster both go: nothing here tells which of the two is right.
    const ids = [a, b].filter((x) => x.id !== undefined).map((x) => x.id);
    if (!disaster || ids.length === 0) throw new StandbyConfigError(message);
    for (const id of ids) if (!lost.has(id)) lost.set(id, message);
  }

  // What nothing protects. A database in `lost` has a standby and is reported there.
  const hasPair = new Set(environment.map((p) => p.databaseId));
  const protects = (id, state) =>
    named.has(id) || id === 'platform'
      ? hasPair.has(id) && (state === undefined || USABLE.includes(state))
      : USABLE.includes(state);
  // The platform database is no row of the registry, but a pair of it that protects nothing (an
  // old side after a switch) must not go unsaid.
  const platform = here.some((p) => p.databaseId === 'platform') ? ['platform'] : [];
  const unprotected = [...platform, ...served.map((d) => d.id)].filter(
    (id) => !protects(id, stateOf.get(id)),
  );

  return {
    ...base,
    pairs: /** @type {RegistryPair[]} */ ([
      ...here.filter((p) => loads(p.state)),
      ...registered.filter((p) => !lost.has(p.databaseId)),
    ]),
    clean: cleaner(secrets),
    unprotected,
    lost: [...lost].map(([databaseId, reason]) => ({ databaseId, reason })),
  };
}

// ---------- reading the registry ----------

/** The rows of the registry over `tx`; a table a database of before 3000 or 3105 lacks is empty. */
async function readRows(tx) {
  const [has] = await tx`
    select pg_catalog.to_regclass('platform.database_credentials') is not null as registry,
           pg_catalog.to_regclass('platform.database_standbys') is not null as standbys`;
  return {
    databases: has.registry ? await tx`select id, kind, region, state from platform.databases` : [],
    standbys: has.standbys ? await listStandbyRows(tx) : [],
  };
}

/**
 * The standby configuration of the environment and the registry: the shape of `loadStandbyConfig`
 * (`pairs`, `lagLimitSeconds`, `sequenceMargin`, `heartbeatUrl`, `hostingRegion`, `clean`) with
 * `unprotected` (ids of served registry databases without a usable standby), `lost` (`{ databaseId,
 * reason }`, in a disaster) and `platform` (`{ name, side, url, warning }`: the pair of the platform
 * database, and which side of it was read). The environment's pairs come first, then the registry's
 * by id. `region` is a serving region; without it every pair. A warning is one line to `log`.
 *
 * DATABASE_SECRET_KEYS is needed only when a credential must be opened. Every error is a
 * StandbyError with a clean message.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {Selection & { connect?: typeof connectDb, log?: (line: string) => void }} [options]
 */
export async function loadRegistryConfig(
  env = process.env,
  { region, disaster = false, purpose = 'use', connect = connectDb, log = console.error } = {},
) {
  const clean = cleaner(environmentSecrets(env));
  let sql;
  // The closed connection ends the transaction with an error of its own; this one says why.
  let late;
  try {
    const { sql: opened, ...platform } = await openPlatform(env, { disaster, connect, clean });
    sql = opened;
    if (platform.warning) log(clean(`standby registry: ${platform.warning}`));
    const read = async (run) => {
      try {
        return await withDeadline(SIDE_TIMEOUT_MS, 'reading the registry', run, () => closeDb(sql));
      } catch (e) {
        if (e?.code === 'TIMEOUT') late = e;
        throw e;
      }
    };
    // One snapshot: a swap changes both tables of credentials in one transaction, and half of it
    // here would show a standby on its own primary. Its begin has the limit of a read, and its end,
    // which changes nothing, is not waited for beyond `closeDb`: neither may hang on a lost region.
    let begun = () => {};
    let done = (_config) => {};
    const started = new Promise((resolve) => {
      begun = () => resolve(undefined);
    });
    /** @type {Promise<Awaited<ReturnType<typeof registryConfigOf>>>} */
    const loaded = new Promise((resolve) => {
      done = resolve;
    });
    const transaction = sql.begin('isolation level repeatable read read only', async (tx) => {
      begun();
      const rows = await read(() => readRows(tx));
      const open = (id, table) =>
        read(() => openCredentials(tx, id, () => loadSecretKeys(env), table, PAIR_ROLES));
      done(await registryConfigOf(env, { ...rows, open }, { region, disaster, purpose }));
    });
    // `transaction` settles first only when it failed: `loaded` is resolved before its end.
    await read(() => Promise.race([started, transaction]));
    const config = await Promise.race([loaded, transaction.then(() => loaded)]);
    return { ...config, platform };
  } catch (e) {
    throw cleanError(late ?? e, clean);
  } finally {
    if (sql) await closeDb(sql);
  }
}

/**
 * The pairs of `loadRegistryConfig`, for a caller that needs nothing else of it.
 *
 * @param {{ env?: Record<string, string | undefined> } & NonNullable<Parameters<typeof loadRegistryConfig>[1]>} [options]
 */
export async function registryPairs({ env = process.env, ...options } = {}) {
  return (await loadRegistryConfig(env, options)).pairs;
}
