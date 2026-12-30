// The expiry of the change feed (docs/design/part-06.md 2.4 and 4.1 `expire-job.ts`): one entry of
// the cron list, `feed-expire`, calls `feed.expire()` (`expireFeed`) on every tenant database the
// deployment's region serves (`localDatabaseIds`) at most every 10 minutes per region, never per
// tenant. The cron route calls `run(tenantId, budget)` once per tenant per minute, so a run with
// nothing to do costs nothing: `run` ignores `tenantId` (it reaches no query, log line or stored
// value) and returns at once, without a database call, while the process memory says the cursor
// `feed.expire` was set less than 10 minutes ago, or while another run of this process is under
// way. Otherwise it reads the cursor (one call; a time less than 10 minutes back is remembered and
// ends the run), sets it to now before the work (a failure below waits for the next turn, not the
// next minute), then expires each database in turn: a failure on one is logged on one line (its
// database id and error code, no SQL) and the others still run. Correctness never depends on this
// job: the reader filters by transaction number (design 2.4).
//
// A dedicated database that is asleep is left out (TS6CS09b, `databaseAsleep`): a query every ten
// minutes would keep its host awake half of the time. Nothing is remembered or logged for it: the
// next run that finds it awake expires it, and one pass in a waking is enough. What that does to
// the lifetime of a row: the rows of a day go at the first run of the 14th day after it. A sleep
// lasts an hour at most and the runs are 10 to 11 minutes apart, so on a sleeping database they go
// up to about 1 h 15 min later, and about 2 h 30 min later when a run just misses the ten minutes
// it is awake. The part is needed again only two days after it was due, and no reader depends on the
// expiry. The rows hold ids, no field value.
//
// The process memory is module-level (`feedExpireMemory()` makes a fresh one); a test passes its
// own in the options and never sees what an earlier run of the process remembered.
import { expireFeed, localDatabaseIds, type PlatformApi, platformApi, regionCursor } from '@erp/db';
import { databaseAsleep } from '@erp/jobs';
import { scrubSecrets } from '../adapters/scrub.ts';
import type { Budget, CronJob } from '../cron.ts';

export const FEED_EXPIRE_JOB = 'feed-expire';
/** Kept per region (`regionCursor`): each region's run expires the databases it serves. */
export const FEED_EXPIRE_CURSOR = 'feed.expire';
/** The least time between two expiries of a region's databases. */
export const FEED_EXPIRE_EVERY_MS = 10 * 60 * 1000;
/** A run with less budget left starts nothing. */
export const FEED_EXPIRE_MIN_BUDGET_MS = 5_000;

/** What one process remembers between runs (ms since the epoch, by the clock given). */
export interface FeedExpireMemory {
  /** No run does anything before this time: the cursor's time plus 10 minutes, as last seen. */
  quietUntil: number | null;
  /** When a run of this memory passed its guards and has not ended yet; null when none is. */
  claimedAt: number | null;
}

/** A fresh, empty process memory. */
export function feedExpireMemory(): FeedExpireMemory {
  return { quietUntil: null, claimedAt: null };
}

const processMemory = feedExpireMemory();

export interface FeedExpireOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** The cursor functions; default `platformApi()`. */
  platform?: Pick<PlatformApi, 'job_cursor_get' | 'job_cursor_set'>;
  /** The process memory; default the module's own. */
  memory?: FeedExpireMemory;
  /** Expires one tenant database; default `expireFeed` of `@erp/db`. */
  expireFeed?: (databaseId: string) => Promise<void>;
  /**
   * The tenant databases; default those the deployment's region serves (`localDatabaseIds`: of
   * the registry and the environment), read at each run. When a given list fails, one log line and
   * that default.
   */
  databaseIds?: () => readonly string[] | Promise<readonly string[]>;
  /**
   * Whether a database is asleep and so left out, asked for each one at its turn; default
   * `databaseAsleep` for the client worker's note. One that rejects means awake.
   */
  asleep?: (databaseId: string) => Promise<boolean>;
  /** Takes the one line of a failure; default `console.error`. */
  log?: (line: string) => void;
}

/** One line for the log: the error's code and first line, with secrets removed; never SQL. */
function describe(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  const line = scrubSecrets(message.split('\n')[0] ?? '').slice(0, 200);
  return typeof code === 'string' ? `${code} ${line}` : line;
}

/**
 * True when the cursor holds a time less than 10 minutes from `now` (then remembered in the
 * memory). A cursor that cannot be read as a time, or one far in the future, does not gate.
 */
function cursorIsRecent(cursor: string | null, now: number, memory: FeedExpireMemory): boolean {
  const at = cursor ? Date.parse(cursor) : Number.NaN;
  if (!Number.isFinite(at) || Math.abs(now - at) >= FEED_EXPIRE_EVERY_MS) return false;
  memory.quietUntil = Math.min(at, now) + FEED_EXPIRE_EVERY_MS;
  return true;
}

const consoleLog = (line: string): void => console.error(line);

/**
 * The databases of a run. An unreadable registry is `localDatabaseIds`'s own case: it logs one line
 * and answers the databases it knows to be served here.
 */
async function databasesOf(
  opts: FeedExpireOptions,
  log: (line: string) => void,
): Promise<readonly string[]> {
  if (opts.databaseIds) {
    try {
      return await opts.databaseIds();
    } catch (error) {
      log(`feed.expire_failed registry: ${describe(error)}`);
    }
  }
  return localDatabaseIds({ role: 'client' });
}

/**
 * Expires each database of the run once now but those asleep; a failure on one is logged and the
 * others still run.
 */
async function expireAll(opts: FeedExpireOptions, log: (line: string) => void): Promise<void> {
  const expire = opts.expireFeed ?? expireFeed;
  const now = opts.now;
  const asleep =
    opts.asleep ??
    ((id: string) =>
      databaseAsleep('worker', id, { role: 'client', ...(now && { now: now().getTime() }) }));
  const ids = await databasesOf(opts, log);
  for (const id of ids) {
    if (await asleep(id).catch(() => false)) continue;
    try {
      await expire(id);
    } catch (error) {
      log(`feed.expire_failed database ${id}: ${describe(error)}`);
    }
  }
}

export function feedExpireJob(opts: FeedExpireOptions = {}): CronJob {
  return {
    name: FEED_EXPIRE_JOB,
    perDeployment: true,
    // The tenant id is ignored on purpose: the expiry is the same for every tenant of a database.
    async run(_tenantId: string, budget: Budget) {
      const memory = opts.memory ?? processMemory;
      const now = (opts.now ?? (() => new Date()))().getTime();
      if (memory.quietUntil !== null && now < memory.quietUntil) return;
      if (memory.claimedAt !== null && now - memory.claimedAt < FEED_EXPIRE_EVERY_MS) return;
      if (budget.remainingMs() < FEED_EXPIRE_MIN_BUDGET_MS) return;
      // Claimed before the first await, so an overlapping run of this process returns at once.
      const claimed = now;
      memory.claimedAt = claimed;
      const log = opts.log ?? consoleLog;
      try {
        const platform = opts.platform ?? platformApi();
        const cursorName = regionCursor(FEED_EXPIRE_CURSOR);
        try {
          if (cursorIsRecent(await platform.job_cursor_get(cursorName), now, memory)) {
            return;
          }
          // The cursor first: a failure below leaves the next turn to try again.
          await platform.job_cursor_set(cursorName, new Date(now).toISOString());
        } catch (error) {
          log(`feed.expire_failed cursor: ${describe(error)}`);
          return;
        }
        memory.quietUntil = now + FEED_EXPIRE_EVERY_MS;
        await expireAll(opts, log);
      } finally {
        if (memory.claimedAt === claimed) memory.claimedAt = null;
      }
    },
  };
}
