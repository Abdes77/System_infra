// Paths that carry a secret of the caller in the address itself, such as the token of a pay
// address. Every answer below them, also one written before their route is reached (an unknown
// host, a limiter, an error), is kept by nobody and names its address to nobody.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './context.ts';

/** A track with such a path adds its row here. */
export const PRIVATE_PATHS: readonly string[] = ['/api/pay/*'];

export function privatePathStage(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    c.res.headers.set('cache-control', 'no-store');
    c.res.headers.set('referrer-policy', 'no-referrer');
  };
}
