// TK4S02: the job, the recorder and the fetch counter of packages/jobs/test/tenant-drain.test.ts,
// the reproducing test of track TK4 (an upgrade loses no queued job). The numbers below are the
// readings of TK4S01 (autobuild/reports/TK4S01.md, rows `| TK4S01 |` of docs/KPI_LOG.md); the
// test derives its rates and run time from them and from nothing else. TK4S03 may not edit this
// file: it is part of the specification of the repair.
import { Socket } from 'node:net';
import { defineJob, type JobDef, onEvent } from '../../src/index.ts';

/** TK4S01, "Production rate": acme's highest rate over a whole load (run 5), events a second. */
export const ACME_MEASURED_PER_S = 11.2;
/** TK4S01, "Production rate": globex's highest rate over a whole load (run 5), events a second. */
export const GLOBEX_MEASURED_PER_S = 5.84;
/** TK4S01, "Job run time": `rehearsal.probe` p50 was 27 to 30 ms; the upper end, in ms. */
export const RUN_P50_MS = 30;

/** The phase-1 margin over the measured rates (the brief: at least 1.25 times). */
export const RATE_MARGIN = 1.25;
/** The busy tenant's rate: 1.25 × 11.2 = 14 events a second. */
export const BUSY_PER_S = RATE_MARGIN * ACME_MEASURED_PER_S;
/** The second tenant's rate: 1.25 × 5.84 = 7.3 events a second, lower than the busy one. */
export const OTHER_PER_S = RATE_MARGIN * GLOBEX_MEASURED_PER_S;

/**
 * Today's polling of queue `interactive` (design 2.5, `QUEUE_SETTINGS` before TK4S03): pg-boss
 * starts one fetch loop per slot of `perWorker`, and each loop fetches at most once per polling
 * interval. Written out here rather than read from `QUEUE_SETTINGS`, so that an idle worker is
 * held to what the product allowed before the repair, whatever the repair changes.
 */
export const TODAY_FETCH_LOOPS = 8;
/** Today's polling interval of `interactive`, in seconds. */
export const TODAY_POLL_SECONDS = 0.5;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One run of the drain job, as its handler saw it. */
export interface DrainRun {
  tenantId: string;
  /** The event's `k`: `<phase>:<tenant label>:<n>`. */
  key: string;
  startedAt: number;
  endedAt: number | null;
}

/** What the handler of the drain job recorded, in this process (the worker runs here). */
export interface DrainRecorder {
  /** Every run, in the order the handlers started. */
  runs: DrainRun[];
  /** The most handlers that ran at once for one tenant. */
  peakPerTenant(): number;
  /** The most handlers that ran at once in this process. */
  peakAll(): number;
}

export interface DrainJob {
  job: JobDef;
  /** The topic of the events the job takes. */
  topic: string;
  recorder: DrainRecorder;
}

/**
 * Defines the job `tenantdrain.probe<suffix>` on queue `interactive` (feature `core`), taking the
 * events of topic `tenantdrain.event<suffix>`. Its handler records its start, works for
 * `RUN_P50_MS` and records its end; it also keeps the number of handlers running at once.
 */
export function defineDrainJob(suffix: string): DrainJob {
  const topic = `tenantdrain.event${suffix}`;
  const runs: DrainRun[] = [];
  const running = new Map<string, number>();
  let runningAll = 0;
  let peakPerTenant = 0;
  let peakAll = 0;
  const job = defineJob({
    name: `tenantdrain.probe${suffix}`,
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const payload = (ctx.event?.payload ?? {}) as { k?: unknown };
      const run: DrainRun = {
        tenantId: ctx.tenantId,
        key: String(payload.k),
        startedAt: Date.now(),
        endedAt: null,
      };
      runs.push(run);
      const mine = (running.get(ctx.tenantId) ?? 0) + 1;
      running.set(ctx.tenantId, mine);
      runningAll++;
      peakPerTenant = Math.max(peakPerTenant, mine);
      peakAll = Math.max(peakAll, runningAll);
      try {
        await sleep(RUN_P50_MS);
      } finally {
        running.set(ctx.tenantId, (running.get(ctx.tenantId) ?? 1) - 1);
        runningAll--;
        run.endedAt = Date.now();
      }
    },
  });
  onEvent(topic, job);
  return {
    job,
    topic,
    recorder: { runs, peakPerTenant: () => peakPerTenant, peakAll: () => peakAll },
  };
}

/** The fetches of one queue that this process sent to the database. */
export interface FetchCounter {
  /** The time of each fetch statement, in ms since the epoch. */
  times: number[];
  /** The fetches sent from `from` (inclusive) to `to` (exclusive). */
  between(from: number, to: number): number;
  /** Takes the counter out again. */
  stop(): void;
}

/**
 * Counts the fetch statements of queue `queue` in pg-boss schema `schema` that this process sends
 * (`pg_stat_statements` is not loaded on the test machine, and the worker runs in the test's
 * process). It looks at what is written to the database sockets: the text of a statement goes out
 * in one write (pg's Parse or Query message), and pg-boss's fetch (`fetchNextJob`) is the only
 * statement with the CTE `next AS (` over the job table of `<schema>.` that names the queue. The
 * socket is watched, not the driver: packages outside `packages/db` import no database driver
 * (R30, `pnpm check:db-access`), and the count then holds whichever client sends the fetch.
 */
export function countFetches(schema: string, queue: string): FetchCounter {
  const needles = [`${schema}.`, `j.name = '${queue}'`, 'next AS ('];
  const times: number[] = [];
  const isFetch = (chunk: unknown): boolean => {
    if (typeof chunk === 'string') return needles.every((n) => chunk.includes(n));
    if (chunk instanceof Uint8Array) {
      const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      return needles.every((n) => buf.includes(n));
    }
    return false;
  };
  const proto = Socket.prototype as unknown as { write: (...args: unknown[]) => boolean };
  const own = Object.getOwnPropertyDescriptor(proto, 'write');
  const original = proto.write;
  proto.write = function write(this: Socket, ...args: unknown[]): boolean {
    if (isFetch(args[0])) times.push(Date.now());
    return original.apply(this, args);
  };
  return {
    times,
    between: (from, to) => times.filter((t) => t >= from && t < to).length,
    stop() {
      if (own) Object.defineProperty(proto, 'write', own);
      else delete (proto as { write?: unknown }).write;
    },
  };
}
