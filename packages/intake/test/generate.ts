// The generated rows of KIMP9 (design part 40, 14.3): plan objects made from the good plan with
// random transforms, columns, broken formats, zones and currencies, each passing `planSchema`,
// and rows of readable, damaged and hostile texts for them. Seeded and without a clock: one seed
// gives the same plans and rows on every run. The generator and the pools are also used to build
// whole tables (TIMPKS09B).

import { utc } from '@date-fns/utc';
import { isCurrency } from '@erp/money';
import { format } from 'date-fns';
import {
  type AppliedRow,
  applyPlan,
  type Cell,
  type OptionRef,
  type PlanField,
  type PlanObject,
  planSchema,
  type Transform,
} from '../src/index.ts';
import { goodPlan, goodTables } from './plan-samples.ts';

// ---- chance

export interface Random {
  /** True with this probability. */
  chance: (probability: number) => boolean;
  /** 0 to `count` - 1. */
  below: (count: number) => number;
  pick: <T>(list: readonly T[]) => T;
}

/** mulberry32: a 32-bit seeded generator, as in packages/tax/test/calc-generate.ts. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (count: number): number => Math.floor(next() * count);
  return {
    chance: (probability) => next() < probability,
    below,
    pick: <T>(list: readonly T[]): T => list[below(list.length)] as T,
  };
}

// ---- texts

/** Every kind of white space, the byte order mark among them. */
const SPACES =
  '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

/** Texts no column is meant to hold. */
export const HOSTILE_TEXTS: readonly string[] = [
  '\ud800',
  '\udc00abc',
  'a\udfff',
  `${'x'.repeat(79)}\u{1f600}tail`,
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty',
  '\u0000',
  'a\u0000b',
  '\u200f\u200e',
  '\u202e1234',
  '\u2067abc\u2069',
  SPACES,
  `${SPACES}x${SPACES}`,
  '\u200b',
  '\u0663\u0664\u0665',
  '\u0661\u0662/\u0660\u0661/\u0662\u0660\u0662\u0664',
  '\uff11\uff12\uff13',
  '\u{1f600}',
  '\u{1f1f8}\u{1f1ea}',
  '=SUM(A1:A9)',
  '+cmd|" /C calc"!A0',
  '@',
  '.',
  ',',
  '(',
  '()',
  '-',
  '+',
  '00',
  '1e309',
  '-0',
  'NaN',
  'Infinity',
  '9999999999999999999',
  '29/02/2023',
  '1/1/1',
  'https://',
  'a@b',
  'kr',
  '\u20ac',
];

/** The very long ones, chosen less often: each costs a few milliseconds. */
export const LONG_TEXTS: readonly string[] = [
  ' '.repeat(100_000),
  '9'.repeat(100_000),
  '@'.repeat(100_000),
  '.'.repeat(100_000),
  ','.repeat(100_000),
  '('.repeat(100_000),
  'a;'.repeat(20_000),
  `x${' '.repeat(100_000)}x`,
  '\u{1f600}'.repeat(10_000),
];

const WORDS = ['Anna', 'Berg', 'Acme', 'Nordic', 'Roof', 'Sven', '\u00c5sa', 'Lund', 'AB', 'Ltd'];
const PEOPLE = ['Anna Berg', 'Berg, Anna', 'Ludwig van der Berg', 'Sven Erik Lund'];
const EMAILS = ['anna@example.com', 'Sven.Lund@Example.SE', 'a+b@mail.example.org'];
const URLS = ['example.com', 'https://www.example.se/path?q=1', 'http://example.org'];
const PHONES = [
  '+46 8 123 456 78',
  '08-123 456 78',
  '0046701234567',
  '070-123 45 67',
  '+1 212 555 0123',
  '+44 20 7946 0958',
];
const IDS = ['C1', 'P-7', '1001', 'u 17', 'anna@example.com'];
/** What a currency cell may hold. */
export const CURRENCY_CELLS = ['SEK', 'eur', 'USD', 'JPY', 'KWD', 'kr', '\u20ac', '$', '', 'XQZ'];
const MARKS = ['kr', '\u20ac', '$', 'SEK', 'EUR', '\u00a3'];

function words(random: Random): string {
  const first = random.pick(WORDS);
  return random.chance(0.5) ? `${first} ${random.pick(WORDS)}` : first;
}

function numberText(random: Random, decimal: string, thousands: string | undefined): string {
  let whole = String(random.below(1000));
  if (random.chance(0.3)) {
    const group = String(random.below(1000)).padStart(3, '0');
    whole = `${1 + random.below(999)}${thousands ?? ''}${group}`;
  }
  const fraction = random.chance(0.5) ? `${decimal}${random.below(10_000)}` : '';
  const amount = `${whole}${fraction}`;
  if (random.chance(0.05)) return `(${amount})`;
  return random.chance(0.1) ? `-${amount}` : amount;
}

function moneyText(random: Random, transform: Extract<Transform, { kind: 'money' }>): string {
  const amount = numberText(random, transform.decimal, transform.thousands);
  if (random.chance(0.8)) return amount;
  const mark = random.pick(MARKS);
  return random.chance(0.5) ? `${amount} ${mark}` : `${mark} ${amount}`;
}

/** A day written as the pattern has it; an ISO day when the pattern writes nothing. */
function dateText(random: Random, pattern: string): string {
  const day = new Date(
    Date.UTC(
      1960 + random.below(100),
      random.below(12),
      1 + random.below(28),
      random.below(24),
      30,
    ),
  );
  try {
    return format(day, pattern, { in: utc }) || day.toISOString().slice(0, 10);
  } catch {
    return day.toISOString().slice(0, 10); // a broken pattern, which `date-fns` refuses
  }
}

/** A key of the map, sometimes in capitals; a word when the map is empty. */
function optionText(random: Random, map: Record<string, OptionRef>): string {
  const keys = Object.keys(map);
  if (keys.length === 0 || random.chance(0.15)) return words(random);
  const key = random.pick(keys);
  return random.chance(0.3) ? key.toUpperCase() : key;
}

/** A text the transform is likely to read. */
export function readableText(random: Random, transform: Transform): string {
  switch (transform.kind) {
    case 'text':
      return words(random);
    case 'name_part':
      return random.pick(PEOPLE);
    case 'email':
      return random.pick(EMAILS);
    case 'url':
      return random.pick(URLS);
    case 'phone':
      return random.pick(PHONES);
    case 'number':
      return numberText(random, transform.decimal, transform.thousands);
    case 'money':
      return moneyText(random, transform);
    case 'date':
      return dateText(random, transform.format);
    case 'dateTime': {
      const text = dateText(random, transform.format);
      return random.chance(0.1) ? `${text}+02:00` : text;
    }
    case 'boolean': {
      const all = [...transform.trueValues, ...transform.falseValues];
      return all.length === 0 ? 'yes' : random.pick(all);
    }
    case 'choice':
      return optionText(random, transform.map);
    case 'multiChoice':
      return Array.from({ length: 1 + random.below(3) }, () =>
        optionText(random, transform.map),
      ).join(transform.separator);
    case 'reference':
      return random.pick(IDS);
    case 'user':
      return transform.by === 'email' ? random.pick(EMAILS) : random.pick(IDS);
  }
}

/** A readable text with one thing wrong with it. */
export function damagedText(random: Random, text: string): string {
  const at = random.below(text.length + 1);
  const odd = random.pick(['x', ' ', '.', ',', '@', '(', '-', '9', '\u200f', '\u0663', '\ud800']);
  switch (random.below(4)) {
    case 0:
      return text.slice(0, at) + odd + text.slice(at);
    case 1:
      return text.slice(0, at) + text.slice(at + 1);
    case 2:
      return text.slice(0, at);
    default:
      return text + text;
  }
}

/** The text of one cell: mostly readable, else damaged, hostile or nothing. */
export function cellText(random: Random, transform: Transform): Cell {
  if (random.chance(0.07)) return random.chance(0.5) ? null : '';
  if (random.chance(0.008)) return random.pick(LONG_TEXTS);
  if (random.chance(0.1)) return random.pick(HOSTILE_TEXTS);
  const text = readableText(random, transform);
  if (random.chance(0.07)) return damagedText(random, text);
  return random.chance(0.1) ? ` \t${text}\u00a0` : text;
}

// ---- plans

const FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'd MMM yyyy', 'MMM d, yyyy', 'dd.MM.yy', 'yyyyMMdd'];
const TIME_FORMATS = ['yyyy-MM-dd HH:mm', "yyyy-MM-dd'T'HH:mm:ss", 'd MMM yyyy h:mm a'];
const BROKEN_FORMATS = ['', 'qqq', 'yyyy', "'", 'HH:mm a', 'y'.repeat(50), '__proto__'];
const ZONES = ['Europe/Stockholm', 'America/New_York', 'Pacific/Apia', 'UTC', 'Asia/Kolkata'];
const BROKEN_ZONES = ['', 'Mars/Olympus', '+01:00', 'constructor', '__proto__'];
const CURRENCIES = ['SEK', 'EUR', 'USD', 'JPY', 'KWD', 'GBP'];
const BROKEN_CURRENCIES = ['', 'eur', 'XQZ', 'constructor', '__proto__', 'kr'];
const SIGNS = [undefined, ' ', '.', ',', "'"];
const BROKEN_SIGNS = ['', '(', 'ab', '\\', '[', '9'];
/** Names a column, a field or a referenced object may have, few of them in any table. */
export const ODD_NAMES = ['__proto__', 'constructor', 'toString', 'Nope', ' ', 'valueOf'];

const oneOf = (random: Random, good: readonly string[], broken: readonly string[]): string =>
  random.pick(random.chance(0.15) ? broken : good);

/** An option map; `__proto__` as an own key, whose value `planSchema` does not look at. */
function optionMap(random: Random): Record<string, OptionRef> {
  const entries: string[] = [];
  const keys = ['partner', 'vip', 'open', 'closed', 'C', 'C#', 'constructor', '\u00c5ngstr\u00f6m'];
  for (const key of keys) {
    if (!random.chance(0.4)) continue;
    const ref = random.chance(0.6) ? { optionId: `id_${key}` } : { newOption: `New ${key}` };
    entries.push(`${JSON.stringify(key)}:${JSON.stringify(ref)}`);
  }
  if (random.chance(0.1)) {
    const value = random.pick(['{"optionId":"p"}', '5', 'null', '"x"', '[]', '{"optionId":1}']);
    entries.push(`"__proto__":${value}`, '"proto":{"optionId":"q"}');
  }
  return JSON.parse(`{${entries.join(',')}}`) as Record<string, OptionRef>;
}

/** A transform of any kind, its parameters sometimes broken in a way `planSchema` allows. */
export function randomTransform(random: Random, columns: readonly string[]): Transform {
  const other = () => random.pick(['new', 'empty', 'error'] as const);
  const column = () => (random.chance(0.8) ? random.pick(columns) : random.pick(ODD_NAMES));
  const signs = () => {
    const decimal = random.pick(['.', ','] as const);
    const thousands = random.chance(0.15) ? random.pick(BROKEN_SIGNS) : random.pick(SIGNS);
    return { decimal, ...(thousands !== undefined && { thousands }) };
  };
  const kinds: Transform['kind'][] = [
    'text',
    'name_part',
    'email',
    'url',
    'phone',
    'number',
    'money',
    'date',
    'dateTime',
    'boolean',
    'choice',
    'multiChoice',
    'reference',
    'user',
  ];
  const kind = random.pick(kinds);
  switch (kind) {
    case 'text':
      return random.chance(0.5) ? { kind } : { kind, maxLength: random.pick([5, 200, 100_000]) };
    case 'name_part':
      return { kind, part: random.pick(['first', 'last'] as const) };
    case 'email':
    case 'url':
      return { kind };
    case 'phone':
      return random.chance(0.3)
        ? { kind }
        : { kind, defaultCountry: random.pick(['SE', 'US', 'GB', 'ZZ']) };
    case 'number':
      return { kind, ...signs() };
    case 'money':
      return {
        kind,
        ...signs(),
        currency: random.chance(0.5)
          ? { fixed: oneOf(random, CURRENCIES, BROKEN_CURRENCIES) }
          : { column: column() },
      };
    case 'date':
      return { kind, format: oneOf(random, FORMATS, BROKEN_FORMATS) };
    case 'dateTime':
      return {
        kind,
        format: oneOf(random, TIME_FORMATS, BROKEN_FORMATS),
        zone: oneOf(random, ZONES, BROKEN_ZONES),
      };
    case 'boolean':
      return {
        kind,
        trueValues: random.pick([['yes'], ['ja', '1'], []]),
        falseValues: random.pick([['no'], ['nej', '0'], ['yes']]),
      };
    case 'choice':
      return { kind, map: optionMap(random), other: other() };
    case 'multiChoice':
      return {
        kind,
        separator: random.pick([';', ',', '|', ' ', '(', '__proto__']),
        map: optionMap(random),
        other: other(),
      };
    case 'reference':
      return {
        kind,
        object: random.pick(['companies', 'people', ...ODD_NAMES]),
        by: random.chance(0.5) ? 'sourceId' : { column: column() },
      };
    case 'user':
      return { kind, by: random.pick(['email', 'sourceId'] as const) };
  }
}

function randomFrom(random: Random, field: PlanField, columns: readonly string[]) {
  const column = () => (random.chance(0.9) ? random.pick(columns) : random.pick(ODD_NAMES));
  if (random.chance(0.6)) return field.from;
  if (random.chance(0.6)) return { column: column() };
  if (random.chance(0.7)) {
    return {
      columns: Array.from({ length: 1 + random.below(3) }, column),
      join: random.pick([' ', '', ' - ', ', ']),
    };
  }
  return { constant: random.chance(0.5) ? readableText(random, field.transform) : '' };
}

export interface GeneratedPlan {
  object: PlanObject;
  columns: string[];
  options: { defaultCountry?: string; defaultCurrency?: string };
}

/**
 * One object of the good plan with random changes, and the columns of its table. No two of its
 * fields write one key.
 */
export function generatePlan(random: Random): GeneratedPlan {
  const at = random.below(3);
  const object = goodPlan().objects[at] as PlanObject;
  const columns = [...(goodTables()[at]?.columns ?? [])];
  if (random.chance(0.2)) columns.splice(random.below(columns.length), 1);
  if (random.chance(0.2)) columns.push(random.pick(columns));
  if (random.chance(0.2)) columns.splice(random.below(columns.length), 0, random.pick(ODD_NAMES));
  if (random.chance(0.2)) columns.reverse();
  for (const field of object.fields) {
    if (random.chance(0.3)) field.transform = randomTransform(random, columns);
    field.from = randomFrom(random, field, columns);
    field.onError = random.chance(0.3) ? 'skip_row' : 'skip_value';
  }
  const odd = object.fields[random.below(object.fields.length)] as PlanField;
  if (random.chance(0.2)) odd.to = { fieldKey: random.pick(['__proto__', 'constructor']) };
  if (random.chance(0.2)) delete object.sourceId;
  else if (random.chance(0.3)) object.sourceId = random.pick([...columns, 'Nope']);
  return {
    object,
    columns,
    options: {
      ...(random.chance(0.5) && { defaultCountry: random.pick(['SE', 'US', 'ZZ', '']) }),
      ...(random.chance(0.5) && { defaultCurrency: random.pick(['SEK', 'USD', 'nope', '']) }),
    },
  };
}

/** A row for the plan: each cell made for a field that reads it; now and then too short or long. */
export function generateRow(random: Random, { object, columns }: GeneratedPlan): Cell[] {
  const readers = new Map<string, Transform[]>();
  const currencies = new Set<string>();
  for (const { from, transform } of object.fields) {
    const names = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    for (const name of names) readers.set(name, [...(readers.get(name) ?? []), transform]);
    if (transform.kind === 'money' && 'column' in transform.currency) {
      currencies.add(transform.currency.column);
    }
  }
  const row = columns.map((name): Cell => {
    if (currencies.has(name) && random.chance(0.9)) return random.pick(CURRENCY_CELLS);
    const transforms = readers.get(name);
    if (transforms !== undefined) return cellText(random, random.pick(transforms));
    return cellText(random, { kind: 'reference', object: 'companies', by: 'sourceId' });
  });
  if (random.chance(0.05)) return row.slice(0, random.below(row.length));
  if (random.chance(0.03)) row.push(random.pick(HOSTILE_TEXTS));
  return row;
}

// ---- shapes

const CODES: ReadonlySet<unknown> = new Set([
  'invalid_email',
  'invalid_phone',
  'invalid_url',
  'invalid_number',
  'invalid_money',
  'invalid_date',
  'invalid_boolean',
  'unknown_option',
  'unknown_currency',
  'too_long',
  'out_of_range',
]);

type Members = Record<string, unknown>;

const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === 'string' && x !== '';
const hasExactly = (x: unknown, ...keys: string[]): x is Members =>
  isObject(x) &&
  Reflect.ownKeys(x).length === keys.length &&
  keys.every((key) => Object.hasOwn(x, key));

const isOptionRef = (x: unknown) =>
  (hasExactly(x, 'optionId') && typeof x.optionId === 'string') ||
  (hasExactly(x, 'newOption') && typeof x.newOption === 'string');

const isMoney = (x: unknown) =>
  hasExactly(x, 'amount', 'currency') &&
  Number.isSafeInteger(x.amount) &&
  typeof x.currency === 'string' &&
  isCurrency(x.currency);

const isReference = (x: unknown) =>
  hasExactly(x, 'reference') &&
  hasExactly(x.reference, 'object', 'key') &&
  isText(x.reference.object) &&
  isText(x.reference.key);

const isUser = (x: unknown) =>
  hasExactly(x, 'user') &&
  hasExactly(x.user, 'by', 'key') &&
  (x.user.by === 'email' || x.user.by === 'sourceId') &&
  isText(x.user.key);

const isNumber = (x: unknown) =>
  typeof x === 'number' && Math.abs(x) <= Number.MAX_SAFE_INTEGER && !Object.is(x, -0);

/** A day of the calendar as `YYYY-MM-DD`. */
function isDay(x: unknown): boolean {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const day = new Date(`${x}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(x);
}
const isInstant = (x: unknown) =>
  typeof x === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x) &&
  !Number.isNaN(Date.parse(x)) && // `toISOString` throws for the hour 25
  new Date(x).toISOString() === x;

const isOptions = (x: unknown) =>
  hasExactly(x, 'options') &&
  Array.isArray(x.options) &&
  x.options.length > 0 &&
  x.options.every(isOptionRef);

/** The shape each kind of transform gives. */
const VALUE_OF: Record<Transform['kind'], (x: unknown) => boolean> = {
  text: isText,
  name_part: isText,
  email: (x) => isText(x) && x.includes('@') && x === x.toLowerCase(),
  url: (x) => isText(x) && /^https?:\/\//i.test(x),
  phone: (x) => typeof x === 'string' && /^\+\d{3,17}$/.test(x),
  number: isNumber,
  money: isMoney,
  date: isDay,
  dateTime: isInstant,
  boolean: (x) => typeof x === 'boolean',
  choice: (x) => hasExactly(x, 'option') && isOptionRef(x.option),
  multiChoice: isOptions,
  reference: isReference,
  user: isUser,
};

const isValue = (x: unknown) =>
  Object.values(VALUE_OF).some((is) => is(x)) || (Array.isArray(x) && x.every(isText));

const valueKey = (to: PlanField['to']) =>
  'fieldKey' in to ? to.fieldKey : 'newField' in to ? to.newField.key : 'ownerId';

function isIssue(x: unknown): boolean {
  if (!isObject(x)) return false;
  const keys = 'column' in x ? ['to', 'column', 'value', 'code'] : ['to', 'value', 'code'];
  return (
    hasExactly(x, ...keys) &&
    isText(x.to) &&
    (!('column' in x) || isText(x.column)) &&
    isText(x.value) &&
    x.value.length <= 80 &&
    CODES.has(x.code)
  );
}

/**
 * Whether `x` has the exact shape of an `AppliedRow`. With the plan's object, each value must
 * also have the shape of the transform that writes its key, so that a date is a day.
 */
export function isAppliedRow(x: unknown, object?: PlanObject): x is AppliedRow {
  if (!hasExactly(x, 'sourceId', 'values', 'issues', 'skip')) return false;
  const { sourceId, values, issues, skip } = x;
  if (sourceId !== null && !(isText(sourceId) && sourceId === sourceId.trim())) return false;
  if (typeof skip !== 'boolean' || !Array.isArray(issues) || !issues.every(isIssue)) return false;
  if (!isObject(values) || Object.getPrototypeOf(values) !== null) return false;
  return Reflect.ownKeys(values).every((key) => {
    if (typeof key !== 'string') return false;
    const value = values[key];
    if (object === undefined) return isValue(value);
    return object.fields.some(
      ({ to, transform }) => valueKey(to) === key && VALUE_OF[transform.kind](value),
    );
  });
}

// ---- the run

/** The source text of a field (rule A1), said again here to count what was tried. */
function sourceText(field: PlanField, columns: readonly string[], row: readonly Cell[]): string {
  const cell = (name: string) => row[columns.indexOf(name)] ?? '';
  const { from } = field;
  if ('constant' in from) return from.constant;
  if ('column' in from) return cell(from.column);
  return from.columns
    .map((name) => cell(name).trim())
    .filter(Boolean)
    .join(from.join);
}

export interface GeneratedRun {
  rows: number;
  /** The non-blank source texts tried. */
  texts: number;
  /** Those that gave a value and no issue. */
  read: number;
  exceptions: string[];
  badShapes: string[];
}

/** Rows of one generated plan in a run. */
const ROWS_PER_PLAN = 20;

export function runGeneratedRows(count: number, seed: number): GeneratedRun {
  const random = createRandom(seed);
  const run: GeneratedRun = { rows: 0, texts: 0, read: 0, exceptions: [], badShapes: [] };
  let plan = generatePlan(random);
  for (let n = 0; n < count; n++) {
    if (n % ROWS_PER_PLAN === 0) {
      plan = generatePlan(random);
      const parsed = planSchema.safeParse({ version: 1, objects: [plan.object] });
      if (!parsed.success) run.exceptions.push(`seed ${seed} row ${n}: ${parsed.error.message}`);
    }
    const { object, columns, options } = plan;
    const row = generateRow(random, plan);
    run.rows++;
    try {
      const applied = applyPlan(object, columns, row, options);
      if (!isAppliedRow(applied, object)) {
        run.badShapes.push(`seed ${seed} row ${n}: ${JSON.stringify(applied).slice(0, 500)}`);
        continue;
      }
      const refused = new Set(applied.issues.map((issue) => issue.to));
      for (const field of object.fields) {
        if (sourceText(field, columns, row).trim() === '') continue;
        const key = valueKey(field.to);
        run.texts++;
        if (Object.hasOwn(applied.values, key) && !refused.has(key)) run.read++;
      }
    } catch (error) {
      run.exceptions.push(`seed ${seed} row ${n}: ${String(error).slice(0, 500)}`);
    }
  }
  return run;
}
