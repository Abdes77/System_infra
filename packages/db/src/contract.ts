// Types and error classes of docs/contracts/tenancy.md. The document is the specification; this
// file is its TypeScript form. Implementing steps may add members, never rename or remove one.

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
export type Row = Record<string, unknown>;

/**
 * The four database roles: `erp_client`, `erp_admin`, `erp_migrator` and `erp_dispatch`
 * (tenancy.md §1). `dispatch` reaches only schemas `jobs` and `pgboss` of a tenant database
 * (§1.8): no tenant data, no platform database.
 */
export type DbRole = 'client' | 'admin' | 'migrator' | 'dispatch';

/** Runs one SQL statement. A failed statement rejects with an Error whose `code` is the SQLSTATE. */
export interface SqlRunner {
  query<R extends Row = Row>(text: string, params?: readonly unknown[]): Promise<R[]>;
}

// ---------- tenant context (tenancy.md §4) ----------

/**
 * Where a tenant's records live (design part-02 2.15): `legacy` the old table, `copying` the old
 * table while the online step copies it (changed ids are noted), `split` the new table.
 */
export type RecordStorage = 'legacy' | 'copying' | 'split';
/** The storage state a tenant transaction read in its prologue (§4.1). */
export interface TenantStorage {
  readonly records: RecordStorage;
}

export interface TenantReadTx extends SqlRunner {
  readonly tenantId: string;
  /** The tenant's storage state, read once at the start of the transaction. */
  readonly storage: TenantStorage;
}
export interface TenantWriteTx extends SqlRunner {
  readonly tenantId: string;
  /** The tenant's storage state, read after the shared lock of a write (§4.1). */
  readonly storage: TenantStorage;
}
export interface TenantDb {
  readonly tenantId: string;
  /** One read-only transaction with `app.tenant_id` set for its duration. */
  read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T>;
}

export interface Branding {
  logoFileId?: string;
  colors?: Record<string, string>;
}
export type TenantStatus = 'active' | 'closed';
export interface TenantRef {
  tenantId: string;
  status: TenantStatus;
  databaseId: string;
  region: string;
  name: string;
  branding: Branding;
}
export interface ResolveTenantOptions {
  /** A tenant subdomain from query `__tenant` or header `x-tenant`; ignored in production. */
  previewTenant?: string;
}
/** The reserved subdomains (§3); the list and its look-alike rule live in reserved-subdomains.ts. */
export { RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';

// ---------- platform functions (tenancy.md §3) ----------

export interface TenantRuntime {
  status: TenantStatus;
  databaseId: string;
  planKey: string;
  /** Keys that are on, sorted. */
  features: string[];
  limits: Record<string, number>;
  pastDueSince: Date | null;
  graceUntil: Date | null;
  billingUserId: string | null;
  locked: boolean;
}
/**
 * The non-payment stage of a tenant (`platform_api.billing_stage`, docs/design/part-01.md 2.5):
 * `ok` while nothing is overdue, `past_due` before `restrictedAt`, `restricted` (read-only) before
 * `shutAt`, then `shut`.
 */
export const BILLING_STAGES = ['ok', 'past_due', 'restricted', 'shut'] as const;
export type BillingStageName = (typeof BILLING_STAGES)[number];
export interface BillingStage {
  stage: BillingStageName;
  /** When the workspace becomes read-only; null while nothing is overdue. */
  restrictedAt: Date | null;
  /** When the workspace shuts; null while nothing is overdue. */
  shutAt: Date | null;
}
export interface TemplateVersion {
  templateId: string;
  key: string;
  version: number;
  doc: Json;
  publishedAt: Date;
}
export type SignupStatus = 'started' | 'paid' | 'provisioned';
export interface SignupInput {
  id: string;
  email: string;
  /** Null only for `signup_create_staff`. */
  userId: string | null;
  companyName: string;
  subdomain: string;
  planKey: string;
  seats: number;
}
export interface Signup extends SignupInput {
  status: SignupStatus;
  tenantId: string | null;
  createdAt: Date;
}
export interface HandoffTicket {
  id: string;
  /** Shown once; only its SHA-256 is stored. */
  token: string;
  expiresAt: Date;
}
export interface Handoff {
  id: string;
  kind: 'self' | 'support';
  userId: string;
  tenantId: string;
  staffId: string | null;
}
/** The staff member of a `support` hand-off; `staffName` is null for one made without a name. */
export interface HandoffStaff {
  staffId: string;
  staffName: string | null;
}
export interface UsageItem {
  tenantId: string;
  /** `YYYY-MM-DD` (UTC). */
  day: string;
  metric: string;
  value: number;
  /** True replaces the counter (daily gauges); otherwise the value is added. */
  set?: boolean;
}
export type FunnelEvent = 'signup_started' | 'payment_completed' | 'workspace_first_opened';

/** One method per function of schema `platform_api`, under the SQL name. */
export interface PlatformApi {
  resolve_host(host: string): Promise<TenantRef | null>;
  tenant_runtime(tenantId: string): Promise<TenantRuntime | null>;
  /** The tenant's non-payment stage and its two dates; `TENANT_NOT_FOUND` for an unknown tenant. */
  billing_stage(tenantId: string): Promise<BillingStage>;
  template_version(templateId: string, version: number): Promise<TemplateVersion | null>;
  latest_template(key: string): Promise<TemplateVersion | null>;
  signup_create(input: SignupInput): Promise<Signup>;
  /** `erp_admin` only. */
  signup_create_staff(input: SignupInput): Promise<Signup>;
  signup_get(id: string): Promise<Signup | null>;
  signup_mark_paid(id: string): Promise<Signup>;
  provision_tenant(
    signupId: string,
    tenantId: string,
    ownerUserId: string,
    hostname: string,
  ): Promise<string>;
  billing_set_past_due(tenantId: string, since: Date | null): Promise<void>;
  /** Records a payment event id: true the first time, false when it was recorded before. */
  billing_event_once(eventId: string): Promise<boolean>;
  handoff_create(userId: string, tenantId: string): Promise<HandoffTicket>;
  handoff_redeem(tokenHash: string): Promise<Handoff | null>;
  /** The staff member of a `support` hand-off; null for a `self` one or an unknown id. */
  handoff_staff(handoffId: string): Promise<HandoffStaff | null>;
  branding_set(tenantId: string, branding: Branding): Promise<void>;
  usage_add(batch: UsageItem[]): Promise<void>;
  funnel_track(
    signupId: string | null,
    tenantId: string | null,
    event: FunnelEvent,
  ): Promise<boolean>;
  sweep_tenants(after: string | null, limit: number): Promise<string[]>;
  job_cursor_get(name: string): Promise<string | null>;
  job_cursor_set(name: string, cursor: string): Promise<void>;
  /**
   * Adds a pending custom domain to the tenant and returns it. `INVALID_HOSTNAME`,
   * `RESERVED_HOSTNAME` (the app domain or a name under it), `HOSTNAME_TAKEN` (any tenant has
   * it), `TOO_MANY_DOMAINS`, `TENANT_NOT_FOUND`.
   */
  domain_request(tenantId: string, hostname: string): Promise<CustomDomain>;
  /**
   * Activates the tenant's pending custom domain (the caller has verified its DNS), or with
   * `remove` deletes it; another tenant's hostname changes nothing. Returns the tenant's custom
   * domains afterwards, so a null hostname lists them.
   */
  domain_activate(
    tenantId: string,
    hostname: string | null,
    remove?: boolean,
  ): Promise<CustomDomain[]>;
  /**
   * Records the outcome of one check of the tenant's custom domain (docs/design/part-01.md 2.7):
   * `checkedAt` now; `ok` clears `failingSince`, a failure sets it when it is null. Returns
   * `failingSince` afterwards. `DOMAIN_NOT_FOUND` when the tenant has no such custom domain.
   */
  domain_check_record(tenantId: string, hostname: string, ok: boolean): Promise<Date | null>;
  /**
   * Deletes the tenant's custom domain and every session of that tenant created on that
   * hostname; returns the number of sessions ended. `DOMAIN_NOT_FOUND` when the tenant has no
   * such custom domain (nothing is deleted then).
   */
  domain_deactivate(tenantId: string, hostname: string): Promise<number>;
  /**
   * The tenant's custom domains that are pending, or active and checked 60 minutes ago or more
   * (or never), or failing for 48 hours or more; oldest first.
   */
  domain_due(tenantId: string): Promise<DueDomain[]>;
  /** Every custom domain of the tenant with its clocks; oldest first. */
  domain_list(tenantId: string): Promise<ListedDomain[]>;
  /**
   * Stores reference rates of `provider` (`platform.fx_rates`) and returns how many rows it
   * inserted; a stored day and currency is never changed. `INVALID_BATCH` refuses the whole batch
   * (docs/design/part-14.md 3.1): nothing is written.
   */
  fx_rates_put(provider: 'ecb', batch: FxRateItem[]): Promise<number>;
  /**
   * The reference rates of the latest stored day not after `day` (`YYYY-MM-DD`), one row per
   * currency; none when nothing is stored on or before it. `UNKNOWN_PROVIDER`.
   */
  fx_rates_on(provider: 'ecb', day: string): Promise<FxRateRow[]>;
  /**
   * Adds a pending sending domain to an active tenant (`platform.email_domains`) and returns it.
   * `INVALID_DOMAIN` (not a lower-case DNS name), `DOMAIN_TAKEN` (a tenant, this one included,
   * holds it), `TOO_MANY_DOMAINS` (5 per tenant), `TENANT_NOT_FOUND`. The platform's own domains
   * are the caller's to refuse.
   */
  email_domain_add(tenantId: string, domain: string, provider: string): Promise<EmailDomain>;
  /**
   * Sets the members of `patch` on the tenant's own domain and returns it; another tenant's or
   * an unknown domain: null, nothing changes.
   */
  email_domain_set(
    tenantId: string,
    domain: string,
    patch: EmailDomainPatch,
  ): Promise<EmailDomain | null>;
  /** Deletes the tenant's own domain: true when it was there. */
  email_domain_remove(tenantId: string, domain: string): Promise<boolean>;
  /** The tenant's sending domains, by name. */
  email_domains_of(tenantId: string): Promise<EmailDomain[]>;
  /** The tenant's sending domains whose next check is due (`nextCheckAt` not in the future). */
  email_domains_due(tenantId: string): Promise<EmailDomain[]>;
  /**
   * Notes the provider's id of a message the tenant sent (a repeated provider id is ignored),
   * then deletes at most 100 notes of any tenant older than 30 days.
   */
  email_send_note(tenantId: string, messageId: string, providerId: string): Promise<void>;
  /** The tenant and message of a provider's message id; null for an unknown id. */
  email_send_find(providerId: string): Promise<EmailSend | null>;
  /** The tenant's name, subdomain, mail pause and last resume. `TENANT_NOT_FOUND`. */
  email_tenant_info(tenantId: string): Promise<EmailTenantInfo>;
  /**
   * Pauses the tenant's external mail unless it is paused already (the first pause stays).
   * True only when this call paused it, so the caller alerts once.
   */
  email_tenant_pause(tenantId: string, reason: EmailPauseReason): Promise<boolean>;
  /**
   * Claims a provider's account id (`kind`, `externalId`) for the tenant's inbox channel. Held
   * already by the same tenant and channel: nothing changes. `ROUTE_TAKEN` when another tenant,
   * or another channel of this one, holds it; `TENANT_NOT_FOUND` for an unknown or closed tenant.
   */
  inbox_route_claim(
    tenantId: string,
    kind: string,
    externalId: string,
    channelId: string,
  ): Promise<void>;
  /** Releases the tenant's own route: true when it was there; another tenant's stays. */
  inbox_route_release(tenantId: string, kind: string, externalId: string): Promise<boolean>;
  /** The tenant and channel holding an account id; null for an unknown one. */
  inbox_route_find(kind: string, externalId: string): Promise<InboxRouteTarget | null>;
  /** The tenant's routes, by kind and account id (the reconcile job). */
  inbox_routes_of(tenantId: string): Promise<InboxRoute[]>;
  /** Every tenant database of the registry that is not `retired`, by id (part 30, 3.1). */
  databases_list(): Promise<DatabaseEntry[]>;
  /**
   * The sealed connection URL of the calling login role for one database (the `client` row for
   * erp_client, `admin` for erp_admin); null when that role has none there.
   */
  database_endpoint(databaseId: string): Promise<string | null>;
}

/** What a registry database holds: tenants of many (`shared`), one, or a restored copy. */
export type DatabaseKind = 'shared' | 'dedicated' | 'restore';
/** Where a registry database runs; `local` is the stand-in. */
export type DatabaseHost = 'neon' | 'postgres' | 'local';
/** The life of a registry database (`draining`: serves its tenants, takes no new one). */
export type DatabaseState = 'preparing' | 'active' | 'draining' | 'disabled' | 'retired';
/** A row of `platform.databases` as `databases_list` answers it: nothing of its credentials. */
export interface DatabaseEntry {
  id: string;
  kind: DatabaseKind;
  host: DatabaseHost;
  region: string;
  state: DatabaseState;
  acceptsNew: boolean;
  touchedAt: Date | null;
}

/** What `inbox_route_find` answers: the tenant and channel of an account id, nothing else. */
export interface InboxRouteTarget {
  tenantId: string;
  channelId: string;
}
/** A route of one tenant (`platform.inbox_routes`), as `inbox_routes_of` answers it. */
export interface InboxRoute {
  kind: string;
  externalId: string;
  channelId: string;
  createdAt: Date;
}

/** A sending domain of a tenant (`platform.email_domains`). */
export interface EmailDomain {
  domain: string;
  tenantId: string;
  status: 'pending' | 'verified' | 'failed';
  /** The email provider that registered it (`resend`, say). */
  provider: string;
  /** The provider's id of the domain. */
  providerId: string | null;
  /** The DNS records the provider asks for, as it gave them. */
  records: Json[];
  dmarc: 'missing' | 'none' | 'quarantine' | 'reject' | 'invalid' | null;
  createdAt: Date;
  verifiedAt: Date | null;
  checkedAt: Date | null;
  nextCheckAt: Date;
  failedSince: Date | null;
}
/** What `email_domain_set` may change; an absent member stays as it is. */
export type EmailDomainPatch = Partial<
  Pick<
    EmailDomain,
    | 'status'
    | 'providerId'
    | 'records'
    | 'dmarc'
    | 'verifiedAt'
    | 'checkedAt'
    | 'nextCheckAt'
    | 'failedSince'
  >
>;
/** A row of `platform.email_sends`, as `email_send_find` answers it. */
export interface EmailSend {
  tenantId: string;
  messageId: string;
}
export type EmailPauseReason = 'bounce_rate' | 'complaint_rate' | 'staff';
/** The row of `email_tenant_info`. */
export interface EmailTenantInfo {
  name: string;
  subdomain: string;
  pausedAt: Date | null;
  pausedReason: EmailPauseReason | null;
  /** When staff last resumed the tenant's external mail; null when never. */
  resumedAt: Date | null;
}

/** One reference rate to store: 1 base currency = `rate` `currency` on `day`. */
export interface FxRateItem {
  /** `YYYY-MM-DD`. */
  day: string;
  /** ISO 4217 code, three capital letters. */
  currency: string;
  /** A decimal string (`1.0876`); never a JavaScript number. */
  rate: string;
}

/** One stored reference rate. */
export interface FxRateRow {
  /** `YYYY-MM-DD`. */
  day: string;
  base: string;
  currency: string;
  /** A decimal string without trailing zeros (`1.0876`, `150`). */
  rate: string;
}

/** A custom domain of a tenant (`platform.tenant_domains`, kind `custom`). */
export interface CustomDomain {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: Date | null;
}

/** A custom domain as the rules of `domainAction` read it (`platform_api.domain_due`). */
export interface DueDomain {
  hostname: string;
  status: 'pending' | 'active';
  requestedAt: Date;
  checkedAt: Date | null;
  failingSince: Date | null;
}

/** A custom domain with its clocks (`platform_api.domain_list`). */
export interface ListedDomain extends DueDomain {
  verifiedAt: Date | null;
}

export type PlatformErrorCode =
  | 'INVALID_SUBDOMAIN'
  | 'RESERVED_SUBDOMAIN'
  | 'SUBDOMAIN_TAKEN'
  | 'UNKNOWN_PLAN'
  | 'INVALID_SEATS'
  | 'SIGNUP_NOT_FOUND'
  | 'SIGNUP_NOT_PAID'
  | 'INVALID_HOSTNAME'
  | 'TENANT_NOT_FOUND'
  | 'INVALID_BRANDING'
  | 'INVALID_BATCH'
  | 'UNKNOWN_EVENT'
  | 'INVALID_LIMIT'
  | 'RESERVED_HOSTNAME'
  | 'HOSTNAME_TAKEN'
  | 'TOO_MANY_DOMAINS'
  | 'INVALID_DOMAIN'
  | 'DOMAIN_TAKEN'
  | 'DOMAIN_NOT_FOUND'
  | 'UNKNOWN_PROVIDER'
  | 'ROUTE_TAKEN'
  | 'NO_DATABASE'
  | 'DATABASE_IN_USE'
  | 'DATABASE_NOT_ACTIVE';

// ---------- write path (tenancy.md §5) ----------

export interface Actor {
  userId: string | null;
  staffId: string | null;
  requestId: string;
}
export interface OutboxEvent {
  topic: string;
  payload: Json;
  /** When the event is due; now when absent. Also the `run_at` of its pointer (§5.2). */
  availableAt?: Date;
}
/** A pointer in `jobs.due` for an existing outbox row of the transaction's tenant (§5.1). */
export interface DuePointer {
  outboxId: string;
  topic: string;
  /** Now when absent. */
  runAt?: Date;
}
export interface Change<T> {
  actor: Actor;
  /** For example 'record.update', 'config.publish'. */
  action: string;
  object: { kind: string; id: string };
  /** Throws ForbiddenError. */
  authorize(tx: TenantWriteTx): Promise<void>;
  /** Throws ValidationError. */
  validate(tx: TenantWriteTx): Promise<void>;
  apply(tx: TenantWriteTx): Promise<T>;
  /** Stored in `audit_log.detail`. */
  audit(result: T): Json;
  /** At least one. */
  events(result: T): OutboxEvent[];
}
export type PreCommitCheck = (change: Change<unknown>, tx: TenantWriteTx) => Promise<void>;

/** A row of `tenant.audit_log`, in column order. */
export interface AuditRow {
  tenant_id: string;
  id: string;
  at: Date;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  action: string;
  object_kind: string;
  object_id: string;
  detail: Json;
  request_id: string;
}
/** A row of `tenant.outbox`, in column order. */
export interface OutboxRow {
  tenant_id: string;
  id: string;
  topic: string;
  payload: Json;
  created_at: Date;
  available_at: Date;
  attempts: number;
  processed_at: Date | null;
}

export interface OutboxDelivery {
  /** The outbox row id: the handler's idempotency key. */
  id: string;
  tenantId: string;
  topic: string;
  payload: Json;
  attempts: number;
}
export type OutboxHandler = (event: OutboxDelivery) => Promise<void>;
export interface ProcessOutboxOptions {
  /** Keyed by topic; a key ending in `.*` takes every topic with that prefix. */
  handlers: Record<string, OutboxHandler>;
  /** Rows claimed per tenant and call; default 50. */
  batchSize?: number;
  /** Only this tenant; otherwise every active tenant from `sweep_tenants`. */
  tenantId?: string;
}
export interface ProcessOutboxResult {
  processed: number;
  failed: number;
}

// ---------- online steps (tenancy.md §8) ----------

export interface OnlineStepContext {
  /** What the step saved last, or null on its first run. */
  state: Json | null;
  saveState(state: Json): Promise<void>;
  /** The platform functions as the migrator role (for example the template versions of a tenant's configuration). */
  platform: PlatformApi;
  /**
   * The database settings of the run's target. A step file is loaded through `tsImport`, which
   * gives it its own copy of `packages/db`; a step that writes through `commitChange` opens its
   * tenant handle in that copy with `tenantDbFor(tenantId, 'migrator', ctx.env)`.
   */
  env: Record<string, string | undefined>;
  /**
   * Runs `fn` once per active tenant, in id order, resuming after the last finished one; with
   * `{ all: true }` once per tenant of `platform.tenants` whatever its status.
   */
  forEachTenant(
    fn: (db: TenantDb, tenantId: string) => Promise<void>,
    options?: ForEachTenantOptions,
  ): Promise<void>;
}
export interface ForEachTenantOptions {
  /** Every tenant of `platform.tenants`, closed ones too, instead of the active ones (T02BS07). */
  all?: boolean;
}
export interface OnlineStep {
  id: string;
  run(ctx: OnlineStepContext): Promise<void>;
}

// ---------- errors ----------

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
  constructor(message = 'forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}
export interface ValidationIssue {
  path: string;
  code: string;
  message?: string;
}
export class ValidationError extends Error {
  readonly code = 'VALIDATION';
  readonly issues: ValidationIssue[];
  constructor(issues: ValidationIssue[] = [], message = 'validation failed') {
    super(message);
    this.name = 'ValidationError';
    this.issues = issues;
  }
}
/** A `Change` that breaks its own contract, for example one that returns no event. */
export class InvalidChangeError extends Error {
  readonly code = 'INVALID_CHANGE';
  constructor(message = 'invalid change') {
    super(message);
    this.name = 'InvalidChangeError';
  }
}
/**
 * A tenant transaction ran past its limit (§4.1; 5 s in an API process, 30 s in a worker): its
 * running statement was cancelled, its later statements are refused and it was rolled back.
 */
export class TransactionTimeoutError extends Error {
  readonly code = 'TRANSACTION_TIMEOUT';
  constructor(readonly limitMs: number) {
    super(`the tenant transaction ran past its limit of ${limitMs} ms and was rolled back`);
    this.name = 'TransactionTimeoutError';
  }
}
export class TenantNotFoundError extends Error {
  readonly code = 'TENANT_NOT_FOUND';
  constructor(readonly tenantId: string) {
    super(`tenant ${tenantId} not found`);
    this.name = 'TenantNotFoundError';
  }
}
export class PlatformApiError extends Error {
  constructor(readonly code: PlatformErrorCode) {
    super(code);
    this.name = 'PlatformApiError';
  }
}
export type UnsafeDbRoleReason =
  | 'superuser'
  | 'bypassrls'
  | 'owns-tenant-table'
  | 'platform-privilege';
export class UnsafeDbRoleError extends Error {
  readonly code = 'UNSAFE_DB_ROLE';
  constructor(readonly reason: UnsafeDbRoleReason) {
    super(`unsafe database role: ${reason}`);
    this.name = 'UnsafeDbRoleError';
  }
}
/**
 * A sealed credential does not open (docs/design/part-30.md 2.2): one message for every cause
 * (wrong additional data, a changed byte, an unknown or removed key, a malformed text), and never
 * any part of the text, the sealed value or a key.
 */
export class SealError extends Error {
  readonly code = 'SEAL_FAILED';
  constructor() {
    super('the sealed value cannot be opened');
    this.name = 'SealError';
  }
}

/**
 * A tenant database id that neither the environment of the role names nor the registry holds a
 * credential of the role for (docs/design/part-30.md 2.2). The message names the id only: never a
 * URL, a password or a sealed value.
 */
export class UnknownDatabaseError extends Error {
  readonly code = 'UNKNOWN_DATABASE';
  constructor(readonly databaseId: string) {
    super(`unknown tenant database "${databaseId}"`);
    this.name = 'UnknownDatabaseError';
  }
}

/**
 * `pnpm db:migrate` found a database that is not the one the run names (docs/design/part-30.md
 * 2.5): two database ids name one URL, or the own id a database holds (`hosting.settings`) is not
 * the id the run gives it. The message names host and database name only: never the user, the
 * password or the whole URL.
 */
export class DatabaseIdentityError extends Error {
  readonly code = 'DATABASE_IDENTITY';
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseIdentityError';
  }
}

/**
 * The database a tenant transaction was routed to refuses the tenant: it left for `movedTo`
 * (`hosting.tenants` state `moved`; docs/design/part-30.md 2.4). Raised before the caller's
 * function ran; `getTenantDb` looks the tenant up once more and runs the transaction there when
 * the platform's route changed. Names ids only.
 */
export class TenantMovedError extends Error {
  readonly code = 'TENANT_MOVED';
  constructor(
    readonly tenantId: string,
    /** The database that refused the tenant. */
    readonly databaseId: string,
    /** The id of the database the tenant moved to. */
    readonly movedTo: string,
  ) {
    super(`tenant ${tenantId} moved from database "${databaseId}" to "${movedTo}"`);
    this.name = 'TenantMovedError';
  }
}
/** A write of a tenant whose database is read-only for a move (state `read_only`); never retried. */
export class TenantMovingError extends Error {
  readonly code = 'TENANT_MOVING';
  constructor(
    readonly tenantId: string,
    readonly databaseId: string,
  ) {
    super(`tenant ${tenantId} is being moved: database "${databaseId}" refuses its writes`);
    this.name = 'TenantMovingError';
  }
}
/**
 * The database does not serve the tenant (state `incoming` or `restored`); raised before the
 * caller's function ran and retried once, like `TenantMovedError`.
 */
export class TenantNotHostedError extends Error {
  readonly code = 'TENANT_NOT_HOSTED';
  constructor(
    readonly tenantId: string,
    readonly databaseId: string,
  ) {
    super(`database "${databaseId}" does not serve tenant ${tenantId}`);
    this.name = 'TenantNotHostedError';
  }
}
/**
 * The database a transaction was routed to by id `routedId` holds another own id, `ownId`
 * (`hosting.settings`): a wrong URL in the registry or the environment. Raised before any row of
 * the tenant is read; never retried. Names the two ids only.
 */
export class DatabaseMismatchError extends Error {
  readonly code = 'DATABASE_MISMATCH';
  constructor(
    readonly routedId: string,
    readonly ownId: string,
  ) {
    super(`the database routed as "${routedId}" is database "${ownId}"`);
    this.name = 'DatabaseMismatchError';
  }
}

// ---------- test helpers of @erp/db/testing (tenancy.md §9) ----------

/** `platform`, the default tenant database (`tenant`), or a further one (`tenant:<id>`). */
export type DbTarget = 'platform' | 'tenant' | `tenant:${string}`;
export interface TenantDatabase {
  /** `platform.databases.id`, `main` for the default. */
  id: string;
  target: DbTarget;
  /** What `current_database()` answers there. */
  name: string;
}
export interface TestTenantOptions {
  /** A `TenantDatabase.id`; default `main`. */
  database?: string;
  subdomain?: string;
  planKey?: string;
  status?: TenantStatus;
}
export interface TestTenant {
  tenantId: string;
  subdomain: string;
  /** `<subdomain>.<TENANT_DOMAIN or APP_DOMAIN>`, registered as an active `tenant_domains` row. */
  host: string;
  databaseId: string;
  target: DbTarget;
}
