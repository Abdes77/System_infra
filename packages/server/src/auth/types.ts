// The types of the client sign-in instance (docs/contracts/tenancy.md §6 and §7).
import type { SqlRunner } from '@erp/db';
import type { BillingDeps } from '../billing/types.ts';
import type { SecurityNoticeKind } from '../emails/security-notice.tsx';

/** The security notices a person is emailed about their own sign-in (design 4.3). */
export type SecurityNotice = SecurityNoticeKind;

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
  /**
   * Delivers an emailed code; default: through `sendEmail`, the sign-in code email, or for `kind`
   * `password` (the code that sets a password, design 2.12) the password code email.
   */
  sendCode?(message: {
    email: string;
    code: string;
    tenantId: string | null;
    kind?: 'sign-in' | 'password';
  }): Promise<void>;
  /**
   * Delivers a security notice to the person (design 4.3: password set, ...); default: the
   * security notice email through `sendEmail`, counted for the host's tenant.
   */
  sendNotice?(message: {
    email: string;
    notice: SecurityNotice;
    tenantId: string | null;
  }): Promise<void>;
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
  /**
   * The member limit of a tenant, infinity for none; default: the number of users in force
   * (`seatsInForce` of ../billing), which `members.invite` asks too. `on`: the open transaction to read
   * it in, given by whoever holds the lock of the tenant's seats (./seats.ts).
   */
  seatLimit?(tenantId: string, on?: SqlRunner): Promise<number>;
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
  /** The normalised hostname the session was issued on (`auth.session.host`); null without one. */
  host: string | null;
  /** The sign-in of its browser it belongs to (platform migration 1291); null: none is known. */
  browserId?: string | null;
}
