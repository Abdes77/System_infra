import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { createApp } from '@erp/server';
import { serve } from '@hono/node-server';

export const app = createApp();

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
