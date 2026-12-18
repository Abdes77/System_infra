// `signin`: the tenant's sign-in policy and ending a member's sessions (docs/design/part-05.md
// 2.5 to 2.7 and 4.6; docs/contracts/tenancy.md §6.5). Every procedure needs the grant
// `manageMembers` (checked by the request path before a handler runs).
//
// - `policyGet`: the stored policy (the default without a row), its version and what may be chosen.
// - `policySet`: a sign-in no older than 15 minutes, the stored `version`, a policy nobody is locked
//   out by; one `commitChange` (upsert, audit `signin.policy_set`, event `signin.policy_changed`),
//   then the policy is applied to the tenant's sessions, the caller's own kept. The outbox handler
//   of the event applies it again (../cron.ts), so a stop between the two loses nothing.
// - `sessionsEnd`: one `commitChange` for the audit row, then the member's sessions of this tenant end.
import { SIGNIN_FIRST_FACTORS } from '@erp/api-contract';
import { commitChange, platformApi } from '@erp/db';
import {
  applyInput,
  applyPolicy,
  assertFreshSignIn,
  deployedMethods,
  effectivePolicy,
  FEATURE_SIGNIN_METHODS,
  findMember,
  MemberError,
  NULL_METHODS,
  SIGNIN_FRESH_SECONDS,
  type SigninDeps,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
  signinDeps,
} from '../auth/index.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

/** The ranges of `tenant.signin_policy` (design 3.4). */
export const POLICY_RANGES = {
  idleMinutes: [15, 43200],
  rememberIdleDays: [1, 90],
  absoluteHours: [1, 2160],
} as const;

/** The policy as the contract carries it (a type, so the audit detail takes it as JSON). */
export type PolicyInput = {
  methods: string[];
  secondFactor: 'optional' | 'required';
  idleMinutes: number;
  rememberIdleDays: number | null;
  absoluteHours: number;
};

/** The stored row, with what `policyGet` and the version check read. */
type StoredRow = SigninPolicyRow & { version: number };

interface Issue {
  path: string;
  code: string;
}

/** The policy of a stored row. */
function fromRow(row: SigninPolicyRow): PolicyInput {
  return {
    methods: [...row.methods],
    secondFactor: row.second_factor === 'required' ? 'required' : 'optional',
    idleMinutes: row.idle_minutes,
    rememberIdleDays: row.remember_idle_days,
    absoluteHours: row.absolute_hours,
  };
}

/** The row a policy would be stored as. */
function toRow(policy: PolicyInput): SigninPolicyRow {
  return {
    methods: policy.methods,
    second_factor: policy.secondFactor,
    idle_minutes: policy.idleMinutes,
    remember_idle_days: policy.rememberIdleDays,
    absolute_hours: policy.absoluteHours,
  };
}

/** An effective policy in the units of the contract (the default's limits are whole units). */
function fromEffective(policy: SigninPolicy): PolicyInput {
  return {
    methods: [...policy.methods],
    secondFactor: policy.secondFactor,
    idleMinutes: Math.round(policy.idleSeconds / MINUTE),
    rememberIdleDays:
      policy.rememberIdleSeconds === null ? null : Math.round(policy.rememberIdleSeconds / DAY),
    absoluteHours: Math.round(policy.absoluteSeconds / HOUR),
  };
}

/** What the policy depends on besides the row: the tenant's features and the deployed methods. */
interface Situation {
  deps: SigninDeps;
  features: readonly string[];
  deployed: string[];
  available: { methods: string[]; secondFactor: boolean };
}

/**
 * The tenant's features (the instance's `tenantFeatures` when it has one, else the request's),
 * the deployed methods, and what may be chosen: the emailed code plus, with `signin.methods`,
 * the deployed first factors; a second factor when `totp` is deployed or a passkey can be chosen.
 */
async function situationOf(t: TenantContext): Promise<Situation> {
  const deps = signinDeps(t.auth);
  const features = deps.tenantFeatures ? await deps.tenantFeatures(t.tenant.id) : t.features;
  const deployed = deployedMethods(process.env, deps.builtMethods);
  const withMethods = features.includes(FEATURE_SIGNIN_METHODS);
  const methods = SIGNIN_FIRST_FACTORS.filter(
    (m) => m === 'email-code' || (withMethods && deployed.includes(m)),
  );
  return {
    deps,
    features,
    deployed,
    available: {
      methods,
      secondFactor: deployed.includes('totp') || methods.includes('passkey'),
    },
  };
}

async function storedRow(t: TenantContext): Promise<StoredRow | null> {
  return t.db.read(async (tx) => {
    const rows = await tx.query<StoredRow>(
      `select methods, second_factor, idle_minutes, remember_idle_days, absolute_hours, version
         from tenant.signin_policy where tenant_id = $1::uuid`,
      [t.tenant.id],
    );
    return rows[0] ?? null;
  });
}

const whole = (value: number, [min, max]: readonly [number, number]): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

/**
 * The issues of a policy (design 4.6): `no_method`, `method_unavailable` (not a first factor, not
 * deployed, or the tenant lacks `signin.methods`), `needs_second_factor` (`required` with Google
 * or Microsoft, which could never work: rules R-A and R-B), `second_factor_unavailable`
 * (`required` while nobody could give a second factor: no `totp` deployed and no passkey
 * accepted), `limits` (outside the ranges of design 3.4, an idle limit longer than the total).
 */
export function policyIssues(
  policy: PolicyInput,
  available: { methods: readonly string[] },
  deployed: readonly string[],
): Issue[] {
  const issues: Issue[] = [];
  const methods = [...new Set(policy.methods)];
  if (methods.length === 0) issues.push({ path: 'policy.methods', code: 'no_method' });
  for (const m of methods) {
    if (!available.methods.includes(m)) {
      issues.push({ path: 'policy.methods', code: 'method_unavailable' });
      break;
    }
  }
  if (policy.secondFactor === 'required') {
    if (methods.some((m) => m === 'google' || m === 'microsoft')) {
      issues.push({ path: 'policy.secondFactor', code: 'needs_second_factor' });
    }
    if (!deployed.includes('totp') && !methods.includes('passkey')) {
      issues.push({ path: 'policy.secondFactor', code: 'second_factor_unavailable' });
    }
  }
  const { idleMinutes, rememberIdleDays, absoluteHours } = policy;
  if (!whole(idleMinutes, POLICY_RANGES.idleMinutes)) {
    issues.push({ path: 'policy.idleMinutes', code: 'limits' });
  }
  if (rememberIdleDays !== null && !whole(rememberIdleDays, POLICY_RANGES.rememberIdleDays)) {
    issues.push({ path: 'policy.rememberIdleDays', code: 'limits' });
  }
  if (!whole(absoluteHours, POLICY_RANGES.absoluteHours)) {
    issues.push({ path: 'policy.absoluteHours', code: 'limits' });
  }
  if (idleMinutes * MINUTE > absoluteHours * HOUR) {
    issues.push({ path: 'policy.idleMinutes', code: 'limits' });
  }
  if (rememberIdleDays !== null && rememberIdleDays * 24 > absoluteHours) {
    issues.push({ path: 'policy.rememberIdleDays', code: 'limits' });
  }
  return issues;
}

/** The version the caller read is no longer the stored one. */
class StaleVersion extends Error {}

/** The contract error for what the sign-in library refused; else rethrown. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof StaleVersion) throw raise.CONFLICT?.({ data: { reason: 'version' } });
    if (error instanceof MemberError) {
      if (error.reason === 'forbidden') throw raise.FORBIDDEN?.();
      throw raise.NOT_FOUND?.();
    }
    throw error;
  }
}

export const signin = {
  policyGet: impl.signin.policyGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    const [situation, row] = await Promise.all([situationOf(t), storedRow(t)]);
    const policy = row
      ? fromRow(row)
      : fromEffective(effectivePolicy(null, situation.features, situation.deployed));
    return {
      policy,
      isDefault: row === null,
      version: row?.version ?? 0,
      available: situation.available,
    };
  }),

  policySet: impl.signin.policySet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // The step-up of design 2.7: an absent sign-in time (a context without a sign-in) is stale.
      assertFreshSignIn(
        { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
        SIGNIN_FRESH_SECONDS,
      );
      const [situation, row] = await Promise.all([situationOf(t), storedRow(t)]);
      const current = row?.version ?? 0;
      if (input.version !== current) throw new StaleVersion();

      const wanted: PolicyInput = { ...input.policy, methods: [...new Set(input.policy.methods)] };
      const issues = policyIssues(wanted, situation.available, situation.deployed);
      if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
      const next = effectivePolicy(toRow(wanted), situation.features, situation.deployed);
      // The caller's own session must satisfy the new policy (support sessions are outside it):
      // an administrator signs in the new way first and cannot lock themselves out.
      if (!t.session.supportStaffId && !satisfies(next, t.session.methods ?? NULL_METHODS)) {
        throw errors.VALIDATION({
          data: { issues: [{ path: 'policy.methods', code: 'own_session' }] },
        });
      }
      const keepToken = t.session.token ?? null;

      if (input.dryRun) {
        const count = await platformApi().signin_sessions_apply_policy(
          applyInput(t.tenant.id, next, keepToken, true),
        );
        return { version: current, applied: false, sessionsEnded: count };
      }

      const written = await commitChange(t.db, {
        actor: t.actor,
        action: 'signin.policy_set',
        object: { kind: 'signin_policy', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const found = await tx.query<StoredRow>(
            `select methods, second_factor, idle_minutes, remember_idle_days, absolute_hours, version
               from tenant.signin_policy where tenant_id = $1::uuid for update`,
            [tx.tenantId],
          );
          const old = found[0] ?? null;
          if ((old?.version ?? 0) !== input.version) throw new StaleVersion();
          const values = [
            tx.tenantId,
            wanted.methods,
            wanted.secondFactor,
            wanted.idleMinutes,
            wanted.rememberIdleDays,
            wanted.absoluteHours,
            t.user.id,
          ];
          const stored = old
            ? await tx.query<{ version: number }>(
                `update tenant.signin_policy
                    set methods = $2::text[], second_factor = $3, idle_minutes = $4,
                        remember_idle_days = $5, absolute_hours = $6, updated_by = $7::uuid,
                        updated_at = now(), version = version + 1
                  where tenant_id = $1::uuid
                  returning version`,
                values,
              )
            : await tx.query<{ version: number }>(
                `insert into tenant.signin_policy
                   (tenant_id, methods, second_factor, idle_minutes, remember_idle_days,
                    absolute_hours, updated_by, version, updated_at)
                 values ($1::uuid, $2::text[], $3, $4, $5, $6, $7::uuid, 1, now())
                 on conflict (tenant_id) do nothing
                 returning version`,
                values,
              );
          // A first policy written by someone else meanwhile: the caller's version is stale.
          const version = stored[0]?.version;
          if (version === undefined) throw new StaleVersion();
          return { version, old: old ? fromRow(old) : null, new: wanted };
        },
        audit: (result) => ({ old: result.old, new: result.new }),
        events: (result) => [
          { topic: 'signin.policy_changed', payload: { version: result.version } },
        ],
      });

      // Applied now, the caller's session kept. Should this fail, the outbox handler of
      // `signin.policy_changed` applies the stored policy: the answer says it is not applied yet.
      try {
        const ended = await applyPolicy(t.tenant.id, keepToken, false, situation.deps);
        return { version: written.version, applied: true, sessionsEnded: ended };
      } catch (error) {
        console.warn(
          `signin.policySet: applying the policy of tenant ${t.tenant.id} failed; the outbox applies it`,
          error instanceof Error ? error.message : error,
        );
        return { version: written.version, applied: false, sessionsEnded: 0 };
      }
    }),
  ),

  sessionsEnd: impl.signin.sessionsEnd.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // Only a member of this tenant, by the id the product gave out (`findMember`).
      const member = await findMember(t.headers, t.tenant.id, input.userId, t.auth);
      if (!member) throw errors.NOT_FOUND();
      await commitChange(t.db, {
        actor: t.actor,
        action: 'signin.sessions_ended',
        object: { kind: 'member', id: member.userId },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => ({ userId: member.userId }),
        audit: (result) => ({ userId: result.userId }),
        // `commitChange` needs an event; no handler takes this one, so it is settled.
        events: (result) => [
          { topic: 'signin.sessions_ended', payload: { userId: result.userId } },
        ],
      });
      const ended = await platformApi().signin_sessions_end_in_tenant(member.userId, t.tenant.id);
      return { ended };
    }),
  ),
};
