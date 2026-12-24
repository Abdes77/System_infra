// `GET` or `POST /api/internal/cron`: the scheduled call. It needs the header `x-cron-secret` or
// `Authorization: Bearer` equal to CRON_SECRET, walks the active tenants the deployment's region
// serves in pages and runs every job for each tenant within a time budget. The position is kept,
// one per region, with `job_cursor_get` and `job_cursor_set`, so the next call continues where
// this one stopped; a walk that reached the end starts again from the beginning. A call that finds
// no tenant (a region without an active one) runs the deployment's own jobs once (`perDeployment`):
// the notice of a tenant that was just closed must still be handed on.
// Before the sweep, while no worker host exists, the call does the worker's job in one bounded
// pass ("drain mode", docs/design/part-02.md section 2.7): when the dispatch URL is set and no
// `worker` heartbeat is younger than 30 seconds. With a live worker the drain does not touch the
// queue. The sweep gets what is left of the 20 seconds.
// After the sweep the queue `webhooks` has a pass of its own (T09ES01b): its jobs call customers'
// receivers, and one that hangs must not use up the time of everybody's jobs. It runs only when
// the first pass did and enough of the 20 seconds are left for a whole call and its result.
import { platformApi, regionCursor, sweepLocalTenants } from '@erp/db';
import { dispatchConfigured } from '@erp/db/queue';
import {
  type DrainResult,
  drainOnce,
  reportableError,
  settleReports,
  throttledReport,
} from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { type Budget, type CronJob, jobs as defaultJobs } from '../cron.ts';
import { registerServerJobs } from '../jobs/index.ts';
import { errorResponse } from '../middleware/errors.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { givenSecret, secretMatches } from './cron-secret.ts';
import type { RouteModule } from './types.ts';

export { givenSecret, secretMatches };

export const CRON_BUDGET_MS = 20_000;
export const CRON_CURSOR = 'cron.sweep';
/** The part of the call's budget the drain may use. */
export const DRAIN_BUDGET_MS = 12_000;
/** The pass over `webhooks` is asked for only with at least this much of the budget left. */
export const WEBHOOK_DRAIN_MIN_MS = 12_000;
/** A webhook job starts only with this much left: a call of 10 seconds and saving its result. */
export const WEBHOOK_START_MS = 11_000;
const PAGE = 100;

/** What the answer says about the drain. */
export type CronDrainSummary = Pick<DrainResult, 'ran' | 'jobs' | 'failed'>;
/** Runs one drain pass within `budgetMs`. */
export type CronDrain = (budgetMs: number) => Promise<CronDrainSummary>;

/** The drain of the client API: the product's jobs on the four client queues, as `erp_client`. */
const clientDrain: CronDrain = (budgetMs) => {
  registerServerJobs();
  return drainOnce({
    budgetMs,
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf'],
    dispatch: true,
  });
};

/** The pass over `webhooks` alone; it dispatches, so this minute's deliveries go out now. */
const clientWebhookDrain: CronDrain = (budgetMs) => {
  registerServerJobs();
  return drainOnce({
    budgetMs,
    role: 'client',
    kind: 'worker',
    queues: ['webhooks'],
    dispatch: true,
    minStartMs: WEBHOOK_START_MS,
  });
};

export interface CronRouteOptions {
  jobs?: readonly CronJob[];
  /** Default 20 s. */
  budgetMs?: number;
  /** The clock in milliseconds; tests replace it. */
  now?: () => number;
  /** The drain before the sweep; `false` switches it off (tests). Default: the client drain. */
  drain?: false | CronDrain;
  /**
   * The pass over `webhooks` after the sweep; `false` switches it off. Default: the client's
   * pass, or none when `drain` is given (tests).
   */
  webhookDrain?: false | CronDrain;
  /**
   * The name of the sweep's cursor; default `cron.sweep`. Tests give each file its own, since the
   * files run in parallel on one test database and a shared cursor would move under them. Every
   * region keeps its own (`regionCursor`).
   */
  cursor?: string;
  /**
   * Receives a failed drain, and one report per job and error code of the sweep's failures
   * (throttled, never with a tenant id or the text of an error); default: `reportError`.
   */
  report?: ErrorReporter;
}

/** A code that is safe to name in a report: short and made of plain characters. */
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && CODE.test(code) ? code : 'error';
}

export function cronRoute(options: CronRouteOptions = {}): RouteModule {
  return {
    name: 'cron',
    stage: 'open',
    mount(app) {
      // The hosting cron calls with GET and `Authorization: Bearer <CRON_SECRET>`; a person or
      // another scheduler may POST with either header.
      app.on(['GET', 'POST'], '/api/internal/cron', async (c) => {
        if (!secretMatches(givenSecret((name) => c.req.header(name)))) {
          return errorResponse('UNAUTHENTICATED', undefined, c.get('requestId'));
        }
        const jobs = options.jobs ?? defaultJobs;
        const now = options.now ?? Date.now;
        const budgetMs = options.budgetMs ?? CRON_BUDGET_MS;
        const report = options.report ?? reportError;
        const requestId = c.get('requestId');
        const started = now();
        const budget: Budget = {
          remainingMs: () => Math.max(0, budgetMs - (now() - started)),
          expired: () => now() - started >= budgetMs,
        };
        // A pass that throws is logged and reported; the call goes on.
        const passFailed = (key: string, message: string, error: unknown) => {
          console.error(message, scrubError(error));
          throttledReport(report, key, reportableError(error, message), { requestId });
        };
        // The drain first; one that throws is logged and the sweep still runs.
        let drain: CronDrainSummary = { ran: false, jobs: 0, failed: 0 };
        if (options.drain !== false && dispatchConfigured()) {
          try {
            const r = await (options.drain ?? clientDrain)(Math.min(DRAIN_BUDGET_MS, budgetMs));
            drain = { ran: r.ran, jobs: r.jobs, failed: r.failed };
          } catch (error) {
            passFailed('cron:drain', 'cron: drain failed', error);
          }
        }
        const api = platformApi();
        const cursorName = regionCursor(options.cursor ?? CRON_CURSOR);
        let after = (await api.job_cursor_get(cursorName)) || null;
        let tenants = 0;
        let failures = 0;
        // The sweep's failures by job and code: one report per pair, with the first error.
        const failed = new Map<string, { name: string; code: string; error: unknown; n: number }>();
        /** Runs `job` for a tenant, or (null) once for the deployment; a failure is counted. */
        const runJob = async (job: CronJob, id: string | null): Promise<void> => {
          try {
            await job.run(id ?? '', budget);
          } catch (error) {
            failures++;
            const code = codeOf(error);
            const key = JSON.stringify([job.name, code]);
            const seen = failed.get(key);
            if (seen) seen.n++;
            else failed.set(key, { name: job.name, code, error, n: 1 });
            const whom = id === null ? 'the deployment' : `tenant ${id}`;
            console.error(`cron: job ${job.name} failed for ${whom}`, scrubError(error));
          }
        };
        let done = false;
        try {
          // At least one tenant per call, so a tiny budget still makes progress.
          while (tenants === 0 || !budget.expired()) {
            const ids = await sweepLocalTenants(after, PAGE, { api });
            if (ids.length === 0) {
              done = true;
              break;
            }
            for (const id of ids) {
              if (tenants > 0 && budget.expired()) break;
              for (const job of jobs) await runJob(job, id);
              tenants++;
              after = id;
            }
          }
          if (tenants === 0) {
            for (const job of jobs) if (job.perDeployment) await runJob(job, null);
          }
        } finally {
          await api.job_cursor_set(cursorName, done ? '' : (after ?? ''));
        }
        for (const { name, code, error, n } of failed.values()) {
          throttledReport(
            report,
            `cron:${name}:${code}`,
            reportableError(
              error,
              `cron job ${name} failed (${code}) for ${tenants === 0 ? 'the deployment' : `${n} tenants`}`,
            ),
            { requestId },
          );
        }
        // `drain.ran`: no worker is alive. The answer keeps the numbers of the first pass.
        const webhookDrain =
          options.webhookDrain ?? (options.drain === undefined ? clientWebhookDrain : false);
        const left = budget.remainingMs();
        if (drain.ran && webhookDrain !== false && left >= WEBHOOK_DRAIN_MIN_MS) {
          try {
            await webhookDrain(left);
          } catch (error) {
            passFailed('cron:webhook-drain', 'cron: webhook drain failed', error);
          }
        }
        await settleReports();
        return c.json({ done, tenants, failures, drain });
      });
    },
  };
}
