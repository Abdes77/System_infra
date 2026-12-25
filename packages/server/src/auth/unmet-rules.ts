// Saved sign-in rules this deployment cannot meet (J-3). A rule that accepts only methods
// `SIGNIN_METHODS` does not switch on, or that requires a second factor without `totp`, is never read
// as less (./signin-policy.ts), so people stay outside until the method is back or staff loosen the
// rule. Readiness says that there is one (the code `signin-rule-unmet`, no workspace named), the staff
// command `pnpm signin:rules` names them (tools/signin/rules.ts). Saving such a rule is refused.
import { getTenantDb, platformApi, tenantDatabaseIds } from '@erp/db';
import { SSO_METHOD } from '../sso/connections.ts';
import { deployedMethods, SWITCHABLE_METHODS } from './signin-methods.ts';
import {
  effectivePolicy,
  readSigninPolicyRow,
  type SigninPolicyRow,
  ssoActive,
  tenantFeaturesOf,
} from './signin-policy.ts';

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

/** Whether the workspace has a saved rule this deployment cannot meet. */
async function unmetIn(tenantId: string, deployed: readonly string[]): Promise<boolean> {
  const row = await readSigninPolicyRow(getTenantDb(tenantId));
  if (row === null) return false;
  const features = await tenantFeaturesOf(tenantId);
  return unmetRule(row, features, deployed, await ssoActive(tenantId, features, row)) !== null;
}

/** The seams of `unmetRuleFinder`; each defaults to the product's own code. */
export interface UnmetRuleSeams {
  deployed?: () => readonly string[];
  /** The tenant databases this process reaches. */
  databases?: () => Promise<string[]>;
  /** The active workspaces of one database after `after`, in id order, at most `limit`. */
  tenants?: (databaseId: string, after: string | null, limit: number) => Promise<string[]>;
  unmet?: (tenantId: string, deployed: readonly string[]) => Promise<boolean>;
  now?: () => number;
  /** How long one call may look (default 3 s, below the deadline of a readiness fact). */
  budgetMs?: number;
}

const BUDGET_MS = 3_000;
/** A look that found none holds for a day: saving such a rule is refused. */
const CLEAN_MS = 86_400_000;
const PAGE = 100;
/** Workspaces read side by side. */
const TOGETHER = 4;

/** A look at every workspace that has not come to its end. */
interface Pass {
  databases: string[];
  after: string | null;
  /** Read, and not looked at yet. */
  waiting: string[];
  /** Could not be read: asked again by the next call. */
  unread: string[];
}

/**
 * Says whether any workspace has a saved rule this deployment cannot meet; null while that is not
 * known. It goes database by database and stops at the first one found, which later calls look at
 * alone; a call that runs out of time leaves the rest to the next.
 */
export function unmetRuleFinder(seams: UnmetRuleSeams = {}): () => Promise<boolean | null> {
  const deployedNow = seams.deployed ?? (() => deployedMethods());
  const databases = seams.databases ?? (() => tenantDatabaseIds({ role: 'client' }));
  const tenants =
    seams.tenants ?? ((id, after, limit) => platformApi().database_tenants(id, after, limit));
  const unmet = seams.unmet ?? unmetIn;
  const now = seams.now ?? Date.now;
  const budgetMs = seams.budgetMs ?? BUDGET_MS;
  let found: string | null = null;
  let cleanAt: number | null = null;
  let pass: Pass | null = null;
  let running: Promise<boolean | null> | null = null;

  /** The next workspaces of the pass; none once it is at its end. */
  async function next(p: Pass): Promise<string[]> {
    while (p.waiting.length === 0) {
      const id = p.databases[0];
      if (id === undefined) return [];
      p.waiting = await tenants(id, p.after, PAGE);
      p.after = p.waiting.at(-1) ?? null;
      if (p.waiting.length < PAGE) {
        p.databases.shift();
        p.after = null;
      }
    }
    return p.waiting.splice(0, TOGETHER);
  }

  async function look(): Promise<boolean | null> {
    const deployed = deployedNow();
    if (SWITCHABLE_METHODS.every((m) => deployed.includes(m))) return false;
    if (found !== null) {
      if (await unmet(found, deployed)) return true;
      found = null;
    }
    const began = now();
    if (cleanAt !== null && began - cleanAt < CLEAN_MS) return false;
    cleanAt = null;
    pass ??= { databases: await databases(), after: null, waiting: [], unread: [] };
    const p: Pass = pass;
    p.waiting.unshift(...p.unread.splice(0));
    while (now() - began < budgetMs) {
      const group = await next(p);
      if (group.length === 0) {
        if (p.unread.length > 0) return null;
        pass = null;
        cleanAt = began;
        return false;
      }
      const answers = await Promise.allSettled(group.map((id) => unmet(id, deployed)));
      answers.forEach((answer, i) => {
        const id = group[i] as string;
        if (answer.status === 'rejected') p.unread.push(id);
        else if (answer.value) found ??= id;
      });
      if (found !== null) {
        pass = null;
        return true;
      }
    }
    return null;
  }

  return () => {
    running ??= look().finally(() => {
      running = null;
    });
    return running;
  };
}
