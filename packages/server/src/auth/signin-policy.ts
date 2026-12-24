// The effective sign-in policy of docs/design/part-05.md sections 2.5 and 2.8: one pure function
// says, for a host, which methods are accepted, whether a second factor is required and what the
// session limits are. `policyOf` and `ssoActive` read its inputs; nothing else in this file touches
// a database. Company sign-on (`sso`, docs/design/part-12.md 2.20) is accepted while the tenant holds
// `signin.sso` and has an active connection: the connection's status is its switch, not the row. The
// row may also require it of the people of the tenant's verified domains (`ssoRequired`, all but the
// break-glass member): `mustUseSso` says of whom, and it holds only while `sso` is accepted.
import { SIGNIN_FIRST_FACTORS, SIGNIN_SECOND_FACTORS } from '@erp/api-contract';
import { getTenantDb, platformApi } from '@erp/db';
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
  /** The accepted first factors; never empty (`email-code` at least). */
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
 * The policy of a host. `row` is the tenant's `signin_policy` row or null; `features` the
 * tenant's features, or null for the platform address; `deployed` the result of
 * `deployedMethods()` (empty: the deployment is dormant).
 *
 * Tenant: with neither key, legacy; the row only counts with `signin.policy`; the methods are
 * cut down to `email-code` plus, only with `signin.methods`, the deployed first factors; an
 * empty result becomes `email-code`. Platform address: dormant is legacy; otherwise
 * `email-code` plus the deployed first factors with the default limits. `required` falls back to
 * `optional` unless `totp` or `passkey` is deployed.
 *
 * `sso`: accepted by a tenant that holds `signin.sso` and has an active connection
 * (`facts.ssoActive`), whatever the row says and also with neither key (the legacy limits);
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
  const withMethods = features.includes(FEATURE_SIGNIN_METHODS);
  const withPolicy = features.includes(FEATURE_SIGNIN_POLICY);
  const sso = facts.ssoActive && features.includes(FEATURE_SSO) ? [SSO_METHOD] : [];
  if (!withMethods && !withPolicy) {
    return { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods, ...sso] };
  }
  const required = withPolicy && row?.sso_required === true && sso.length > 0;
  const base: SigninPolicy =
    withPolicy && row !== null
      ? {
          methods: unique(row.methods),
          secondFactor: row.second_factor === 'required' ? 'required' : 'optional',
          idleSeconds: row.idle_minutes * 60,
          rememberIdleSeconds:
            row.remember_idle_days === null ? null : row.remember_idle_days * DAY,
          absoluteSeconds: row.absolute_hours * HOUR,
          ssoRequired: required,
          breakGlassUserId: row.break_glass_user_id ?? null,
          ssoDomains: required ? [...(facts.ssoDomains ?? [])] : [],
        }
      : { ...DEFAULT_POLICY, methods: [...DEFAULT_POLICY.methods] };
  const allowed = new Set<string>(acceptableFirstFactors(features, deployed));
  if (sso.length === 0) allowed.delete(SSO_METHOD);
  let methods = base.methods.filter((m) => allowed.has(m));
  // Before `sso` is added: a row whose methods are all cut keeps the emailed code beside it.
  if (methods.length === 0) methods = ['email-code'];
  methods = unique([...methods, ...sso]);
  const canRequire = deployed.includes('totp') || deployed.includes('passkey');
  return {
    ...base,
    methods,
    secondFactor: base.secondFactor === 'required' && canRequire ? 'required' : 'optional',
  };
}

/**
 * The method cut of `effectivePolicy`: the first factors a host can accept at all, whatever the
 * tenant's stored row says. `features` null is the platform address: `email-code` plus the deployed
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
  /** The row's `version`, 0 when no row was read: the session hook re-reads it (T05S04). */
  version: number;
}

/** A tenant's features as the platform's `tenant_runtime` gives them; no tenant database is opened. */
export async function runtimeFeatures(tenantId: string): Promise<readonly string[]> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime?.features ?? [];
}

/**
 * Whether the tenant holds `signin.sso` and has an active connection: one statement, and none for
 * a tenant without the key.
 */
export async function ssoActive(tenantId: string, features: readonly string[]): Promise<boolean> {
  if (!features.includes(FEATURE_SSO)) return false;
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
 * `deps.tenantFeatures` (default: `tenant_runtime`); the row is read through `getTenantDb` only
 * when the tenant has `signin.policy`, its active connections only when it has `signin.sso`, its
 * verified domains only when, besides, a connection is active and the row says `sso_required`.
 * `deps.builtMethods` is the instance's built list (default `BUILT_METHODS`).
 */
export async function policyOf(
  tenantId: string | null,
  deps: Pick<AuthDeps, 'tenantFeatures' | 'builtMethods'> = {},
  env: Record<string, string | undefined> = process.env,
): Promise<PolicyOf> {
  const deployed = deployedMethods(env, deps.builtMethods);
  if (tenantId === null) return { policy: effectivePolicy(null, null, deployed), version: 0 };
  const features = await tenantFeaturesOf(tenantId, deps);
  let row: SigninPolicyRow | null = null;
  if (features.includes(FEATURE_SIGNIN_POLICY)) {
    row = await getTenantDb(tenantId).read(async (tx) => {
      const rows = await tx.query<SigninPolicyRow>(
        `select methods, second_factor, idle_minutes, remember_idle_days, absolute_hours,
                sso_required, break_glass_user_id::text, version
           from tenant.signin_policy where tenant_id = $1::uuid`,
        [tenantId],
      );
      return rows[0] ?? null;
    });
  }
  const active = await ssoActive(tenantId, features);
  const facts: PolicyFacts = {
    ssoActive: active,
    ssoDomains:
      active && row?.sso_required === true ? await verifiedDomains(getTenantDb(tenantId)) : [],
  };
  return { policy: effectivePolicy(row, features, deployed, facts), version: row?.version ?? 0 };
}
