// The fair-use limits (T04S12, configuration.md §6.7): the four numbers that were rules of the
// format are limits of the plan, checked where a tenant writes (`applyOps`, owner `tenant`) and
// never when a document is read. Beside them the number of checklist templates (TPREP1S03).
import { afterAll, describe, expect, it } from 'vitest';
import {
  applyOps,
  CHECKLIST_TEMPLATES_LIMIT,
  CONFIG_LIMIT_KEYS,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigLimits,
  checklistTemplatesLimitOf,
  configLimitsOf,
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  parseConfigDoc,
  planUpgrade,
  resolveConfig,
  stackIssues,
} from '../src/index.ts';
import { applyDraftOps, getPublished, publish } from '../src/server/index.ts';
import { purgeTenants, tenantWith, userActor } from './contract/helpers.ts';

const uuid = (n: number): string => `0190f412-0000-7000-8000-${String(n).padStart(12, '0')}`;
const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };
const en = (text: string) => ({ en: text });
const TEMPLATE = uuid(1);
const KEY_OF = (n: number) => `x_o${n}`;

const text = (n: number, extra: Record<string, unknown> = {}) => ({
  id: uuid(100_000 + n),
  type: 'text',
  v: 1,
  settings: { text: en('x') },
  ...extra,
});
/** A page of `nodes` block nodes: the root and `nodes - 1` children. */
const pageBody = (nodes: number, extra: Record<string, unknown> = {}) => ({
  title: en('P'),
  params: [],
  vars: [],
  root: {
    ...text(0),
    type: 'container',
    settings: { layout: 'stack' },
    children: Array.from({ length: nodes - 1 }, (_, i) => text(i + 1)),
  },
  ...extra,
});
const roleIds = (n: number): string[] => Array.from({ length: n }, (_, i) => uuid(500_000 + i));
const roleObject = (n: number, key = `x_r${n}`) => ({
  id: uuid(500_000 + n),
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(`Role ${n}`), grants: {}, rules: {} },
});
const navBody = (extra: Record<string, unknown> = {}) => ({
  label: en('N'),
  order: 1,
  ...extra,
});
const navObject = (n: number, parent?: number, extra: Record<string, unknown> = {}) => ({
  id: uuid(200_000 + n),
  kind: 'nav_item',
  key: `x_nav${n}`,
  rev: 1,
  body: navBody({
    ...(parent === undefined ? {} : { parentId: uuid(200_000 + parent) }),
    ...extra,
  }),
});

const docOf = (...objects: unknown[]): ConfigDoc =>
  ({ schemaVersion: 2, objects }) as unknown as ConfigDoc;
const add = (id: string, kind: string, key: string, body: unknown): DraftOp =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const update = (id: string, body: unknown): DraftOp => ({ op: 'update', id, body }) as DraftOp;

const SMALL: ConfigLimits = { objects: 3, rolesPerItem: 2, pageNodes: 5, navDepth: 3 };

interface Target {
  owner?: 'tenant' | 'template';
  doc?: ConfigDoc;
  layers?: ConfigLayer[];
  limits?: ConfigLimits;
}
const run = (t: Target, ...ops: DraftOp[]): ConfigDoc =>
  applyOps(
    {
      owner: t.owner ?? 'tenant',
      layers: t.layers ?? [],
      base: EMPTY,
      doc: t.doc ?? EMPTY,
      ...(t.limits ? { limits: t.limits } : {}),
    },
    ops,
  );

/** What a refused call threw: its issues. */
function refusal(fn: () => unknown): { path: string; code: string; message?: string }[] {
  try {
    fn();
  } catch (error) {
    expect((error as { code?: string }).code).toBe('CONFIG_FORMAT');
    return (error as { issues: { path: string; code: string; message?: string }[] }).issues;
  }
  throw new Error('the operation was accepted');
}
/** Expects `too_large` at the first operation, its message naming `key`. */
function tooLarge(fn: () => unknown, key: string): void {
  const issues = refusal(fn);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({ path: 'ops.0', code: 'too_large' });
  expect(issues[0]?.message).toContain(key);
}

describe('checklistTemplatesLimitOf', () => {
  it('is 200, or what the plan or an override says when it counts', () => {
    const { key } = CHECKLIST_TEMPLATES_LIMIT;
    expect(CHECKLIST_TEMPLATES_LIMIT).toEqual({ key: 'checklists.templates', default: 200 });
    expect(checklistTemplatesLimitOf({})).toBe(200);
    expect(checklistTemplatesLimitOf({ [key]: 350 })).toBe(350);
    expect(checklistTemplatesLimitOf({ [key]: 0 })).toBe(0);
    for (const none of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(checklistTemplatesLimitOf({ [key]: none }), String(none)).toBe(200);
    }
    expect(checklistTemplatesLimitOf(Object.create({ [key]: 7 }))).toBe(200);
  });
});

describe('configLimitsOf', () => {
  it('has the defaults and the four keys', () => {
    expect(DEFAULT_CONFIG_LIMITS).toEqual({
      objects: 5000,
      rolesPerItem: 500,
      pageNodes: 2000,
      navDepth: 8,
    });
    expect(Object.values(CONFIG_LIMIT_KEYS).sort()).toEqual([
      'config.navDepth',
      'config.objects',
      'config.pageNodes',
      'config.rolesPerItem',
    ]);
    expect(configLimitsOf({})).toEqual(DEFAULT_CONFIG_LIMITS);
  });

  it('takes a key from the map when it is a whole number of 0 or more, else its default', () => {
    expect(
      configLimitsOf({
        'config.objects': 9000,
        'config.rolesPerItem': 0.5,
        'config.pageNodes': 1.5,
        'config.navDepth': -2,
        'other.key': 3,
      }),
    ).toEqual({ ...DEFAULT_CONFIG_LIMITS, objects: 9000 });
    expect(configLimitsOf({ 'config.rolesPerItem': 0 }).rolesPerItem).toBe(0);
    expect(configLimitsOf({ 'config.navDepth': 12, 'config.pageNodes': 7 })).toEqual({
      ...DEFAULT_CONFIG_LIMITS,
      navDepth: 12,
      pageNodes: 7,
    });
  });
});

describe('objects (config.objects)', () => {
  const full = docOf(roleObject(1), roleObject(2), roleObject(3));
  const nearly = docOf(roleObject(1), roleObject(2));

  it('accepts the entry that reaches the limit and refuses one more', () => {
    const next = add(uuid(900), 'role', 'x_new', roleObject(9).body);
    expect(run({ doc: nearly, limits: SMALL }, next).objects).toHaveLength(3);
    tooLarge(() => run({ doc: full, limits: SMALL }, next), 'config.objects');
  });

  it('counts the entries of the tenant document, tombstones included', () => {
    const layer: ConfigLayer = {
      templateId: TEMPLATE,
      version: 1,
      doc: docOf({ ...roleObject(50, 'admin'), id: uuid(50) }),
    };
    const gone = { op: 'remove', id: uuid(50) } as DraftOp;
    expect(run({ doc: nearly, layers: [layer], limits: SMALL }, gone).objects).toHaveLength(3);
    tooLarge(() => run({ doc: full, layers: [layer], limits: SMALL }, gone), 'config.objects');
  });

  it('lets an entry the document already holds change, even at the limit', () => {
    const body = { ...roleObject(1).body, name: en('Changed') };
    const out = run({ doc: full, limits: SMALL }, update(uuid(500_001), body));
    expect(out.objects).toHaveLength(3);
  });

  it('uses the defaults without limits: 5000 entries', () => {
    const many = (n: number) =>
      docOf(...Array.from({ length: n }, (_, i) => roleObject(i + 1, KEY_OF(i + 1))));
    const next = add(uuid(900), 'role', 'x_new', roleObject(9).body);
    expect(run({ doc: many(4999) }, next).objects).toHaveLength(5000);
    tooLarge(() => run({ doc: many(5000) }, next), 'config.objects');
  });

  it('does not limit a template', () => {
    const next = add(uuid(900), 'role', 'new_role', roleObject(9).body);
    expect(run({ owner: 'template', doc: full, limits: SMALL }, next).objects).toHaveLength(4);
  });
});

describe('rolesPerItem (config.rolesPerItem)', () => {
  it('a page list: two accepted, three refused', () => {
    const ok = add(uuid(901), 'page', 'x_p', pageBody(1, { roles: roleIds(2) }));
    const over = add(uuid(901), 'page', 'x_p', pageBody(1, { roles: roleIds(3) }));
    expect(run({ limits: SMALL }, ok).objects).toHaveLength(1);
    tooLarge(() => run({ limits: SMALL }, over), 'config.rolesPerItem');
  });

  it('a navigation list: two accepted, three refused', () => {
    const ok = add(uuid(902), 'nav_item', 'x_n', navBody({ roles: roleIds(2) }));
    const over = add(uuid(902), 'nav_item', 'x_n', navBody({ roles: roleIds(3) }));
    expect(run({ limits: SMALL }, ok).objects).toHaveLength(1);
    tooLarge(() => run({ limits: SMALL }, over), 'config.rolesPerItem');
  });

  it('a block node list, however deep: two accepted, three refused', () => {
    const body = (n: number) => {
      const page = pageBody(2);
      (page.root.children[0] as Record<string, unknown>).roles = roleIds(n);
      return page;
    };
    expect(run({ limits: SMALL }, add(uuid(903), 'page', 'x_p', body(2))).objects).toHaveLength(1);
    tooLarge(
      () => run({ limits: SMALL }, add(uuid(903), 'page', 'x_p', body(3))),
      'config.rolesPerItem',
    );
  });

  it('an update that writes a longer list is refused; a template is not limited', () => {
    const start = docOf({
      id: uuid(904),
      kind: 'page',
      key: 'x_p',
      rev: 1,
      body: pageBody(1, { roles: roleIds(2) }),
    });
    const longer = update(uuid(904), pageBody(1, { roles: roleIds(3) }));
    tooLarge(() => run({ doc: start, limits: SMALL }, longer), 'config.rolesPerItem');
    const template = docOf({ ...(start.objects[0] as object), key: 'p' });
    expect(run({ owner: 'template', doc: template, limits: SMALL }, longer).objects).toHaveLength(
      1,
    );
  });

  it('uses the default of 500', () => {
    const at = add(uuid(905), 'nav_item', 'x_n', navBody({ roles: roleIds(500) }));
    const over = add(uuid(905), 'nav_item', 'x_n', navBody({ roles: roleIds(501) }));
    expect(run({}, at).objects).toHaveLength(1);
    tooLarge(() => run({}, over), 'config.rolesPerItem');
  });
});

describe('pageNodes (config.pageNodes)', () => {
  it('five nodes accepted, six refused', () => {
    expect(run({ limits: SMALL }, add(uuid(906), 'page', 'x_p', pageBody(5))).objects).toHaveLength(
      1,
    );
    tooLarge(
      () => run({ limits: SMALL }, add(uuid(906), 'page', 'x_p', pageBody(6))),
      'config.pageNodes',
    );
  });

  it('counts the nodes of every slot', () => {
    const body = pageBody(1);
    const root = body.root as Record<string, unknown>;
    delete root.children;
    root.slots = { a: [text(1), text(2), text(3)], b: [text(4), text(5)] };
    tooLarge(() => run({ limits: SMALL }, add(uuid(907), 'page', 'x_p', body)), 'config.pageNodes');
  });

  it('an override of a template page is limited as well', () => {
    const layer: ConfigLayer = {
      templateId: TEMPLATE,
      version: 1,
      doc: docOf({ id: uuid(908), kind: 'page', key: 'home', rev: 1, body: pageBody(1) }),
    };
    expect(
      run({ layers: [layer], limits: SMALL }, update(uuid(908), pageBody(5))).objects,
    ).toHaveLength(1);
    tooLarge(
      () => run({ layers: [layer], limits: SMALL }, update(uuid(908), pageBody(6))),
      'config.pageNodes',
    );
  });

  it('uses the default of 2000, and a template is not limited', () => {
    expect(run({}, add(uuid(909), 'page', 'x_p', pageBody(2000))).objects).toHaveLength(1);
    tooLarge(() => run({}, add(uuid(909), 'page', 'x_p', pageBody(2001))), 'config.pageNodes');
    expect(
      run({ owner: 'template' }, add(uuid(909), 'page', 'p', pageBody(2001))).objects,
    ).toHaveLength(1);
  });
});

describe('navDepth (config.navDepth)', () => {
  const chain = (levels: number) =>
    docOf(...Array.from({ length: levels }, (_, i) => navObject(i + 1, i === 0 ? undefined : i)));

  it('a third level accepted, a fourth refused', () => {
    const at = add(uuid(200_003), 'nav_item', 'x_nav3', navBody({ parentId: uuid(200_002) }));
    expect(run({ doc: chain(2), limits: SMALL }, at).objects).toHaveLength(3);
    const over = add(uuid(200_004), 'nav_item', 'x_nav4', navBody({ parentId: uuid(200_003) }));
    tooLarge(() => run({ doc: chain(3), limits: SMALL }, over), 'config.navDepth');
  });

  it('an item moved under a deep parent counts the items under it', () => {
    // Items 1 > 2 > 3 are three levels; item 4 has one child (5): two levels.
    const doc = docOf(
      navObject(1),
      navObject(2, 1),
      navObject(3, 2),
      navObject(4),
      navObject(5, 4),
    );
    const move = (parent: number) =>
      update(uuid(200_004), navBody({ parentId: uuid(200_000 + parent) }));
    // Under item 1 the pair sits on levels 2 and 3.
    expect(run({ doc, limits: SMALL }, move(1)).objects).toHaveLength(5);
    // Under item 2 it would reach level 4.
    tooLarge(() => run({ doc, limits: SMALL }, move(2)), 'config.navDepth');
  });

  it('counts the items of the template layers under the tenant document', () => {
    const layer: ConfigLayer = {
      templateId: TEMPLATE,
      version: 1,
      doc: docOf(
        { ...navObject(1), key: 'a' },
        { ...navObject(2, 1), key: 'b' },
        { ...navObject(3, 2), key: 'c' },
      ),
    };
    const under = add(uuid(200_009), 'nav_item', 'x_deep', navBody({ parentId: uuid(200_003) }));
    tooLarge(() => run({ layers: [layer], limits: SMALL }, under), 'config.navDepth');
    // The tenant moves the template's own item 3 under its item 1: levels 1, 2: accepted.
    const moved = update(uuid(200_003), navBody({ parentId: uuid(200_001) }));
    expect(run({ layers: [layer], limits: SMALL }, moved).objects).toHaveLength(1);
  });

  it('uses the default of 8, and a template is not limited', () => {
    const at = add(uuid(200_008), 'nav_item', 'x_nav8', navBody({ parentId: uuid(200_007) }));
    expect(run({ doc: chain(7) }, at).objects).toHaveLength(8);
    const over = add(uuid(200_009), 'nav_item', 'x_nav9', navBody({ parentId: uuid(200_008) }));
    tooLarge(() => run({ doc: chain(8) }, over), 'config.navDepth');
    const template = docOf(
      ...Array.from({ length: 8 }, (_, i) => ({
        ...navObject(i + 1, i === 0 ? undefined : i),
        key: `n${i + 1}`,
      })),
    );
    expect(
      run({ owner: 'template', doc: template }, {
        ...over,
        object: { ...over.object, key: 'n9' },
      } as DraftOp).objects,
    ).toHaveLength(9);
  });
});

describe('a stored document over every limit is still read', () => {
  /** 5001 objects, a page of 2001 nodes naming 501 roles, navigation 9 deep. */
  function oversize(): ConfigDoc {
    const roles = Array.from({ length: 501 }, (_, i) => roleObject(i));
    const pages = Array.from({ length: 4500 }, (_, i) => ({
      id: uuid(300_000 + i),
      kind: 'page',
      key: `x_page${i}`,
      rev: 1,
      body: pageBody(1),
    }));
    const big = {
      id: uuid(299_999),
      kind: 'page',
      key: 'x_big',
      rev: 1,
      body: pageBody(2001, { roles: roles.map((r) => r.id) }),
    };
    const nav = Array.from({ length: 9 }, (_, i) =>
      navObject(i + 1, i === 0 ? undefined : i, i === 8 ? { roles: roles.map((r) => r.id) } : {}),
    );
    return docOf(...roles, ...pages, big, ...nav);
  }
  const template = (version: number): ConfigLayer => ({
    templateId: TEMPLATE,
    version,
    doc: docOf({
      id: uuid(10),
      kind: 'page',
      key: 'home',
      rev: version,
      body: pageBody(1),
    }),
  });

  it('parses, resolves and is planned for an upgrade', () => {
    const doc = oversize();
    expect(doc.objects.length).toBeGreaterThan(DEFAULT_CONFIG_LIMITS.objects);
    expect(parseConfigDoc(doc).objects).toHaveLength(doc.objects.length);
    expect(stackIssues({ layers: [template(1)], doc })).toEqual([]);

    const held = uuid(500_000);
    const resolved = resolveConfig({ layers: [template(1)], doc, features: [] }, [held], {
      id: uuid(9),
    });
    expect(resolved.pages.map((p) => p.id)).toContain(uuid(299_999));

    const plan = planUpgrade({ layers: [template(1)], doc }, template(2));
    expect(plan.issues).toEqual([]);
    expect(plan.doc.objects).toHaveLength(doc.objects.length);
  });

  it('a write to it is judged by the limits, a read never', () => {
    const doc = oversize();
    const next = add(uuid(900), 'role', 'x_new', roleObject(9).body);
    tooLarge(() => run({ doc, layers: [template(1)] }, next), 'config.objects');
    // A tenant with a raised limit writes again; the template editor never needed a limit.
    expect(
      run({ doc, layers: [template(1)], limits: { ...DEFAULT_CONFIG_LIMITS, objects: 6000 } }, next)
        .objects,
    ).toHaveLength(doc.objects.length + 1);
  });
});

describe('a tenant in storage 2 with 300 roles', () => {
  afterAll(() => purgeTenants());

  it('publishes a page whose roles name 200 of them, and resolves it', async () => {
    const roles = Array.from({ length: 300 }, (_, i) => roleObject(i));
    const t = await tenantWith(docOf(...roles), [], 2);
    const pageId = uuid(950);
    const view = await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [add(pageId, 'page', 'x_roles', pageBody(1, { roles: roleIds(200) }))],
    });
    expect(view.issues).toEqual([]);
    await publish(t.db, userActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    const published = await getPublished(t.db);
    const doc = published?.doc as ConfigDoc;
    expect(doc.objects).toHaveLength(301);
    const resolved = resolveConfig({ layers: [], doc, features: [] }, [uuid(500_199)], {
      id: uuid(9),
    });
    expect(resolved.pages.map((p) => p.id)).toEqual([pageId]);
    expect(
      resolveConfig({ layers: [], doc, features: [] }, [uuid(500_250)], { id: uuid(9) }).pages,
    ).toEqual([]);
  });

  for (const storage of [1, 2] as const) {
    it(`the store of storage ${storage} passes the limits of the request to applyOps`, async () => {
      const t = await tenantWith(docOf(roleObject(1)), [], storage);
      const ops = [add(uuid(951), 'page', 'x_p', pageBody(3))];
      const small = { ...DEFAULT_CONFIG_LIMITS, pageNodes: 2 };
      await expect(
        applyDraftOps(t.db, userActor, { expectedRev: 0, ops, limits: small }),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
        issues: [
          {
            path: 'ops.0',
            code: 'too_large',
            message: expect.stringContaining('config.pageNodes'),
          },
        ],
      });
      // The caller's check (the grants and features of `builder.draftApply`) runs before the
      // limits: what it throws is what the caller gets, even for an operation over a limit.
      const refused = new Error('the check refused');
      await expect(
        applyDraftOps(t.db, userActor, { expectedRev: 0, ops, limits: small }, () => {
          throw refused;
        }),
      ).rejects.toBe(refused);
      const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops });
      expect(view.doc.objects).toHaveLength(2);
    });
  }
});

describe('navigation depth among many siblings', () => {
  it('judges a write among 5000 items under one parent in time', () => {
    const doc = docOf(navObject(0), ...Array.from({ length: 4998 }, (_, i) => navObject(i + 1, 0)));
    const ops = Array.from({ length: 200 }, (_, i) =>
      update(uuid(200_001 + i), navBody({ parentId: uuid(200_000), order: i })),
    );
    const started = performance.now();
    expect(run({ doc }, ...ops).objects).toHaveLength(4999);
    // Each of the 200 writes walks the whole navigation once; it must not grow with siblings².
    expect(performance.now() - started).toBeLessThan(4000);
  });
});
