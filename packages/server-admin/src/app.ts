// createAdminApp(deps): the staff API, one Hono app mounted at /api of the admin host. Order:
//   1 request id and error mapping    2 health (the database role is safe)
//   3 the staff session and the permission gate (gate.ts)    4 the oRPC router (procedures/)
// Sign-in itself (S069) supplies `getStaffSession`; until then nobody has a session and every
// procedure answers 401.
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { Hono } from 'hono';
import {
  type AdminEnv,
  adminErrorResponse,
  adminInternalError,
  gateStage,
  type RolePermissionReader,
  RPC_PREFIX,
  type StaffSessionReader,
  seededRolePermissions,
} from './gate.ts';
import type { AdminContext } from './procedures/base.ts';
import { procedures } from './procedures/index.ts';

export interface AdminDeps {
  /** The staff session of a request; default: none, so every procedure answers 401. */
  getStaffSession?: StaffSessionReader;
  /** The permissions of a role; default: the seeded roles of `@erp/api-contract-admin`. */
  rolePermissions?: RolePermissionReader;
  /** The handlers of the oRPC router; default: `procedures`. */
  router?: Router<never, AdminContext>;
  /** Called for an error no handler answered; default: the console. */
  reportError?: (error: unknown, info: { requestId: string }) => void;
}

export const HEALTH_TTL_MS = 60_000;
const REQUEST_ID = /^[\w.-]{8,64}$/;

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
    ((error: unknown, info: { requestId: string }) => console.error(info.requestId, error));

  // 1. request id and error mapping.
  app.use('/api/*', async (c, next) => {
    const given = c.req.header('x-request-id');
    const requestId = given && REQUEST_ID.test(given) ? given : newId();
    c.set('requestId', requestId);
    await next();
    c.res.headers.set('x-request-id', requestId);
  });
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    try {
      report(error, { requestId });
    } catch {}
    return adminInternalError(requestId);
  });
  app.notFound((c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));

  // 2. health: the admin role must not see across tenants (assertSafeDbRole), cached for 60 s.
  let cached: { key: string; at: number; outcome: Outcome } | undefined;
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
    return c.json(cached.outcome, cached.outcome.ok ? 200 : 503);
  });

  // 3 and 4. the gate, then the oRPC router.
  const handler = new RPCHandler(deps.router ?? procedures);
  app.all(
    `${RPC_PREFIX}/*`,
    gateStage({
      getStaffSession: deps.getStaffSession ?? (() => null),
      rolePermissions: deps.rolePermissions ?? seededRolePermissions,
    }),
    async (c) => {
      const context: AdminContext = {
        requestId: c.get('requestId'),
        staff: c.get('staff'),
        permissions: c.get('permissions'),
      };
      const { matched, response } = await handler.handle(c.req.raw, {
        prefix: RPC_PREFIX,
        context,
      });
      if (!matched) return adminErrorResponse('NOT_FOUND', c.get('requestId'));
      return response;
    },
  );
  app.all('/api/*', (c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));
  return app;
}
