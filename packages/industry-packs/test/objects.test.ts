// @vitest-environment node
// The objects a pack gives the platform (Q48.106). The platform's own format is read by relative
// path: this package may not import `@erp/config`, a test may look at it.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { entryHeadSchema, fieldBodySchema } from '../../config/src/format/schema.ts';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigObject,
  type ConfigStack,
  parseConfigDoc,
  stackIssues,
} from '../../config/src/index.ts';
import { parseFormula } from '../../formula/src/parse/index.ts';
import {
  checkPack,
  type IndustryPack,
  type ModuleRef,
  type PackClass,
  type PackField,
  type PackObject,
  type PackUnit,
  packObjects,
  publicUnitFields,
} from '../src/index.ts';
import { sampleModules, samplePack } from '../src/testing.ts';

const SEED = 48_106;
const UNIT_TYPE = '01a2aa76-85cf-744b-bbe9-1b9f6b0b63c8';
const WORK_TYPE = '01a2aa76-8619-725a-b803-b110f24e9111';
const POWER = '01a2aa76-84c7-704b-97f4-c5230520f94d';
const SUPPLY = '01a2aa76-850d-7193-8eaa-9f37a263203b';
const REMARK = '01a2aa76-8554-70fd-afcd-986265cd90bc';
const PLACE = '01a2aa76-8594-721b-af39-adab218207e1';

const unitOf = (pack: IndustryPack): PackUnit => {
  if (pack.unit === null) throw new Error('the sample has units');
  return pack.unit;
};
const classOf = (pack: IndustryPack, key: string): PackClass => {
  const found = unitOf(pack).classes.find((c) => c.key === key);
  if (found === undefined) throw new Error(`no class ${key}`);
  return found;
};
const fieldOf = (pack: IndustryPack, key: string): PackField => {
  const found = pack.fields.find((f) => f.key === key);
  if (found === undefined) throw new Error(`no field ${key}`);
  return found;
};
/** The pack types are read-only; a test changes a sample it owns. */
const change = (value: object, members: object): void => {
  Object.assign(value, members);
};
const objectOf = (objects: PackObject[], id: string): PackObject => {
  const found = objects.find((o) => o.id === id);
  if (found === undefined) throw new Error(`no object ${id}`);
  return found;
};
const numberedId = (n: number): string => `01a2aa76-84c7-704b-97f4-${String(n).padStart(12, '0')}`;
const numberField = (n: number, members: Partial<PackField> = {}): PackField => ({
  id: numberedId(n),
  on: 'unit',
  key: `sam_extra_${n}`,
  type: 'number',
  name: { en: `Extra ${n}`, sv: `Extra ${n}` },
  order: n,
  group: null,
  unitOf: null,
  ...members,
});
const isDeeplyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(isDeeplyFrozen));
/** Every object and list in a value. */
const partsOf = (value: unknown, out: Set<object> = new Set()): Set<object> => {
  if (typeof value === 'object' && value !== null) {
    out.add(value);
    for (const member of Object.values(value)) partsOf(member, out);
  }
  return out;
};

const EXPECTED: PackObject[] = [
  {
    id: POWER,
    kind: 'field',
    key: 'sam_power',
    rev: 1,
    body: {
      typeId: UNIT_TYPE,
      type: 'number',
      name: { en: 'Power', sv: 'Effekt' },
      order: 210,
      indexed: true,
      showWhen: { formula: 'IN(class, "sam_transporter", "sam_lift")' },
    },
  },
  {
    id: SUPPLY,
    kind: 'field',
    key: 'sam_supply',
    rev: 1,
    body: {
      typeId: UNIT_TYPE,
      type: 'choice',
      name: { en: 'Power supply', sv: 'Strömförsörjning' },
      order: 220,
      options: [
        { id: 'battery', label: { en: 'Battery', sv: 'Batteri' } },
        { id: 'mains', label: { en: 'Mains', sv: 'Elnät' } },
        { id: 'hand', label: { en: 'By hand', sv: 'För hand' } },
      ],
      showWhen: { formula: 'IN(class, "sam_lift")' },
    },
  },
  {
    id: REMARK,
    kind: 'field',
    key: 'sam_remark',
    rev: 1,
    body: {
      typeId: UNIT_TYPE,
      type: 'longText',
      name: { en: 'Remark', sv: 'Anmärkning' },
      order: 230,
    },
  },
  {
    id: PLACE,
    kind: 'field',
    key: 'sam_place',
    rev: 1,
    body: {
      typeId: WORK_TYPE,
      type: 'text',
      name: { en: 'Place of work', sv: 'Arbetsplats' },
      order: 210,
    },
  },
];

describe('packObjects', () => {
  it('objects: the sample gives the written-out answer, in the order of the fields', () => {
    expect(packObjects(samplePack(), sampleModules())).toStrictEqual(EXPECTED);
  });

  it('objects: without the module that has its type a field is left out', () => {
    const modules = sampleModules().filter((m) => m.key !== 'work');
    expect(packObjects(samplePack(), modules)).toStrictEqual(EXPECTED.slice(0, 3));
    expect(packObjects(samplePack(), [])).toStrictEqual([]);
  });

  it('objects: a type that a module does not name in extensible takes no field', () => {
    const modules = sampleModules();
    change(modules[0] as ModuleRef, { extensible: {} });
    expect(packObjects(samplePack(), modules).map((o) => o.id)).toStrictEqual([PLACE]);
    // A type key that every object has as a member is no more known than another.
    const pack = samplePack();
    change(fieldOf(pack, 'sam_place'), { on: 'constructor' });
    expect(packObjects(pack, sampleModules()).map((o) => o.id)).not.toContain(PLACE);
    change(modules[1] as ModuleRef, { types: { [WORK_TYPE]: 'constructor' }, extensible: {} });
    expect(packObjects(pack, modules)).toStrictEqual([]);
  });

  it('objects: a condition names the classes that list the field, two, one or none', () => {
    const pack = samplePack();
    const formulaOf = (id: string) =>
      objectOf(packObjects(pack, sampleModules()), id).body.showWhen?.formula;
    expect(formulaOf(POWER)).toBe('IN(class, "sam_transporter", "sam_lift")');
    expect(formulaOf(SUPPLY)).toBe('IN(class, "sam_lift")');
    expect(formulaOf(REMARK)).toBeUndefined();
    // The order is that of the classes in the pack.
    change(unitOf(pack), { classes: [...unitOf(pack).classes].reverse() });
    expect(formulaOf(POWER)).toBe('IN(class, "sam_lift", "sam_transporter")');
  });

  it('objects: a type without a field for the class has no condition', () => {
    const modules = sampleModules();
    change(modules[0] as ModuleRef, { extensible: { unit: { class: null } } });
    for (const object of packObjects(samplePack(), modules)) {
      expect(object.body).not.toHaveProperty('showWhen');
    }
    change(modules[0] as ModuleRef, { extensible: { unit: { class: 'unit_class' } } });
    expect(objectOf(packObjects(samplePack(), modules), SUPPLY).body.showWhen).toStrictEqual({
      formula: 'IN(unit_class, "sam_lift")',
    });
    change(modules[0] as ModuleRef, { extensible: { unit: { class: 'Not a key' } } });
    expect(() => packObjects(samplePack(), modules)).toThrow(TypeError);
  });

  it('objects: of 12 indexed fields of a type the first 10 by order, then id, keep the index', () => {
    const pack = samplePack();
    // Listed backwards, two of them with one order; one of the first ten is retired.
    const extra = Array.from({ length: 12 }, (_, i) =>
      numberField(12 - i, { indexed: true, order: Math.min(12 - i, 10) }),
    );
    change(extra.find((f) => f.id === numberedId(3)) as PackField, { retired: true });
    const elsewhere = numberField(50, { on: 'work_order', indexed: true });
    change(pack, { fields: [...extra, elsewhere] });
    const indexed = packObjects(pack, sampleModules())
      .filter((o) => o.body.indexed === true)
      .map((o) => o.id);
    expect(indexed.sort()).toStrictEqual(
      [...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(numberedId), numberedId(50)].sort(),
    );
    for (const object of packObjects(pack, sampleModules())) {
      if (!indexed.includes(object.id)) expect(object.body).not.toHaveProperty('indexed');
    }
  });

  it('objects: the only indexed field keeps the index also when it is 11th by order', () => {
    const pack = samplePack();
    const before = Array.from({ length: 10 }, (_, i) => numberField(i + 1));
    change(pack, { fields: [...before, numberField(11, { indexed: true })] });
    const objects = packObjects(pack, sampleModules());
    expect(objects.filter((o) => o.body.indexed === true).map((o) => o.id)).toStrictEqual([
      numberedId(11),
    ]);
  });

  it('objects: retired fields, classes and options are all still there', () => {
    const pack = samplePack();
    change(fieldOf(pack, 'sam_supply'), { retired: true });
    change(classOf(pack, 'sam_lift'), { retired: true });
    expect(packObjects(pack, sampleModules())).toStrictEqual(EXPECTED);
  });

  it('objects: the same input gives the same answer, frozen, and is not changed', () => {
    const pack = samplePack();
    const modules = sampleModules();
    const first = packObjects(pack, modules);
    const second = packObjects(pack, modules);
    expect(second).toStrictEqual(first);
    expect(second).not.toBe(first);
    expect(pack).toStrictEqual(samplePack());
    expect(modules).toStrictEqual(sampleModules());
    expect(isDeeplyFrozen(first)).toBe(true);
  });

  it('objects: the answer shares no object or list with the pack or the modules', () => {
    const pack = samplePack();
    const modules = sampleModules();
    const given = partsOf([pack, modules]);
    const answered = [...partsOf(packObjects(pack, modules))];
    expect(answered.filter((part) => given.has(part))).toStrictEqual([]);
    expect(Object.isFrozen(pack.fields[0]?.name)).toBe(false);
  });

  it('objects: the order of the modules changes nothing', () => {
    expect(packObjects(samplePack(), [...sampleModules()].reverse())).toStrictEqual(EXPECTED);
  });

  it('objects: of two modules with a type of one key the first given counts', () => {
    const second: ModuleRef = {
      key: 'other',
      types: { [numberedId(900)]: 'unit' },
      extensible: { unit: { class: null } },
      roles: [],
    };
    const first: ModuleRef = { ...second, extensible: {} };
    expect(packObjects(samplePack(), [first, ...sampleModules()]).map((o) => o.id)).toStrictEqual([
      PLACE,
    ]);
    const after = packObjects(samplePack(), [...sampleModules(), second]);
    expect(after).toStrictEqual(EXPECTED);
  });
});

// ---------- the platform takes them ----------

const recordType = (id: string, key: string): ConfigObject => ({
  id,
  kind: 'record_type',
  key,
  rev: 1,
  body: {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
  },
});

/** The record types of the sample's modules, the unit's one with its field for the class. */
const baseObjects = (pack: IndustryPack): ConfigObject[] => [
  recordType(UNIT_TYPE, 'unit'),
  recordType(WORK_TYPE, 'work_order'),
  {
    id: numberedId(999),
    kind: 'field',
    key: 'class',
    rev: 1,
    body: {
      typeId: UNIT_TYPE,
      type: 'choice',
      name: { en: 'Class' },
      order: 1,
      options: unitOf(pack).classes.map((c) => ({ id: c.key, label: { en: c.name.en as string } })),
    },
  },
];

const docOf = (objects: ConfigObject[]): ConfigDoc => ({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  objects,
});

const stackOf = (pack: IndustryPack): ConfigStack => ({
  layers: [
    { templateId: numberedId(801), version: 1, doc: docOf(baseObjects(pack)) },
    { templateId: numberedId(802), version: 1, doc: docOf(packObjects(pack, sampleModules())) },
  ],
  doc: docOf([]),
});

/** A good pack with `count` fields that its two classes list, the second one 60 at the most. */
const listedPack = (count: number): IndustryPack => {
  const pack = samplePack();
  const fields = Array.from({ length: count }, (_, i) => numberField(i + 1));
  const keys = fields.map((f) => f.key);
  change(pack, { fields });
  change(classOf(pack, 'sam_transporter'), {
    fields: keys.slice(0, count - 60),
    required: [],
    publicFields: ['maker'],
  });
  change(classOf(pack, 'sam_lift'), {
    fields: keys.slice(count - 60),
    required: [],
    publicFields: ['title'],
  });
  return pack;
};

/** Every unresolved name in a parsed formula. */
const namesIn = (node: unknown, out: string[] = []): string[] => {
  if (typeof node !== 'object' || node === null) return out;
  const { k, path } = node as { k?: unknown; path?: string[] };
  if (k === 'name') out.push((path as string[]).join('.'));
  for (const member of Object.values(node)) namesIn(member, out);
  return out;
};

describe('the platform opens what packObjects gives', () => {
  it('opens: a document and a stack of two layers with the objects have no issue', () => {
    const pack = samplePack();
    const modules = sampleModules();
    const objects: ConfigObject[] = packObjects(pack, modules);
    const doc = docOf([...baseObjects(pack), ...objects]);
    expect(parseConfigDoc(doc).objects).toHaveLength(7);
    expect(stackIssues(stackOf(pack))).toStrictEqual([]);
    // The class field must offer retired classes too, or a condition that names one is refused.
    change(classOf(pack, 'sam_lift'), { retired: true });
    expect(stackIssues(stackOf(pack))).toStrictEqual([]);
    const without = stackOf(pack);
    const classField = baseObjects(pack)[2] as ConfigObject;
    change(classField.body as object, {
      options: [{ id: 'sam_transporter', label: { en: 'Transporter' } }],
    });
    change(without.layers[0] as object, {
      doc: docOf([...baseObjects(pack).slice(0, 2), classField]),
    });
    expect(stackIssues(without)).toStrictEqual([
      { path: `objects.${POWER}`, code: 'invalid_formula' },
      { path: `objects.${SUPPLY}`, code: 'invalid_formula' },
    ]);
  });

  it('opens: 100 fields that classes list pass the stack, 101 are too many formulas', () => {
    const hundred = listedPack(100);
    expect(checkPack(hundred)).toStrictEqual([]);
    const objects = packObjects(hundred, sampleModules());
    expect(objects.filter((o) => o.body.showWhen !== undefined)).toHaveLength(100);
    expect(stackIssues(stackOf(hundred))).toStrictEqual([]);
    const more = listedPack(101);
    expect(checkPack(more)).toStrictEqual([]);
    expect(packObjects(more, sampleModules())).toHaveLength(101);
    expect(stackIssues(stackOf(more))).toStrictEqual([
      { path: `objects.${UNIT_TYPE}`, code: 'too_many_formulas' },
    ]);
  });

  it('opens: a condition of 1, 2 and 100 classes parses and names only the class field', () => {
    for (const count of [1, 2, 100]) {
      const pack = samplePack();
      const template = classOf(pack, 'sam_lift');
      const classes = Array.from({ length: count }, (_, i) => ({
        ...template,
        key: `sam_class_${i}`,
      }));
      change(unitOf(pack), { classes });
      const object = objectOf(packObjects(pack, sampleModules()), SUPPLY);
      const formula = object.body.showWhen?.formula as string;
      const parsed = parseFormula(formula);
      if (!parsed.ok) throw new Error(`${count}: ${parsed.issues[0]?.code}`);
      expect(namesIn(parsed.ast)).toStrictEqual(['class']);
      for (const unitClass of classes) expect(formula).toContain(`"${unitClass.key}"`);
    }
  });
});

// ---------- public fields ----------

describe('publicUnitFields', () => {
  it('public: the publicFields of the class as they stand', () => {
    const pack = samplePack();
    expect(publicUnitFields(pack, 'sam_transporter')).toStrictEqual([
      'maker',
      'model',
      'sam_power',
    ]);
    expect(publicUnitFields(pack, 'sam_lift')).toStrictEqual([
      'title',
      'pictures',
      'usage_amount',
      'sam_supply',
    ]);
  });

  it('public: a retired field of the pack is not shown', () => {
    const pack = samplePack();
    change(fieldOf(pack, 'sam_supply'), { retired: true });
    expect(publicUnitFields(pack, 'sam_lift')).toStrictEqual(['title', 'pictures', 'usage_amount']);
  });

  it('public: an unknown class and a pack without units give an empty list', () => {
    for (const key of ['sam_none', 'constructor', 'toString', '__proto__', '']) {
      expect(publicUnitFields(samplePack(), key)).toStrictEqual([]);
    }
    const pack = samplePack();
    change(pack, { unit: null });
    expect(publicUnitFields(pack, 'sam_lift')).toStrictEqual([]);
  });

  it('public: a retired class still answers', () => {
    const pack = samplePack();
    change(classOf(pack, 'sam_transporter'), { retired: true });
    expect(publicUnitFields(pack, 'sam_transporter')).toStrictEqual([
      'maker',
      'model',
      'sam_power',
    ]);
  });

  it('public: the answer is a frozen list of its own and the pack is not changed', () => {
    const pack = samplePack();
    const first = publicUnitFields(pack, 'sam_lift');
    expect(Object.isFrozen(first)).toBe(true);
    expect(first).not.toBe(classOf(pack, 'sam_lift').publicFields);
    expect(publicUnitFields(pack, 'sam_lift')).not.toBe(first);
    expect(Object.isFrozen(classOf(pack, 'sam_lift').publicFields)).toBe(false);
    expect(pack).toStrictEqual(samplePack());
  });
});

// ---------- random packs ----------

const BODY_MEMBERS = ['typeId', 'type', 'name', 'order', 'indexed', 'options', 'showWhen'];

/** The sample cut down: some of its fields and classes, and other lists between them. */
const randomPack: fc.Arbitrary<IndustryPack> = (() => {
  const sample = samplePack();
  const classKeys = unitOf(sample).classes.map((c) => c.key);
  return fc
    .record({
      fields: fc.subarray(sample.fields.map((f) => f.key)),
      classes: fc.subarray(classKeys, { minLength: 1 }),
      lists: fc.tuple(
        ...classKeys.map(() => fc.subarray(['sam_power', 'sam_supply', 'sam_remark'])),
      ),
      retired: fc.subarray([...sample.fields.map((f) => f.key), ...classKeys]),
      indexed: fc.subarray(sample.fields.map((f) => f.key)),
    })
    .map(({ fields, classes, lists, retired, indexed }) => {
      const pack = samplePack();
      const kept = pack.fields.filter((f) => fields.includes(f.key));
      for (const field of kept) {
        change(field, {
          indexed: indexed.includes(field.key),
          retired: retired.includes(field.key),
        });
      }
      for (const [at, unitClass] of unitOf(pack).classes.entries()) {
        const listed = (lists[at] as string[]).filter((key) => fields.includes(key));
        change(unitClass, {
          fields: listed,
          required: [],
          publicFields: ['title', ...listed],
          retired: retired.includes(unitClass.key),
        });
      }
      change(unitOf(pack), {
        classes: unitOf(pack).classes.filter((c) => classes.includes(c.key)),
      });
      change(pack, { fields: kept });
      return pack;
    });
})();

describe('packObjects on random packs', () => {
  it('random objects: every object opens and has no member outside the list', async () => {
    await fc.assert(
      fc.asyncProperty(randomPack, async (pack) => {
        expect(checkPack(pack)).toStrictEqual([]);
        const objects = packObjects(pack, sampleModules());
        expect(objects.map((o) => o.id)).toStrictEqual(pack.fields.map((f) => f.id));
        for (const object of objects) {
          expect(Object.keys(object)).toStrictEqual(['id', 'kind', 'key', 'rev', 'body']);
          expect(entryHeadSchema.safeParse(object).success).toBe(true);
          expect(fieldBodySchema.safeParse(object.body).success).toBe(true);
          expect(Object.keys(object.body).filter((k) => !BODY_MEMBERS.includes(k))).toStrictEqual(
            [],
          );
          for (const option of object.body.options ?? []) {
            expect(Object.keys(option)).toStrictEqual(['id', 'label']);
          }
          const listed = unitOf(pack).classes.filter((c) => c.fields.includes(object.key));
          expect(object.body.showWhen === undefined).toBe(listed.length === 0);
        }
        expect(stackIssues(stackOf(pack))).toStrictEqual([]);
      }),
      { seed: SEED, numRuns: 300 },
    );
  });
});
