// The pairs of the registry (track TS7C, docs/design/part-31.md 2.13): `loadRegistryConfig(env)` is
// the configuration of `loadStandbyConfig` with the standbys of the registry databases beside the
// environment's. A registry database is a row of `platform.databases`, its standby a row of
// `platform.database_standbys`, and the four URLs of its pair are sealed credentials opened with
// DATABASE_SECRET_KEYS (that of `dispatch`, which goes along at a switch, with
// DATABASE_DISPATCH_SECRET_KEYS): the registry's `migrator` and `replicator` reach the primary, the standby's
// `migrator` and `replicator` the standby. A database the environment names belongs to the
// environment, as in `databaseUrl` of @erp/db: a registry standby of its id is never a pair.
//
// The registry is read on the side of the platform database that is the primary now
// (`choosePlatformSide`), so it is right after a switch as well, and in a disaster on the copy.
//
// Every standby command loads through `commandConfig`: the environment alone, or with `--registry` or
// `--region` (`takeRegistryArgs`) this configuration. What the commands learn is written to the rows
// of `platform.database_standbys` by `recordStatuses` (the watcher) and `recordStreaming` (init), on
// the side of the platform database that was read.
//
// No message holds a URL, a password, a key or a sealed value. An opened URL is unknown to the
// cleaner of the environment, so whoever loads this configuration prints through its `clean`.
import { CONTROL_PLANE_REGION, servingRegion } from '../../packages/db/src/regions.ts';
import { DatabasesError, requireStandbyUrls } from '../../packages/db/src/registry-write.ts';
import { loadRoleKeys, loadSecretKeys, ringVariable } from '../../packages/db/src/seal.ts';
import {
  listStandbyRows,
  openCredentials,
  recordStandbyStatus,
  StandbyRegistryError,
  saveStandby,
} from '../../packages/db/src/standby-registry.ts';
import { placeOf, secretsOf } from '../backup/restore.mjs';
import { cleaner } from '../backup/run.mjs';
import { direct, loadStandbyConfig, pairNameOf, primariesOf, samePlaces } from './config.mjs';
import { closeDb, connectDb, withDeadline } from './connect.mjs';
import { cleanError, StandbyConfigError, StandbyError, standbySecrets } from './secrets.mjs';

export { CONTROL_PLANE_REGION, servingRegion };

/** How long a side of the platform database may take to answer, and each later read of it. */
export const SIDE_TIMEOUT_MS = 5_000;

const APP = 'erp-standby-registry';
const KINDS = ['shared', 'dedicated'];
const SERVING = ['active', 'draining'];
/** The states of a standby that stands for something; `preparing`, `switched`, `retired` do not. */
const USABLE = ['copying', 'streaming', 'disabled'];
/** The roles a pair works with, on both sides. */
const PAIR_ROLES = ['migrator', 'replicator'];
/** The roles the apps log in with after a switch: proven beforehand (`logins`, `standby:check`). */
const LOGIN_ROLES = ['client', 'admin'];
/** A standby may lack the nightly copy's; one that is there goes into the registry too, so it is proven. */
const OPTIONAL_LOGIN_ROLES = ['backup'];

const databaseIdOf = (pairName) => pairName.replaceAll('-', '_');

/**
 * @typedef {'use' | 'rebuild'} Purpose `rebuild` also loads the pairs whose standby is `switched`
 * @typedef {{ region?: string, disaster?: boolean, purpose?: Purpose, logins?: boolean }} Selection
 *   `logins` also opens the credentials of the standby's other roles, for `checkStandbyLogins`, holds
 *   those of the pair to the rule of a registry credential's URL, and looks whether the one of
 *   `dispatch` can go along
 * @typedef {{ role: string, url?: string, problem?: string }} StandbyLogin
 * @typedef {{ name: string, databaseId: string, registered: boolean, region: string, state: string | null,
 *   primaryUrl: string, standbyUrl: string, replicatorUrl: string, sourceUrl?: string,
 *   logins?: StandbyLogin[], notes?: string[] }} RegistryPair `notes`: what a disaster switch costs the
 *   job queue of the database, for its plan
 * @typedef {{ silent: string } | { role: string, pair: string | null, changedAt: Date | null }} SideState
 */

// ---------- the key rings ----------

/**
 * The key rings of `env`: that of `dispatch` is read, and refused when it is malformed or shares a key
 * with the other, only where such a credential is opened, so that it stops nothing else.
 */
export const ringsOf = (env) => ({
  keys: loadSecretKeys(env),
  dispatchKeys: () => loadRoleKeys('dispatch', env),
});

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
export async function readSideState(sql) {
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
 * What the databases of `urls` say of themselves, asked at once with SIDE_TIMEOUT_MS each: `{ url, sql,
 * state }` in their order, `sql` open and the caller's to close. Any failure to say what it is counts
 * as silence, with its reason: a side that refuses the login tells as little as one that is gone.
 *
 * @param {string[]} urls
 * @param {{ connect?: typeof connectDb, clean: (text: string) => string, application?: string }} options
 */
export function askSides(urls, { connect = connectDb, clean, application = APP }) {
  return Promise.all(
    urls.map(async (url) => {
      const sql = connect(url, application);
      try {
        const state = await withDeadline(
          SIDE_TIMEOUT_MS,
          'the connection',
          () => readSideState(sql),
          () => closeDb(sql),
        );
        return { url, sql, state };
      } catch (e) {
        return { url, sql, state: { silent: cleanError(e, clean).message } };
      }
    }),
  );
}

/**
 * The platform database to read the registry from: `{ name, side, url, warning, sql }`, `sql` open.
 */
async function openPlatform(env, { disaster, connect, clean }) {
  const { primaries } = primariesOf(env);
  const name = primaries.has('platform') ? 'platform' : 'main';
  const pair = loadStandbyConfig(env).pairs.find((p) => p.name === name);
  const urls = pair ? [pair.primaryUrl, pair.standbyUrl] : [primaries.get(name)];
  const sides = await askSides(urls, { connect, clean });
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

/**
 * The four URLs of the pair of `id`, each a direct URL; `open` as in `registryConfigOf`. With `strict`
 * those of the standby must pass the rule of a registry credential before anything logs in with them.
 */
async function openPair(id, open, remember, strict) {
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
  if (strict) {
    try {
      requireStandbyUrls(id, sides.standby);
    } catch (e) {
      if (e instanceof DatabasesError) throw new StandbyConfigError(e.message);
      throw e;
    }
  }
  return {
    primaryUrl: sides.registry.get('migrator'),
    standbyUrl: sides.standby.get('migrator'),
    replicatorUrl: sides.standby.get('replicator'),
    sourceUrl: sides.registry.get('replicator'),
  };
}

/**
 * The sealed URLs of LOGIN_ROLES of the standby of `id`, each `{ role, url }`, and those of
 * OPTIONAL_LOGIN_ROLES it has. One that is missing or does not open is `{ role, problem }`, not a
 * refusal: the copy runs without it.
 */
async function openLogins(id, open, remember) {
  const out = [];
  for (const role of [...LOGIN_ROLES, ...OPTIONAL_LOGIN_ROLES]) {
    try {
      const url = (await open(id, 'standby_credentials', [role])).get(role);
      if (url !== undefined) {
        remember(url);
        out.push({ role, url });
      } else if (LOGIN_ROLES.includes(role)) {
        out.push({ role, problem: 'its credential is missing' });
      }
    } catch (e) {
      if (!(e instanceof StandbyRegistryError)) throw e;
      out.push({ role, problem: e.message });
    }
  }
  return out;
}

/** How a credential of `dispatch` gets into the registry again. */
const storeQueue = (id) => `pnpm db:databases set-credential --id ${id} --role dispatch`;

/**
 * What a switch does to the job queue of `id`, whose credential of `dispatch` changes places like the
 * others. `logins`: the standby's, to be proven, and a `{ role, problem }` for each one that does not
 * open, or that the registry has and the standby lacks: a planned switch is refused for it before
 * anything is changed, because afterwards no jobs would run there. `notes`: the same for the plan of a
 * disaster switch, which goes on and deletes what does not open (`withoutDispatch` of
 * `swapStandbyCredentials`).
 */
async function queueOf(id, open, remember) {
  const role = 'dispatch';
  const urls = {};
  const unopened = [];
  for (const table of ['database_credentials', 'standby_credentials']) {
    try {
      const url = (await open(id, table, [role])).get(role);
      if (url === undefined) continue;
      remember(url);
      urls[table] = url;
    } catch (e) {
      if (!(e instanceof StandbyRegistryError)) throw e;
      unopened.push({ table, problem: e.message });
    }
  }
  const { database_credentials: registry, standby_credentials: standby } = urls;
  const broken = (table) => unopened.some((u) => u.table === table);
  const missing =
    standby === undefined &&
    !broken('standby_credentials') &&
    (registry !== undefined || broken('database_credentials'));
  const logins = unopened.map(({ problem }) => ({ role, problem }));
  if (missing) {
    logins.push({
      role,
      problem:
        'its credential is missing, and the registry has one: after a switch no jobs would run there',
    });
  }
  if (standby !== undefined) logins.push({ role, url: standby });
  const notes = unopened.map(
    ({ table, problem }) =>
      `deleted for good at the swap: the sealed ${table === 'standby_credentials' ? 'standby ' : ''}dispatch credential of ${id}, which cannot be had back (${problem}); stop and set ${ringVariable(role)} to keep it`,
  );
  if (missing || broken('standby_credentials')) {
    notes.push(
      `no jobs run for ${id} after the switch${missing ? ', because its standby has no dispatch credential and the registry has one' : ''}, until a new one is stored (${storeQueue(id)})`,
    );
  }
  return { logins, notes };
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
 * of `platform.databases`), `standbys` (`listStandbyRows`) and `open(id, table, roles?)`, which gives
 * a `Map(role -> url)` of the opened credentials (PAIR_ROLES unless told otherwise). Reaches no
 * database itself.
 *
 * With `disaster` a registry database that cannot be a pair goes to `lost` with its reason, because
 * one bad database must not stop the switch of its region; an error that is not about one database
 * (the platform's connection) is thrown all the same.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ databases: any[], standbys: any[], open: (id: string, table: any, roles?: string[]) => Promise<Map<string, string>> }} rows
 * @param {Selection} [selection]
 */
export async function registryConfigOf(
  env,
  { databases, standbys, open },
  { region, disaster = false, purpose = 'use', logins = false } = {},
) {
  const { pairs: configured, ...base } = loadStandbyConfig(env);
  const { primaries } = primariesOf(env);
  const secrets = standbySecrets(env);
  const stateOf = new Map(standbys.map((s) => [s.id, s.state]));
  const loads = (state) => state !== 'switched' || purpose === 'rebuild';

  // The environment's own: its databases, their pairs, and all of it in the control plane's region.
  const named = new Set([...primaries.keys()].filter((n) => n !== 'platform').map(databaseIdOf));
  const environment = configured.map((pair) => {
    const databaseId = databaseIdOf(pair.name);
    const state = stateOf.get(databaseId) ?? null;
    return { ...pair, databaseId, registered: false, region: CONTROL_PLANE_REGION, state };
  });
  const inRegion = (r) => region === undefined || region === r;
  const here = inRegion(CONTROL_PLANE_REGION) ? environment : [];

  const everywhere = databases.filter((d) => KINDS.includes(d.kind) && SERVING.includes(d.state));
  const regionOf = (d) => (named.has(d.id) ? CONTROL_PLANE_REGION : servingRegion(d.region));
  const served = everywhere
    .filter((d) => inRegion(regionOf(d)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const isPair = (id) => {
    const state = stateOf.get(id);
    return !named.has(id) && (USABLE.includes(state) || (state === 'switched' && loads(state)));
  };
  // Whatever `region` is: what a refused region is answered with (`commandConfig`).
  const regions = new Set(everywhere.filter((d) => isPair(d.id)).map(regionOf));
  if (environment.some((p) => loads(p.state))) regions.add(CONTROL_PLANE_REGION);

  /** @type {Map<string, string>} */
  const lost = new Map();
  const registered = [];
  for (const d of served) {
    const { id } = d;
    if (!isPair(id)) continue;
    const state = stateOf.get(id);
    const remember = (url) => secrets.push(...secretsOf(url));
    try {
      const name = registryNameOf(id);
      const pair = { name, databaseId: id, registered: true, region: regionOf(d), state };
      Object.assign(pair, await openPair(id, open, remember, logins));
      if (logins) {
        const proven = await openLogins(id, open, remember);
        const queue = await queueOf(id, open, remember);
        // No credential of the queue that is not there stops a disaster (Q31.34); one that is there
        // and is wrong does, like any other.
        const asked = disaster ? queue.logins.filter((l) => l.url !== undefined) : queue.logins;
        Object.assign(pair, { logins: [...proven, ...asked] });
        if (disaster && queue.notes.length > 0) Object.assign(pair, { notes: queue.notes });
      }
      registered.push(pair);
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
  const ids = [...platform, ...served.map((d) => d.id)];
  const unprotected = ids.filter((id) => !protects(id, stateOf.get(id)));

  return {
    ...base,
    pairs: /** @type {RegistryPair[]} */ ([
      ...here.filter((p) => loads(p.state)),
      ...registered.filter((p) => !lost.has(p.databaseId)),
    ]),
    clean: cleaner(secrets),
    regions: [...regions].sort(),
    unprotected,
    switched: ids.filter((id) => stateOf.get(id) === 'switched'),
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
 * `regions` (the serving regions that have a pair, whatever `region` is), `unprotected` (ids of served
 * registry databases without a usable standby), `switched` (those of them whose standby is the old side
 * of a switch), `lost` (`{ databaseId, reason }`, in a disaster) and `platform` (`{ name, side, url,
 * warning }`: the pair of the platform database, and which side of it was read). The environment's pairs come first, then the registry's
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
  { connect = connectDb, log = console.error, ...selection } = {},
) {
  const { value, platform } = await readRegistry(
    env,
    { disaster: selection.disaster ?? false, connect, log },
    (rows) => registryConfigOf(env, rows, selection),
  );
  return { ...value, platform };
}

/**
 * `{ value, platform }`: what `make({ databases, standbys, open })` (as in `registryConfigOf`) makes
 * of the rows of the registry, and which side of the platform database they were read on.
 *
 * @template T
 * @param {Record<string, string | undefined>} env
 * @param {{ disaster: boolean, connect: typeof connectDb, log: (line: string) => void }} options
 * @param {(rows: Parameters<typeof registryConfigOf>[1]) => Promise<T>} make
 */
async function readRegistry(env, { disaster, connect, log }, make) {
  const clean = cleaner(standbySecrets(env));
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
    let done = (_value) => {};
    const started = new Promise((resolve) => {
      begun = () => resolve(undefined);
    });
    /** @type {Promise<T>} */
    const loaded = new Promise((resolve) => {
      done = resolve;
    });
    const transaction = sql.begin('isolation level repeatable read read only', async (tx) => {
      begun();
      const rows = await read(() => readRows(tx));
      const open = (id, table, roles = PAIR_ROLES) =>
        read(() => openCredentials(tx, id, () => ringsOf(env), table, roles));
      done(await make({ ...rows, open }));
    });
    // `transaction` settles first only when it failed: `loaded` is resolved before its end.
    await read(() => Promise.race([started, transaction]));
    return { value: await Promise.race([loaded, transaction.then(() => loaded)]), platform };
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

// ---------- the options of the commands ----------

const REGION = /^[a-z][a-z0-9-]{1,15}$/;
/** What every standby command adds to its usage. */
export const REGISTRY_USAGE = '[--registry] [--region <region>]';

/**
 * Takes `--registry` and `--region <serving region>` (which means `--registry` too) out of `argv`:
 * `{ selection: { registry, region }, rest }`, `rest` for the command's own parser; undefined after
 * printing the usage. The value given is never repeated.
 */
export function takeRegistryArgs(argv, usage, log = console.error) {
  const rest = [];
  let registry = false;
  let region;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--registry') {
      registry = true;
    } else if (arg === '--region' || arg.startsWith('--region=')) {
      region = arg === '--region' ? argv[++i] : arg.slice('--region='.length);
      if (!REGION.test(region ?? '')) {
        log('--region needs the name of a serving region');
        log(`usage: ${usage}`);
        return undefined;
      }
      registry = true;
    } else {
      rest.push(arg);
    }
  }
  return { selection: { registry, region }, rest };
}

/**
 * The configuration of a standby command: `loadStandbyConfig(env)` without the options, else
 * `loadRegistryConfig`. A region without a pair is refused, naming those that have one, unless
 * `emptyRegion` (the watcher, whose region may lose its last pair). The command prints through the
 * `clean` of what it gets: an opened URL is unknown to the cleaner of the environment.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ registry?: boolean, emptyRegion?: boolean } & NonNullable<Parameters<typeof loadRegistryConfig>[1]>} [options]
 * @returns {Promise<any>}
 */
export async function commandConfig(
  env,
  { registry = false, emptyRegion = false, ...selection } = {},
) {
  const { region } = selection;
  if (!registry && region === undefined) return loadStandbyConfig(env);
  const config = await loadRegistryConfig(env, selection);
  if (region !== undefined && !emptyRegion && !config.regions.includes(region)) {
    const known = config.regions.length > 0 ? `these have one: ${config.regions.join(', ')}` : '';
    throw new StandbyConfigError(
      `no database of the region given with --region has a standby (${known || 'no region has one'})`,
    );
  }
  return config;
}

/** Why a configuration has no pair at all. */
export const noStandby = (config) =>
  config.platform === undefined
    ? 'no standby is configured (STANDBY_URLS is empty)'
    : 'no standby is configured (neither in STANDBY_URLS nor in the registry)';

/**
 * What the retirement of the standby `name` needs (`standby:cleanup --retire`): `{ name, databaseId,
 * primaryUrl, sourceUrl, platform, clean }`. Only the primary's credentials are opened, and of no
 * other database: a standby that is lost, or whose own credentials no longer open, can be given up.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string} name
 * @param {{ region?: string, connect?: typeof connectDb, log?: (line: string) => void }} [options]
 */
export async function loadRetirement(
  env,
  name,
  { region, connect = connectDb, log = console.error } = {},
) {
  const id = databaseIdOf(name);
  const refuse = (message) => new StandbyConfigError(`${message}; nothing was changed`);
  const { value, platform } = await readRegistry(
    env,
    { disaster: false, connect, log },
    async ({ databases, standbys, open }) => {
      const { primaries } = primariesOf(env);
      if (primaries.has(name)) {
        throw refuse(
          `the standby of "${name}" comes from STANDBY_URLS, not from the registry: it is given up by taking it out of the STANDBY variables`,
        );
      }
      const standby = standbys.find((s) => s.id === id);
      const database = databases.find((d) => d.id === id);
      // An id with `_` is no pair name: under it a pair of the environment would pass for one of the
      // registry, and the primary for another pair's.
      if (name.includes('_') || !standby || !database) {
        const known = standbys
          .filter((s) => databases.some((d) => d.id === s.id) && s.state !== 'retired')
          .map((s) => pairNameOf(s.id, `the registry row "${s.id}"`))
          .filter((n) => !primaries.has(n));
        throw refuse(
          `--retire names no standby of the registry (${known.length > 0 ? `they are ${known.join(', ')}` : 'it has none'})`,
        );
      }
      if (region !== undefined && servingRegion(database.region) !== region) {
        throw refuse(`"${name}" is not served by the region given with --region`);
      }
      if (standby.state === 'switched') throw refuse(oldPrimaryRefusal(name));
      const urls = await open(id, 'database_credentials');
      for (const role of PAIR_ROLES) {
        const what = `the registry credential of ${id} for role ${role}`;
        if (!urls.has(role)) throw refuse(`${what} is missing`);
        direct(urls.get(role), what);
      }
      const secrets = [...standbySecrets(env), ...[...urls.values()].flatMap((u) => secretsOf(u))];
      return {
        name,
        databaseId: id,
        primaryUrl: urls.get('migrator'),
        sourceUrl: urls.get('replicator'),
        clean: cleaner(secrets),
      };
    },
  );
  return { ...value, platform };
}

/** Why a `switched` side is not retired: it is the old primary, with everything written before. */
export const oldPrimaryRefusal = (name) =>
  `the standby of "${name}" is its old primary since a switch: clean it up first (pnpm standby:cleanup --registry --old-primary ${name}), then rebuild it (pnpm standby:init --registry --names ${name} --rebuild)`;

// ---------- the rows of platform.database_standbys ----------

/** At most this much of an error is kept in a row. */
const ERROR_MAX = 500;

/**
 * What a status of `standbyStatus` says in the row of `id`. The table has no `broken` and no
 * `unreachable`: a broken copy is `disabled` with the error `broken`; a side that did not answer says
 * nothing about the copy, so the state stays (`null` here) and the lag is unknown. A lag over the
 * limit is still `streaming`: `lag_seconds` tells it, rounded up. Pure.
 */
export function statusRow(id, status, clean) {
  const { state, lagSeconds } = status;
  if (state === 'unreachable') {
    const error = clean(`unreachable: ${status.error ?? 'no answer'}`).slice(0, ERROR_MAX);
    return { id, state: null, lagSeconds: null, error };
  }
  return {
    id,
    state: state === 'broken' ? 'disabled' : state,
    lagSeconds: lagSeconds === null ? null : Math.ceil(lagSeconds),
    error: state === 'broken' ? 'broken' : null,
  };
}

/** Runs `run(sql)` as the migrator on the side of the platform database that `config` was read on. */
async function onPlatform(config, connect, run) {
  const sql = connect(config.platform.url, APP);
  try {
    return await withDeadline(
      SIDE_TIMEOUT_MS,
      'writing to platform.database_standbys',
      () => run(sql),
      () => closeDb(sql),
    );
  } finally {
    await closeDb(sql);
  }
}

/** The watcher's write: the statuses of the pairs of `config`, in one statement. */
export async function recordStatuses(config, statuses, { connect = connectDb } = {}) {
  const idOf = new Map(config.pairs.map((p) => [p.name, p.databaseId]));
  const rows = statuses.map((s) => statusRow(idOf.get(s.name), s, config.clean));
  await onPlatform(config, connect, (sql) => recordStandbyStatus(sql, rows));
}

/**
 * The row of `pair` once `standby:init` saw it stream. A pair of the environment has no row before
 * its first one: it gets `region` `environment`, and `host` `local` on this machine, else `postgres`.
 */
export async function recordStreaming(config, pair, { connect = connectDb } = {}) {
  const id = pair.databaseId;
  await onPlatform(config, connect, (sql) =>
    sql.begin(async (tx) => {
      const row = (await listStandbyRows(tx)).find((r) => r.id === id);
      const local = placeOf(pair.standbyUrl)?.startsWith('localhost:');
      await saveStandby(tx, {
        id,
        host: row?.host ?? (local ? 'local' : 'postgres'),
        region: row?.region ?? 'environment',
        state: 'streaming',
      });
      await recordStandbyStatus(tx, [{ id, state: 'streaming', lagSeconds: 0, error: null }]);
    }),
  );
}
