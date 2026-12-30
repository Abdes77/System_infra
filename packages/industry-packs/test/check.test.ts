import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkedBy,
  checkPack,
  classRef,
  defineSection,
  fieldRef,
  type IndustryPack,
  MODULE_KEYS,
  outsideLink,
  PACK_ISSUE_CODES,
  PACK_LIMITS,
  type PackIssue,
  type PackIssueCode,
  packRefs,
  type Section,
  WORDS,
} from '../src/index.ts';
import { checkPackWith, sampleModules, samplePack } from '../src/testing.ts';

// ---------- one change of the sample ----------

const GONE = Symbol('gone');
/** Where, and what stands there then. */
type Edit = readonly [path: string, value: unknown];
type Said = readonly [path: string, code: PackIssueCode, detail?: string];

/** The sample with the edits, each at a path like `unit.classes[0].icon` or `words["a b"]`. */
function sampleWith(...edits: readonly Edit[]): unknown {
  const pack: unknown = samplePack();
  for (const [path, value] of edits) {
    const steps = [...path.matchAll(/\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]|([^.[\]]+)/g)].map((m) =>
      m[2] === undefined ? (m[1] ?? m[3] ?? '') : (JSON.parse(m[2]) as string),
    );
    const last = steps.pop() as string;
    const holder = steps.reduce<unknown>(
      (at, step) => (at as Record<string, unknown>)[step],
      pack,
    ) as Record<string, unknown>;
    if (value !== GONE) holder[last] = value;
    else if (Array.isArray(holder)) holder.splice(Number(last), 1);
    else delete holder[last];
  }
  return pack;
}

const issues = (...said: readonly Said[]): PackIssue[] =>
  said.map(([path, code, detail]) =>
    detail === undefined ? { path, code } : { path, code, detail },
  );
const checked = (...edits: readonly Edit[]) => checkPack(sampleWith(...edits));

const names = (en: string, sv = en) => ({ en, sv });
const sampleClass = (i: number) => samplePack().unit?.classes[i] as object;
const FIELD = samplePack().fields[2] as object;
const uuid = (i: number) => `01a2aa76-84c7-704b-97f4-${String(i).padStart(12, '0')}`;

// ---------- the codes ----------

/** The codes only the comparison with the version before raises; `versions.test.ts` covers them. */
const CODES_OF_VERSIONS: readonly PackIssueCode[] = [
  'removed_field',
  'removed_class',
  'removed_identifier',
  'removed_equipment',
  'removed_option',
  'type_changed',
  'key_changed',
];

const C0 = 'unit.classes[0]';
const C1 = 'unit.classes[1]';
const MANY = 'words.unit.sv.many';
const HOST = 'example.com';

const CASES: readonly (readonly [title: string, edits: readonly Edit[], said: readonly Said[]])[] =
  [
    ['a function', [['name.en', () => 1]], [['name.en', 'not_plain_data']]],
    ['a pack of 2 MB', [['name.en', 'x'.repeat(2_000_000)]], [['', 'too_large']]],
    ['a member of the pack', [['market', {}]], [['market', 'unknown_member']]],
    ['a member of a class', [[`${C0}.colour`, 1]], [[`${C0}.colour`, 'unknown_member']]],
    [
      'constructor in a field',
      [['fields[0].constructor', 1]],
      [['fields[0].constructor', 'unknown_member']],
    ],
    ['a sixth form', [['words.unit.en.few', 'x']], [['words.unit.en.few', 'unknown_member']]],
    [
      'a state nobody has',
      [['unit.states.words.lost', names('Lost')]],
      [['unit.states.words.lost', 'unknown_member']],
    ],
    ['no playbook', [['playbook', GONE]], [['playbook', 'missing_member']]],
    ['no main', [[`${C0}.main`, GONE]], [[`${C0}.main`, 'missing_member']]],
    [
      'no label of an option',
      [['fields[1].options[0].label', GONE]],
      [['fields[1].options[0].label', 'missing_member']],
    ],
    ['format 2', [['format', 2]], [['format', 'format']]],
    ['a key with a capital', [['key', 'Sample']], [['key', 'format']]],
    ['a prefix of one letter', [['prefix', 's']], [['prefix', 'format']]],
    ['a playbook with a space', [['playbook', 'a b']], [['playbook', 'format']]],
    ['a group with a hyphen', [['fields[0].group', 'a-b']], [['fields[0].group', 'format']]],
    [
      'an option id with a capital',
      [['fields[1].options[0].id', 'Battery']],
      [['fields[1].options[0].id', 'format']],
    ],
    ['on without its form', [['fields[3].on', 'Work order']], [['fields[3].on', 'format']]],
    [
      'the key of a role set without its form',
      [['roleSets[0].key', 'Yard']],
      [['roleSets[0].key', 'format']],
    ],
    [
      'a role without a module',
      [['roleSets[0].roles[0]', 'unit_stock']],
      [['roleSets[0].roles[0]', 'format']],
    ],
    [
      'an id with capitals',
      [['fields[0].id', uuid(1).toUpperCase()]],
      [['fields[0].id', 'format']],
    ],
    ['an order that is a text', [['fields[0].order', '1']], [['fields[0].order', 'format']]],
    ['a blank name', [['name.en', ' ']], [['name.en', 'format']]],
    ['a line break in a name', [['name.en', 'a\nb']], [['name.en', 'format']]],
    [
      'U+202E in the name of a class',
      [[`${C0}.name.en`, 'a\u202Eb']],
      [[`${C0}.name.en`, 'format']],
    ],
    ['U+202E in ai.about', [['ai.about.en', 'a\u202Eb']], [['ai.about.en', 'format']]],
    ['a tab in the description', [['description.en', 'a\tb']], [['description.en', 'format']]],
    [
      'half a surrogate pair in the name of a class',
      [[`${C0}.name.en`, 'a\uD83D']],
      [[`${C0}.name.en`, 'format']],
    ],
    [
      'half a surrogate pair in a label',
      [['fields[1].options[0].label.sv', '\uDE00a']],
      [['fields[1].options[0].label.sv', 'format']],
    ],
    [
      'half a surrogate pair in ai.about',
      [['ai.about.en', 'a\uD83Db']],
      [['ai.about.en', 'format']],
    ],
    ['a language written with capitals', [['name.EN', 'x']], [['name.EN', 'format']]],
    ['hours for a distance', [[`${C0}.measureUnit`, 'h']], [[`${C0}.measureUnit`, 'format']]],
    ['a unit without a measure', [[`${C0}.measure`, null]], [[`${C0}.measureUnit`, 'format']]],
    ['unitOf on a text', [['fields[2].unitOf', names('kW')]], [['fields[2].unitOf', 'format']]],
    ['options that are empty', [['fields[1].options', []]], [['fields[1].options', 'format']]],
    [
      'the same state twice in a move',
      [['unit.states.forbidden[0]', ['sold', 'sold']]],
      [['unit.states.forbidden[0]', 'format']],
    ],
    ['no Swedish name', [['name.sv', GONE]], [['name.sv', 'missing_language']]],
    ['no English about', [['ai.about.en', GONE]], [['ai.about.en', 'missing_language']]],
    ['no Swedish word', [['words.unit.sv', GONE]], [['words.unit.sv', 'missing_language']]],
    ['a Swedish form missing', [[MANY, GONE]], [[MANY, 'missing_language']]],
    ['a form of 41 letters', [[MANY, 'a'.repeat(41)]], [[MANY, 'word_too_long']]],
    ['a form with {{', [[MANY, 'a {{b}}']], [[MANY, 'placeholder_in_word']]],
    [
      'a form with $t(',
      [[MANY, '$t(words:unit.one)']],
      [
        [MANY, 'address_not_allowed'],
        [MANY, 'placeholder_in_word'],
      ],
    ],
    ['a word nobody defined', [['words.thing', {}]], [['words.thing', 'unknown_word']]],
    ['toString as a word', [['words.toString', {}]], [['words.toString', 'unknown_word']]],
    [
      'a section nobody defined',
      [['sections.market', {}]],
      [['sections.market', 'unknown_section']],
    ],
    [
      'constructor as a section',
      [['sections.constructor', {}]],
      [['sections.constructor', 'unknown_section']],
    ],
    ['a module nobody defined', [['modules[1]', 'nowhere']], [['modules[1]', 'unknown_module']]],
    [
      'a module that needs consent',
      [['modules[1]', 'market']],
      [['modules[1]', 'module_needs_consent']],
    ],
    ['toString as a module', [['modules[1]', 'toString']], [['modules[1]', 'unknown_module']]],
    ['an icon nobody drew', [[`${C0}.icon`, 'constructor']], [[`${C0}.icon`, 'unknown_icon']]],
    [
      'a check digit nobody knows',
      [['unit.identifiers[0].check', 'iso1']],
      [['unit.identifiers[0].check', 'unknown_check']],
    ],
    [
      'equipment without the prefix',
      [['unit.equipment[0].key', 'harness']],
      [['unit.equipment[0].key', 'key_prefix']],
    ],
    [
      'a key that is the prefix alone',
      [['unit.equipment[0].key', 'sam_']],
      [['unit.equipment[0].key', 'key_prefix']],
    ],
    [
      'a key of 41 characters',
      [['unit.equipment[0].key', `sam_${'a'.repeat(37)}`]],
      [['unit.equipment[0].key', 'key_prefix']],
    ],
    [
      'the same field id',
      [['fields[2].id', samplePack().fields[0]?.id]],
      [['fields[2].id', 'duplicate']],
    ],
    [
      'the same equipment',
      [['unit.equipment[1].key', 'sam_harness']],
      [['unit.equipment[1].key', 'duplicate']],
    ],
    [
      'the same option',
      [['fields[1].options[2].id', 'mains']],
      [['fields[1].options[2].id', 'duplicate']],
    ],
    [
      'the same role set',
      [['roleSets[1]', { key: 'yard', name: names('Y'), roles: [] }]],
      [['roleSets[1].key', 'duplicate']],
    ],
    [
      'a move forbidden twice',
      [['unit.states.forbidden[1]', ['received', 'for_sale']]],
      [['unit.states.forbidden[1]', 'duplicate']],
    ],
    [
      'an identifier nobody defined',
      [[`${C0}.identifiers[1]`, 'sam_x']],
      [[`${C0}.identifiers[1]`, 'not_defined']],
    ],
    [
      'a field nobody defined',
      [[`${C0}.fields[1]`, 'sam_x']],
      [[`${C0}.fields[1]`, 'not_defined']],
    ],
    [
      'a reference in a pack',
      [['fields[2].type', 'reference']],
      [['fields[2].type', 'field_type']],
    ],
    [
      'a cost in public',
      [[`${C0}.publicFields[0]`, 'cost_total']],
      [[`${C0}.publicFields[0]`, 'not_public']],
    ],
    [
      'a field of the work order in public',
      [
        [`${C0}.fields[1]`, 'sam_place'],
        [`${C0}.publicFields[0]`, 'sam_place'],
      ],
      [[`${C0}.publicFields[0]`, 'not_public']],
    ],
    [
      'a state that is always there',
      [['unit.states.hidden[0]', 'sold']],
      [['unit.states.hidden[0]', 'state_not_hideable']],
    ],
    [
      'a pattern with a group',
      [['unit.identifiers[0].pattern', '(A)+']],
      [['unit.identifiers[0].pattern', 'pattern']],
    ],
    ['an address as a name', [['name.en', HOST]], [['name.en', 'address_not_allowed']]],
    [
      'example.com as a role',
      [['roleSets[0].roles[0]', HOST]],
      [
        ['roleSets[0].roles[0]', 'address_not_allowed'],
        ['roleSets[0].roles[0]', 'format'],
      ],
    ],
    [
      'a role of a module nobody defined',
      [['roleSets[0].roles[0]', 'nowhere.buyer']],
      [
        ['roleSets[0].roles[0]', 'address_not_allowed'],
        ['roleSets[0].roles[0]', 'format'],
      ],
    ],
    [
      'a purpose nobody defined',
      [['sections.suppliers.gifts', []]],
      [['sections.suppliers.gifts', 'unknown_member']],
    ],
  ];

/** The same with the modules of the sample given. */
const REFS_CASES: typeof CASES = [
  [
    'a role its module does not have',
    [['roleSets[0].roles[0]', 'unit.boss']],
    [['roleSets[0].roles[0]', 'unknown_role']],
  ],
  ['a type no module has', [['fields[3].on', 'parcel']], [['fields[3].on', 'unknown_type']]],
  [
    'a type that takes no fields',
    [['fields[3].on', 'sealed']],
    [['fields[3].on', 'not_extensible']],
  ],
];

/** The modules of the sample and one whose type takes no fields. */
const refsOfCases = () => ({
  modules: [
    ...sampleModules(),
    { key: 'sales', types: { a: 'sealed' }, extensible: {}, roles: [] },
  ],
});

describe('the codes', () => {
  it('code: the sample has none', () => {
    expect(checkPack(samplePack())).toEqual([]);
  });

  for (const [title, edits, said] of CASES) {
    it(`code: ${said[0]?.[1]}: ${title}`, () => {
      expect(checked(...edits)).toEqual(issues(...said));
    });
  }

  for (const [title, edits, said] of REFS_CASES) {
    it(`code: ${said[0]?.[1]}: ${title}`, () => {
      expect(checkPack(sampleWith(...edits), undefined, refsOfCases())).toEqual(issues(...said));
    });
  }

  it('code: a code of the list without a case fails here', () => {
    const covered = new Set<string>(CODES_OF_VERSIONS);
    for (const [, , said] of [...CASES, ...REFS_CASES])
      for (const [, code] of said) covered.add(code);
    expect(PACK_ISSUE_CODES.filter((code) => !covered.has(code))).toEqual([]);
  });

  it('code: what is allowed is no issue', () => {
    const good: Edit[][] = [
      [['unit.identifiers[0].check', null]],
      [
        ['ai.about.en', 'One line.\r\nAnother.'],
        ['description.en', 'a\nb'],
      ],
      [['ai.about.sv', GONE]],
      [['words.unit.de', { one: 'Maschine' }]],
      [
        ['words', {}],
        ['sections', {}],
        ['playbook', null],
        ['roleSets[0].roles[0]', 'crm.sales'],
      ],
      // A class and a field share a key.
      [['fields[2].key', 'sam_lift']],
      // Every module there is, given or not.
      [['modules', ['suppliers', 'figures', 'unit']]],
      [
        [`${C0}.measure`, null],
        [`${C0}.measureUnit`, null],
      ],
      [
        [`${C0}.measure`, 'count'],
        [`${C0}.measureUnit`, 'lifts'],
      ],
      [['unit', null]],
      [[`${C0}.fields[1]`, 'sam_place']],
    ];
    for (const edits of good) expect(checked(...edits), JSON.stringify(edits)).toEqual([]);
  });

  it('code: each reserved prefix is refused', () => {
    for (const prefix of ['cost', 'on', 'legal', 'sold']) {
      expect(checked(['prefix', prefix])).toEqual(issues(['prefix', 'format']));
    }
  });
});

// ---------- modules that need consent ----------

describe('a module only a person can switch on', () => {
  it('consent: in modules it is module_needs_consent there and no other code', () => {
    expect(checked(['modules', ['unit', 'work', 'market']])).toEqual(
      issues(['modules[2]', 'module_needs_consent']),
    );
  });

  it('consent: in a role set it is refused, whatever the given modules say of the role', () => {
    const pack = sampleWith(['roleSets[0].roles[0]', 'market.buyer']);
    const said = issues(['roleSets[0].roles[0]', 'module_needs_consent']);
    expect(checkPack(pack)).toEqual(said);
    const market = { key: 'market', types: {}, extensible: {}, roles: [] };
    for (const modules of [sampleModules(), [...sampleModules(), market]]) {
      expect(checkPack(pack, undefined, { modules })).toEqual(said);
    }
  });

  it('consent: the other sixteen keys are accepted', () => {
    const others = MODULE_KEYS.filter((module) => module !== 'market');
    expect(others).toHaveLength(16);
    expect(checked(['modules', others])).toEqual([]);
    const roles = others.map((module) => `${module}.keeper`);
    expect(checked(['roleSets[0].roles', roles])).toEqual([]);
  });
});

// ---------- texts that show nothing ----------

describe('a text that shows nothing', () => {
  const places = ['name.en', `${C0}.name.en`];

  it('shown: the blank braille pattern U+2800 alone is format', () => {
    for (const place of places) {
      expect(checked([place, '\u2800']), place).toEqual(issues([place, 'format']));
    }
  });

  it('shown: a name of U+200B or U+3164 alone is format, of the pack and of a class', () => {
    for (const unseen of ['\u200B', '\u3164', ' \u200B\u3164 ']) {
      for (const place of places) {
        expect(checked([place, unseen]), place).toEqual(issues([place, 'format']));
      }
    }
  });

  it('shown: a sign, and such a sign beside letters, stay accepted', () => {
    for (const text of ['%', 'Lift\u200Bs', '\u3164A']) {
      for (const place of places) expect(checked([place, text]), place).toEqual([]);
    }
  });
});

// ---------- the forms of a word ----------

describe('the forms of a word', () => {
  const FORMS: readonly (readonly [string, unknown, PackIssueCode])[] = [
    ['ß and 39 letters', `ß${'a'.repeat(39)}`, 'word_too_long'],
    ['U+200B alone', '\u200B', 'format'],
    ['U+3164 alone', '\u3164', 'format'],
    ['half a surrogate pair', 'a\uD83D', 'format'],
    ['white space at the end', 'a ', 'format'],
  ];
  for (const [title, form, code] of FORMS) {
    it(`form: ${title}`, () => {
      expect(checked([MANY, form])).toEqual(issues([MANY, code]));
    });
  }

  it('form: a number, null and a list are format and never a throw', () => {
    for (const form of [42, null, ['a']]) {
      expect(checked([MANY, form])).toEqual(issues([MANY, 'format']));
    }
  });
});

// ---------- where an issue stands ----------

describe('where an issue stands', () => {
  const at = (title: string, edits: readonly Edit[], ...said: readonly Said[]) =>
    it(`where: ${title}`, () => {
      expect(checked(...edits)).toEqual(issues(...said));
    });

  at(
    'at the value itself, and for the key of a record at that member',
    [
      ['unit.equipment[1].group', 'A'],
      ['words["a b"]', 1],
    ],
    ['unit.equipment[1].group', 'format'],
    ['words["a b"]', 'unknown_word'],
  );
  at(
    'a missing member at its own path',
    [
      ['unit.states.hidden', GONE],
      ['ai', GONE],
    ],
    ['ai', 'missing_member'],
    ['unit.states.hidden', 'missing_member'],
  );
  at(
    'a missing language at its key, one for each, its forms not named besides',
    [
      ['name', {}],
      ['words.unit', {}],
    ],
    ['name.en', 'missing_language'],
    ['name.sv', 'missing_language'],
    ['words.unit.en', 'missing_language'],
    ['words.unit.sv', 'missing_language'],
  );
  at(
    'a missing form at the form',
    [['words.unit.sv', { one: 'a', many: 'b', a: 'c' }]],
    ['words.unit.sv.the', 'missing_language'],
    ['words.unit.sv.theMany', 'missing_language'],
  );
  at(
    'key_prefix at the key',
    [['unit.identifiers[2]', { ...samplePack().unit?.identifiers[1], key: 'x' }]],
    ['unit.identifiers[2].key', 'key_prefix'],
  );
  at(
    'duplicate at the second and each later one',
    [
      ['unit.classes[2]', sampleClass(0)],
      ['unit.classes[3]', sampleClass(0)],
      ['modules', ['unit', 'work', 'unit', 'unit']],
    ],
    ['modules[2]', 'duplicate'],
    ['modules[3]', 'duplicate'],
    ['unit.classes[2].key', 'duplicate'],
    ['unit.classes[3].key', 'duplicate'],
  );
  at(
    'a repeated entry of each list of keys at the later entry',
    [
      ['roleSets[0].roles[1]', 'unit.unit_stock'],
      [`${C0}.identifiers[2]`, 'sam_frame'],
      [`${C0}.fields[1]`, 'sam_power'],
      [`${C1}.required[1]`, 'sam_supply'],
      [`${C0}.publicFields[3]`, 'maker'],
      ['unit.states.hidden[1]', 'reserved'],
    ],
    ['roleSets[0].roles[1]', 'duplicate'],
    [`${C0}.fields[1]`, 'duplicate'],
    [`${C0}.identifiers[2]`, 'duplicate'],
    [`${C0}.publicFields[3]`, 'duplicate'],
    [`${C1}.required[1]`, 'duplicate'],
    ['unit.states.hidden[1]', 'duplicate'],
  );
  at(
    'a state nobody defined at the entry, a pair that is none at the pair',
    [
      ['unit.states.hidden[0]', 'lost'],
      ['unit.states.forbidden', [['sold', 'lost'], ['sold'], 'sold']],
    ],
    ['unit.states.forbidden[0][1]', 'format'],
    ['unit.states.forbidden[1]', 'format'],
    ['unit.states.forbidden[2]', 'format'],
    ['unit.states.hidden[0]', 'format'],
  );
  at(
    'options at the options, missing, empty or on another type',
    [
      ['fields[1].options', GONE],
      ['fields[0].options', [{ id: 'A' }]],
      ['fields[2]', { ...FIELD, type: 'multiChoice', options: [] }],
    ],
    ['fields[0].options', 'format'],
    ['fields[1].options', 'missing_member'],
    ['fields[2].options', 'format'],
  );
  at(
    'main and required against the lists of the class alone',
    [
      [`${C1}.main`, 'sam_frame'],
      [`${C0}.required[0]`, 'sam_supply'],
    ],
    [`${C0}.required[0]`, 'not_defined'],
    [`${C1}.main`, 'not_defined'],
  );
  at(
    'main and required not at all beside a list that is none',
    [
      [`${C0}.identifiers`, 'sam_frame'],
      [`${C1}.fields`, ['sam_power', 1]],
    ],
    [`${C0}.identifiers`, 'format'],
    [`${C1}.fields[1]`, 'format'],
  );
  at(
    'a public field with the prefix that the class does not list, and one defined nowhere said once',
    [
      [`${C0}.publicFields[2]`, 'sam_supply'],
      [`${C1}.fields[2]`, 'sam_x'],
      [`${C1}.publicFields[4]`, 'sam_x'],
    ],
    [`${C0}.publicFields[2]`, 'not_defined'],
    [`${C1}.fields[2]`, 'not_defined'],
  );
  at(
    'nothing is not defined because of a list with an entry without a key',
    [
      ['fields[0].key', 7],
      ['unit.identifiers[0].key', GONE],
    ],
    ['fields[0].key', 'format'],
    ['unit.identifiers[0].key', 'missing_member'],
  );
  at(
    'a key counts as defined whatever else is said about its entry',
    [['fields[0]', { key: 'sam_power' }]],
    ...['id', 'name', 'on', 'order', 'group', 'type']
      .sort()
      .map((m) => [`fields[0].${m}`, 'missing_member'] as const),
  );
  at('without units the lists of classes and identifiers are empty', [
    ['unit', null],
    ['fields[0].key', 'sam_x'],
  ]);

  it('where: the not_defined of a section goes too when a list of keys cannot be read', () => {
    const uses = defineSection(
      'uses',
      'work',
      (refs) => z.strictObject({ on: classRef(refs), n: z.number() }).optional(),
      undefined,
    );
    const known = { words: WORDS, sections: { uses } as Record<string, Section> };
    const sections: Edit = ['sections', { uses: { on: 'sam_x', n: '1' } }];
    expect(checkPackWith(known, sampleWith(sections))).toEqual(
      issues(['sections.uses.n', 'format'], ['sections.uses.on', 'not_defined']),
    );
    expect(checkPackWith(known, sampleWith(sections, [`${C0}.key`, 7]))).toEqual(
      issues(['sections.uses.n', 'format'], [`${C0}.key`, 'format']),
    );
  });

  it('where: a section says its codes below its key, those of another package as detail', () => {
    const plan = defineSection(
      'plan',
      'work',
      (refs) =>
        z
          .strictObject({
            field: fieldRef(refs, 'work_order'),
            part: checkedBy('part', () => [
              { path: 'a', code: 'too_cold' },
              { path: 'a', code: 'too_hot' },
            ]),
          })
          .optional(),
      undefined,
    );
    const known = { words: WORDS, sections: { plan } as Record<string, Section> };
    expect(
      checkPackWith(
        known,
        sampleWith(['sections', { plan: { field: 'sam_place', part: 1 }, suppliers: {} }]),
      ),
    ).toEqual(
      issues(
        ['sections.plan.part.a', 'format', 'too_cold'],
        ['sections.plan.part.a', 'format', 'too_hot'],
        ['sections.suppliers', 'unknown_section'],
      ),
    );
  });

  it('where: packRefs reads the pack itself, retired ones too, and leaves out what has no key', () => {
    expect(packRefs(samplePack())).toEqual({
      classes: ['sam_transporter', 'sam_lift'],
      fields: samplePack().fields.map(({ key, on, type }) => ({ key, on, type })),
      identifiers: ['sam_frame', 'sam_inventory'],
      languages: ['en', 'sv'],
    });
    const broken = sampleWith(
      [`${C0}.retired`, true],
      [`${C1}.key`, 1],
      ['fields', [{ key: 'a', on: 1 }, 1, {}]],
      ['unit.identifiers', 1],
      ['name', 'ab'],
    );
    expect(packRefs(broken as IndustryPack)).toEqual({
      classes: ['sam_transporter'],
      fields: [{ key: 'a', on: '', type: '' }],
      identifiers: [],
      languages: [],
    });
  });
});

// ---------- one value, one judgement ----------

describe('one value, one judgement', () => {
  const only = (title: string, edits: readonly Edit[], ...said: readonly Said[]) =>
    it(`once: ${title}`, () => {
      expect(checked(...edits)).toEqual(issues(...said));
    });

  only(
    'a value of the wrong type is format alone, and nothing below it is read',
    [
      ['fields[0].key', ['x']],
      ['unit.states', 'none'],
      ['name', ['a']],
      ['modules', { a: 'market' }],
    ],
    ['fields[0].key', 'format'],
    ['modules', 'format'],
    ['name', 'format'],
    ['unit.states', 'format'],
  );
  only(
    'a text outside a closed list has the code of the list alone',
    [
      [`${C0}.icon`, ''],
      [`${C0}.measure`, 'weight'],
    ],
    [`${C0}.icon`, 'unknown_icon'],
    [`${C0}.measure`, 'format'],
  );
  only(
    'a key without its form is key_prefix alone',
    [['unit.equipment[0].key', 'Sam Ä']],
    ['unit.equipment[0].key', 'key_prefix'],
  );
  only(
    'below an unknown word, section or member only addresses are judged',
    [
      ['words.thing', { en: { one: ' ', two: HOST } }],
      ['sections.market', { a: [HOST, null] }],
      ['extra', { b: HOST }],
    ],
    ['extra', 'unknown_member'],
    ['extra.b', 'address_not_allowed'],
    ['sections.market', 'unknown_section'],
    ['sections.market.a[0]', 'address_not_allowed'],
    ['words.thing', 'unknown_word'],
    ['words.thing.en.two', 'address_not_allowed'],
  );
  only(
    'options and unitOf are not judged when the type has an issue',
    [
      ['fields[1].type', 'user'],
      ['fields[1].options', [{ id: 'A' }, { id: 'A' }]],
      ['fields[1].unitOf', GONE],
      ['fields[0].type', GONE],
      ['fields[0].unitOf', 5],
    ],
    ['fields[0].type', 'missing_member'],
    ['fields[1].type', 'field_type'],
  );
  only(
    'measureUnit is not judged when the measure has an issue',
    [
      [`${C0}.measure`, 'null'],
      [`${C0}.measureUnit`, 5],
      [`${C1}.measure`, GONE],
      [`${C1}.measureUnit`, GONE],
    ],
    [`${C0}.measure`, 'format'],
    [`${C1}.measure`, 'missing_member'],
  );
  only(
    'the prefix cost is format at the prefix and no key is key_prefix',
    [['prefix', 'cost']],
    ['prefix', 'format'],
  );
  only(
    'without a good prefix a public field nobody lists is not_public',
    [
      ['prefix', 'SAM'],
      [`${C0}.publicFields[0]`, 'sam_supply'],
      ['fields[0].key', 'power'],
      [`${C0}.fields[0]`, 'power'],
      [`${C1}.fields[0]`, 'power'],
      [`${C0}.publicFields[2]`, 'power'],
    ],
    ['prefix', 'format'],
    [`${C0}.publicFields[0]`, 'not_public'],
  );
  only(
    'duplicate may stand beside another code',
    [['modules', ['nowhere', 'nowhere']]],
    ['modules[0]', 'unknown_module'],
    ['modules[1]', 'duplicate'],
    ['modules[1]', 'unknown_module'],
  );
  only(
    'a public field that stands nowhere readable is not judged',
    [['fields[0].on', 7]],
    ['fields[0].on', 'format'],
  );
  only(
    'five faults at once are five answers',
    [
      ['name.sv', GONE],
      ['fields[1].options', GONE],
      [`${C1}.key`, 'sam_transporter'],
      [MANY, '$t(words:unit.one)'],
      ['fields[0]', GONE],
    ],
    ['fields[0].options', 'missing_member'],
    ['name.sv', 'missing_language'],
    [`${C0}.fields[0]`, 'not_defined'],
    [`${C1}.fields[0]`, 'not_defined'],
    [`${C1}.key`, 'duplicate'],
    [MANY, 'address_not_allowed'],
    [MANY, 'placeholder_in_word'],
  );
});

// ---------- addresses ----------

describe('addresses', () => {
  const all = (title: string, edits: readonly Edit[], ...said: readonly Said[]) =>
    it(`address anywhere: ${title}`, () => {
      expect(checked(...edits)).toEqual(issues(...said));
    });
  const A = 'address_not_allowed';

  all(
    'in names, descriptions and labels',
    [
      ['description.en', `See ${HOST}`],
      ['fields[1].options[0].label.en', HOST],
      ['roleSets[0].name.sv', HOST],
      ['fields[0].unitOf.en', HOST],
    ],
    ['description.en', A],
    ['fields[0].unitOf.en', A],
    ['fields[1].options[0].label.en', A],
    ['roleSets[0].name.sv', A],
  );
  all(
    'in words and in the words of a state',
    [
      [MANY, HOST],
      ['unit.states.words.in_preparation.en', HOST],
    ],
    ['unit.states.words.in_preparation.en', A],
    [MANY, A],
  );
  all(
    'in what the AI reads',
    [
      ['ai.about.en', `x http://a`],
      ['ai.avoid.en[0]', HOST],
    ],
    ['ai.about.en', A],
    ['ai.avoid.en[0]', A],
  );
  all(
    'in the unit of a measure',
    [
      [`${C0}.measure`, 'count'],
      [`${C0}.measureUnit`, HOST],
    ],
    [`${C0}.measureUnit`, A],
  );
  all(
    'in the key of a record and the name of a member',
    [
      [`name["${HOST}"]`, 'x'],
      [`["${HOST}"]`, 1],
    ],
    [`["${HOST}"]`, A],
    [`["${HOST}"]`, 'unknown_member'],
    [`name["${HOST}"]`, A],
    [`name["${HOST}"]`, 'format'],
  );
  all(
    'a role where the format has none, and one that is no list',
    [
      ['fields[0].roles', ['crm.sales']],
      ['roleSets[0].roles', 'crm.sales'],
    ],
    ['fields[0].roles', 'unknown_member'],
    ['fields[0].roles[0]', A],
    ['roleSets[0].roles', A],
    ['roleSets[0].roles', 'format'],
  );
  all(
    'a value of closed form is free only while it has the form',
    [
      ['playbook', 'localhost-tools'],
      ['key', 'localhost'],
      ['fields[2].key', 'sam_localhost'],
      ['fields[3].group', 'localhost'],
      ['unit.equipment[0].key', 'localhost'],
      ['fields[1].options[0].id', 'localhost!'],
    ],
    ['fields[1].options[0].id', A],
    ['fields[1].options[0].id', 'format'],
    ['unit.equipment[0].key', A],
    ['unit.equipment[0].key', 'key_prefix'],
  );
  all(
    'a key nobody defined that is an address',
    [
      [`${C0}.fields[1]`, HOST],
      [`${C1}.publicFields[0]`, HOST],
    ],
    [`${C0}.fields[1]`, A],
    [`${C0}.fields[1]`, 'not_defined'],
    [`${C1}.publicFields[0]`, A],
    [`${C1}.publicFields[0]`, 'not_public'],
  );

  it('address anywhere: the link of a section that is known, and not of one that is not', () => {
    const link = { name: names('Guide'), url: `https://${HOST}/{maker}` };
    const guides = defineSection('guides', 'work', () => z.array(outsideLink()), []);
    const known = { words: WORDS, sections: { guides } as Record<string, Section> };
    const pack = sampleWith(['sections', { guides: [link], links: [link] }]);
    expect(checkPackWith(known, pack)).toEqual(
      issues(['sections.links', 'unknown_section'], ['sections.links[0].url', A]),
    );
  });

  it('address anywhere: two links whose long keys are cut to one path are judged apart', () => {
    const guides = defineSection(
      'guides',
      'work',
      () => z.record(z.string(), z.union([outsideLink(), z.strictObject({ url: z.number() })])),
      {},
    );
    const known = { words: WORDS, sections: { guides } as Record<string, Section> };
    const long = 'x'.repeat(64);
    const pack = sampleWith([
      'sections',
      {
        guides: {
          [`${long}1`]: { name: { en: 'a' }, url: `https://${HOST}/` },
          [`${long}2`]: { url: HOST },
        },
      },
    ]);
    const said = checkPackWith(known, pack);
    expect(said).toContainEqual({ path: `sections.guides["${long}\u2026"].url`, code: A });
  });
});

// ---------- the answer ----------

describe('the answer', () => {
  it('order: by path, then code, then detail, none before any; frozen and each once', () => {
    const part = (code: string) => ({ path: '', code });
    const mixed = defineSection(
      'mixed',
      'work',
      () =>
        z.unknown().superRefine((value, ctx) => {
          if (value === undefined) return;
          for (const { code } of [
            part('b_code'),
            part('a_code'),
            part('a_code'),
            part('format'),
            part('duplicate'),
          ]) {
            ctx.addIssue({ code: 'custom', params: { code } });
          }
        }),
      undefined,
    );
    const known = { words: WORDS, sections: { mixed } as Record<string, Section> };
    const said = checkPackWith(
      known,
      sampleWith(['sections', { mixed: 1 }], ['name.sv', GONE], ['fields[2].order', 'x'], ['Z', 1]),
    );
    expect(said).toEqual(
      issues(
        ['Z', 'unknown_member'],
        ['fields[2].order', 'format'],
        ['name.sv', 'missing_language'],
        ['sections.mixed', 'duplicate'],
        ['sections.mixed', 'format'],
        ['sections.mixed', 'format', 'a_code'],
        ['sections.mixed', 'format', 'b_code'],
      ),
    );
    expect(Object.isFrozen(said) && said.every((issue) => Object.isFrozen(issue))).toBe(true);
    expect(Object.isFrozen(checkPack(samplePack()))).toBe(true);
    expect(Object.isFrozen(checkPack(undefined))).toBe(true);
  });
});

// ---------- the limits ----------

const times = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

describe('the limits', () => {
  const classes = (n: number, change: (i: number) => object = () => ({})) =>
    times(n, (i) => ({
      ...sampleClass(0),
      key: `sam_c${i}`,
      fields: [],
      publicFields: [],
      ...change(i),
    }));
  const fields = (n: number) => times(n, (i) => ({ ...FIELD, id: uuid(i), key: `sam_f${i}` }));

  /** At the limit nothing is said; one over it exactly this. */
  const limit = (title: string, at: (over: 0 | 1) => readonly Edit[], ...said: readonly Said[]) =>
    it(`limits: ${title}`, () => {
      expect(checked(...at(0))).toEqual([]);
      expect(checked(...at(1))).toEqual(issues(...said));
    });
  const text = (title: string, path: string, most: number, code: PackIssueCode = 'format') => {
    // A sign outside the first plane is one character and two units.
    limit(title, (over) => [[path, '\u{20000}'.repeat(most + over)]], [path, code]);
  };

  limit('200 classes', (over) => [['unit.classes', classes(200 + over)]], [
    'unit.classes',
    'too_large',
  ]);
  limit(
    '400 fields',
    (over) => [
      ['unit', null],
      ['fields', fields(400 + over)],
    ],
    ['fields', 'too_large'],
  );
  limit(
    '60 fields in a class',
    (over) => [
      ['fields', fields(61)],
      ['unit.classes', classes(1, () => ({ fields: fields(60 + over).map((f) => f.key) }))],
    ],
    [`${C0}.fields`, 'too_large'],
  );
  limit(
    '2,000 pieces of equipment',
    (over) => [
      [
        'unit.equipment',
        times(2000 + over, (i) => ({ ...samplePack().unit?.equipment[1], key: `sam_e${i}` })),
      ],
    ],
    ['unit.equipment', 'too_large'],
  );
  // 44 characters around a field name of 40, and 23 for each class: 172 classes make 4,000.
  limit(
    'a condition of 4,000 characters',
    (over) => [
      [
        'unit.classes',
        classes(172, (i) => ({
          key: `sam_${String(i).padStart(i === 0 ? 15 + over : 15, '0')}`,
          fields: ['sam_remark'],
        })),
      ],
    ],
    ['fields[2]', 'too_large'],
  );
  limit('20 terms in a language', (over) => [['ai.avoid.en', times(20 + over, (i) => `t${i}`)]], [
    'ai.avoid.en',
    'format',
  ]);
  text('100 characters of a name', 'name.en', 100);
  text('100 characters of a unit', 'fields[0].unitOf.en', 100);
  text('300 characters of the description', 'description.en', 300);
  text('600 characters of ai.about', 'ai.about.en', 600);
  text('40 characters of a term', 'ai.avoid.en[0]', 40);
  text('40 characters of a form', MANY, 40, 'word_too_long');
  limit(
    '20 characters of the unit of a count',
    (over) => [
      [`${C0}.measure`, 'count'],
      [`${C0}.measureUnit`, 'x'.repeat(20 + over)],
    ],
    [`${C0}.measureUnit`, 'format'],
  );
  limit('30 characters of the key of the pack', (over) => [['key', 'k'.repeat(30 + over)]], [
    'key',
    'format',
  ]);
  limit('40 characters of a playbook', (over) => [['playbook', 'k'.repeat(40 + over)]], [
    'playbook',
    'format',
  ]);

  it('limits: 1,048,576 bytes of JSON, exactly', () => {
    const description: Record<string, string> = names('x');
    const pack = sampleWith(['description', description]);
    // Quotes and signs of two bytes, so that the exact bytes are far from the count of the walk.
    for (let i = 0; bytesOf(pack) < PACK_LIMITS.bytes - 1300; i += 20) {
      for (let k = i; k < i + 20 && bytesOf(pack) < PACK_LIMITS.bytes - 1300; k += 1) {
        description[`aa-${String(k).padStart(6, '0')}`] = `"å`.repeat(150);
      }
    }
    for (const tag of ['bb', 'cc', 'dd', 'ee']) {
      const room = PACK_LIMITS.bytes - bytesOf(pack) - `,"bb":""`.length;
      if (room > 0) description[tag] = 'x'.repeat(Math.min(room, 299));
    }
    expect(bytesOf(pack)).toBe(PACK_LIMITS.bytes);
    expect(checkPack(pack)).toEqual([]);
    description.en = 'xx';
    expect(checkPack(pack)).toEqual(issues(['', 'too_large']));
  });

  it('limits: 250,000 values', () => {
    expect(checkPack(times(PACK_LIMITS.nodes - 1, () => 0))).toEqual(issues(['', 'format']));
    expect(checkPack(times(PACK_LIMITS.nodes, () => 0))).toEqual(issues(['', 'too_large']));
  });

  const zeros = () => times(120_000, () => 0);
  const wrongNames = () => Object.fromEntries(times(60_000, (i) => [`A${i}`, 0]));
  const hosts = () => times(5000, () => HOST);
  const BROKEN: readonly (readonly [path: string, value: () => unknown])[] = [
    ['modules', zeros],
    ['fields', zeros],
    ['roleSets[0].roles', zeros],
    ['fields[1].options', zeros],
    ['unit.states.forbidden', zeros],
    ['name', wrongNames],
    ['ai.avoid', () => ({ en: zeros() })],
    ['words', wrongNames],
    ['sections', wrongNames],
    ['sections.market', hosts],
    ['sections.suppliers.gifts', hosts],
  ];
  for (const [path, value] of BROKEN) {
    it(`limits: 1,000 different issues, however large the broken part is: ${path}`, () => {
      const pack = sampleWith([path, value()]);
      const said = checkPack(pack, 1n as never, { modules: 1 as never });
      expect(said).toHaveLength(PACK_LIMITS.issues);
      expect(said.slice(0, 2)).toEqual(issues(['@before', 'not_plain_data'], ['@refs', 'format']));
      expect(checkPack(pack, 1n as never, { modules: 1 as never })).toEqual(said);
    });
  }

  it('limits: 999, 1,000 and 1,001 issues', () => {
    const exact = (n: number) => checked(['modules', times(n, () => 0)]);
    expect([999, 1000, 1001].map((n) => exact(n).length)).toEqual([999, 1000, 1000]);
  });

  it('limits: a name of more than 64 characters is cut in a path', () => {
    const at64 = 'x'.repeat(64);
    expect(checked([at64, 1])).toEqual(issues([at64, 'unknown_member']));
    expect(checked([`${at64}x`, 1])).toEqual(issues([`["${at64}\u2026"]`, 'unknown_member']));
    const addresses = times(50_000, () => 'ab.se');
    for (const place of ['', 'sections.suppliers']) {
      const pack = sampleWith([`${place}["${'k'.repeat(500_000)}"]`, addresses]);
      const said = checkPack(pack);
      expect(said).toHaveLength(PACK_LIMITS.issues);
      expect(checkPack(pack)).toEqual(said);
      const whole = `${place}["${'k'.repeat(64)}\u2026"]`;
      expect(said.every((issue) => issue.path.startsWith(whole) && issue.path.length < 120)).toBe(
        true,
      );
    }
  });
});
