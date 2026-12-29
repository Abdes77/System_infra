// The effective sign-in policy of docs/design/part-05.md sections 2.5 and 2.8: one pure function
// says, for a host, which methods are accepted, whether a second factor is required and what the
// session limits are. `policyOf` and `ssoActive` read its inputs; nothing else in this file touches
// a database. A saved row holds whatever the tenant's feature keys say: the keys open what a tenant
// without a row gets, and the editor (J-3). What the row asks for and the deployment cannot give stays
// asked for; nothing takes its place, and the way out is `signin.policyLoosen`. Company sign-on
// (`sso`, docs/design/part-12.md 2.20) is accepted while an active connection exists and the tenant
// holds `signin.sso` or its row relies on it (`reliesOnSso`): the connection's status is its switch.
// The row may also require it of the people of the tenant's verified domains (`ssoRequired`, all but
// the break-glass member): `mustUseSso` says of whom, and it holds only while `sso` is accepted.
import { SIGNIN_FIRST_FACTORS, SIGNIN_SECOND_FACTORS } from '@erp/api-contract';
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { ttlCache } from '../middleware/cache.ts';
import { activeConnections, SSO_METHOD } from '../sso/connections.ts';
import { verifiedDomains } from '../sso/domains.ts';
import { FEATURE_SSO } from '../sso/features.ts';
import { deployedMethods } from './signin-methods.ts';
import type { AuthDeps } from './types.ts';

const HOUR = 3600;
const DAY = 86400;

/** The feature keys of design 2.4. */
export const FEATURE_SIGNIN_METHODS = 'signin.methods';
export const FEATURE_SIGNIN_POLICY = 'signin.policy';

export interface SigninPolicy {
  /**
   * The accepted first factors. Empty where a saved row accepts only methods this deployment has not
   * switched on: nobody can sign in there until the row is loosened or the method is back.
   */
  methods: string[];
  secondFactor: 'optional' | 'required';
  /** Seconds an unused session lasts. */
  idleSeconds: number;
  /** Seconds it lasts when the person chose "Stay signed in"; null: the box is not offered. */
  rememberIdleSeconds: number | null;
  /** Seconds from the sign-in after which the session ends whatever its use. */
  absoluteSeconds: number;
  /**
   * The people of `ssoDomains` sign in through the company only. False wherever `sso` is not
   * accepted, whatever the row says: a connection switched off locks nobody out.
   */
  ssoRequired: boolean;
  /** The one member `ssoRequired` does not bind. */
  breakGlassUserId: string | null;
  /** The tenant's verified domains, lower case; read (and not empty) only with `ssoRequired`. */
  ssoDomains: string[];
}

/** Nobody is required to use company sign-on. */
const NO_SSO_REQUIRED = { ssoRequired: false, breakGlassUserId: null };

/**
 * What a tenant with a key and no row gets, and the platform address when not dormant (decision
 * 014). Without `sso`, which `effectivePolicy` adds for a tenant with an active connection.
 */
export const DEFAULT_POLICY: SigninPolicy = {
  methods: SIGNIN_FIRST_FACTORS.filter((m) => m !== SSO_METHOD),
  secondFactor: 'optional',
  idleSeconds: 12 * HOUR,
  rememberIdleSeconds: 30 * DAY,
  absoluteSeconds: 90 * DAY,
  ...NO_SSO_REQUIRED,
  ssoDomains: [],
};

/** A tenant with neither key, and the dormant platform address: every session "stays signed in". */
export const LEGACY_POLICY: SigninPolicy = {
  methods: ['email-code'],
  secondFactor: 'optional',
  idleSeconds: 30 * DAY,
  rememberIdleSeconds: null,
  absoluteSeconds: 90 * DAY,
  ...NO_SSO_REQUIRED,
  ssoDomains: [],
};

/** The row of `tenant.signin_policy` as far as the policy reads it. */
export type SigninPolicyRow = {
  methods: readonly string[];
  second_factor: string;
  idle_minutes: number;
  remember_idle_days: number | null;
  absolute_hours: number;
  sso_required?: boolean;
  break_glass_user_id?: string | null;
  version?: number;
};

const FIRST_FACTORS: readonly string[] = SIGNIN_FIRST_FACTORS;
const SECOND_FACTORS: readonly string[] = SIGNIN_SECOND_FACTORS;

/** The first factors among the deployed methods; `sso` is never a deployed one. */
const deployedFirstFactors = (deployed: readonly string[]): string[] =>
  deployed.filter((m) => m !== SSO_METHOD && FIRST_FACTORS.includes(m));

/** What `effectivePolicy` is told besides the row, the features and the deployed methods. */
export interface PolicyFacts {
  /** The tenant has an active single sign-on connection (`ssoActive`). */
  ssoActive: boolean;
  /** The tenant's verified domains; only asked for where the row requires company sign-on. */
  ssoDomains?: readonly string[];
}

const unique = (list: readonly string[]): string[] => [...new Set(list)];

/**
 * Whether a saved row lets some people in through company sign-on only: it requires it, or names no
 * other method. The connection then serves without `signin.sso` too, or the rule would shut them out.
 */
export const reliesOnSso = (
  row: Pick<SigninPolicyRow, 'methods' | 'sso_required'> | null,
): boolean =>
  row !== null &&
  (row.sso_required === true ||
    (row.methods.length > 0 && row.methods.every((m) => m === SSO_METHOD)));

/**
 * The policy of a host. `row` is the tenant's `signin_policy` row or null; `features` the
 * tenant's features, or null for the platform address; `deployed` the result of
 * `deployedMethods()` (empty: the deployment is dormant).
 *
 * Tenant with a row: the row, whatever the keys. Its methods are cut down to `email-code` and the
 * deployed first factors; none left stays none, except that a row naming only `sso` without an
 * active connection accepts `email-code` (a connection switched off locks nobody out). `required`
 * stays `required`, also where no second factor is deployed.
 * Tenant without a row: with neither key, legacy; otherwise the default, its methods cut down to
 * `email-code` plus, only with `signin.methods`, the deployed first factors.
 * Platform address: dormant is legacy; otherwise `email-code` plus the deployed first factors with
 * the default limits.
 *
 * `sso`: accepted with an active connection (`facts.ssoActive`) by a tenant that holds `signin.sso`,
 * whatever the row says and also with neither key (the legacy limits), or whose row relies on it;
 * otherwise never, also when the row names it. Never on the platform address. `ssoRequired` is the
 * row's while `sso` is accepted, else false.
 */
export function effectivePolicy(
  row: SigninPolicyRow | null,
  features: readonly string[] | null,
  deployed: readonly string[],
  facts: PolicyFacts = { ssoActive: false },
): SigninPolicy {
  if (features === null) {
    if (deployed.length === 0) return { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods] };
    return {
      ...DEFAULT_POLICY,
      methods: unique(['email-code', ...deployedFirstFactors(deployed)]),
      secondFactor: 'optional',
    };
  }
  const keyed = features.includes(FEATURE_SSO);
  const sso = facts.ssoActive && (keyed || reliesOnSso(row)) ? [SSO_METHOD] : [];
  if (row === null) {
    if (![FEATURE_SIGNIN_METHODS, FEATURE_SIGNIN_POLICY].some((key) => features.includes(key))) {
      return { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods, ...sso] };
    }
    const allowed = acceptableFirstFactors(features, deployed);
    const methods = DEFAULT_POLICY.methods.filter((m) => allowed.includes(m));
    return { ...DEFAULT_POLICY, methods: [...methods, ...sso] };
  }
  const usable = ['email-code', ...deployedFirstFactors(deployed)];
  const methods = unique([...row.methods.filter((m) => usable.includes(m)), ...sso]);
  if (
    methods.length === 0 &&
    row.methods.length > 0 &&
    row.methods.every((m) => m === SSO_METHOD)
  ) {
    methods.push('email-code');
  }
  const required = row.sso_required === true && sso.length > 0;
  return {
    methods,
    secondFactor: row.second_factor === 'required' ? 'required' : 'optional',
    idleSeconds: row.idle_minutes * 60,
    rememberIdleSeconds: row.remember_idle_days === null ? null : row.remember_idle_days * DAY,
    absoluteSeconds: row.absolute_hours * HOUR,
    ssoRequired: required,
    breakGlassUserId: row.break_glass_user_id ?? null,
    ssoDomains: required ? [...(facts.ssoDomains ?? [])] : [],
  };
}

/**
 * The method cut of a host without a saved row (`acceptedByRow` is the other half): the first factors
 * it can accept at all. `features` null is the platform address: `email-code` plus the deployed
 * first factors. A tenant: `email-code`, plus the deployed first factors only while it holds
 * `signin.methods` (a tenant with neither key accepts the emailed code only, as `LEGACY_POLICY`),
 * plus `sso` while it holds `signin.sso`. Whether a connection is active is not asked here (no
 * statement is sent): the sessions of a connection switched off are ended by the outbox handler of
 * `sso.connection.disabled`, and a new one is refused by the effective policy.
 */
export function acceptableFirstFactors(
  features: readonly string[] | null,
  deployed: readonly string[],
): string[] {
  const open = features === null || features.includes(FEATURE_SIGNIN_METHODS);
  return unique([
    'email-code',
    ...(open ? deployedFirstFactors(deployed) : []),
    ...(features?.includes(FEATURE_SSO) ? [SSO_METHOD] : []),
  ]);
}

/**
 * Whether a session proven by `methods` survives the method cut of its host (finding T05S14a F1):
 * one of its first factors is still among `acceptableFirstFactors`. A method switched off for the
 * deployment (`SIGNIN_METHODS`), or a tenant that lost `signin.methods`, makes a session proven
 * only by that method fail here; the request path then treats it as absent. The part of the policy
 * kept in the tenant's row is `signin_sessions_apply_policy`'s (after `signin.policySet`). Pure: no
 * statement is sent.
 */
export function survivesMethodCut(
  methods: readonly string[],
  features: readonly string[] | null,
  deployed: readonly string[],
): boolean {
  const open = acceptableFirstFactors(features, deployed);
  return methods.some((m) => open.includes(m));
}

/**
 * Whether a saved row accepts one of these first factors, as far as the deployment and the row alone
 * say: its own deployed methods and the emailed code it names, and `sso` where it relies on it. For a
 * session that does not survive the cut of the tenant's keys: a saved row holds without them.
 */
export function acceptedByRow(
  methods: readonly string[],
  row: Pick<SigninPolicyRow, 'methods' | 'sso_required'>,
  deployed: readonly string[],
): boolean {
  const usable = ['email-code', ...deployedFirstFactors(deployed)];
  return methods.some((m) =>
    m === SSO_METHOD ? reliesOnSso(row) : usable.includes(m) && row.methods.includes(m),
  );
}

/** The person a session is for, as far as the policy asks. */
export interface PolicyUser {
  id: string;
  email: string | null;
}

/**
 * Whether `policy` lets this person in through company sign-on only: it requires it, their address
 * is in one of the verified domains and they are not the break-glass member. The domain is the part
 * after the last `@`, lower case, as the SQL of `signin_sessions_sso_required` reads it.
 */
export function mustUseSso(policy: SigninPolicy, user: PolicyUser): boolean {
  if (!policy.ssoRequired || user.id === policy.breakGlassUserId) return false;
  const at = user.email?.lastIndexOf('@') ?? -1;
  return at >= 0 && policy.ssoDomains.includes((user.email ?? '').slice(at + 1).toLowerCase());
}

/**
 * Whether a session with these `methods` meets `policy`: one of its first factors is accepted
 * and, when a second factor is required, it holds `passkey`, `sso`, `totp` or `backup-code`. A passkey
 * counts as both factors (user verification is required, design 2.11); so does a single sign-on (the
 * identity provider owns that step, design part 12, 2.20).
 *
 * `user` is whose session it is: a person `mustUseSso` names needs `sso` among the methods. Every
 * caller that knows the person passes them; without `user` that rule is not looked at.
 */
export function satisfies(
  policy: SigninPolicy,
  methods: readonly string[],
  user?: PolicyUser,
): boolean {
  if (user && mustUseSso(policy, user) && !methods.includes(SSO_METHOD)) return false;
  const first = methods.some((m) => FIRST_FACTORS.includes(m) && policy.methods.includes(m));
  if (!first) return false;
  if (policy.secondFactor !== 'required') return true;
  return methods.some((m) => m === 'passkey' || m === SSO_METHOD || SECOND_FACTORS.includes(m));
}

export interface SessionLimits {
  /** Whether the idle limit of "Stay signed in" applies (false where the policy does not offer it). */
  remember: boolean;
  idleSeconds: number;
  /** `authenticatedAt` plus the total limit. */
  absoluteExpiresAt: Date;
  /** `now` plus the idle limit, never later than `absoluteExpiresAt`. */
  expiresAt: Date;
}

/**
 * The limits of a session signed in at `authenticatedAt` and looked at `now`. `remember` only
 * selects between the two idle limits the policy allows; the total limit counts from the sign-in.
 */
export function limitsFor(
  policy: SigninPolicy,
  remember: boolean,
  authenticatedAt: Date,
  now: Date,
): SessionLimits {
  const stay = remember && policy.rememberIdleSeconds !== null;
  const idleSeconds = stay ? (policy.rememberIdleSeconds as number) : policy.idleSeconds;
  const absoluteExpiresAt = new Date(authenticatedAt.getTime() + policy.absoluteSeconds * 1000);
  const idleEnd = new Date(now.getTime() + idleSeconds * 1000);
  return {
    remember: stay,
    idleSeconds,
    absoluteExpiresAt,
    expiresAt: idleEnd < absoluteExpiresAt ? idleEnd : absoluteExpiresAt,
  };
}

export interface PolicyOf {
  policy: SigninPolicy;
  /** The row's `version`, 0 without a row: the session hook re-reads it (T05S04). */
  version: number;
  /** The saved row, null without one and on the platform address. */
  row: SigninPolicyRow | null;
}

/** A tenant's features as the platform's `tenant_runtime` gives them; no tenant database is opened. */
export async function runtimeFeatures(tenantId: string): Promise<readonly string[]> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime?.features ?? [];
}

/** The saved row of the tenant of `db`, read now. */
export const readSigninPolicyRow = (db: Pick<TenantDb, 'read'>): Promise<SigninPolicyRow | null> =>
  db.read(async (tx) => {
    const rows = await tx.query<SigninPolicyRow>(
      `select methods, second_factor, idle_minutes, remember_idle_days, absolute_hours,
              sso_required, break_glass_user_id::text, version
         from tenant.signin_policy where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    return rows[0] ?? null;
  });
const readRow = (tenantId: string) => readSigninPolicyRow(getTenantDb(tenantId));

/** How long a process may use a saved row it read for `savedPolicyRow`. */
export const SAVED_POLICY_TTL_MS = 30_000;
// Boxed: "no row" is an answer worth keeping.
const savedRows = ttlCache<{ row: SigninPolicyRow | null }>(SAVED_POLICY_TTL_MS);
let forgotten = 0;

/**
 * The tenant's saved row, at most 30 seconds old: for the request path, which asks once the keys
 * alone would refuse. Whatever makes a session reads it now (`policyOf`). A failed read throws.
 */
export async function savedPolicyRow(tenantId: string): Promise<SigninPolicyRow | null> {
  const cached = savedRows.get(tenantId);
  if (cached) return cached.row;
  const before = forgotten;
  const row = await readRow(tenantId);
  // A read that began before a change may hold the row from before it: not kept.
  if (forgotten === before) savedRows.set(tenantId, { row });
  return row;
}

/** To be called after a change of the tenant's row is committed. */
export function forgetSigninPolicy(tenantId: string): void {
  forgotten += 1;
  savedRows.delete(tenantId);
}

/**
 * Whether the tenant holds `signin.sso`, or has a saved row that relies on company sign-on, and has
 * an active connection: one statement, and none for any other tenant.
 */
export async function ssoActive(
  tenantId: string,
  features: readonly string[],
  row: SigninPolicyRow | null,
): Promise<boolean> {
  if (!features.includes(FEATURE_SSO) && !reliesOnSso(row)) return false;
  return (await activeConnections(getTenantDb(tenantId))).length > 0;
}

/**
 * The tenant's features as `policyOf` reads them: `deps.tenantFeatures` when given (default:
 * `tenant_runtime`). A caller that needs them too reads them here once and passes the answer to
 * `policyOf` as `deps.tenantFeatures`.
 */
export function tenantFeaturesOf(
  tenantId: string,
  deps: Pick<AuthDeps, 'tenantFeatures'> = {},
): Promise<readonly string[]> {
  return (deps.tenantFeatures ?? runtimeFeatures)(tenantId);
}

/**
 * The effective policy of a host: `null` for the platform address. The features come from
 * `deps.tenantFeatures` (default: `tenant_runtime`); the row is always read, through `getTenantDb`,
 * the active connections only when the tenant has `signin.sso` or the row relies on them, the
 * verified domains only when, besides, a connection is active and the row says `sso_required`.
 * `deps.builtMethods` is the instance's built list (default `BUILT_METHODS`).
 */
export async function policyOf(
  tenantId: string | null,
  deps: Pick<AuthDeps, 'tenantFeatures' | 'builtMethods'> = {},
  env: Record<string, string | undefined> = process.env,
): Promise<PolicyOf> {
  const deployed = deployedMethods(env, deps.builtMethods);
  if (tenantId === null) {
    return { policy: effectivePolicy(null, null, deployed), version: 0, row: null };
  }
  const features = await tenantFeaturesOf(tenantId, deps);
  const row = await readRow(tenantId);
  const active = await ssoActive(tenantId, features, row);
  const facts: PolicyFacts = {
    ssoActive: active,
    ssoDomains:
      active && row?.sso_required === true ? await verifiedDomains(getTenantDb(tenantId)) : [],
  };
  const policy = effectivePolicy(row, features, deployed, facts);
  return { policy, version: row?.version ?? 0, row };
}
