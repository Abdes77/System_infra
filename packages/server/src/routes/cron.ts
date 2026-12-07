// `GET` or `POST /api/internal/cron`: the scheduled call. It needs the header `x-cron-secret` or
// `Authorization: Bearer` equal to CRON_SECRET, walks the active tenants in pages and runs every job for each tenant within a
// time budget. The position is kept with `job_cursor_get` and `job_cursor_set`, so the next call
// continues where this one stopped; a walk that reached the end starts again from the beginning.
import { timingSafeEqual } from 'node:crypto';
import { platformApi } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { type Budget, type CronJob, jobs as defaultJobs } from '../cron.ts';
import { errorResponse } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

export const CRON_BUDGET_MS = 20_000;
export const CRON_CURSOR = 'cron.sweep';
const PAGE = 100;

export interface CronRouteOptions {
  jobs?: readonly CronJob[];
  /** Default 20 s. */
  budgetMs?: number;
  /** The clock in milliseconds; tests replace it. */
  now?: () => number;
}

/** The secret from `x-cron-secret`, or from the host's own `Authorization: Bearer <secret>`. */
function givenSecret(header: (name: string) => string | undefined): string | undefined {
  const direct = header('x-cron-secret');
  if (direct !== undefined) return direct;
  const bearer = /^Bearer (.+)$/.exec(header('authorization') ?? '');
  return bearer?.[1];
}

function secretMatches(given: string | undefined): boolean {
  const secret = process.env.CRON_SECRET ?? '';
  if (secret === '' || given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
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
        const started = now();
        const budget: Budget = {
          remainingMs: () => Math.max(0, budgetMs - (now() - started)),
          expired: () => now() - started >= budgetMs,
        };
        const api = platformApi();
        let after = (await api.job_cursor_get(CRON_CURSOR)) || null;
        let tenants = 0;
        let failures = 0;
        let done = false;
        try {
          // At least one tenant per call, so a tiny budget still makes progress.
          while (tenants === 0 || !budget.expired()) {
            const ids = await api.sweep_tenants(after, PAGE);
            if (ids.length === 0) {
              done = true;
              break;
            }
            for (const id of ids) {
              if (tenants > 0 && budget.expired()) break;
              for (const job of jobs) {
                try {
                  await job.run(id, budget);
                } catch (error) {
                  failures++;
                  console.error(`cron: job ${job.name} failed for tenant ${id}`, scrubError(error));
                }
              }
              tenants++;
              after = id;
            }
          }
        } finally {
          await api.job_cursor_set(CRON_CURSOR, done ? '' : (after ?? ''));
        }
        return c.json({ done, tenants, failures });
      });
    },
  };
}
