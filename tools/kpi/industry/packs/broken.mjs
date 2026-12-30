// The 200 broken packs of KIP1: the 40 attempts of TIP1S11 and 160 made from the three packs of the
// repository, each by one change of a good one. The answer of each is written here from the rules of
// TIP1S05 and TIP1S06, never copied from what the check said. The table is fixed, so the set is the
// same at every run.
import { PACKS } from '../../../../packages/industry-packs/src/index.ts';
import { memberPath } from '../../../../packages/industry-packs/src/path.ts';
import { attempts } from '../../../../packages/industry-packs/src/testing.ts';

/** The value that stands for "taken out". */
const OUT = Symbol('taken out');
/** Values JSON cannot hold, made in the pack itself. */
const CYCLE = Symbol('a cycle');
const ACCESSOR = Symbol('an accessor');
const PROXY = Symbol('a proxy that throws');
/** As the last step of a place: behind the last entry of the list. */
const END = Symbol('at the end');

const basePack = (key) => structuredClone(PACKS.find((pack) => pack.key === key));
const pathOf = (place) => place.reduce((path, step) => memberPath(path, step), '');
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The place with `END` turned into an index of the good pack. */
function resolved(pack, place) {
  let value = pack;
  return place.map((step) => {
    const at = step === END ? value.length : step;
    value = value?.[at];
    return at;
  });
}

function valueAt(pack, place) {
  return place.reduce((value, step) => value[step], pack);
}

function apply(pack, place, value) {
  const holder = valueAt(pack, place.slice(0, -1));
  const last = place.at(-1);
  if (value === OUT) {
    if (Array.isArray(holder)) holder.splice(last, 1);
    else delete holder[last];
  } else if (value === CYCLE) {
    holder[last].self = holder[last];
  } else if (value === ACCESSOR) {
    Object.defineProperty(holder, last, { get: () => 'x', enumerable: true, configurable: true });
  } else if (value === PROXY) {
    holder[last] = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error('no prototype');
        },
      },
    );
  } else {
    holder[last] = structuredClone(value);
  }
}

// ---------- answers that need the good pack ----------

/** Where the classes list the key in `member`. */
const listedAt = (pack, member, key) =>
  (pack.unit?.classes ?? []).flatMap((unitClass, i) =>
    unitClass[member].flatMap((one, j) =>
      one === key ? [[`unit.classes[${i}].${member}[${j}]`, 'not_defined']] : [],
    ),
  );

/** A field taken out, with the places that still list it. */
const fieldGone = (index) => (pack) => listedAt(pack, 'fields', pack.fields[index].key);
/** The same, and the version before had it. */
const fieldRemoved = (index) => (pack) => [
  ...fieldGone(index)(pack),
  [`fields.${pack.fields[index].key}`, 'removed_field'],
];
const identifierRemoved = (index) => (pack) => {
  const { key } = pack.unit.identifiers[index];
  return [...listedAt(pack, 'identifiers', key), [`unit.identifiers.${key}`, 'removed_identifier']];
};
const classRemoved = (index) => (pack) => [
  [`unit.classes.${pack.unit.classes[index].key}`, 'removed_class'],
];
const equipmentRemoved = (index) => (pack) => [
  [`unit.equipment.${pack.unit.equipment[index].key}`, 'removed_equipment'],
];
const optionRemoved = (field, option) => (pack) => [
  [`fields[${field}].options.${pack.fields[field].options[option].id}`, 'removed_option'],
];

// ---------- new values ----------

const both = (en) => ({ en, sv: en });
const wordForms = (one) => ({
  one,
  many: `${one}s`,
  a: `a ${one}`,
  the: `the ${one}`,
  theMany: `the ${one}s`,
});
const newWord = { en: wordForms('lorry'), sv: wordForms('lastbil') };
const roleSet = (role) => [{ key: 'yard', name: both('Yard'), roles: [role] }];
const newField = (prefix, on, number) => ({
  id: `01a2adda-0000-7000-8000-00000000000${number}`,
  on,
  key: `${prefix}_added_${number}`,
  type: 'text',
  name: both('Added'),
  order: 900,
  group: null,
  unitOf: null,
});
const manyEquipment = (prefix) =>
  Array.from({ length: 2001 }, (_, i) => ({
    key: `${prefix}_extra_${i}`,
    name: both('Extra'),
    group: 'extra',
    important: false,
  }));
/** The fields of the pack and as many more as go over the limit. */
const tooManyFields = (pack) => [
  ...pack.fields,
  ...Array.from({ length: 401 - pack.fields.length }, (_, i) => ({
    ...newField(pack.prefix, 'unit', 0),
    id: `01a2adda-0001-7000-8000-${String(i).padStart(12, '0')}`,
    key: `${pack.prefix}_more_${i}`,
  })),
];
const HUGE = 'x'.repeat(1_100_000);
const LONG_WORD = 'w'.repeat(41);

// ---------- the modules of the three codes that need them ----------

/** The modules of the pack, all given, with the types of a unit and of a work order. */
function modulesFor(pack) {
  const types = {
    unit: {
      types: { t1: 'unit' },
      extensible: { unit: { class: 'class' } },
      roles: ['unit_stock'],
    },
    work: {
      types: { t2: 'work_order', t3: 'work_log' },
      extensible: { work_order: { class: null } },
      roles: ['work_crew'],
    },
  };
  return {
    modules: pack.modules.map((key) => ({
      key,
      ...(types[key] ?? { types: {}, extensible: {}, roles: [] }),
    })),
  };
}

// ---------- the table ----------
// [code, place, value, answer, mode]. `answer` is the path and code pairs; missing, it is the code
// at the place. It may be a function of the good pack. `mode`: 'before' gives the good pack as the
// version before, 'refs' the modules of the pack.

const C = ['unit', 'classes'];
const I = ['unit', 'identifiers'];
const E = ['unit', 'equipment'];
const gone = (code, place, answer, mode) => [code, place, OUT, answer, mode];
const before = (code, place, value, answer) => [code, place, value, answer, 'before'];
const refs = (code, place, value, answer) => [code, place, value, answer, 'refs'];

const VEHICLES = [
  // what JSON cannot hold
  ['not_plain_data', ['words', 'unit', 'en'], CYCLE, [['words.unit.en.self', 'not_plain_data']]],
  ['not_plain_data', ['name', 'sv'], ACCESSOR],
  ['not_plain_data', [...C, 0, 'name'], PROXY],
  // sizes
  ['too_large', E, manyEquipment('veh')],
  ['too_large', ['fields'], tooManyFields],
  // members
  ['unknown_member', ['colour'], 'red'],
  ['unknown_member', [...C, 1, 'wheels'], 4],
  ['unknown_member', ['fields', 2, 'hint'], 'x'],
  ['unknown_member', ['unit', 'extra'], null],
  gone('missing_member', ['playbook']),
  gone('missing_member', [...C, 0, 'icon']),
  gone('missing_member', ['fields', 4, 'name']),
  gone('missing_member', ['fields', 0, 'options']),
  gone('missing_member', ['unit', 'states']),
  // forms
  ['format', ['format'], 2],
  ['format', ['key'], 'Vehicles'],
  ['format', ['fields', 5, 'order'], 'first'],
  ['format', ['fields', 0, 'options'], []],
  ['format', [...I, 0, 'scan'], 'yes'],
  ['format', [...C, 0, 'measure'], 'weight'],
  ['format', ['unit', 'states', 'hidden'], ['gone_away'], [['unit.states.hidden[0]', 'format']]],
  ['format', ['modules'], 'unit'],
  ['format', ['name', 'sv-FI'], '', [['name["sv-FI"]', 'format']]],
  gone('missing_language', ['name', 'sv']),
  gone('missing_language', ['words', 'unit', 'sv', 'many']),
  gone('missing_language', ['fields', 1, 'options', 0, 'label', 'en']),
  gone('missing_language', ['words', 'buyer', 'sv']),
  ['word_too_long', ['words', 'unit', 'en', 'one'], LONG_WORD],
  ['placeholder_in_word', ['words', 'seller', 'sv', 'a'], '{{count}}'],
  ['unknown_word', ['words', 'lorry'], newWord],
  ['unknown_section', ['sections', 'gadgets'], {}],
  ['unknown_module', ['modules', END], 'nothing_here'],
  ['module_needs_consent', ['modules', END], 'market'],
  [
    'module_needs_consent',
    ['roleSets'],
    roleSet('market.seller'),
    [['roleSets[0].roles[0]', 'module_needs_consent']],
  ],
  ['unknown_icon', [...C, 2, 'icon'], 'spaceship'],
  ['unknown_check', [...I, 0, 'check'], 'luhn'],
  ['key_prefix', [...C, 3, 'key'], 'other_camper'],
  ['key_prefix', [...E, 0, 'key'], 'other_thing'],
  // the same twice
  ['duplicate', ['modules', END], 'unit'],
  ['duplicate', [...C, 0, 'publicFields', END], 'title'],
  ['duplicate', [...C, 0, 'required', END], 'veh_fuel'],
  [
    'duplicate',
    [...E, END],
    (pack) => pack.unit.equipment[0],
    (pack) => [[`unit.equipment[${pack.unit.equipment.length}].key`, 'duplicate']],
  ],
  // names nobody defined
  ['not_defined', [...C, 0, 'main'], 'veh_nothing'],
  ['not_defined', [...C, 1, 'required', END], 'veh_nothing'],
  ['not_defined', [...C, 2, 'publicFields', END], 'veh_nothing'],
  gone('not_defined', ['fields', 9], fieldGone(9)),
  ['field_type', ['fields', 3, 'type'], 'reference'],
  ['field_type', ['fields', 16, 'type'], 'user'],
  ['not_public', [...C, 0, 'publicFields', END], 'cost_total'],
  ['not_public', [...C, 1, 'publicFields', END], 'holder_person'],
  [
    'state_not_hideable',
    ['unit', 'states', 'hidden'],
    ['sold'],
    [['unit.states.hidden[0]', 'state_not_hideable']],
  ],
  ['pattern', [...I, 0, 'pattern'], '(a+)+$'],
  ['address_not_allowed', ['description', 'en'], 'https://example.com'],
  ['address_not_allowed', ['ai', 'avoid', 'en', 0], 'www.example.com'],
  ['unknown_icon', [...C, 3, 'icon'], 'rocket'],
  ['unknown_check', [...I, 1, 'check'], 'luhn'],
  ['format', ['description'], 'cars'],
  gone('missing_member', ['unit', 'equipment']),
  ['unknown_member', ['unit', 'states', 'colour'], 'red'],
  ['key_prefix', [...E, 5, 'key'], 'other_seat'],
  ['address_not_allowed', ['description', 'sv'], 'mailto:info@example.com'],
  ['not_public', [...C, 2, 'publicFields', END], 'cost_total'],
  // modules given
  refs('unknown_role', ['roleSets'], roleSet('unit.nobody'), [
    ['roleSets[0].roles[0]', 'unknown_role'],
  ]),
  refs('unknown_type', ['fields', END], newField('veh', 'nothing_there', 1), [
    ['fields[20].on', 'unknown_type'],
  ]),
  refs('not_extensible', ['fields', END], newField('veh', 'work_log', 2), [
    ['fields[20].on', 'not_extensible'],
  ]),
  // what a later version may not do
  gone('removed_field', ['fields', 6], fieldRemoved(6), 'before'),
  gone('removed_field', ['fields', 13], fieldRemoved(13), 'before'),
  gone('removed_field', ['fields', 18], fieldRemoved(18), 'before'),
  gone('removed_class', [...C, 1], classRemoved(1), 'before'),
  gone('removed_class', [...C, 3], classRemoved(3), 'before'),
  gone('removed_identifier', [...I, 0], identifierRemoved(0), 'before'),
  gone('removed_equipment', [...E, 0], equipmentRemoved(0), 'before'),
  gone('removed_equipment', [...E, 20], equipmentRemoved(20), 'before'),
  gone('removed_option', ['fields', 0, 'options', 1], optionRemoved(0, 1), 'before'),
  gone('removed_option', ['fields', 3, 'options', 2], optionRemoved(3, 2), 'before'),
  before('type_changed', ['fields', 0, 'type'], 'multiChoice'),
  before('type_changed', ['fields', 9, 'type'], 'text'),
  before('type_changed', [...C, 0, 'measureUnit'], 'mi'),
  before('key_changed', ['key'], 'wagons'),
  before('key_changed', ['fields', 9, 'id'], '01a2adda-0000-7000-8000-000000000009'),
];

const BOATS = [
  ['not_plain_data', ['words', 'owner', 'sv'], CYCLE, [['words.owner.sv.self', 'not_plain_data']]],
  ['not_plain_data', [...E, 0, 'name', 'en'], ACCESSOR],
  ['not_plain_data', ['ai'], PROXY],
  ['too_large', E, manyEquipment('bt')],
  ['unknown_member', ['harbour'], 'x'],
  ['unknown_member', [...I, 0, 'mask'], 'x'],
  gone('missing_member', ['prefix']),
  gone('missing_member', ['ai', 'about']),
  gone('missing_member', ['unit', 'classes', 2, 'storable']),
  ['format', [...C, 0, 'measureUnit'], 'km'],
  ['format', ['fields', 1, 'unitOf'], 7],
  ['format', ['playbook'], 'Boat Dealer'],
  ['format', [...C, 1, 'identifiers'], 'bt_hull'],
  [
    'format',
    ['unit', 'states', 'forbidden'],
    [['sold', 'sold']],
    [['unit.states.forbidden[0]', 'format']],
  ],
  gone('missing_language', ['description', 'sv']),
  gone('missing_language', ['unit', 'classes', 0, 'namePlural', 'en']),
  ['word_too_long', ['words', 'owner', 'sv', 'theMany'], LONG_WORD],
  ['placeholder_in_word', ['words', 'intake', 'en', 'one'], 'a $t(x) b'],
  ['unknown_word', ['words', 'lorry'], newWord],
  ['unknown_section', ['sections', 'berthing'], {}],
  ['unknown_module', ['modules', END], 'mooring'],
  ['module_needs_consent', ['modules', 0], 'market'],
  ['unknown_icon', [...C, 0, 'icon'], 'whale'],
  ['unknown_check', [...I, 1, 'check'], 'mod11'],
  ['unknown_icon', [...C, 3, 'icon'], 'anchor_chain'],
  ['unknown_check', [...I, 0, 'check'], 'iso9999'],
  ['key_prefix', [...C, 2, 'key'], 'xx_outboard'],
  ['key_prefix', [...E, 3, 'key'], 'xx_radio'],
  [
    'duplicate',
    ['fields', END],
    (pack) => pack.fields[0],
    (pack) => [
      [`fields[${pack.fields.length}].id`, 'duplicate'],
      [`fields[${pack.fields.length}].key`, 'duplicate'],
    ],
  ],
  ['duplicate', [...C, 0, 'identifiers', END], 'bt_hull'],
  ['not_defined', [...C, 3, 'identifiers', END], 'bt_nothing'],
  ['not_defined', [...C, 1, 'fields', END], 'bt_nothing'],
  ['field_type', ['fields', 6, 'type'], 'reference'],
  ['not_public', [...C, 2, 'publicFields', END], 'cost_total'],
  [
    'state_not_hideable',
    ['unit', 'states', 'hidden'],
    ['archived'],
    [['unit.states.hidden[0]', 'state_not_hideable']],
  ],
  ['pattern', [...I, 2, 'pattern'], '^(a|b)$'],
  ['address_not_allowed', ['ai', 'about', 'en'], 'see www.example.org'],
  refs('unknown_role', ['roleSets'], roleSet('work.nobody'), [
    ['roleSets[0].roles[0]', 'unknown_role'],
  ]),
  refs('unknown_type', ['fields', END], newField('bt', 'nothing_there', 3), [
    ['fields[20].on', 'unknown_type'],
  ]),
  refs('not_extensible', ['fields', END], newField('bt', 'work_log', 4), [
    ['fields[20].on', 'not_extensible'],
  ]),
  gone('removed_field', ['fields', 4], fieldRemoved(4), 'before'),
  gone('removed_field', ['fields', 19], fieldRemoved(19), 'before'),
  gone('removed_class', [...C, 0], classRemoved(0), 'before'),
  gone('removed_class', [...C, 2], classRemoved(2), 'before'),
  gone('removed_identifier', [...I, 1], identifierRemoved(1), 'before'),
  gone('removed_identifier', [...I, 2], identifierRemoved(2), 'before'),
  gone('removed_equipment', [...E, 1], equipmentRemoved(1), 'before'),
  gone('removed_equipment', [...E, 27], equipmentRemoved(27), 'before'),
  gone('removed_option', ['fields', 5, 'options', 0], optionRemoved(5, 0), 'before'),
  gone('removed_option', ['fields', 9, 'options', 1], optionRemoved(9, 1), 'before'),
  before('type_changed', ['fields', 7, 'type'], 'multiChoice'),
  before('type_changed', ['fields', 12, 'type'], 'text'),
  before('type_changed', [...C, 1, 'measure'], 'count'),
  before('key_changed', ['key'], 'vessels'),
  before('key_changed', ['fields', 18, 'id'], '01a2adda-0000-7000-8000-000000000008'),
];

const SERVICES = [
  ['not_plain_data', ['words', 'branch'], CYCLE, [['words.branch.self', 'not_plain_data']]],
  ['not_plain_data', ['modules', 0], PROXY],
  ['too_large', ['description', 'en'], HUGE, [['', 'too_large']]],
  ['unknown_member', ['hours'], 1],
  gone('missing_member', ['fields']),
  gone('missing_member', ['unit']),
  ['format', ['prefix'], 'S1'],
  ['format', ['roleSets'], {}],
  gone('missing_language', ['name', 'en']),
  ['word_too_long', ['words', 'price', 'en', 'the'], LONG_WORD],
  ['placeholder_in_word', ['words', 'seller', 'en', 'many'], '{{n}}'],
  ['unknown_word', ['words', 'lorry'], newWord],
  ['unknown_section', ['sections', 'bookings'], {}],
  ['unknown_module', ['modules', END], 'bookings'],
  ['module_needs_consent', ['modules', END], 'market'],
  ['duplicate', ['modules', END], 'billing'],
  [
    'field_type',
    ['fields', END],
    { ...newField('srv', 'work_order', 5), type: 'reference' },
    [['fields[0].type', 'field_type']],
  ],
  ['address_not_allowed', ['name', 'en'], 'example.com'],
  refs('unknown_role', ['roleSets'], roleSet('work.nobody'), [
    ['roleSets[0].roles[0]', 'unknown_role'],
  ]),
  refs('unknown_type', ['fields', END], newField('srv', 'nothing_there', 6), [
    ['fields[0].on', 'unknown_type'],
  ]),
  refs('not_extensible', ['fields', END], newField('srv', 'work_log', 7), [
    ['fields[0].on', 'not_extensible'],
  ]),
  before('key_changed', ['key'], 'errands'),
  before('key_changed', ['prefix'], 'srvx'),
  [
    'key_prefix',
    ['fields', END],
    newField('other', 'work_order', 8),
    [['fields[0].key', 'key_prefix']],
  ],
  ['format', ['ai', 'avoid', 'en'], 'none'],
];

const TABLE = { vehicles: VEHICLES, boats: BOATS, services: SERVICES };

// ---------- the entries ----------

function kindOf(value) {
  if (value === OUT) return 'taken out';
  if (typeof value === 'symbol') return value.description;
  if (typeof value === 'function') return 'set to a value made of the pack';
  return `set to ${JSON.stringify(value).slice(0, 40)}`;
}

function made(from, [code, rawPlace, value, answer, mode]) {
  const good = basePack(from);
  const place = resolved(good, rawPlace);
  const given = typeof value === 'function' ? value(good) : value;
  const pack = basePack(from);
  apply(pack, place, given);
  const pairs = typeof answer === 'function' ? answer(good) : (answer ?? [[pathOf(place), code]]);
  const issues = pairs
    .map(([path, one]) => ({ path, code: one }))
    .sort((a, b) => compare(a.path, b.path) || compare(a.code, b.code));
  const entry = {
    name: `${from}: ${pathOf(place)} ${kindOf(value)} for ${code}${mode ? `, with ${mode}` : ''}`,
    from,
    pack,
    issues,
  };
  if (mode === 'before') entry.before = basePack(from);
  if (mode === 'refs') entry.refs = modulesFor(good);
  return entry;
}

/** The 200 broken packs, new on every call. */
export function brokenPacks() {
  return [
    ...attempts().map(({ name, pack, issues }) => ({
      name: `attempts: ${name}`,
      from: 'attempts',
      pack,
      issues,
    })),
    ...Object.entries(TABLE).flatMap(([from, rows]) => rows.map((row) => made(from, row))),
  ];
}
