// The effective sign-in policy of docs/design/part-05.md sections 2.5 and 2.8: one pure function
// says, for a host, which methods are accepted, whether a second factor is required and what the
// session limits are. `policyOf` reads its inputs; nothing else in this file touches a database.
import { SIGNIN_FIRST_FACTORS, SIGNIN_SECOND_FACTORS } from '@erp/api-contract';
import { getTenantDb, platformApi } from '@erp/db';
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
}

/** What a tenant with a key and no row gets, and the platform address when not dormant (decision 014). */
export const DEFAULT_POLICY: SigninPolicy = {
  methods: [...SIGNIN_FIRST_FACTORS],
  secondFactor: 'optional',
  idleSeconds: 12 * HOUR,
  rememberIdleSeconds: 30 * DAY,
  absoluteSeconds: 90 * DAY,
};

/** A tenant with neither key, and the dormant platform address: every session "stays signed in". */
export const LEGACY_POLICY: SigninPolicy = {
  methods: ['email-code'],
  secondFactor: 'optional',
  idleSeconds: 30 * DAY,
  rememberIdleSeconds: null,
  absoluteSeconds: 90 * DAY,
};

/** The row of `tenant.signin_policy` as far as the policy reads it. */
export type SigninPolicyRow = {
  methods: readonly string[];
  second_factor: string;
  idle_minutes: number;
  remember_idle_days: number | null;
  absolute_hours: number;
  version?: number;
};

const FIRST_FACTORS: readonly string[] = SIGNIN_FIRST_FACTORS;
const SECOND_FACTORS: readonly string[] = SIGNIN_SECOND_FACTORS;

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
 */
export function effectivePolicy(
  row: SigninPolicyRow | null,
  features: readonly string[] | null,
  deployed: readonly string[],
): SigninPolicy {
  const deployedFirst = deployed.filter((m) => FIRST_FACTORS.includes(m));
  if (features === null) {
    if (deployed.length === 0) return { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods] };
    return {
      ...DEFAULT_POLICY,
      methods: unique(['email-code', ...deployedFirst]),
      secondFactor: 'optional',
    };
  }
  const withMethods = features.includes(FEATURE_SIGNIN_METHODS);
  const withPolicy = features.includes(FEATURE_SIGNIN_POLICY);
  if (!withMethods && !withPolicy) {
    return { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods] };
  }
  const base: SigninPolicy =
    withPolicy && row !== null
      ? {
          methods: unique(row.methods),
          secondFactor: row.second_factor === 'required' ? 'required' : 'optional',
          idleSeconds: row.idle_minutes * 60,
          rememberIdleSeconds:
            row.remember_idle_days === null ? null : row.remember_idle_days * DAY,
          absoluteSeconds: row.absolute_hours * HOUR,
        }
      : { ...DEFAULT_POLICY, methods: [...DEFAULT_POLICY.methods] };
  const allowed = new Set<string>(acceptableFirstFactors(features, deployed));
  let methods = base.methods.filter((m) => allowed.has(m));
  if (methods.length === 0) methods = ['email-code'];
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
 * `signin.methods` (a tenant with neither key accepts the emailed code only, as `LEGACY_POLICY`).
 */
export function acceptableFirstFactors(
  features: readonly string[] | null,
  deployed: readonly string[],
): string[] {
  const open = features === null || features.includes(FEATURE_SIGNIN_METHODS);
  return unique(['email-code', ...(open ? deployed.filter((m) => FIRST_FACTORS.includes(m)) : [])]);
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
 * Whether a session with these `methods` meets `policy`: one of its first factors is accepted
 * and, when a second factor is required, it holds `passkey`, `totp` or `backup-code`. A passkey
 * counts as both factors (user verification is required, design 2.11).
 */
export function satisfies(policy: SigninPolicy, methods: readonly string[]): boolean {
  const first = methods.some((m) => FIRST_FACTORS.includes(m) && policy.methods.includes(m));
  if (!first) return false;
  if (policy.secondFactor !== 'required') return true;
  return methods.some((m) => m === 'passkey' || SECOND_FACTORS.includes(m));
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
 * when the tenant has `signin.policy`. `deps.builtMethods` is the instance's built list (default
 * `BUILT_METHODS`).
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
        `select methods, second_factor, idle_minutes, remember_idle_days, absolute_hours, version
           from tenant.signin_policy where tenant_id = $1::uuid`,
        [tenantId],
      );
      return rows[0] ?? null;
    });
  }
  return { policy: effectivePolicy(row, features, deployed), version: row?.version ?? 0 };
}
