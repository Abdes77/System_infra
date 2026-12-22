// Applying a tenant's sign-in policy to the sessions that exist (docs/design/part-05.md 2.5, 2.8,
// 4.6; docs/contracts/tenancy.md §6.5): the effective policy, in seconds, goes to
// `platform_api.signin_sessions_apply_policy`, which deletes the tenant's sessions that no longer
// satisfy it and shortens the limits of the others (never lengthens one). `signin.policySet`
// calls it after its commit, the outbox handler of `signin.policy_changed` (../cron.ts) again.
import { platformApi, type SigninPolicyApply } from '@erp/db';
import { createAuth } from './index.ts';
import { depsOf } from './instance.ts';
import { policyOf, type SigninPolicy } from './signin-policy.ts';
import type { AuthDeps, ClientAuth } from './types.ts';

/** What the policy reads of an instance: its `builtMethods` and `tenantFeatures` (the shared one without `auth`). */
export type SigninDeps = Pick<AuthDeps, 'tenantFeatures' | 'builtMethods'>;

/** The policy deps of the instance `auth`, so a procedure sees the policy the sign-in hooks see. */
export function signinDeps(auth?: ClientAuth): SigninDeps {
  return depsOf(auth ?? createAuth());
}

/** A policy that cannot be applied: no method, or a limit under one second. */
export class SigninPolicyInvalidError extends Error {
  readonly code = 'SIGNIN_POLICY_INVALID';
  constructor(message: string) {
    super(`SIGNIN_POLICY_INVALID: ${message}`);
    this.name = 'SigninPolicyInvalidError';
  }
}

const atLeastOne = (value: number): boolean => Number.isFinite(value) && value >= 1;

/**
 * The arguments of `signin_sessions_apply_policy` for `policy` on `tenantId`. Throws
 * `SIGNIN_POLICY_INVALID` for an empty method list or a limit under one second.
 */
export function applyInput(
  tenantId: string,
  policy: SigninPolicy,
  keepToken?: string | null,
  dryRun?: boolean,
): SigninPolicyApply {
  if (policy.methods.length === 0) throw new SigninPolicyInvalidError('the policy has no method');
  const limits = [policy.idleSeconds, policy.absoluteSeconds];
  if (policy.rememberIdleSeconds !== null) limits.push(policy.rememberIdleSeconds);
  if (!limits.every(atLeastOne)) {
    throw new SigninPolicyInvalidError('a limit of the policy is under one second');
  }
  return {
    tenantId,
    methods: [...policy.methods],
    secondFactor: policy.secondFactor === 'required',
    idleSeconds: policy.idleSeconds,
    rememberIdleSeconds: policy.rememberIdleSeconds,
    absoluteSeconds: policy.absoluteSeconds,
    keepToken: keepToken ?? null,
    dryRun: dryRun ?? false,
  };
}

/**
 * Applies the tenant's effective policy (`policyOf`) to its sessions; support sessions and the
 * session of `keepToken` are never deleted. Returns the number of sessions deleted (with
 * `dryRun`: that would be, and nothing changes). `deps` are the instance's `builtMethods` and
 * `tenantFeatures` (default: `BUILT_METHODS` and the tenant's runtime features).
 */
export async function applyPolicy(
  tenantId: string,
  keepToken?: string | null,
  dryRun?: boolean,
  deps: SigninDeps = {},
): Promise<number> {
  const { policy } = await policyOf(tenantId, deps);
  return platformApi().signin_sessions_apply_policy(
    applyInput(tenantId, policy, keepToken, dryRun),
  );
}
