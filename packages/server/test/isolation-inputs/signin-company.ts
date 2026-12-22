// Isolation inputs of the verified-domain procedures `signin.domainAdd`, `domainCheck` and
// `domainRemove` (docs/design/part-12.md 2.17; T12ES05). The domain carries a tenant's mark
// (its subdomain), so the call that swaps B's mark in names a domain A does not have: a plain
// NOT_FOUND for `domainCheck` and `domainRemove`, and nothing of B is read or changed. `domainAdd`
// has no swap case: it would succeed for A and say nothing of B. The lookup is the injected fake
// (no live DNS), which finds no record; `prepare` adds A's own domain for the calls that need one.
//
// The connection procedures `signin.ssoList`, `ssoSave` and `ssoRemove` (2.16, 4.3; T12ES06a): the
// world gives each tenant one OIDC connection (`ssoConnectionId`, a draft, so no issuer is asked).
// `ssoSave` and `ssoRemove` swap in B's id: a plain NOT_FOUND, nothing of B changes. The input of
// `ssoSave` holds the version `prepare` read last; `ssoRemove` comes after it.
//
// The directory token procedures `signin.scimTokens`, `scimTokenCreate` and `scimTokenRevoke` (2.21,
// 4.3; T12ES11): the world gives each tenant one token (`scimTokenId`). `scimTokenRevoke` swaps in
// B's id: a plain NOT_FOUND, nothing of B changes. A tenant holds at most two, so a repeated
// `scimTokenCreate` answers 422 (`too_many_tokens`).
//
// The directory map, `signin.directoryGroups`, `directoryMapGet` and `directoryMapSet` (2.22, 4.3;
// T12ES13): the world gives each tenant one directory group without members (`directoryGroupId`).
// `directoryMapSet` maps it to a role, a unit and a user group; B's group, role, unit or user group in
// place of A's is refused (`unknown_group`, `unknown_target`) and neither map changes.
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const domainOf = (t: TenantIds): string => `corp.${t.subdomain}.example.com`;

const own: ProcedureEntry = {
  input: (t) => ({ domain: domainOf(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    setSsoTxtResolverForTests(async () => []);
    // A repeat answers 422 (`duplicate`), which is fine: the domain is there.
    await call('signin.domainAdd', { domain: domainOf(t) });
  },
};

/** The stored version of A's connection, read by `prepare` before the valid call of `ssoSave`. */
let version = 1;

const ssoSave: ProcedureEntry = {
  input: (t) => ({
    id: t.ssoConnectionId,
    version,
    protocol: 'oidc',
    name: `${t.subdomain} sign-on, renamed`,
    status: 'draft',
    defaultRoleIds: [],
  }),
  swap: { ssoConnectionId: 'ssoConnectionId' },
  prepare: async (call, t) => {
    // `call` answers the whole answer, as `callAs` does; the type names only the status.
    const answer = (await call('signin.ssoList')) as {
      status: number;
      data?: { connections?: { id: string; version: number }[] };
    };
    version = answer.data?.connections?.find((c) => c.id === t.ssoConnectionId)?.version ?? 1;
  },
};

export const procedures: ProcedureInputs = {
  'signin.domainAdd': {
    input: (t) => ({ domain: domainOf(t) }),
    swap: {},
    valid: [200, 422],
  },
  'signin.domainCheck': own,
  'signin.domainRemove': own,
  'signin.ssoList': { input: () => undefined, swap: {} },
  'signin.ssoSave': ssoSave,
  'signin.ssoRemove': {
    input: (t) => ({ id: t.ssoConnectionId }),
    swap: { ssoConnectionId: 'ssoConnectionId' },
  },
  'signin.scimTokens': { input: () => undefined, swap: {} },
  'signin.scimTokenCreate': {
    input: (t) => ({ name: `${t.subdomain} directory, second` }),
    swap: {},
    valid: [200, 422],
  },
  'signin.scimTokenRevoke': {
    input: (t) => ({ id: t.scimTokenId }),
    swap: { scimTokenId: 'scimTokenId' },
  },
  'signin.directoryGroups': { input: () => undefined, swap: {} },
  'signin.directoryMapGet': { input: () => undefined, swap: {} },
  'signin.directoryMapSet': {
    input: (t) => ({
      entries: [
        { groupId: t.directoryGroupId, targetKind: 'role', targetId: t.roleId },
        { groupId: t.directoryGroupId, targetKind: 'org_unit', targetId: t.orgUnitId },
        { groupId: t.directoryGroupId, targetKind: 'user_group', targetId: t.groupId },
      ],
    }),
    swap: {
      directoryGroupId: 'directoryGroupId',
      roleId: 'roleId',
      orgUnitId: 'orgUnitId',
      groupId: 'groupId',
    },
  },
};
