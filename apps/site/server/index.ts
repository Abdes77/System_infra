// The server of the tenants' websites (track TWS1, docs/design/part-45.md 5): every address of every
// website host, on a hosting project of its own (autobuild/SPEC.md Q45.106, Q45.112).
import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, setDbLimits, UnsafeDbRoleError } from '@erp/db';
import { API_SERVER_OPTIONS } from '@erp/server/api-server';
import { stopOnSignals } from '@erp/server/shutdown';
import { createSiteApp, measured, registerSites, siteEntry, unreadable } from '@erp/server/sites';
import { createAdaptorServer, getRequestListener, RequestError } from '@hono/node-server';
import { routes } from './routes/index.ts';

// Before anything touches a database, and once: a second call throws.
setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2_000 });
registerSites();

const entry = siteEntry(measured(createSiteApp({ routes })));

/** Answers every request of the process, hosted (`hosted.ts`) or served by `start`. */
export const listener = getRequestListener(entry, {
  // Without this a request the adapter cannot read gets a bare answer without any header of ours.
  errorHandler: (error) => unreadable(error instanceof RequestError ? 400 : 500),
});

/**
 * Serves the websites on `port`. An unsafe database role is the one reason to refuse (tenancy.md
 * §4.3): whatever else is missing, the process starts and `/api/health` names it.
 */
export async function start(port: number): Promise<Server> {
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    if (error instanceof UnsafeDbRoleError) {
      console.error(`site app refuses to start: unsafe database role (${error.reason})`);
      process.exit(1);
    }
    console.error('site app: the database role could not be checked, see /api/health');
  }
  const server = createAdaptorServer({
    fetch: entry,
    serverOptions: API_SERVER_OPTIONS,
  }) as Server;
  // The adapter's own listener takes no `errorHandler`: here answers the one that is hosted.
  server.removeAllListeners('request');
  server.on('request', listener);
  server.listen(port, () => console.log(`site app listening on ${port}`));
  stopOnSignals(server);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3103));
}
