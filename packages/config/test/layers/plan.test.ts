// `planLayers` and `pinsAfter` (configuration.md §10.1 to §10.5, §10.8) beyond the frozen cases, on
// layers that `composeLayers` made of the two sample modules and of packs: a company that changes
// its industry and goes back, what it made itself, the issues in words, the roles that give more; and
// that `planUpgrade` is the case of one layer.
import type { IndustryPack } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import type { RoleRules } from '@erp/permissions';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INVOICE_IDS, invoiceDoc } from '../../../records/test/documents/support.ts';
import {
  type ChangeItem,
  type ComposedLayer,
  type ConfigDoc,
  type ConfigFormatError,
  type ConfigObject,
  composeLayers,
  effectiveConfig,
  type LayerManifest,
  type LayerRef,
  type LayersPlan,
  type LayerTarget,
  type LiveObject,
  pinsAfter,
  planLayers,
  planUpgrade,
  type RawLayer,
  type UpgradeChoices,
  type UpgradeCurrent,
} from '../../src/index.ts';
import { deepFreeze, docOf, id, object } from '../contract/layers/compose-cases.ts';
import { planCases } from '../contract/layers/plan-cases.ts';
import upgradeTable from '../contract/upgrade-cases.json';
import { changed, emptyBase, objectOf, packLayer } from './publish.ts';
import { sampleRaw } from './support.ts';

// ---------- the layers ----------

const base = emptyBase();
const alpha = sampleRaw('alpha');
const beta = sampleRaw('beta');
const lending = packLayer(samplePack(), 'lending', [alpha, beta]);

/** A second pack: other words, one class and one field of its own, and a name for one state. */
function musicPack(): IndustryPack {
  const pack = samplePack();
  const [unitClass] = pack.unit?.classes ?? [];
  const [field] = pack.fields;
  if (!pack.unit || !unitClass || !field) throw new Error('the sample pack has no unit');
  const words = { one: 'instrument', many: 'instruments', a: 'an instrument' };
  return {
    ...pack,
    key: 'music',
    prefix: 'mus',
    words: { unit: { en: { ...words, the: 'the instrument', theMany: 'the instruments' } } },
    unit: {
      ...pack.unit,
      classes: [{ ...unitClass, key: 'mus_string', name: { en: 'String' }, fields: ['mus_range'] }],
      states: { ...pack.unit.states, words: { in_preparation: { en: 'Being tuned' } } },
    },
    fields: [{ ...field, id: id(801), key: 'mus_range', name: { en: 'Range' } }],
  };
}
const music = packLayer(musicPack(), 'music', [alpha, beta]);

const refOf = ({ templateId, version, kind, key, manifest }: RawLayer): LayerRef => ({
  templateId,
  version,
  kind,
  key,
  rank: kind === 'module' ? (manifest as LayerManifest).rank : null,
});
const add = (raw: RawLayer): LayerTarget => ({ do: 'add', layer: refOf(raw) });
const upgrade = (raw: RawLayer): LayerTarget => ({ do: 'upgrade', layer: refOf(raw) });
const activate = ({ templateId }: RawLayer): LayerTarget => ({ do: 'activate', templateId });

/** The layers after `targets`, as published and in their order; `newer`: those not there yet. */
function after(raw: RawLayer[], targets: LayerTarget[], newer: RawLayer[] = []): RawLayer[] {
  return pinsAfter(raw.map(refOf), targets).map((pin) => {
    const found = [...newer, ...raw].find(
      (l) => l.templateId === pin.templateId && l.version === pin.version,
    );
    if (!found) throw new Error(`no layer ${pin.key} ${pin.version}`);
    return found;
  });
}
/** The plan as the platform makes it: both stacks composed for the company's own pins. */
function planOf(
  raw: RawLayer[],
  targets: LayerTarget[],
  newer: RawLayer[] = [],
  own: Omit<UpgradeCurrent, 'layers'> = { doc: docOf() },
): { plan: LayersPlan; next: RawLayer[] } {
  const next = after(raw, targets, newer);
  const current = deepFreeze({ ...own, layers: composeLayers(raw) });
  const plan = planLayers(current, deepFreeze(composeLayers(next)), deepFreeze(targets));
  return { plan, next };
}
const rows = (items: readonly ChangeItem[]): string[] =>
  items.map((i) => [i.change, i.reason, i.kind, i.key].filter(Boolean).join(' '));
const liveOf = (raw: RawLayer[], doc: ConfigDoc): Map<string, LiveObject> =>
  new Map(
    effectiveConfig({ layers: composeLayers(raw), doc }).objects.map((o) => [
      o.kind === 'field' ? `${o.body.typeId} ${o.key}` : `${o.kind} ${o.key}`,
      o,
    ]),
  );
const unitType = objectOf(alpha, 'alpha_unit').id as string;
const CLASS = `${unitType} alpha_class`;

/** Every place at which two values differ, with both values. */
function differences(a: unknown, b: unknown, path = ''): { path: string; pair: unknown[] }[] {
  const isTree = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
  if (!isTree(a) || !isTree(b)) return Object.is(a, b) ? [] : [{ path, pair: [a, b] }];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) =>
    differences(a[key], b[key], `${path}/${key}`),
  );
}

// ---------- what a company made itself ----------

const pageBody = (title: string) => ({
  title: { en: title },
  params: [],
  vars: [],
  root: { id: id(902), type: 'text', v: 1, settings: { text: `${title}, as typed` } },
});
const ownPage = object(id(901), 'page', 'x_ours', pageBody('Our machines'));
const ownField = (typeId: string): ConfigObject =>
  object(id(903), 'field', 'x_shelf', { typeId, type: 'text', name: { en: 'Shelf' }, order: 900 });
const over = (of: Record<string, unknown>, layer: string, more: object): ConfigObject =>
  ({
    id: of.id,
    kind: of.kind,
    key: of.key,
    rev: 1,
    base: { layer, rev: of.rev },
    ...more,
  }) as unknown as ConfigObject;

// ---------- modules made here ----------

const allow = { allow: true };
const UNIT = id(810);
const WORK = id(811);
const [ALPHA, BETA] = [1, 2].map((n) => id(820 + n)) as [string, string];
const type = (typeId: string, key: string): ConfigObject =>
  object(typeId, 'record_type', key, {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
  });
const field = (n: number, key: string, more: object = {}, typeId = UNIT): ConfigObject =>
  object(id(n), 'field', key, { typeId, type: 'text', name: { en: key }, order: n, ...more });
const role = (rules: RoleRules, more: object = {}): ConfigObject =>
  object(id(890), 'role', 'keeper', { name: { en: 'Keeper' }, grants: {}, rules, ...more });
function moduleOf(
  templateId: string,
  key: string,
  version: number,
  objects: ConfigObject[],
  requires: Record<string, number> = {},
): ComposedLayer {
  const manifest = { ...(alpha.manifest as LayerManifest), id: templateId, key, requires };
  return {
    templateId,
    version,
    kind: 'module',
    key,
    doc: docOf(...objects),
    manifest: { ...manifest, when: {}, options: {} },
    pack: null,
  };
}

describe('planLayers over whole stacks', () => {
  it('whole plan: a change of industry lists exactly texts, options and the fields of the pack', () => {
    const raw = [base, alpha, beta, lending];
    const { plan, next } = planOf(raw, [add(music)], [music]);
    expect(rows(plan.items)).toEqual([
      'changed record_type alpha_unit',
      'changed field alpha_class',
      'changed field alpha_state',
      'changed field alpha_title',
      'added field mus_range',
      'changed nav_item alpha_nav',
      'changed page alpha_units',
      'changed role alpha_admin',
      'changed role alpha_clerk',
      'changed workflow alpha_added',
      'changed view alpha_by_state',
      'changed data_source alpha_feed',
    ]);
    // In what changed, only options and the words of the pack are other ones.
    const [was, now] = [liveOf(raw, docOf()), liveOf(next, plan.doc)];
    for (const [name, object_] of was) {
      for (const { path, pair } of differences(object_, now.get(name))) {
        if (path.startsWith('/body/options')) continue;
        expect(pair[0], path).toMatch(/machine/i);
        expect(pair[1] ?? 'instrument', path).toMatch(/instrument/i);
      }
    }
    expect(plan).toMatchObject({ from: null, issues: [], requires: [], widened: [] });
    expect(plan.added).toEqual([refOf(music)]);
  });

  it('whole plan: going back to the former pack restores every text', () => {
    const start = [base, alpha, beta, lending];
    const there = planOf(start, [add(music)], [music]);
    const { plan, next } = planOf(there.next, [activate(lending)]);
    expect(next.map((l) => l.key)).toEqual([base.key, 'alpha', 'beta', 'music', 'lending']);
    // The same rows as on the way there, but for the field, which stays.
    expect(rows(plan.items)).toEqual(
      rows(there.plan.items).filter((row) => !row.startsWith('added')),
    );
    expect(plan.from).toEqual(plan.to);
    const [was, now] = [liveOf(start, docOf()), liveOf(next, plan.doc)];
    // The options of a pack that was active stay, since records hold them.
    const options = (live: Map<string, LiveObject>): string[] => {
      const { body } = live.get(CLASS) as LiveObject<'field'>;
      return (body.options ?? []).map((option) => option.id);
    };
    expect(options(was)).toEqual(['sam_transporter', 'sam_lift', 'other']);
    expect(options(now)).toEqual(['sam_transporter', 'sam_lift', 'mus_string', 'other']);
    for (const [name, object_] of was) {
      if (name !== CLASS) expect(now.get(name), name).toEqual(object_);
    }
    expect(now.size).toBe(was.size + 1);
  });

  it('whole plan: an own page survives both changes as it was typed, and a kept word is in the list', () => {
    const nav = objectOf(alpha, 'alpha_nav');
    const kept = over(nav, alpha.templateId, {
      body: { ...nav.body, label: { en: 'Our machines' } },
    });
    const doc = docOf(ownPage, kept);
    const start = [base, alpha, beta, lending];
    const there = planOf(start, [add(music)], [music], { doc });
    const back = planOf(there.next, [activate(lending)], [], { doc: there.plan.doc });
    for (const { plan, next } of [there, back]) {
      expect(plan.doc).toEqual(doc);
      expect(plan.issues).toEqual([]);
      expect(rows(plan.items)).toContain('kept overridden nav_item alpha_nav');
      expect(plan.items.some((item) => item.id === ownPage.id)).toBe(false);
      expect(liveOf(next, plan.doc).get('page x_ours')).toEqual(ownPage);
    }
  });

  it('whole plan: an own field on the type of a module survives its upgrade', () => {
    const newer = changed(alpha, 2, (raw) => {
      const note = objectOf(raw, 'alpha_note');
      note.rev = 2;
      note.body.name = { en: 'Remark' };
    });
    const doc = docOf(ownField(unitType));
    const raw = [base, alpha, beta, lending];
    const { plan, next } = planOf(raw, [upgrade(newer)], [newer], { doc });
    expect(rows(plan.items)).toEqual(['changed field alpha_note']);
    expect(plan).toMatchObject({ doc, issues: [], from: { version: 1 }, to: { version: 2 } });
    expect(liveOf(next, plan.doc).get(`${unitType} x_shelf`)).toEqual(ownField(unitType));
  });

  it('whole plan: an adopted type on a typed table is an issue in words, never a throw', () => {
    const papers = (version: number, ...objects: unknown[]) =>
      moduleOf(id(830), 'papers', version, objects as ConfigObject[]);
    const doc = docOf(ownField(INVOICE_IDS.invoice));
    const [one, two] = [papers(1, ...invoiceDoc()), papers(2)];
    const plan = planLayers({ layers: [base, one], doc }, [base, two], [upgrade(two)]);
    const path = `objects.${INVOICE_IDS.invoice}`;
    const said = {
      path,
      code: 'invalid_storage',
      message: expect.stringMatching(/\binvoice\b/),
    };
    expect(plan.issues).toContainEqual(said);
    const adopted = plan.doc.objects.find((o) => o.id === INVOICE_IDS.invoice);
    expect(adopted).toMatchObject({ base: { layer: one.templateId, rev: 1 } });
    expect(plan.items.find((i) => i.id === INVOICE_IDS.invoice)).toMatchObject({
      change: 'kept',
      reason: 'extended',
    });
    // One pair of path and code is there once, and `planUpgrade` says the same without words.
    expect(plan.issues.filter((i) => i.path === path && i.code === said.code)).toHaveLength(1);
    expect(planUpgrade({ layers: [base, one], doc }, two).issues).toContainEqual({
      path,
      code: 'invalid_storage',
    });
    // Adopted at an earlier change: the next plan of any layer says it again.
    const later = planLayers(
      { layers: [base, two], doc: plan.doc },
      [base, two, music],
      [add(music)],
    );
    expect(later.issues).toContainEqual(said);
  });

  it('whole plan: a pack whose fields bring the 101st formula of a type', () => {
    const shown = (from: number, count: number): ConfigObject[] =>
      Array.from({ length: count }, (_, i) =>
        field(from + i, `f_${from + i}`, { showWhen: { formula: 'LEN(title) > 0' } }),
      );
    const unit = moduleOf(ALPHA, 'unit', 1, [
      type(UNIT, 'unit'),
      field(800, 'title'),
      ...shown(1000, 60),
    ]);
    const issuesWith = (count: number) => {
      const pack = { ...lending, doc: docOf(...shown(2000, count)) };
      return planLayers({ layers: [base, unit], doc: docOf() }, [base, unit, pack], [add(pack)])
        .issues;
    };
    expect(issuesWith(40)).toEqual([]);
    expect(issuesWith(41)).toEqual([{ path: `objects.${UNIT}`, code: 'too_many_formulas' }]);
  });

  it('whole plan: requires counts all targets at once and names both modules', () => {
    const unit = (version: number) => moduleOf(ALPHA, 'unit', version, [type(UNIT, 'unit')]);
    const work = (version: number, requires: Record<string, number>) =>
      moduleOf(BETA, 'work', version, [type(WORK, 'work_order')], requires);
    const current = { layers: [base, unit(1), work(1, { unit: 1 })], doc: docOf() };
    const [newUnit, newWork] = [unit(3), work(2, { unit: 3 })];
    const both = planLayers(
      current,
      [base, newUnit, newWork],
      [upgrade(newWork), upgrade(newUnit)],
    );
    expect(both).toMatchObject({ requires: [], issues: [] });
    const alone = planLayers(current, [base, unit(1), newWork], [upgrade(newWork)]);
    expect(alone.requires).toEqual([{ module: 'work', needs: 'unit', version: 3 }]);
    expect(alone.issues).toEqual([
      {
        path: 'pins.work',
        code: 'requires',
        message: expect.stringMatching(/\bwork\b.*\bunit\b.*\b3\b/),
      },
    ]);
    // Two modules that both lack something: each has its issue, in the order of the paths.
    const lost = moduleOf(ALPHA, 'unit', 1, [type(UNIT, 'unit')], { stock: 2, desk: 1 });
    const two = planLayers(
      { layers: [base], doc: docOf() },
      [base, lost, newWork],
      [add(lost), add(newWork)],
    );
    expect(two.requires).toEqual([
      { module: 'unit', needs: 'desk', version: 1 },
      { module: 'unit', needs: 'stock', version: 2 },
      { module: 'work', needs: 'unit', version: 3 },
    ]);
    expect(two.issues.map((i) => `${i.path} ${i.code}`)).toEqual([
      'pins.unit requires',
      'pins.work requires',
    ]);
    expect(two.issues[0]?.message).toMatch(/\bunit\b.*\bdesk\b.*\bstock\b/);
  });

  // ---------- roles ----------

  const TITLE = 840;
  const PRICE = 841;
  const TOTAL = 842;
  const PLACE = 843;
  const LINK = 844;
  const eq = (n: number, value: string) => ({
    op: 'eq' as const,
    left: { field: id(n) },
    right: { value },
  });
  const when = (value: string, or?: string) => {
    const root = eq(TITLE, value);
    return {
      v: 1 as const,
      root: or === undefined ? root : { op: 'or' as const, args: [root, eq(TITLE, or)] },
    };
  };
  const fields = (over_: Record<string, object> = {}): ConfigObject[] => [
    type(UNIT, 'unit'),
    type(WORK, 'work_order'),
    field(TITLE, 'title'),
    field(PRICE, 'price', { type: 'number', ...(over_.price ?? { tags: ['margin'] }) }),
    field(TOTAL, 'total', {
      type: 'number',
      computed: { formula: 'price * 2' },
      ...over_.total,
    }),
    field(PLACE, 'place', { type: 'text', ...over_.place }),
    field(LINK, 'unit', { type: 'reference', targetTypeId: UNIT }, WORK),
  ];
  /** The roles that give more when the one role of a module and its fields change so. */
  function widened(was: ConfigObject[], now: ConfigObject[]): string[] {
    const [one, two] = [moduleOf(ALPHA, 'unit', 1, was), moduleOf(ALPHA, 'unit', 2, now)];
    const layers = [base, one];
    const plan = planLayers({ layers, doc: docOf() }, [base, two], [upgrade(two)]);
    expect(plan.issues).toEqual([]);
    return plan.widened;
  }
  const keeper = id(890);
  const more: [string, ConfigObject[], ConfigObject[]][] = [
    [
      'another action',
      [...fields(), role({ [UNIT]: { read: allow } })],
      [...fields(), role({ [UNIT]: { read: allow, update: allow } })],
    ],
    [
      'a grant',
      [...fields(), role({}, { grants: { customize: false } })],
      [...fields(), role({}, { grants: { customize: true } })],
    ],
    [
      'a condition that lets more through',
      [...fields(), role({ [UNIT]: { read: { ...allow, when: when('a') } } })],
      [...fields(), role({ [UNIT]: { read: { ...allow, when: when('a', 'b') } } })],
    ],
    [
      'a condition that goes',
      [...fields(), role({ [UNIT]: { read: { ...allow, when: when('a') } } })],
      [...fields(), role({ [UNIT]: { read: allow } })],
    ],
    [
      'a link that is followed',
      [...fields(), role({ [WORK]: { read: { ...allow, when: { v: 1, root: eq(LINK, UNIT) } } } })],
      [...fields(), role({ [WORK]: { read: { ...allow, via: [{ field: id(LINK) }] } } })],
    ],
    [
      'a named action',
      [...fields(), role({ [UNIT]: { read: allow, actions: { export: { allow: false } } } })],
      [...fields(), role({ [UNIT]: { read: allow } })],
    ],
    [
      'a field that is no longer hidden',
      [...fields(), role({ [UNIT]: { read: allow, fields: { [id(PRICE)]: 'hidden' } } })],
      [...fields(), role({ [UNIT]: { read: allow } })],
    ],
    [
      'a field that is no longer locked',
      [...fields(), role({ [UNIT]: { update: allow, fields: { [id(PLACE)]: 'readonly' } } })],
      [...fields(), role({ [UNIT]: { update: allow } })],
    ],
    [
      'a field that lost the tag the role hides by, the role unchanged',
      [...fields(), role({ [UNIT]: { read: allow } }, { tagRules: { margin: 'hidden' } })],
      [
        ...fields({ price: {} }),
        role({ [UNIT]: { read: allow } }, { tagRules: { margin: 'hidden' } }),
      ],
    ],
    [
      'a field that is no longer calculated from a hidden one, the role unchanged',
      [...fields(), role({ [UNIT]: { read: allow, fields: { [id(PRICE)]: 'hidden' } } })],
      [
        ...fields({ total: { computed: { formula: '2' } } }),
        role({ [UNIT]: { read: allow, fields: { [id(PRICE)]: 'hidden' } } }),
      ],
    ],
    [
      'a condition on a value that is calculated in another way, the role unchanged',
      ...(['price * 2', 'price * 3'] as const).map((formula) => [
        ...fields({ total: { computed: { formula } } }),
        role({
          [UNIT]: {
            read: {
              ...allow,
              when: {
                v: 1,
                root: { op: 'gt', left: { field: id(TOTAL) }, right: { value: 10 } },
              },
            },
          },
        }),
      ]),
    ] as [string, ConfigObject[], ConfigObject[]],
    [
      'a rule that only names a type that is new',
      [...fields().filter((o) => ![id(LINK), WORK].includes(o.id)), role({})],
      [...fields(), role({ [WORK]: { read: allow } })],
    ],
  ];

  it('whole plan: a role that gives more is widened, whatever it is that opened', () => {
    for (const [name, was, now] of more) expect(widened(was, now), name).toEqual([keeper]);
  });

  it('whole plan: a role that only lost rights is not widened, nor one beside which a field came', () => {
    // The first eight the other way round: what opened there closes here. (Swapping the two rules
    // on a link is no loss anybody can show, so it is left out.)
    const lost = more.slice(0, 8).filter(([name]) => name !== 'a link that is followed');
    for (const [name, was, now] of lost) expect(widened(now, was), name).toEqual([]);
    const every = { read: allow, create: allow, update: allow, delete: allow };
    const plain = role({ [UNIT]: { ...every }, [WORK]: { ...every } });
    const less: [string, ConfigObject[], ConfigObject[]][] = [
      ['a rule', [...fields(), plain], [...fields(), role({ [UNIT]: { ...every } })]],
      [
        'a condition is put on it',
        [...fields(), plain],
        [...fields(), role({ [UNIT]: { read: { ...allow, when: when('a') } } })],
      ],
      [
        'the hidden field itself',
        [...fields(), role({ [UNIT]: { read: allow } }, { tagRules: { margin: 'hidden' } })],
        [
          ...fields({ total: { computed: { formula: '2' }, tags: ['margin'] } }).filter(
            (o) => o.id !== id(PRICE),
          ),
          role({ [UNIT]: { read: allow } }, { tagRules: { margin: 'hidden' } }),
        ],
      ],
      [
        'nothing, and a field comes',
        [...fields(), plain],
        [...fields(), field(850, 'more'), plain],
      ],
      ['the role itself', [...fields(), plain], fields()],
      ['it is new', fields(), [...fields(), plain]],
    ];
    for (const [name, was, now] of less) expect(widened(was, now), name).toEqual([]);
  });

  // ---------- TIP8-F05-1 ----------

  it('whole plan: what a new version changes in the text of other layers, which planUpgrade does not see', () => {
    // `beta` without its type of jobs, then with it: the pack has a field on that type, and a role
    // of `alpha` a rule for it. Both are left out while no layer has the type.
    const job = objectOf(beta, 'beta_job').id as string;
    const early = changed(beta, 1, (raw) => {
      const doc = raw.doc as ConfigDoc;
      raw.doc = docOf(...doc.objects.filter((o) => !JSON.stringify(o).includes(job)));
    });
    const newer = changed(beta, 2, () => {});
    const raw = [base, alpha, early, lending];
    const { plan, next } = planOf(raw, [upgrade(newer)], [newer]);
    expect(rows(plan.items)).toEqual(
      expect.arrayContaining(['added field sam_place', 'changed role alpha_clerk']),
    );
    const clerk = objectOf(alpha, 'alpha_clerk').id;
    expect(plan.widened).toContain(clerk);
    const target = composeLayers(next).find((l) => l.key === 'beta') as ComposedLayer;
    const one = planUpgrade({ layers: composeLayers(raw), doc: docOf() }, target);
    const others = plan.items.filter((i) => ['sam_place', 'alpha_clerk'].includes(i.key));
    expect(others).toHaveLength(2);
    expect(one.items).toEqual(plan.items.filter((i) => !others.includes(i)));
  });

  it('whole plan: targets that name nothing are refused', () => {
    const layers = [base, alpha];
    const issuesOf = (targets: LayerTarget[]): unknown => {
      try {
        planLayers({ layers, doc: docOf() }, layers, targets);
      } catch (error) {
        return (error as ConfigFormatError).issues;
      }
      return null;
    };
    expect(issuesOf([])).toEqual([{ path: 'targets', code: 'invalid_shape' }]);
    expect(issuesOf([add(beta)])).toEqual([{ path: 'targets[0]', code: 'not_pinned' }]);
  });
});

describe('a patch over an object of a module', () => {
  const page = objectOf(alpha, 'alpha_units');
  const patched = over(page, alpha.templateId, { patch: { set: { '/title/en': 'Our stock' } } });
  const newer = changed(alpha, 2, (raw) => {
    const next = objectOf(raw, 'alpha_units');
    next.rev = 2;
    next.body.title = { en: 'Stock' };
    next.body.root.settings = { text: { en: 'The whole stock' } };
  });
  const raw = [base, alpha, beta, lending];
  const { plan, next } = planOf(raw, [upgrade(newer)], [newer], { doc: docOf(patched) });

  it('patch on a module: it is merged at the upgrade of the module', () => {
    expect(plan.items).toEqual([
      {
        id: page.id,
        kind: 'page',
        key: 'alpha_units',
        change: 'merged',
        fromRev: 1,
        toRev: 2,
        units: [
          {
            unit: '/title/en',
            status: 'both',
            take: 'tenant',
            base: 'Machines',
            template: 'Stock',
            tenant: 'Our stock',
          },
        ],
      },
    ]);
    expect(plan.issues).toEqual([]);
    const live = liveOf(next, plan.doc).get('page alpha_units')?.body;
    expect(live).toMatchObject({
      title: { en: 'Our stock' },
      root: { settings: { text: { en: 'The whole stock' } } },
    });
  });

  it('patch on a module: its base names the module, not the first target', () => {
    const newBase = { ...base, version: 2 };
    const targets = [upgrade(newBase), upgrade(newer)];
    const both = planOf(raw, targets, [newBase, newer], { doc: docOf(patched) }).plan;
    expect(both.from).toEqual({ templateId: base.templateId, version: 1 });
    for (const { doc } of [plan, both]) {
      expect(doc.objects).toEqual([
        { ...patched, rev: 2, base: { layer: alpha.templateId, rev: 2 } },
      ]);
    }
  });

  it('patch on a module: a page that only goes to another layer keeps the patch, and no choice drops it', () => {
    const shared = object(id(860), 'page', 'shared', pageBody('Stock'));
    const [one, two] = [1, 2].map((v) => moduleOf(ALPHA, 'unit', v, v === 1 ? [shared] : []));
    const other = moduleOf(BETA, 'work', 1, [shared]);
    if (!one || !two) throw new Error('no layers');
    const ours = over(shared as unknown as Record<string, unknown>, ALPHA, {
      patch: { set: { '/title/en': 'Ours' } },
    });
    const move = (choices?: UpgradeChoices): LayersPlan =>
      planLayers(
        { layers: [base, one], doc: docOf(ours) },
        [base, two, other],
        [upgrade(two), add(other)],
        choices,
      );
    expect(move()).toMatchObject({ items: [], issues: [] });
    expect(move().doc.objects).toEqual([{ ...ours, rev: 2, base: { layer: BETA, rev: 1 } }]);
    // The plan has no item for it, so a choice on it would drop the patch without a word.
    let refused: unknown = null;
    try {
      move({ [shared.id]: { '/title/en': 'template' } });
    } catch (error) {
      refused = (error as ConfigFormatError).issues;
    }
    expect(refused).toEqual([{ path: 'choices', code: 'invalid_shape' }]);
  });

  it('patch on a module: a tombstone stays, and what it hides stays hidden', () => {
    const doc = docOf(over(page, alpha.templateId, { removed: true }));
    const hidden = planOf(raw, [upgrade(newer)], [newer], { doc });
    expect(rows(hidden.plan.items)).toEqual(['kept hidden page alpha_units']);
    expect(hidden.plan.doc).toEqual(doc);
    expect(liveOf(hidden.next, doc).has('page alpha_units')).toBe(false);
  });
});

describe('planUpgrade is the case of one layer', () => {
  /** One upgrade of one layer: what both functions are asked. */
  interface One {
    current: { layers: ComposedLayer[]; doc: unknown; draft?: unknown };
    target: ComposedLayer;
    choices?: UpgradeChoices | undefined;
  }
  // The upgrades of the frozen plan suite in which no other layer has another text.
  const framed: One[] = [];
  for (const planCase of planCases) {
    try {
      planCase.run((current, next, targets, choices) => {
        const [target] = targets;
        const [one, ...rest] = next.filter((l, i) => {
          const was = current.layers[i];
          return was?.version !== l.version || JSON.stringify(was) !== JSON.stringify(l);
        });
        const same = next.length === current.layers.length && one !== undefined;
        if (targets.length === 1 && target?.do === 'upgrade' && same && rest.length === 0) {
          framed.push({ current, target: one, choices });
        }
        throw new Error('only asked for its arguments');
      });
    } catch {
      // The case judges an answer; here only its question counts.
    }
  }

  // Any two versions of the frozen upgrade table under any of its documents, other layers around it.
  const asLayer = (version: number, doc: unknown): ComposedLayer =>
    ({
      templateId: upgradeTable.templateId,
      version,
      kind: 'base',
      key: 'start',
      doc,
      manifest: null,
      pack: null,
    }) as ComposedLayer;
  const templates = Object.values(upgradeTable.templates);
  const docs = Object.values(upgradeTable.docs);
  const samples = composeLayers([base, alpha, beta, lending]).slice(1);
  const chosen = upgradeTable.cases.flatMap(({ choices }) => (choices ? [choices] : []));
  const fromTable: fc.Arbitrary<One> = fc
    .record({
      was: fc.constantFrom(...templates),
      now: fc.constantFrom(...templates),
      doc: fc.constantFrom(...docs),
      draft: fc.option(fc.constantFrom(...docs), { nil: undefined }),
      choices: fc.option(fc.constantFrom(...chosen), { nil: undefined, freq: 4 }),
      around: fc.subarray(samples),
    })
    .map(({ was, now, doc, draft, choices, around }) => ({
      current: { layers: [asLayer(1, was), ...around], doc, ...(draft ? { draft } : {}) },
      target: asLayer(2, now),
      choices: choices as UpgradeChoices | undefined,
    }));

  // The samples: a version of `alpha` or `beta` in which some objects changed, went or came, under a
  // document that patches, replaces and hides some of them.
  const at = fc.nat({ max: 40 });
  const fromSamples: fc.Arbitrary<One> = fc
    .record({
      which: fc.constantFrom('alpha', 'beta'),
      renamed: fc.array(at, { maxLength: 5 }),
      gone: fc.array(at, { maxLength: 3 }),
      patched: fc.array(at, { maxLength: 3 }),
      replaced: fc.array(at, { maxLength: 2 }),
      hidden: fc.array(at, { maxLength: 2 }),
      extended: fc.boolean(),
    })
    .map(({ which, renamed, gone, patched, replaced, hidden, extended }) => {
      const layers = [base, ...samples];
      const pinned = samples.find((l) => l.key === which) as ComposedLayer;
      const { objects } = pinned.doc as ConfigDoc;
      const pick = (places: number[]) =>
        new Set(places.map((n) => objects[n % objects.length]?.id));
      const [renames, goes, patches, replaces, hides] = [
        renamed,
        gone,
        patched,
        replaced,
        hidden,
      ].map(pick);
      const textOf = (o: ConfigObject): string =>
        o.kind === 'nav_item' ? 'label' : o.kind === 'page' ? 'title' : 'name';
      const texted = (o: ConfigObject, en: string) => ({ ...o.body, [textOf(o)]: { en } });
      const target = {
        ...pinned,
        version: 2,
        doc: docOf(
          ...objects
            .filter((o) => !goes?.has(o.id))
            .map((o) =>
              renames?.has(o.id)
                ? ({ ...o, rev: 2, body: texted(o, 'New') } as unknown as ConfigObject)
                : o,
            ),
        ),
      };
      const mine = objects.flatMap((o) => {
        const entry = (more_: object) => [
          over(o as unknown as Record<string, unknown>, pinned.templateId, more_),
        ];
        if (hides?.has(o.id)) return entry({ removed: true });
        if (replaces?.has(o.id)) return entry({ body: texted(o, 'Ours') });
        if (patches?.has(o.id)) return entry({ patch: { set: { [`/${textOf(o)}/en`]: 'Ours' } } });
        return [];
      });
      const typeId = objects.find((o) => o.kind === 'record_type')?.id as string;
      const doc = docOf(...mine, ...(extended ? [ownField(typeId)] : []));
      return { current: { layers, doc }, target };
    });

  /** The plan, or what was thrown. */
  const answer = (call: () => object): unknown => {
    try {
      return call();
    } catch (error) {
      const { code, issues } = error as ConfigFormatError;
      return { code, issues };
    }
  };

  it('one layer: planLayers with one upgrade and planUpgrade give the same members', async () => {
    expect(framed.length).toBeGreaterThanOrEqual(8);
    let compared = 0;
    let refused = 0;
    await fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...framed), fromTable, fromSamples), (one) => {
        const { current, target, choices } = deepFreeze(one);
        const next = current.layers.map((l) => (l.templateId === target.templateId ? target : l));
        const upgraded = answer(() => planUpgrade(current, target, choices));
        const planned = answer(() => {
          const { targets, added, requires, widened, ...plan } = planLayers(
            current,
            next,
            [upgrade(target)],
            choices,
          );
          expect(added).toEqual([]);
          expect(targets).toEqual([upgrade(target)]);
          expect([...widened].sort()).toEqual(widened);
          // The two things only a plan of layers says: what a module lacks, and the words.
          const lacking = new Set(requires.map((r) => `pins.${r.module}`));
          const plain = (issues: LayersPlan['issues']) =>
            issues
              .filter(({ path, code }) => !(code === 'requires' && lacking.has(path)))
              .map(({ path, code }) => ({ path, code }));
          return { ...plan, issues: plain(plan.issues), draftIssues: plain(plan.draftIssues) };
        });
        expect(planned).toEqual(upgraded);
        if ('items' in (upgraded as object)) compared += 1;
        else refused += 1;
      }),
      { numRuns: 200 },
    );
    // Neither answer is the only one that was compared.
    expect(compared).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(0);
  });
});
