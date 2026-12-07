// Item 9 of the request path: one `usage_add` call per request, made when the request ends,
// whether the handler answered or failed. It runs after the host stage, so only requests that
// belong to a tenant are counted.
import type { MiddlewareHandler } from 'hono';
import { closeUsage, openUsage, type UsageWriter, writeUsage } from '../usage.ts';
import type { AppEnv } from './context.ts';

export function usageStage(write: UsageWriter): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const tenantId = c.get('host')?.tenant?.id;
    if (!tenantId) return next();
    const counters = openUsage(c.req.raw);
    counters.add('api_calls', 1);
    try {
      await next();
    } finally {
      closeUsage(c.req.raw);
      await writeUsage(write, tenantId, counters);
    }
  };
}
