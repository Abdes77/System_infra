// The permission gate of the staff API (docs/ARCHITECTURE.md sections 10 and 13): every request to
// `/api/rpc/*` is looked up in the staff contract and refused unless the staff session holds the
// permission the procedure's `meta` names. No session (or one without the second factor) is `401`,
// a role without the permission `403`, a path outside the contract `404`.
import {
  ADMIN_ERRORS,
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '@erp/api-contract-admin';
import type { MiddlewareHandler } from 'hono';

/** The signed-in staff member of a request. Sign-in (S069) supplies the real one. */
export interface StaffSession {
  staffId: string;
  roleKey: string;
  /** The authenticator-app code was given in this session (R21). */
  secondFactor: true;
  /** When the session was signed in; without it no step that needs a fresh sign-in is done. */
  signedInAt?: Date;
}

/** Reads the staff session of a request; none (`null`) when nobody is signed in. */
export type StaffSessionReader = (
  request: Request,
) => StaffSession | null | Promise<StaffSession | null>;

/** The permissions a role holds; an unknown role holds none. */
export type RolePermissionReader = (
  roleKey: string,
) => readonly string[] | Promise<readonly string[]>;

export interface AdminEnv {
  Variables: {
    requestId: string;
    staff: StaffSession;
    permissions: readonly string[];
  };
}

export type AdminErrorCode = keyof typeof ADMIN_ERRORS;

/** The answer for an error code of the staff contract, in the shape of the oRPC protocol. */
export function adminErrorResponse(code: AdminErrorCode, requestId?: string): Response {
  const { status, message } = ADMIN_ERRORS[code];
  const body = { json: { defined: true, code, status, message, data: undefined }, meta: [] };
  const headers = new Headers({ 'content-type': 'application/json' });
  if (requestId) headers.set('x-request-id', requestId);
  return new Response(JSON.stringify(body), { status, headers });
}

export function adminInternalError(requestId: string): Response {
  const body = {
    json: { defined: false, code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'Internal error' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 500,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });
}

/**
 * The roles of `@erp/api-contract-admin` as first inserted, for tests that want them without the
 * database. The app reads `staff.roles` instead (`tableRolePermissions` in `staff-roles.ts`).
 */
export const seededRolePermissions: RolePermissionReader = (roleKey) =>
  Object.hasOwn(STAFF_ROLES, roleKey) ? STAFF_ROLES[roleKey as keyof typeof STAFF_ROLES] : [];

/** The meta of every procedure of the staff contract by its path (`tenants/list`). */
const METAS: ReadonlyMap<string, AdminMeta> = new Map(
  contractToJson(adminContract).procedures.map((p) => [
    p.path.replaceAll('.', '/'),
    p.meta as unknown as AdminMeta,
  ]),
);

export const RPC_PREFIX = '/api/rpc';

/** The procedure path of a request: `/api/rpc/tenants/list` is `tenants/list`. */
export function procedurePath(request: Request): string {
  const { pathname } = new URL(request.url);
  return pathname.slice(RPC_PREFIX.length).replace(/^\/+|\/+$/g, '');
}

/**
 * Refuses the request with `403` unless the staff session of the context holds `permission`.
 * Runs after the session stage has set `staff` and `permissions`.
 */
export function requirePermission(permission: string): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    if (!c.get('staff')) return adminErrorResponse('UNAUTHENTICATED', c.get('requestId'));
    if (!c.get('permissions')?.includes(permission)) {
      return adminErrorResponse('FORBIDDEN', c.get('requestId'));
    }
    await next();
  };
}

export interface GateDeps {
  getStaffSession: StaffSessionReader;
  rolePermissions: RolePermissionReader;
}

/** The gate of `/api/rpc/*`: path, session, then the permission the procedure's meta names. */
export function gateStage(deps: GateDeps): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    const meta = METAS.get(procedurePath(c.req.raw));
    const requestId = c.get('requestId');
    if (!meta) return adminErrorResponse('NOT_FOUND', requestId);
    const session = await deps.getStaffSession(c.req.raw);
    if (session?.secondFactor !== true) {
      return adminErrorResponse('UNAUTHENTICATED', requestId);
    }
    c.set('staff', session);
    c.set('permissions', await deps.rolePermissions(session.roleKey));
    return requirePermission(meta.permission)(c, next);
  };
}
