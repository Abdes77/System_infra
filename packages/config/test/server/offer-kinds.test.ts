// The kinds of record a tenant's offer names, as an input of `loadAccess`, `loadPortalAccess` and
// `loadLinkAccess` (TOF1S07a; docs/design/part-42.md 4.4): the policy and the configuration follow
// them, a kept configuration belongs to one list only, and without a list nothing differs.
import { newId } from '@erp/db/id';
import type { RoleCache } from '@erp/permissions/server';
import type { AccessPolicy, TypePolicy } from '@erp/records/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type ResolvedConfig, resolveConfig } from '../../src/index.ts';
import {
  loadAccess,
  loadConfigInput,
  loaderStats,
  loadLinkAccess,
  loadPortalAccess,
  type PreviewOptions,
  type RecordTypeKeys,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import { resolvedKey } from '../../src/server/loader.ts';
import { purgeTenants, type Tenant, tenantWith } from '../contract/helpers.ts';
import {
  ACCOUNT,
  adds,
  baseObjects,
  CLERK,
  CUSTOMER,
  docOf,
  draftOps,
  en,
  entry,
  INVOICE,
  page,
  portalRole,
  publishOps,
  ruleAllowsIn,
  TICKET,
  updates,
} from './portal-support.ts';

const FEATURES = ['core', 'portal', 'portal.links'];
const [CLERK_USER, ANN, ANNS_ACCOUNT] = [newId(), newId(), newId()];
const roles: RoleCache = {
  get: async (_db, userId) => (userId === CLERK_USER ? [CLERK] : []),
  clear: () => undefined,
};
/** A link's role: one account, shown on a page that takes it. */
const [SHARED, SHARED_PAGE] = [newId(), newId()];

let t: Tenant;
const member = (recordTypes?: RecordTypeKeys, preview?: PreviewOptions) =>
  loadAccess({
    tenantId: t.tenantId,
    user: { id: CLERK_USER },
    features: FEATURES,
    roles,
    ...(recordTypes === undefined ? {} : { recordTypes }),
    ...(preview === undefined ? {} : { preview }),
  });
const person = (recordTypes?: RecordTypeKeys) =>
  loadPortalAccess({
    tenantId: t.tenantId,
    portalUser: { id: ANN, recordId: ANNS_ACCOUNT, roleIds: [CUSTOMER] },
    features: FEATURES,
    ...(recordTypes === undefined ? {} : { recordTypes }),
  });

const bytes = (value: unknown) => JSON.stringify(value);
/** The types a configuration says records can be added to, and those it says can be changed. */
const open = (config: ResolvedConfig, action: 'create' | 'update') =>
  config.recordTypes
    .filter((type) => type.access[action].allow)
    .map((type) => type.id)
    .sort();
const openIn = (policy: AccessPolicy, action: keyof Pick<TypePolicy, 'create' | 'update'>) =>
  Object.entries(policy.types)
    .filter(([, type]) => type[action].allow)
    .map(([id]) => id)
    .sort();
const ALL = [ACCOUNT, INVOICE, TICKET].sort();

beforeAll(async () => {
  t = await tenantWith(
    docOf(
      ...baseObjects,
      portalRole(
        SHARED,
        'x_shared',
        {
          [ACCOUNT]: {
            read: {
              allow: true,
              when: {
                v: 1,
                root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
              },
            },
          },
        },
        { homePageId: SHARED_PAGE },
      ),
      page(SHARED_PAGE, 'x_shared_page', {
        roles: [SHARED],
        params: [{ name: 'account', type: 'id', required: true }],
      }),
    ),
    [],
  );
});
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('without a list', () => {
  it('absent, undefined and null are one: the key and the answer of before, byte for byte', async () => {
    const plain = await member();
    const none = await member(null);
    expect(none.config).toBe(plain.config);
    expect(none.policy).toEqual(plain.policy);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
    const { layers, doc } = await loadConfigInput(t.tenantId);
    expect(bytes(plain.config)).toBe(
      bytes(resolveConfig({ layers, doc, features: FEATURES }, [CLERK], { id: CLERK_USER })),
    );
    expect(openIn(plain.policy, 'create')).toEqual(ALL);

    const given = ['t', 3, 'members', ['b', 'a', 'a'], ['r2', 'r1']] as const;
    const before = '["t",3,"members",["a","b"],["r1","r2"]]';
    expect(resolvedKey(...given, undefined)).toBe(before);
    expect(resolvedKey(...given, undefined, null)).toBe(before);
    expect(resolvedKey(...given, 'shape', null)).toBe(`${before.slice(0, -1)},"shape"]`);
  });
});

describe('with a list', () => {
  it('a member adds and changes the listed kinds only; the rest is read and deleted', async () => {
    const { config, policy } = await member(['x_account']);
    for (const action of ['create', 'update'] as const) {
      expect(openIn(policy, action)).toEqual([ACCOUNT]);
      expect(open(config, action)).toEqual([ACCOUNT]);
    }
    expect(config.recordTypes.map((type) => type.id).sort()).toEqual(ALL);
    for (const id of ALL) {
      expect(policy.types[id]?.read).toEqual({ allow: true });
      expect(policy.types[id]?.delete).toEqual({ allow: true });
    }
  });

  it('two lists give two configurations and never one kept answer, in either order', async () => {
    for (const order of [
      [['x_account'], ['x_invoice'], null],
      [null, ['x_invoice'], ['x_account']],
    ]) {
      resetLoaderCaches();
      for (const list of [...order, ...order]) {
        const { config } = await member(list);
        const expected = list === null ? ALL : [list[0] === 'x_account' ? ACCOUNT : INVOICE];
        expect(open(config, 'create')).toEqual(expected);
      }
      expect(loaderStats()).toEqual({ resolved: 3, hits: 3 });
    }
  });

  it('the order of a list and a kind named twice make no other list', async () => {
    const one = await member(['x_account', 'x_ticket']);
    const two = await member(['x_ticket', 'x_account', 'x_ticket']);
    expect(two.config).toBe(one.config);
    const given = ['t', 3, 'members', ['a'], ['r']] as const;
    expect(resolvedKey(...given, undefined, ['b', 'a', 'b'])).toBe(
      '["t",3,"members",["a"],["r"],null,["a","b"]]',
    );
  });

  it('no list shares a key with a shape, whatever their text', () => {
    const given = ['t', 3, 'members', ['a'], ['r']] as const;
    const keys = [
      resolvedKey(...given, undefined),
      resolvedKey(...given, undefined, []),
      resolvedKey(...given, '[]'),
      resolvedKey(...given, '[]', []),
      resolvedKey(...given, 'null', []),
      resolvedKey(...given, undefined, ['[]']),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('an empty list, and one of keys the tenant has no type for, open nothing', async () => {
    for (const list of [[], ['unknown_kind'], [ACCOUNT]]) {
      const { config, policy } = await member(list);
      expect(openIn(policy, 'create')).toEqual([]);
      expect(open(config, 'create')).toEqual([]);
      expect(open(config, 'update')).toEqual([]);
    }
  });

  it('a renamed type stays the kind it is', async () => {
    await publishOps(
      t,
      updates(ACCOUNT, {
        ...(baseObjects[0]?.body as Record<string, unknown>),
        name: en('Somebody'),
        pluralName: en('Somebodies'),
      }),
    );
    const { config } = await member(['x_account']);
    expect(open(config, 'create')).toEqual([ACCOUNT]);
    expect(config.recordTypes.find((type) => type.id === ACCOUNT)?.name).toEqual(en('Somebody'));
  });

  it('a portal user is held to it, in the policy and in the configuration', async () => {
    const all = await person();
    expect(openIn(all.policy, 'create')).toEqual([TICKET]);
    const listed = await person(['x_ticket']);
    expect(listed.policy).toEqual(all.policy);
    const other = await person(['x_account']);
    expect(openIn(other.policy, 'create')).toEqual([]);
    expect(openIn(other.policy, 'update')).toEqual([]);
    expect(open(other.config, 'create')).toEqual([]);
    expect(other.policy.types[TICKET]?.read).toEqual(all.policy.types[TICKET]?.read);
    expect(loaderStats()).toEqual({ resolved: 3, hits: 0 });
    expect((await person()).config).toBe(all.config);
    expect((await person(['x_account'])).config).toBe(other.config);
  });

  it('a public link reads what it read and writes nothing', async () => {
    const link = { id: newId(), typeId: ACCOUNT, recordId: newId(), roleId: SHARED };
    const load = (recordTypes: RecordTypeKeys) =>
      loadLinkAccess({
        tenantId: t.tenantId,
        features: FEATURES,
        link,
        creatorRoleIds: [CLERK],
        ruleAllows: ruleAllowsIn(t.tenantId),
        recordTypes,
      });
    const before = await load(null);
    const within = await load(['x_invoice']);
    if (!before.ok || !within.ok) throw new Error('the link shows nothing');
    expect(within.access.policy).toEqual(before.access.policy);
    expect(within.access.config).toEqual(before.access.config);
    expect(openIn(within.access.policy, 'create')).toEqual([]);
  });

  it('a preview is held to it: of the draft, of its pages, and as roles', async () => {
    const DRAFTED = newId();
    await draftOps(
      t,
      adds(entry(DRAFTED, 'role', 'x_second', { name: en('Second'), grants: {}, rules: {} })),
    );
    const previews: PreviewOptions[] = [
      { stack: 'full', readOnly: false },
      { stack: 'pages', readOnly: false },
      { stack: 'full', readOnly: false, asRoles: [CUSTOMER] },
    ];
    for (const preview of previews) {
      const { config, drawn, policy } = await member(['x_invoice'], preview);
      const expected = preview.asRoles ? [] : [INVOICE];
      expect(openIn(policy, 'create')).toEqual(expected);
      expect(open(config, 'create')).toEqual(expected);
      expect(open(drawn ?? config, 'create')).toEqual(expected);
    }
    expect(loaderStats().hits).toBe(0);
  });
});
