// The cache of resolved configurations in `loadAccess` (T04S08; docs/design/part-04.md 4.1, 4.2):
// the key (tenant, version, features, held roles), the bypass for every preview, the limits
// (500 entries, 2 MB), the freeze, and KF9d (two requests of one role set resolve once).
import { newId } from '@erp/db/id';
import type { RoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resolveConfig } from '../../src/index.ts';
import {
  applyDraftOps,
  type ConfigDoc,
  type DraftOp,
  getDraft,
  loadAccess,
  loadConfigInput,
  loaderStats,
  type PreviewOptions,
  publish,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import {
  CRM,
  id,
  publishFixtures,
  purgeTenants,
  type Tenant,
  tenantWith,
  userActor,
} from '../contract/helpers.ts';
import { KF9_FULL, KF9_OBJECTS, KF9_ROLES } from './sizes.ts';

const ADMIN = id('501');
const SALES = id('502');
const FEATURES = ['core'];
const FULL: PreviewOptions = { stack: 'full', readOnly: false };
const PINS = [{ templateId: CRM, version: 1 }];
const en = (text: string) => ({ en: text });

/** A role cache that knows the roles of each user as given, for any tenant. */
function rolesOf(table: Record<string, string[]>): RoleCache {
  return { get: async (_db, userId) => [...(table[userId] ?? [])], clear: () => undefined };
}

const pageEntry = (
  key: string,
  text: string,
  extra: Record<string, unknown> = {},
  settingsText = text,
) => ({
  id: newId(),
  kind: 'page' as const,
  key,
  rev: 1,
  body: {
    title: en(text),
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(settingsText) } },
    ...extra,
  },
});
const docWith = (...pages: ReturnType<typeof pageEntry>[]): ConfigDoc =>
  ({ schemaVersion: 1, objects: pages }) as unknown as ConfigDoc;
const addOp = (entry: ReturnType<typeof pageEntry>): DraftOp =>
  ({
    op: 'add',
    object: { id: entry.id, kind: entry.kind, key: entry.key, body: entry.body },
  }) as DraftOp;

async function publishOps(t: Tenant, ops: DraftOp[]): Promise<number> {
  const draft = await getDraft(t.db);
  if (!draft) throw new Error('not provisioned');
  const after = await applyDraftOps(t.db, userActor, { expectedRev: draft.rev, ops });
  return (
    await publish(t.db, userActor, { baseVersion: after.baseVersion, expectedRev: after.rev })
  ).version;
}
async function draftOps(t: Tenant, ops: DraftOp[]): Promise<void> {
  const draft = await getDraft(t.db);
  await applyDraftOps(t.db, userActor, { expectedRev: draft?.rev ?? 0, ops });
}

const U1 = newId();
const U2 = newId();
const U3 = newId();
const ROLE_TABLE = { [U1]: [ADMIN], [U2]: [ADMIN], [U3]: [SALES] };
const roles = rolesOf(ROLE_TABLE);
const ask = (
  t: Tenant,
  user: string,
  extra: { features?: string[]; preview?: PreviewOptions } = {},
) =>
  loadAccess({
    tenantId: t.tenantId,
    user: { id: user },
    features: extra.features ?? FEATURES,
    preview: extra.preview,
    roles,
  });
const text = (value: unknown) => JSON.stringify(value);

beforeAll(() => publishFixtures('crm-template-v1'));
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('the resolved-configuration cache', () => {
  it('two tenants on one template version with the same role ids never get each other result', async () => {
    const a = await tenantWith(docWith(pageEntry('x_page', 'SENTINEL-A-ONLY')), PINS);
    const b = await tenantWith(docWith(pageEntry('x_page', 'SENTINEL-B-ONLY')), PINS);
    for (const order of [
      [a, b, a, b],
      [b, a, b, a],
    ]) {
      resetLoaderCaches();
      for (const t of order) {
        const config = (await ask(t, U1)).config;
        const own = t === a ? 'SENTINEL-A-ONLY' : 'SENTINEL-B-ONLY';
        const other = t === a ? 'SENTINEL-B-ONLY' : 'SENTINEL-A-ONLY';
        expect(text(config)).toContain(own);
        expect(text(config)).not.toContain(other);
      }
      // Two tenants, two computations; the two repeated requests were answered from the cache.
      expect(loaderStats()).toEqual({ resolved: 2, hits: 2 });
    }
  });

  it('a preview is neither answered from the cache nor kept in it, in either order', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'PUBLISHED-TEXT')), PINS);
    await draftOps(t, [addOp(pageEntry('x_draft', 'DRAFT-TEXT'))]);
    // Published first, then the preview, then published again.
    const first = await ask(t, U1);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 0 });
    const preview = await ask(t, U1, { preview: FULL });
    expect(text(preview.config)).toContain('DRAFT-TEXT');
    expect(loaderStats()).toEqual({ resolved: 2, hits: 0 });
    const again = await ask(t, U1);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 1 });
    expect(text(first.config)).not.toContain('DRAFT-TEXT');
    expect(text(again.config)).not.toContain('DRAFT-TEXT');
    expect(again.config).toEqual(first.config);

    // The preview first: it keeps nothing, so the published request computes its own.
    resetLoaderCaches();
    for (const preview of [FULL, { stack: 'pages', readOnly: true } as const]) {
      const p = await ask(t, U1, { preview });
      expect(text(p.config)).toContain('DRAFT-TEXT');
    }
    const asRoles = await ask(t, U1, { preview: { ...FULL, asRoles: [SALES] } });
    expect(text(asRoles.config)).toContain('DRAFT-TEXT');
    expect(loaderStats()).toEqual({ resolved: 3, hits: 0 });
    const published = await ask(t, U1);
    expect(text(published.config)).not.toContain('DRAFT-TEXT');
    expect(loaderStats()).toEqual({ resolved: 4, hits: 0 });
    const second = await ask(t, U1, { preview: FULL });
    expect(text(second.config)).toContain('DRAFT-TEXT');
    expect(loaderStats().hits).toBe(0);
  });

  it('a preview without an open draft is not cached either', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'PUBLISHED-TEXT')), PINS);
    await ask(t, U1);
    await ask(t, U1, { preview: FULL });
    await ask(t, U1, { preview: FULL });
    expect(loaderStats()).toEqual({ resolved: 3, hits: 0 });
  });

  it('users with one role set share a result; another role set, feature set or version computes anew', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'SHARED-TEXT')), PINS);
    const one = await ask(t, U1);
    const two = await ask(t, U2);
    expect(two.config).toEqual(one.config);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
    // Another user, the same policy: what the user sees does not depend on who they are.
    expect(two.policy).toEqual(one.policy);

    await ask(t, U3);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 1 });
    await ask(t, U1, { features: ['core', 'other.feature'] });
    expect(loaderStats()).toEqual({ resolved: 3, hits: 1 });
    // The same features in another order, or twice, are the same set.
    await ask(t, U1, { features: ['other.feature', 'core', 'core'] });
    expect(loaderStats()).toEqual({ resolved: 3, hits: 2 });

    await publishOps(t, [addOp(pageEntry('x_next', 'NEXT-VERSION-TEXT'))]);
    const next = await ask(t, U1);
    expect(loaderStats()).toEqual({ resolved: 4, hits: 2 });
    expect(text(next.config)).toContain('NEXT-VERSION-TEXT');
    expect(text(one.config)).not.toContain('NEXT-VERSION-TEXT');
  });

  it('an assigned role that is not live, and the order of ids, do not change the key', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'SHARED-TEXT')), PINS);
    const table = rolesOf({
      [U1]: [ADMIN, SALES],
      [U2]: [SALES, ADMIN, newId()],
      [U3]: [ADMIN, SALES, newId(), newId()],
    });
    const run = (user: string) =>
      loadAccess({ tenantId: t.tenantId, user: { id: user }, features: FEATURES, roles: table });
    const [one, two, three] = [await run(U1), await run(U2), await run(U3)];
    expect(two.config).toEqual(one.config);
    expect(three.config).toEqual(one.config);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 2 });
    // A user without an id holds nothing and never shares the entry of one who holds roles.
    const nobody = await loadAccess({
      tenantId: t.tenantId,
      user: { id: null },
      features: FEATURES,
      roles: table,
    });
    expect(nobody.config.heldRoleIds).toEqual([]);
    expect(loaderStats().resolved).toBe(2);
    // It shares the entry of a user who holds no live role, and that entry holds what such a
    // user gets computed alone: nothing of the roles the others hold.
    const before = loaderStats().hits;
    const roleless = await loadAccess({
      tenantId: t.tenantId,
      user: { id: newId() },
      features: FEATURES,
      roles: rolesOf({}),
    });
    expect(loaderStats()).toEqual({ resolved: 2, hits: before + 1 });
    expect(roleless.config).toBe(nobody.config);
    expect(roleless.config.recordTypes).toEqual([]);
    expect(roleless.config.grants).not.toEqual(one.config.grants);
    const loaded = await loadConfigInput(t.tenantId);
    expect(roleless.config).toEqual(
      resolveConfig({ layers: loaded.layers, doc: loaded.doc, features: FEATURES }, [], {
        id: newId(),
      }),
    );
  });

  it('resolveConfig gives deep-equal results for two user ids with the same roles', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'SHARED-TEXT')), PINS);
    const loaded = await loadConfigInput(t.tenantId);
    const input = { layers: loaded.layers, doc: loaded.doc, features: FEATURES };
    for (const held of [[ADMIN], [SALES], [ADMIN, SALES], [], [ADMIN, newId()]]) {
      const x = resolveConfig(input, held, { id: newId() });
      const y = resolveConfig(input, held, { id: newId() });
      expect(y).toEqual(x);
    }
    expect(resolveConfig(input, [ADMIN], { id: newId() }).heldRoleIds).toEqual([ADMIN]);
    // The key holds no mark for a user without an id: such a user and a user who holds no live
    // role share one entry, so their results must be equal, whatever roles the first is given.
    const nobody = resolveConfig(input, [ADMIN, SALES], { id: null });
    expect(nobody).toEqual(resolveConfig(input, [], { id: newId() }));
    expect(nobody).toEqual(resolveConfig(input, [newId()], { id: newId() }));
  });

  it('entry 501 pushes out the least recently used', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'SHARED-TEXT')), PINS);
    const withKey = (n: number) => ask(t, U1, { features: ['core', `k${n}`] });
    for (let n = 0; n < 500; n += 1) await withKey(n);
    expect(loaderStats()).toEqual({ resolved: 500, hits: 0 });
    await withKey(0); // a hit: entry 0 is now the most recently used, entry 1 the oldest
    expect(loaderStats()).toEqual({ resolved: 500, hits: 1 });
    await withKey(500); // entry 501: pushes out entry 1
    expect(loaderStats()).toEqual({ resolved: 501, hits: 1 });
    await withKey(0);
    await withKey(2);
    await withKey(500);
    expect(loaderStats()).toEqual({ resolved: 501, hits: 4 });
    await withKey(1);
    expect(loaderStats()).toEqual({ resolved: 502, hits: 4 });
  });

  it('a result over 2 MB is not kept', async () => {
    const big = 'x'.repeat(100_000);
    const pages = Array.from({ length: 24 }, (_, i) =>
      pageEntry(`x_big_${i}`, `Big ${i}`, {}, big),
    );
    const t = await tenantWith(docWith(...pages), PINS);
    const one = await ask(t, U1);
    expect(JSON.stringify(one.config).length).toBeGreaterThan(2 * 1024 * 1024);
    const two = await ask(t, U1);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 0 });
    expect(two.config).toEqual(one.config);
  });

  it('a caller cannot change a kept result', async () => {
    const t = await tenantWith(docWith(pageEntry('x_page', 'SHARED-TEXT')), PINS);
    const one = (await ask(t, U1)).config;
    const snapshot = structuredClone(one);
    expect(Object.isFrozen(one)).toBe(true);
    expect(() => one.pages.push(one.pages[0] as never)).toThrow(TypeError);
    expect(() => one.heldRoleIds.push('x')).toThrow(TypeError);
    expect(() => {
      (one.pages[0] as { key: string }).key = 'changed';
    }).toThrow(TypeError);
    expect(() => {
      (one.pages[0]?.root as { type: string }).type = 'changed';
    }).toThrow(TypeError);
    expect(() => {
      (one.grants as Record<string, boolean>).customize = true;
    }).toThrow(TypeError);
    const two = (await ask(t, U2)).config;
    expect(two).toBe(one);
    expect(two).toEqual(snapshot);
    // What was kept shares nothing with the loaded documents: they stay as they were.
    const loaded = await loadConfigInput(t.tenantId);
    expect(Object.isFrozen(loaded.doc)).toBe(false);
  });
});

describe('views in the cached result (T09BS04, design part 9, 2.36)', () => {
  // On the CRM template: a role of the tenant that reads deals without their amount, a view of the
  // deals' titles and one of the sum of their amounts. The key (tenant, version, features, held
  // roles) holds everything a view's keep rule reads.
  const DEAL = id('102');
  const TITLE = id('202');
  const AMOUNT = id('203');
  const HIDER = newId();
  const TITLES = newId();
  const AMOUNTS = newId();
  const KEYED = ['core', 'views.core'];
  const doc = {
    schemaVersion: 2,
    objects: [
      {
        id: HIDER,
        kind: 'role',
        key: 'x_hider',
        rev: 1,
        body: {
          name: en('Hider'),
          grants: {},
          rules: { [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } } },
        },
      },
      {
        id: TITLES,
        kind: 'view',
        key: 'x_titles',
        rev: 1,
        body: {
          name: en('Titles'),
          typeId: DEAL,
          sort: [{ field: TITLE, dir: 'asc' }],
          columns: [TITLE, 'createdAt'],
        },
      },
      {
        id: AMOUNTS,
        kind: 'view',
        key: 'x_amounts',
        rev: 1,
        body: {
          name: en('Amounts'),
          typeId: DEAL,
          measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }],
        },
      },
    ],
  } as unknown as ConfigDoc;
  const [A1, A2, H1, H2] = [newId(), newId(), newId(), newId()];
  const ids = (config: { views?: { id: string }[] }) => config.views?.map((v) => v.id);

  it('two users with the same held roles and features share the views; views.core or a role changes them', async () => {
    const t = await tenantWith(doc, PINS);
    const table: Record<string, string[]> = {
      [A1]: [ADMIN],
      [A2]: [ADMIN],
      [H1]: [HIDER],
      [H2]: [HIDER],
    };
    const run = (user: string, features = KEYED) =>
      loadAccess({ tenantId: t.tenantId, user: { id: user }, features, roles: rolesOf(table) });

    const a1 = (await run(A1)).config;
    expect(ids(a1)).toEqual([AMOUNTS, TITLES]);
    expect((await run(A2)).config).toBe(a1);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });

    const h1 = (await run(H1)).config;
    expect(ids(h1)).toEqual([TITLES]);
    expect(text(h1.views)).not.toContain(AMOUNT);
    expect((await run(H2)).config).toBe(h1);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 2 });

    // views.core off: computed anew, and no view at all; on again: the kept result.
    const off = (await run(A1, FEATURES)).config;
    expect('views' in off).toBe(false);
    expect(loaderStats()).toEqual({ resolved: 3, hits: 2 });
    expect((await run(A1)).config).toBe(a1);
    expect(loaderStats()).toEqual({ resolved: 3, hits: 3 });

    // A2 now holds the hider role: the answer of that role set, never the admin's kept one.
    table[A2] = [HIDER];
    const moved = (await run(A2)).config;
    expect(moved).toBe(h1);
    expect(ids(moved)).toEqual([TITLES]);
    expect(loaderStats()).toEqual({ resolved: 3, hits: 4 });
    // Both roles: the amount is visible through the admin role, so both views.
    table[A2] = [HIDER, ADMIN];
    expect(ids((await run(A2)).config)).toEqual([AMOUNTS, TITLES]);
    expect(loaderStats().resolved).toBe(4);
  });
});

/** A document of `n` objects of the tenant's own: one record type, `roleCount` roles, pages. */
function largeDoc(n: number, roleCount: number): { doc: ConfigDoc; roleIds: string[] } {
  const typeId = newId();
  const nameId = newId();
  const allow = { allow: true };
  const rule = { read: allow, create: allow, update: allow, delete: allow };
  const roleIds = Array.from({ length: roleCount }, () => newId());
  const objects: unknown[] = [
    {
      id: typeId,
      kind: 'record_type',
      key: 'x_item',
      rev: 1,
      body: { name: en('Item'), pluralName: en('Items'), storage: 'json', labelFieldId: nameId },
    },
    {
      id: nameId,
      kind: 'field',
      key: 'x_name',
      rev: 1,
      body: { typeId, type: 'text', name: en('Name'), order: 10 },
    },
    ...roleIds.map((roleId, i) => ({
      id: roleId,
      kind: 'role',
      key: `x_role_${i}`,
      rev: 1,
      body: { name: en(`Role ${i}`), grants: {}, rules: { [typeId]: rule } },
    })),
  ];
  for (let i = objects.length; i < n; i += 1) {
    objects.push(
      pageEntry(`x_page_${i}`, `Page ${i}`, i % 3 === 0 ? { roles: [roleIds[i % roleCount]] } : {}),
    );
  }
  return { doc: { schemaVersion: 1, objects } as unknown as ConfigDoc, roleIds };
}

describe('KF9d: two requests of one role set resolve once', () => {
  it(`${KF9_OBJECTS} objects, ${KF9_ROLES} roles`, async () => {
    const { doc, roleIds } = largeDoc(KF9_OBJECTS, KF9_ROLES);
    const t = await tenantWith(doc, [], 2);
    const held = roleIds.slice(0, 5);
    const table = rolesOf({ [U1]: held, [U2]: [...held].reverse(), [U3]: roleIds.slice(5, 7) });
    const run = (user: string) =>
      loadAccess({ tenantId: t.tenantId, user: { id: user }, features: FEATURES, roles: table });
    const timed = async (user: string): Promise<number> => {
      const start = performance.now();
      await run(user);
      return performance.now() - start;
    };
    const colds: number[] = [];
    const warms: number[] = [];
    let runs = 0;
    for (let i = 0; i < 3; i += 1) {
      resetLoaderCaches();
      colds.push(await timed(U1));
      expect(loaderStats()).toEqual({ resolved: 1, hits: 0 });
      warms.push(await timed(U2));
      warms.push(await timed(U1));
      runs = loaderStats().resolved;
      expect(loaderStats()).toEqual({ resolved: 1, hits: 2 });
    }
    // Another role set is a computation of its own.
    await run(U3);
    expect(loaderStats().resolved).toBe(2);
    const cold = Math.min(...colds);
    const warm = Math.min(...warms);
    console.log(
      `KF9d: cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(1)} ms, resolveConfig calls ${runs}, ${KF9_OBJECTS} objects, ${KF9_ROLES} roles`,
    );
    expect(runs).toBe(1);
    if (KF9_FULL) {
      // KF9d at the full size of 5000 objects: cold under 1500 ms, warm under 20 ms.
      expect(cold).toBeLessThan(1500);
      expect(warm).toBeLessThan(20);
    }
  }, 120_000);
});
