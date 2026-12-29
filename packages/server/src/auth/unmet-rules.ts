// Saved sign-in rules a deployment cannot meet (J-3). A rule that accepts only methods
// `SIGNIN_METHODS` does not switch on, or that requires a second factor without `totp`, is never read
// as less (./signin-policy.ts), so people stay outside until the method is back or staff loosen the
// rule. Saving such a rule is refused. The staff command `pnpm signin:rules` names the workspaces
// (tools/signin/rules.ts), the staff alert `signin_rule_unmet` counts them
// (packages/server-admin/src/fleet/signin-rules.ts); it is no matter of readiness: one workspace's
// setting must not keep a release from the others.
import type { TenantDb } from '@erp/db';
import { activeConnections, SSO_METHOD } from '../sso/connections.ts';
import { effectivePolicy, readSigninPolicyRow, type SigninPolicyRow } from './signin-policy.ts';

/** `methods`: nobody can sign in; `second-factor`: whoever has no second factor yet cannot. */
export type UnmetRule = 'methods' | 'second-factor';

/**
 * What of a saved row this deployment cannot meet, or null. `active`: the workspace has an active
 * connection. A passkey and company sign-on are both factors at once, so a rule that accepts nothing
 * else needs no authenticator.
 */
export function unmetRule(
  row: SigninPolicyRow,
  features: readonly string[],
  deployed: readonly string[],
  active: boolean,
): UnmetRule | null {
  const policy = effectivePolicy(row, features, deployed, { ssoActive: active });
  if (policy.methods.length === 0) return 'methods';
  if (policy.secondFactor !== 'required' || deployed.includes('totp')) return null;
  return policy.methods.some((m) => m !== 'passkey' && m !== SSO_METHOD) ? 'second-factor' : null;
}

/**
 * Whether the workspace of `db` has a saved rule that a deployment with the methods `deployed` cannot
 * meet. `featuresOf` is asked only where there is a rule.
 */
export async function hasUnmetRule(
  db: TenantDb,
  deployed: readonly string[],
  featuresOf: () => Promise<readonly string[]>,
): Promise<boolean> {
  const row = await readSigninPolicyRow(db);
  if (row === null) return false;
  const active = (await activeConnections(db)).length > 0;
  return unmetRule(row, await featuresOf(), deployed, active) !== null;
}
