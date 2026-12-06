import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { createAdminApp } from '@erp/server-admin';
import { serve } from '@hono/node-server';

// The staff API at /api (`GET /api/health` included). Sign-in (S069) passes `getStaffSession`;
// until then no request has a session and every procedure answers 401.
export const app = createAdminApp();

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
export async function start(port: number): Promise<void> {
  try {
    await assertSafeDbRole('admin');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`admin API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
  serve({ fetch: app.fetch, port });
  console.log(`admin API listening on ${port}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3101));
}
