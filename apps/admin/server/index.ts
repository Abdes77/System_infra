import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, setDbRole, tellUnsafeOps, UnsafeDbRoleError } from '@erp/db';
import {
  API_SERVER_OPTIONS,
  adminKeysProblem,
  adminSecretProblem,
  createAdminApp,
  HEALTH_TTL_MS,
  lookAtDatabases,
  UNSAFE_TTL_MS,
} from '@erp/server-admin';
import { serve } from '@hono/node-server';

// The staff API at /api (`GET /api/health` included), staff sign-in at /api/auth, and the staff
// session of `getStaffSession` (R21).
export const app = createAdminApp();

/**
 * Refuses to run without its own signing secret (ADMIN_AUTH_SECRET unset or equal to AUTH_SECRET)
 * or with a database role that could see across tenants or still holds a right in a database whose
 * rights `erp_ops` holds (tenancy.md §4.3).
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
  // One line when this host's `erp_ops` is not safe; it refuses nothing. Never awaited.
  void tellUnsafeOps();
}

/** How long a call waits for the check again after one that could not run. */
const AFTER_FAILURE_MS = 1_000;

/**
 * The check of the database role for a process that never starts by `start()`: why no call may be
 * answered, or null. "Safe" is kept for at most `HEALTH_TTL_MS` from the start of its check, a refusal
 * for `UNSAFE_TTL_MS`; the next call after that waits for a new one, and calls at the same time share
 * it. A check that could not run refuses nothing and is made again by the next call, which waits for it
 * a moment only: a database that does not answer would hold up every call of the staff API.
 */
function roleGate(): () => Promise<string | null> {
  let known: { at: number; reason: string | null } | undefined;
  let running: Promise<string | null> | undefined;
  let failed = false;
  const check = async (): Promise<string | null> => {
    const at = Date.now();
    let reason: string | null = null;
    try {
      await assertSafeDbRole('admin');
      failed = false;
    } catch (error) {
      failed = !(error instanceof UnsafeDbRoleError);
      if (error instanceof UnsafeDbRoleError) {
        reason = error.reason;
        console.error(`admin API refuses to serve: unsafe database role (${reason})`);
      }
    }
    known = failed ? undefined : { at, reason };
    return reason;
  };
  return async () => {
    const age = known ? Date.now() - known.at : 0;
    // A clock that was set back counts as expired.
    if (known && age >= 0 && age < (known.reason ? UNSAFE_TTL_MS : HEALTH_TTL_MS)) {
      return known.reason;
    }
    running ??= check().finally(() => {
      running = undefined;
    });
    if (!failed) return running;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moment = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), AFTER_FAILURE_MS);
    });
    try {
      return await Promise.race([running, moment]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The path as the router reads it: neither decoded nor made shorter. */
const pathOf = (url: string): string => /^[a-z]+:\/\/[^/?#]*([^?#]*)/i.exec(url)?.[1] ?? '';
/**
 * The cron route, which its secret opens and whose work on a tenant database has a role of its own
 * (the reach), and the health route, which makes the same check itself and answers its reason.
 */
const NOT_GATED = new Set(['/api/internal/cron', '/api/health']);

/**
 * What the hosted function serves (`server/hosted.ts`). `start()` never runs there, so its refusals
 * are made at each call, with 503 and the reason (never a value), and nothing of the staff API runs:
 * - while TENANT_SECRETS_KEYS is set on the staff project. The staff side must not be able to open a
 *   tenant's secret box (design part 8, 2.14);
 * - while the database role is not safe (`roleGate`), for every call but the cron route's.
 */
export function createHostedFetch(): typeof app.fetch {
  const roleProblem = roleGate();
  return async (request, ...rest) => {
    const keysProblem = adminKeysProblem();
    if (keysProblem) {
      console.error(`admin API refuses to serve: ${keysProblem}`);
      return Response.json({ ok: false, reason: keysProblem }, { status: 503 });
    }
    if (!NOT_GATED.has(pathOf(request.url))) {
      const reason = await roleProblem();
      if (reason !== null) return Response.json({ ok: false, reason }, { status: 503 });
    }
    return app.fetch(request, ...rest);
  };
}
export const hostedFetch = createHostedFetch();

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(Number(process.env.PORT ?? 3101));
}
