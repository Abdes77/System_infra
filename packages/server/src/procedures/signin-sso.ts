// `signin.domainAdd`, `signin.domainCheck` and `signin.domainRemove` (docs/design/part-12.md 2.17
// and 4.3; step T12ES05), merged into the `signin` implementation (`./index.ts`). The request path
// has checked the grant `manageMembers`; the feature is `core` in the meta and the handler answers
// `NOT_FOUND` unless the tenant holds `signin.sso` or `signin.scim` (`../sso/features.ts`). Each
// needs a sign-in no older than 15 minutes (`SIGNIN_REQUIRED`, `reason: 'fresh'`). The rules, the
// store and the DNS check are `../sso/domains.ts`.
//
// Without the keys, what is saved stays (J-3): a tenant that still has a connection or a domain may
// read, check and remove it; adding a domain and saving a connection are locked.
//
// `signin.ssoList`, `signin.ssoSave` and `signin.ssoRemove` (2.16, 4.3; step T12ES06a): the save has
// the feature `signin.sso` in its meta, the other two `core` and the rule above; the two writes need
// the same fresh sign-in, and a support session saves no connection (`FORBIDDEN`), though it may
// remove one. The rules and the store are `../sso/connections.ts`; the default roles go through the role check of
// `members.setRoles`.
//
// `signin.scimTokens`, `signin.scimTokenCreate` and `signin.scimTokenRevoke` (2.21, 4.3; step
// T12ES11) have the feature `signin.scim` in their meta; the two writes need the same fresh
// sign-in, and a support session makes no token (`FORBIDDEN`). The rules and the store are
// `../scim/tokens.ts`.
//
// `signin.directoryGroups`, `signin.directoryMapGet` and `signin.directoryMapSet` (2.22, 4.3; step
// T12ES13): the same feature, and a fresh sign-in for the write. The rules, the store and what a map
// does to the members are `../scim/mapping.ts`; the roles go through the role check of
// `members.setRoles`.
//
// Nobody hands out this way what they do not hold (the delegation rule of `members.*`, 2.13;
// `../delegation.ts`), `exceeds_own_rights` at `roleIds.<role id>`: the default roles of a connection
// saved with roles or active; every role a new map gives or takes (the first role of a map takes
// every role anybody holds: from then on the directory decides the roles of whoever it names, now or
// later); and, for a token, every role the map gives, since whoever holds the token says who is in
// the groups, and every role anybody of the workspace holds, since whoever holds the token can take
// each of them (it deactivates its holder, or names them as a user of the directory while the map
// decides roles). So a lesser admin strips and removes nobody greater through a token of their own,
// as `members.remove` refuses it.
import { ValidationError, type ValidationIssue } from '@erp/db';
import { assertFreshSignIn, SIGNIN_FRESH_SECONDS } from '../auth/index.ts';
import { coverageOf, type Delegation } from '../delegation.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  heldRoles,
  listDirectoryGroups,
  type MapEntry,
  readDirectoryMap,
  recomputeMembers,
  saveDirectoryMap,
} from '../scim/mapping.ts';
import {
  createScimToken,
  listScimTokens,
  revokeScimToken,
  ScimTokenNotFound,
  ScimTokenRefused,
} from '../scim/tokens.ts';
import {
  activeHosts,
  connectionView,
  listSsoConnections,
  removeSsoConnection,
  SsoConnectionNotFound,
  SsoConnectionRefused,
  SsoConnectionStale,
  saveSsoConnection,
  scimBaseUrls,
} from '../sso/connections.ts';
import {
  addDomain,
  findDomain,
  listDomains,
  markFound,
  normaliseDomain,
  recordFound,
  recordOf,
  removeDomain,
  SsoDomainRefused,
  verifiedDomains,
} from '../sso/domains.ts';
import {
  DOMAIN_FEATURES,
  FEATURE_SSO,
  FeatureOff,
  holdsAnyFeature,
  requireAnyFeature,
} from '../sso/features.ts';
import { impl } from './base.ts';
import { checkRoles, knownRoles } from './members.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

type Context = Parameters<typeof tenantContext>[0];

/** The tenant's context after the feature gate and the step-up, in this order. */
function gated(context: Context): TenantContext {
  requireAnyFeature(tenantContext(context), DOMAIN_FEATURES);
  return freshContext(context);
}

/** Answers `NOT_FOUND` unless the tenant holds one of `keys` or still has a connection or a domain. */
async function assertKept(t: TenantContext, keys: readonly string[]): Promise<void> {
  if (holdsAnyFeature(t.features, keys)) return;
  const [connections, domains] = await Promise.all([listSsoConnections(t.db), listDomains(t.db)]);
  if (connections.length === 0 && domains.length === 0) requireAnyFeature(t, keys);
}

/** As `gated`, also open to a tenant without the keys that still has something to look at. */
async function gatedOrKept(context: Context, keys = DOMAIN_FEATURES): Promise<TenantContext> {
  await assertKept(tenantContext(context), keys);
  return freshContext(context);
}

/** The tenant's context after the step-up alone (the meta of the procedure names the feature). */
function freshContext(context: Context): TenantContext {
  const t = tenantContext(context);
  // An absent sign-in time (a context without a sign-in) is stale.
  assertFreshSignIn(
    { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
    SIGNIN_FRESH_SECONDS,
  );
  return t;
}

/** Runs a handler; the gate's and the rules' errors become the contract's errors. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof FeatureOff) throw raise.NOT_FOUND?.();
    if (error instanceof SsoConnectionNotFound) throw raise.NOT_FOUND?.();
    if (error instanceof ScimTokenNotFound) throw raise.NOT_FOUND?.();
    if (error instanceof SsoConnectionStale) {
      throw raise.CONFLICT?.({ data: { reason: 'version' } });
    }
    if (
      error instanceof ValidationError ||
      error instanceof SsoDomainRefused ||
      error instanceof SsoConnectionRefused ||
      error instanceof ScimTokenRefused
    ) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

/**
 * Refuses a map that names a role the tenant's configuration does not define (`unknown_target`), and
 * one where the roles of a directory group may not be given to a member, by the check of
 * `members.setRoles`.
 */
function checkRoleTargets(
  t: TenantContext,
  delegation: Delegation,
  entries: readonly MapEntry[],
  errors: unknown,
): void {
  const byGroup = new Map<string, string[]>();
  const unknown: ValidationIssue[] = [];
  entries.forEach(({ groupId, targetKind, targetId }, i) => {
    if (targetKind !== 'role') return;
    byGroup.set(groupId, [...(byGroup.get(groupId) ?? []), targetId]);
    if (knownRoles(t, [targetId]).issues.length > 0) {
      unknown.push({ path: `entries.${i}.targetId`, code: 'unknown_target' });
    }
  });
  if (unknown.length > 0) throw new ValidationError(unknown);
  for (const roleIds of byGroup.values()) checkRoles(t, delegation, roleIds, errors);
}

/**
 * Whether the configuration still defines the role for members; a map may name one that is gone, or
 * whose id is a portal role by now, which gives nothing (`recomputeMembers`).
 */
const givesRole = (t: TenantContext, delegation: Delegation, id: string): boolean =>
  knownRoles(t, [id]).issues.length === 0 && !delegation.portalRoles.has(id);

/**
 * The delegation rule as published, with `assertCovers`, which throws `exceeds_own_rights` for each
 * role given or taken that the member `t` is of does not cover.
 */
async function coverage(t: TenantContext) {
  const { delegation, uncovered } = await coverageOf(t.db, t.user.id);
  const assertCovers = ({
    given = [],
    taken = [],
  }: {
    given?: readonly string[];
    taken?: readonly string[];
  }) => {
    // Asked one by one: a role moved from one group to another is given and taken.
    const issues = [
      ...uncovered({ before: [], after: given }),
      ...uncovered({ before: taken, after: [] }),
    ];
    const byPath = new Map(issues.map((issue) => [issue.path, issue]));
    if (byPath.size > 0) throw new ValidationError([...byPath.values()]);
  };
  return { delegation, assertCovers };
}

export const signinCompany = {
  domainAdd: impl.signin.domainAdd.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = gated(context);
      const added = await addDomain(t.db, t.actor, input.domain);
      return { domain: added.domain, record: added.record, verifiedAt: null };
    }),
  ),

  domainCheck: impl.signin.domainCheck.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = await gatedOrKept(context);
      const domain = normaliseDomain(input.domain);
      const row = await findDomain(t.db, domain);
      if (!row) throw (errors as Raise).NOT_FOUND?.();
      // A row removed, or removed and added again, during the lookup is not the one found.
      const found =
        (await recordFound(row.domain, row.token)) && (await markFound(t.db, t.actor, row));
      const after = await findDomain(t.db, domain);
      if (!after) throw (errors as Raise).NOT_FOUND?.();
      return { domain, verifiedAt: after.verifiedAt?.toISOString() ?? null, found };
    }),
  ),

  domainRemove: impl.signin.domainRemove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = await gatedOrKept(context);
      const domain = normaliseDomain(input.domain);
      if (!(await findDomain(t.db, domain))) throw (errors as Raise).NOT_FOUND?.();
      if (!(await removeDomain(t.db, t.actor, domain))) throw (errors as Raise).NOT_FOUND?.();
      return { domain };
    }),
  ),

  ssoList: impl.signin.ssoList.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    const editable = t.features.includes(FEATURE_SSO);
    const [connections, domains, hosts] = await Promise.all([
      listSsoConnections(t.db),
      listDomains(t.db),
      activeHosts(t.tenant.id),
    ]);
    if (!editable && connections.length === 0 && domains.length === 0) throw errors.NOT_FOUND();
    const verified = domains.filter((d) => d.verifiedAt !== null).map((d) => d.domain);
    return {
      editable,
      connections: connections.map((c) => connectionView(c, hosts, verified)),
      domains: domains.map((d) => ({
        domain: d.domain,
        record: recordOf(d.domain, d.token),
        verifiedAt: d.verifiedAt?.toISOString() ?? null,
        lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
      })),
      hosts,
      scimBaseUrls: scimBaseUrls(hosts),
    };
  }),

  ssoSave: impl.signin.ssoSave.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      // A support session ends after an hour; an identity provider its staff member names does not.
      if (tenantContext(context).actor.staffId) throw errors.FORBIDDEN();
      const t = freshContext(context);
      const { delegation, assertCovers } = await coverage(t);
      const saved = await saveSsoConnection(t.db, t.actor, input, (ids) => {
        const given = checkRoles(t, delegation, ids, errors);
        assertCovers({ given });
        return given;
      });
      const [hosts, verified] = await Promise.all([
        activeHosts(t.tenant.id),
        verifiedDomains(t.db),
      ]);
      return connectionView(saved, hosts, verified);
    }),
  ),

  ssoRemove: impl.signin.ssoRemove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = await gatedOrKept(context, [FEATURE_SSO]);
      await removeSsoConnection(t.db, t.actor, input.id);
      return { id: input.id };
    }),
  ),

  scimTokens: impl.signin.scimTokens.handler(async ({ context }) => {
    const t = tenantContext(context);
    const tokens = await listScimTokens(t.db);
    return {
      tokens: tokens.map((token) => ({
        ...token,
        createdAt: token.createdAt.toISOString(),
        lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
        revokedAt: token.revokedAt?.toISOString() ?? null,
      })),
    };
  }),

  scimTokenCreate: impl.signin.scimTokenCreate.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      // A support session ends after an hour; the token its staff member would see does not.
      if (tenantContext(context).actor.staffId) throw errors.FORBIDDEN();
      const t = freshContext(context);
      const map = await readDirectoryMap(t.db);
      const given = map.filter((e) => e.targetKind === 'role').map((e) => e.targetId);
      // What the token's holder can give (the map) and take (whatever anybody holds).
      const { delegation, assertCovers } = await coverage(t);
      assertCovers({
        given: [...new Set(given)].filter((id) => givesRole(t, delegation, id)),
        taken: await heldRoles(t.db),
      });
      return createScimToken(t.db, t.actor, input.name);
    }),
  ),

  scimTokenRevoke: impl.signin.scimTokenRevoke.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = freshContext(context);
      const revoked = await revokeScimToken(t.db, t.actor, input.id);
      return { id: revoked.id, revokedAt: revoked.revokedAt.toISOString() };
    }),
  ),

  directoryGroups: impl.signin.directoryGroups.handler(async ({ context }) => ({
    groups: await listDirectoryGroups(tenantContext(context).db),
  })),

  directoryMapGet: impl.signin.directoryMapGet.handler(async ({ context }) => ({
    entries: await readDirectoryMap(tenantContext(context).db),
  })),

  directoryMapSet: impl.signin.directoryMapSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = freshContext(context);
      const { delegation, assertCovers } = await coverage(t);
      const entries = await saveDirectoryMap(
        t.db,
        t.actor,
        input.entries,
        (wanted) => checkRoleTargets(t, delegation, wanted, errors),
        assertCovers,
      );
      await recomputeMembers(t.db, t.actor, 'all', { auth: t.auth });
      return { entries };
    }),
  ),
};
