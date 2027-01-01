// `signin`: the tenant's sign-in policy and ending a member's sessions (docs/design/part-05.md
// 2.5 to 2.7 and 4.6; docs/contracts/tenancy.md §6.5). Every procedure needs the grant
// `manageMembers` (checked by the request path before a handler runs).
//
// A stored policy holds whatever the plan says (../auth/signin-policy.ts); the key `signin.policy`
// only opens its editor `policySet`. `policyGet` and `policyLoosen` name `core`, are lock-exempt and
// answer `NOT_FOUND` where there is nothing to read or to loosen.
//
// - `policyGet`: the stored policy (the default without a row), its version, whether the plan lets it
//   be edited (`editable`) and what may be chosen.
// - `policyLoosen`: drops parts of the stored policy, never makes a value stricter; what then ends is said
//   at `loosened`; one `commitChange` (audit `signin.policy_set`, event `signin.policy_loosened`, which nothing has to
//   apply). A support session gives a reason, kept in the audit row.
// - `policySet`: a sign-in no older than 15 minutes, the stored `version`, a policy nobody is locked
//   out by; one `commitChange` (upsert, audit `signin.policy_set`, event `signin.policy_changed`),
//   then the policy is applied to the tenant's sessions, the caller's own kept. The outbox handler
//   of the event applies it again (../cron.ts), so a stop between the two loses nothing. With
//   `ssoRequired` (docs/design/part-12.md 2.20) the people of the verified domains, all but the
//   break-glass member, use company sign-on only, and their other sessions end with it.
// - `sessionsEnd`: one `commitChange` for the audit row, then the member's sessions of this tenant end.
//
// On the platform address (scope `app`, design 2.2 and 4.6), the caller's own credentials and
// devices, always by the caller's own user id from the session, never by an id of the input:
// - `account`: the address, the deployed methods, the facts of `../auth/account.ts`, `fresh`.
// - `devices`: `signin_sessions_of_user` (ids, never a token), `current` for this session.
// - `deviceEnd`: `signin_session_end_one`; another person's session id ends nothing (`ended: false`).
// - `devicesEndOthers`: `signin_sessions_end_others`, this session's token kept.
// No table SQL on `auth`; no token, key or secret in any answer.
// `networkGet` and `networkSet` of the network allow-list are in `signin-network.ts`.
import { SIGNIN_FIRST_FACTORS, type SigninPolicyPart } from '@erp/api-contract';
import { commitChange, platformApi, type SigninSession } from '@erp/db';
import { accountFacts } from '../auth/account.ts';
import {
  applyEffective,
  applyPolicy,
  assertFreshSignIn,
  DEFAULT_POLICY,
  deployedMethods,
  effectivePolicy,
  FEATURE_SIGNIN_METHODS,
  FEATURE_SIGNIN_POLICY,
  findMember,
  forgetSigninPolicy,
  isMember,
  NULL_METHODS,
  type PolicyFacts,
  reliesOnSso,
  SIGNIN_FRESH_SECONDS,
  type SigninDeps,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
  signinDeps,
  ssoActive,
  tenantFeaturesOf,
} from '../auth/index.ts';
import { resolveWorkspace } from '../domain.ts';
import {
  type ContextSession,
  type RequestContext,
  type TenantContext,
  tenantContext,
  type UserInfo,
} from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { SSO_METHOD } from '../sso/connections.ts';
import { verifiedDomains } from '../sso/domains.ts';
import { FEATURE_SSO } from '../sso/features.ts';
import { impl } from './base.ts';
import {
  assertFreshAdmin,
  type Issue,
  mapped,
  reasonGiven,
  StaleVersion,
} from './signin-shared.ts';

registerShellEntries({
  key: 'network',
  place: 'settings',
  labelKey: 'access:network.menu',
  icon: 'shield',
  opens: { route: '/settings/network' },
  feature: 'signin.network',
  right: 'manageMembers',
  order: 22,
});

// The page opens without the feature too, for rules that were set before (`policyGet`): the members
// page leads there.
registerShellEntries({
  key: 'sign-in',
  place: 'settings',
  labelKey: 'signin:menu',
  icon: 'shield',
  opens: { route: '/settings/sign-in' },
  feature: 'signin.policy',
  right: 'manageMembers',
  order: 25,
});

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
  ssoRequired: boolean;
  breakGlassUserId: string | null;
};

/** The stored row, with what `policyGet` and the version check read. */
type StoredRow = SigninPolicyRow & { version: number };

/** The policy of a stored row. */
function fromRow(row: SigninPolicyRow): PolicyInput {
  return {
    methods: [...row.methods],
    secondFactor: row.second_factor === 'required' ? 'required' : 'optional',
    idleMinutes: row.idle_minutes,
    rememberIdleDays: row.remember_idle_days,
    absoluteHours: row.absolute_hours,
    ssoRequired: row.sso_required === true,
    breakGlassUserId: row.break_glass_user_id ?? null,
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
    sso_required: policy.ssoRequired,
    break_glass_user_id: policy.breakGlassUserId,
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
    ssoRequired: policy.ssoRequired,
    breakGlassUserId: policy.breakGlassUserId,
  };
}

/**
 * The audit detail of a change. Company sign-on is named, on both sides, only where one of the two
 * policies says something about it.
 */
function auditOf(before: PolicyInput | null, after: PolicyInput) {
  const named = [before, after].some((p) => p?.ssoRequired || p?.breakGlassUserId != null);
  const detail = ({ ssoRequired, breakGlassUserId, ...rest }: PolicyInput) =>
    named ? { ...rest, ssoRequired, breakGlassUserId } : rest;
  return { old: before ? detail(before) : null, new: detail(after) };
}

/**
 * What the policy depends on besides the row: the features, the deployed methods, the connection,
 * the verified domains.
 */
interface Situation {
  deps: SigninDeps;
  features: readonly string[];
  deployed: string[];
  facts: PolicyFacts;
  available: { methods: string[]; secondFactor: boolean; ssoRequired: boolean };
}

/**
 * The tenant's features (the instance's `tenantFeatures` when it has one, else the request's),
 * the deployed methods, and what may be chosen: the emailed code plus the deployed first factors with
 * `signin.methods`, or those the saved row `row` names already, and `sso` with an active connection
 * and `signin.sso` or a row that relies on it; a second factor while `totp` is deployed; company
 * sign-on can be required with an active connection, a verified domain (the domains are read only with
 * the first) and `signin.sso` or a row that requires it already.
 */
async function situationOf(t: TenantContext, row: SigninPolicyRow | null): Promise<Situation> {
  const deps = signinDeps(t.auth);
  const features = deps.tenantFeatures ? await deps.tenantFeatures(t.tenant.id) : t.features;
  const deployed = deployedMethods(process.env, deps.builtMethods);
  const withMethods = features.includes(FEATURE_SIGNIN_METHODS);
  const active = await ssoActive(t.tenant.id, features, row);
  const ssoDomains = active ? await verifiedDomains(t.db) : [];
  const facts: PolicyFacts = { ssoActive: active, ssoDomains };
  const methods = SIGNIN_FIRST_FACTORS.filter((m) => {
    if (m === 'sso') return facts.ssoActive;
    const open = withMethods || row?.methods.includes(m) === true;
    return m === 'email-code' || (open && deployed.includes(m));
  });
  return {
    deps,
    features,
    deployed,
    facts,
    available: {
      methods,
      secondFactor: deployed.includes('totp'),
      ssoRequired:
        active &&
        ssoDomains.length > 0 &&
        (features.includes(FEATURE_SSO) || row?.sso_required === true),
    },
  };
}

const ROW_COLUMNS = `methods, second_factor, idle_minutes, remember_idle_days, absolute_hours,
  sso_required, break_glass_user_id::text, version`;

async function storedRow(t: TenantContext): Promise<StoredRow | null> {
  return t.db.read(async (tx) => {
    const rows = await tx.query<StoredRow>(
      `select ${ROW_COLUMNS} from tenant.signin_policy where tenant_id = $1::uuid`,
      [t.tenant.id],
    );
    return rows[0] ?? null;
  });
}

const whole = (value: number, [min, max]: readonly [number, number]): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

/**
 * The issues of a policy (design 4.6): `no_method`, `method_unavailable` (not a first factor, not
 * deployed, the tenant lacks `signin.methods`, or `sso` without an active connection),
 * `needs_second_factor` (`required` with Google or Microsoft, which could never work: rules R-A
 * and R-B), `second_factor_unavailable` (`required` while no `totp` is deployed, also beside passkeys:
 * whoever has none yet could not get in, and a saved `required` is never read as less), `limits` (outside the ranges of design 3.4, an idle limit longer than the total),
 * `sso_unavailable` (company sign-on required without `signin.sso`, an active connection or a
 * verified domain). `no_method` also for a break-glass member while `sso` is the only method: the
 * exemption would leave them no way in when the company's identity provider is down.
 */
export function policyIssues(
  policy: PolicyInput,
  available: { methods: readonly string[]; ssoRequired: boolean },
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
    if (!deployed.includes('totp')) {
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
  if (policy.ssoRequired && !available.ssoRequired) {
    issues.push({ path: 'policy.ssoRequired', code: 'sso_unavailable' });
  }
  const ssoOnly = methods.length > 0 && methods.every((m) => m === SSO_METHOD);
  if (policy.ssoRequired && policy.breakGlassUserId !== null && ssoOnly) {
    issues.push({ path: 'policy.breakGlassUserId', code: 'no_method' });
  }
  return issues;
}

/**
 * `policy` without its parts `drop`; every value stays or becomes looser. `ssoByRule`: a connection
 * serves here only because the rule relies on it (`reliesOnSso`). Where the rest of the rule does not,
 * company sign-on leaves with the part, so the emailed code is accepted instead: whoever came in that
 * way would be left outside by a rule that was loosened. The sessions of company sign-on are refused
 * from then on. A second factor that stays required is asked of these people too: company sign-on
 * counted as one, the emailed code does not.
 */
export function loosened(
  policy: PolicyInput,
  drop: readonly SigninPolicyPart[],
  ssoByRule = false,
): PolicyInput {
  const next = { ...policy };
  if (drop.includes('secondFactor')) next.secondFactor = 'optional';
  if (drop.includes('ssoRequired')) next.ssoRequired = false;
  const ssoLeaves = ssoByRule && reliesOnSso(toRow(policy)) && !reliesOnSso(toRow(next));
  if (drop.includes('methods') || ssoLeaves) {
    next.methods = [...new Set([...policy.methods, 'email-code'])];
  }
  if (drop.includes('limits')) {
    const usual = fromEffective(DEFAULT_POLICY);
    next.idleMinutes = Math.max(policy.idleMinutes, usual.idleMinutes);
    // No days at all ("Stay signed in" not offered) is the strictest choice.
    next.rememberIdleDays = Math.max(policy.rememberIdleDays ?? 0, usual.rememberIdleDays ?? 0);
    next.absoluteHours = Math.max(policy.absoluteHours, usual.absoluteHours);
  }
  return next;
}

/** An id as the product gives it out: the database reads other spellings, a comparison does not. */
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in person and their session on the platform address, or null. */
function caller(context: RequestContext): { user: UserInfo; session: ContextSession } | null {
  if (!context.user || !context.session) return null;
  if (context.session.userId !== context.user.id) return null;
  return { user: context.user, session: context.session };
}

/** True when the session's sign-in is no older than `SIGNIN_FRESH_SECONDS` (absent: not fresh). */
function freshSignIn(session: ContextSession, now = new Date()): boolean {
  try {
    assertFreshSignIn(
      { authenticatedAt: session.authenticatedAt ?? new Date(0) },
      SIGNIN_FRESH_SECONDS,
      now,
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The name of the workspace a session belongs to: the tenant its host resolves to, when that is
 * the session's own tenant (an address now pointing elsewhere names nothing). Null on the
 * platform address.
 */
async function workspaceName(device: SigninSession): Promise<string | null> {
  if (!device.tenantId || !device.host) return null;
  try {
    const ref = await resolveWorkspace(device.host.toLowerCase());
    return ref && ref.tenantId === device.tenantId ? ref.name : null;
  } catch {
    return null;
  }
}

export const signin = {
  account: impl.signin.account.handler(async ({ context, errors }) => {
    const me = caller(context);
    if (!me) throw errors.UNAUTHENTICATED();
    const deps = signinDeps(context.auth);
    const facts = await accountFacts(me.user.id, context.auth);
    return {
      email: me.user.email,
      deployed: deployedMethods(process.env, deps.builtMethods),
      password: facts.password,
      authenticator: facts.authenticator,
      providers: facts.providers,
      passkeys: facts.passkeys,
      fresh: freshSignIn(me.session),
    };
  }),

  devices: impl.signin.devices.handler(async ({ context, errors }) => {
    const me = caller(context);
    if (!me) throw errors.UNAUTHENTICATED();
    const found = await platformApi().signin_sessions_of_user(me.user.id);
    const names = new Map<string, Promise<string | null>>();
    const devices = await Promise.all(
      found.map(async (d) => {
        const key = `${d.tenantId ?? ''} ${d.host ?? ''}`;
        if (!names.has(key)) names.set(key, workspaceName(d));
        return {
          id: d.id,
          host: d.host,
          workspace: await (names.get(key) as Promise<string | null>),
          userAgent: d.userAgent,
          createdAt: d.createdAt.toISOString(),
          lastActiveAt: d.updatedAt.toISOString(),
          expiresAt: d.expiresAt.toISOString(),
          methods: [...d.methods],
          current: d.id === me.session.sessionId,
        };
      }),
    );
    return { devices };
  }),

  deviceEnd: impl.signin.deviceEnd.handler(async ({ input, context, errors }) => {
    const me = caller(context);
    if (!me) throw errors.UNAUTHENTICATED();
    // Staff acting as the person never end the person's sessions.
    if (me.session.supportStaffId) throw errors.FORBIDDEN();
    // Not an id at all: nobody's session. The function itself ends only the caller's own.
    if (!UUID.test(input.sessionId)) return { ended: false };
    const ended = await platformApi().signin_session_end_one(
      me.user.id,
      input.sessionId.toLowerCase(),
    );
    return { ended };
  }),

  devicesEndOthers: impl.signin.devicesEndOthers.handler(async ({ context, errors }) => {
    const me = caller(context);
    if (!me) throw errors.UNAUTHENTICATED();
    if (me.session.supportStaffId) throw errors.FORBIDDEN();
    // Without the session's own token every session would end, this one too: refuse instead.
    const keep = me.session.token;
    if (!keep) throw errors.UNAUTHENTICATED();
    const ended = await platformApi().signin_sessions_end_others(me.user.id, keep);
    return { ended };
  }),

  policyGet: impl.signin.policyGet.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    const editable = t.features.includes(FEATURE_SIGNIN_POLICY);
    const row = await storedRow(t);
    if (!editable && !row) throw errors.NOT_FOUND();
    const situation = await situationOf(t, row);
    const policy = row
      ? fromRow(row)
      : fromEffective(
          effectivePolicy(null, situation.features, situation.deployed, situation.facts),
        );
    return {
      policy,
      isDefault: row === null,
      version: row?.version ?? 0,
      editable,
      available: situation.available,
    };
  }),

  policySet: impl.signin.policySet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      assertFreshAdmin(t);
      const row = await storedRow(t);
      const current = row?.version ?? 0;
      if (input.version !== current) throw new StaleVersion();
      const situation = await situationOf(t, row);

      // A caller from before company sign-on names neither field: nobody is required, nobody exempt.
      const wanted: PolicyInput = {
        ...input.policy,
        methods: [...new Set(input.policy.methods)],
        ssoRequired: input.policy.ssoRequired ?? false,
        breakGlassUserId: input.policy.breakGlassUserId ?? null,
      };
      const issues = policyIssues(wanted, situation.available, situation.deployed);
      // Without `signin.sso` a connection serves only a rule that relies on it: as one method of
      // several it would be saved and not accepted.
      if (
        wanted.methods.includes(SSO_METHOD) &&
        !situation.features.includes(FEATURE_SSO) &&
        !reliesOnSso(toRow(wanted)) &&
        !issues.some((i) => i.code === 'method_unavailable')
      ) {
        issues.push({ path: 'policy.methods', code: 'method_unavailable' });
      }
      const exempt = wanted.breakGlassUserId;
      if (
        exempt !== null &&
        !(USER_ID.test(exempt) && (await isMember(t.tenant.id, exempt, t.auth)))
      ) {
        issues.push({ path: 'policy.breakGlassUserId', code: 'unknown_member' });
      }
      if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
      const { features, deployed, facts } = situation;
      const next = effectivePolicy(toRow(wanted), features, deployed, facts);
      // The caller's own session must satisfy the new policy (support sessions are outside it):
      // an administrator signs in the new way first and cannot lock themselves out.
      const own = t.session.methods ?? NULL_METHODS;
      if (!t.session.supportStaffId && !satisfies(next, own, t.user)) {
        throw errors.VALIDATION({
          data: { issues: [{ path: 'policy.methods', code: 'own_session' }] },
        });
      }
      const keepToken = t.session.token ?? null;

      if (input.dryRun) {
        const count = await applyEffective(t.tenant.id, next, keepToken, true);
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
            `select ${ROW_COLUMNS} from tenant.signin_policy where tenant_id = $1::uuid for update`,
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
            wanted.ssoRequired,
            wanted.breakGlassUserId,
          ];
          const stored = old
            ? await tx.query<{ version: number }>(
                `update tenant.signin_policy
                    set methods = $2::text[], second_factor = $3, idle_minutes = $4,
                        remember_idle_days = $5, absolute_hours = $6, updated_by = $7::uuid,
                        sso_required = $8, break_glass_user_id = $9::uuid,
                        updated_at = now(), version = version + 1
                  where tenant_id = $1::uuid
                  returning version`,
                values,
              )
            : await tx.query<{ version: number }>(
                `insert into tenant.signin_policy
                   (tenant_id, methods, second_factor, idle_minutes, remember_idle_days,
                    absolute_hours, updated_by, sso_required, break_glass_user_id, version,
                    updated_at)
                 values ($1::uuid, $2::text[], $3, $4, $5, $6, $7::uuid, $8, $9::uuid, 1, now())
                 on conflict (tenant_id) do nothing
                 returning version`,
                values,
              );
          // A first policy written by someone else meanwhile: the caller's version is stale.
          const version = stored[0]?.version;
          if (version === undefined) throw new StaleVersion();
          return { version, old: old ? fromRow(old) : null, new: wanted };
        },
        audit: (result) => auditOf(result.old, result.new),
        events: (result) => [
          { topic: 'signin.policy_changed', payload: { version: result.version } },
        ],
      });

      forgetSigninPolicy(t.tenant.id);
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

  policyLoosen: impl.signin.policyLoosen.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const row = await storedRow(t);
      if (!row) throw errors.NOT_FOUND();
      assertFreshAdmin(t);
      if (input.version !== row.version) throw new StaleVersion();
      const why = reasonGiven(t, input.reason);
      if ('issue' in why) throw errors.VALIDATION({ data: { issues: [why.issue] } });
      const drop = [...new Set(input.drop)];
      // The row is at this version, so what changes nothing now changes nothing in the transaction.
      const before = fromRow(row);
      // The features the sign-in itself asks: what a billing state takes from the request's stops no
      // connection.
      const { deps, facts } = await situationOf(t, row);
      const held = await tenantFeaturesOf(t.tenant.id, deps);
      const ssoByRule = facts.ssoActive && !held.includes(FEATURE_SSO);
      if (JSON.stringify(loosened(before, drop, ssoByRule)) === JSON.stringify(before)) {
        return { version: row.version };
      }
      const written = await commitChange(t.db, {
        actor: t.actor,
        action: 'signin.policy_set',
        object: { kind: 'signin_policy', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const [found] = await tx.query<StoredRow>(
            `select ${ROW_COLUMNS} from tenant.signin_policy where tenant_id = $1::uuid for update`,
            [tx.tenantId],
          );
          if (found?.version !== input.version) throw new StaleVersion();
          const old = fromRow(found);
          const next = loosened(old, drop, ssoByRule);
          await tx.query(
            `update tenant.signin_policy
                set methods = $2::text[], second_factor = $3, idle_minutes = $4,
                    remember_idle_days = $5, absolute_hours = $6, updated_by = $7::uuid,
                    sso_required = $8, updated_at = now(), version = version + 1
              where tenant_id = $1::uuid`,
            [
              tx.tenantId,
              next.methods,
              next.secondFactor,
              next.idleMinutes,
              next.rememberIdleDays,
              next.absoluteHours,
              t.user.id,
              next.ssoRequired,
            ],
          );
          return { version: found.version + 1, old, new: next };
        },
        audit: (result) => ({ ...auditOf(result.old, result.new), loosened: drop, ...why }),
        // Not `signin.policy_changed`: its handler applies the policy, and loosening applies none.
        events: (result) => [
          { topic: 'signin.policy_loosened', payload: { version: result.version } },
        ],
      });
      forgetSigninPolicy(t.tenant.id);
      return { version: written.version };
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
