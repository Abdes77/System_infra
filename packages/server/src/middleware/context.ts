// The shapes the request path builds (docs/ARCHITECTURE.md section 4): what the middleware keeps
// on the Hono context, and the context every procedure handler receives, with the access parts
// (`config`, `schema`, `policy`, `store`) that `../context.ts` adds for a member of a tenant.
import type { ProcedureScope } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import type { Actor, BillingState, Branding, TenantDb, TenantRuntime, WorkspaceEnd } from '@erp/db';
import { GRANT_KEYS, type Grants } from '@erp/permissions';
import type { AccessPolicy, RecordStore, RecordStoreDeps, SchemaView } from '@erp/records';
import type { ApiPrincipal } from '../api-keys/credentials.ts';
import type { AuthSession, ClientAuth } from '../auth/index.ts';
import type { FrontDoorOutcome } from '../limits/front-door.ts';
import type { RateStore } from '../limits/rate.ts';
import type { UsageCounters } from '../usage.ts';

export interface TenantInfo {
  id: string;
  name: string;
  /** The first label of the host: the workspace's name in its address. */
  subdomain: string;
  /** The hostname the request came on. */
  host: string;
  databaseId: string;
  region: string;
  branding: Branding;
}

export interface UserInfo {
  id: string;
  email: string;
  name: string;
}

/** The dependencies of the request's record store but its database handle. */
export type StoreDeps = Omit<RecordStoreDeps, 'db'>;

/** What the host stage found: a tenant, or `app.<domain>` (no tenant). */
export interface HostInfo {
  hostname: string;
  scope: 'tenant' | 'app';
  tenant: TenantInfo | null;
  /**
   * Whether the request came on the staff workspace's host (`createApp`'s option `workspace`,
   * design part 19, 2.36); false on every host of an app without the option.
   */
  workspace: boolean;
}

/**
 * The state of a tenant the request path reads (item 6): `tenant_runtime` and the billing state
 * of `billing_state` (docs/design/part-06.md 2.13 and 4.3), under one 30 s cache. `features` and
 * `limits` already hold what the state does to them (a trial's offer, a read-only policy's
 * features); `status` is `closed` once the billing state is. `billing.stage`, `restrictedAt` and
 * `shutAt` keep the meaning of `billing_stage` (docs/design/part-01.md 2.5). `locked` is the
 * frozen column of `tenant_runtime`; the API enforces `billing.stage`, never `locked`.
 */
export type TenantState = TenantRuntime & {
  billing: BillingState;
  /** The features of the plan and the overrides alone, before the billing state (T05S14a F1). */
  held?: readonly string[];
  /**
   * What `workspace_end` says of a workspace that is cancelled or shut; null for any other, and for a
   * reader that does not ask (the portal). It decides nothing here: `billing.stage` does.
   */
  end?: WorkspaceEnd | null;
};

/** The base context of a handler: `{ tenant, user, actor, features, limits, db }` and the rest. */
export interface RequestContext {
  requestId: string;
  /** The scope of the procedure being called. */
  scope: ProcedureScope;
  host: string;
  tenant: TenantInfo | null;
  user: UserInfo | null;
  /**
   * The verified credential of a public API request, whose role the access parts are of
   * (`api-keys/access.ts`, `withKeyAccess`); null for everyone else. A context has a `user` or an
   * `apiKey`, never both.
   */
  apiKey: ApiPrincipal | null;
  actor: Actor;
  /** The request's headers (cookie, host): the sign-in library's server API acts as this session. */
  headers: Headers;
  /** The sign-in instance of this app; undefined means the shared one. */
  auth: ClientAuth | undefined;
  /** The feature keys that are on for the tenant; empty without a tenant. */
  features: readonly string[];
  limits: Readonly<Record<string, number>>;
  db: TenantDb | null;
  session: ContextSession | null;
  runtime: TenantState | null;
  /** What the signed-in member sees (configuration.md §5); null outside a tenant procedure. */
  config: ResolvedConfig | null;
  /** A preview only: what `config.resolved` answers (configuration.md §8.3); for nothing else. */
  drawn?: ResolvedConfig | undefined;
  /** Every record type and field, as the record store takes them. */
  schema: SchemaView | null;
  /** What the member may do, by record type. */
  policy: AccessPolicy | null;
  /** The record store bound to the schema, the policy and the actor. */
  store: RecordStore | null;
  /**
   * Exactly the dependencies `store` was built with but its `db` (`accessFor`); absent outside a
   * tenant procedure. A read on another handle of the tenant (the CSV export on the reporting
   * copy) builds its store from them, never from a policy of its own.
   */
  storeDeps?: StoreDeps | undefined;
  /** The configuration version the access was resolved from; 0 for a tenant without one. */
  configVersion: number;
  /**
   * The user's own grants in the **published** configuration, never a preview's or a draft's
   * (design part 4, 2.8): every grant check reads this and nothing else. All `false` until
   * `withAccess` sets it, and for a tenant without a configuration; a staff context: all `true`.
   */
  grants: Grants;
  /**
   * A hash of the attributes the member's policy was built with (design part 12, 2.8), `''` when
   * none were read (no member, or no live role with a role variable); `me.get` gives it to
   * `permissionsVersion`.
   */
  attributesHash: string;
  /**
   * A text for the kinds of record the member's policy is narrowed to, because the tenant's offer
   * names them (`kindsKeyOf`, ../limits/offer-kinds.ts); absent: all. `me.get` hands it on.
   */
  kindsKey?: string | undefined;
  /** The usage counters of the request; a handler adds its metrics (`ai_requests`). */
  usage?: UsageCounters | undefined;
  /** The request buckets that count this request (`limits.status` reads them); default the process's. */
  rateStore?: RateStore | undefined;
  /**
   * Only for a procedure with `meta.access: 'lazy'`, which gets no access before its handler
   * (`config`, `schema`, `policy`, `store` are null and `grants` all `false`): the context with
   * the access, built by the same `withAccess` with the same request and caches as for any other
   * procedure, once per request (a second call returns the same promise). Absent otherwise.
   */
  buildAccess?: (() => Promise<RequestContext>) | undefined;
  /**
   * True only when the assistant runs the procedure (`runAction`): the answer goes to a model, so
   * the handlers of `knowledge.*` give what `assistantReader` may have and no more, and
   * `invoicing.documents.post` refuses a call that does not name the total.
   */
  toModel?: boolean | undefined;
  /**
   * Only for a call of `records.create` that its door let pass at a used-up limit of records because
   * the command of this id was carried out before. The door read the id before the input was parsed,
   * so the handler refuses a call whose own `commandId` is another (`procedures/records.ts`).
   */
  repeats?: string | undefined;
  /**
   * Set when the assistant runs the procedure, for a handler whose answer holds records without
   * their type (`recordView`): it tells their type and ids here, those of every row, also of none.
   */
  tellRecords?: ((typeId: string, ids: readonly string[]) => void) | undefined;
  /**
   * The context with the member's access read again, for a handler that writes for so long that a
   * configuration may be published meanwhile (`records.importCsv`). Absent with `access: 'lazy'`,
   * for an API key and in a context built without a request.
   */
  freshAccess?: (() => Promise<RequestContext>) | undefined;
  /**
   * The tenant's state as the app's reader has it now, for a handler that works for so long that
   * the tenant may lose a feature meanwhile (a turn of the assistant): `runtime`, `features` and
   * `limits` stay those of the start of the request. `fresh` passes by the reader's cache. Null for
   * an unknown tenant; absent in a context built without a request of `/api/rpc`.
   */
  runtimeNow?: ((o?: { fresh?: boolean }) => Promise<TenantState | null>) | undefined;
}

/**
 * The sign-in values of a session (design part 5, 4.2): what `getSession` adds since T05S04, and
 * its token (T05S06, kept by a policy change of the caller's own).
 */
type SigninValues = 'methods' | 'authenticatedAt' | 'remember' | 'pending' | 'token';

/**
 * The session of a request: what `getSession` returned. A context staff code builds for a tenant
 * (no sign-in behind it) may leave the sign-in values out; code that reads them treats an absent
 * value as "no sign-in" (for example not fresh).
 */
export type ContextSession = Omit<AuthSession, SigninValues> &
  Partial<Pick<AuthSession, SigninValues>>;

/** The context of a procedure of scope `tenant`: a tenant, a member and a database. */
export type TenantContext = RequestContext & {
  tenant: TenantInfo;
  user: UserInfo;
  db: TenantDb;
  session: ContextSession;
  runtime: TenantState;
  config: ResolvedConfig;
  schema: SchemaView;
  policy: AccessPolicy;
  store: RecordStore;
};

/**
 * What a public procedure needs, whoever calls: a tenant and an access. `user`, `session` and
 * `config` may be null: a call with an API key has none.
 */
export type AccessContext = RequestContext &
  Pick<TenantContext, 'tenant' | 'db' | 'runtime' | 'schema' | 'policy' | 'store'>;

/** Grants with every key `false`: the context before `withAccess`, and nobody's. */
export function noGrants(): Grants {
  return Object.fromEntries(GRANT_KEYS.map((key) => [key, false])) as Grants;
}

/** `baseContext`'s answer: the caller states the `apiKey` itself (null until one is verified). */
export type BaseContext = Omit<RequestContext, 'apiKey'>;

/**
 * The context of a request before anybody is known: no user, session or tenant state, no access
 * (`config`, `schema`, `policy` and `store` null) and no grant. The request path adds each part
 * once it has checked it.
 */
export function baseContext(
  request: Pick<
    RequestContext,
    'requestId' | 'scope' | 'host' | 'tenant' | 'headers' | 'auth' | 'usage' | 'rateStore'
  >,
): BaseContext {
  const { requestId, scope, host, tenant, headers, auth, usage, rateStore } = request;
  return {
    requestId,
    scope,
    host,
    tenant,
    user: null,
    actor: { userId: null, staffId: null, requestId },
    headers,
    auth,
    features: [],
    limits: {},
    db: null,
    session: null,
    runtime: null,
    config: null,
    schema: null,
    policy: null,
    store: null,
    configVersion: 0,
    attributesHash: '',
    grants: noGrants(),
    usage,
    rateStore,
  };
}

/** Narrows the context of a `tenant` procedure; the request path guarantees the parts. */
export function tenantContext(ctx: RequestContext): TenantContext {
  if (
    !ctx.tenant ||
    !ctx.user ||
    !ctx.db ||
    !ctx.session ||
    !ctx.runtime ||
    !ctx.config ||
    !ctx.schema ||
    !ctx.policy ||
    !ctx.store
  ) {
    throw new Error('a tenant procedure was called without a tenant, member, session or access');
  }
  return ctx as TenantContext;
}

/**
 * Narrows the context of a public procedure (`publicApi: true`), which a member and an API key
 * may both call. Every other handler uses `tenantContext`, which throws for a key.
 */
export function accessContext(ctx: RequestContext): AccessContext {
  if (!ctx.tenant || !ctx.db || !ctx.runtime || !ctx.schema || !ctx.policy || !ctx.store) {
    throw new Error('a public procedure was called without a tenant or access');
  }
  return ctx as AccessContext;
}

/** The variables of the Hono context. */
export interface AppEnv {
  Variables: {
    requestId: string;
    host: HostInfo;
    /** What the front door decided (`limits/front-door.ts`); set on `/api/rpc/*` and `/api/v1/*` of a tenant. */
    frontDoor?: FrontDoorOutcome;
  };
}

/** The tenant of a request on a tenant host (also for a `public` procedure, which has no user). */
export function tenantOf(ctx: RequestContext): TenantInfo {
  if (!ctx.tenant) throw new Error('a tenant procedure was called on a host without a tenant');
  return ctx.tenant;
}
