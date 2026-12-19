// Item 9 of the request path: the request's counters are written with `usage_add` when the
// request ends, whether the handler answered or failed, and the request answers once that write
// ended (writes of one tenant and day that end together share one call, `writeUsage` of
// ../usage.ts). It runs after the host stage and the front door, so only requests that
// belong to a tenant are counted. Every counted request adds `api_calls` 1; one whose answer has
// status 500 or more, or whose handler threw past every error handler, also adds `api_errors` 1
// in the same batch (design part 11, 2.19). 2xx, 3xx and 4xx answers add nothing more. What a
// successful write stored is added to the quota usage this process keeps for the tenant
// (`noteLocalUsage`, design part 6, 2.12), so the AI tokens of a request count at once. A poll of
// the change feed (the one path `/api/rpc/changes/since`) is not counted: it is not an API call
// of the customer, and its answer from memory writes nothing anywhere (design part 6, 2.3). The
// limits still reach it: the front door, the request buckets and the database cap act on it as on
// any request, and what a limit counted in observe is written as its own `over.<key>` item
// (`over` of ../limits/mode.ts without request counters).
import type { MiddlewareHandler } from 'hono';
import { noteLocalUsage } from '../limits/quota.ts';
import { closeUsage, openUsage, type UsageWriter, writeUsage } from '../usage.ts';
import type { AppEnv } from './context.ts';

/** The one path whose requests write no usage: the change feed's poll. */
export const USAGE_EXEMPT_PATH = '/api/rpc/changes/since';

export function usageStage(write: UsageWriter): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const tenantId = c.get('host')?.tenant?.id;
    if (!tenantId) return next();
    if (new URL(c.req.raw.url).pathname === USAGE_EXEMPT_PATH) return next();
    const counters = openUsage(c.req.raw);
    counters.add('api_calls', 1);
    let failed = true;
    try {
      await next();
      failed = c.res.status >= 500;
    } finally {
      if (failed) counters.add('api_errors', 1);
      closeUsage(c.req.raw);
      const written = await writeUsage(write, tenantId, counters);
      if (written.length > 0) noteLocalUsage(tenantId, written);
    }
  };
}
