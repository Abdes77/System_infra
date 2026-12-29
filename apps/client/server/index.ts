import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import {
  brandingOf,
  createApp,
  designChoiceOf,
  platformDesignPack,
  type RouteModule,
  routes,
} from '@erp/server';
import { assertEgressConfig, assertTaxProviderConfig } from '@erp/server/adapters';
import { API_SERVER_OPTIONS } from '@erp/server/api-server';
import { afterAnswerDone, assertSigninConfig } from '@erp/server/auth';
import { setTemplateSetup } from '@erp/server/intake/template-setup';
import { stopOnSignals } from '@erp/server/shutdown';
import { warnSsoSecretsConfig } from '@erp/server/sso/secrets';
import { serve } from '@hono/node-server';
import crmSetup from '../../../templates/crm/intake/setup.json' with { type: 'json' };
import crmTemplate from '../../../templates/crm/template.json' with { type: 'json' };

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

// Which fields of a template hold the stage and the tags: `packages/server` reads no template itself.
setTemplateSetup({ [crmTemplate.id]: crmSetup });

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
  warnSsoSecretsConfig();
  try {
    assertTaxProviderConfig();
  } catch (error) {
    console.error(
      `client API refuses to start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const server = serve({
    fetch: app.fetch,
    port,
    serverOptions: API_SERVER_OPTIONS,
  }) as Server;
  console.log(`client API listening on ${port}`);
  stopOnSignals(server, afterAnswerDone);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3001));
}
