import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import type { RouteModule } from '@erp/server';
import { shutdown } from '@erp/server/shutdown';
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

const serverModule = await import('@erp/server');
const { brandingOf, createApp, designChoiceOf, platformDesignPack, routes } = serverModule;
const { assertEgressConfig } = await import('@erp/server/adapters');
const { assertSigninConfig } = await import('@erp/server/auth');

/**
 * `GET /api/branding/colors`: the colours of the workspace's host, before anyone is signed in:
 * those of its published theme over its stored branding (`brandingOf`), and `design`, the key of
 * the design pack the host shows, and `mode`, the workspace's fixed mode or null (`designChoiceOf`:
 * the workspace's own choice while it has the feature `design.packs`, else the platform default).
 * `branding.get` of the contract carries no colours; the sign-in page and the shell set their
 * theme from this answer.
 */
export const brandingColors: RouteModule = {
  name: 'branding-colors',
  stage: 'host',
  mount(app) {
    app.get('/api/branding/colors', async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return c.json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
      const { colors } = await brandingOf(tenant);
      const { design, mode } = await designChoiceOf(tenant);
      c.header('cache-control', 'no-cache');
      return c.json({ colors, design, mode });
    });
  },
};

export { SHUTDOWN_GRACE_MS, shutdown } from '@erp/server/shutdown';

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

// The role was checked above, before the server was loaded.
if (isEntry) listen(Number(process.env.PORT ?? 3001));
