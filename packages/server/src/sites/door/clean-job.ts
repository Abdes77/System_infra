// The cleaning of the door's table (Q45.1806): one entry of the cron list, `door-clean`, deletes
// the counters and used tickets whose end is past, for the whole installation, never per tenant.
// The cron route calls `run(tenantId, budget)` once per tenant and minute, so the process memory
// lets one run through in 30 s and every other call returns at once, without a database call; the
// tenant id reaches no query and no line. (30 s, not 60: a cron call that comes a second early
// would else clean every other minute.) A run calls `platform_api.door_clean`, each call a
// statement and a transaction of its own, until one deletes fewer rows than it might; it stops
// when it has worked for 10 s or under 5 s of the cron call are left, so that the rows of a flood
// do not take the call's time from the tenants' jobs, and the next minute goes on. There is no
// cursor: two processes at once skip each other's rows. No request ever cleans.
import { type PlatformApi, platformApi } from '@erp/db';
import type { Budget, CronJob } from '../../cron.ts';

export const DOOR_CLEAN_JOB = 'door-clean';
/** The least time between the starts of two runs of one process. */
export const DOOR_CLEAN_EVERY_MS = 30_000;
/** The most rows one statement deletes (the limit of `door_clean`). */
export const DOOR_CLEAN_ROWS = 10_000;
/** A run starts no further statement after this time. */
export const DOOR_CLEAN_MAX_MS = 10_000;
/** With less of the cron call left, no statement starts. */
export const DOOR_CLEAN_MIN_BUDGET_MS = 5_000;

/** What one process remembers between runs. */
export interface DoorCleanMemory {
  /** When the last run started (ms since the epoch, by the clock given); null before the first. */
  startedAt: number | null;
}

/** A fresh, empty process memory. */
export function doorCleanMemory(): DoorCleanMemory {
  return { startedAt: null };
}

const processMemory = doorCleanMemory();

export interface DoorCleanOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** The function that cleans; default `platformApi()`. */
  platform?: Pick<PlatformApi, 'door_clean'>;
  /** The process memory; default the module's own. */
  memory?: DoorCleanMemory;
  /** Takes the one line of a failure; default `console.error`. */
  log?: (line: string) => void;
}

/** What is safe to name of a failure: its code or its kind, never its text, which may hold a key. */
function kindOf(error: unknown): string {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  const plain = (v: unknown): v is string => typeof v === 'string' && /^\w{1,64}$/.test(v);
  return plain(code) ? code : plain(name) ? name : 'error';
}

export function doorCleanJob(opts: DoorCleanOptions = {}): CronJob {
  return {
    name: DOOR_CLEAN_JOB,
    // The tenant id is ignored on purpose: the table belongs to no tenant.
    async run(_tenantId: string, budget: Budget) {
      const memory = opts.memory ?? processMemory;
      const now = (): number => (opts.now?.() ?? new Date()).getTime();
      const started = now();
      // `abs`: a clock that was set back does not stop the cleaning until it has caught up.
      const last = memory.startedAt;
      if (last !== null && Math.abs(started - last) < DOOR_CLEAN_EVERY_MS) return;
      const mayGoOn = (): boolean =>
        now() - started < DOOR_CLEAN_MAX_MS && budget.remainingMs() >= DOOR_CLEAN_MIN_BUDGET_MS;
      if (!mayGoOn()) return;
      // Before the first await, so that an overlapping call of this process returns at once.
      memory.startedAt = started;
      try {
        const platform = opts.platform ?? platformApi();
        while ((await platform.door_clean(DOOR_CLEAN_ROWS)) >= DOOR_CLEAN_ROWS) {
          if (!mayGoOn()) return;
        }
      } catch (error) {
        // The next run tries again; the rows wait and hold nobody up.
        (opts.log ?? console.error)(`door.clean_failed ${kindOf(error)}`);
      }
    },
  };
}
