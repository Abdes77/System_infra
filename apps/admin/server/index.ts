import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, setDbRole, UnsafeDbRoleError } from '@erp/db';
import {
  API_SERVER_OPTIONS,
  adminKeysProblem,
  adminSecretProblem,
  createAdminApp,
  lookAtDatabases,
} from '@erp/server-admin';
import { serve } from '@hono/node-server';

// The staff API at /api (`GET /api/health` included), staff sign-in at /api/auth, and the staff
// session of `getStaffSession` (R21).
export const app = createAdminApp();

/**
 * Refuses to run without its own signing secret (ADMIN_AUTH_SECRET unset or equal to AUTH_SECRET)
 * or with a database role that could see across tenants (tenancy.md §4.3).
 */
export async function start(port: number): Promise<void> {
  // Calls that name no role (`provision` of a new tenant) connect as the admin role.
  setDbRole('admin');
  const secretProblem = adminSecretProblem();
  if (secretProblem) {
    console.error(`admin API refuses to start: ${secretProblem}`);
    process.exit(1);
  }
  const keysProblem = adminKeysProblem();
  if (keysProblem) {
    console.error(`admin API refuses to start: ${keysProblem}`);
    process.exit(1);
  }
  try {
    await assertSafeDbRole('admin');
  } catch (error) {
    const reason = error instanceof UnsafeDbRoleError ? error.reason : String(error);
    console.error(`admin API refuses to start: unsafe database role (${reason})`);
    process.exit(1);
  }
  serve({ fetch: app.fetch, port, serverOptions: API_SERVER_OPTIONS });
  console.log(`admin API listening on ${port}`);
  // One log line per tenant database: as which role this host reaches it, and why. Never awaited.
  void lookAtDatabases();
}

/**
 * What the hosted function serves (`server/hosted.ts`). `start()` never runs there, so its refusal
 * of the tenant secrets key is made at each call: while TENANT_SECRETS_KEYS is set on the staff
 * project every call answers 503 with the reason (never the value) and nothing of the staff API
 * runs. The staff side must not be able to open a tenant's secret box (design part 8, 2.14).
 */
export const hostedFetch: typeof app.fetch = (request, ...rest) => {
  const keysProblem = adminKeysProblem();
  if (keysProblem) {
    console.error(`admin API refuses to serve: ${keysProblem}`);
    return Response.json({ ok: false, reason: keysProblem }, { status: 503 });
  }
  return app.fetch(request, ...rest);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3101));
}
