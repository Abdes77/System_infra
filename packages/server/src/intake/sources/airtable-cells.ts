// The columns and cells of the source `airtable` (Q40.267, Q40.268; docs/design/part-40-sources.md
// section 4). Pure: no call, no clock, no module state, and nothing throws whatever it is given.
// Members are read with `Object.hasOwn`, since a field may be named `__proto__`.
//
// The forms of the types and their options are those of
// https://airtable.com/developers/web/api/field-model.md, read on 25 December 2026.
//
// Two facts decide how a row is read. `airtableRow` gets the saved fields only: our `type`, the
// suffix of the key and the options, never Airtable's own type. So the form of a value decides
// beside the saved type: an object with `state` is AI text, one with `text` and no `state` a
// barcode, one with `id` and `filename` an attachment. The first two are not looked for in a column
// that holds objects of its own (people, links, unknown types). An object with `error` or
// `specialValue` and no `state` is a computed value that failed. Those two forms are not documented
// by Airtable: pyairtable 3.5.1 expects them for computed fields.

import type { Cell } from '@erp/intake';
import { cellOf, choiceCell, cleanText, isoTime } from './cells.ts';
import { SOURCE_LIMITS, type SourceField, type SourceNotice } from './define.ts';

type Type = SourceField['type'];
type Options = NonNullable<SourceField['options']>;

/** Items of one answer to `fields`. */
const MOST_ITEMS = SOURCE_LIMITS.pageRows;
/** Notices of one answer; the runner takes no longer list. */
const MOST_NOTICES = SOURCE_LIMITS.pageRows;
/** A name leaves room for the suffix of an extra column and of a repeated name. */
const NAME_CHARS = SOURCE_LIMITS.cellChars - 32;
const ID_CHARS = SOURCE_LIMITS.objectKeyChars;
/** A formula of a lookup of a formula: followed this far, then read as text. */
const RESULT_DEPTH = 5;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const own = (value: unknown, key: string): unknown =>
  isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const textOf = (value: unknown): string => (typeof value === 'string' ? cleanText(value) : '');

const nameOf = (value: unknown): string =>
  typeof value === 'string' ? cleanText(value.slice(0, NAME_CHARS)) : '';

/** Notices by code and column; one without a column counts all fields that have no name. */
function counter() {
  const list: SourceNotice[] = [];
  // Two maps, no text made of both: a name may have 100,000 characters, and there is one call for
  // every cell with something to say.
  const counts = new Map<string, Map<string | undefined, SourceNotice>>();
  return {
    add(code: string, column: string | undefined, count = 1): void {
      let byColumn = counts.get(code);
      if (byColumn === undefined) {
        byColumn = new Map();
        counts.set(code, byColumn);
      }
      const notice = byColumn.get(column);
      if (notice !== undefined) {
        notice.count += count;
        return;
      }
      const added = { code, ...(column !== undefined && { column }), count };
      byColumn.set(column, added);
      list.push(added);
    },
    list: (): SourceNotice[] => [...list],
  };
}

/** Past what the runner takes, the columns are given up and the codes keep their counts. */
function within(notices: SourceNotice[], most: number): SourceNotice[] {
  if (notices.length <= most) return notices;
  const rest = counter();
  const kept = notices.slice(0, most - 20);
  for (const notice of notices.slice(kept.length)) rest.add(notice.code, undefined, notice.count);
  return [...kept, ...rest.list()];
}

/** The notices of several records as one list: added up by code and column, no longer than one may be. */
export function sumNotices(notices: readonly SourceNotice[]): SourceNotice[] {
  const sum = counter();
  for (const { code, column, count } of notices) sum.add(code, column, count);
  return within(sum.list(), MOST_NOTICES);
}

// ---------- the columns ----------

const PLAIN_TYPES: ReadonlyMap<string, Type> = new Map<string, Type>([
  ['singleLineText', 'text'],
  ['multilineText', 'longText'],
  ['richText', 'longText'],
  ['email', 'email'],
  ['url', 'url'],
  ['phoneNumber', 'phone'],
  ['number', 'number'],
  ['percent', 'number'],
  ['rating', 'number'],
  ['duration', 'number'],
  ['count', 'number'],
  ['autoNumber', 'number'],
  ['currency', 'money'],
  ['checkbox', 'boolean'],
  ['date', 'date'],
  ['dateTime', 'dateTime'],
  ['createdTime', 'dateTime'],
  ['lastModifiedTime', 'dateTime'],
  ['singleSelect', 'choice'],
  ['externalSyncSource', 'choice'],
  ['multipleSelects', 'multiChoice'],
  ['singleCollaborator', 'user'],
  ['createdBy', 'user'],
  ['lastModifiedBy', 'user'],
  ['multipleCollaborators', 'user'],
  ['multipleRecordLinks', 'reference'],
  ['multipleAttachments', 'other'],
  ['barcode', 'text'],
  ['aiText', 'longText'],
]);

const NO_COLUMN: ReadonlySet<string> = new Set(['button', 'manualSort']);

interface Kind {
  type: Type;
  /** Airtable's type of the value: the field's own, or that of its result. */
  raw: string;
  /** The options that go with `raw`. */
  options: unknown;
  unknown?: true;
}

const asText = (): Kind => ({ type: 'text', raw: 'singleLineText', options: undefined });

/** What a field, or the `result` of a computed one, holds. */
function kindOf(field: unknown, depth: number): Kind {
  const raw = textOf(own(field, 'type'));
  const options = own(field, 'options');
  if (raw === 'formula' || raw === 'rollup' || raw === 'multipleLookupValues') {
    const result = own(options, 'result');
    if (depth >= RESULT_DEPTH || textOf(own(result, 'type')) === '') return asText();
    const inner = kindOf(result, depth + 1);
    if (raw !== 'multipleLookupValues') return inner;
    if (inner.type === 'choice' || inner.type === 'multiChoice') {
      return { ...inner, type: 'multiChoice' };
    }
    if (inner.type === 'reference' || inner.type === 'user') return inner;
    return { ...inner, type: 'text' };
  }
  const type = PLAIN_TYPES.get(raw);
  if (type !== undefined) return { type, raw, options };
  // A result that is a button holds no value of its own type.
  if (depth > 0 && NO_COLUMN.has(raw)) return asText();
  return { type: 'other', raw, options, unknown: true };
}

const CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));
/** Signs of one currency only; `$`, `kr` and `¥` are those of several. */
const SIGNS: ReadonlyMap<string, string> = new Map([
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['zł', 'PLN'],
  ['₹', 'INR'],
  ['₺', 'TRY'],
  ['₴', 'UAH'],
  ['₪', 'ILS'],
  ['₩', 'KRW'],
]);

function currencyOf(symbol: unknown): { value: string; label: string } | null {
  const label = textOf(symbol).trim();
  const value = CURRENCIES.has(label) ? label : SIGNS.get(label);
  return value === undefined ? null : { value, label };
}

function choicesOf(options: unknown): Options {
  const choices: Options = [];
  for (const choice of listOf(own(options, 'choices'))) {
    const name = nameOf(own(choice, 'name'));
    if (name !== '') choices.push({ value: name, label: name.replaceAll('|', '/') });
  }
  return choices;
}

function column(
  key: string,
  name: string,
  type: Type,
  custom: boolean,
  more?: Pick<SourceField, 'options' | 'refersTo'>,
): SourceField {
  return { key, column: name, label: name, custom, type, ...more };
}

/** The fields of one table of `import_tables`, `tables` being all tables of its base. */
export function airtableFields(
  base: string,
  table: unknown,
  tables: unknown,
): { fields: SourceField[]; notices: SourceNotice[] } {
  const known = new Set(listOf(tables).map((one) => textOf(own(one, 'id'))));
  known.delete('');
  const mine: SourceField[] = [];
  const extra: SourceField[] = [];
  const notices = counter();

  for (const field of listOf(own(table, 'fields'))) {
    const id = textOf(own(field, 'id'));
    const name = nameOf(own(field, 'name'));
    const about = name === '' ? undefined : name;
    const raw = textOf(own(field, 'type'));
    // A notice names a column of the answer, so a field that gets none is only counted.
    // A `:` would make the key read as that of an extra column.
    const broken =
      id === '' ||
      id.length > ID_CHARS ||
      id.includes(':') ||
      own(field, 'isValid') === false ||
      own(own(field, 'options'), 'isValid') === false;
    if (broken) {
      notices.add('field_broken', undefined);
      continue;
    }
    if (NO_COLUMN.has(raw)) {
      notices.add('field_left_out', undefined);
      continue;
    }
    const kind = kindOf(field, 0);
    if (kind.unknown) notices.add('field_unknown', about);
    if (kind.raw === 'percent') notices.add('percent_as_fraction', about);
    if (kind.raw === 'duration') notices.add('duration_in_seconds', about);

    let more: Pick<SourceField, 'options' | 'refersTo'> | undefined;
    if (kind.type === 'choice' || kind.type === 'multiChoice') {
      const options = choicesOf(kind.options);
      if (options.length > 0) more = { options };
    } else if (kind.type === 'reference') {
      const linked = textOf(own(kind.options, 'linkedTableId'));
      const refersTo = `${textOf(base)}:${linked}`;
      if (known.has(linked) && refersTo.length <= SOURCE_LIMITS.objectKeyChars) {
        more = { refersTo };
      }
    }
    mine.push(column(id, name, kind.type, true, more));

    if (kind.type === 'money') {
      const currency = currencyOf(own(kind.options, 'symbol'));
      if (currency === null) notices.add('currency_not_read', about);
      extra.push(
        column(
          `${id}:currency`,
          `${name}_currency`,
          'currency',
          true,
          currency === null ? undefined : { options: [currency] },
        ),
      );
    } else if (kind.type === 'user') {
      extra.push(column(`${id}:name`, `${name}_name`, 'text', true));
      extra.push(column(`${id}:email`, `${name}_email`, 'email', true));
    }
  }

  // What is made here comes last: `joinFields` keeps the first ones, and the customer's own go first.
  const all = [
    column('id', 'id', 'text', false),
    ...mine,
    column('createdTime', 'createdTime', 'dateTime', false),
    ...extra,
  ];
  const fields = all.slice(0, MOST_ITEMS);
  const list = within(notices.list(), MOST_NOTICES - 1);
  if (all.length > fields.length) {
    list.push({ code: 'too_many_fields', count: all.length - fields.length });
  }
  return { fields, notices: list };
}

// ---------- the cells ----------

/** The values of a list, those of lists inside it too, without recursion: any depth. */
function flat(list: readonly unknown[]): unknown[] {
  const values: unknown[] = [];
  const seen = new Set<unknown>();
  const stack: unknown[] = [list];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!Array.isArray(next)) values.push(next);
    else if (!seen.has(next)) {
      seen.add(next);
      for (let i = next.length - 1; i >= 0; i -= 1) stack.push(next[i]);
    }
  }
  return values;
}

type Note = (code: 'error_cells' | 'ai_not_ready' | 'odd_cells') => void;

const SILENT: Note = () => {};

interface Opened {
  value: unknown;
  /** The value had one of the object forms. */
  formed: boolean;
}

/**
 * Columns that hold objects of their own: a member `state` or `text` of one is the vendor's, as in
 * a type that is new, and makes no AI text or barcode of it.
 */
const OWN_OBJECTS: ReadonlySet<unknown> = new Set(['other', 'user', 'reference']);

/** The value behind the form it came in; nothing for one that is not there. */
function open(item: unknown, type: unknown, note: Note): Opened {
  const formed = (value: unknown): Opened => ({ value, formed: true });
  if (!isObject(item)) return { value: item, formed: false };
  const texts = !OWN_OBJECTS.has(type);
  if (texts && Object.hasOwn(item, 'state')) {
    if (item.state === 'generated') return formed(own(item, 'value'));
    if (item.state !== 'empty') note('ai_not_ready');
    return formed(null);
  }
  const failed = Object.hasOwn(item, 'error') || Object.hasOwn(item, 'specialValue');
  if (failed && !Object.hasOwn(item, 'state')) {
    note('error_cells');
    return formed(null);
  }
  if (typeof own(item, 'id') === 'string' && typeof own(item, 'filename') === 'string') {
    return formed(item.filename);
  }
  if (texts && Object.hasOwn(item, 'text')) return formed(item.text);
  return { value: item, formed: false };
}

const isNothing = (value: unknown): boolean =>
  value === null || value === undefined || value === '';

/** One value by the saved type. In a list, a text column holds what a lookup found: any kind. */
function partOf(value: unknown, field: unknown, inList: boolean, note: Note): Cell {
  if (isNothing(value)) return null;
  const odd = (cell: Cell): Cell => {
    note('odd_cells');
    return cell;
  };
  switch (own(field, 'type')) {
    case 'number':
    case 'money':
      return typeof value === 'number' && Number.isFinite(value) ? cellOf(value) : odd(null);
    case 'boolean':
      // Airtable leaves `false` out, so a given one is as empty as a missing one.
      return typeof value === 'boolean' ? (value ? 'true' : null) : odd(null);
    case 'date':
    case 'dateTime': {
      const time = isoTime(value);
      return time ?? odd(null);
    }
    case 'choice':
    case 'multiChoice': {
      const options = own(field, 'options') as Options | undefined;
      if (typeof value === 'string') return choiceCell(value, options);
      return odd(cellOf(value));
    }
    case 'reference': {
      if (typeof value === 'string') return cellOf(value);
      const id = own(value, 'id');
      return typeof id === 'string' ? cellOf(id) : odd(cellOf(value));
    }
    case 'other': {
      const cell = cellOf(value);
      return cell === null ? odd(null) : cell;
    }
    default: {
      if (typeof value === 'string') return cellOf(value);
      const cell = cellOf(value);
      return inList && cell !== null ? cell : odd(cell);
    }
  }
}

const LISTS: ReadonlySet<unknown> = new Set(['choice', 'multiChoice', 'reference']);

/** The cell of a field that is not one of people. */
function valueCell(raw: unknown, field: unknown, note: Note): Cell {
  if (isNothing(raw)) return null;
  const many = Array.isArray(raw);
  const items = many ? flat(raw) : [raw];
  if (items.length === 0) return null;
  const opened = items.map((item) => open(item, own(field, 'type'), note));
  // A type we do not know stays as it came, as JSON text.
  if (many && own(field, 'type') === 'other' && !opened.some((one) => one.formed)) {
    return partOf(raw, field, true, note);
  }
  const parts: string[] = [];
  for (const { value } of opened) {
    const part = partOf(value, field, many, note);
    if (part === null) continue;
    // A `|` inside one of several values would split it.
    parts.push(many || LISTS.has(own(field, 'type')) ? part.replaceAll('|', '/') : part);
  }
  return parts.length === 0 ? null : parts.join('|');
}

/** One member of each person of a people field, in their places; all unknown is an empty cell. */
function peopleCell(raw: unknown, member: 'id' | 'name' | 'email', note: Note): Cell {
  if (isNothing(raw)) return null;
  const parts: string[] = [];
  for (const item of Array.isArray(raw) ? flat(raw) : [raw]) {
    const { value } = open(item, 'user', note);
    if (isNothing(value)) continue;
    const person = ['id', 'name', 'email'].some((key) => typeof own(value, key) === 'string');
    let part: Cell;
    if (person) part = textOf(own(value, member));
    else {
      note('odd_cells');
      part = member === 'id' ? cellOf(value) : null;
    }
    parts.push((part ?? '').replaceAll('|', '/'));
  }
  return parts.every((part) => part === '') ? null : parts.join('|');
}

const EXTRA = /^([^:]*):(currency|name|email)$/;

/**
 * One record of `import_page` as cells in the order of the saved fields; `null` for a record
 * without a text id or without an object `fields`.
 */
export function airtableRow(
  record: unknown,
  fields: readonly SourceField[],
): { id: string; cells: Cell[]; notices: SourceNotice[] } | null {
  const id = textOf(own(record, 'id'));
  const values = own(record, 'fields');
  if (id === '' || !isObject(values)) return null;
  const notices = counter();

  const cells = Array.from(listOf(fields), (field): Cell => {
    const key = own(field, 'key');
    if (typeof key !== 'string') return null;
    const custom = own(field, 'custom') === true;
    // A code counts once for a cell, whatever the values in it.
    const noted = new Set<string>();
    const note: Note = (code) => {
      if (noted.has(code)) return;
      noted.add(code);
      // Cleaned when the fields were made; cleaning a long one for every cell would take seconds.
      const label = own(field, 'label');
      const named = typeof label === 'string' && label !== '';
      const name = own(field, 'column');
      notices.add(code, named && typeof name === 'string' && name !== '' ? name : undefined);
    };

    if (!custom && key === 'id') return id;
    if (!custom && key === 'createdTime') {
      return valueCell(own(record, 'createdTime'), field, note);
    }
    // The notices of a field are counted at its own column, never at an extra one.
    const extra = EXTRA.exec(key);
    if (extra !== null) {
      const [, base = '', member] = extra;
      const raw = own(values, base);
      if (member === 'name' || member === 'email') return peopleCell(raw, member, SILENT);
      if (valueCell(raw, { type: 'money' }, SILENT) === null) return null;
      return cellOf(own(listOf(own(field, 'options'))[0], 'value'));
    }
    const raw = own(values, key);
    return own(field, 'type') === 'user'
      ? peopleCell(raw, 'id', note)
      : valueCell(raw, field, note);
  });

  return { id, cells, notices: notices.list() };
}

// ---------- the attachments ----------

/**
 * The attachments of a record in the given fields, in the order of the fields. `broken` counts what
 * cannot be given: an attachment without an id, and a value that is there and no list.
 */
export function attachmentsOf(
  record: unknown,
  fieldIds: readonly string[],
): { files: { id: string; name: string; size: number | null }[]; broken: number } {
  const values = own(record, 'fields');
  const files: { id: string; name: string; size: number | null }[] = [];
  let broken = 0;
  for (const fieldId of new Set(listOf(fieldIds))) {
    if (typeof fieldId !== 'string') continue;
    const value = own(values, fieldId);
    if (value === null || value === undefined) continue;
    if (!Array.isArray(value)) broken += 1;
    for (const item of flat(listOf(value))) {
      const id = textOf(own(item, 'id'));
      if (id === '') {
        broken += 1;
        continue;
      }
      const size = own(item, 'size');
      files.push({
        id,
        name: nameOf(own(item, 'filename')),
        size: Number.isSafeInteger(size) && (size as number) >= 0 ? (size as number) : null,
      });
    }
  }
  return { files, broken };
}
