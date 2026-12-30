// The pure part of the source `monday`: the vendor's columns as fields, its values as cells. No
// call, no cursor, no state between pages. What goes in is what the operations of
// connectors/types/monday.ts give out; what cannot be read empties its cell and is counted.
//
// Field keys. A column's field has the column's id as its key; our own fields are `item.<name>` and a
// second field of a column is `<id>.text` (link, email) or `<id>.until` (timeline, week): no column id
// has a point, so no column can hide one of ours.
//
// Links. A cell of `board_relation`, `dependency`, `parent_item` or an item's id holds the vendor's
// ids, several joined by `|`. An item's id is unique in the account, so a caller resolves one by
// looking it up over all objects that were read, not only the one `refersTo` names (a column with two
// or more target boards has none). A `refersTo` or an id that is no object, or row, of the list is a
// sub-item, or lies on an archived or hidden board.
//
// Status. The option's value is the label's `id` in the column's settings, which the row gives as
// `index` (and a rollup's leaf as `key`); the settings' own `index` is only the order. A label without
// a name is kept as an option with an empty label: its cell is empty.
//
// Known limits, none of which a notice shows: coordinates and the parts of an address, the name of a
// country, who voted and the sessions of tracked time are not kept; a telephone number that cannot be
// told apart as one of its country stays as the vendor wrote it; a row given twice on one page counts
// twice unless the caller drops the first before reading it.
import type { Json, JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js';
import { connectorText } from '../../connectors/text.ts';
import { cellOf, cleanText, isoTime, uniqueColumns } from './cells.ts';
import {
  type Outcome,
  type Paged,
  SOURCE_LIMITS,
  type SourceField,
  type SourceNotice,
} from './define.ts';

/** Every notice code of the source `monday`, of all its files (the table in TIMPVDS03a). */
export const NOTICE_CODES = [
  'boards_left_out',
  'calls_needed',
  'columns_calculated',
  'columns_held_elsewhere',
  'columns_with_files',
  'column_type_unknown',
  'links_to_several_boards',
  'number_unit',
  'settings_unreadable',
  'too_many_fields',
  'option_unknown',
  'cells_calculated',
  'cell_unreadable',
  'teams_left_out',
  'ids_cut',
  'rows_moved',
  'rows_not_compared',
  'board_too_long',
  'subitems_not_given',
  'subitems_not_compared',
  'subitems_without_parent',
] as const;
export type NoticeCode = (typeof NOTICE_CODES)[number];
export type MondayNotice = SourceNotice & { code: NoticeCode };

/** The key of the field that holds the item's id. */
export const ID_FIELD = 'item.id';
/** The key of the field that only subitems and every level of a multi-level board have. */
export const PARENT_FIELD = 'item.parent_item';

/** Columns, groups or labels of one answer: they are counted before one is looked at. */
const DESCRIBED = 20_000;
/** Characters of the settings of one column, as text. */
const SETTINGS_CHARS = 1_000_000;
/** Characters of the `value` of a date. */
const VALUE_CHARS = 10_000;
/** Characters of the cells of one page. */
const PAGE_CHARS = 64_000_000;

const BAD = { ok: false, code: 'bad_answer' } as const;

export const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** An id of the vendor. A number no double holds exactly is not one: two would become one. */
export function idText(value: Json | undefined): string | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }
  return typeof value === 'string' && value !== '' ? cleanText(value) || null : null;
}
/**
 * Whether two ids of the vendor that read as one are the same: with U+0000 in one of them they are
 * not, and as one id one of two rows would be gone.
 */
export const isSameId = (one: Json | undefined, other: Json | undefined): boolean =>
  String(one) === String(other);
const unsafeId = (value: Json | undefined): boolean =>
  typeof value === 'number' && !Number.isSafeInteger(value);

/** `|` parts the labels in a cell, so it is written `/` inside one. */
const labelText = (value: Json | undefined): string =>
  typeof value === 'string' ? cleanText(value).replaceAll('|', '/') : '';

/** The counts of notices, one for each code, object and column. */
export function sumNotices(notices: readonly MondayNotice[]): MondayNotice[] {
  const sums = new Map<string, MondayNotice>();
  for (const notice of notices) {
    const key = JSON.stringify([notice.code, notice.object, notice.column]);
    const known = sums.get(key);
    if (known === undefined) sums.set(key, { ...notice });
    else known.count += notice.count;
  }
  return [...sums.values()];
}

// ---------- the fields ----------

type Type = SourceField['type'];
type Options = NonNullable<SourceField['options']>;

/** The columns that are not asked for, by the reason. */
const LEFT_OUT: ReadonlyMap<string, NoticeCode> = new Map([
  ...['mirror', 'formula', 'progress', 'auto_number', 'button'].map(
    (type) => [type, 'columns_calculated'] as const,
  ),
  ...['last_updated', 'creation_log', 'item_id', 'subtasks'].map(
    (type) => [type, 'columns_held_elsewhere'] as const,
  ),
  ...['file', 'doc', 'direct_doc'].map((type) => [type, 'columns_with_files'] as const),
]);

const TYPES: ReadonlyMap<string, Type> = new Map<string, Type>([
  ['text', 'text'],
  ['long_text', 'longText'],
  ['numbers', 'number'],
  ['status', 'choice'],
  ['dropdown', 'multiChoice'],
  ['tags', 'multiChoice'],
  ['date', 'dateTime'],
  ['timeline', 'date'],
  ['week', 'date'],
  ['hour', 'text'],
  ['checkbox', 'boolean'],
  ['people', 'user'],
  ['team', 'text'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['link', 'url'],
  ['location', 'text'],
  ['country', 'text'],
  ['rating', 'number'],
  ['vote', 'number'],
  ['color_picker', 'text'],
  ['world_clock', 'text'],
  ['time_tracking', 'number'],
  ['board_relation', 'reference'],
  ['dependency', 'reference'],
]);

/** The second field of a column, by its type. */
const SECOND: ReadonlyMap<string, { suffix: 'text' | 'until'; type: Type }> = new Map([
  ['link', { suffix: 'text', type: 'text' }],
  ['email', { suffix: 'text', type: 'text' }],
  ['timeline', { suffix: 'until', type: 'date' }],
  ['week', { suffix: 'until', type: 'date' }],
]);

/** The settings of a column, in either form; `null`: they cannot be read. */
function settingsIn(raw: Json | undefined): JsonObject | null {
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw !== 'string') return isObject(raw) ? raw : null;
  if (raw.length > SETTINGS_CHARS) return null;
  try {
    const parsed: Json = JSON.parse(raw);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The boards a column points to, each once; `null`: they cannot be read. */
function boardIdsIn(boards: Json | undefined): string[] | null {
  if (!Array.isArray(boards) || boards.length > DESCRIBED) return null;
  const ids = boards.map(idText);
  return ids.includes(null) ? null : [...new Set(ids as string[])];
}

/**
 * The boards the subitems of a board stand on, from the settings of its column of subitems. `null`:
 * the settings do not say, which is never "none".
 */
export function childBoardsIn(settings: Json | undefined): string[] | null {
  return boardIdsIn(settingsIn(settings)?.boardIds);
}

/**
 * The options of a status or dropdown column: a list of labels with their ids, or in the older form
 * a map from id to label. `null`: they cannot be read.
 */
function labelsIn(labels: Json | undefined): Options | null {
  if (labels === undefined || labels === null) return [];
  if (typeof labels !== 'object') return null;
  const listed = Array.isArray(labels);
  const size = listed ? labels.length : Object.keys(labels).length;
  if (size > DESCRIBED) return null;
  const entries: Json[] = listed
    ? labels
    : Object.entries(labels).map(([id, label]) => ({ id, label }));
  const found: { value: string; label: string; order: number }[] = [];
  const seen = new Set<string>();
  for (const [at, entry] of entries.entries()) {
    if (!isObject(entry)) return null;
    const value = idText(entry.id);
    const label = entry.label ?? entry.name ?? '';
    if (value === null || typeof label !== 'string') return null;
    if (seen.has(value)) continue;
    seen.add(value);
    const order = typeof entry.index === 'number' ? entry.index : at;
    found.push({ value, label: labelText(label), order });
  }
  return found.sort((a, b) => a.order - b.order).map(({ value, label }) => ({ value, label }));
}

/** The groups of a board as options; `null`: too many to be a board's. */
function groupOptions(groups: readonly Json[]): Outcome<Options | null> {
  if (groups.length > DESCRIBED) return { ok: true, value: null };
  const options: Options = [];
  for (const group of groups) {
    const value = isObject(group) ? idText(group.id) : null;
    if (value === null) return BAD;
    options.push({ value, label: labelText((group as JsonObject).title) });
  }
  return { ok: true, value: options };
}

/** A notice about one field, before the field has its name. */
interface About {
  code: NoticeCode;
  at: number;
  count: number;
}

interface Made {
  field: Omit<SourceField, 'column'>;
  name: string;
}

/** What the settings add to a column's field. */
function settled(type: string, raw: Json | undefined) {
  const more: Pick<SourceField, 'options' | 'refersTo'> = {};
  const notices: Omit<About, 'at'>[] = [];
  const reads = ['status', 'dropdown', 'numbers', 'board_relation', 'dependency'];
  if (!reads.includes(type)) return { more, notices };
  const settings = settingsIn(raw);
  let readable = settings !== null;
  if (settings !== null && (type === 'status' || type === 'dropdown')) {
    const options = labelsIn(settings.labels);
    if (options === null) readable = false;
    else more.options = options;
  } else if (settings !== null && type === 'numbers') {
    const { unit } = settings;
    if (isObject(unit) && (unit.symbol || unit.custom_unit)) {
      notices.push({ code: 'number_unit', count: 1 });
    }
  } else if (settings !== null) {
    const targets = boardIdsIn(settings.boardIds ?? []);
    if (targets === null) readable = false;
    else {
      if (targets.length === 1) more.refersTo = targets[0] as string;
      if (targets.length > 1) {
        notices.push({ code: 'links_to_several_boards', count: targets.length });
      }
    }
  }
  if (!readable) notices.push({ code: 'settings_unreadable', count: 1 });
  return { more, notices };
}

const own = (name: string, type: Type, more: Partial<SourceField> = {}): Made => ({
  name,
  field: {
    key: `item.${name}`,
    label: connectorText(`monday.fields.${name}`),
    custom: false,
    type,
    ...more,
  },
});

/**
 * The fields of one object, from the `board` of the answer of `import_fields`. `object` is a board's
 * id, or `<parent>.<child>` for the subitems of a board; `board` is then the child's.
 */
export function boardFields(object: string, board: Json): Outcome<Paged<SourceField>> {
  if (!isObject(board)) return BAD;
  const { columns, groups } = board;
  if (!Array.isArray(columns) || !Array.isArray(groups) || columns.length > DESCRIBED) return BAD;
  const dot = object.indexOf('.');
  const parent =
    dot >= 0 ? object.slice(0, dot) : board.hierarchy_type === 'multi_level' ? object : null;
  const made: Made[] = [
    own('id', 'text'),
    own('name', 'text'),
    own('created_at', 'dateTime'),
    own('updated_at', 'dateTime'),
  ];
  const about: About[] = [];
  if (dot < 0) {
    const options = groupOptions(groups);
    if (!options.ok) return options;
    if (options.value === null) {
      about.push({ code: 'settings_unreadable', at: made.length, count: 1 });
    }
    made.push(own('group', 'choice', options.value === null ? {} : { options: options.value }));
  }
  if (parent !== null) made.push(own('parent_item', 'reference', { refersTo: parent }));

  const leftOut = new Map<NoticeCode, number>();
  const seen = new Set<string>();
  for (const column of columns) {
    if (!isObject(column)) return BAD;
    const { id, type, archived, title } = column;
    // A point would let a column take the key of one of our fields.
    if (typeof id !== 'string' || id === '' || id.includes('.') || seen.has(id)) return BAD;
    if (typeof type !== 'string') return BAD;
    seen.add(id);
    if (archived === true || type === 'name') continue;
    const reason = LEFT_OUT.get(type);
    if (reason !== undefined) {
      leftOut.set(reason, (leftOut.get(reason) ?? 0) + 1);
      continue;
    }
    const name = typeof title === 'string' ? cleanText(title) : '';
    const label = name || id;
    const known = TYPES.get(type);
    const { more, notices } = settled(type, column.settings);
    const at = made.length;
    if (known === undefined) about.push({ code: 'column_type_unknown', at, count: 1 });
    about.push(...notices.map((notice) => ({ ...notice, at })));
    made.push({ name, field: { key: id, label, custom: true, type: known ?? 'text', ...more } });
    const second = SECOND.get(type);
    if (second !== undefined) {
      made.push({
        name: name === '' ? '' : `${name}_${second.suffix}`,
        field: {
          key: `${id}.${second.suffix}`,
          label: `${label} (${second.suffix})`,
          custom: true,
          type: second.type,
        },
      });
    }
  }

  const names = uniqueColumns(made.map((one) => one.name));
  const items = made
    .slice(0, SOURCE_LIMITS.fields)
    .map(({ field }, i): SourceField => ({ ...field, column: names[i] as string }));
  const notices: MondayNotice[] = [...leftOut].map(([code, count]) => ({ code, object, count }));
  for (const { code, at, count } of about) {
    const field = items[at];
    if (field !== undefined) notices.push({ code, object, column: field.column, count });
  }
  const over = made.length - items.length;
  if (over > 0) notices.push({ code: 'too_many_fields', object, count: over });
  return { ok: true, value: { items, cursor: null, ...(notices.length > 0 && { notices }) } };
}

/** The `columns` to ask the vendor for: the ids of the saved columns, each once. */
export function askedColumns(fields: readonly SourceField[]): string[] {
  return [...new Set(fields.filter((f) => !f.key.includes('.')).map((f) => f.key))];
}

/**
 * The vendor's types of the saved columns as a page has them, in the order of `askedColumns`.
 * `cursor_expired`: one is gone, archived or no longer of the type that was saved, so fields and rows
 * are read anew. A saved field keeps our type only, and several of the vendor's become one of ours:
 * a change between two of those shows only when these types are compared from page to page.
 */
export function savedTypes(
  fields: readonly SourceField[],
  columns: Json | undefined,
): Outcome<string[]> {
  if (!Array.isArray(columns) || columns.length > DESCRIBED) return BAD;
  const now = new Map<string, JsonObject>();
  for (const column of columns) {
    if (!isObject(column) || typeof column.id !== 'string') return BAD;
    now.set(column.id, column);
  }
  const saved = new Map(fields.map((field) => [field.key, field.type]));
  const types: string[] = [];
  for (const id of askedColumns(fields)) {
    const { type, archived } = now.get(id) ?? {};
    const same =
      typeof type === 'string' &&
      archived !== true &&
      type !== 'name' &&
      !LEFT_OUT.has(type) &&
      (TYPES.get(type) ?? 'text') === saved.get(id);
    if (!same) return { ok: false, code: 'cursor_expired' };
    types.push(type);
  }
  return { ok: true, value: types };
}

// ---------- the cells ----------

export interface RowCells {
  /** One for each field, in the order of the fields. */
  cells: Cell[];
  /** Of this row only; `sumNotices` adds up those of many. */
  notices: MondayNotice[];
}

/** What one cell shows beside its value: why it is empty, or what is left out of it. */
type Note = (code: NoticeCode, count?: number) => void;
/** A cell that cannot be read. */
const UNREADABLE = Symbol('unreadable');
/** An answer that cannot be believed: the whole page is `bad_answer`. */
const WRONG = Symbol('wrong');
type Read = Cell | typeof UNREADABLE | typeof WRONG;

/** Cells joined by `|`, ending after a whole part. */
function joiner() {
  let text = '';
  let left = 0;
  return {
    add(part: string): boolean {
      const length = text === '' ? part.length : text.length + 1 + part.length;
      if (left > 0 || length > SOURCE_LIMITS.cellChars) {
        left += 1;
        return false;
      }
      text = text === '' ? part : `${text}|${part}`;
      return true;
    },
    end(note: Note, more = 0): Cell {
      if (left + more > 0) note('ids_cut', left + more);
      return text || null;
    },
  };
}

/** A member of the vendor's that is text or nothing. */
const textOrNothing = (value: Json | undefined): Read => {
  if (value === null) return null;
  return typeof value === 'string' ? cellOf(value) : UNREADABLE;
};
/** A whole number from 0 to `most`, or nothing. */
const countOrNothing = (value: Json | undefined, most = Number.MAX_SAFE_INTEGER): Read => {
  if (value === null) return null;
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most
    ? String(value)
    : UNREADABLE;
};

/** A plain decimal, as the vendor's text of a number. */
const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)$/;
const DAY = /^\d{4}-\d\d-\d\d(?=$|T)/;
const CLOCK = /^\d\d:\d\d(:\d\d)?$/;

/** The day as the vendor wrote it: an offset never moves it. */
function dayIn(value: Json | undefined): Read {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || isoTime(value) === null) return UNREADABLE;
  return DAY.exec(value)?.[0] ?? UNREADABLE;
}

/** A date from the pair in `value`, which is UTC; `date` and `time` beside it are the caller's. */
function dateIn(entry: JsonObject): Read {
  const { value } = entry;
  const shown = entry.date;
  if (value === undefined) return UNREADABLE;
  const nothingShown = shown === undefined || shown === null || shown === '';
  if (value === null || value === '') return nothingShown ? null : UNREADABLE;
  let pair: Json = value;
  if (typeof value === 'string') {
    if (value.length > VALUE_CHARS) return UNREADABLE;
    try {
      pair = JSON.parse(value);
    } catch {
      return UNREADABLE;
    }
  }
  if (!isObject(pair)) return UNREADABLE;
  const { date, time } = pair;
  if (date === undefined || date === null || date === '') return nothingShown ? null : UNREADABLE;
  if (typeof date !== 'string' || !DAY.test(date) || date.length !== 10) return UNREADABLE;
  if (time === undefined || time === null || time === '') return isoTime(date) ?? UNREADABLE;
  if (typeof time !== 'string' || !CLOCK.test(time)) return UNREADABLE;
  return isoTime(`${date} ${time.length === 5 ? `${time}:00` : time}`) ?? UNREADABLE;
}

/** The digits of a telephone number with the code of its country, where that is certain. */
function phoneIn(phone: Json | undefined, country: Json | undefined): Read {
  const written = textOrNothing(phone);
  if (typeof written !== 'string' || written.startsWith('+')) return written;
  if (typeof country !== 'string' || !isSupportedCountry(country)) return written;
  const parsed = parsePhoneNumberFromString(written, { defaultCountry: country, extract: false });
  if (parsed?.isValid() !== true || parsed.ext !== undefined) return written;
  // The vendor's digits may hold the code already: a German 4915... is a mobile, or a town's number.
  const whole = parsePhoneNumberFromString(`+${written}`, { extract: false });
  const two =
    whole?.isValid() === true &&
    whole.countryCallingCode === parsed.countryCallingCode &&
    whole.number !== parsed.number;
  return two ? written : parsed.number;
}

/** A list of the vendor's as one cell; `one` gives the text of a member, `null` to leave it out. */
function listCell(
  list: Json | undefined,
  one: (member: Json) => string | null | typeof UNREADABLE | typeof WRONG,
  note: Note,
): Read {
  if (!Array.isArray(list)) return UNREADABLE;
  const cell = joiner();
  for (const member of list) {
    const text = one(member);
    if (text === UNREADABLE || text === WRONG) return text;
    if (text !== null) cell.add(text);
  }
  return cell.end(note);
}

/** The linked ids. What no longer fits is counted without being looked at. */
function linksCell(list: Json | undefined, note: Note): Read {
  if (!Array.isArray(list)) return UNREADABLE;
  const cell = joiner();
  let looked = 0;
  for (; looked < list.length; looked++) {
    const id = idText(list[looked]);
    if (id === null) return unsafeId(list[looked]) ? WRONG : UNREADABLE;
    if (!cell.add(id)) break;
  }
  return cell.end(note, Math.max(0, list.length - looked - 1));
}

/** The persons of a cell; a team or an agent is no user and is counted. */
function peopleCell(list: Json | undefined, note: Note): Read {
  if (list === null) return null;
  let others = 0;
  const cell = listCell(
    list,
    (member) => {
      if (!isObject(member)) return UNREADABLE;
      if (member.kind !== 'person') {
        others += 1;
        return null;
      }
      return idText(member.id) ?? (unsafeId(member.id) ? WRONG : UNREADABLE);
    },
    note,
  );
  if (others > 0) note('teams_left_out', others);
  return cell;
}

type Labels = ReadonlyMap<string, string>;

/**
 * Chosen labels: the saved label of each id, else the label the row itself gives, with one notice
 * for the cell.
 */
function chooser(labels: Labels, note: Note) {
  let unknown = false;
  return (id: string | null, shown: Json | undefined): string | null => {
    const saved = id === null ? undefined : labels.get(id);
    if (saved !== undefined) return saved || null;
    const label = labelText(shown);
    if (label !== '' && !unknown) {
      unknown = true;
      note('option_unknown');
    }
    return label || null;
  };
}

function statusCell(entry: JsonObject, labels: Labels, note: Note): Read {
  const { index, label } = entry;
  if (index === undefined || label === undefined) return UNREADABLE;
  if (unsafeId(index)) return WRONG;
  if (index !== null && idText(index) === null) return UNREADABLE;
  if (label !== null && typeof label !== 'string') return UNREADABLE;
  return chooser(labels, note)(idText(index), label);
}

/** A leaf of a status column with a rollup: one entry whose `key` is the label's id. */
function batteryCell(entry: JsonObject, labels: Labels): Read {
  const { battery_value: battery } = entry;
  if (!Array.isArray(battery) || battery.length > 1) return UNREADABLE;
  const [one] = battery;
  if (one === undefined) return null;
  const key = isObject(one) ? idText(one.key) : null;
  const label = key === null ? undefined : labels.get(key);
  return label === undefined ? UNREADABLE : label || null;
}

/** The cell of a column's first field (`second` false) or its second, from the column's value. */
function valueCell(
  entry: JsonObject,
  second: boolean,
  labels: Labels,
  rollup: boolean,
  note: Note,
): Read {
  switch (entry.type) {
    case 'numbers': {
      const text = textOrNothing(entry.text);
      return typeof text === 'string' && !DECIMAL.test(text) ? UNREADABLE : text;
    }
    case 'status':
      return rollup ? batteryCell(entry, labels) : statusCell(entry, labels, note);
    case 'dropdown': {
      const choose = chooser(labels, note);
      return listCell(
        entry.values,
        (member) => {
          if (!isObject(member)) return UNREADABLE;
          if (unsafeId(member.id)) return WRONG;
          const id = idText(member.id);
          return id === null || typeof member.label !== 'string'
            ? UNREADABLE
            : choose(id, member.label);
        },
        note,
      );
    }
    case 'tags':
      return listCell(
        entry.tags,
        (member) =>
          isObject(member) && typeof member.name === 'string'
            ? labelText(member.name) || null
            : UNREADABLE,
        note,
      );
    case 'date':
      return dateIn(entry);
    case 'timeline':
      return dayIn(second ? entry.to : entry.from);
    case 'week':
      return dayIn(second ? entry.end_date : entry.start_date);
    case 'hour': {
      const { hour, minute } = entry;
      if (hour === null && minute === null) return null;
      const h = countOrNothing(hour, 23);
      const m = countOrNothing(minute, 59);
      return typeof h === 'string' && typeof m === 'string'
        ? `${h.padStart(2, '0')}:${m.padStart(2, '0')}`
        : UNREADABLE;
    }
    case 'checkbox': {
      const { checked } = entry;
      if (checked === null) return 'false';
      return typeof checked === 'boolean' ? String(checked) : UNREADABLE;
    }
    case 'people':
      return peopleCell(entry.persons_and_teams, note);
    case 'board_relation':
      return linksCell(entry.linked_item_ids, note);
    case 'dependency':
      return linksCell(entry.dependency_ids, note);
    case 'email': {
      if (!second) return textOrNothing(entry.email);
      const label = textOrNothing(entry.label);
      return label === entry.email ? null : label;
    }
    case 'link': {
      if (!second) return textOrNothing(entry.url);
      const text = textOrNothing(entry.url_text);
      return text === entry.url ? null : text;
    }
    case 'phone':
      return phoneIn(entry.phone, entry.country_short_name);
    case 'location':
      return textOrNothing(entry.address);
    case 'country': {
      const { country_value: country } = entry;
      if (country === null) return null;
      return isObject(country) ? textOrNothing(country.code) : UNREADABLE;
    }
    case 'rating':
      return countOrNothing(entry.rating);
    case 'vote':
      return countOrNothing(entry.vote_count);
    case 'time_tracking': {
      const { duration } = entry;
      if (duration === null) return null;
      // Seconds to minutes, to a hundredth: under a second.
      return typeof duration === 'number' && Number.isFinite(duration) && duration >= 0
        ? cellOf(Math.round((duration / 60) * 100) / 100)
        : UNREADABLE;
    }
    default:
      return textOrNothing(entry.text);
  }
}

/** What the page says of its columns: which there are, and whose cells may be calculated. */
interface PageColumns {
  /** The type of each by its id. */
  listed: ReadonlyMap<string, Json | undefined>;
  /** Those whose cells on items with items below are calculated. */
  rollups: ReadonlySet<string>;
}

/** `null`: the page does not say, and a sum would be kept as if somebody had typed it. */
function columnsOf(columns: Json | undefined): PageColumns | null {
  if (!Array.isArray(columns) || columns.length > DESCRIBED) return null;
  const listed = new Map<string, Json | undefined>();
  const rollups = new Set<string>();
  for (const column of columns) {
    if (!isObject(column) || typeof column.id !== 'string') continue;
    listed.set(column.id, column.type);
    const { capabilities } = column;
    const calculated = isObject(capabilities) ? capabilities.calculated : undefined;
    if (!isObject(calculated)) continue;
    const { function: made } = calculated;
    if (typeof made === 'string' && made !== 'NONE') rollups.add(column.id);
  }
  return { listed, rollups };
}

/** A field of the item itself: our own columns. */
function ownCell(item: JsonObject, key: string, labels: Labels, note: Note): Read {
  switch (key) {
    case ID_FIELD:
      return idText(item.id);
    case 'item.name':
      return textOrNothing(item.name);
    case 'item.created_at':
    case 'item.updated_at': {
      const time = item[key.slice('item.'.length)];
      return time === null ? null : (isoTime(time) ?? UNREADABLE);
    }
    case 'item.group': {
      const { group } = item;
      if (group === null) return null;
      if (!isObject(group)) return UNREADABLE;
      const { id: given, title } = group;
      const id = idText(given);
      if (id === null) return unsafeId(given) ? WRONG : UNREADABLE;
      if (typeof title !== 'string' && !labels.has(id)) return UNREADABLE;
      return chooser(labels, note)(id, title);
    }
    case PARENT_FIELD: {
      const { parent_item: parent } = item;
      if (parent === null) return null;
      if (!isObject(parent)) return UNREADABLE;
      return idText(parent.id) ?? (unsafeId(parent.id) ? WRONG : UNREADABLE);
    }
    default:
      return UNREADABLE;
  }
}
/** By name, not by the point in it: a link column with the id `item` has a field `item.text`. */
const OWN_KEYS: ReadonlySet<string> = new Set([
  ID_FIELD,
  'item.name',
  'item.created_at',
  'item.updated_at',
  'item.group',
  PARENT_FIELD,
]);

/**
 * The function that makes the cells of the rows of one page, one for each page, since it counts the
 * page's characters. `fields` are the saved answer of `fields`; `columns` are the `board.columns` of
 * the page, which say what a rollup calculates.
 */
export function rowReader(
  object: string,
  fields: readonly SourceField[],
  columns: Json | undefined,
): (item: Json) => Outcome<RowCells> {
  const said = columnsOf(columns);
  const plan = fields.map((field) => {
    const point = field.key.indexOf('.');
    const ours = OWN_KEYS.has(field.key);
    const id = ours || point < 0 ? field.key : field.key.slice(0, point);
    const labels: Labels = new Map(field.options?.map((o) => [o.value, o.label]));
    return { field, ours, id, second: !ours && point >= 0, labels };
  });
  let chars = 0;
  return (item) => {
    if (said === null || !isObject(item) || idText(item.id) === null) return BAD;
    const values = item.column_values;
    if (!Array.isArray(values) || values.length > SOURCE_LIMITS.columns) return BAD;
    const byId = new Map<string, JsonObject>();
    for (const value of values) {
      if (!isObject(value)) return BAD;
      const { id } = value;
      // Of two values for one cell one would be gone.
      if (typeof id !== 'string' || byId.has(id)) return BAD;
      byId.set(id, value);
    }
    const cells: Cell[] = [];
    const notices: MondayNotice[] = [];
    for (const { field, ours, id, second, labels } of plan) {
      const note: Note = (code, count = 1) => {
        notices.push({ code, object, column: field.column, count });
      };
      const before = notices.length;
      let read: Read = null;
      if (ours) {
        read = ownCell(item, field.key, labels, note);
      } else {
        const entry = byId.get(id);
        const rollup = said.rollups.has(id);
        // The vendor gives an empty cell its empty form: no value for a column the board has is one it
        // kept back. Counted once for the vendor's cell, on its first field, as a calculated one is.
        if (entry === undefined) {
          if (!second && said.listed.has(id)) note('cell_unreadable');
        } else if (rollup && entry.is_leaf !== true) {
          if (!second) note(entry.is_leaf === false ? 'cells_calculated' : 'cell_unreadable');
        } else if (entry.type !== (said.listed.get(id) ?? entry.type)) {
          // Read by the rule of another type it could be empty without a word.
          read = UNREADABLE;
        } else {
          read = valueCell(entry, second, labels, rollup, note);
        }
      }
      if (read === WRONG) return BAD;
      if (read === UNREADABLE) {
        // The cell is empty, so nothing of it was kept or left out: it counts once.
        notices.length = before;
        note('cell_unreadable');
        read = null;
      }
      chars += read?.length ?? 0;
      if (chars > PAGE_CHARS) return { ok: false, code: 'too_large' };
      cells.push(read);
    }
    return { ok: true, value: { cells, notices } };
  };
}
