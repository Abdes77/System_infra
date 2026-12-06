// A route module of the client API. `open` routes are mounted before the hostname is resolved
// (health, cron); `host` routes after it, with `c.get('host')` set but no session required
// (the hand-off redemption, logos).
import type { Hono } from 'hono';
import type { AppEnv } from '../middleware/context.ts';

export interface RouteModule {
  name: string;
  stage: 'open' | 'host';
  mount(app: Hono<AppEnv>): void;
}
