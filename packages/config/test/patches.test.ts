// Patches in the stored format, the overlay and the operations (T04S15, docs/design/part-04.md
// 3.2 "Overlay", 3.3; configuration.md §1.2, §3.2, §4.2, §6.2). The overlay applies a patch entry
// to the body live below for every kind; a patch that does not apply is `stale_patch` and leaves
// the body below live, unpatched. `applyOps` with `patches` stores the same edits as patches:
// materialized, it gives exactly what it gives without them (what storage 1 holds).
import { describe, expect, it } from 'vitest';
import {
  applyOps,
  applyPatch,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigStack,
  type DraftOp,
  type DraftTarget,
  diffBody,
  effectiveConfig,
  isObjectPatch,
  isPatchEntry,
  type LiveObject,
  materialize,
  type ObjectBody,
  type PatchEntry,
  parseConfigDoc,
  rebasePatch,
  stackIssues,
  toSchemaView,
} from '../src/index.ts';
import { fixture, id, type TemplateFixture, type TenantFixture } from './contract/helpers.ts';

const LAYER = id('a004');
const layer = (name: string): ConfigLayer => {
  const { templateId, version, doc } = fixture<TemplateFixture>(name, 'v2');
  return { templateId, version, doc };
};
const tenant = (name: string): TenantFixture => fixture<TenantFixture>(name, 'v2');
const stackOf = (name: string): ConfigStack => {
  const f = tenant(name);
  return { layers: f.on.map((n) => layer(n.replace('.json', ''))), doc: f.doc };
};
const templateObject = (name: string, n: string) =>
  layer(name).doc.objects.find((o) => o.id === id(n)) as LiveObject;
const live = (stack: ConfigStack, n: string) =>
  effectiveConfig(stack).objects.find((o) => o.id === id(n));
const patchEntry = (n: string, kind: string, key: string, patch: unknown, rev = 1): PatchEntry =>
  ({ id: id(n), kind, key, rev: 1, base: { layer: LAYER, rev }, patch }) as PatchEntry;
const onV1 = (...objects: unknown[]): ConfigStack => ({
  layers: [layer('apps-template-v1')],
  doc: { schemaVersion: 2, objects },
});
const issues = (stack: ConfigStack) => stackIssues(stack).map((i) => `${i.path} ${i.code}`);
const at = (n: string, code: string) => `objects.${id(n)} ${code}`;

describe('the overlay of a patch entry (§3.2)', () => {
  it('the two patch fixtures open and every entry of them is a patch entry', () => {
    for (const name of ['tenant-page-patch', 'tenant-patches-all-kinds']) {
      const stack = stackOf(name);
      expect(stackIssues(stack), name).toEqual([]);
      const doc = parseConfigDoc(stack.doc);
      expect(doc.objects.every(isPatchEntry), name).toBe(true);
    }
  });

  it('every kind: the live body is applyPatch of the body below, with the rev and base of the entry', () => {
    const stack = stackOf('tenant-patches-all-kinds');
    const entries = parseConfigDoc(stack.doc).objects as unknown as PatchEntry[];
    expect(new Set(entries.map((e) => e.kind))).toEqual(
      new Set([
        'record_type',
        'field',
        'nav_item',
        'page',
        'role',
        'theme',
        'workflow',
        'view',
        'data_source',
      ]),
    );
    for (const entry of entries) {
      const below = templateObject('apps-template-v2', entry.id.slice(-4));
      const { body, skipped } = applyPatch(below.kind, below.body, entry.patch);
      expect(skipped, entry.kind).toEqual([]);
      expect(live(stack, entry.id.slice(-4)), entry.kind).toEqual({
        id: entry.id,
        kind: entry.kind,
        key: entry.key,
        rev: entry.rev,
        base: entry.base,
        body,
      });
    }
    const body = (n: string) => live(stack, n)?.body as Record<string, unknown>;
    expect(body('3101').name).toEqual({ en: 'Request' });
    expect(body('3101').pluralName).toEqual({ en: 'Tickets', de: 'Tickets' });
    expect(body('3202').options).toEqual([
      { id: 'open', label: { en: 'Open' } },
      { id: 'waiting', label: { en: 'Waiting' } },
      { id: 'closed', label: { en: 'Done' } },
    ]);
    expect([body('3301').label, body('3301').order]).toEqual([{ en: 'Start' }, 5]);
    const slots = (body('3402').root as { slots: Record<string, { id: string }[]> }).slots;
    expect(slots.all?.map((n) => n.id)).toEqual([id('3613'), id('3612')]);
    expect((body('3502').grants as Record<string, boolean>).manageMembers).toBe(true);
    expect(body('3701').colors).toEqual({ primary: '#0f766e', accent: '#be123c' });
    expect(body('3701').appName).toBe('Service desk');
    // A workflow step is a unit of its own: 3911 changed, the tenant's own step 3921 after it.
    const steps = body('3901').steps as { id: string; next?: string; title: unknown }[];
    expect(steps.map((s) => [s.id, s.next])).toEqual([
      [id('3911'), id('3921')],
      [id('3921'), undefined],
    ]);
    expect(steps[0]?.title).toEqual({ en: '{actor} opened {record}' });
  });

  it('a page patch changes one settings key, adds a node and moves a node, and keeps the rest', () => {
    const page = live(stackOf('tenant-page-patch'), '3401')?.body as {
      root: { children: { id: string; settings: unknown }[] };
    };
    expect(page.root.children.map((n) => n.id)).toEqual(['3604', '3602', '3603', '3651'].map(id));
    expect(page.root.children[0]?.settings).toEqual({ text: { en: 'Welcome back' } });
    const template = templateObject('apps-template-v1', '3401').body as typeof page;
    expect(page.root.children[1]).toEqual(template.root.children[0]);
  });

  it('a patch with a unit that does not apply is stale_patch; the body below stays live, unpatched', () => {
    const below = templateObject('apps-template-v1', '3401');
    const stack = onV1(
      patchEntry('3401', 'page', 'home', {
        set: { '/title/en': 'Start' },
        nodes: { [id('3699')]: { type: 'chart' } },
      }),
    );
    expect(issues(stack)).toEqual([at('3401', 'stale_patch')]);
    expect(live(stack, '3401')).toEqual(below);
  });

  it('a patch whose result fails the format of its kind is stale_patch; the body below stays live', () => {
    const below = templateObject('apps-template-v1', '3701');
    const stack = onV1(patchEntry('3701', 'theme', 'theme', { set: { '/colors/primary': 'red' } }));
    expect(issues(stack)).toEqual([at('3701', 'stale_patch')]);
    expect(live(stack, '3701')).toEqual(below);
    const empty = onV1(patchEntry('3201', 'field', 'subject', { set: { '/name/en': '' } }));
    expect(issues(empty)).toEqual([at('3201', 'stale_patch')]);
    expect(live(empty, '3201')).toEqual(templateObject('apps-template-v1', '3201'));
  });

  it('a patch with no live object below is stale_patch and makes nothing live', () => {
    const stack = onV1(patchEntry('3999', 'field', 'gone', { set: { '/order': 1 } }));
    expect(issues(stack)).toEqual([at('3999', 'stale_patch')]);
    expect(live(stack, '3999')).toBeUndefined();
    // Under a tombstone of the layer below: the template v2 has no navigation item admin.
    const gone = {
      layers: [layer('apps-template-v2')],
      doc: {
        schemaVersion: 2,
        objects: [patchEntry('3303', 'nav_item', 'admin', { set: { '/order': 1 } })],
      },
    };
    expect(issues(gone)).toEqual([at('3303', 'stale_patch')]);
  });

  it('a patch entry of another kind than the object below is refused (kind_changed) and never applied', () => {
    const below = templateObject('apps-template-v1', '3301');
    const stack = onV1(patchEntry('3301', 'page', 'home', { set: { '/title/en': 'Home' } }));
    expect(issues(stack)).toEqual([at('3301', 'kind_changed')]);
    expect(live(stack, '3301')).toEqual(below);
  });

  it('a patch entry over a body that a template changed applies to the body as it is now', () => {
    // The home page of v1 and v2 is the same; the patch written on v1 applies to v2 as well.
    const f = tenant('tenant-page-patch');
    const stack = { layers: [layer('apps-template-v2')], doc: f.doc };
    expect(issues(stack)).toEqual([]);
    expect(live(stack, '3401')?.body).toEqual(live(stackOf('tenant-page-patch'), '3401')?.body);
  });
});

// ---------- the operations (§6.2) ----------

const op = (o: string, n: string, body?: unknown): DraftOp =>
  ({ op: o, id: id(n), ...(body === undefined ? {} : { body }) }) as DraftOp;
const add = (n: string, kind: string, key: string, body: unknown): DraftOp =>
  ({ op: 'add', object: { id: id(n), kind, key, body } }) as DraftOp;
const bodyOf = (n: string, name = 'apps-template-v1') =>
  structuredClone(templateObject(name, n).body) as Record<string, unknown> & ObjectBody;
const entryOf = (doc: ConfigDoc, n: string) => doc.objects.find((o) => o.id === id(n));

/** The legacy override fixture as a draft on apps v1, with and without `patches`. */
function targets(doc = tenant('tenant-legacy-override').doc): [DraftTarget, DraftTarget] {
  const base = { owner: 'tenant' as const, layers: [layer('apps-template-v1')], base: doc, doc };
  return [base, { ...base, patches: true }];
}
/** The edits of a draft, one per kind, an own object, a tombstone and the legacy override. */
function edits(): DraftOp[] {
  const page = bodyOf('3402') as { title: unknown; root: { slots: { all: unknown[] } } };
  page.title = { en: 'Queue' };
  page.root.slots.all.reverse();
  const status = bodyOf('3202') as { options: { id: string; label: unknown }[] };
  status.options.push({ id: 'waiting', label: { en: 'Waiting' } });
  const role = bodyOf('3501') as { grants: Record<string, boolean>; order?: number };
  role.grants.manageMembers = false;
  const home = bodyOf('3401') as { root: { children: { settings: unknown }[] } };
  (home.root.children[0] as { settings: unknown }).settings = { text: { en: 'Hi' } };
  return [
    op('update', '3101', { ...bodyOf('3101'), name: { en: 'Case' } }),
    op('update', '3202', status),
    op('update', '3301', { ...bodyOf('3301'), order: 3, icon: 'star' }),
    op('update', '3402', page),
    op('update', '3501', role),
    op('update', '3701', { ...bodyOf('3701'), shortName: 'Help' }),
    op('update', '3401', home),
    op('remove', '3303'),
    add('3a01', 'field', 'x_due', {
      typeId: id('3101'),
      type: 'date',
      name: { en: 'Due' },
      order: 40,
    }),
  ];
}

describe('applyOps with patches (§6.2)', () => {
  it('stores every update of a template object as a patch entry, own objects and tombstones as before', () => {
    const [, withPatches] = targets();
    const doc = applyOps(withPatches, edits());
    const kinds = Object.fromEntries(
      doc.objects.map((o) => [
        o.id.slice(-4),
        isPatchEntry(o) ? 'patch' : o.removed ? 'removed' : 'body',
      ]),
    );
    expect(kinds).toEqual({
      '3101': 'patch',
      '3202': 'patch',
      '3301': 'patch',
      '3303': 'removed',
      '3401': 'patch',
      '3402': 'patch',
      '3501': 'patch',
      '3502': 'body',
      '3701': 'patch',
      '3a01': 'body',
    });
    const page = entryOf(doc, '3401') as unknown as PatchEntry;
    expect(page.base).toEqual({ layer: LAYER, rev: 1 });
    expect(page.rev).toBe(2);
    expect(stackIssues({ layers: withPatches.layers, doc })).toEqual([]);
  });

  it('materialized, it is deep-equal to what the same operations give without patches (storage 1)', () => {
    const [plain, withPatches] = targets();
    const ops = edits();
    const whole = applyOps(plain, ops);
    const stored = applyOps(withPatches, ops);
    expect(materialize(withPatches.layers, stored)).toEqual(whole);
    // One operation at a time, each on the draft the last one left.
    let a = plain.doc as ConfigDoc;
    let b = withPatches.doc as ConfigDoc;
    for (const one of ops) {
      a = applyOps({ ...plain, doc: a }, [one]);
      b = applyOps({ ...withPatches, doc: b }, [one]);
      expect(materialize(withPatches.layers, b)).toEqual(a);
    }
    expect(effectiveConfig({ layers: plain.layers, doc: stored })).toEqual(
      effectiveConfig({ layers: plain.layers, doc: whole }),
    );
  });

  it('a later update of a patch entry is diffed against the body below again; update back to it deletes the entry', () => {
    const [, withPatches] = targets();
    const first = applyOps(withPatches, [
      op('update', '3101', { ...bodyOf('3101'), name: { en: 'A' } }),
    ]);
    const second = applyOps({ ...withPatches, doc: first }, [
      op('update', '3101', { ...bodyOf('3101'), pluralName: { en: 'Cases' } }),
    ]);
    expect((entryOf(second, '3101') as unknown as PatchEntry).patch).toEqual({
      set: { '/pluralName/en': 'Cases' },
    });
    const back = applyOps({ ...withPatches, doc: second }, [op('update', '3101', bodyOf('3101'))]);
    expect(entryOf(back, '3101')).toBeUndefined();
    // The legacy override of the home page, updated to the template's body, goes too.
    const legacy = applyOps(withPatches, [op('update', '3401', bodyOf('3401'))]);
    expect(entryOf(legacy, '3401')).toBeUndefined();
    // Without patches the same operation keeps a whole override.
    expect(
      entryOf(applyOps(targets()[0], [op('update', '3401', bodyOf('3401'))]), '3401'),
    ).toMatchObject({
      body: bodyOf('3401'),
    });
  });

  it('a legacy override becomes a patch with the rev of the object below as base.rev', () => {
    const doc = structuredClone(tenant('tenant-legacy-override').doc) as {
      objects: { base?: { rev: number } }[];
    };
    for (const o of doc.objects) if (o.base) o.base.rev = 7;
    const [, withPatches] = targets(doc as unknown as ConfigDoc);
    const role = bodyOf('3502') as { order?: number };
    role.order = 30;
    const out = applyOps(withPatches, [op('update', '3502', role)]);
    expect(entryOf(out, '3502')).toEqual({
      id: id('3502'),
      kind: 'role',
      key: 'agent',
      rev: 2,
      base: { layer: LAYER, rev: 1 },
      patch: { set: { '/order': 30 } },
    });
  });

  it('an update of an own object or an orphan replaces its body', () => {
    const orphan = {
      id: id('3998'),
      kind: 'field',
      key: 'old',
      rev: 1,
      base: { layer: LAYER, rev: 1 },
      body: { typeId: id('3101'), type: 'text', name: { en: 'Old' }, order: 5 },
    };
    const doc = { schemaVersion: 2, objects: [orphan] } as ConfigDoc;
    const [, withPatches] = targets(doc);
    const renamed = { ...orphan.body, name: { en: 'Older' } };
    const out = applyOps(withPatches, [
      op('update', '3998', renamed),
      add('3a01', 'field', 'x_due', {
        typeId: id('3101'),
        type: 'date',
        name: { en: 'D' },
        order: 1,
      }),
      op('update', '3a01', { typeId: id('3101'), type: 'date', name: { en: 'Due' }, order: 1 }),
    ]);
    expect(entryOf(out, '3998')).toEqual({ ...orphan, rev: 2, body: renamed });
    expect(entryOf(out, '3a01')).toMatchObject({ body: { name: { en: 'Due' } } });
  });

  it('the refusals and the size checks look at the body the operation supplies, with or without patches', () => {
    const [plain, withPatches] = targets();
    const big = bodyOf('3401') as { root: { children: unknown[] } };
    big.root.children.push({ id: id('3698'), type: 'text', v: 1, settings: {} });
    const limits = { objects: 5000, rolesPerItem: 500, pageNodes: 4, navDepth: 8 };
    const refusal = (target: DraftTarget, ops: DraftOp[]) => {
      try {
        applyOps(target, ops);
        return 'no error';
      } catch (error) {
        return (error as { issues: unknown }).issues;
      }
    };
    // biome-ignore format: a case table
    const cases: [DraftOp[], DraftTarget['limits']][] = [
      [[op('update', '3401', big)], limits],
      [[op('update', '3101', { ...bodyOf('3101'), storage: 'blob' })], undefined],
      [[op('update', '3701', { ...bodyOf('3701'), colors: { primary: 'red' } })], undefined],
      [[op('update', '3303', { ...bodyOf('3303'), roles: [id('3501'), id('3502')] })], { ...limits, rolesPerItem: 1 }],
      [[op('update', '3999', bodyOf('3101'))], undefined],
    ];
    for (const [ops, l] of cases) {
      const a = refusal({ ...plain, ...(l ? { limits: l } : {}) }, ops);
      expect(a).not.toBe('no error');
      expect(refusal({ ...withPatches, ...(l ? { limits: l } : {}) }, ops)).toEqual(a);
    }
  });

  it('the navigation depth counts a patched navigation item where its patch puts it', () => {
    const [, withPatches] = targets({ schemaVersion: 2, objects: [] } as ConfigDoc);
    const nested = applyOps(withPatches, [
      add('3a11', 'nav_item', 'x_group', { label: { en: 'G' }, order: 1 }),
      op('update', '3301', { ...bodyOf('3301'), parentId: id('3a11') }),
    ]);
    expect(isPatchEntry(entryOf(nested, '3301'))).toBe(true);
    const limits = { objects: 5000, rolesPerItem: 500, pageNodes: 2000, navDepth: 2 };
    expect(() =>
      applyOps({ ...withPatches, doc: nested, limits }, [
        add('3a12', 'nav_item', 'x_top', { label: { en: 'T' }, order: 1 }),
        op('update', '3a11', { label: { en: 'G' }, order: 1, parentId: id('3a12') }),
      ]),
    ).toThrow(
      expect.objectContaining({ issues: [expect.objectContaining({ code: 'too_large' })] }),
    );
  });

  it('the navigation depth counts a navigation item under a stale patch where the layers put it', () => {
    // A template whose item "tickets" sits under "home"; the tenant's patch of it does not apply.
    const nestedLayer = structuredClone(layer('apps-template-v1'));
    const tickets = nestedLayer.doc.objects.find((o) => o.id === id('3302')) as LiveObject;
    (tickets.body as { parentId?: string }).parentId = id('3301');
    const stale = patchEntry('3302', 'nav_item', 'tickets', { set: { '/label/en': '' } });
    const doc = { schemaVersion: 2, objects: [stale] } as unknown as ConfigDoc;
    expect(issues({ layers: [nestedLayer], doc })).toEqual([at('3302', 'stale_patch')]);
    const limits = { objects: 5000, rolesPerItem: 500, pageNodes: 2000, navDepth: 2 };
    const target: DraftTarget = {
      owner: 'tenant',
      layers: [nestedLayer],
      base: doc,
      doc,
      patches: true,
      limits,
    };
    // home (1) > tickets (2) > the new item (3): deeper than the limit.
    expect(() =>
      applyOps(target, [
        add('3a13', 'nav_item', 'x_deep', { label: { en: 'D' }, order: 1, parentId: id('3302') }),
      ]),
    ).toThrow(
      expect.objectContaining({
        issues: [
          expect.objectContaining({
            code: 'too_large',
            message: expect.stringContaining('config.navDepth'),
          }),
        ],
      }),
    );
    expect(
      applyOps({ ...target, limits: { ...limits, navDepth: 3 } }, [
        add('3a13', 'nav_item', 'x_deep', { label: { en: 'D' }, order: 1, parentId: id('3302') }),
      ]).objects.map((o) => o.id),
    ).toEqual([id('3302'), id('3a13')]);
  });
});

// ---------- field tags are one unit (T12DS01; docs/design/part-12.md 2.12) ----------

describe('the tags of a field in a patch (one unit, as orgUnitDefault)', () => {
  const TAGS = ['secret', 'personal', 'case_notes'];
  const subjectIn = (stack: ConfigStack) =>
    toSchemaView(effectiveConfig(stack))
      .types.flatMap((t) => t.fields)
      .find((f) => f.id === id('3201'));

  it('an update of a template field stores its tags as one set; materialized and live they are kept', () => {
    const [plain, withPatches] = targets();
    const tagged = { ...bodyOf('3201'), tags: TAGS };
    const ops = [op('update', '3201', tagged)];
    const stored = applyOps(withPatches, ops);
    const entry = entryOf(stored, '3201') as unknown as PatchEntry;
    expect(isPatchEntry(entry)).toBe(true);
    expect(entry.patch).toEqual({ set: { '/tags': TAGS } });
    expect(materialize(withPatches.layers, stored)).toEqual(applyOps(plain, ops));
    const stack = { layers: withPatches.layers, doc: stored };
    expect(stackIssues(stack)).toEqual([]);
    expect(live(stack, '3201')?.body).toEqual(tagged);
    expect(subjectIn(stack)?.tags).toEqual(['case_notes', 'personal', 'secret']);

    // Changed again: the whole list is the unit; taken away: the entry goes.
    const fewer = applyOps({ ...withPatches, doc: stored }, [
      op('update', '3201', { ...bodyOf('3201'), tags: ['secret'] }),
    ]);
    expect((entryOf(fewer, '3201') as unknown as PatchEntry).patch).toEqual({
      set: { '/tags': ['secret'] },
    });
    const back = applyOps({ ...withPatches, doc: stored }, [op('update', '3201', bodyOf('3201'))]);
    expect(entryOf(back, '3201')).toBeUndefined();
    expect(subjectIn({ layers: withPatches.layers, doc: back })).not.toHaveProperty('tags');
  });

  it('a template upgrade that changes another member keeps the tenant tags; a template change of the tags meets them as one unit', () => {
    const from = bodyOf('3201');
    const mine = { ...from, tags: TAGS };
    const patch = applyOps(targets()[1], [op('update', '3201', mine)]).objects.find(
      (o) => o.id === id('3201'),
    ) as unknown as PatchEntry;
    const renamed = { ...from, name: { en: 'Topic' } };
    const kept = rebasePatch('field', from, renamed, patch.patch);
    expect(kept.patch).toEqual({ set: { '/tags': TAGS } });
    expect(applyPatch('field', renamed, kept.patch).body).toEqual({ ...renamed, tags: TAGS });
    // The template tags the field too: one unit, both changed it.
    const theirs = { ...from, tags: ['financial'] };
    const met = rebasePatch('field', from, theirs, patch.patch);
    expect(met.units.map((u) => [u.unit, u.status])).toEqual([['/tags', 'both']]);
  });
});

// ---------- tag rules are units of a role (T12DS02a; docs/design/part-12.md 2.12) ----------

describe("the tag rules of a role in a patch (`tagRules` one unit, a type rule's `tags` one unit)", () => {
  const TICKET = id('3101');
  const roleTags = { secret: 'hidden', personal: 'readonly' } as const;
  const ruleTags = { financial: 'hidden' } as const;

  it('an update of a template role stores `/tagRules` and `/rules/<type>/tags` as units; materialized and live they are kept', () => {
    const [plain, withPatches] = targets();
    const from = bodyOf('3502') as Record<string, unknown> & {
      rules: Record<string, Record<string, unknown>>;
    };
    const tagged = structuredClone(from);
    tagged.tagRules = { ...roleTags };
    (tagged.rules[TICKET] as Record<string, unknown>).tags = { ...ruleTags };
    const ops = [op('update', '3502', tagged)];
    const stored = applyOps(withPatches, ops);
    const entry = entryOf(stored, '3502') as unknown as PatchEntry;
    expect(isPatchEntry(entry)).toBe(true);
    expect(entry.patch).toEqual({
      set: { '/tagRules': roleTags, [`/rules/${TICKET}/tags`]: ruleTags },
    });
    expect(materialize(withPatches.layers, stored)).toEqual(applyOps(plain, ops));
    const stack = { layers: withPatches.layers, doc: stored };
    expect(stackIssues(stack)).toEqual([]);
    expect(live(stack, '3502')?.body).toEqual(tagged);

    // Changed again, each map is replaced whole; taken away, the entry goes.
    const fewer = structuredClone(tagged);
    fewer.tagRules = { secret: 'hidden' };
    const again = applyOps({ ...withPatches, doc: stored }, [op('update', '3502', fewer)]);
    expect((entryOf(again, '3502') as unknown as PatchEntry).patch).toEqual({
      set: { '/tagRules': { secret: 'hidden' }, [`/rules/${TICKET}/tags`]: ruleTags },
    });
    const back = applyOps({ ...withPatches, doc: stored }, [op('update', '3502', from)]);
    expect(entryOf(back, '3502')).toBeUndefined();
  });

  it('the paths are strict: `/tagRules` and `/rules/<type id>/tags` only, never a single tag', () => {
    expect(isObjectPatch('role', { set: { '/tagRules': roleTags } })).toBe(true);
    expect(isObjectPatch('role', { set: { [`/rules/${TICKET}/tags`]: ruleTags } })).toBe(true);
    expect(isObjectPatch('role', { set: { '/tagRules/secret': 'hidden' } })).toBe(false);
    expect(isObjectPatch('role', { set: { [`/rules/${TICKET}/tags/secret`]: 'hidden' } })).toBe(
      false,
    );
    expect(isObjectPatch('role', { set: { '/rules/not-an-id/tags': ruleTags } })).toBe(false);
    // A diff names the units, not the whole rule.
    const from = bodyOf('3502');
    const rules = structuredClone(
      (from as { rules: Record<string, Record<string, unknown>> }).rules,
    );
    (rules[TICKET] as Record<string, unknown>).tags = ruleTags;
    expect(diffBody('role', from as never, { ...from, rules } as never)).toEqual({
      set: { [`/rules/${TICKET}/tags`]: ruleTags },
    });
  });

  it("a template upgrade that changes the rule's actions keeps the tenant tags of the rule", () => {
    const from = bodyOf('3502') as Record<string, unknown> & {
      rules: Record<string, Record<string, unknown>>;
    };
    const mine = structuredClone(from);
    (mine.rules[TICKET] as Record<string, unknown>).tags = { ...ruleTags };
    mine.tagRules = { ...roleTags };
    const patch = diffBody('role', from as never, mine as never);
    const theirs = structuredClone(from);
    (theirs.rules[TICKET] as Record<string, unknown>).delete = { allow: true };
    const kept = rebasePatch('role', from as never, theirs as never, patch as never);
    expect(kept.patch).toEqual(patch);
    expect(applyPatch('role', theirs as never, kept.patch).body).toEqual({
      ...theirs,
      tagRules: roleTags,
      rules: { [TICKET]: { ...theirs.rules[TICKET], tags: ruleTags } },
    });
  });
});

// ---------- named actions are one unit of a type rule (T12DS03a; docs/design/part-12.md 2.14) ----------

describe('the named actions of a type rule in a patch (`/rules/<type>/actions` one unit)', () => {
  const TICKET = id('3101');
  const actions = { export: { allow: false } } as const;

  it('an update of a template role stores the map as one unit; materialized and live it is kept', () => {
    const [plain, withPatches] = targets();
    const from = bodyOf('3502') as Record<string, unknown> & {
      rules: Record<string, Record<string, unknown>>;
    };
    const mine = structuredClone(from);
    (mine.rules[TICKET] as Record<string, unknown>).actions = { ...actions };
    const ops = [op('update', '3502', mine)];
    const stored = applyOps(withPatches, ops);
    const entry = entryOf(stored, '3502') as unknown as PatchEntry;
    expect(entry.patch).toEqual({ set: { [`/rules/${TICKET}/actions`]: actions } });
    expect(materialize(withPatches.layers, stored)).toEqual(applyOps(plain, ops));
    const stack = { layers: withPatches.layers, doc: stored };
    expect(stackIssues(stack)).toEqual([]);
    expect(live(stack, '3502')?.body).toEqual(mine);
    const back = applyOps({ ...withPatches, doc: stored }, [op('update', '3502', from)]);
    expect(entryOf(back, '3502')).toBeUndefined();
  });

  it("a template upgrade that changes the rule's actions keeps the tenant's named actions", () => {
    const from = bodyOf('3502') as Record<string, unknown> & {
      rules: Record<string, Record<string, unknown>>;
    };
    const mine = structuredClone(from);
    (mine.rules[TICKET] as Record<string, unknown>).actions = { ...actions };
    const patch = diffBody('role', from as never, mine as never);
    const theirs = structuredClone(from);
    (theirs.rules[TICKET] as Record<string, unknown>).delete = { allow: true };
    const kept = rebasePatch('role', from as never, theirs as never, patch as never);
    expect(kept.patch).toEqual(patch);
    expect(applyPatch('role', theirs as never, kept.patch).body).toEqual({
      ...theirs,
      rules: { [TICKET]: { ...theirs.rules[TICKET], actions } },
    });
  });
});
