// The portal's usage stage (docs/design/part-20.md 4.2, track T20C). It is the member API's
// (`middleware/usage.ts`) but for one path: that stage writes nothing for the change feed's poll,
// which is no path of a portal host. Here the path is an unknown one like any other, so its
// requests are counted too, and what a limit counted in observe goes into the request's own write
// (without open counters `over` would send a write of its own per request, which nothing waits for).
import type { MiddlewareHandler } from 'hono';
import { noteLocalUsage } from '../limits/quota.ts';
import type { AppEnv } from '../middleware/context.ts';
import { USAGE_EXEMPT_PATH, usageStage } from '../middleware/usage.ts';
import { closeUsage, openUsage, type UsageWriter, writeUsage } from '../usage.ts';

/** Counts every request of a tenant the gate let through, `USAGE_EXEMPT_PATH` included. */
export function portalUsageStage(write: UsageWriter): MiddlewareHandler<AppEnv> {
  const shared = usageStage(write);
  return async (c, next) => {
    const tenantId = c.get('host')?.tenant?.id;
    if (!tenantId || new URL(c.req.raw.url).pathname !== USAGE_EXEMPT_PATH) return shared(c, next);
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
