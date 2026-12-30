// Frozen case suite: docs/contracts/configuration.md §10.1 to §10.5 and §10.8, the plan of any change
// of a tenant's pins (`planLayers`). How a suite works stands in `compose-cases.ts`. Every case
// compares the whole plan: pins, change list, documents, issues as `{ path, code }`, and what a plan
// of layers adds. The layers are given composed (§3.7), as the clause asks: no text here has a
// placeholder, and a pack that changed shows in the texts of the modules.
import type { RoleRules } from '@erp/permissions';
import { expect } from 'vitest';
import type {
  ChangeItem,
  ComposedLayer,
  ConfigDoc,
  ConfigIssue,
  ConfigObject,
  LayerManifest,
  LayerRef,
  LayersPlan,
  LayerTarget,
  ObjectPatch,
  Pin,
  UpgradeChoices,
} from '../../../src/contract.ts';
import { ConfigFormatError } from '../../../src/contract.ts';
import {
  change,
  deepFreeze,
  describeCases,
  docOf,
  id,
  type LayerCase,
  object,
} from './compose-cases.ts';

export type PlanLayers = (
  current: { layers: ComposedLayer[]; doc: unknown; draft?: unknown },
  next: ComposedLayer[],
  targets: readonly LayerTarget[],
  choices?: UpgradeChoices,
) => LayersPlan;

// ---------- the layers ----------

const [START, UNIT, WORK, LENDING, MUSIC] = [id(1), id(2), id(3), id(4), id(5)];
const T = { contact: id(11), unit: id(12), work: id(13), visit: id(14) };
const F = {
  contactName: id(21),
  unitName: id(22),
  cost: id(23),
  workTitle: id(24),
  workUnit: id(25),
  visitDay: id(26),
  length: id(27),
  power: id(28),
  keys: id(29),
};
const P = { unit: id(41), help: id(42) };
const N = { root: id(51), text: id(52) };
const R = { member: id(61), unit: id(62), work: id(63) };
const NAV = id(71);
/** What the tenant made itself. */
const OWN = { field: id(91), page: id(92) };

const allow = { allow: true };
const text = (value: string) => ({ en: value });
const type = (typeId: string, key: string, name: string, rev = 1): ConfigObject =>
  object(
    typeId,
    'record_type',
    key,
    { name: text(name), pluralName: text(`${name}s`), storage: 'json' },
    rev,
  );
const field = (
  fieldId: string,
  key: string,
  typeId: string,
  name: string,
  order: number,
  more: object = {},
): ConfigObject =>
  object(fieldId, 'field', key, { typeId, type: 'text', name: text(name), order, ...more });
const pageOf = (pageId: string, key: string, title: string, body: string, rev = 1): ConfigObject =>
  object(
    pageId,
    'page',
    key,
    {
      title: text(title),
      params: [],
      vars: [],
      root: {
        id: N.root,
        type: 'stack',
        v: 1,
        settings: {},
        children: [{ id: N.text, type: 'text', v: 1, settings: { text: body } }],
      },
    },
    rev,
  );
const role = (roleId: string, key: string, rules: RoleRules, rev = 1): ConfigObject =>
  object(roleId, 'role', key, { name: text(key), grants: {}, rules }, rev);

const startDoc = (): ConfigDoc =>
  docOf(
    type(T.contact, 'contact', 'Contact'),
    field(F.contactName, 'name', T.contact, 'Name', 10),
    role(R.member, 'member', { [T.contact]: { read: allow } }),
  );
const unitDoc = (): ConfigDoc =>
  docOf(
    type(T.unit, 'unit', 'Unit'),
    field(F.unitName, 'name', T.unit, 'Name', 10),
    field(F.cost, 'cost', T.unit, 'Cost', 20, { tags: ['margin'] }),
    pageOf(P.unit, 'unit_page', 'Units', 'All units'),
    role(R.unit, 'unit_viewer', { [T.unit]: { read: allow } }),
    object(NAV, 'nav_item', 'unit_nav', { label: text('Units'), order: 10, pageId: P.unit }),
  );
const workDoc = (): ConfigDoc =>
  docOf(
    type(T.work, 'work_order', 'Work order'),
    field(F.workTitle, 'title', T.work, 'Title', 10),
    field(F.workUnit, 'unit', T.work, 'Unit', 20, { type: 'reference', targetTypeId: T.unit }),
    role(R.work, 'work_crew', { [T.unit]: { read: allow }, [T.work]: { read: allow } }),
  );
const lendingDoc = (): ConfigDoc => docOf(field(F.power, 'len_power', T.unit, 'Power', 210));
const musicDoc = (): ConfigDoc => docOf(field(F.keys, 'mus_keys', T.unit, 'Keys', 210));

const manifest = (
  templateId: string,
  key: string,
  rank: number,
  requires: Record<string, number>,
): LayerManifest => ({
  id: templateId,
  key,
  name: text(`The ${key} module`),
  rank,
  requires,
  features: [],
  roles: [],
  when: {},
  types: {},
  options: {},
  extensible: {},
  tables: [],
  words: true,
});
type Kind = ComposedLayer['kind'];
const layer = (
  kind: Kind,
  templateId: string,
  key: string,
  version: number,
  doc: ConfigDoc,
  says: LayerManifest | null = null,
): ComposedLayer => ({ templateId, version, kind, key, doc, manifest: says, pack: null });
const start = (version = 1, doc = startDoc()) => layer('base', START, 'start', version, doc);
const unit = (version = 1, doc = unitDoc(), requires: Record<string, number> = {}) =>
  layer('module', UNIT, 'unit', version, doc, manifest(UNIT, 'unit', 10, requires));
const work = (version = 1, doc = workDoc(), requires: Record<string, number> = { unit: 1 }) =>
  layer('module', WORK, 'work', version, doc, manifest(WORK, 'work', 40, requires));
/** A pack without its document: `planLayers` reads the layers and no pack. */
const lending = (version = 1, doc = lendingDoc()) =>
  layer('pack', LENDING, 'lending', version, doc);
const music = (version = 1, doc = musicDoc()) => layer('pack', MUSIC, 'music', version, doc);

const refOf = ({ templateId, version, kind, key, manifest: says }: ComposedLayer): LayerRef => ({
  templateId,
  version,
  kind,
  key,
  rank: says && 'rank' in says ? says.rank : null,
});
const pinOf = ({ templateId, version }: Pin): Pin => ({ templateId, version });
const add = (l: ComposedLayer): LayerTarget => ({ do: 'add', layer: refOf(l) });
const upgrade = (l: ComposedLayer): LayerTarget => ({ do: 'upgrade', layer: refOf(l) });
const activate = ({ templateId }: Pin): LayerTarget => ({ do: 'activate', templateId });

/** A document with one object replaced by a changed one of a higher `rev`. */
const raise = (doc: ConfigDoc, objectId: string, body: object, rev = 2): ConfigDoc => {
  const next = change(doc, objectId, body as Record<string, unknown>);
  return { ...next, objects: next.objects.map((o) => (o.id === objectId ? { ...o, rev } : o)) };
};
const plus = (doc: ConfigDoc, ...objects: ConfigObject[]): ConfigDoc => ({
  ...doc,
  objects: [...doc.objects, ...objects],
});

// ---------- the tenant's document ----------

const base = (templateId: string, rev = 1) => ({ layer: templateId, rev });
/** An override with a whole body: what the tenant made of `of`, an object of the layer `from`. */
const override = (of: ConfigObject, from: string, body: object, rev = 1): ConfigObject =>
  ({ ...of, rev, base: base(from, of.rev), body: { ...of.body, ...body } }) as ConfigObject;
const tombstone = (of: ConfigObject, from: string): ConfigObject =>
  ({
    id: of.id,
    kind: of.kind,
    key: of.key,
    rev: 1,
    base: base(from, of.rev),
    removed: true,
  }) as ConfigObject;
const patch = (
  of: ConfigObject,
  from: string,
  change_: ObjectPatch,
  rev = 1,
  baseRev = of.rev,
): ConfigObject =>
  ({
    id: of.id,
    kind: of.kind,
    key: of.key,
    rev,
    base: base(from, baseRev),
    patch: change_,
  }) as unknown as ConfigObject;
/** The object of a document with this id. */
const at = (doc: ConfigDoc, objectId: string): ConfigObject =>
  doc.objects.find((o) => o.id === objectId) as ConfigObject;
/** A document as the stores write it: ascending by id. */
const tenant = (...objects: ConfigObject[]): ConfigDoc =>
  docOf(...objects.sort((a, b) => (a.id < b.id ? -1 : 1)));
const ownField = (typeId: string): ConfigObject => field(OWN.field, 'x_note', typeId, 'Note', 300);

// ---------- the answers ----------

const item = (
  of: ConfigObject,
  changeKind: ChangeItem['change'],
  more: Partial<ChangeItem> = {},
): ChangeItem => ({ id: of.id, kind: of.kind, key: of.key, change: changeKind, ...more });
const added = (of: ConfigObject): ChangeItem => item(of, 'added', { toRev: of.rev });
const changed = (of: ConfigObject, fromRev = 1, toRev = 2): ChangeItem =>
  item(of, 'changed', { fromRev, toRev });
const issue = (path: string, code: ConfigIssue['code']): ConfigIssue => ({ path, code });

interface Given {
  layers: ComposedLayer[];
  doc?: ConfigDoc;
  draft?: ConfigDoc;
  next: ComposedLayer[];
  targets: LayerTarget[];
  choices?: UpgradeChoices;
}
type Expected = Pick<LayersPlan, 'from' | 'to' | 'items'> &
  Partial<Omit<LayersPlan, 'targets' | 'pins'>>;

const plain = (issues: readonly ConfigIssue[]): ConfigIssue[] =>
  issues.map(({ path, code }) => ({ path, code }));
const planOf = (given: Given, expected: Expected): LayersPlan => ({
  pins: given.next.map(pinOf),
  targets: given.targets,
  doc: given.doc ?? docOf(),
  issues: [],
  draft: null,
  draftIssues: [],
  added: [],
  requires: [],
  widened: [],
  ...expected,
});
const call = (impl: PlanLayers, given: Given): LayersPlan => {
  const { layers, doc = docOf(), draft, next, targets, choices } = given;
  const current = { layers, doc, ...(draft === undefined ? {} : { draft }) };
  return impl(deepFreeze(current), deepFreeze(next), deepFreeze(targets), deepFreeze(choices));
};
/** The whole plan. `wrong` is the right one but for the members it names. */
function plans(
  title: string,
  given: Given,
  expected: Expected,
  wrong: Partial<LayersPlan>,
): LayerCase<PlanLayers> {
  const plan = planOf(given, expected);
  return {
    title: `plan: ${title}`,
    run: (impl) => {
      const got = call(impl, given);
      const { issues, draftIssues } = got;
      expect({ ...got, issues: plain(issues), draftIssues: plain(draftIssues) }).toEqual(plan);
    },
    right: () => structuredClone(plan),
    wrong: () => structuredClone({ ...plan, ...wrong }),
  };
}

// ---------- the cases ----------

const u = unitDoc();
const w = workDoc();
const s = startDoc();
/** Everything a module brings, in the order of the change list. */
const allAdded = (doc: ConfigDoc, ...ids: string[]): ChangeItem[] =>
  ids.map((objectId) => added(at(doc, objectId)));
const UNIT_ADDED = allAdded(u, T.unit, F.cost, F.unitName, NAV, P.unit, R.unit);
const WORK_ADDED = allAdded(w, T.work, F.workTitle, F.workUnit, R.work);

/** The role of the tenant that hides what is tagged `margin`. */
const hidesMargin = override(at(u, R.unit), UNIT, { tagRules: { margin: 'hidden' } });
const costWithoutTag = (): ConfigDoc => {
  const { tags: _tags, ...body } = at(u, F.cost).body as { tags?: string[] };
  const objects = u.objects.map((o) => (o.id === F.cost ? { ...o, rev: 2, body } : o));
  return { ...u, objects: objects as ConfigObject[] };
};
const keptCost = patch(at(u, F.cost), UNIT, { set: { '/tags': ['margin'] } }, 1, 2);
const TAG_GIVEN: Given = {
  layers: [start(), unit(), work()],
  doc: tenant(hidesMargin),
  next: [start(), unit(2, costWithoutTag()), work()],
  targets: [upgrade(unit(2))],
};
const tagItem = (take: 'tenant' | 'template'): ChangeItem =>
  item(at(u, F.cost), 'merged', {
    fromRev: 1,
    toRev: 2,
    units: [{ unit: '/tags', status: 'both', take, base: ['margin'], tenant: ['margin'] }],
  });
const unitFrom = { from: pinOf(unit()), to: pinOf(unit(2)) };

/** `u` with a page whose text and title are new. */
const newPage = raise(
  u,
  P.unit,
  (
    pageOf(P.unit, 'unit_page', 'Stock', 'The whole stock') as {
      body: object;
    }
  ).body,
);
const ownPage = (title: string) => override(at(u, P.unit), UNIT, { title: text(title) });
const titlePatch = (rev = 1, baseRev = 1) =>
  patch(at(u, P.unit), UNIT, { set: { '/title/en': 'Ours' } }, rev, baseRev);
const titleItem = (more: Partial<ChangeItem> = {}, take: 'tenant' | 'template' = 'tenant') =>
  item(at(u, P.unit), 'merged', {
    fromRev: 1,
    toRev: 2,
    units: [
      {
        unit: '/title/en',
        status: 'both',
        take,
        base: 'Units',
        template: 'Stock',
        tenant: 'Ours',
      },
    ],
    ...more,
  });

/** `u` with a type of its own that the next version no longer has. */
const visit = type(T.visit, 'visit', 'Visit');
const visitDay = field(F.visitDay, 'day', T.visit, 'Day', 10);
const withVisits = plus(u, visit, visitDay);
const adopted = (of: ConfigObject, from = UNIT): ConfigObject =>
  ({ ...of, rev: 1, base: base(from, of.rev) }) as ConfigObject;

/** The layer of units as the pack `lending`, and as `music`, words it. */
const wordsOf = (one: string, many: string): ConfigDoc =>
  change(
    change(
      change(u, T.unit, { name: text(one), pluralName: text(many) }),
      P.unit,
      (pageOf(P.unit, 'unit_page', many, `All ${many}`) as { body: object }).body as Record<
        string,
        unknown
      >,
    ),
    NAV,
    { label: text(many) },
  );
const machines = wordsOf('Machine', 'Machines');
const instruments = wordsOf('Instrument', 'Instruments');
const reworded = (of: ConfigObject): ChangeItem => changed(of, 1, 1);

const more = (typeId: string): RoleRules => ({ [typeId]: { read: allow, create: allow } });

export const planCases: readonly LayerCase<PlanLayers>[] = [
  // ---------- §10.8, over an upgrade of the second layer ----------
  plans(
    'a tag of a field that the company hides by is kept when the second layer drops it',
    TAG_GIVEN,
    { ...unitFrom, items: [tagItem('tenant')], doc: tenant(hidesMargin, keptCost) },
    { items: [changed(at(u, F.cost))], doc: tenant(hidesMargin) },
  ),
  plans(
    'a tag that staff give up goes',
    { ...TAG_GIVEN, choices: { [F.cost]: { '/tags': 'template' } } },
    { ...unitFrom, items: [tagItem('template')], doc: tenant(hidesMargin), widened: [R.unit] },
    { items: [tagItem('tenant')], doc: tenant(hidesMargin, keptCost) },
  ),
  // ---------- a module is added ----------
  plans(
    'a module that is added brings every object, and from is null',
    { layers: [start()], next: [start(), unit()], targets: [add(unit())] },
    { from: null, to: pinOf(unit()), items: UNIT_ADDED, added: [refOf(unit())] },
    { from: pinOf(unit()) },
  ),
  plans(
    'a module that is added again meets what the company holds of it: kept, overridden and hidden',
    {
      layers: [start()],
      doc: tenant(ownPage('Ours'), tombstone(at(u, NAV), UNIT)),
      next: [start(), unit()],
      targets: [add(unit())],
    },
    {
      from: null,
      to: pinOf(unit()),
      added: [refOf(unit())],
      items: UNIT_ADDED.map((i) =>
        i.id === P.unit
          ? { ...i, change: 'kept' as const, reason: 'overridden' as const }
          : i.id === NAV
            ? { ...i, change: 'kept' as const, reason: 'hidden' as const }
            : i,
      ),
    },
    { items: UNIT_ADDED },
  ),
  plans(
    'two modules added at once: one needs what the other brings, and nothing is missing',
    {
      layers: [start()],
      next: [start(), unit(), work()],
      targets: [add(work()), add(unit())],
    },
    {
      from: null,
      to: pinOf(work()),
      added: [refOf(unit()), refOf(work())],
      items: allAdded(
        plus(u, ...w.objects),
        T.unit,
        T.work,
        F.cost,
        F.unitName,
        F.workTitle,
        F.workUnit,
        NAV,
        P.unit,
        R.unit,
        R.work,
      ),
    },
    {
      requires: [{ module: 'work', needs: 'unit', version: 1 }],
      issues: [issue('pins.work', 'requires')],
    },
  ),
  // ---------- requires ----------
  plans(
    'a module whose needs are not there: requires, and the reference that names nothing',
    { layers: [start()], next: [start(), work()], targets: [add(work())] },
    {
      from: null,
      to: pinOf(work()),
      added: [refOf(work())],
      items: WORK_ADDED,
      requires: [{ module: 'work', needs: 'unit', version: 1 }],
      issues: [
        issue(`objects.${F.workUnit}`, 'invalid_target'),
        issue(`objects.${R.work}`, 'missing_ref'),
        issue('pins.work', 'requires'),
      ],
    },
    { requires: [] },
  ),
  plans(
    'a module that needs a newer version of another one',
    {
      layers: [start(), unit(), work()],
      next: [start(), unit(), work(2, workDoc(), { unit: 3 })],
      targets: [upgrade(work(2))],
    },
    {
      from: pinOf(work()),
      to: pinOf(work(2)),
      items: [],
      requires: [{ module: 'work', needs: 'unit', version: 3 }],
      issues: [issue('pins.work', 'requires')],
    },
    { issues: [] },
  ),
  plans(
    'a module that lacks two others: each is in requires, by key, and the module has one issue',
    {
      layers: [start(), unit()],
      next: [start(), unit(), work(1, workDoc(), { unit: 2, buying: 1 })],
      targets: [add(work())],
    },
    {
      from: null,
      to: pinOf(work()),
      added: [refOf(work())],
      items: WORK_ADDED,
      requires: [
        { module: 'work', needs: 'buying', version: 1 },
        { module: 'work', needs: 'unit', version: 2 },
      ],
      issues: [issue('pins.work', 'requires')],
    },
    { issues: [issue('pins.work', 'requires'), issue('pins.work', 'requires')] },
  ),
  {
    title: 'plan: the message of a broken requires names both modules',
    run: (impl) => {
      const plan = call(impl, {
        layers: [start(), unit()],
        next: [start(), unit(), work(1, workDoc(), { unit: 2 })],
        targets: [add(work())],
      });
      const broken = plan.issues.filter((i) => i.code === 'requires');
      expect(broken.map((i) => i.path)).toEqual(['pins.work']);
      const message = broken[0]?.message ?? '';
      expect(message).toMatch(/\bwork\b/);
      expect(message).toMatch(/\bunit\b/);
    },
    right: (current, next, targets) =>
      planOf({ ...current, doc: docOf(), next, targets: [...targets] } as Given, {
        from: null,
        to: pinOf(work()),
        items: [],
        issues: [{ ...issue('pins.work', 'requires'), message: 'work needs unit 2' }],
      }),
    wrong: (current, next, targets) =>
      planOf({ ...current, doc: docOf(), next, targets: [...targets] } as Given, {
        from: null,
        to: pinOf(work()),
        items: [],
        issues: [{ ...issue('pins.work', 'requires'), message: 'work' }],
      }),
  },
  // ---------- upgrades ----------
  plans(
    'the second layer is upgraded: added, changed and removed, and the layers beside it are not in the list',
    {
      layers: [start(), unit(1, plus(u, pageOf(P.help, 'unit_help', 'Help', 'Ask us'))), work()],
      next: [
        start(),
        unit(
          2,
          plus(
            raise(u, T.unit, { name: text('Item') }),
            field(F.length, 'length', T.unit, 'Length', 30),
          ),
        ),
        work(),
      ],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [
        changed(at(u, T.unit)),
        added(field(F.length, 'length', T.unit, 'Length', 30)),
        item(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), 'removed', { fromRev: 1 }),
      ],
    },
    {
      items: [changed(at(u, T.unit)), added(field(F.length, 'length', T.unit, 'Length', 30))],
    },
  ),
  plans(
    'two layers upgraded at once give one list in the order of kinds and keys',
    {
      layers: [start(), unit(), work()],
      next: [
        start(),
        unit(2, raise(newPage, F.unitName, { name: text('Title') })),
        work(
          5,
          raise(raise(w, T.work, { name: text('Job') }, 3), F.workTitle, { name: text('Subject') }),
        ),
      ],
      targets: [upgrade(work(5)), upgrade(unit(2))],
    },
    {
      from: pinOf(work()),
      to: pinOf(work(5)),
      items: [
        changed(at(w, T.work), 1, 3),
        changed(at(u, F.unitName)),
        changed(at(w, F.workTitle)),
        changed(at(u, P.unit)),
      ],
    },
    {
      items: [
        changed(at(w, T.work), 1, 3),
        changed(at(w, F.workTitle)),
        changed(at(u, F.unitName)),
        changed(at(u, P.unit)),
      ],
    },
  ),
  plans(
    'the base is upgraded below a module, whose objects stay',
    {
      layers: [start(), unit()],
      doc: tenant(ownField(T.unit)),
      next: [start(2, raise(s, F.contactName, { name: text('Full name') })), unit()],
      targets: [upgrade(start(2))],
    },
    { from: pinOf(start()), to: pinOf(start(2)), items: [changed(at(s, F.contactName))] },
    { doc: docOf() },
  ),
  plans(
    'a patch over a page of the second layer is merged, and its base names that layer',
    {
      layers: [start(), unit(), work()],
      doc: tenant(titlePatch()),
      next: [start(), unit(2, newPage), work()],
      targets: [upgrade(unit(2))],
    },
    { ...unitFrom, items: [titleItem()], doc: tenant(titlePatch(2, 2)) },
    {
      doc: tenant(patch(at(u, P.unit), START, { set: { '/title/en': 'Ours' } }, 2, 2)),
    },
  ),
  plans(
    'staff give the change of a patch up: no entry stays',
    {
      layers: [start(), unit()],
      doc: tenant(titlePatch()),
      next: [start(), unit(2, newPage)],
      targets: [upgrade(unit(2))],
      choices: { [P.unit]: { '/title/en': 'template' } },
    },
    { ...unitFrom, items: [titleItem({}, 'template')], doc: docOf() },
    { doc: tenant(titlePatch(2, 2)) },
  ),
  {
    title: 'plan: a choice that names no merged item of the plan is refused',
    run: (impl) => {
      let thrown: { code?: string; issues?: ConfigIssue[] } | undefined;
      try {
        call(impl, {
          layers: [start(), unit(), work()],
          doc: tenant(titlePatch()),
          next: [start(), unit(2, newPage), work()],
          targets: [upgrade(unit(2))],
          choices: { [F.workTitle]: { '/name/en': 'template' } },
        });
      } catch (error) {
        thrown = error as typeof thrown;
      }
      expect(thrown?.code).toBe('CONFIG_FORMAT');
      expect(plain(thrown?.issues ?? [])).toEqual([issue('choices', 'invalid_shape')]);
    },
    right: () => {
      throw new ConfigFormatError([issue('choices', 'invalid_shape')]);
    },
    // Ignores the choice.
    wrong: (current, next, targets) =>
      planOf(
        { ...(current as Given), next, targets: [...targets] },
        {
          ...unitFrom,
          items: [titleItem()],
          doc: tenant(titlePatch(2, 2)),
        },
      ),
  },
  plans(
    'a tombstone: what changes below it stays hidden, what goes below it is not in the list',
    {
      layers: [start(), unit(1, plus(u, pageOf(P.help, 'unit_help', 'Help', 'Ask us')))],
      doc: tenant(
        tombstone(at(u, NAV), UNIT),
        tombstone(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), UNIT),
      ),
      next: [start(), unit(2, raise(u, NAV, { label: text('Stock') }))],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [item(at(u, NAV), 'kept', { reason: 'hidden', fromRev: 1, toRev: 2 })],
    },
    { items: [changed(at(u, NAV))] },
  ),
  plans(
    'an override whose object goes stays, a patch as the whole body it made',
    {
      layers: [start(), unit(1, plus(u, pageOf(P.help, 'unit_help', 'Help', 'Ask us'))), work()],
      doc: tenant(
        patch(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), UNIT, {
          set: { '/title/en': 'Our help' },
        }),
      ),
      next: [start(), unit(2), work()],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [
        item(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), 'kept', {
          reason: 'overridden',
          fromRev: 1,
        }),
      ],
      doc: tenant(
        override(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), UNIT, {
          title: text('Our help'),
        }),
      ),
    },
    { doc: docOf() },
  ),
  plans(
    'a type the company extended is adopted with its fields, under the layer it came from',
    {
      layers: [start(), unit(1, withVisits), work()],
      doc: tenant(ownField(T.visit)),
      next: [start(), unit(2), work()],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [
        item(visit, 'kept', { reason: 'extended', fromRev: 1 }),
        item(visitDay, 'kept', { reason: 'extended', fromRev: 1 }),
      ],
      doc: tenant(adopted(visit), adopted(visitDay), ownField(T.visit)),
    },
    {
      items: [
        item(visit, 'kept', { reason: 'extended', fromRev: 1 }),
        item(visitDay, 'removed', { fromRev: 1 }),
      ],
      doc: tenant(adopted(visit), ownField(T.visit)),
    },
  ),
  plans(
    'what is adopted while two layers are upgraded names the layer it came from, not the first target',
    {
      layers: [start(), unit(1, withVisits), work()],
      doc: tenant(ownField(T.visit)),
      next: [start(), unit(2), work(2, raise(w, F.workTitle, { name: text('Subject') }))],
      targets: [upgrade(work(2)), upgrade(unit(2))],
    },
    {
      from: pinOf(work()),
      to: pinOf(work(2)),
      items: [
        item(visit, 'kept', { reason: 'extended', fromRev: 1 }),
        item(visitDay, 'kept', { reason: 'extended', fromRev: 1 }),
        changed(at(w, F.workTitle)),
      ],
      doc: tenant(adopted(visit), adopted(visitDay), ownField(T.visit)),
    },
    { doc: tenant(adopted(visit, WORK), adopted(visitDay, WORK), ownField(T.visit)) },
  ),
  // ---------- packs ----------
  plans(
    'a pack changed only in its words: the list has the texts that changed and nothing else',
    {
      layers: [start(), unit(1, machines), work(), lending()],
      next: [start(), unit(1, instruments), work(), lending(2)],
      targets: [upgrade(lending(2))],
    },
    {
      from: pinOf(lending()),
      to: pinOf(lending(2)),
      items: [reworded(at(u, T.unit)), reworded(at(u, NAV)), reworded(at(u, P.unit))],
    },
    { items: [] },
  ),
  plans(
    'another pack is activated: only the texts that changed are in the list, from and to are one pin',
    {
      layers: [start(), unit(1, machines), work(), music(), lending()],
      next: [start(), unit(1, instruments), work(), lending(), music()],
      targets: [activate(music())],
    },
    {
      from: pinOf(music()),
      to: pinOf(music()),
      items: [reworded(at(u, T.unit)), reworded(at(u, NAV)), reworded(at(u, P.unit))],
    },
    {
      items: [
        reworded(at(u, T.unit)),
        reworded(at(u, F.unitName)),
        reworded(at(u, NAV)),
        reworded(at(u, P.unit)),
      ],
    },
  ),
  plans(
    'an override that keeps a former word is kept, like any other',
    {
      layers: [start(), unit(1, machines), lending()],
      doc: tenant(override(at(machines, NAV), UNIT, { label: text('Our machines') })),
      next: [start(), unit(1, instruments), lending(), music()],
      targets: [add(music())],
    },
    {
      from: null,
      to: pinOf(music()),
      added: [refOf(music())],
      items: [
        reworded(at(u, T.unit)),
        added(at(musicDoc(), F.keys)),
        item(at(u, NAV), 'kept', { reason: 'overridden', fromRev: 1, toRev: 1 }),
        reworded(at(u, P.unit)),
      ],
    },
    {
      items: [
        reworded(at(u, T.unit)),
        added(at(musicDoc(), F.keys)),
        reworded(at(u, NAV)),
        reworded(at(u, P.unit)),
      ],
    },
  ),
  // ---------- all three kinds of target ----------
  plans(
    'a repair: a module added, another raised and the active pack named, all in one plan',
    {
      layers: [start(), unit(), lending()],
      next: [start(), unit(2, raise(u, T.unit, { name: text('Item') })), work(), lending()],
      targets: [upgrade(unit(2)), add(work()), activate(lending())],
    },
    {
      ...unitFrom,
      added: [refOf(work())],
      items: [
        changed(at(u, T.unit)),
        added(at(w, T.work)),
        added(at(w, F.workTitle)),
        added(at(w, F.workUnit)),
        added(at(w, R.work)),
      ],
    },
    { added: [refOf(unit(2)), refOf(work())] },
  ),
  // ---------- roles ----------
  plans(
    'widened: roles that allow more, also on a new type; not one that lost, nor one that is new',
    {
      layers: [start(), unit(1, raise(u, R.unit, { rules: more(T.unit) }, 1)), work()],
      next: [
        start(2, raise(s, R.member, { rules: more(T.contact) })),
        unit(2, plus(raise(u, R.unit, {}), role(id(64), 'unit_new', more(T.unit)))),
        work(
          2,
          raise(plus(w, visit), R.work, {
            rules: {
              [T.unit]: { read: allow },
              [T.work]: { read: allow },
              [T.visit]: { read: allow },
            },
          }),
        ),
      ],
      targets: [upgrade(start(2)), upgrade(unit(2)), upgrade(work(2))],
    },
    {
      from: pinOf(start()),
      to: pinOf(start(2)),
      items: [
        added(visit),
        changed(at(s, R.member)),
        added(role(id(64), 'unit_new', more(T.unit))),
        changed(at(u, R.unit)),
        changed(at(w, R.work)),
      ],
      widened: [R.member, R.work],
    },
    { widened: [R.member, R.unit, R.work] },
  ),
  // ---------- §10.5 ----------
  plans(
    'an open draft goes with it: what it touched is kept and rebased, what it dropped is restored',
    {
      layers: [start(), unit(), work()],
      doc: tenant(override(at(u, NAV), UNIT, { label: text('Our units') })),
      draft: tenant(titlePatch(4), ownField(T.unit)),
      next: [start(), unit(2, raise(newPage, NAV, { label: text('Stock') })), work()],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [
        item(at(u, NAV), 'kept', {
          reason: 'overridden',
          fromRev: 1,
          toRev: 2,
          draft: 'restored',
        }),
        { ...changed(at(u, P.unit)), draft: 'kept' },
      ],
      draft: tenant(titlePatch(4, 2), ownField(T.unit)),
    },
    { draft: tenant(titlePatch(4), ownField(T.unit)) },
  ),
  plans(
    'what a draft lacks is said of the draft alone and refuses nothing',
    {
      layers: [start(), unit(1, plus(u, pageOf(P.help, 'unit_help', 'Help', 'Ask us')))],
      draft: tenant(
        object(OWN.page, 'nav_item', 'x_help', { label: text('Help'), order: 5, pageId: P.help }),
      ),
      next: [start(), unit(2)],
      targets: [upgrade(unit(2))],
    },
    {
      ...unitFrom,
      items: [item(pageOf(P.help, 'unit_help', 'Help', 'Ask us'), 'removed', { fromRev: 1 })],
      draft: tenant(
        object(OWN.page, 'nav_item', 'x_help', { label: text('Help'), order: 5, pageId: P.help }),
      ),
      draftIssues: [issue(`objects.${OWN.page}`, 'missing_ref')],
    },
    { issues: [issue(`objects.${OWN.page}`, 'missing_ref')], draftIssues: [] },
  ),
];

/** Runs every case of §10 on several layers against `impl`, one `it` per case. */
export const describePlan = (impl: PlanLayers): void =>
  describeCases('planLayers', planCases, impl);
