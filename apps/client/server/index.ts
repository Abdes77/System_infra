import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import type { RouteModule } from '@erp/server';
import { serve } from '@hono/node-server';

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
async function refuseUnsafeDbRole(): Promise<void> {
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`client API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
}

/** True when this file is the process's entry, not a module another file imports. */
const isEntry =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1] ?? '').href;

// Run as the entry, the role is checked before the server is loaded and its app built, so a
// refused start never loads `@erp/server` (track TVSP2, step TVSP2S03).
if (isEntry) await refuseUnsafeDbRole();

const { brandingOf, createApp, routes } = await import('@erp/server');
const { assertEgressConfig } = await import('@erp/server/adapters');

/**
 * `GET /api/branding/colors`: the colours of the workspace's host, before anyone is signed in:
 * those of its published theme over its stored branding (`brandingOf`). `branding.get` of the
 * contract carries no colours; the sign-in page and the shell set their theme from this answer.
 */
export const brandingColors: RouteModule = {
  name: 'branding-colors',
  stage: 'host',
  mount(app) {
    app.get('/api/branding/colors', async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return c.json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
      const { colors } = await brandingOf(tenant);
      c.header('cache-control', 'no-cache');
      return c.json({ colors });
    });
  },
};

export const app = createApp({ routes: [...routes, brandingColors] });

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
export async function start(port: number): Promise<void> {
  await refuseUnsafeDbRole();
  listen(port);
}

/** Starts serving once the role is known to be safe: the egress check, then the server. */
function listen(port: number): void {
  try {
    assertEgressConfig();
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

// The role was checked above, before the server was loaded.
if (isEntry) listen(Number(process.env.PORT ?? 3001));
