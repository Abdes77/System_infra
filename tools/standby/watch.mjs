// The watcher next to the standby (docs/design/part-31.md 2.6): `pnpm standby:watch [--once]
// [--interval <s>]` calls `standby.beat()` on each primary as erp_replicator through the address the
// standby uses (STANDBY_SOURCE_URLS, `requireSource`) every 10 seconds (every `--interval` when that
// is shorter), reads each pair's status every `--interval` (default 60), runs `standbySync` of every
// pair at the start and every hour after, and calls STANDBY_HEARTBEAT_URL (GET, 15 s limit, as
// `runBackup` of tools/backup/run.mjs) only when every pair is `streaming` with a lag of at most
// STANDBY_LAG_LIMIT_SECONDS. The uptime service alerts when that heartbeat stops for two minutes
// (tools/uptime/monitors.json, `standby-lag`).
//
// It writes one JSON line per event, through the cleaner of the standby's environment (no URL,
// password or heartbeat address): `standby.status` (every check: the pairs, healthy, the heartbeat
// outcome), `standby.lag_high` (a streaming pair over the limit), `standby.broken` (a pair
// `broken`, `disabled` or `unreachable`), and `standby.beat_failed`, `standby.sync`,
// `standby.sync_failed`. `--once`: one beat, one check once the beat has reached each standby (or
// the lag limit, at most 30 s, has passed), the heartbeat decision; exit 0 when healthy and the
// heartbeat (when set) answered, else 1. SIGTERM and SIGINT stop the loop after the current task.
//
// `pnpm standby:resume [--names a,b]` (the same file, first argument `resume`) restarts copies that
// an error stopped (design 2.9): per pair `standbySync`, then `alter subscription … enable` as the
// subscription's owner, then a refresh of the subscription (tables the publication gained while the
// copy stood still are copied; a disabled subscription cannot be refreshed). It names
// `pnpm standby:migrate` when a migration run on the standby stopped half-way (seeds.mjs).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadStandbyConfig, requireSource } from './config.mjs';
import { closeDb, connectDb } from './roles.mjs';
import { cleanError, standbyCleaner } from './secrets.mjs';
import { pendingSeeds } from './seeds.mjs';
import { selectPairs } from './setup.mjs';
import { BEAT_SECONDS, heartbeatDue, parseStandbyArgs, standbyStatus } from './status.mjs';
import { quoteIdent, refreshSubscription, standbySync, subscriptionName } from './sync.mjs';

export const DEFAULT_INTERVAL_SECONDS = 60;
export const SYNC_EVERY_MS = 60 * 60 * 1000;
export const HEARTBEAT_TIMEOUT_MS = 15_000;
/** `--once` waits at most this long (and at most the lag limit) for its beat to reach the standbys. */
const ARRIVAL_MAX_MS = 30_000;
const ARRIVAL_POLL_MS = 250;

/** The real clock: `now()` in ms, `sleep(ms, signal)` that ends early when `signal` aborts. */
export const systemClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((done) => {
      if (signal?.aborted) return done();
      const timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        done();
      }
      signal?.addEventListener('abort', finish, { once: true });
    }),
});

/** The next time of a task due every `step` ms after `due`, skipping times already past at `now`. */
export function nextDue(due, step, now) {
  let next = due + step;
  while (next <= now) next += step;
  return next;
}

/**
 * Beats on the primaries of `pairs`, each through a connection kept in `connections` (by pair name)
 * and dropped after a failure, so the next beat connects again. Returns a Map(name -> beat_at Date)
 * of the beats that succeeded; a failure is logged as `standby.beat_failed`.
 */
async function beatAll(pairs, connections, emit, clean) {
  const out = new Map();
  await Promise.all(
    pairs.map(async (pair) => {
      let sql = connections.get(pair.name);
      if (!sql) {
        sql = connectDb(requireSource(pair), 'erp-standby-watch');
        connections.set(pair.name, sql);
      }
      try {
        const [row] = await sql`select beat_at as "beatAt" from standby.beat()`;
        out.set(pair.name, row.beatAt);
      } catch (e) {
        connections.delete(pair.name);
        await closeDb(sql);
        emit({
          event: 'standby.beat_failed',
          pair: pair.name,
          error: cleanError(e, clean).message,
        });
      }
    }),
  );
  return out;
}

/**
 * Watches the pairs of `config` (all pairs, or `names`). Options: `intervalSeconds` (the check, 60),
 * `once`, `clock` ({ now, sleep }), `fetch`, `log` (one JSON line per call), `signal` (stops the
 * loop), `heartbeatTimeoutMs` (15 s), `syncEveryMs` (1 hour); `beatFn(pairs)`, `statusFn(pair,
 * options)` and `syncFn(pair, options)` replace the database work in tests. Resolves to the exit
 * code: the loop 0 after `signal` aborts; `--once` 0 when healthy, else 1. A refused configuration
 * is 1 with a clean `standby.config_failed` line.
 */
export async function standbyWatch(config, options = {}) {
  const {
    names,
    intervalSeconds = DEFAULT_INTERVAL_SECONDS,
    once = false,
    clock = systemClock,
    fetch = globalThis.fetch,
    log = console.log,
    signal,
    heartbeatTimeoutMs = HEARTBEAT_TIMEOUT_MS,
    syncEveryMs = SYNC_EVERY_MS,
    statusFn = standbyStatus,
    syncFn = standbySync,
  } = options;
  const clean = config.clean ?? standbyCleaner();
  const emit = (event) => log(clean(JSON.stringify(event)));
  let pairs;
  try {
    if (!(intervalSeconds > 0)) throw new TypeError('the interval is a positive number of seconds');
    pairs = selectPairs(config, names);
    for (const pair of pairs) requireSource(pair);
  } catch (e) {
    emit({ event: 'standby.config_failed', error: cleanError(e, clean).message });
    return 1;
  }
  const beatSeconds = Math.min(BEAT_SECONDS, intervalSeconds);
  const limit = config.lagLimitSeconds;
  const connections = new Map();
  const beatFn = options.beatFn ?? ((list) => beatAll(list, connections, emit, clean));

  const statusAll = () =>
    Promise.all(pairs.map((p) => statusFn(p, { clean, beatIntervalSeconds: beatSeconds })));

  const heartbeat = async () => {
    if (!config.heartbeatUrl) return { heartbeat: 'unset' };
    try {
      const res = await fetch(config.heartbeatUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(heartbeatTimeoutMs),
      });
      // The answer's body is not read; cancelling it frees the connection at once, which a loop
      // that runs for weeks needs (an unread body holds its socket until garbage collection).
      await res.body?.cancel().catch(() => {});
      if (!res.ok) return { heartbeat: 'failed', heartbeatError: `answered ${res.status}` };
      return { heartbeat: 'sent' };
    } catch (e) {
      return { heartbeat: 'failed', heartbeatError: cleanError(e, clean).message };
    }
  };

  /** One check: the status lines, the heartbeat decision; true when healthy and the beat (if set) went. */
  const check = async (statuses) => {
    const list = statuses ?? (await statusAll());
    const healthy = heartbeatDue(list, limit);
    const outcome = healthy ? await heartbeat() : { heartbeat: 'withheld' };
    emit({ event: 'standby.status', healthy, lagLimitSeconds: limit, ...outcome, pairs: list });
    for (const s of list) {
      if (s.state === 'streaming' && (s.lagSeconds === null || s.lagSeconds > limit)) {
        emit({
          event: 'standby.lag_high',
          pair: s.name,
          lagSeconds: s.lagSeconds,
          limitSeconds: limit,
          dataUpTo: s.dataUpTo,
        });
      }
      if (s.state === 'broken' || s.state === 'disabled' || s.state === 'unreachable') {
        const line = { event: 'standby.broken', pair: s.name, state: s.state };
        if (s.error) line.error = s.error;
        emit(line);
      }
    }
    return healthy && outcome.heartbeat !== 'failed';
  };

  const syncAll = async () => {
    for (const pair of pairs) {
      try {
        const r = await syncFn(pair, { clean });
        emit({
          event: 'standby.sync',
          pair: pair.name,
          partsCreated: r.partsCreated.length,
          partsDropped: r.partsDropped.length,
          tablesAdded: r.tablesAdded.length,
          sequencesSet: r.sequencesSet.length,
        });
      } catch (e) {
        emit({
          event: 'standby.sync_failed',
          pair: pair.name,
          error: cleanError(e, clean).message,
        });
      }
    }
  };

  try {
    if (once) {
      const beats = await beatFn(pairs);
      // The check waits until each beat has reached its standby, so the lag it reads is current.
      const deadline = clock.now() + Math.min(ARRIVAL_MAX_MS, limit * 1000);
      let statuses = await statusAll();
      for (;;) {
        const arrived = statuses.every((s) => {
          const at = beats.get(s.name);
          if (!at || (s.state !== 'streaming' && s.state !== 'copying')) return true;
          return s.dataUpTo !== null && Date.parse(s.dataUpTo) >= at.getTime();
        });
        if (arrived || clock.now() >= deadline || signal?.aborted) break;
        await clock.sleep(ARRIVAL_POLL_MS, signal);
        statuses = await statusAll();
      }
      return (await check(statuses)) ? 0 : 1;
    }

    const start = clock.now();
    let beatAt = start;
    let syncAt = start;
    let checkAt = start + intervalSeconds * 1000;
    while (!signal?.aborted) {
      const now = clock.now();
      if (now >= beatAt) {
        await beatFn(pairs);
        beatAt = nextDue(beatAt, beatSeconds * 1000, clock.now());
      }
      if (signal?.aborted) break;
      if (now >= syncAt) {
        await syncAll();
        syncAt = nextDue(syncAt, syncEveryMs, clock.now());
      }
      if (signal?.aborted) break;
      if (now >= checkAt) {
        await check();
        checkAt = nextDue(checkAt, intervalSeconds * 1000, clock.now());
      }
      const wait = Math.min(beatAt, syncAt, checkAt) - clock.now();
      if (wait > 0) await clock.sleep(wait, signal);
    }
    return 0;
  } finally {
    await Promise.all([...connections.values()].map((sql) => closeDb(sql)));
  }
}

export const WATCH_USAGE = 'pnpm standby:watch [--once] [--interval <seconds>]';

/** `pnpm standby:watch`: see `standbyWatch`; 2 for a bad option. */
export async function runWatch({ argv = [], env = process.env, log = console.log, ...rest } = {}) {
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const options = parseStandbyArgs(argv, {
    flags: ['--once'],
    values: ['--interval'],
    usage: WATCH_USAGE,
    log: say,
  });
  if (!options) return 2;
  let intervalSeconds = DEFAULT_INTERVAL_SECONDS;
  const raw = options.values['--interval'];
  if (raw !== undefined) {
    if (!/^[1-9][0-9]{0,5}$/.test(raw)) {
      say('--interval needs a whole number of seconds from 1');
      say(`usage: ${WATCH_USAGE}`);
      return 2;
    }
    intervalSeconds = Number(raw);
  }
  let config;
  try {
    config = loadStandbyConfig(env);
  } catch (e) {
    say(JSON.stringify({ event: 'standby.config_failed', error: cleanError(e, clean).message }));
    return 1;
  }
  return standbyWatch(config, { intervalSeconds, once: options.flags.has('--once'), log, ...rest });
}

// ---------- resume ----------

/**
 * Restarts the copies of `config` (all pairs, or `names`) that an error stopped: `standbySync`,
 * `alter subscription … enable` and a refresh, as the subscription's owner (erp_replicator).
 * Returns the names resumed; throws a StandbyError with a clean message.
 */
export async function standbyResume(config, { names, log = console.log } = {}) {
  const clean = config.clean ?? standbyCleaner();
  const say = (line) => log(clean(String(line)));
  try {
    const pairs = selectPairs(config, names);
    const out = [];
    for (const pair of pairs) {
      await standbySync(pair, { log: say, clean });
      const replicator = connectDb(pair.replicatorUrl, 'erp-standby-resume');
      let seeds;
      try {
        await replicator
          .unsafe(`alter subscription ${quoteIdent(subscriptionName(pair.name))} enable`)
          .simple();
        await refreshSubscription(replicator, pair.name);
        seeds = await pendingSeeds(replicator, pair.name);
      } finally {
        await closeDb(replicator);
      }
      say(`standby:resume ${pair.name}: the subscription is enabled; the copy goes on`);
      if (seeds) {
        say(
          `standby:resume ${pair.name}: a migration run on this standby stopped before its end; run pnpm standby:migrate to finish it`,
        );
      }
      out.push(pair.name);
    }
    return out;
  } catch (e) {
    throw cleanError(e, clean);
  }
}

export const RESUME_USAGE = 'pnpm standby:resume [--names <pair>,<pair>]';

/** `pnpm standby:resume`: 0 when every named pair was resumed, 1 on a failure, 2 for a bad option. */
export async function runResume({ argv = [], env = process.env, log = console.log } = {}) {
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const options = parseStandbyArgs(argv, { usage: RESUME_USAGE, log: say });
  if (!options) return 2;
  try {
    const config = loadStandbyConfig(env);
    await standbyResume(config, { names: options.names, log });
    return 0;
  } catch (e) {
    say(`standby:resume failed: ${cleanError(e, clean).message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [first, ...more] = process.argv.slice(2);
  if (first === 'resume') {
    process.exit(await runResume({ argv: more }));
  } else {
    const stop = new AbortController();
    for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => stop.abort());
    process.exit(await runWatch({ argv: process.argv.slice(2), signal: stop.signal }));
  }
}
