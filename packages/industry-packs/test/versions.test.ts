import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { versionIssues } from '../src/check/versions.ts';
import {
  checkPack,
  type IndustryPack,
  PACK_ISSUE_CODES,
  PACK_LIMITS,
  type PackIssue,
  type PackIssueCode,
} from '../src/index.ts';
import { samplePack } from '../src/testing.ts';

type Draft<T> = T extends object ? { -readonly [K in keyof T]: Draft<T[K]> } : T;
type Change = (pack: Draft<IndustryPack>) => void;
type Said = readonly [path: string, code: PackIssueCode];
type Loose = Record<string | number, unknown>;

const changed = (change: Change): IndustryPack => {
  const pack = samplePack() as Draft<IndustryPack>;
  change(pack);
  return pack as IndustryPack;
};
const issues = (...said: readonly Said[]): PackIssue[] =>
  said.map(([path, code]) => ({ path, code }));
/** The whole answer for the changed sample as the version after the sample. */
const after = (change: Change) => checkPack(changed(change), samplePack());
/** The same with the change in the version before. */
const from = (change: Change) => checkPack(samplePack(), changed(change));

const unitOf = (pack: Draft<IndustryPack>) => pack.unit as NonNullable<Draft<IndustryPack>['unit']>;
const at = <T>(list: readonly T[], index: number) => list[index] as T;
const fieldOf = (pack: Draft<IndustryPack>, index: number) => at(pack.fields, index);
const classOf = (pack: Draft<IndustryPack>, index: number) => at(unitOf(pack).classes, index);
const optionOf = (pack: Draft<IndustryPack>, index: number) =>
  at(fieldOf(pack, 1).options ?? [], index);
const loose = (value: unknown) => value as Loose;

const NEW_ID = '01a2aa76-84c7-704b-97f4-000000000001';

/** The codes this file has to show. */
const VERSION_CODES: readonly PackIssueCode[] = [
  'removed_field',
  'removed_class',
  'removed_identifier',
  'removed_equipment',
  'removed_option',
  'type_changed',
  'key_changed',
];

type Case = readonly [title: string, change: Change, said: readonly Said[]];

const GONE: readonly Case[] = [
  ['a field', (p) => p.fields.splice(2, 1), [['fields.sam_remark', 'removed_field']]],
  [
    'a field a class still lists',
    (p) => p.fields.splice(1, 1),
    [
      ['fields.sam_supply', 'removed_field'],
      ['unit.classes[1].fields[1]', 'not_defined'],
    ],
  ],
  [
    'a class',
    (p) => unitOf(p).classes.splice(0, 1),
    [['unit.classes.sam_transporter', 'removed_class']],
  ],
  [
    'an identifier',
    (p) => {
      unitOf(p).identifiers.splice(1, 1);
      classOf(p, 0).identifiers = ['sam_frame'];
      classOf(p, 1).identifiers = ['sam_frame'];
      classOf(p, 1).main = 'sam_frame';
    },
    [['unit.identifiers.sam_inventory', 'removed_identifier']],
  ],
  [
    'a piece of equipment',
    (p) => unitOf(p).equipment.splice(0, 1),
    [['unit.equipment.sam_harness', 'removed_equipment']],
  ],
  [
    'an option',
    (p) => fieldOf(p, 1).options?.splice(0, 1),
    [['fields[1].options.battery', 'removed_option']],
  ],
  [
    'the whole unit, everything in it',
    (p) => {
      p.unit = null;
      p.fields = [fieldOf(p, 3)];
    },
    [
      ['fields.sam_power', 'removed_field'],
      ['fields.sam_remark', 'removed_field'],
      ['fields.sam_supply', 'removed_field'],
      ['unit.classes.sam_lift', 'removed_class'],
      ['unit.classes.sam_transporter', 'removed_class'],
      ['unit.equipment.sam_case', 'removed_equipment'],
      ['unit.equipment.sam_harness', 'removed_equipment'],
      ['unit.identifiers.sam_frame', 'removed_identifier'],
      ['unit.identifiers.sam_inventory', 'removed_identifier'],
    ],
  ],
  [
    'an entry that is no object counts as not there',
    (p) => {
      loose(unitOf(p).equipment)[0] = 7;
      loose(fieldOf(p, 1).options)[1] = null;
      loose(p.fields)[2] = 'x';
    },
    [
      ['fields.sam_remark', 'removed_field'],
      ['fields[1].options.mains', 'removed_option'],
      ['fields[1].options[1]', 'format'],
      ['fields[2]', 'format'],
      ['unit.equipment.sam_harness', 'removed_equipment'],
      ['unit.equipment[0]', 'format'],
    ],
  ],
];

const CHANGED: readonly Case[] = [
  ['the key of the pack', (p) => (p.key = 'other'), [['key', 'key_changed']]],
  [
    'another pack is compared in nothing else',
    (p) => {
      p.key = 'other';
      p.fields.splice(2, 1);
      classOf(p, 1).measure = 'distance';
      classOf(p, 1).measureUnit = 'km';
    },
    [['key', 'key_changed']],
  ],
  [
    'the key of a field',
    (p) => (fieldOf(p, 2).key = 'sam_note'),
    [['fields[2].key', 'key_changed']],
  ],
  [
    'the type of a field',
    (p) => (fieldOf(p, 2).type = 'text'),
    [['fields[2].type', 'type_changed']],
  ],
  [
    'a type nobody has is both faults',
    (p) => (loose(fieldOf(p, 0)).type = 'reference'),
    [
      ['fields[0].type', 'field_type'],
      ['fields[0].type', 'type_changed'],
    ],
  ],
  ['where a field stands', (p) => (fieldOf(p, 3).on = 'unit'), [['fields[3].on', 'type_changed']]],
  [
    'a choice that becomes a text, whose options are not told as gone',
    (p) => {
      fieldOf(p, 1).type = 'text';
      delete fieldOf(p, 1).options;
    },
    [['fields[1].type', 'type_changed']],
  ],
  [
    'the measure of a class',
    (p) => {
      classOf(p, 0).measure = 'hours';
      classOf(p, 0).measureUnit = 'h';
    },
    [
      ['unit.classes[0].measure', 'type_changed'],
      ['unit.classes[0].measureUnit', 'type_changed'],
    ],
  ],
  [
    'the unit of the measure alone',
    (p) => (classOf(p, 0).measureUnit = 'mi'),
    [['unit.classes[0].measureUnit', 'type_changed']],
  ],
  [
    'a class that is measured no more',
    (p) => {
      classOf(p, 0).measure = null;
      classOf(p, 0).measureUnit = null;
    },
    [
      ['unit.classes[0].measure', 'type_changed'],
      ['unit.classes[0].measureUnit', 'type_changed'],
    ],
  ],
  [
    'the id of a field, its key kept',
    (p) => {
      fieldOf(p, 2).id = NEW_ID;
      fieldOf(p, 2).type = 'text';
    },
    [['fields[2].id', 'key_changed']],
  ],
  [
    'an id that is no text, the old key kept',
    (p) => (loose(fieldOf(p, 2)).id = 5),
    [
      ['fields[2].id', 'format'],
      ['fields[2].id', 'key_changed'],
    ],
  ],
  [
    'a key that now stands at another field of before',
    (p) => {
      p.fields.splice(2, 1);
      fieldOf(p, 2).key = 'sam_remark';
    },
    [
      ['fields.sam_remark', 'removed_field'],
      ['fields[2].key', 'key_changed'],
    ],
  ],
];

const ALLOWED: readonly (readonly [title: string, change: Change])[] = [
  ['nothing at all', () => {}],
  [
    'retiring a field, class, identifier, piece of equipment and option',
    (p) => {
      fieldOf(p, 1).retired = true;
      classOf(p, 1).retired = true;
      at(unitOf(p).identifiers, 1).retired = true;
      at(unitOf(p).equipment, 1).retired = true;
      optionOf(p, 0).retired = true;
    },
  ],
  ['taking a retired option back', (p) => (optionOf(p, 2).retired = false)],
  ['another main of a class', (p) => (classOf(p, 0).main = 'sam_inventory')],
  [
    'another pattern of an identifier',
    (p) => (at(unitOf(p).identifiers, 1).pattern = '^[0-9]{4}$'),
  ],
  ['another check of an identifier', (p) => (at(unitOf(p).identifiers, 0).check = null)],
  [
    'added things',
    (p) => {
      p.fields.push({ ...fieldOf(p, 2), id: NEW_ID, key: 'sam_note' });
      unitOf(p).classes.push({ ...classOf(p, 0), key: 'sam_crane' });
      unitOf(p).identifiers.push({ ...at(unitOf(p).identifiers, 1), key: 'sam_tag' });
      unitOf(p).equipment.push({ ...at(unitOf(p).equipment, 0), key: 'sam_rope' });
      fieldOf(p, 1).options?.push({ id: 'gas', label: { en: 'Gas', sv: 'Gas' } });
    },
  ],
  [
    'new names, words, an icon, order, group and indexed',
    (p) => {
      p.name.en = 'Lending';
      p.words = {};
      fieldOf(p, 0).name.en = 'Strength';
      fieldOf(p, 0).order = 999;
      fieldOf(p, 0).group = null;
      fieldOf(p, 0).indexed = false;
      classOf(p, 0).icon = 'box';
      optionOf(p, 0).label.en = 'Cell';
    },
  ],
  [
    'a class that lists other fields',
    (p) => {
      classOf(p, 0).fields = ['sam_remark'];
      classOf(p, 0).publicFields = [];
    },
  ],
  [
    'a module, role set, section or state word that is gone',
    (p) => {
      p.modules = [];
      p.roleSets = [];
      p.sections = {};
      unitOf(p).states.words = {};
    },
  ],
  [
    'another unitOf, which is a text people read',
    (p) => (fieldOf(p, 0).unitOf = { en: 'hp', sv: 'hk' }),
  ],
  [
    'other identifiers, required, publicFields and storable of a class',
    (p) => {
      classOf(p, 1).identifiers = ['sam_inventory', 'sam_frame'];
      classOf(p, 1).required = [];
      classOf(p, 1).publicFields = ['title'];
      classOf(p, 1).storable = false;
    },
  ],
  ['the order of the lists', (p) => p.fields.reverse()],
];

describe('a version against the one before', () => {
  for (const [title, change, said] of GONE) {
    it(`gone: ${title}`, () => expect(after(change)).toEqual(issues(...said)));
  }
  for (const [title, change, said] of CHANGED) {
    it(`changed: ${title}`, () => expect(after(change)).toEqual(issues(...said)));
  }
  it('changed: the prefix', () => {
    const pack = changed((p) => (p.prefix = 'sum'));
    expect(versionIssues(pack, samplePack())).toEqual(issues(['prefix', 'key_changed']));
  });
  for (const [title, change] of ALLOWED) {
    it(`allowed: ${title}`, () => expect(after(change)).toEqual([]));
  }
  it('allowed: no unit before and after, and a unit where there was none', () => {
    const none = changed((p) => {
      p.unit = null;
      p.fields = [fieldOf(p, 3)];
    });
    expect(checkPack(none, none)).toEqual([]);
    expect(checkPack(samplePack(), none)).toEqual([]);
  });

  it('allowed: no value that has not its form is compared, its own issue is said', () => {
    const pack = changed((p) => {
      loose(p).prefix = 4;
      loose(fieldOf(p, 0)).key = null;
      delete loose(fieldOf(p, 2)).type;
      loose(fieldOf(p, 3)).on = [];
      delete loose(fieldOf(p, 1)).options;
      loose(classOf(p, 0)).measure = 3;
      delete loose(classOf(p, 1)).measureUnit;
    });
    expect(versionIssues(pack, samplePack())).toEqual([]);
  });

  it('gone: a key of any form is told, a long one cut', () => {
    const before = changed((p) => {
      for (const key of ['constructor', 'a.b', 'x'.repeat(5000)]) {
        unitOf(p).classes.push({ ...classOf(p, 0), key });
      }
    });
    expect(checkPack(samplePack(), before)).toEqual(
      issues(
        ['unit.classes.constructor', 'removed_class'],
        ['unit.classes["a.b"]', 'removed_class'],
        [`unit.classes["${'x'.repeat(PACK_LIMITS.pathName)}\u2026"]`, 'removed_class'],
      ),
    );
  });

  it('gone: each code of a version has a case here', () => {
    const covered = new Set([...GONE, ...CHANGED].flatMap(([, , said]) => said.map((s) => s[1])));
    expect(VERSION_CODES.filter((code) => !covered.has(code))).toEqual([]);
    expect(VERSION_CODES.filter((code) => !PACK_ISSUE_CODES.includes(code))).toEqual([]);
  });

  it('both: an own fault and a removed field stand in one sorted answer', () => {
    expect(
      after((p) => {
        p.name.en = ' ';
        p.fields.splice(2, 1);
        classOf(p, 0).icon = 'none' as never;
      }),
    ).toEqual(
      issues(
        ['fields.sam_remark', 'removed_field'],
        ['name.en', 'format'],
        ['unit.classes[0].icon', 'unknown_icon'],
      ),
    );
  });

  it('both: two changes at once are two answers', () => {
    expect(
      after((p) => {
        unitOf(p).equipment.splice(1, 1);
        fieldOf(p, 3).type = 'url';
      }),
    ).toEqual(
      issues(['fields[3].type', 'type_changed'], ['unit.equipment.sam_case', 'removed_equipment']),
    );
  });
});

const UNREADABLE: readonly (readonly [title: string, before: unknown])[] = [
  ['null', null],
  ['a text', 'sample'],
  ['a list', []],
  ['an empty object', {}],
  ['a key that is no text', changed((p) => (loose(p).key = 1))],
  ['no prefix', changed((p) => delete loose(p).prefix)],
  ['fields that are a text', changed((p) => (loose(p).fields = 'x'))],
  ['no unit', changed((p) => delete loose(p).unit)],
  ['a unit that is a number', changed((p) => (loose(p).unit = 3))],
  ['classes that are no list', changed((p) => (loose(unitOf(p)).classes = {}))],
  ['no list of identifiers', changed((p) => delete loose(unitOf(p)).identifiers)],
  ['equipment that is a text', changed((p) => (loose(unitOf(p)).equipment = 'x'))],
  ['a field that is null', changed((p) => (loose(p.fields)[0] = null))],
  ['a field without an id', changed((p) => delete loose(fieldOf(p, 0)).id)],
  ['a field whose key is no text', changed((p) => (loose(fieldOf(p, 0)).key = 2))],
  ['a class without a key', changed((p) => delete loose(classOf(p, 0)).key)],
  ['options that are no list', changed((p) => (loose(fieldOf(p, 1)).options = null))],
  ['an option without an id', changed((p) => delete loose(optionOf(p, 0)).id)],
];

describe('a version before that cannot be compared', () => {
  for (const [title, before] of UNREADABLE) {
    it(`unreadable: ${title} is format at @before and nothing else is compared`, () => {
      const pack = changed((p) => p.fields.splice(2, 1));
      expect(checkPack(pack, before as IndustryPack)).toEqual(issues(['@before', 'format']));
    });
  }

  const twice: readonly (readonly [string, Change])[] = [
    ['a field id', (p) => p.fields.unshift({ ...fieldOf(p, 2), key: 'sam_old', type: 'date' })],
    ['an option id', (p) => fieldOf(p, 1).options?.push({ ...optionOf(p, 0) })],
    ['a class key', (p) => unitOf(p).classes.unshift({ ...classOf(p, 0), measureUnit: 'mi' })],
    ['an identifier key', (p) => unitOf(p).identifiers.push({ ...at(unitOf(p).identifiers, 0) })],
    ['an equipment key', (p) => unitOf(p).equipment.push({ ...at(unitOf(p).equipment, 0) })],
  ];
  for (const [title, change] of twice) {
    it(`unreadable: ${title} that stands twice is format at @before`, () => {
      expect(from(change)).toEqual(issues(['@before', 'format']));
    });
  }

  it('unreadable: it is said however many faults the pack itself has', () => {
    const pack = loose(samplePack());
    for (let i = 0; i < 1500; i += 1) pack[`extra${i}`] = 0;
    const said = checkPack(pack, null as never);
    expect(said).toHaveLength(PACK_LIMITS.issues);
    expect(said[0]).toEqual({ path: '@before', code: 'format' });
  });

  it('unreadable: a single value of before that cannot be read is not compared', () => {
    expect(
      from((p) => {
        loose(fieldOf(p, 0)).type = 1;
        delete loose(fieldOf(p, 3)).on;
        loose(classOf(p, 0)).measure = 3;
        delete loose(classOf(p, 0)).measureUnit;
      }),
    ).toEqual([]);
  });
});

describe('a broken new pack', () => {
  const broken: readonly (readonly [string, Change])[] = [
    ['without fields', (p) => delete loose(p).fields],
    ['whose unit is a number', (p) => (loose(p).unit = 3)],
    ['with a list that is a text', (p) => (loose(unitOf(p)).equipment = 'x')],
  ];
  for (const [title, change] of broken) {
    it(`broken: a new pack ${title} has its own issues only`, () => {
      const alone = checkPack(changed(change));
      expect(alone.length).toBeGreaterThan(0);
      expect(after(change)).toEqual(alone);
    });
  }

  it('broken: what is no object at all is compared in nothing', () => {
    for (const pack of [null, 3, 'x', []]) {
      expect(versionIssues(pack, samplePack())).toEqual([]);
    }
  });
});

const sorted = (said: readonly PackIssue[]) =>
  said.map((issue) => `${issue.path} ${issue.code}`).sort();

/** Whether `before` has the form that can be compared, asked in another way than the code does. */
function comparable(before: unknown): boolean {
  const object = (v: unknown): v is Loose =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  // Every entry is good and no two have the same `name`.
  const all = (list: unknown, name: string, good: (entry: Loose) => boolean) =>
    Array.isArray(list) &&
    list.every((entry) => object(entry) && good(entry)) &&
    new Set(list.map((entry) => (entry as Loose)[name])).size === list.length;
  const text = (name: string) => (entry: Loose) => typeof entry[name] === 'string';
  if (!object(before) || !text('key')(before) || !text('prefix')(before)) return false;
  const fields = all(
    before.fields,
    'id',
    (f) =>
      text('id')(f) && text('key')(f) && (!('options' in f) || all(f.options, 'id', text('id'))),
  );
  const unit = before.unit;
  if (!fields || unit === null) return fields;
  return (
    object(unit) &&
    [unit.classes, unit.identifiers, unit.equipment].every((l) => all(l, 'key', text('key')))
  );
}

describe('random versions', () => {
  it('random version: each thing taken out is one issue and nothing else is said', async () => {
    const sample = samplePack();
    const unit = sample.unit as NonNullable<IndustryPack['unit']>;
    const some = <T>(list: readonly T[]) => fc.subarray([...list]);
    await fc.assert(
      fc.property(
        some(sample.fields.map((f) => f.key)),
        some(unit.classes.map((c) => c.key)),
        some(unit.identifiers.map((i) => i.key)),
        some(unit.equipment.map((e) => e.key)),
        some((sample.fields[1]?.options ?? []).map((o) => o.id)),
        (fields, classes, identifiers, equipment, options) => {
          const expected: Said[] = [];
          const pack = changed((p) => {
            const choice = fieldOf(p, 1);
            choice.options = choice.options?.filter((o) => !options.includes(o.id));
            p.fields = p.fields.filter((f) => !fields.includes(f.key));
            const u = unitOf(p);
            u.classes = u.classes.filter((c) => !classes.includes(c.key));
            u.identifiers = u.identifiers.filter((i) => !identifiers.includes(i.key));
            u.equipment = u.equipment.filter((e) => !equipment.includes(e.key));
            const index = p.fields.indexOf(choice);
            if (index >= 0) {
              for (const id of options) {
                expected.push([`fields[${index}].options.${id}`, 'removed_option']);
              }
            }
          });
          for (const key of fields) expected.push([`fields.${key}`, 'removed_field']);
          for (const key of classes) expected.push([`unit.classes.${key}`, 'removed_class']);
          for (const key of identifiers) {
            expected.push([`unit.identifiers.${key}`, 'removed_identifier']);
          }
          for (const key of equipment) {
            expected.push([`unit.equipment.${key}`, 'removed_equipment']);
          }
          expect(sorted(versionIssues(pack, sample))).toEqual(sorted(issues(...expected)));
        },
      ),
    );
  });

  it('random version: any JSON as the version before never makes the check throw', async () => {
    // An own `__proto__` is answered by the guarded copy before the comparison.
    const json = fc.jsonValue().filter((value) => !JSON.stringify(value).includes('"__proto__":'));
    // Near the form, so that the guards below the top are reached.
    const part = fc.oneof(json, fc.constant(null));
    const near = fc.record(
      {
        key: fc.oneof(fc.constant('sample'), part),
        prefix: fc.oneof(fc.constant('sam'), part),
        fields: fc.oneof(fc.constant(samplePack().fields), fc.array(part), part),
        unit: fc.oneof(
          part,
          fc.record({ classes: fc.array(part), identifiers: part, equipment: fc.array(part) }),
        ),
      },
      { requiredKeys: [] },
    );
    await fc.assert(
      fc.property(fc.oneof(json, near), (value) => {
        const before = JSON.parse(JSON.stringify(value)) as unknown;
        const said = checkPack(samplePack(), before as IndustryPack);
        if (!comparable(before)) expect(said).toEqual(issues(['@before', 'format']));
      }),
      { numRuns: 1000 },
    );
  });
});
