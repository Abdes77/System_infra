import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { type AppDeps, createApp, routes } from '@erp/server';
import { assertEgressConfig, assertTaxProviderConfig } from '@erp/server/adapters';
import { API_SERVER_OPTIONS } from '@erp/server/api-server';
import { afterAnswerDone, assertSigninConfig } from '@erp/server/auth';
import { stopOnSignals } from '@erp/server/shutdown';
import { warnSsoSecretsConfig } from '@erp/server/sso/secrets';
import { serve } from '@hono/node-server';
// The two routes of the client's own entry; no entry of `@erp/client` exports them. That file also
// makes the client's app when it loads; nothing here ever hands a request to it.
import { brandingColors, designDefault } from '../../client/server/index.ts';

type WorkspaceNames = NonNullable<AppDeps['workspace']>;
type WorkspaceApp = ReturnType<typeof createApp>;

/** The reason every path answers with while one of the two names is missing. */
export const WORKSPACE_NOT_CONFIGURED = 'workspace-not-configured';

/** The two names of this deployment, or null while either is missing or blank. */
export function workspaceNames(): WorkspaceNames | null {
  const host = (process.env.WORKSPACE_HOST ?? '').trim();
  const tenantHost = (process.env.WORKSPACE_TENANT_HOST ?? '').trim();
  return host === '' || tenantHost === '' ? null : { host, tenantHost };
}

/**
 * The client API at the staff workspace's address: `workspace.host` stands for `tenantHost`, and
 * every other hostname answers 404 (packages/server/src/middleware/workspace.ts). There is no way
 * to make it without the two names. Throws when a name is not a hostname.
 */
export const workspaceApp = (workspace: WorkspaceNames): WorkspaceApp =>
  createApp({ routes: [...routes, brandingColors, designDefault], workspace });

/**
 * What the hosted function serves (`server/hosted.ts`), where `start()` never runs: without both
 * names 503 on every path and nothing of the API, whatever the hostname.
 */
export function hostedFetch(): WorkspaceApp['fetch'] {
  const names = workspaceNames();
  if (names) return workspaceApp(names).fetch;
  console.error(
    'workspace API refuses to serve: WORKSPACE_HOST or WORKSPACE_TENANT_HOST is not set',
  );
  return () =>
    Response.json(
      { ok: false, reason: WORKSPACE_NOT_CONFIGURED },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
}

function refuse(reason: string): never {
  console.error(`workspace API refuses to start: ${reason}`);
  process.exit(1);
}

/** Runs one start-up step; its error ends the process with the reason. */
function orRefuse<T>(step: () => T): T {
  try {
    return step();
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
}

/** Refuses to run as the client API does, and without the two names. */
export async function start(port: number): Promise<void> {
  const names = workspaceNames();
  if (!names) return refuse('WORKSPACE_HOST or WORKSPACE_TENANT_HOST is not set');
  try {
    await assertSafeDbRole('client');
  } catch (error) {
    refuse(
      `unsafe database role (${error instanceof UnsafeDbRoleError ? error.reason : String(error)})`,
    );
  }
  orRefuse(assertEgressConfig);
  orRefuse(assertSigninConfig);
  warnSsoSecretsConfig();
  orRefuse(assertTaxProviderConfig);
  const app = orRefuse(() => workspaceApp(names));
  const server = serve({ fetch: app.fetch, port, serverOptions: API_SERVER_OPTIONS }) as Server;
  console.log(`workspace API listening on ${port}`);
  stopOnSignals(server, afterAnswerDone);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3005));
}
