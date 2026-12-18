// Item 9 of the request path: one `usage_add` call per request, made when the request ends,
// whether the handler answered or failed. It runs after the host stage, so only requests that
// belong to a tenant are counted. Every counted request adds `api_calls` 1; one whose answer has
// status 500 or more, or whose handler threw past every error handler, also adds `api_errors` 1
// in the same batch (design part 11, 2.19). 2xx, 3xx and 4xx answers add nothing more. A poll of
// the change feed (the one path `/api/rpc/changes/since`) is not counted: it is not an API call
// of the customer, and its answer from memory writes nothing anywhere (design part 6, 2.3).
import type { MiddlewareHandler } from 'hono';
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
      await writeUsage(write, tenantId, counters);
    }
  };
}
