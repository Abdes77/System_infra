// The conditions the editors of TUI02, TUI04 and TUI05 are measured on
// (autobuild/steps/TUI02-CONDITION.md, "Cases"; KU2a, KU2b). `cases.test.ts` checks them against
// the engine. Data only: no import of a value, so every test may use them.
import type { ConditionField, Line, Lines } from '../../src/condition/types.ts';

const id = (n: number): string => `0190f302-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

// ---------- the record type ----------

export const TYPE_ID = id(0x1);
export const COMPANY_TYPE = id(0x2);
export const CONTACT_TYPE = id(0x3);

export const TITLE = id(0x11);
export const BODY = id(0x12);
export const QUANTITY = id(0x13);
export const MINIMUM = id(0x14);
export const PRICE = id(0x15);
export const DUE = id(0x16);
export const VISIT = id(0x17);
export const URGENT = id(0x18);
export const STATUS = id(0x19);
export const TAGS = id(0x1a);
export const COMPANY = id(0x1b);
export const LEAD = id(0x1c);
export const EMAIL = id(0x1d);
export const PHONE = id(0x1e);
export const WEBSITE = id(0x1f);
export const CONTACTS = id(0x20);
export const FILES = id(0x21);
export const BRANCH = id(0x22);
export const SELLER = id(0x23);
/** A field that is no longer in the record type. */
export const GONE = id(0x2f);

export const OPEN = 'opt_open';
export const WON = 'opt_won';
/** An option that is no longer in the field. */
export const OLD_OPTION = 'opt_old';
export const RUSH = 'opt_rush';
export const EXPORT = 'opt_export';

export const UNIT_A = id(0xa1);
export const UNIT_B = id(0xa2);
export const PERSON_A = id(0xb1);
export const PERSON_B = id(0xb2);
export const COMPANY_A = id(0xc1);
export const COMPANY_B = id(0xc2);
export const CONTACT_A = id(0xd1);
export const CONTACT_B = id(0xd2);
export const FILE_A = id(0xe1);
export const ENTITY_A = id(0xe8);
export const ENTITY_B = id(0xe9);
export const RECORD_A = id(0xf1);
/** 201 more units: one more than a list may hold (records.md §4.1). */
export const MANY_UNITS: readonly string[] = Array.from({ length: 201 }, (_, i) => id(0x1000 + i));

/** One field of every type, a second number, and every system field. */
export const FIELDS: ConditionField[] = [
  { id: TITLE, type: 'text', name: { en: 'Title' } },
  { id: BODY, type: 'longText', name: { en: 'Notes' } },
  { id: QUANTITY, type: 'number', name: { en: 'Quantity' } },
  { id: MINIMUM, type: 'number', name: { en: 'Minimum' } },
  { id: PRICE, type: 'money', name: { en: 'Price' } },
  { id: DUE, type: 'date', name: { en: 'Due date' } },
  { id: VISIT, type: 'dateTime', name: { en: 'Visit' } },
  { id: URGENT, type: 'boolean', name: { en: 'Urgent' } },
  {
    id: STATUS,
    type: 'choice',
    name: { en: 'Status' },
    options: [
      { id: OPEN, label: { en: 'Open' } },
      { id: WON, label: { en: 'Won' } },
    ],
  },
  {
    id: TAGS,
    type: 'multiChoice',
    name: { en: 'Tags' },
    options: [
      { id: RUSH, label: { en: 'Rush' } },
      { id: EXPORT, label: { en: 'Abroad' } },
    ],
  },
  { id: COMPANY, type: 'reference', name: { en: 'Company' }, targetTypeId: COMPANY_TYPE },
  { id: LEAD, type: 'user', name: { en: 'Lead' } },
  { id: EMAIL, type: 'email', name: { en: 'Mail address' } },
  { id: PHONE, type: 'phone', name: { en: 'Phone' } },
  { id: WEBSITE, type: 'url', name: { en: 'Website' } },
  { id: CONTACTS, type: 'multiReference', name: { en: 'Contacts' }, targetTypeId: CONTACT_TYPE },
  { id: FILES, type: 'attachment', name: { en: 'Files' } },
  { id: BRANCH, type: 'orgUnit', name: { en: 'Branch' } },
  { id: SELLER, type: 'legalEntity', name: { en: 'Selling company' } },
  { id: 'id', type: 'reference', name: 'Record', targetTypeId: TYPE_ID },
  { id: 'ownerId', type: 'user', name: 'Owner' },
  { id: 'createdAt', type: 'dateTime', name: 'Created' },
  { id: 'createdBy', type: 'user', name: 'Created by' },
  { id: 'updatedAt', type: 'dateTime', name: 'Updated' },
  { id: 'updatedBy', type: 'user', name: 'Updated by' },
  { id: 'version', type: 'number', name: 'Version' },
];

/** Twenty link fields, the most a rule's `via` names (permissions.md §1.3). */
export const LINK_FIELDS: ConditionField[] = Array.from({ length: 20 }, (_, i) => ({
  id: id(0x100 + i),
  type: 'reference' as const,
  name: { en: `Link ${i + 1}` },
  targetTypeId: COMPANY_TYPE,
}));

// ---------- small builders ----------

type Json = Record<string, unknown>;
const doc = (root: unknown): Json => ({ v: 1, root });
const f = (field: string): Json => ({ field });
const val = (value: unknown): Json => ({ value });
const v = (name: string): Json => ({ var: name });
/** A comparison of a field; `right` is a literal, or an operand made by `f`, `val` or `v`. */
const cmp = (op: string, field: string, right: Json): Json => ({ op, left: f(field), right });
const list = (op: string, field: string, right: Json[]): Json => ({ op, left: f(field), right });
const empty = (field: string): Json => ({ op: 'empty', arg: f(field) });
const not = (arg: Json): Json => ({ op: 'not', arg });
const and = (...args: Json[]): Json => ({ op: 'and', args });
const or = (...args: Json[]): Json => ({ op: 'or', args });

const UNITS = v('user.orgUnits');
const BELOW = v('user.orgUnitsBelow');
const PRIMARY = v('user.primaryOrgUnit');
const COLLEAGUES = v('user.colleagues');
const GROUPS = v('user.groups');
const PORTAL = v('user.portalRecord');
const ME = v('user.id');
const NOW = v('now');

const isOpen = cmp('eq', STATUS, val(OPEN));
const isMine = cmp('eq', 'ownerId', ME);
const isLarge = cmp('gte', PRICE, val({ amount: 100_000, currency: 'EUR' }));
const inMyUnits = list('in', BRANCH, [BELOW]);

/** `inner` under `groups` groups, each with a line of its own beside the next group. */
const nested = (groups: number, inner: Json): Json =>
  Array.from({ length: groups }).reduce<Json>(
    (node, _, i) => (i % 2 === 0 ? and(isOpen, node) : or(isMine, node)),
    inner,
  );

// ---------- stored conditions (KU2a) ----------

export interface KeptCase {
  name: string;
  fields: ConditionField[];
  when: unknown;
  /** `lines`: `toLines` shows it; `kept`: it is `null` from `toLines`, shown in words and kept. */
  shown: 'lines' | 'kept';
}
const shownAsLines = (name: string, root: Json): KeptCase => ({
  name,
  fields: FIELDS,
  when: doc(root),
  shown: 'lines',
});
const keptAsIs = (name: string, root: Json): KeptCase => ({
  name,
  fields: FIELDS,
  when: doc(root),
  shown: 'kept',
});

/** Every one is a condition the configuration accepts (`parseRoleCondition`). */
export const KEPT_CASES: KeptCase[] = [
  // Every operator on the field types that have it.
  shownAsLines('text is', cmp('eq', TITLE, val('Roof, north side'))),
  shownAsLines('text is not', cmp('ne', TITLE, val('Roof'))),
  shownAsLines('text contains', cmp('contains', TITLE, val('roof'))),
  shownAsLines('text starts with', cmp('startsWith', TITLE, val('RF-'))),
  shownAsLines(
    'text is one of, an entry with a comma',
    list('in', TITLE, [val('Roof, north side'), val('Wall')]),
  ),
  shownAsLines('a text that looks like a number', cmp('eq', TITLE, val('0042'))),
  shownAsLines('a text that is the name of a variable', cmp('eq', TITLE, val('user.id'))),
  shownAsLines('long text contains', cmp('contains', BODY, val('leak'))),
  shownAsLines('long text starts with', cmp('startsWith', BODY, val('Call'))),
  shownAsLines('number is nought', cmp('eq', QUANTITY, val(0))),
  shownAsLines('number is not', cmp('ne', QUANTITY, val(3))),
  shownAsLines('number less than a negative one', cmp('lt', QUANTITY, val(-5))),
  shownAsLines('number at most a fraction', cmp('lte', QUANTITY, val(2.5))),
  shownAsLines('number greater than', cmp('gt', QUANTITY, val(25))),
  shownAsLines('number at least', cmp('gte', QUANTITY, val(1_000_000))),
  shownAsLines('number is one of', list('in', QUANTITY, [val(1), val(2.5), val(-3)])),
  shownAsLines('money at least, with cents', {
    op: 'gte',
    left: f(PRICE),
    right: val({ amount: 1050, currency: 'EUR' }),
  }),
  shownAsLines(
    'money less than, in a currency without cents',
    cmp('lt', PRICE, val({ amount: 5000, currency: 'JPY' })),
  ),
  shownAsLines(
    'money is not, a negative amount',
    cmp('ne', PRICE, val({ amount: -1, currency: 'SEK' })),
  ),
  shownAsLines('date at least', cmp('gte', DUE, val('2026-03-01'))),
  shownAsLines('date is one of', list('in', DUE, [val('2026-12-24'), val('2028-02-29')])),
  shownAsLines('date and time greater than', cmp('gt', VISIT, val('2026-03-01T09:30:00.000Z'))),
  shownAsLines(
    'date and time with seconds and thousandths',
    cmp('lt', VISIT, val('2026-03-01T09:30:15.250Z')),
  ),
  shownAsLines('yes', cmp('eq', URGENT, val(true))),
  shownAsLines('no', cmp('eq', URGENT, val(false))),
  shownAsLines('not yes', cmp('ne', URGENT, val(true))),
  shownAsLines('choice is', isOpen),
  shownAsLines('choice is not', cmp('ne', STATUS, val(WON))),
  shownAsLines('choice is one of', list('in', STATUS, [val(WON), val(OPEN)])),
  shownAsLines('several choices, any', list('hasAny', TAGS, [val(RUSH), val(EXPORT)])),
  shownAsLines('several choices, all', list('hasAll', TAGS, [val(EXPORT), val(RUSH)])),
  shownAsLines('record is', cmp('eq', COMPANY, val(COMPANY_A))),
  shownAsLines('record is not', cmp('ne', COMPANY, val(COMPANY_A))),
  shownAsLines('record is one of', list('in', COMPANY, [val(COMPANY_B), val(COMPANY_A)])),
  shownAsLines('several records, any', list('hasAny', CONTACTS, [val(CONTACT_A)])),
  shownAsLines('several records, all', list('hasAll', CONTACTS, [val(CONTACT_A), val(CONTACT_B)])),
  shownAsLines('files, any', list('hasAny', FILES, [val(FILE_A)])),
  shownAsLines('person is', cmp('eq', LEAD, val(PERSON_A))),
  shownAsLines('mail address is', cmp('eq', EMAIL, val('info@nordic.test'))),
  shownAsLines('phone starts with', cmp('startsWith', PHONE, val('+46'))),
  shownAsLines('web address contains', cmp('contains', WEBSITE, val('.test/'))),
  shownAsLines('unit is', cmp('eq', BRANCH, val(UNIT_A))),
  shownAsLines('unit is not', cmp('ne', BRANCH, val(UNIT_A))),
  shownAsLines('legal entity is', cmp('eq', SELLER, val(ENTITY_A))),
  shownAsLines('legal entity is not', cmp('ne', SELLER, val(ENTITY_A))),
  shownAsLines('legal entity is one of', list('in', SELLER, [val(ENTITY_B), val(ENTITY_A)])),
  shownAsLines('legal entity is not empty', not(empty(SELLER))),
  shownAsLines('is empty', empty(COMPANY)),
  shownAsLines('is not empty', not(empty(FILES))),

  // System fields.
  shownAsLines('own records', isMine),
  shownAsLines('the record itself is one of', list('in', 'id', [val(RECORD_A)])),
  shownAsLines('updated by a person', cmp('eq', 'updatedBy', val(PERSON_B))),
  shownAsLines('version greater than', cmp('gt', 'version', val(1))),
  shownAsLines('created up to now', cmp('lte', 'createdAt', NOW)),
  shownAsLines('visit later than now', cmp('gt', VISIT, NOW)),

  // Each role variable where it may stand and a field can hold it.
  shownAsLines('units of mine', list('in', BRANCH, [UNITS])),
  shownAsLines('units of mine and below', inMyUnits),
  shownAsLines('two list variables', list('in', BRANCH, [UNITS, BELOW])),
  shownAsLines(
    'ids and a list variable mixed',
    list('in', BRANCH, [val(UNIT_A), BELOW, val(UNIT_B)]),
  ),
  shownAsLines('my primary unit', cmp('eq', BRANCH, PRIMARY)),
  shownAsLines('my primary unit among others', list('in', BRANCH, [PRIMARY, val(UNIT_B)])),
  shownAsLines('owned by colleagues', list('in', 'ownerId', [COLLEAGUES])),
  shownAsLines('created by colleagues, me or one more', {
    op: 'in',
    left: f('createdBy'),
    right: [COLLEAGUES, ME, val(PERSON_A)],
  }),
  shownAsLines('led by somebody else', cmp('ne', LEAD, ME)),
  shownAsLines('the record of the portal user', cmp('eq', 'id', PORTAL)),
  shownAsLines('of the record of the portal user', cmp('eq', COMPANY, PORTAL)),
  shownAsLines(
    'the record of the portal user among others',
    list('in', COMPANY, [val(COMPANY_A), PORTAL]),
  ),

  // Groups.
  shownAsLines('all of', and(isOpen, isLarge, inMyUnits)),
  shownAsLines('any of', or(isMine, inMyUnits)),
  shownAsLines('not one line', not(isOpen)),
  shownAsLines('not all of', not(and(isOpen, isLarge))),
  shownAsLines('not any of, beside a line', and(isMine, not(or(isOpen, isLarge)))),
  shownAsLines('not not', not(not(isOpen))),
  shownAsLines('groups three deep', and(isOpen, or(isMine, and(isLarge, inMyUnits)))),
  shownAsLines('as deep as the engine takes it', nested(9, isLarge)),
  shownAsLines('a negated group over my units', not(or(list('in', BRANCH, [UNITS]), isOpen))),
  shownAsLines('not in my units', not(list('in', BRANCH, [UNITS]))),
  shownAsLines('not my primary unit, as a negated line', not(cmp('eq', BRANCH, PRIMARY))),
  shownAsLines(
    'not the record of the portal user, as a negated line',
    not(cmp('eq', 'id', PORTAL)),
  ),
  {
    name: 'members in another order',
    fields: FIELDS,
    when: {
      root: {
        args: [
          { right: { value: OPEN }, left: { field: STATUS }, op: 'eq' },
          { right: [{ var: 'user.orgUnitsBelow' }], op: 'in', left: { field: BRANCH } },
          { left: { field: PRICE }, right: { value: { currency: 'EUR', amount: 5 } }, op: 'gt' },
        ],
        op: 'and',
      },
      v: 1,
    },
    shown: 'lines',
  },
  shownAsLines('200 entries in one list', list('in', BRANCH, MANY_UNITS.slice(0, 200).map(val))),
  shownAsLines(
    '199 entries and a list variable',
    list('in', BRANCH, [...MANY_UNITS.slice(0, 199).map(val), BELOW]),
  ),
  shownAsLines(
    '100 lines in one group',
    or(...Array.from({ length: 100 }, (_, i) => cmp('eq', QUANTITY, val(i)))),
  ),

  // A variable where the engine takes it and the lines do not.
  keptAsIs('unit is not my primary unit', cmp('ne', BRANCH, PRIMARY)),
  keptAsIs('unit is not my primary unit, deeper', and(isOpen, cmp('ne', BRANCH, PRIMARY))),
  keptAsIs('my primary unit on the left', { op: 'eq', left: PRIMARY, right: f(BRANCH) }),
  keptAsIs('my primary unit on the left of a list', {
    op: 'in',
    left: PRIMARY,
    right: [val(UNIT_A), val(UNIT_B)],
  }),
  keptAsIs('I have no primary unit', { op: 'empty', arg: PRIMARY }),
  keptAsIs('record is not the record of the portal user', cmp('ne', 'id', PORTAL)),
  keptAsIs('the record of the portal user on the left', { op: 'eq', left: PORTAL, right: f('id') }),
  keptAsIs('nobody stands for a record', { op: 'empty', arg: PORTAL }),
  keptAsIs('the record of the portal user among several', list('hasAny', CONTACTS, [PORTAL])),
  keptAsIs('the record of the portal user in a person field', cmp('eq', LEAD, PORTAL)),
  keptAsIs('the record of the portal user in a legal entity field', cmp('eq', SELLER, PORTAL)),
  keptAsIs('units in a legal entity field', list('in', SELLER, [UNITS])),
  keptAsIs('I am the owner, written the other way round', {
    op: 'eq',
    left: ME,
    right: f('ownerId'),
  }),
  keptAsIs('groups of mine', list('in', 'id', [GROUPS])),
  keptAsIs('not in groups of mine', not(list('in', 'id', [GROUPS]))),
  keptAsIs('me among several records', list('hasAny', CONTACTS, [ME])),
  keptAsIs('colleagues in a unit field', list('in', BRANCH, [COLLEAGUES])),
  keptAsIs('units in a person field', list('in', LEAD, [UNITS])),
  keptAsIs('me in a text field', cmp('eq', TITLE, ME)),
  keptAsIs('now in a date field', cmp('lte', DUE, NOW)),
  keptAsIs('today', cmp('eq', DUE, v('today'))),
  keptAsIs('a variable of a page', cmp('eq', COMPANY, v('page.company'))),

  // What a line has no place for.
  keptAsIs('a field with a field', cmp('gt', QUANTITY, f(MINIMUM))),
  keptAsIs('a field in a list', list('in', QUANTITY, [f(MINIMUM), val(5)])),
  keptAsIs('a value on the left', { op: 'lt', left: val(5), right: f(QUANTITY) }),
  keptAsIs('an unknown field', cmp('eq', GONE, val('x'))),
  keptAsIs('an unknown field, empty', or(isMine, not(empty(GONE)))),
  keptAsIs('a field with the name of a built-in member', empty('constructor')),
  keptAsIs('an empty or: never', or()),
  keptAsIs('an empty and: always', and()),
  keptAsIs('an empty or beside a line', or(isMine, or())),
  keptAsIs('not never', not(or())),
  keptAsIs('a group of one line', and(isOpen)),
  keptAsIs('a group of one line, deeper', or(isMine, and(isOpen))),

  // Values the field does not hold in this form.
  keptAsIs('a word in a number field', cmp('eq', QUANTITY, val('many'))),
  keptAsIs('a number stored as text', cmp('eq', QUANTITY, val('25'))),
  keptAsIs('a number in a text field', cmp('eq', TITLE, val(25))),
  keptAsIs('a plain number in a money field', cmp('gt', PRICE, val(100))),
  keptAsIs('yes as a text', cmp('eq', URGENT, val('true'))),
  keptAsIs('an option that is gone', cmp('eq', STATUS, val(OLD_OPTION))),
  keptAsIs('one option of several is gone', list('hasAny', TAGS, [val(RUSH), val(OLD_OPTION)])),
  keptAsIs('a text with a blank at its end', cmp('startsWith', TITLE, val('RF '))),
  keptAsIs('an empty text', cmp('eq', TITLE, val(''))),
  keptAsIs('a mail address in capitals', cmp('eq', EMAIL, val('Info@Nordic.test'))),
  keptAsIs('an id in capitals', cmp('eq', BRANCH, val(UNIT_A.toUpperCase()))),
  keptAsIs('a legal entity by its name', cmp('eq', SELLER, val('Nordic Bygg AB'))),
  keptAsIs('the id of a legal entity in capitals', cmp('eq', SELLER, val(ENTITY_A.toUpperCase()))),
  keptAsIs('a day that does not exist', cmp('eq', DUE, val('2026-02-30'))),
  keptAsIs('an instant without thousandths', cmp('lt', VISIT, val('2026-03-01T09:30:00Z'))),

  // Operators the field type does not have.
  keptAsIs('a text greater than', cmp('gt', TITLE, val('m'))),
  keptAsIs('a number contains', cmp('contains', QUANTITY, val(2))),
  keptAsIs('money is one of', list('in', PRICE, [val({ amount: 100, currency: 'EUR' })])),
];

// ---------- whole action rules (KU2a) ----------

const via = (...fields: string[]): Json[] => fields.map((field) => ({ field }));

/** Rules of one action, one of the four or a named one: the form is the same (permissions.md §1.3). */
export const KEPT_RULES: { name: string; rule: unknown }[] = [
  { name: 'not allowed', rule: { allow: false } },
  { name: 'not allowed, with a condition', rule: { allow: false, when: doc(isMine) } },
  { name: 'not allowed, with links', rule: { allow: false, via: via(COMPANY) } },
  { name: 'every record', rule: { allow: true } },
  { name: 'own records', rule: { allow: true, when: doc(isMine) } },
  {
    name: 'records owned by colleagues',
    rule: { allow: true, when: doc(list('in', 'ownerId', [COLLEAGUES])) },
  },
  { name: 'records of my units', rule: { allow: true, when: doc(list('in', BRANCH, [UNITS])) } },
  { name: 'records of my units and below', rule: { allow: true, when: doc(inMyUnits) } },
  {
    name: 'the record of the portal user',
    rule: { allow: true, when: doc(cmp('eq', 'id', PORTAL)) },
  },
  {
    name: 'records of a legal entity',
    rule: { allow: true, when: doc(cmp('eq', SELLER, val(ENTITY_A))) },
  },
  { name: 'records linked through a field', rule: { allow: true, via: via(COMPANY) } },
  {
    name: 'records linked through one field or another',
    rule: { allow: true, via: via(CONTACTS, COMPANY) },
  },
  {
    name: 'records linked through 20 fields',
    rule: { allow: true, via: via(...LINK_FIELDS.map((x) => x.id)) },
  },
  {
    name: 'records that match a condition',
    rule: { allow: true, when: doc(and(isOpen, or(isMine, isLarge))) },
  },
  {
    name: 'linked records that match a condition',
    rule: { allow: true, when: doc(isOpen), via: via(COMPANY) },
  },
  {
    name: 'linked records of my units',
    rule: { allow: true, when: doc(inMyUnits), via: via(COMPANY, CONTACTS) },
  },
  {
    name: 'a condition the lines cannot show',
    rule: { allow: true, when: doc(cmp('ne', BRANCH, PRIMARY)) },
  },
  {
    name: 'members in another order',
    rule: { via: via(COMPANY), when: { root: isMine, v: 1 }, allow: true },
  },
];

// ---------- unfinished edits (KU2b) ----------

export interface OpenCase {
  name: string;
  fields: ConditionField[];
  lines: Lines;
  /** The lines that are not finished; 0: there is no line at all (`empty`). */
  open: number;
}
const unfinished = (name: string, open: number, lines: Lines): OpenCase => ({
  name,
  fields: FIELDS,
  lines,
  open,
});
const one = (name: string, field: string, operator: string, value?: unknown): OpenCase =>
  unfinished(name, 1, {
    combinator: 'and',
    rules: [value === undefined ? { field, operator } : { field, operator, value }],
  });

const doneLine: Line = { field: STATUS, operator: 'eq', value: OPEN };
const openLine: Line = { field: TITLE, operator: 'eq', value: '' };

export const OPEN_CASES: OpenCase[] = [
  // No line at all.
  unfinished('nothing', 0, { combinator: 'and', rules: [] }),
  unfinished('a group left empty', 0, {
    combinator: 'and',
    rules: [{ combinator: 'or', rules: [] }],
  }),
  unfinished('empty groups in groups', 0, {
    combinator: 'or',
    rules: [
      { combinator: 'and', rules: [{ combinator: 'or', rules: [] }] },
      { combinator: 'and', rules: [] },
    ],
  }),
  unfinished('a negated group left empty', 0, { combinator: 'and', not: true, rules: [] }),

  // One line, begun.
  one('no field chosen', '', ''),
  one('no operator chosen', TITLE, ''),
  one('a text without its value', TITLE, 'eq'),
  one('a text of nothing', TITLE, 'contains', ''),
  one('a text of blanks', TITLE, 'startsWith', '   '),
  one('a number not typed yet', QUANTITY, 'gt', ''),
  one('a number with only its sign', QUANTITY, 'lt', '-'),
  one('a word for a number', QUANTITY, 'eq', 'many'),
  one('money without an amount', PRICE, 'gte', 'EUR'),
  one('money with too many decimals', PRICE, 'gte', '10.505 EUR'),
  one('half a date', DUE, 'gte', '2026-03'),
  one('a day that does not exist', DUE, 'eq', '2026-02-30'),
  one('a date and time not typed yet', VISIT, 'lt', ''),
  one('neither yes nor no', URGENT, 'eq', ''),
  one('no option chosen', STATUS, 'eq', ''),
  one('an option of another field', STATUS, 'eq', RUSH),
  one('a name typed where a record is chosen', COMPANY, 'eq', 'Nordic Bygg'),
  one('no person chosen', LEAD, 'eq', ''),
  one('no unit chosen', BRANCH, 'eq', ''),
  one('no legal entity chosen', SELLER, 'eq', ''),
  one('a name typed where a legal entity is chosen', SELLER, 'eq', 'Nordic Bygg AB'),

  // Lists.
  one('a list without entries', BRANCH, 'in', []),
  one('a list not begun', LEAD, 'in', ''),
  one('a list with one entry not chosen', BRANCH, 'in', [UNIT_A, '']),
  one('a list with a variable and a wrong entry', BRANCH, 'in', [
    { var: 'user.orgUnits' },
    'North',
  ]),
  one('a list with one legal entity by its name', SELLER, 'in', [ENTITY_A, 'Nordic Bygg AB']),
  one('a list of numbers with a word', QUANTITY, 'in', ['1', 'two', '3']),
  one('201 entries in one list', BRANCH, 'in', [...MANY_UNITS]),
  one('no option of several', TAGS, 'hasAny', []),
  one('one option of several is gone', TAGS, 'hasAll', [RUSH, OLD_OPTION]),
  one('one record of several is no id', CONTACTS, 'hasAny', [CONTACT_A, 'Anna']),
  one('201 records of several', CONTACTS, 'hasAny', [...MANY_UNITS]),

  // What stays behind when the field or the operator of a line changes.
  one('an operator of the field before', TITLE, 'gt', '5'),
  one('a field that is gone', GONE, 'eq', 'x'),
  one('is not, with my primary unit', BRANCH, 'ne', { var: 'user.primaryOrgUnit' }),
  one('is not, with the record of the portal user', 'id', 'ne', { var: 'user.portalRecord' }),
  one('the record of the portal user in a person field', LEAD, 'eq', { var: 'user.portalRecord' }),
  one('the record of the portal user in a legal entity field', SELLER, 'in', [
    { var: 'user.portalRecord' },
  ]),
  one('the record of the portal user in has any of', CONTACTS, 'hasAny', [
    { var: 'user.portalRecord' },
  ]),
  one('an operator a legal entity does not have', SELLER, 'gt', ENTITY_A),
  one('a list variable in a comparison', BRANCH, 'eq', { var: 'user.orgUnits' }),
  one('a list variable in has any of', CONTACTS, 'hasAny', [{ var: 'user.groups' }]),
  one('a unit variable in a person field', 'ownerId', 'in', [{ var: 'user.orgUnits' }]),
  one('now in a date field', DUE, 'lte', { var: 'now' }),
  one('a variable nobody knows', LEAD, 'eq', { var: 'user.manager' }),

  // Beside finished lines, however deep: the whole condition is unfinished.
  unfinished('beside a finished line, all of', 1, {
    combinator: 'and',
    rules: [doneLine, openLine],
  }),
  unfinished('beside a finished line, any of', 1, {
    combinator: 'or',
    rules: [openLine, doneLine],
  }),
  unfinished('two of three lines', 2, {
    combinator: 'and',
    rules: [openLine, doneLine, { field: '', operator: '' }],
  }),
  unfinished('three groups deep', 1, {
    combinator: 'and',
    rules: [
      doneLine,
      {
        combinator: 'or',
        rules: [doneLine, { combinator: 'and', rules: [doneLine, openLine] }],
      },
    ],
  }),
  unfinished('at two depths', 2, {
    combinator: 'or',
    rules: [openLine, { combinator: 'and', rules: [doneLine, openLine] }],
  }),
  unfinished('in a negated group', 1, {
    combinator: 'and',
    rules: [doneLine, { combinator: 'or', not: true, rules: [doneLine, openLine] }],
  }),
  unfinished('an empty group beside a finished line', 1, {
    combinator: 'and',
    rules: [doneLine, { combinator: 'or', rules: [] }],
  }),
];

// ---------- what the engine refuses ----------

/** `parseRoleCondition` refuses each; the words call each "a condition this page does not know". */
export const REFUSED_CASES: { name: string; when: unknown }[] = [
  // A list variable where only a value may stand (vars.ts, `misplaced`).
  { name: 'list variable in hasAny', when: doc(list('hasAny', CONTACTS, [GROUPS])) },
  { name: 'list variable in hasAll', when: doc(list('hasAll', TAGS, [val(RUSH), UNITS])) },
  { name: 'list variable in eq', when: doc(cmp('eq', BRANCH, UNITS)) },
  { name: 'list variable in ne, under not', when: doc(not(cmp('ne', BRANCH, BELOW))) },
  {
    name: 'list variable on the left of in',
    when: doc({ op: 'in', left: UNITS, right: [val(UNIT_A)] }),
  },
  {
    name: 'list variable on the left of eq',
    when: doc({ op: 'eq', left: COLLEAGUES, right: f('ownerId') }),
  },
  { name: 'list variable in empty', when: doc({ op: 'empty', arg: UNITS }) },
  // Names.
  { name: 'unknown user name', when: doc(cmp('eq', LEAD, v('user.manager'))) },
  {
    name: 'unknown user name in a list',
    when: doc(and(isOpen, list('in', LEAD, [v('user.team')]))),
  },
  {
    name: 'a user name beside the record of the portal user',
    when: doc(or(cmp('eq', 'id', PORTAL), cmp('eq', 'id', v('user.portalrecord')))),
  },
  { name: 'unknown name', when: doc(cmp('eq', LEAD, v('record.owner'))) },
  // Size.
  { name: 'eleven levels', when: doc(nested(10, isLarge)) },
  { name: 'ten levels, a list variable at the last', when: doc(nested(9, inMyUnits)) },
  {
    name: '101 lines in one group',
    when: doc(or(...Array.from({ length: 101 }, (_, i) => cmp('eq', QUANTITY, val(i))))),
  },
  { name: '201 entries in one list', when: doc(list('in', BRANCH, MANY_UNITS.map(val))) },
  { name: 'a list without entries', when: doc(list('in', BRANCH, [])) },
  // Shape.
  { name: 'version 2', when: { v: 2, root: isOpen } },
  { name: 'no version', when: { root: isOpen } },
  { name: 'an unknown operator', when: doc(cmp('like', TITLE, val('x'))) },
  { name: 'a member too many', when: { ...doc(isOpen), note: 'x' } },
  { name: 'a variable with a member too many', when: doc(cmp('eq', LEAD, { ...ME, value: 1 })) },
  { name: 'null', when: null },
  { name: 'a text', when: 'ownerId = me' },
  { name: 'a list', when: [isOpen] },
];
