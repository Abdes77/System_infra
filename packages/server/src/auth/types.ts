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
   * The features that are on for a tenant (the keys of its plan and overrides); default: the
   * tenant's runtime features as the rest of the server reads them (`tenant_runtime`).
   */
  tenantFeatures?(tenantId: string): Promise<readonly string[]>;
  /**
   * The sign-in methods this instance counts as built; default `BUILT_METHODS`
   * (./signin-methods.ts). The router and the instance's providers pass it to
   * `deployedMethods(env, built)`, so a test builds a method as built here, never by changing
   * `BUILT_METHODS`.
   */
  builtMethods?: readonly string[];
}

export interface AuthRouter {
  fetch(request: Request): Response | Promise<Response>;
}

/** What `getSession` returns: the session row with the tenant it was issued for. */
export interface AuthSession {
  sessionId: string;
  /**
   * The session's token (server side only, never sent in an answer): what
   * `signin_sessions_apply_policy` keeps when the caller's own policy change applies (design 4.6).
   */
  token: string;
  userId: string;
  email: string;
  /** Null for a session issued on `app.<domain>`. */
  tenantId: string | null;
  expiresAt: Date;
  supportStaffId: string | null;
  /**
   * How the person proved who they are (design 4.2): `email-code`, `password`, `passkey`,
   * `google`, `microsoft`, plus `totp` or `backup-code`; `support` for a support session.
   * `['email-code']` for a row from before the release.
   */
  methods: string[];
  /** When they did (the row's `created_at` for a row from before the release). */
  authenticatedAt: Date;
  /** The "Stay signed in" choice that selected the idle limit (true for an old row). */
  remember: boolean;
  /** `second-factor` for an enrolment-only session (rule R-B), else null. */
  pending: 'second-factor' | null;
}
