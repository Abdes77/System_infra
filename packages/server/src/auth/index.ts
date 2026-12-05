// The client sign-in instance, contained (docs/contracts/tenancy.md §6 and §7). Stubs: every
// function throws until S038 replaces it. Keep the names and signatures.

export { AUTH_ALLOWED, AUTH_BASE_PATH, AUTH_BLOCKED, type AuthRoute } from './allow-list.ts';

/** One endpoint of the library: callable from server code; `path` is absent when it has no route. */
export interface AuthEndpoint {
  // biome-ignore lint/suspicious/noExplicitAny: the library's endpoints take and return their own shapes
  (input?: any): Promise<any>;
  path?: string;
  options?: { method?: string | string[] };
}

/** The library instance, as far as the product and the frozen tests rely on it. */
export interface ClientAuth {
  /** Answers a request below AUTH_BASE_PATH. Only `authRouter` may call it for outside requests. */
  handler(request: Request): Promise<Response>;
  /** Every endpoint the instance registers, by function name. */
  api: Record<string, AuthEndpoint>;
}

export interface AuthDeps {
  /** Delivers a sign-in code; default: the sign-in email through `sendEmail`. */
  sendCode?(message: { email: string; code: string; tenantId: string | null }): Promise<void>;
  /** Delivers an invitation; default: the invitation email through `sendEmail`. */
  sendInvitation?(message: {
    email: string;
    invitationId: string;
    tenantId: string;
    inviterUserId: string;
  }): Promise<void>;
  /** The member limit of a tenant; default: no limit until the seat limit is wired in. */
  seatLimit?(tenantId: string): Promise<number>;
}

export interface AuthRouter {
  fetch(request: Request): Response | Promise<Response>;
}

/** What `getSession` returns: the session row with the tenant it was issued for. */
export interface AuthSession {
  sessionId: string;
  userId: string;
  email: string;
  /** Null for a session issued on `app.<domain>`. */
  tenantId: string | null;
  expiresAt: Date;
  supportStaffId: string | null;
}

function notBuilt(name: string): never {
  throw new Error(`${name} is not built yet (step S038)`);
}

/** Builds the client instance. Without arguments the other functions share one instance. */
export function createAuth(_deps?: AuthDeps): ClientAuth {
  return notBuilt('createAuth');
}

/** The router mounted at /api/auth: allow-listed routes reach the library, the rest get 404. */
export function authRouter(_auth?: ClientAuth): AuthRouter {
  return notBuilt('authRouter');
}

/** The session of a request's cookie, or null. */
export function getSession(_request: Request, _auth?: ClientAuth): Promise<AuthSession | null> {
  return notBuilt('getSession');
}

/** The only way an organization is created: id = tenant id, with its first member. */
export function provisionOrganization(
  _tenantId: string,
  _name: string,
  _ownerUserId: string,
  _auth?: ClientAuth,
): Promise<void> {
  return notBuilt('provisionOrganization');
}
