import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { assertEgressConfig, assertTaxProviderConfig } from '@erp/server/adapters';
import { API_SERVER_OPTIONS } from '@erp/server/api-server';
import { createPortalApp, portalDomainProblem } from '@erp/server/portal';
import { shutdown } from '@erp/server/shutdown';
import { serve } from '@hono/node-server';

export const app = createPortalApp();

/** Refuses to run with a database role that could see across tenants (tenancy.md §4.3). */
export async function start(port: number): Promise<void> {
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`portal API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
  try {
    assertEgressConfig();
  } catch (error) {
    console.error(
      `portal API refuses to start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const problem = portalDomainProblem();
  if (problem !== null) {
    console.error(`portal API refuses to start: ${problem}`);
    process.exit(1);
  }
  try {
    assertTaxProviderConfig();
  } catch (error) {
    console.error(
      `portal API refuses to start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const server = serve({
    fetch: app.fetch,
    port,
    serverOptions: API_SERVER_OPTIONS,
  }) as Server;
  console.log(`portal API listening on ${port}`);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void shutdown(server).then(() => process.exit(0));
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3102));
}
