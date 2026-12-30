// Frozen case suite: docs/contracts/configuration.md §3.7, the document of a pin. A suite is a list
// of cases that takes the function it judges as an argument, so nothing here is red, skipped or
// pending: `self.test.ts` proves that every case fails against its own wrong implementation, and
// the step that builds `composeLayers` hands it over in one small file and changes nothing here.
// Every case compares the whole answer; each layer the clause hands on as it is must be the very
// object that was given. What is given is frozen, so a function that writes into it fails.
import type { IndustryPack } from '@erp/industry-packs';
import type { RoleRules } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import type {
  BaseManifest,
  BlockNode,
  ConfigDoc,
  ConfigLayer,
  ConfigObject,
  Json,
  LayerManifest,
  LiveObject,
  ObjectBodies,
  ObjectKind,
  RawLayer,
} from '../../../src/contract.ts';

export type ComposeLayers = (raw: readonly RawLayer[]) => ConfigLayer[];

// ---------- what the three suites share ----------

/** One case of a suite: `run` judges a function of the type `I` and throws where it is wrong. */
export interface LayerCase<I> {
  title: string;
  run(impl: I): void;
  /** Wrong in the one thing this case is about: `run` must refuse it. */
  wrong: I;
  /** Gives the answer written in the case, which `run` must take. */
  right?: I;
}
/** One `it` per case, under the title of the case. */
export function describeCases<I>(name: string, cases: readonly LayerCase<I>[], impl: I): void {
  describe(name, () => {
    for (const c of cases) it(c.title, () => c.run(impl));
  });
}
/** Freezes a value to the bottom and returns it. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const member of Object.values(value)) deepFreeze(member);
  }
  return value;
}
/** The ids of the suites: lower-case UUIDs that end in `n`. */
export const id = (n: number): string => `0190f480-0000-7000-8000-${String(n).padStart(12, '0')}`;
/** An object of a layer. */
export const object = <K extends ObjectKind>(
  objectId: string,
  kind: K,
  key: string,
  body: ObjectBodies[K],
  rev = 1,
): ConfigObject => ({ id: objectId, kind, key, rev, body }) as LiveObject as ConfigObject;
/** A document of the current format, its objects in the order given. */
export const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });

// ---------- what is composed here ----------

const [BASE, UNIT, WORK, LENDING, MUSIC, STAGE] = [id(1), id(2), id(3), id(4), id(5), id(6)];
/** Record types. */
const T = { contact: id(11), unit: id(12), work: id(13), visit: id(14) };
const F = {
  contactName: id(21),
  unitName: id(22),
  unitClass: id(23),
  unitState: id(24),
  workTitle: id(25),
  workUnit: id(26),
  power: id(27),
  place: id(28),
  visitDay: id(29),
};
const P = { home: id(41), unit: id(42), work: id(43) };
const N = { root: id(51), about: id(52), jobs: id(53), jobsList: id(54), last: id(55) };
const R = { member: id(61), unit: id(62), work: id(63) };
const NAV = id(71);
const VIEW = id(72);
const FLOW = id(73);
const STEP = id(74);

const allow = { allow: true };
const node = (nodeId: string, type: string, settings: BlockNode['settings'], more = {}) =>
  ({ id: nodeId, type, v: 1, settings, ...more }) as BlockNode;
const page = (pageId: string, key: string, title: Record<string, string>, root: BlockNode) =>
  object(pageId, 'page', key, { title, params: [], vars: [], root });

const baseObjects = (): ConfigObject[] => [
  object(T.contact, 'record_type', 'contact', {
    name: { en: 'Contact', sv: 'Kontakt' },
    pluralName: { en: 'Contacts', sv: 'Kontakter' },
    storage: 'json',
    labelFieldId: F.contactName,
  }),
  object(F.contactName, 'field', 'name', {
    typeId: T.contact,
    type: 'text',
    name: { en: 'Name', sv: 'Namn' },
    order: 10,
  }),
  page(P.home, 'home', { en: 'Home' }, node(N.root, 'text', { text: { en: 'Welcome' } })),
  object(R.member, 'role', 'member', {
    name: { en: 'Member' },
    grants: {},
    rules: { [T.contact]: { read: allow } },
  }),
];
/** A workflow of the base that starts at a work order. */
const flow = (): ConfigObject =>
  object(FLOW, 'workflow', 'tell_members', {
    name: { en: 'Tell members' },
    enabled: true,
    trigger: { kind: 'record', typeId: T.work, on: ['created'] },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [{ id: STEP, type: 'notify', to: { roles: [R.member] }, title: { en: '{record}' } }],
  });
const STATE_NAMES = [
  { id: 'expected', label: { en: 'Expected', sv: 'Väntad' } },
  { id: 'in_preparation', label: { en: 'In preparation', sv: 'Iordningställs' } },
  { id: 'reserved', label: { en: 'Reserved', sv: 'Reserverad' } },
];
const OTHER = { id: 'other', label: { en: 'Other', sv: 'Annat' } };
const unitObjects = (): ConfigObject[] => [
  object(T.unit, 'record_type', 'unit', {
    name: { en: '$t(words:unit.oneCap)', sv: '$t(words:unit.oneCap)' },
    pluralName: { en: '$t(words:unit.manyCap)', sv: '$t(words:unit.manyCap)' },
    storage: 'json',
    labelFieldId: F.unitName,
  }),
  object(F.unitName, 'field', 'name', {
    typeId: T.unit,
    type: 'text',
    name: { en: 'Name', sv: 'Namn' },
    order: 10,
  }),
  object(F.unitClass, 'field', 'class', {
    typeId: T.unit,
    type: 'choice',
    name: { en: 'Class', sv: 'Klass' },
    order: 20,
    options: [structuredClone(OTHER)],
  }),
  object(F.unitState, 'field', 'state', {
    typeId: T.unit,
    type: 'choice',
    name: { en: 'State', sv: 'Läge' },
    order: 30,
    options: structuredClone(STATE_NAMES),
  }),
  page(
    P.unit,
    'unit_page',
    { en: '$t(words:unit.oneCap)' },
    node(
      N.root,
      'stack',
      {},
      {
        children: [
          node(N.about, 'text', { text: 'About $t(words:unit.the)' }),
          node(N.jobs, 'section', {}, { children: [node(N.jobsList, 'list', { typeId: T.work })] }),
          node(N.last, 'fields', { typeId: T.unit }),
        ],
      },
    ),
  ),
  object(R.unit, 'role', 'unit_manager', {
    name: { en: 'Keeper' },
    grants: {},
    rules: { [T.unit]: { read: allow, create: allow }, [T.work]: { read: allow } },
  }),
];
const workObjects = (): ConfigObject[] => [
  object(T.work, 'record_type', 'work_order', {
    name: { en: 'Work order' },
    pluralName: { en: 'Work orders' },
    storage: 'json',
    labelFieldId: F.workTitle,
  }),
  object(F.workTitle, 'field', 'title', {
    typeId: T.work,
    type: 'text',
    name: { en: 'Title' },
    order: 10,
  }),
  object(F.workUnit, 'field', 'unit', {
    typeId: T.work,
    type: 'reference',
    targetTypeId: T.unit,
    name: { en: '$t(words:unit.oneCap)' },
    order: 20,
  }),
  object(R.work, 'role', 'work_crew', {
    name: { en: 'Crew' },
    grants: {},
    rules: { [T.unit]: { read: allow }, [T.work]: { read: allow, update: allow } },
  }),
];

/** The classes of `lending` as options; the second one is retired. */
const LIFT = { id: 'len_lift', label: { en: 'Lift', sv: 'Lyft' } };
const PRESS = { id: 'len_press', label: { en: 'Press', sv: 'Press' } };

const manifestOf = (key: string, rank: number, over: Partial<LayerManifest>): LayerManifest => ({
  id: key === 'unit' ? UNIT : WORK,
  key,
  name: { en: key },
  rank,
  requires: {},
  features: [],
  roles: [],
  when: {},
  types: {},
  options: {},
  extensible: {},
  tables: [],
  words: false,
  ...over,
});
const base = (doc = docOf(...baseObjects()), manifest: BaseManifest | null = null): RawLayer => ({
  templateId: BASE,
  version: 1,
  kind: 'base',
  key: 'start',
  doc,
  manifest,
  pack: null,
});
const module = (manifest: LayerManifest, doc: ConfigDoc): RawLayer => ({
  templateId: manifest.id,
  version: 1,
  kind: 'module',
  key: manifest.key,
  doc,
  manifest,
  pack: null,
});
const unit = (over: Partial<LayerManifest> = {}, doc = docOf(...unitObjects())): RawLayer =>
  module(
    manifestOf('unit', 10, {
      when: { [N.jobs]: ['work'] },
      types: { [T.unit]: 'unit' },
      options: { [F.unitClass]: 'unit.classes', [F.unitState]: 'unit.states' },
      extensible: { unit: { class: 'class' } },
      roles: [{ id: R.unit, for: 'choose' }],
      words: true,
      ...over,
    }),
    doc,
  );
const work = (over: Partial<LayerManifest> = {}, doc = docOf(...workObjects())): RawLayer =>
  module(
    manifestOf('work', 40, {
      when: { [F.workUnit]: ['unit'] },
      types: { [T.work]: 'work_order' },
      extensible: { work_order: { class: null } },
      roles: [{ id: R.work, for: 'choose' }],
      words: true,
      ...over,
    }),
    doc,
  );

type PackUnit = NonNullable<IndustryPack['unit']>;
type PackClass = PackUnit['classes'][number];
const classOf = (key: string, name: Record<string, string>, retired?: boolean): PackClass => ({
  key,
  name,
  namePlural: name,
  icon: 'tool',
  measure: null,
  measureUnit: null,
  identifiers: [],
  main: null,
  fields: [],
  required: [],
  publicFields: [],
  storable: false,
  ...(retired === undefined ? {} : { retired }),
});
interface PackParts {
  words?: IndustryPack['words'];
  classes?: PackClass[];
  states?: PackUnit['states']['words'];
  hidden?: PackUnit['states']['hidden'];
}
/** The layer of a pack of an invented industry; its fields are given as objects of the layer. */
const pack = (
  templateId: string,
  key: string,
  { words = {}, classes = [], states = {}, hidden = [] }: PackParts,
  ...fields: ConfigObject[]
): RawLayer => ({
  templateId,
  version: 1,
  kind: 'pack',
  key,
  doc: docOf(...fields),
  manifest: null,
  pack: {
    format: 1,
    key,
    prefix: key.slice(0, 3),
    name: { en: key, sv: key },
    description: { en: key, sv: key },
    words,
    ai: { about: { en: key }, avoid: {} },
    playbook: null,
    modules: ['unit', 'work'],
    roleSets: [],
    unit: {
      identifiers: [],
      classes,
      states: { words: states, hidden, forbidden: [] },
      equipment: [],
    },
    fields: [],
    sections: {},
  },
});
const power = (): ConfigObject =>
  object(F.power, 'field', 'len_power', {
    typeId: T.unit,
    type: 'number',
    name: { en: 'Power', sv: 'Effekt' },
    order: 210,
    showWhen: { formula: 'IN(class, "len_lift", "len_press")' },
  });
const place = (): ConfigObject =>
  object(F.place, 'field', 'len_place', {
    typeId: T.work,
    type: 'text',
    name: { en: 'Place', sv: 'Plats' },
    order: 210,
  });
const MACHINE = {
  en: { one: 'machine', many: 'machines', a: 'a machine', the: 'the machine' },
  sv: { one: 'maskin', many: 'maskiner', a: 'en maskin', the: 'maskinen', theMany: 'maskinerna' },
};
const lending = (parts: PackParts = {}, fields = [power(), place()]): RawLayer =>
  pack(
    LENDING,
    'lending',
    {
      words: { unit: { en: { ...MACHINE.en, theMany: 'the machines' }, sv: MACHINE.sv } },
      classes: [classOf(LIFT.id, LIFT.label), classOf(PRESS.id, PRESS.label, true)],
      states: { in_preparation: { en: 'Being checked', sv: 'Kontrolleras' } },
      hidden: ['reserved'],
      ...parts,
    },
    ...fields,
  );

// ---------- the answers ----------

/** A document without some of its objects. */
export const without = (doc: ConfigDoc, ...ids: string[]): ConfigDoc => ({
  ...doc,
  objects: doc.objects.filter((o) => !ids.includes(o.id)),
});
/** A document with members of one body replaced. */
export const change = (
  doc: ConfigDoc,
  objectId: string,
  body: Record<string, unknown>,
): ConfigDoc => ({
  ...doc,
  objects: doc.objects.map((o) =>
    o.id === objectId ? ({ ...o, body: { ...o.body, ...body } } as ConfigObject) : o,
  ),
});
/** The module of work with nothing about units: always handed on as it is. */
const workOnly = (): RawLayer =>
  work({ when: {} }, without(docOf(...workObjects()), F.workUnit, R.work));
const pageRoot = (children: BlockNode[]): BlockNode => node(N.root, 'stack', {}, { children });
const [ABOUT, JOBS, LAST] = [
  (text: string) => node(N.about, 'text', { text }),
  () => node(N.jobs, 'section', {}, { children: [node(N.jobsList, 'list', { typeId: T.work })] }),
  () => node(N.last, 'fields', { typeId: T.unit }),
];
/** The module of units beside `work` and `lending`: the words, the options, nothing left out. */
const unitAsMachines = (): ConfigDoc => {
  let doc = docOf(...unitObjects());
  doc = change(doc, T.unit, {
    name: { en: 'Machine', sv: 'Maskin' },
    pluralName: { en: 'Machines', sv: 'Maskiner' },
  });
  doc = change(doc, F.unitClass, { options: [LIFT, PRESS, OTHER] });
  doc = change(doc, F.unitState, {
    options: [
      STATE_NAMES[0],
      { id: 'in_preparation', label: { en: 'Being checked', sv: 'Kontrolleras' } },
      STATE_NAMES[2],
    ],
  });
  return change(doc, P.unit, {
    title: { en: 'Machine' },
    root: pageRoot([ABOUT('About the machine'), JOBS(), LAST()]),
  });
};
const workAsMachines = (): ConfigDoc =>
  change(docOf(...workObjects()), F.workUnit, { name: { en: 'Machine' } });
/** The same without the module of work: its node and the rule for its type are gone. */
const unitAlone = (doc: ConfigDoc, about: string): ConfigDoc =>
  change(change(doc, P.unit, { root: pageRoot([ABOUT(about), LAST()]) }), R.unit, {
    rules: { [T.unit]: { read: allow, create: allow } },
  });
const unitNeutral = (): ConfigDoc => {
  const doc = change(docOf(...unitObjects()), T.unit, {
    name: { en: 'Unit', sv: 'Enhet' },
    pluralName: { en: 'Units', sv: 'Enheter' },
  });
  return change(doc, P.unit, {
    title: { en: 'Unit' },
    root: pageRoot([ABOUT('About the unit'), JOBS(), LAST()]),
  });
};

/** The layer comes back as the very object that was given. */
const SAME = 'same';
type Answer = ConfigDoc | typeof SAME;
type Spoil = (doc: ConfigDoc) => ConfigDoc;

const answerOf = (raw: readonly RawLayer[], docs: readonly Answer[]): RawLayer[] =>
  raw.map((layer, i) => {
    const doc = docs[i] ?? SAME;
    return doc === SAME ? layer : { ...layer, doc };
  });
/** The whole answer: each document, and which layers are handed on as they are. */
function judge(impl: ComposeLayers, raw: readonly RawLayer[], docs: readonly Answer[]): void {
  const out = impl(deepFreeze(raw));
  expect(out).toEqual(answerOf(raw, docs));
  docs.forEach((doc, i) => {
    if (doc === SAME) expect(out[i], `layer ${i}`).toBe(raw[i]);
  });
}
/**
 * `raw` gives `docs`, one per layer. `wrong` is the right answer with the document of the layer
 * `at` spoiled.
 */
function composes(
  title: string,
  raw: () => RawLayer[],
  docs: () => Answer[],
  at: number,
  spoil: Spoil,
): LayerCase<ComposeLayers> {
  const right: ComposeLayers = (given) => answerOf(given, docs());
  return {
    title: `compose: ${title}`,
    run: (impl) => {
      const given = raw();
      expect(given).toHaveLength(docs().length);
      judge(impl, given, docs());
    },
    right,
    wrong: (given) =>
      right(given).map((layer, i) =>
        i === at ? { ...layer, doc: spoil(structuredClone(layer.doc) as ConfigDoc) } : layer,
      ),
  };
}
/** Every layer is handed on as the same object; equal copies are wrong. */
const handsOn = (title: string, raw: () => RawLayer[]): LayerCase<ComposeLayers> => ({
  title: `compose: ${title}`,
  run: (impl) => {
    const given = raw();
    judge(
      impl,
      given,
      given.map(() => SAME),
    );
  },
  right: (given) => [...given],
  wrong: (given) => given.map((layer) => ({ ...layer, doc: structuredClone(layer.doc) })),
});
const optionsOf =
  (fieldId: string, options: readonly unknown[]): Spoil =>
  (doc) =>
    change(doc, fieldId, { options });

/** A module of units with one field, whose texts are the matter of the case. */
const textLayer = (over: Partial<LayerManifest>, ...objects: ConfigObject[]): RawLayer =>
  unit({ when: {}, options: {}, roles: [], ...over }, docOf(...objects));
const heading = (text: Record<string, string>): ConfigObject =>
  object(F.unitName, 'field', 'name', { typeId: T.unit, type: 'text', name: text, order: 10 });
const settingsPage = (settings: Record<string, Json>): ConfigObject =>
  page(P.unit, 'unit_page', { en: 'Page' }, node(N.root, 'text', settings));

const FORMS = [
  ['one', 'machine', 'maskin'],
  ['many', 'machines', 'maskiner'],
  ['a', 'a machine', 'en maskin'],
  ['the', 'the machine', 'maskinen'],
  ['theMany', 'the machines', 'maskinerna'],
  ['oneCap', 'Machine', 'Maskin'],
  ['manyCap', 'Machines', 'Maskiner'],
  ['aCap', 'A machine', 'En maskin'],
  ['theCap', 'The machine', 'Maskinen'],
  ['theManyCap', 'The machines', 'Maskinerna'],
] as const;

/** A step of a workflow holds a text for a customer: no place for a word (§3.7, step 3). */
const flowOfUnits = (name: string, description: string): ConfigObject =>
  object(FLOW, 'workflow', 'unit_flow', {
    name: { en: name },
    description: { en: description },
    enabled: false,
    trigger: { kind: 'record', typeId: T.unit, on: ['created'] },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [
      {
        id: STEP,
        type: 'notify',
        to: { roles: [R.unit] },
        title: { en: 'New: $t(words:unit.one)' },
      },
    ],
  });
const everyText = (w: (form: string, sv?: true) => string, pattern: string): ConfigObject[] => [
  object(T.unit, 'record_type', 'unit', {
    name: { en: w('oneCap'), sv: w('oneCap', true) },
    pluralName: { en: w('manyCap'), sv: w('manyCap', true) },
    storage: 'json',
    rules: [{ id: id(81), check: 'NOT(ISBLANK(name))', message: { en: `Name ${w('the')}` } }],
  }),
  object(F.unitName, 'field', 'name', {
    typeId: T.unit,
    type: 'text',
    name: { en: `Name of ${w('the')}`, sv: `Namn på ${w('the', true)}` },
    order: 10,
    autoNumber: { pattern },
  }),
  object(F.unitClass, 'field', 'class', {
    typeId: T.unit,
    type: 'choice',
    name: { en: 'Class' },
    order: 20,
    options: [{ id: 'other', label: { en: `Another ${w('one')}` } }],
  }),
  object(NAV, 'nav_item', 'unit_nav', { label: { en: w('manyCap') }, order: 10, pageId: P.unit }),
  page(P.unit, 'unit_page', { en: `All ${w('many')}` }, node(N.root, 'text', {})),
  object(R.unit, 'role', 'unit_manager', {
    name: { en: `Keeper of ${w('theMany')}` },
    grants: {},
    rules: { [T.unit]: { read: allow } },
  }),
  flowOfUnits(`New ${w('one')}`, `When ${w('a')} comes`),
  object(VIEW, 'view', 'unit_view', { name: { en: `My ${w('many')}` }, typeId: T.unit }),
  object(id(82), 'data_source', 'unit_rows', {
    name: { en: `Rows of ${w('many')}` },
    kind: 'connector',
    connectionKey: 'rows',
    operation: 'list',
    input: { q: '$t(words:unit.one)' },
    params: [],
    rows: { format: 'json', pointer: '' },
    columns: [{ key: 'name', name: { en: `Name of ${w('the')}` }, type: 'text', from: '/name' }],
  }),
];
const PATTERN = '$t(words:unit.one)-{0000}';
const placeholders = (form: string): string => `$t(words:unit.${form})`;
const machines = (form: string, sv?: true): string => {
  const found = FORMS.find(([name]) => name === form);
  return (sv ? found?.[2] : found?.[1]) ?? '';
};

/** Three packs, oldest first: `stage`, `music`, `lending`, which is the active one. */
const threePacks = (): RawLayer[] => [
  pack(STAGE, 'stage', {
    classes: [classOf('sta_curtain', { en: 'Curtain', sv: 'Ridå' })],
    states: {
      expected: { en: 'On its way', sv: 'På väg' },
      in_preparation: { en: 'Backstage', sv: 'Bakom scenen' },
    },
  }),
  pack(MUSIC, 'music', {
    classes: [
      classOf('mus_string', { en: 'String instrument', sv: 'Stråkinstrument' }),
      classOf('mus_drum', { en: 'Drum', sv: 'Trumma' }),
    ],
    states: { expected: { en: 'Ordered', sv: 'Beställd' } },
  }),
  lending(),
];
const CLASSES_OF_THREE = [
  LIFT,
  PRESS,
  { id: 'mus_string', label: { en: 'String instrument', sv: 'Stråkinstrument' } },
  { id: 'mus_drum', label: { en: 'Drum', sv: 'Trumma' } },
  { id: 'sta_curtain', label: { en: 'Curtain', sv: 'Ridå' } },
  OTHER,
];
const STATES_OF_THREE = [
  { id: 'expected', label: { en: 'Ordered', sv: 'Beställd' } },
  { id: 'in_preparation', label: { en: 'Being checked', sv: 'Kontrolleras' } },
  STATE_NAMES[2],
];
const unitOfThree = (): ConfigDoc =>
  change(change(unitAsMachines(), F.unitClass, { options: CLASSES_OF_THREE }), F.unitState, {
    options: STATES_OF_THREE,
  });

/** A type of the module itself that needs the other module, with a rule and a pack's field on it. */
const visitType = (): ConfigObject =>
  object(T.visit, 'record_type', 'visit', {
    name: { en: 'Visit' },
    pluralName: { en: 'Visits' },
    storage: 'json',
  });
const visitRole = (rules: RoleRules): ConfigObject =>
  object(R.unit, 'role', 'unit_manager', { name: { en: 'Keeper' }, grants: {}, rules });
const visitDay = (): ConfigObject =>
  object(F.visitDay, 'field', 'len_day', {
    typeId: T.visit,
    type: 'date',
    name: { en: 'Day', sv: 'Dag' },
    order: 210,
  });

/** The base with one type more, and what its role may do. */
const baseWithVisits = (rules: RoleRules): ConfigDoc =>
  change(docOf(...baseObjects(), visitType()), R.member, { rules });

const slotPage = (slots: Record<string, BlockNode[]>): ConfigObject =>
  page(P.work, 'work_page', { en: 'Work' }, node(N.root, 'split', {}, { slots }));

const SETTINGS = (one: string, theCap: string, many: string, sv: string): Record<string, Json> => ({
  text: `One ${one}`,
  label: { en: `New ${one}`, sv: `Ny ${sv}` },
  columns: [{ title: { en: many }, hint: theCap }, `${many} and ${one}`],
  // No language map, since not every name is a language: its texts are read in English.
  mixed: { en: one, sv: one, chosen_text: one },
  // Names of members are never looked at.
  '$t(words:unit.one)': 1,
  rows: 5,
  wide: true,
  none: null,
});

// ---------- the cases ----------

export const composeCases: readonly LayerCase<ComposeLayers>[] = [
  composes(
    'with both modules and a pack nothing is left out, options and words are filled in',
    () => [base(), unit(), work(), lending()],
    () => [SAME, unitAsMachines(), workAsMachines(), SAME],
    1,
    (doc) => change(doc, P.unit, { root: pageRoot([ABOUT('About the machine'), LAST()]) }),
  ),
  composes(
    'an object that needs a missing module is left out',
    () => [base(), work(), lending()],
    () => [
      SAME,
      change(without(docOf(...workObjects()), F.workUnit), R.work, {
        rules: { [T.work]: { read: allow, update: allow } },
      }),
      docOf(place()),
    ],
    1,
    (doc) => ({ ...doc, objects: [...doc.objects, workObjects()[2] as ConfigObject] }),
  ),
  composes(
    'a block node that needs a missing module goes with its children, the others keep their order',
    () => [base(), unit(), lending()],
    () => [SAME, unitAlone(unitAsMachines(), 'About the machine'), docOf(power())],
    1,
    (doc) =>
      change(doc, P.unit, {
        root: pageRoot([
          ABOUT('About the machine'),
          node(N.jobsList, 'list', { typeId: T.work }),
          LAST(),
        ]),
      }),
  ),
  composes(
    'the rules of a role for a type that is not there are left out, without a pack too',
    () => [base(), unit()],
    () => [SAME, unitAlone(unitNeutral(), 'About the unit')],
    1,
    (doc) =>
      change(doc, R.unit, {
        rules: { [T.unit]: { read: allow, create: allow }, [T.work]: { read: allow } },
      }),
  ),
  composes(
    'a field of a pack on a type that is not there is left out',
    () => [base(), unit(), lending()],
    () => [SAME, unitAlone(unitAsMachines(), 'About the machine'), docOf(power())],
    2,
    () => docOf(power(), place()),
  ),
  composes(
    'a pack without any module gives no field',
    () => [base(), lending()],
    () => [SAME, docOf()],
    1,
    () => docOf(power()),
  ),
  composes(
    'a type that is left out counts as not there, for a rule and for a field of a pack',
    () => [
      base(),
      textLayer(
        { when: { [T.visit]: ['work'] } },
        visitType(),
        visitRole({ [T.contact]: { read: allow }, [T.visit]: { read: allow } }),
      ),
      lending({}, [visitDay()]),
    ],
    () => [SAME, docOf(visitRole({ [T.contact]: { read: allow } })), docOf()],
    2,
    () => docOf(visitDay()),
  ),
  composes(
    'every module of a when must be there, not one of them',
    () => [
      base(),
      textLayer({ when: { [NAV]: ['work', 'unit'], [VIEW]: ['unit', 'sales'] } }, ...navAndView()),
      workOnly(),
    ],
    () => [SAME, docOf(navAndView()[0] as ConfigObject), SAME],
    1,
    () => docOf(...navAndView()),
  ),
  composes(
    'a slot and children that became empty stay as empty lists',
    () => [
      base(),
      work(
        { when: { [N.about]: ['unit'], [N.jobsList]: ['unit'] } },
        docOf(
          slotPage({
            main: [node(N.about, 'text', {})],
            side: [
              node(N.jobs, 'section', {}, { children: [node(N.jobsList, 'list', {})] }),
              node(N.last, 'text', {}),
            ],
          }),
        ),
      ),
    ],
    () => [
      SAME,
      docOf(
        slotPage({
          main: [],
          side: [node(N.jobs, 'section', {}, { children: [] }), node(N.last, 'text', {})],
        }),
      ),
    ],
    1,
    () => docOf(slotPage({ side: [node(N.last, 'text', {})] })),
  ),
  handsOn('the root of a page stays, also when a when names it', () => [
    base(),
    work({ when: { [N.root]: ['unit'] } }, docOf(slotPage({ main: [] }))),
  ]),
  handsOn('a base with a when keeps its workflow while the module is there', () => [
    base(docOf(...baseObjects(), flow()), { when: { [FLOW]: ['work'] }, words: false }),
    workOnly(),
  ]),
  composes(
    'a base with a when loses its workflow without the module',
    () => [base(docOf(...baseObjects(), flow()), { when: { [FLOW]: ['work'] }, words: false })],
    () => [docOf(...baseObjects())],
    0,
    (doc) => ({ ...doc, objects: [...doc.objects, flow()] }),
  ),
  handsOn('a base with a when keeps one rule of a role while the module is there', () => [
    base(undefined, { when: { [`${R.member}:${T.contact}`]: ['work'] }, words: false }),
    workOnly(),
  ]),
  composes(
    'a base with a when loses one rule of a role without the module, and only that one',
    () => [
      base(baseWithVisits({ [T.contact]: { read: allow }, [T.visit]: { read: allow } }), {
        when: { [`${R.member}:${T.visit}`]: ['work'] },
        words: false,
      }),
    ],
    () => [baseWithVisits({ [T.contact]: { read: allow } })],
    0,
    (doc) => without(doc, R.member),
  ),
  handsOn('a base without a manifest keeps a rule for a type that is not there', () => [
    base(change(docOf(...baseObjects()), R.member, { rules: { [T.work]: { read: allow } } })),
  ]),
  composes(
    'the classes of the packs: the active pack first, then the newest earlier one, the own options last',
    () => [base(), unit(), work(), ...threePacks()],
    () => [SAME, unitOfThree(), workAsMachines(), SAME, SAME, SAME],
    1,
    optionsOf(F.unitClass, [
      ...CLASSES_OF_THREE.slice(4, 5),
      ...CLASSES_OF_THREE.slice(2, 4),
      LIFT,
      PRESS,
      OTHER,
    ]),
  ),
  composes(
    'a retired class stays an option',
    () => [base(), unit(), work(), lending()],
    () => [SAME, unitAsMachines(), workAsMachines(), SAME],
    1,
    optionsOf(F.unitClass, [LIFT, OTHER]),
  ),
  composes(
    'the states keep their order and take their names from the first pack that has one, hidden ones stay',
    () => [base(), unit(), work(), ...threePacks()],
    () => [SAME, unitOfThree(), workAsMachines(), SAME, SAME, SAME],
    1,
    optionsOf(F.unitState, [STATES_OF_THREE[1], STATES_OF_THREE[0], STATES_OF_THREE[2]]),
  ),
  composes(
    'an own option that a pack names is there once, under the name of the pack',
    () => [
      base(),
      unit(
        { when: {}, options: { [F.unitClass]: 'unit.classes' } },
        docOf(ownClasses([{ id: 'len_lift', label: { en: 'Old name' } }, OTHER])),
      ),
      lending({}, []),
    ],
    () => [SAME, docOf(ownClasses([LIFT, PRESS, OTHER])), SAME],
    1,
    optionsOf(F.unitClass, [LIFT, PRESS, { id: 'len_lift', label: { en: 'Old name' } }, OTHER]),
  ),
  composes(
    'without a pack the options are the own ones and the words the neutral ones',
    () => [base(), unit(), work()],
    () => [
      SAME,
      unitNeutral(),
      change(docOf(...workObjects()), F.workUnit, { name: { en: 'Unit' } }),
    ],
    1,
    optionsOf(F.unitClass, []),
  ),
  composes(
    'words stand in every kind of name, each in the language of its text, and nowhere else',
    () => [base(), textLayer({}, ...everyText(placeholders, PATTERN)), lending({}, [])],
    () => [SAME, docOf(...everyText(machines, PATTERN)), SAME],
    1,
    (doc) => change(doc, F.unitName, { autoNumber: { pattern: 'machine-{0000}' } }),
  ),
  ...FORMS.map(([form, en, sv]) =>
    composes(
      `the form ${form} of a word, in both languages`,
      () => [
        base(),
        textLayer({}, heading({ en: `1 ${placeholders(form)}.`, sv: `1 ${placeholders(form)}.` })),
        lending({}, []),
      ],
      () => [SAME, docOf(heading({ en: `1 ${en}.`, sv: `1 ${sv}.` })), SAME],
      1,
      () => docOf(heading({ en: `1 ${en}.`, sv: `1 ${en}.` })),
    ),
  ),
  composes(
    'words in the settings of a page: texts at any depth, language maps by language, no names',
    () => [
      base(),
      textLayer(
        {},
        settingsPage(
          SETTINGS(
            placeholders('one'),
            placeholders('theCap'),
            placeholders('many'),
            placeholders('one'),
          ),
        ),
      ),
      lending({}, []),
    ],
    () => [
      SAME,
      docOf(settingsPage(SETTINGS('machine', 'The machine', 'machines', 'maskin'))),
      SAME,
    ],
    1,
    () => docOf(settingsPage(SETTINGS('machine', 'The machine', 'machines', 'machine'))),
  ),
  composes(
    'a word the active pack lacks is the neutral one of the language, not that of an earlier pack',
    () => [
      base(),
      textLayer(
        {},
        heading({
          en: '$t(words:seller.one), $t(words:unit.one)',
          sv: '$t(words:seller.many), $t(words:unit.one)',
        }),
      ),
      pack(MUSIC, 'music', {
        words: { seller: { en: { one: 'player' }, sv: { many: 'spelare' } } },
      }),
      lending({ words: { unit: { en: { one: 'machine' } } } }, []),
    ],
    () => [SAME, docOf(heading({ en: 'seller, machine', sv: 'säljare, enhet' })), SAME, SAME],
    1,
    () => docOf(heading({ en: 'player, machine', sv: 'spelare, enhet' })),
  ),
  composes(
    'what was put in is not looked at again, neither a word nor the name of a class',
    () => [
      base(),
      unit(
        { when: {}, options: { [F.unitClass]: 'unit.classes' } },
        docOf(ownClasses([]), heading({ en: '$t(words:unit.one)' })),
      ),
      lending(
        {
          words: { unit: { en: { one: '$t(words:seller.one)' } } },
          classes: [classOf('len_lift', { en: '$t(words:seller.one)' })],
        },
        [],
      ),
    ],
    () => [
      SAME,
      docOf(
        ownClasses([{ id: 'len_lift', label: { en: '$t(words:seller.one)' } }]),
        heading({ en: '$t(words:seller.one)' }),
      ),
      SAME,
    ],
    1,
    () =>
      docOf(
        ownClasses([{ id: 'len_lift', label: { en: 'seller' } }]),
        heading({ en: '$t(words:seller.one)' }),
      ),
  ),
  composes(
    'a placeholder that names no word or no form stays, the one beside it is replaced',
    () => [
      base(),
      textLayer(
        {},
        heading({ en: '$t(words:nobody.one) $t(words:unit.toString) $t(words:unit.one) $t(x)' }),
      ),
      lending({}, []),
    ],
    () => [
      SAME,
      docOf(heading({ en: '$t(words:nobody.one) $t(words:unit.toString) machine $t(x)' })),
      SAME,
    ],
    1,
    () => docOf(heading({ en: ' machine $t(x)' })),
  ),
  handsOn('a layer that says it has no words is not searched for any', () => [
    base(),
    textLayer({ words: false }, heading({ en: '$t(words:unit.one)' })),
    lending({}, []),
  ]),
  handsOn('a layer without words, when and options is the same object', () => [
    base(),
    textLayer({ words: false }, ...unitNeutral().objects.slice(0, 4)),
    lending({}, [power()]),
  ]),
  handsOn(
    'a layer in which nothing is replaced is the same object, whatever its manifest says',
    () => [
      base(docOf(...baseObjects()), { when: { [P.home]: ['unit'] }, words: true }),
      unit({}, unitNeutral()),
      work({}, without(docOf(...workObjects()), F.workUnit)),
    ],
  ),
  {
    title: 'compose: composed twice is composed once',
    run: (impl) => {
      const raw = [base(), unit(), work(), ...threePacks()];
      const docs = [SAME, unitOfThree(), workAsMachines(), SAME, SAME, SAME] as const;
      const once = impl(deepFreeze(raw)) as RawLayer[];
      expect(once).toEqual(answerOf(raw, docs));
      const twice = impl(deepFreeze(once));
      expect(twice).toEqual(once);
      once.forEach((layer, i) => {
        expect(twice[i], `layer ${i}`).toBe(layer);
      });
    },
    right: (raw) =>
      answerOf(
        raw,
        raw.map((layer) =>
          layer.key === 'unit' && !(layer.doc as ConfigDoc).objects.some(named('Machine'))
            ? unitOfThree()
            : layer.key === 'work' &&
                (layer.doc as ConfigDoc).objects.some(named(placeholders('oneCap')))
              ? workAsMachines()
              : SAME,
        ),
      ),
    // Right the first time; the second time the classes are put before the ones that are there.
    wrong: (raw) =>
      raw.map((layer) => {
        if (layer.key === 'work') return { ...layer, doc: workAsMachines() };
        if (layer.key !== 'unit') return layer;
        const again = (layer.doc as ConfigDoc).objects.some(named('Machine'));
        const doc = unitOfThree();
        return {
          ...layer,
          doc: again
            ? change(doc, F.unitClass, { options: [LIFT, PRESS, ...CLASSES_OF_THREE] })
            : doc,
        };
      }),
  },
  {
    title: 'compose: the order of the input changes no document, only that of the packs counts',
    run: (impl) => {
      const [stage, music, active] = threePacks() as [RawLayer, RawLayer, RawLayer];
      const [b, u, w] = [base(), unit(), work()];
      const want = new Map<string, Answer>([
        [UNIT, unitOfThree()],
        [WORK, workAsMachines()],
      ]);
      for (const raw of [
        [b, u, w, stage, music, active],
        [stage, w, music, u, active, b],
        [stage, music, active, b, w, u],
      ]) {
        judge(
          impl,
          raw,
          raw.map((layer) => want.get(layer.templateId) ?? SAME),
        );
      }
    },
    right: (raw) =>
      answerOf(
        raw,
        raw.map((layer) =>
          layer.templateId === UNIT
            ? unitOfThree()
            : layer.templateId === WORK
              ? workAsMachines()
              : SAME,
        ),
      ),
    // Knows only the modules that stand before a layer.
    wrong: (raw) =>
      raw.map((layer, i) => {
        if (layer.templateId === WORK) return { ...layer, doc: workAsMachines() };
        if (layer.templateId !== UNIT) return layer;
        const after = raw.slice(0, i).some((l) => l.key === 'work');
        const doc = unitOfThree();
        return { ...layer, doc: after ? unitAlone(doc, 'About the machine') : doc };
      }),
  },
  {
    title: 'compose: no layer gives no layer',
    run: (impl) => expect(impl(deepFreeze([]))).toEqual([]),
    right: () => [],
    wrong: () => [base()],
  },
];

function navAndView(): ConfigObject[] {
  return [
    object(NAV, 'nav_item', 'unit_nav', { label: { en: 'All' }, order: 10 }),
    object(VIEW, 'view', 'unit_view', { name: { en: 'Mine' }, typeId: T.contact }),
  ];
}
function ownClasses(options: readonly { id: string; label: Record<string, string> }[]) {
  return object(F.unitClass, 'field', 'class', {
    typeId: T.unit,
    type: 'choice',
    name: { en: 'Class' },
    order: 20,
    options: structuredClone([...options]),
  });
}
/** Whether an object has this English name. */
function named(name: string) {
  return (o: ConfigObject): boolean =>
    (o.body as { name?: Record<string, string> } | undefined)?.name?.en === name;
}

/** Runs every case of §3.7 against `impl`, one `it` per case. */
export const describeCompose = (impl: ComposeLayers): void =>
  describeCases('composeLayers', composeCases, impl);
