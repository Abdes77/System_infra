import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { createApp, type RouteModule, routes } from '@erp/server';
import { serve } from '@hono/node-server';

/**
 * `GET /api/branding/colors`: the colours of the workspace's host, before anyone is signed in.
 * `branding.get` of the contract carries the name and the logo only; the sign-in page and the
 * shell set their theme from this answer.
 */
const brandingColors: RouteModule = {
  name: 'branding-colors',
  stage: 'host',
  mount(app) {
    app.get('/api/branding/colors', (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return c.json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
      c.header('cache-control', 'no-cache');
      return c.json({ colors: tenant.branding.colors ?? {} });
    });
  },
};

// APP_DOMAIN names a domain; the host stage compares request hostnames, which carry no port, with
// `app.<APP_DOMAIN>`. A local stack that sets `localhost:3000` would never recognise the shared
// address, so the port is dropped here.
if (process.env.APP_DOMAIN) process.env.APP_DOMAIN = process.env.APP_DOMAIN.replace(/:\d+$/, '');

export const app = createApp({ routes: [...routes, brandingColors] });

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
export async function start(port: number): Promise<void> {
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`client API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
  serve({ fetch: app.fetch, port });
  console.log(`client API listening on ${port}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3001));
}
