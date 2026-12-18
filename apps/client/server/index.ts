import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import {
  brandingOf,
  createApp,
  designOf,
  platformDesignPack,
  type RouteModule,
  routes,
} from '@erp/server';
import { assertEgressConfig } from '@erp/server/adapters';
import { assertSigninConfig } from '@erp/server/auth';
import { serve } from '@hono/node-server';

/**
 * `GET /api/branding/colors`: the colours of the workspace's host, before anyone is signed in:
 * those of its published theme over its stored branding (`brandingOf`), and `design`, the key of
 * the design pack the host shows (`designOf`: the workspace's own choice while it has the feature
 * `design.packs`, else the platform default). `branding.get` of the contract carries no colours;
 * the sign-in page and the shell set their theme from this answer.
 */
export const brandingColors: RouteModule = {
  name: 'branding-colors',
  stage: 'host',
  mount(app) {
    app.get('/api/branding/colors', async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return c.json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
      const { colors } = await brandingOf(tenant);
      const design = await designOf(tenant);
      c.header('cache-control', 'no-cache');
      return c.json({ colors, design });
    });
  },
};

/**
 * `GET /api/design/default`: the key of the platform's default design pack, on any host and
 * without a session. The app host (`app.<domain>`) shows no workspace's branding and takes its
 * pack from here; the answer is a pack key only.
 */
export const designDefault: RouteModule = {
  name: 'design-default',
  stage: 'open',
  mount(app) {
    app.get('/api/design/default', async (c) => {
      const design = await platformDesignPack();
      c.header('cache-control', 'no-cache');
      return c.json({ design });
    });
  },
};

export const app = createApp({ routes: [...routes, brandingColors, designDefault] });

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
export async function start(port: number): Promise<void> {
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`client API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
  try {
    assertEgressConfig();
  } catch (error) {
    console.error(
      `client API refuses to start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  try {
    assertSigninConfig();
  } catch (error) {
    console.error(
      `client API refuses to start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const server = serve({ fetch: app.fetch, port }) as Server;
  console.log(`client API listening on ${port}`);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void shutdown(server).then(() => process.exit(0));
    });
  }
}

/** How long a stopping server waits for its open requests before it ends their connections. */
export const SHUTDOWN_GRACE_MS = 30_000;

/**
 * Stops a server without failing a request (`pnpm rehearse:upgrade` counts them): no new
 * connection is taken, every request that arrived is answered, a kept-alive connection is closed
 * once it is idle, and only then does the process end. The database pools stay open until the
 * last answer has left; the process exit closes them. After `graceMs` the remaining connections
 * are ended.
 */
export function shutdown(server: Server, graceMs = SHUTDOWN_GRACE_MS): Promise<void> {
  return new Promise((resolve) => {
    // A connection that ends a request after this point is closed instead of kept alive.
    server.on('request', (_req, res) => {
      if (!res.headersSent) res.setHeader('connection', 'close');
    });
    const idle = setInterval(() => server.closeIdleConnections(), 100);
    const hard = setTimeout(() => server.closeAllConnections(), graceMs);
    hard.unref();
    server.close(() => {
      clearInterval(idle);
      clearTimeout(hard);
      resolve();
    });
    server.closeIdleConnections();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3001));
}
