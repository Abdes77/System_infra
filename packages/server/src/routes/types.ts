// A route module of the client API. `open` routes are mounted before the hostname is resolved
// (health, cron); `host` routes after it, with `c.get('host')` set but no session required
// (the hand-off redemption, logos).
import type { Hono } from 'hono';
import type { ClientAuth } from '../auth/types.ts';
import type { AppEnv } from '../middleware/context.ts';

/** What the app gives a route module when it mounts it. */
export interface RouteDeps {
  /** The app's sign-in instance; undefined means the shared one. */
  auth?: ClientAuth | undefined;
}

export interface RouteModule {
  name: string;
  stage: 'open' | 'host';
  mount(app: Hono<AppEnv>, deps?: RouteDeps): void;
}
