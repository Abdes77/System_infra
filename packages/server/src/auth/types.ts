// The types of the client sign-in instance (docs/contracts/tenancy.md §6 and §7).
import type { BillingDeps } from '../billing/types.ts';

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
  /**
   * Delivers an invitation in the request; default: nothing in the request, the job
   * `auth.invitation.email` mails it from the event `invitation.create`.
   */
  sendInvitation?(message: {
    email: string;
    invitationId: string;
    tenantId: string;
    inviterUserId: string;
  }): Promise<void>;
  /** The member limit of a tenant; default: its seat limit (subscription quantity, plan cap). */
  seatLimit?(tenantId: string): Promise<number>;
  /** The Stripe client, webhook secret and paid hook of the billing plugin; default: billing's. */
  billing?: BillingDeps;
  /**
   * The staff workspace's address this instance serves (design part 19, 2.36), as `createApp`'s
   * option `workspace` names it. With it the instance gives a hostname a tenant only when it is
   * `host` (the tenant of `tenantHost`), and shows, accepts invitations in and is signed in to by
   * sessions issued on `host` only. Unset: every hostname of the product, as before.
   */
  workspace?: AuthWorkspace;
}

/** The workspace host an instance serves and the tenant host it stands for. */
export interface AuthWorkspace {
  host: string;
  tenantHost: string;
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
  /** The normalised hostname the session was issued on (`auth.session.host`); null without one. */
  host: string | null;
}
