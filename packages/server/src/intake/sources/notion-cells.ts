// Notion's column descriptions as fields and its pages as rows of cells, for the source `notion`
// (autobuild/SPEC.md Q40.277, Q40.278). Pure: no call, no clock, no state. The values come from
// outside, so what cannot be read is an empty cell WITH a count, never an empty cell that reads as
// "no value"; an answer of another shape throws `NotionShapeError`. Notices hold codes, column names
// and counts, never a value.
//
// A value is found by the id of its property, never by its name, and read by its own `type`: a
// column that was changed meanwhile gives what still fits the field, and counts the rest. The values
// of a column cut at 25 are `gaps`; their notice stands in the row until `fill` closes the gap.
import { parseUrl } from '@erp/egress';
import { fromLocal } from '@erp/formula/dates';
import type { Cell } from '@erp/intake';
import { cellOf, choiceCell, cleanText, hasOption, isoTime, uniqueColumns } from './cells.ts';
import { SOURCE_LIMITS, type SourceField, type SourceNotice } from './define.ts';
import { groupsOf, isPropertyId, uuidOf } from './notion-ids.ts';

/** An answer that is not of the vendor's shape; the source makes it `bad_answer`. */
export class NotionShapeError extends Error {
  override readonly name = 'NotionShapeError';
}

const odd = (what: string): never => {
  throw new NotionShapeError(`notion: ${what}`);
};

/** Values the vendor cuts a row at. */
const ROW_CUT = 25;
/** The most entries the vendor's schema allows in one list of a value (`maxItems: 100`). */
const LIST_MOST = 100;
/** The most described properties that are looked at. */
const DESCRIBED = 20_000;
/** The most options kept of one column, and of one table: a row carries its option's name too. */
const COLUMN_OPTIONS = 10_000;
const TABLE_OPTIONS = 20_000;
/** The most characters of a column's name. */
const NAME_CHARS = 1_000;
/** A zone's name is short; longer text is not handed to `Intl`. */
const ZONE_CHARS = 64;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const own = (of: Record<string, unknown>, name: string): unknown =>
  Object.hasOwn(of, name) ? of[name] : undefined;

const unbarred = (text: string): string => text.replaceAll('|', '/');

// ---------- the columns ----------

type Type = SourceField['type'];

const ownField = (name: string, type: Type): SourceField => ({
  key: `page:${name}`,
  column: name,
  label: name,
  custom: false,
  type,
});

/** What every page has. A `:` cannot stand in a property id, so no key of a customer equals one. */
export const OWN_FIELDS: readonly SourceField[] = [
  ownField('id', 'text'),
  ownField('created_time', 'dateTime'),
  ownField('last_edited_time', 'dateTime'),
  ownField('is_archived', 'boolean'),
  ownField('url', 'url'),
];

/** The vendor's types and the fields they become; `button` has none, every other one is `other`. */
const FIELD_TYPES: ReadonlyMap<string, Type> = new Map<string, Type>([
  ['title', 'text'],
  ['rich_text', 'longText'],
  ['number', 'number'],
  ['select', 'choice'],
  ['status', 'choice'],
  ['multi_select', 'multiChoice'],
  ['date', 'dateTime'],
  ['people', 'user'],
  ['created_by', 'user'],
  ['last_edited_by', 'user'],
  ['relation', 'reference'],
  ['checkbox', 'boolean'],
  ['url', 'url'],
  ['email', 'email'],
  ['phone_number', 'phone'],
  ['files', 'text'],
  ['created_time', 'dateTime'],
  ['last_edited_time', 'dateTime'],
  ['unique_id', 'text'],
  ['place', 'text'],
  ['verification', 'text'],
]);

/**
 * The vendor's names of currencies. Not here: `dollar`, `krona`, `franc`, `dirham` and `riyal`,
 * which no page of the vendor pins to one currency, and `bitcoin`, which has no code.
 */
const CURRENCIES: ReadonlyMap<string, string> = new Map([
  ['australian_dollar', 'AUD'],
  ['canadian_dollar', 'CAD'],
  ['singapore_dollar', 'SGD'],
  ['euro', 'EUR'],
  ['pound', 'GBP'],
  ['yen', 'JPY'],
  ['ruble', 'RUB'],
  ['rupee', 'INR'],
  ['won', 'KRW'],
  ['yuan', 'CNY'],
  ['real', 'BRL'],
  ['lira', 'TRY'],
  ['rupiah', 'IDR'],
  ['hong_kong_dollar', 'HKD'],
  ['new_zealand_dollar', 'NZD'],
  ['norwegian_krone', 'NOK'],
  ['mexican_peso', 'MXN'],
  ['rand', 'ZAR'],
  ['new_taiwan_dollar', 'TWD'],
  ['danish_krone', 'DKK'],
  ['zloty', 'PLN'],
  ['baht', 'THB'],
  ['forint', 'HUF'],
  ['koruna', 'CZK'],
  ['shekel', 'ILS'],
  ['chilean_peso', 'CLP'],
  ['philippine_peso', 'PHP'],
  ['colombian_peso', 'COP'],
  ['ringgit', 'MYR'],
  ['leu', 'RON'],
  ['argentine_peso', 'ARS'],
  ['uruguayan_peso', 'UYU'],
  ['peruvian_sol', 'PEN'],
  ['vietnamese_dong', 'VND'],
  ['pakistani_rupee', 'PKR'],
  ['nigerian_naira', 'NGN'],
]);
const NOT_SURE: ReadonlySet<string> = new Set([
  'dollar',
  'krona',
  'franc',
  'dirham',
  'riyal',
  'bitcoin',
]);

export interface Relation {
  /** The key of the field. */
  key: string;
  /** The id of the data source it links to. */
  target: string;
}

interface Described {
  id: string;
  name: string;
  type: string;
  config: Record<string, unknown>;
}

const memberOf = (of: Record<string, unknown>, name: string): Record<string, unknown> => {
  const value = own(of, name);
  return isObject(value) ? value : {};
};

/** The options of a choice, at most `most`; `cut` is how many more there were. */
function optionsOf(config: Record<string, unknown>, most: number) {
  const listed = own(config, 'options');
  const all = Array.isArray(listed) ? listed : [];
  const options: NonNullable<SourceField['options']> = [];
  const kept = Math.min(all.length, most);
  for (let i = 0; i < kept; i += 1) {
    const option: unknown = all[i];
    if (!isObject(option)) continue;
    const id = typeof option.id === 'string' ? cleanText(option.id) : '';
    if (id === '') continue;
    const label = typeof option.name === 'string' ? cleanText(option.name) : '';
    options.push({
      value: id.slice(0, SOURCE_LIMITS.cellChars),
      label: unbarred(label || id).slice(0, SOURCE_LIMITS.cellChars),
    });
  }
  return { options, cut: all.length - kept };
}

/** The fields one property needs, without their options. */
function fieldsFor({ id, name, type, config }: Described): SourceField[] {
  const field = (key: string, label: string, as: Type): SourceField => ({
    key,
    column: label,
    label,
    custom: true,
    type: as,
  });
  const as = type === 'formula' || type === 'rollup' ? 'other' : FIELD_TYPES.get(type);
  const main = field(id, name, as ?? 'other');
  if (type === 'date') return [main, field(`${id}:end`, `${name} (end)`, 'dateTime')];
  const format = type === 'number' ? own(config, 'format') : undefined;
  const code = typeof format === 'string' ? CURRENCIES.get(format) : undefined;
  if (code === undefined) return [main];
  return [
    { ...main, type: 'money' },
    field(`${id}:currency.${code}`, `${name} (currency)`, 'currency'),
  ];
}

/**
 * The `properties` of a data source as the fields of a table: our own columns, then the properties
 * in the order of the answer, relations last. No property is kept that `read` could not ask for.
 */
export function fieldsOf(properties: unknown): {
  fields: SourceField[];
  relations: Relation[];
  notices: SourceNotice[];
} {
  if (!isObject(properties)) return odd('no properties');
  const names = Object.keys(properties);
  if (names.length > DESCRIBED) return odd('too many properties');

  const described: Described[] = [];
  const relations: Described[] = [];
  const ids = new Set<string>();
  let unreadable = 0;
  for (const key of names) {
    const entry = properties[key];
    const property = isObject(entry) ? entry : {};
    const type = typeof property.type === 'string' ? property.type : '';
    if (type === 'button') continue;
    const { id } = property;
    // A second column with one id could not be told from the first.
    if (!isObject(entry) || !isPropertyId(id) || ids.has(id)) {
      unreadable += 1;
      continue;
    }
    ids.add(id);
    const given = typeof property.name === 'string' ? property.name : key;
    const name = cleanText(given).slice(0, NAME_CHARS).toWellFormed() || id;
    const one: Described = { id, name, type, config: memberOf(property, type) };
    (type === 'relation' ? relations : described).push(one);
  }

  const ordered = [...described, ...relations];
  const left = new Set(groupsOf(ordered.map((one) => one.id)).left);
  const asked = ordered.filter((one) => !left.has(one.id));

  const fields: SourceField[] = OWN_FIELDS.map((field) => ({ ...field }));
  const linked: Relation[] = [];
  const notSure: number[] = [];
  let kept = 0;
  let computed = 0;
  let options = 0;
  let optionsCut = 0;
  for (const one of asked) {
    const made = fieldsFor(one);
    // The first that no longer fits ends the table, so the groups of the rest stay as they are.
    if (fields.length + made.length > SOURCE_LIMITS.fields) break;
    kept += 1;
    const [main] = made as [SourceField];
    if (one.type === 'select' || one.type === 'status' || one.type === 'multi_select') {
      const read = optionsOf(one.config, Math.min(COLUMN_OPTIONS, TABLE_OPTIONS - options));
      main.options = read.options;
      options += read.options.length;
      optionsCut += read.cut;
    }
    if (one.type === 'formula' || one.type === 'rollup') computed += 1;
    if (one.type === 'relation') {
      const target = uuidOf(own(one.config, 'data_source_id'));
      if (target !== null) linked.push({ key: one.id, target });
    }
    const format = own(one.config, 'format');
    if (one.type === 'number' && typeof format === 'string' && NOT_SURE.has(format)) {
      notSure.push(fields.length);
    }
    fields.push(...made);
  }

  const columns = uniqueColumns(fields.map((field) => field.column));
  for (const [i, field] of fields.entries()) field.column = columns[i] as string;

  const notices: SourceNotice[] = [];
  const count = (code: string, n: number) => {
    if (n > 0) notices.push({ code, count: n });
  };
  count('column_not_readable', unreadable);
  count('too_many_columns', ordered.length - kept);
  for (const at of notSure) {
    notices.push({ code: 'currency_not_sure', column: columns[at] as string, count: 1 });
  }
  count('computed_columns', computed);
  count('options_cut', optionsCut);
  return { fields, relations: linked, notices };
}

const OWN_KEYS: ReadonlySet<string> = new Set(OWN_FIELDS.map((field) => field.key));
/** By the whole key: `page` can be the id of a property, and `page:end` is then the end of its date. */
const isOwn = (key: string): boolean => OWN_KEYS.has(key);
const idOfKey = (key: string): string => {
  const colon = key.indexOf(':');
  return colon < 0 ? key : key.slice(0, colon);
};

/** Whether `fieldsOf` can have made this key; `read` asks for nothing else. */
export function isFieldKey(key: string): boolean {
  if (isOwn(key)) return true;
  const id = idOfKey(key);
  return isPropertyId(id) && /^(?::end|:currency\.[A-Z]{3})?$/.test(key.slice(id.length));
}

/** The ids of the properties the fields come from, each once, in the order of the fields. */
export function propertiesOf(fields: readonly SourceField[]): string[] {
  const ids = fields.filter((field) => !isOwn(field.key)).map((field) => idOfKey(field.key));
  return [...new Set(ids)];
}

// ---------- the values ----------

type Shape =
  | 'text'
  | 'number'
  | 'boolean'
  | 'date'
  | 'choice'
  | 'multi'
  | 'user'
  | 'reference'
  | 'url'
  | 'email'
  | 'phone';

/** A value that was read. */
interface Read {
  shape: Shape;
  cell: string;
  /** The cell is a list joined by `|`, each part without one. */
  list?: boolean;
  /** Of a date: its start and its end apart. */
  start?: string;
  end?: string | null;
  /** The end is there and could not be read. */
  badEnd?: boolean;
  /** Groups among the people. */
  groups?: number;
}
type Failed = {
  failed: 'value_not_read' | 'date_not_read';
  /** Of a date without a readable start: its end is there, and is not shown either. */
  badEnd?: boolean;
};
/** `null`: there is no value. */
type Value = Read | Failed | null;

const NOT_READ: Failed = { failed: 'value_not_read' };
const NO_DATE: Failed = { failed: 'date_not_read' };

const isFailed = (value: Read | Failed): value is Failed => 'failed' in value;

/** The options of the field a value goes into. */
type Options = SourceField['options'];

/** Text of the shape, or nothing for empty text; what is not text is counted. */
function textValue(raw: unknown, shape: Shape = 'text'): Value {
  if (typeof raw !== 'string') return NOT_READ;
  const cell = cellOf(raw);
  return cell === null ? null : { shape, cell };
}

/**
 * Parts joined by `separator`, stopped soon after a cell is full: the runner cuts and counts. `part`
 * gives `null` for one that cannot be read, which fails the whole list.
 */
function joined(
  list: readonly unknown[],
  separator: string,
  part: (one: unknown) => string | null,
): string | null {
  const parts: string[] = [];
  let chars = 0;
  for (const one of list) {
    const text = part(one);
    if (text === null) return null;
    parts.push(text);
    chars += text.length + separator.length;
    if (chars > SOURCE_LIMITS.cellChars + separator.length) break;
  }
  return parts.join(separator);
}

function listValue(
  raw: unknown,
  shape: Shape,
  separator: string,
  part: (one: unknown) => string | null,
): Value {
  if (!Array.isArray(raw)) return NOT_READ;
  const cell = joined(raw, separator, part);
  if (cell === null) return NOT_READ;
  return cell === '' ? null : { shape, cell, list: separator === '|' };
}

const plainTextOf = (piece: unknown): string | null =>
  isObject(piece) && typeof piece.plain_text === 'string' ? cleanText(piece.plain_text) : null;

/** The saved label of an option by its id, else the row's own name, else the id. */
function chosen(option: unknown, options: Options): string | null {
  if (!isObject(option)) return null;
  const id = typeof option.id === 'string' ? cleanText(option.id) : '';
  if (id !== '' && hasOption(options, id)) return choiceCell(id, options);
  const name = typeof option.name === 'string' ? cleanText(option.name) : '';
  return unbarred(name || id) || null;
}

const idPart = (id: unknown): string | null => {
  if (typeof id !== 'string') return null;
  return uuidOf(id) ?? (unbarred(cleanText(id)) || null);
};

function peopleValue(raw: readonly unknown[]): Value {
  let groups = 0;
  const value = listValue(raw, 'user', '|', (one) => {
    if (!isObject(one)) return null;
    if (one.object === 'group') groups += 1;
    return idPart(one.id);
  });
  return value === null || isFailed(value) ? value : { ...value, groups };
}

const HAS_OFFSET = /(?:[Zz]|[+-]\d\d:?\d\d)$/;
const LOCAL = /^(\d{4}-\d\d-\d\d)[Tt ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?$/;
const NO_SECONDS = /^(\d{4}-\d\d-\d\d[Tt ]\d\d:\d\d)([Zz]|[+-]\d\d:\d\d)$/;

/**
 * A date as it stays, a time in UTC; a time without an offset is read in `zone`. `null` for what is
 * neither, a time without offset and zone included.
 */
function momentText(value: unknown, zone: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!value.includes(':')) return isoTime(value);
  if (HAS_OFFSET.test(value)) return isoTime(value.replace(NO_SECONDS, '$1:00$2'));
  const local = LOCAL.exec(value);
  if (local === null || typeof zone !== 'string' || zone === '' || zone.length > ZONE_CHARS) {
    return null;
  }
  const [, date = '', hour, minute, second = '0', fraction = ''] = local;
  const at = fromLocal(
    date,
    Number(hour),
    Number(minute),
    zone,
    Number(second),
    Number(fraction.slice(0, 3).padEnd(3, '0')),
  );
  return typeof at === 'string' ? isoTime(at) : null;
}

function dateValue(raw: unknown): Value {
  if (!isObject(raw)) return NO_DATE;
  const start = momentText(raw.start, raw.time_zone);
  const given = raw.end ?? null;
  if (start === null) return { ...NO_DATE, badEnd: given !== null };
  const end = given === null ? null : momentText(given, raw.time_zone);
  const badEnd = given !== null && end === null;
  return { shape: 'date', cell: end === null ? start : `${start}/${end}`, start, end, badEnd };
}

/** A time of the vendor with an hour, in UTC; else `null`. */
export function timeOf(value: unknown): string | null {
  const time = isoTime(value);
  return time === null || !time.includes('T') ? null : time;
}

const WRITTEN_HOST = /^[a-z][a-z0-9+.-]*:\/\/?(?:[^/?#@]*@)?([^/?#@]+)/i;
/** An address written in a name, with one slash after the scheme too. */
const IN_NAME = /:\/\/|https?:\/|x-amz-|expiry_time/i;

/** A host as two addresses of one site are compared. */
const bare = (host: string): string => host.replace(/^www\./, '');

/** A name that is or holds an address: a file added by its link is named by it. */
function isAddress(name: string, file: Record<string, unknown>): boolean {
  if (IN_NAME.test(name)) return true;
  const lower = name.toLowerCase();
  return ['file', 'external'].some((kind) => {
    const { url } = memberOf(file, kind);
    if (typeof url !== 'string' || url === '') return false;
    // The host as it is written too: the parser writes `bücher.example` as `xn--…`.
    const written = WRITTEN_HOST.exec(url)?.[1] ?? '';
    const hosts = [parseUrl(url)?.host ?? '', written.toLowerCase()];
    // The bare host is found in a name with `www.` and in one without.
    return name === url || hosts.map(bare).some((host) => host !== '' && lower.includes(host));
  });
}

/** The names of the files, never an address; a name that is one is left out and counted. */
function filesValue(raw: unknown): { value: Value; left: number } {
  if (!Array.isArray(raw)) return { value: NOT_READ, left: 0 };
  let left = 0;
  const names: string[] = [];
  let chars = 0;
  for (const file of raw) {
    const name = isObject(file) && typeof file.name === 'string' ? cleanText(file.name) : '';
    if (!isObject(file) || name === '' || isAddress(name, file)) {
      left += 1;
      continue;
    }
    names.push(unbarred(name));
    chars += name.length + 1;
    if (chars > SOURCE_LIMITS.cellChars + 1) break;
  }
  if (names.length === 0) return { value: left > 0 ? NOT_READ : null, left: 0 };
  return { value: { shape: 'text', cell: names.join('|'), list: true }, left };
}

function uniqueIdValue(raw: unknown): Value {
  if (!isObject(raw)) return NOT_READ;
  const { number, prefix = null } = raw;
  if (number === null) return null;
  if (!Number.isSafeInteger(number)) return NOT_READ;
  if (prefix !== null && typeof prefix !== 'string') return NOT_READ;
  const head = prefix === null ? '' : cleanText(prefix);
  return { shape: 'text', cell: head === '' ? String(number) : `${head}-${String(number)}` };
}

/** What a value gave besides its cell: values left out of a list, which the caller counts. */
interface Extra {
  left: number;
}

/**
 * A value `{ type, <type>: … }` by its own type. `inner`: it is an entry of a rollup, which holds no
 * rollup of its own.
 */
function readValue(
  property: Record<string, unknown>,
  options: Options,
  extra: Extra,
  inner = false,
): Value {
  const { type } = property;
  if (typeof type !== 'string') return NOT_READ;
  const raw = own(property, type);
  if (raw === null || (Array.isArray(raw) && raw.length === 0)) return null;
  if (raw === undefined) return NOT_READ;
  switch (type) {
    case 'title':
    case 'rich_text':
      return listValue(raw, 'text', '', plainTextOf);
    case 'number':
      return typeof raw === 'number' && Number.isFinite(raw)
        ? { shape: 'number', cell: cellOf(raw) as string }
        : NOT_READ;
    case 'select':
    case 'status': {
      const cell = chosen(raw, options);
      return cell === null ? NOT_READ : { shape: 'choice', cell };
    }
    case 'multi_select':
      return listValue(raw, 'multi', '|', (one) => chosen(one, options));
    case 'date':
      return dateValue(raw);
    case 'people':
      return Array.isArray(raw) ? peopleValue(raw) : NOT_READ;
    case 'created_by':
    case 'last_edited_by':
      return peopleValue([raw]);
    case 'relation':
      return listValue(raw, 'reference', '|', (one) => (isObject(one) ? idPart(one.id) : null));
    case 'checkbox':
      return typeof raw === 'boolean' ? { shape: 'boolean', cell: String(raw) } : NOT_READ;
    case 'url':
      return textValue(raw, 'url');
    case 'email':
      return textValue(raw, 'email');
    case 'phone_number':
      return textValue(raw, 'phone');
    case 'files': {
      const files = filesValue(raw);
      extra.left += files.left;
      return files.value;
    }
    case 'created_time':
    case 'last_edited_time': {
      const time = timeOf(raw);
      return time === null ? NO_DATE : { shape: 'date', cell: time, start: time, end: null };
    }
    case 'unique_id':
      return uniqueIdValue(raw);
    case 'place': {
      if (!isObject(raw)) return NOT_READ;
      for (const text of [raw.address, raw.name]) {
        if (typeof text === 'string' && cleanText(text) !== '') return textValue(text);
      }
      // A place of coordinates only has nothing to show, and is still a value.
      return NOT_READ;
    }
    case 'verification':
      return isObject(raw) ? textValue(raw.state) : NOT_READ;
    case 'formula':
      return isObject(raw) ? formulaValue(raw) : NOT_READ;
    case 'rollup':
      return isObject(raw) && !inner ? rollupValue(raw, extra) : NOT_READ;
    default:
      return NOT_READ;
  }
}

/** The types of a result that `formulaValue` reads. */
const COMPUTED: ReadonlySet<string> = new Set(['string', 'number', 'boolean', 'date']);

function formulaValue(formula: Record<string, unknown>): Value {
  const { type } = formula;
  if (typeof type !== 'string') return NOT_READ;
  const raw = own(formula, type);
  // Of a type that is not known, or `unsupported`, a `null` says nothing about the value.
  if (raw === null) return COMPUTED.has(type) ? null : NOT_READ;
  switch (type) {
    case 'string':
      return textValue(raw);
    case 'number':
      return typeof raw === 'number' && Number.isFinite(raw)
        ? { shape: 'number', cell: cellOf(raw) as string }
        : NOT_READ;
    case 'boolean':
      return typeof raw === 'boolean' ? { shape: 'boolean', cell: String(raw) } : NOT_READ;
    case 'date':
      return raw === undefined ? NOT_READ : dateValue(raw);
    default:
      return NOT_READ;
  }
}

function rollupValue(rollup: Record<string, unknown>, extra: Extra): Value {
  const { type } = rollup;
  if (type === 'number' || type === 'date') return formulaValue(rollup);
  const { array } = rollup;
  if (type !== 'array' || !Array.isArray(array)) return NOT_READ;
  const parts: string[] = [];
  let chars = 0;
  let groups = 0;
  for (const entry of array) {
    const value = isObject(entry) ? readValue(entry, undefined, extra, true) : NOT_READ;
    if (value === null) continue;
    if (isFailed(value)) return value;
    if (value.badEnd) return NO_DATE;
    groups += value.groups ?? 0;
    const part = value.list ? value.cell : unbarred(value.cell);
    parts.push(part);
    chars += part.length + 1;
    if (chars > SOURCE_LIMITS.cellChars + 1) break;
  }
  if (parts.length === 0) return null;
  return { shape: 'text', cell: parts.join('|'), list: true, groups };
}

const ANY: readonly Type[] = ['text', 'longText', 'other'];
/** Which fields take a value of a shape, besides those that take any. */
const FITS: Record<Shape, readonly Type[]> = {
  text: ['url', 'email', 'phone'],
  url: ['url', 'email', 'phone'],
  email: ['url', 'email', 'phone'],
  phone: ['url', 'email', 'phone'],
  number: ['number', 'money'],
  boolean: ['boolean'],
  date: ['date', 'dateTime'],
  choice: ['choice', 'multiChoice'],
  multi: ['multiChoice'],
  user: ['user'],
  reference: ['reference'],
};
/** The fields that hold one address or number to write to, never a list. */
const SINGLE: ReadonlySet<Type> = new Set<Type>(['url', 'email', 'phone']);
const fits = ({ shape, list }: Read, type: Type): boolean =>
  ANY.includes(type) || (FITS[shape].includes(type) && !(list === true && SINGLE.has(type)));

// ---------- gaps ----------

export interface Gap {
  /** The id of the property. */
  property: string;
  column: string;
  /** The vendor says, or it is certain, that there are more; else there may be. */
  sure: boolean;
  /** The entries the row held; of a rollup those of its entries' lists, any other entry as one. */
  shown: number;
  /** The vendor's type of the value, the field and the place of the cell, for `fill`. */
  kind: 'title' | 'rich_text' | 'people' | 'relation' | 'rollup';
  field: SourceField;
  at: number;
}

const listed = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** A mention of a page or a person: the vendor cuts a text at these, not at dates or links. */
const isCountedMention = (piece: unknown): boolean => {
  if (!isObject(piece) || piece.type !== 'mention') return false;
  const { type } = memberOf(piece, 'mention');
  return type === 'page' || type === 'user';
};

/**
 * Whether a value holds as many options or files as one answer can: there may be more, and no call
 * gives the rest, so it is said and is no gap.
 */
function atMost(property: Record<string, unknown>): boolean {
  const { type } = property;
  if (type === 'multi_select' || type === 'files') {
    return listed(own(property, type)).length >= LIST_MOST;
  }
  if (type !== 'rollup') return false;
  const rollup = memberOf(property, 'rollup');
  if (rollup.type !== 'array') return false;
  return listed(rollup.array).some(
    (entry) => isObject(entry) && entry.type !== 'rollup' && atMost(entry),
  );
}

/** The values of an entry, or of an item, of a rollup: one, or those of its list. */
function membersOf(entry: unknown): number {
  if (!isObject(entry) || typeof entry.type !== 'string') return 1;
  const value = own(entry, entry.type);
  return Array.isArray(value) ? value.length : 1;
}

/** Whether a value that was read may be cut, and how surely. */
function cutOf(property: Record<string, unknown>): Pick<Gap, 'kind' | 'sure' | 'shown'> | null {
  const { type } = property;
  switch (type) {
    case 'title':
    case 'rich_text': {
      const pieces = listed(own(property, type));
      const maybe = pieces.length >= LIST_MOST || pieces.filter(isCountedMention).length >= ROW_CUT;
      return maybe ? { kind: type, sure: false, shown: pieces.length } : null;
    }
    case 'people': {
      const shown = listed(property.people).length;
      return shown >= ROW_CUT ? { kind: type, sure: false, shown } : null;
    }
    case 'relation': {
      const links = listed(property.relation).length;
      if (property.has_more === true) return { kind: type, sure: true, shown: links };
      if (property.has_more === false || links < ROW_CUT) return null;
      return { kind: type, sure: links > ROW_CUT, shown: links };
    }
    case 'rollup': {
      const rollup = memberOf(property, 'rollup');
      if (rollup.type !== 'array') return null;
      const entries = listed(rollup.array);
      // The list of an entry can be cut as one that stands in the row itself.
      const cuts = entries.map((entry) =>
        isObject(entry) && entry.type !== 'rollup' ? cutOf(entry) : null,
      );
      const shown = entries.reduce<number>((sum, entry) => sum + membersOf(entry), 0);
      if (cuts.some((cut) => cut?.sure)) return { kind: type, sure: true, shown };
      const maybe =
        entries.length === ROW_CUT ||
        entries.length >= LIST_MOST ||
        cuts.some((cut) => cut !== null);
      return maybe ? { kind: type, sure: false, shown } : null;
    }
    default:
      return null;
  }
}

const cutCode = (sure: boolean): string => (sure ? 'values_cut' : 'may_be_cut');

// ---------- rows ----------

export interface NotionRow {
  kind: 'row';
  /** A UUID in its one form, as in the cell of a link to the row; any other as it came. */
  id: string;
  created: string;
  changedAt: string;
  cells: Cell[];
  gaps: Gap[];
  /** The ids of the properties asked for that no part holds. */
  missing: string[];
  /** Of this row, one per code and column; `sumNotices` adds up those of many rows. */
  notices: SourceNotice[];
}

export type NotionResult =
  | NotionRow
  | { kind: 'deleted'; id: string; created: string }
  | { kind: 'other'; created: string };

/** The notices of many rows as one per code and column, in the order they first came. */
export function sumNotices(notices: readonly SourceNotice[]): SourceNotice[] {
  const sums = new Map<string, SourceNotice>();
  for (const notice of notices) {
    const key = JSON.stringify([notice.code, notice.object ?? null, notice.column ?? null]);
    const sum = sums.get(key);
    if (sum === undefined) sums.set(key, { ...notice });
    else sum.count += notice.count;
  }
  return [...sums.values()];
}

/** A field that takes a value of a property: the value itself, the end of a date or the currency. */
interface Slot {
  at: number;
  field: SourceField;
  role: 'value' | 'end' | 'currency';
  code: string;
}

const END = ':end';
const CURRENCY = ':currency.';

function slotsOf(fields: readonly SourceField[]): Map<string, Slot[]> {
  const slots = new Map<string, Slot[]>();
  for (const [at, field] of fields.entries()) {
    if (isOwn(field.key)) continue;
    const id = idOfKey(field.key);
    const rest = field.key.slice(id.length);
    const role = rest === END ? 'end' : rest.startsWith(CURRENCY) ? 'currency' : 'value';
    const slot: Slot = { at, field, role, code: rest.slice(CURRENCY.length) };
    const of = slots.get(id);
    if (of === undefined) slots.set(id, [slot]);
    else of.push(slot);
  }
  return slots;
}

/** The properties of all parts by id; only those in `wanted` are looked at further. */
function indexOf(
  parts: readonly Record<string, unknown>[],
  wanted: ReadonlyMap<string, unknown>,
): Map<string, Record<string, unknown>> {
  const index = new Map<string, Record<string, unknown>>();
  for (const part of parts) {
    const { properties } = part;
    if (!isObject(properties)) return odd('a page without properties');
    const here = new Set<string>();
    for (const name of Object.keys(properties)) {
      const property = properties[name];
      if (!isObject(property)) continue;
      const { id } = property;
      if (typeof id !== 'string' || !wanted.has(id)) continue;
      if (here.has(id)) return odd('one property twice');
      here.add(id);
      if (!index.has(id)) index.set(id, property);
    }
  }
  return index;
}

/** The cells of our own columns. */
function ownCell(
  field: SourceField,
  page: Record<string, unknown>,
  row: { id: string; created: string; changedAt: string },
): Cell | Failed {
  switch (field.key) {
    case 'page:id':
      return cellOf(row.id);
    case 'page:created_time':
      return row.created;
    case 'page:last_edited_time':
      return row.changedAt;
    case 'page:is_archived': {
      const archived = page.is_archived;
      if (archived === null) return null;
      return typeof archived === 'boolean' ? String(archived) : NOT_READ;
    }
    case 'page:url': {
      const { url } = page;
      if (url === null) return null;
      return typeof url === 'string' ? cellOf(url) : NOT_READ;
    }
    default:
      return NOT_READ;
  }
}

/**
 * One page, given as each group of columns gave it (usually one), as a row of `fields`. The groups
 * agree in id and times: the source has seen to that.
 */
export function rowOf(parts: readonly unknown[], fields: readonly SourceField[]): NotionResult {
  if (parts.length === 0 || !parts.every(isObject)) return odd('a result that is no object');
  const pages = parts as readonly Record<string, unknown>[];
  const page = pages[0] as Record<string, unknown>;
  const created = timeOf(page.created_time);
  if (created === null) return odd('a result without a time of creation');
  if (page.object !== 'page') return { kind: 'other', created };
  const { id: given } = page;
  if (typeof given !== 'string' || cleanText(given) === '') return odd('a page without an id');
  const id = uuidOf(given) ?? given;
  if (!isObject(page.properties)) return odd('a page without properties');
  const changedAt = timeOf(page.last_edited_time);
  if (changedAt === null) return odd('a page without a time of change');
  if (pages.some((part) => part.in_trash === true)) return { kind: 'deleted', id, created };

  const wanted = slotsOf(fields);
  const index = indexOf(pages, wanted);
  const cells: Cell[] = fields.map(() => null);
  const gaps: Gap[] = [];
  const missing: string[] = [];
  const notices: SourceNotice[] = [];
  const count = (code: string, field: SourceField, n = 1) => {
    if (n > 0) notices.push({ code, column: field.column, count: n });
  };

  for (const [at, field] of fields.entries()) {
    if (!isOwn(field.key)) continue;
    const cell = ownCell(field, page, { id, created, changedAt });
    if (cell !== null && typeof cell === 'object') count(cell.failed, field);
    else cells[at] = cell;
  }

  for (const [propertyId, slots] of wanted) {
    const property = index.get(propertyId);
    if (property === undefined) {
      missing.push(propertyId);
      continue;
    }
    const main = slots.find((slot) => slot.role === 'value');
    if (main === undefined) continue;
    const { field } = main;
    const countCut = () => {
      const cut = cutOf(property);
      if (cut !== null) {
        gaps.push({
          property: propertyId,
          column: field.column,
          ...cut,
          field,
          at: main.at,
        });
        count(cutCode(cut.sure), field);
      }
      // An unsure gap says `may_be_cut` already.
      if (atMost(property) && cut?.sure !== false) count('may_be_cut', field);
    };
    const extra: Extra = { left: 0 };
    const value = readValue(property, field.options, extra);
    if (value === null) {
      // Nothing among the first values, and there may be more: that is not "no value".
      countCut();
      continue;
    }
    if (isFailed(value)) {
      count(value.failed, field);
      const end = slots.find((slot) => slot.role === 'end');
      if (value.badEnd && end !== undefined) count(value.failed, end.field);
      continue;
    }
    if (!fits(value, field.type)) {
      count('value_not_read', field);
      continue;
    }
    const asDate = field.type === 'date' || field.type === 'dateTime';
    for (const slot of slots) {
      if (slot.role === 'value') {
        cells[slot.at] = asDate ? (value.start as string) : value.cell;
      } else if (slot.role === 'currency') {
        if (value.shape === 'number') cells[slot.at] = slot.code;
      } else if (value.shape === 'date') {
        cells[slot.at] = value.end ?? null;
        if (value.badEnd) count('date_not_read', slot.field);
      }
    }
    // A plain date column read as text shows its end in the column beside it, or not at all.
    if (!asDate && value.badEnd) count('date_not_read', field);
    // A column without a second one for the end (it was changed meanwhile) cannot show one.
    if (asDate && (value.end || value.badEnd) && !slots.some((slot) => slot.role === 'end')) {
      count('value_not_read', field);
    }
    count('value_not_read', field, extra.left);
    count('person_is_group', field, value.groups ?? 0);
    countCut();
  }
  return { kind: 'row', id, created, changedAt, cells, gaps, missing, notices };
}

/** The types whose items on the property endpoint hold one value where a row holds a list. */
const LISTS: ReadonlySet<string> = new Set(['title', 'rich_text', 'people', 'relation']);

/** The items of the property endpoint as the value a row holds; `null`: they cannot be used. */
function itemsValue(kind: Gap['kind'], items: readonly unknown[]): Record<string, unknown> | null {
  const values: unknown[] = [];
  for (const item of items) {
    if (!isObject(item) || typeof item.type !== 'string') return null;
    const { type } = item;
    const value = own(item, type);
    if (value === undefined) return null;
    // An item holds one link, person or piece; a list in its place is not of the vendor's shape.
    if (LISTS.has(type) && Array.isArray(value)) return null;
    if (kind !== 'rollup') {
      if (type !== kind || value === null) return null;
      values.push(value);
      continue;
    }
    // The vendor flattens a rollup: no page says that the pieces of one text stay together.
    if (type === 'title' || type === 'rich_text') return null;
    const wrapped = LISTS.has(type) && value !== null ? [value] : value;
    values.push({ type, [type]: wrapped });
  }
  const value = kind === 'rollup' ? { type: 'array', array: values } : values;
  return { type: kind, [kind]: value };
}

/**
 * The row with the cell of a gap replaced by all its items, and without that gap and its notice.
 * When the items are not all (`whole`), are fewer than the row held (or, where it is sure that there
 * are more, not more), or cannot be read, the row stays as it is.
 */
export function fill(
  row: NotionRow,
  gap: Gap,
  items: readonly unknown[],
  whole: boolean,
): NotionRow {
  if (!whole || items.length === 0 || !row.gaps.includes(gap)) return row;
  const given =
    gap.kind === 'rollup'
      ? items.reduce<number>((sum, item) => sum + membersOf(item), 0)
      : items.length;
  if (given < gap.shown + Number(gap.sure)) return row;
  const property = itemsValue(gap.kind, items);
  if (property === null) return row;
  const extra: Extra = { left: 0 };
  const value = readValue(property, gap.field.options, extra);
  if (value !== null && (isFailed(value) || !fits(value, gap.field.type))) return row;
  const cells = [...row.cells];
  // All items are there and none holds a value: now the cell is known to be empty.
  cells[gap.at] = value?.cell ?? null;
  // What the first 25 left out is counted again over all of them.
  const replaced = [cutCode(gap.sure), 'may_be_cut', 'person_is_group', 'value_not_read'];
  const notices = row.notices.filter(
    (notice) => notice.column !== gap.column || !replaced.includes(notice.code),
  );
  if (extra.left > 0) {
    notices.push({ code: 'value_not_read', column: gap.column, count: extra.left });
  }
  if (value?.groups) {
    notices.push({ code: 'person_is_group', column: gap.column, count: value.groups });
  }
  // All items of a rollup can still hold a list of options or files that is full.
  if (atMost(property)) notices.push({ code: 'may_be_cut', column: gap.column, count: 1 });
  return {
    ...row,
    cells,
    gaps: row.gaps.filter((other) => other !== gap),
    notices,
  };
}
