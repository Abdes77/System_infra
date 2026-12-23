// The state of a standby (docs/design/part-31.md 2.6): `standbyStatus(pair)` reads each side once
// and classifies what it read; `pnpm standby:status [--names a,b] [--json]` prints one line per pair
// and exits 0 only when every pair streams within STANDBY_LAG_LIMIT_SECONDS. The watcher
// (tools/standby/watch.mjs) calls the same function every check.
//
// What is read, per pair:
//   - the primary, as erp_migrator: the slot `erp_standby_<name>` (`pg_replication_slots`: active,
//     wal_status, bytes retained since its restart_lsn), the applied migrations, the tables the
//     standby copies (`standbyTables`) and those the publication lists (`publishedTables`);
//   - the standby, as erp_replicator: the subscription (`pg_subscription.subenabled`, the tables of
//     `pg_subscription_rel` and how many are `r`), the newest `standby.heartbeat.beat_at` with the
//     standby's clock, the applied migrations.
// With `--registry` or `--region <region>` the pairs of the registry are read too, and every database
// that nothing protects is named (`<id>: no standby`).
// Either side that cannot be read makes the pair `unreachable`, with the clean reason in `error`.
// The classification (`classifyStatus`) and the heartbeat decision (`heartbeatDue`) are pure.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkOptions } from '../backup/args.mjs';
import { commandConfig, REGISTRY_USAGE, takeRegistryArgs } from './registry.mjs';
import { closeDb, connectDb } from './roles.mjs';
import { cleanError, shownArg, standbyCleaner } from './secrets.mjs';
import { selectPairs } from './setup.mjs';
import { publishedTables, subscriptionName } from './sync.mjs';
import { standbyTables } from './tables.mjs';

/** How often the watcher beats on each primary (design 2.6); the lag discounts one interval. */
export const BEAT_SECONDS = 10;

/** The states in their order of precedence: the first that applies is the pair's state. */
export const STATES = Object.freeze(['unreachable', 'broken', 'disabled', 'copying', 'streaming']);

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const iso = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null);

// ---------- the classification (pure) ----------

/**
 * The status of one pair from the facts read (`readFacts`):
 * `{ name, state, lagSeconds, dataUpTo, slot: { active, walStatus, retainedBytes }, behind,
 * unpublished }`, plus `error` (a clean reason) when a side could not be read. `state` is the first
 * of STATES that applies: `unreachable` (either side unread), `broken` (the subscription or the
 * slot missing, or the slot lost), `disabled` (`subenabled` false), `copying` (a table not yet `r`),
 * `streaming`. `lagSeconds` is the standby's now minus `dataUpTo` minus `beatIntervalSeconds`,
 * floored at 0 (null without a heartbeat row); `behind` the primary's migrations the standby lacks;
 * `unpublished` the copied tables missing from the publication.
 */
export function classifyStatus(facts, { beatIntervalSeconds = BEAT_SECONDS } = {}) {
  const { primary, standby } = facts;
  const slotRow = primary && !primary.error ? primary.slot : null;
  const slot = {
    active: slotRow ? Boolean(slotRow.active) : false,
    walStatus: slotRow ? (slotRow.walStatus ?? null) : null,
    retainedBytes:
      slotRow && slotRow.retainedBytes !== null && slotRow.retainedBytes !== undefined
        ? Number(slotRow.retainedBytes)
        : null,
  };
  const standbyRead = standby && !standby.error;
  const primaryRead = primary && !primary.error;
  const dataUpTo = standbyRead ? iso(standby.beatAt) : null;
  let lagSeconds = null;
  if (standbyRead && dataUpTo !== null && standby.now instanceof Date) {
    const raw = (standby.now.getTime() - standby.beatAt.getTime()) / 1000 - beatIntervalSeconds;
    lagSeconds = Math.round(Math.max(0, raw) * 10) / 10;
  }
  const behind = [];
  if (primaryRead && standbyRead) {
    const have = new Set(standby.migrations);
    for (const key of primary.migrations) if (!have.has(key)) behind.push(key);
    behind.sort(byCodePoint);
  }
  const unpublished = [];
  if (primaryRead) {
    const listed = new Set(primary.published);
    for (const t of primary.tables) if (!listed.has(t)) unpublished.push(t);
    unpublished.sort(byCodePoint);
  }

  let state;
  let error;
  if (!primaryRead || !standbyRead) {
    state = 'unreachable';
    error = [
      !primaryRead ? `the primary could not be read: ${primary?.error ?? 'no answer'}` : null,
      !standbyRead ? `the standby could not be read: ${standby?.error ?? 'no answer'}` : null,
    ]
      .filter(Boolean)
      .join('; ');
  } else if (!standby.subscription || !slotRow || slotRow.walStatus === 'lost') {
    state = 'broken';
  } else if (!standby.subscription.enabled) {
    state = 'disabled';
  } else if (standby.subscription.ready < standby.subscription.total) {
    state = 'copying';
  } else {
    state = 'streaming';
  }
  const out = { name: facts.name, state, lagSeconds, dataUpTo, slot, behind, unpublished };
  if (error) out.error = error;
  return out;
}

/** True when every status is `streaming` with a lag of at most `lagLimitSeconds` (design 2.6). */
export function heartbeatDue(statuses, lagLimitSeconds) {
  return (
    statuses.length > 0 &&
    statuses.every(
      (s) => s.state === 'streaming' && s.lagSeconds !== null && s.lagSeconds <= lagLimitSeconds,
    )
  );
}

// ---------- reading ----------

/** The primary's facts, as erp_migrator; `{ error }` when it cannot be read. */
async function readPrimary(pair, clean) {
  const sql = connectDb(pair.primaryUrl, 'erp-standby-status');
  try {
    const [slot] = await sql`
      select active, wal_status as "walStatus",
             pg_catalog.pg_wal_lsn_diff(pg_catalog.pg_current_wal_lsn(), restart_lsn)::pg_catalog.int8::pg_catalog.text
               as "retainedBytes"
        from pg_catalog.pg_replication_slots
       where slot_name = ${subscriptionName(pair.name)}
         and database = pg_catalog.current_database()`;
    const migrations = await sql`select kind || '/' || name as key from meta.schema_migrations`;
    const tables = await standbyTables(sql);
    const published = await publishedTables(sql);
    return {
      slot: slot ?? null,
      migrations: migrations.map((r) => r.key),
      tables,
      published,
    };
  } catch (e) {
    return { error: cleanError(e, clean).message };
  } finally {
    await closeDb(sql);
  }
}

/** The standby's facts, as erp_replicator; `{ error }` when it cannot be read. */
async function readStandby(pair, clean) {
  const sql = connectDb(pair.replicatorUrl, 'erp-standby-status');
  try {
    const [subscription] = await sql`
      select s.subenabled as enabled,
             count(r.srrelid)::pg_catalog.int4 as total,
             count(r.srrelid) filter (where r.srsubstate = 'r')::pg_catalog.int4 as ready
        from pg_catalog.pg_subscription s
        left join pg_catalog.pg_subscription_rel r on r.srsubid = s.oid
       where s.subname = ${subscriptionName(pair.name)}
         and s.subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
       group by s.subenabled`;
    const [beat] = await sql`
      select max(beat_at) as "beatAt", pg_catalog.clock_timestamp() as now from standby.heartbeat`;
    const migrations = await sql`select kind || '/' || name as key from meta.schema_migrations`;
    return {
      subscription: subscription ?? null,
      beatAt: beat?.beatAt ?? null,
      now: beat?.now ?? null,
      migrations: migrations.map((r) => r.key),
    };
  } catch (e) {
    return { error: cleanError(e, clean).message };
  } finally {
    await closeDb(sql);
  }
}

/** Both sides' facts of `pair`, read at once; never throws. */
export async function readFacts(pair, { clean = standbyCleaner() } = {}) {
  const [primary, standby] = await Promise.all([
    readPrimary(pair, clean),
    readStandby(pair, clean),
  ]);
  return { name: pair.name, primary, standby };
}

/**
 * The status of `pair` (see `classifyStatus`). `beatIntervalSeconds` is the beat interval the lag
 * discounts (the watcher's; 10 by default). Never throws: a side that cannot be read makes the pair
 * `unreachable`, and every message in it is clean.
 */
export async function standbyStatus(
  pair,
  { clean = standbyCleaner(), beatIntervalSeconds = BEAT_SECONDS } = {},
) {
  return classifyStatus(await readFacts(pair, { clean }), { beatIntervalSeconds });
}

// ---------- the command ----------

/** One line of `standby:status` for a status. */
export function formatStatus(s) {
  const parts = [`${s.name}: ${s.state}`];
  if (s.lagSeconds !== null) parts.push(`lag ${s.lagSeconds} s`);
  if (s.dataUpTo !== null) parts.push(`data up to ${s.dataUpTo}`);
  if (s.state !== 'unreachable') {
    parts.push(
      s.slot.walStatus === null && !s.slot.active
        ? 'no slot on the primary'
        : `slot ${s.slot.active ? 'active' : 'inactive'} (${s.slot.walStatus ?? 'unknown'}, ${
            s.slot.retainedBytes ?? 0
          } bytes retained)`,
    );
  }
  if (s.behind.length > 0) parts.push(`behind: ${s.behind.join(', ')}`);
  if (s.unpublished.length > 0) parts.push(`unpublished: ${s.unpublished.join(', ')}`);
  if (s.error) parts.push(s.error);
  return parts.join(', ');
}

/**
 * The arguments of the standby commands that take `--names a,b` (and `--interval <s>` where
 * `values` allows it) besides plain flags: `{ names, flags, values }`, or undefined after printing
 * the usage (an unknown option, a missing value).
 */
export function parseStandbyArgs(argv, { flags = [], values = [], usage, log = console.error }) {
  const plain = [];
  const out = { names: undefined, flags: new Set(), values: {} };
  const fail = (message) => {
    log(message);
    log(`usage: ${usage}`);
    return undefined;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const option = ['--names', ...values].find((o) => arg === o || arg.startsWith(`${o}=`));
    if (!option) {
      plain.push(arg);
      continue;
    }
    const value = arg === option ? argv[++i] : arg.slice(option.length + 1);
    if (!value || value.startsWith('--')) return fail(`${option} needs a value`);
    if (option === '--names') {
      out.names = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      out.values[option] = value;
    }
  }
  if (!checkOptions(plain.map(shownArg), flags, usage, log)) return undefined;
  for (const f of plain) out.flags.add(f);
  return out;
}

export const STATUS_USAGE = `pnpm standby:status [--names <pair>,<pair>] [--json] ${REGISTRY_USAGE}`;

/**
 * `pnpm standby:status`: one line per pair (one JSON line with `--json`); 0 when every pair streams
 * within the lag limit and, with the registry, no database is without a standby; 1 otherwise or on a
 * refused configuration, 2 for a bad option. `load` and `statusFn` replace the database work in tests.
 */
export async function runStatus({
  argv = [],
  env = process.env,
  log = console.log,
  load = commandConfig,
  statusFn = standbyStatus,
} = {}) {
  let clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const from = takeRegistryArgs(argv, STATUS_USAGE, say);
  const options =
    from && parseStandbyArgs(from.rest, { flags: ['--json'], usage: STATUS_USAGE, log: say });
  if (!options) return 2;
  try {
    const config = await load(env, from.selection);
    clean = config.clean;
    const { lagLimitSeconds, unprotected = [] } = config;
    // Databases and not one standby: that is said below, one line each.
    const none = config.pairs.length === 0 && unprotected.length > 0 && !options.names;
    const pairs = none ? [] : selectPairs(config, options.names);
    const statuses = await Promise.all(pairs.map((p) => statusFn(p, { clean })));
    const streams = heartbeatDue(statuses, lagLimitSeconds);
    const healthy = streams && unprotected.length === 0;
    if (options.flags.has('--json')) {
      const more = from.selection.registry ? { unprotected } : {};
      say(JSON.stringify({ healthy, lagLimitSeconds, pairs: statuses, ...more }));
    } else {
      for (const s of statuses) say(formatStatus(s));
      for (const id of unprotected) say(`${id}: no standby`);
      const every = `${streams ? 'every' : 'not every'} pair streams within ${lagLimitSeconds} s`;
      const without = unprotected.length > 0 ? `; ${unprotected.length} without a standby` : '';
      say(`standby:status: ${every}${without}`);
    }
    return healthy ? 0 : 1;
  } catch (e) {
    say(`standby:status failed: ${cleanError(e, clean).message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await runStatus({ argv: process.argv.slice(2) }));
}
