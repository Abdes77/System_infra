// Item 2 of the request path: a client build older than MIN_CLIENT_BUILD must reload.
// A build id is `<UTC timestamp>-<short hash>`, for example `20261205T101500Z-ab12cd3`; ids are
// compared as strings (the timestamp comes first). A request without the header passes.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './context.ts';
import { fail } from './errors.ts';

export const BUILD_HEADER = 'x-build-id';

/** True when `build` is older than `minimum`; an empty minimum accepts every build. */
export function isOlderBuild(build: string, minimum: string): boolean {
  return minimum !== '' && build < minimum;
}

/**
 * The stage. `except`: calls an old build may still make, as exact `<METHOD> <path>`: a sign-out
 * ends its session whatever the build, or the next person at the device is signed in as this one.
 */
export function buildCheck(except: readonly string[] = []): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (except.includes(`${c.req.method} ${c.req.path}`)) return next();
    const build = c.req.header(BUILD_HEADER)?.trim();
    // Read at each request, like the other deployment settings.
    const minimum = (process.env.MIN_CLIENT_BUILD ?? '').trim();
    if (build && isOlderBuild(build, minimum)) {
      return fail(c, 'REFRESH_REQUIRED', { minBuild: minimum });
    }
    return next();
  };
}
