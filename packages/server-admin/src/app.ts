// createAdminApp(deps): the staff API, one Hono app mounted at /api of the admin host. Order:
//   1 request id and error mapping    2 health (the database role is safe)
//   3 staff sign-in at /api/auth (auth/, allow-listed routes only)
//   4 the staff session (getStaffSession) and the permission gate (gate.ts)
//   5 the oRPC router (procedures/), with the staff audit of every procedure that changes
//     something (audit.ts)
import { assertSafeDbRole, pingDb, UnsafeDbRoleError } from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubSecrets } from '@erp/server/adapters';
import type { Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { changesSomething, type StaffAuditWriter, staffAudit, staffAuditScope } from './audit.ts';
import {
  getStaffSession,
  STAFF_AUTH_BASE_PATH,
  type StaffAuth,
  staffAuthRouter,
} from './auth/index.ts';
import {
  type AdminEnv,
  adminErrorResponse,
  adminInternalError,
  gateStage,
  procedurePath,
  type RolePermissionReader,
  RPC_PREFIX,
  type StaffSessionReader,
} from './gate.ts';
import type { AdminContext } from './procedures/base.ts';
import { exportResponse } from './procedures/export.ts';
import { procedures } from './procedures/index.ts';
import { tableRolePermissions } from './staff-roles.ts';

export interface AdminDeps {
  /** The staff session of a request; default: `getStaffSession` of the staff instance. */
  getStaffSession?: StaffSessionReader;
  /** The staff sign-in instance behind /api/auth and the default session; default: the shared one. */
  staffAuth?: StaffAuth;
  /** Writes an audit row; default: `staffAudit` (platform.staff_audit). */
  audit?: StaffAuditWriter;
  /**
   * The permissions of a role; default: `tableRolePermissions()`, the rows of `staff.roles` (one
   * reader per app, the cache behind it is per process).
   */
  rolePermissions?: RolePermissionReader;
  /** The handlers of the oRPC router; default: `procedures`. */
  router?: Router<never, AdminContext>;
  /** Asks the database on every health call (`select 1`); default: `pingDb('admin')`. */
  ping?: () => Promise<void>;
  /** Called for an error no handler answered; default: the console. */
  reportError?: (error: unknown, info: { requestId: string }) => void;
}

export const HEALTH_TTL_MS = 60_000;

/**
 * The input of an oRPC request (`{ json: input }`), read from a copy of its body, for the audit
 * row. The router also takes that object as the field `data` of a `multipart/form-data` body, so
 * it is read from there too: a change sent that way must not leave a row without target and input.
 */
async function inputOf(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  try {
    const copy = request.clone();
    if (copy.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const data = (await copy.formData()).get('data');
      if (typeof data !== 'string') return undefined;
      return (JSON.parse(data) as { json?: unknown } | null)?.json;
    }
    const body = (await copy.json()) as { json?: unknown } | null;
    return body?.json;
  } catch {
    return undefined;
  }
}
const REQUEST_ID = /^[\w.-]{8,64}$/;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Headers every answer of the API carries unless a handler set them (F-07). */
const SECURITY_HEADERS: readonly (readonly [string, string])[] = [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'no-referrer'],
];

/** Whether the `origin` of a request names another hostname than the request itself (F-08). */
function foreignOrigin(origin: string, requestUrl: string): boolean {
  try {
    return new URL(origin).hostname.toLowerCase() !== new URL(requestUrl).hostname.toLowerCase();
  } catch {
    return true;
  }
}

/** `413`: the body is larger than the API reads (F-09), in the shape of the other answers. */
function tooLarge(requestId: string): Response {
  const body = {
    json: { defined: false, code: 'PAYLOAD_TOO_LARGE', status: 413, message: 'Request too large' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 413,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });
}

type Outcome = { ok: true } | { ok: false; reason: string };

/** The environment the admin role connects with: a change of it is a new check. */
const connectionKey = (): string =>
  Object.entries(process.env)
    .filter(([name]) => /^ADMIN_.*DATABASE_URL/.test(name))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

export function createAdminApp(deps: AdminDeps = {}): Hono<AdminEnv> {
  const app = new Hono<AdminEnv>();
  const report =
    deps.reportError ??
    ((error: unknown, info: { requestId: string }) =>
      console.error(
        info.requestId,
        scrubSecrets(String((error as Error | undefined)?.stack ?? error)),
      ));

  // 1. request id and error mapping.
  app.use('/api/*', async (c, next) => {
    const given = c.req.header('x-request-id');
    const requestId = given && REQUEST_ID.test(given) ? given : newId();
    c.set('requestId', requestId);
    await next();
    c.res.headers.set('x-request-id', requestId);
    for (const [name, value] of SECURITY_HEADERS) {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    }
  });
  // State-changing calls started from another hostname are refused before anything runs (F-08);
  // a request without `origin` passes. Ports are ignored.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    if (
      origin !== undefined &&
      !SAFE_METHODS.has(c.req.method) &&
      foreignOrigin(origin, c.req.url)
    ) {
      return adminErrorResponse('FORBIDDEN', c.get('requestId'));
    }
    return next();
  });
  // No body of more than 2 MB is read (F-09).
  app.use(
    '/api/*',
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => tooLarge(c.get('requestId')) }),
  );
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    try {
      report(error, { requestId });
    } catch {}
    return adminInternalError(requestId);
  });
  app.notFound((c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));

  // 2. health: the admin role must not see across tenants (assertSafeDbRole), cached for 60 s;
  // the database is asked (`select 1`) on every call, and calls that overlap share one ping.
  const ping = deps.ping ?? (() => pingDb('admin'));
  let cached: { key: string; at: number; outcome: Outcome } | undefined;
  let inFlight: Promise<void> | undefined;
  const sharedPing = (): Promise<void> => {
    if (!inFlight) {
      const p = Promise.resolve()
        .then(ping)
        .finally(() => {
          if (inFlight === p) inFlight = undefined;
        });
      inFlight = p;
    }
    return inFlight;
  };
  app.get('/api/health', async (c) => {
    const key = connectionKey();
    if (!cached || cached.key !== key || Date.now() - cached.at >= HEALTH_TTL_MS) {
      try {
        await assertSafeDbRole('admin');
        cached = { key, at: Date.now(), outcome: { ok: true } };
      } catch (error) {
        if (!(error instanceof UnsafeDbRoleError)) {
          // The database cannot be reached: not cached, so the next call asks again.
          return c.json({ ok: false, reason: 'database-unavailable' }, 503);
        }
        cached = { key, at: Date.now(), outcome: { ok: false, reason: error.reason } };
      }
    }
    // An unsafe role answers its own reason; no ping is made.
    if (!cached.outcome.ok) return c.json(cached.outcome, 503);
    try {
      await sharedPing();
    } catch {
      return c.json({ ok: false, reason: 'database-unavailable' }, 503);
    }
    return c.json(cached.outcome, 200);
  });

  // 3. staff sign-in: only the allow-listed routes reach the library, the rest answer 404.
  const signIn = staffAuthRouter(deps.staffAuth);
  app.all(`${STAFF_AUTH_BASE_PATH}/*`, (c) => signIn.fetch(c.req.raw));

  // 4 and 5. the gate, then the oRPC router with the staff audit.
  const handler = new RPCHandler(deps.router ?? procedures);
  const readSession: StaffSessionReader =
    deps.getStaffSession ?? ((request) => getStaffSession(request, deps.staffAuth));
  const write = deps.audit ?? staffAudit;
  app.all(
    `${RPC_PREFIX}/*`,
    gateStage({
      getStaffSession: readSession,
      rolePermissions: deps.rolePermissions ?? tableRolePermissions(),
    }),
    async (c) => {
      const requestId = c.get('requestId');
      const staff = c.get('staff');
      const procedure = procedurePath(c.req.raw).replaceAll('/', '.');
      const input = changesSomething(procedure) ? await inputOf(c.req.raw) : undefined;
      const audit = staffAuditScope({ staffId: staff.staffId, procedure, input, requestId }, write);
      const context: AdminContext = {
        requestId,
        staff,
        permissions: c.get('permissions'),
        audit,
      };
      // The archive of `tenants.export` is a stream, which the oRPC answer cannot carry.
      if (procedure === 'tenants.export' && !deps.router) {
        return exportResponse(input, context, (code) => adminErrorResponse(code, requestId));
      }
      const { matched, response } = await handler.handle(c.req.raw, {
        prefix: RPC_PREFIX,
        context,
      });
      if (!matched) return adminErrorResponse('NOT_FOUND', requestId);
      // A change is audited once it succeeded: the handler's row, when it recorded one in its own
      // transaction and that committed, is kept (same id); otherwise the row is written here.
      if (audit.audited && response.ok) await audit.record();
      return response;
    },
  );
  app.all('/api/*', (c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));
  return app;
}
