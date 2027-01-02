// The proposal by rules (design part 40, M3 and 14.3): tables in, a valid plan and a list of open
// questions out, without the AI. What the rules cannot settle stays open: a question costs a
// person less than a wrong value. Nothing of the input is changed, and names are looked up in Maps.
import { isCurrency, isTimeZone } from '@erp/money';
import { type CountryCode, isSupportedCountry } from 'libphonenumber-js';
import { isDateFormat } from './date-format.ts';
import {
  type ColumnResolution,
  conceptsOf,
  isContested,
  isPlaceholder,
  type Known,
  MAX_NAME,
  newKnown,
  normalizeHeader,
  rankWith,
  resolveHeaders,
  saysOnly,
} from './headers.ts';
import { jsonBytes, LIMITS, THOUSANDS } from './plan.ts';
import { currenciesOf, headerCurrency, readDecimal, splitMark } from './shapes.ts';
import type { SourceTable } from './table.ts';
import { findOption } from './transforms.ts';
import type {
  ColumnKind,
  ColumnProfile,
  Dictionary,
  IntakePlan,
  OpenItem,
  OptionRef,
  PlanField,
  PlanObject,
  ProposeHints,
  TargetField,
  TargetType,
  Transform,
} from './types.ts';

type FieldType = TargetField['type'];
type OfKind<K extends Transform['kind']> = Extract<Transform, { kind: K }>;

// ---- the input: hints, targets and tables as the rules use them

interface Hints {
  country: string | undefined;
  currency: string | undefined;
  zone: string | undefined;
  allowNewFields: boolean;
}

/** The hints that can be used; an invalid one counts as absent (O10). */
function readHints(hints: ProposeHints | undefined): Hints {
  const { defaultCountry, defaultCurrency, zone, allowNewFields } = hints ?? {};
  const isCountry =
    typeof defaultCountry === 'string' &&
    /^[A-Z]{2}$/.test(defaultCountry) &&
    isSupportedCountry(defaultCountry as CountryCode);
  return {
    country: isCountry ? defaultCountry : undefined,
    currency:
      typeof defaultCurrency === 'string' && isCurrency(defaultCurrency)
        ? defaultCurrency
        : undefined,
    zone: typeof zone === 'string' && isTimeZone(zone) ? zone : undefined,
    allowNewFields: allowNewFields === true,
  };
}

/** The first of each key; an empty key fits no plan. */
function firstOfEachKey<T extends { key: string }>(items: readonly T[]): T[] {
  const out = new Map<string, T>();
  for (const item of items) if (item.key !== '' && !out.has(item.key)) out.set(item.key, item);
  return [...out.values()];
}

/** What the rules ask of the cells of a whole column, blank cells left out. */
interface Cells {
  /** The different texts, trimmed, in the order of the rows. */
  values: ReadonlySet<string>;
  /** Whether no text occurs twice. */
  allDistinct: boolean;
}

/** One column of a table with a type, and what the plan does with it. */
interface Column {
  position: number;
  name: string;
  profile: ColumnProfile;
  resolution: ColumnResolution;
  concepts: ReadonlySet<string>;
  /** What the column could fill, before the limits and the references are looked at. */
  draft: Draft | null;
  /** The kind of its question when it ends without a use. */
  question: 'column_unmatched' | 'reference_unresolved';
}

/** A field in the making: a new one gets its key, a reference its object when it is placed. */
type Draft =
  | { to: 'field'; field: TargetField; transform: Transform }
  | { to: 'reference'; field: TargetField }
  | { to: 'new'; type: FieldType; transform: Transform }
  | { to: 'owner'; transform: Transform };

/** A table that became an object of the plan. */
interface Proposed {
  table: SourceTable;
  target: TargetType;
  columns: Column[];
  cells: (position: number) => Cells;
  sourceId: Column | undefined;
  placed: Placed[];
}

/** A field of the plan and the column it reads. */
interface Placed {
  column: Column;
  field: PlanField;
}

/** The text of a cell, trimmed. */
function textAt(row: SourceTable['rows'][number] | undefined, position: number): string {
  const cell = row?.[position];
  // What is no text is empty, as for `detectColumns`: a table nobody checked throws nowhere.
  return typeof cell === 'string' ? cell.trim() : '';
}

/** The texts of a column in the order of the rows, trimmed, blank ones left out. */
function* textsOf({ rows }: SourceTable, position: number): Iterable<string> {
  for (const row of rows) {
    const text = textAt(row, position);
    if (text !== '') yield text;
  }
}

/** The texts of each column of a table, read once and only when a rule asks. */
function cellReader(table: SourceTable): (position: number) => Cells {
  const known = new Map<number, Cells>();
  return (position) => {
    let cells = known.get(position);
    if (cells === undefined) {
      const values = new Set<string>();
      let filled = 0;
      for (const text of textsOf(table, position)) {
        filled += 1;
        values.add(text);
      }
      cells = { values, allDistinct: values.size === filled };
      known.set(position, cells);
    }
    return cells;
  };
}

// ---- O1: the type

const MIN_SCORE = 0.45;
const MIN_MARGIN = 0.05;
/** Scores are sums of decimals: 0.6 is not 0.05 above 0.55 to the last bit. */
const isAtLeast = (value: number, limit: number) => value > limit - 1e-9;

/**
 * The first type by score, when it is good enough and clearly ahead of every other one. It must be
 * ahead too when a label and a concept count alike: that one type says `Company` and the other
 * `Business name` for the same thing does not tell which of them a table holds.
 */
function clearType(
  profiles: readonly ColumnProfile[],
  targets: readonly TargetType[],
  dictionary: Dictionary,
  known: Known,
): string | null {
  const [first, ...others] = rankWith(profiles, targets, dictionary, known);
  if (first === undefined || !isAtLeast(first.score, MIN_SCORE)) return null;
  const isAhead = others.every(
    ({ score, alike }) =>
      isAtLeast(first.score - score, MIN_MARGIN) && isAtLeast(first.alike - alike, MIN_MARGIN),
  );
  return isAhead ? first.typeKey : null;
}

/**
 * The words that say only that something has a name; a dictionary file of another language adds its
 * own. `Deal name` has the same concept and does say what the table holds.
 */
const BARE_NAMES: ReadonlySet<string> = new Set(['name', 'namn']);

const isBareName = ({ name }: ColumnProfile, dictionary: Dictionary, known: Known) =>
  saysOnly(name, BARE_NAMES, 'record.name', dictionary, known);

/** The type of a table; it must hold without the columns that only say `Name`. */
function typeOf(
  profiles: readonly ColumnProfile[],
  targets: readonly TargetType[],
  dictionary: Dictionary,
  known: Known,
): string | null {
  const type = clearType(profiles, targets, dictionary, known);
  if (type === null) return null;
  const others = profiles.filter((profile) => !isBareName(profile, dictionary, known));
  if (others.length === profiles.length) return type;
  return clearType(others, targets, dictionary, known) === type ? type : null;
}

// ---- a type given by the caller

/** Table name -> `typeKey` of a target. */
type GivenTypes = Readonly<Record<string, string>>;

const MAX_GIVEN = 80;

/** Any value as a text; an object may refuse to become one. */
function textOf(value: unknown): string {
  try {
    return String(value);
  } catch {
    return typeof value;
  }
}

/** The target the caller gave a table, or what was given instead of one; null when nothing was. */
function givenType(
  given: GivenTypes | undefined,
  table: string,
  targets: ReadonlyMap<string, TargetType>,
): { target: TargetType } | { given: string } | null {
  if (!given || !Object.hasOwn(given, table)) return null;
  const value: unknown = given[table];
  if (typeof value !== 'string') return { given: cut(textOf(value), MAX_GIVEN) };
  const target = targets.get(value);
  return target === undefined ? { given: value } : { target };
}

// ---- O4: choices

type Options = NonNullable<TargetField['options']>;

/** The option whose label a text equals, by the finding of the transforms; none when several do. */
function optionFinder(options: Options): (text: string) => OptionRef | null {
  const map: Record<string, { optionId: string }> = Object.create(null);
  const ambiguous = new Set<string>();
  for (const { id, labels } of options) {
    for (const label of labels) {
      if (ambiguous.has(label)) continue;
      // A second option with this label gets a key of the same form: the form then means neither.
      let key = label;
      while (map[key] !== undefined && map[key]?.optionId !== id) key += ' ';
      if (key !== label) ambiguous.add(label);
      map[key] = { optionId: id };
    }
  }
  return (text) => (ambiguous.has(text) ? null : findOption(map, text));
}

/**
 * The one text no proposal has as a key of a map: an answer over the network leaves such a key out
 * without a word, and the plan would lose it with the next save.
 */
export const UNSENT = '__proto__';

/**
 * The entry of every different text, null when there are too many, one is too long or the map without
 * `UNSENT` would give that text another option than it means.
 */
function choiceMap(
  texts: Iterable<string>,
  options: Options | undefined,
): Record<string, OptionRef> | null {
  const find = optionFinder(options ?? []);
  const entries = new Map<string, [text: string, ref: OptionRef]>(); // by the text in lower case
  for (const text of texts) {
    const form = text.toLowerCase();
    if (entries.has(form)) continue;
    if (text.length > LIMITS.label || entries.size === LIMITS.map) return null;
    entries.set(form, [text, { ...(find(text) ?? { newOption: text }) }]); // each its own
  }
  const map = Object.fromEntries([...entries.values()].filter(([text]) => text !== UNSENT));
  const meant = entries.get(UNSENT)?.[1];
  // As `other: 'new'` answers for it.
  const given = meant && (findOption(map, UNSENT) ?? { newOption: UNSENT });
  return JSON.stringify(given) === JSON.stringify(meant) ? map : null;
}

function choiceTransform(cells: Cells, options: Options | undefined): Transform | null {
  const map = choiceMap(cells.values, options);
  return map && { kind: 'choice', map, other: 'new' };
}

function multiChoiceTransform(
  cells: Cells,
  format: ColumnProfile['format'],
  options: Options | undefined,
): Transform | null {
  const separator = format?.separator || ';';
  if (separator.length > LIMITS.separator) return null;
  const pieces = new Set<string>();
  for (const cell of cells.values) {
    for (const piece of cell.split(separator)) if (piece.trim() !== '') pieces.add(piece.trim());
  }
  const map = choiceMap(pieces, options);
  return map && { kind: 'multiChoice', separator, map, other: 'new' };
}

// ---- O2 and O3: the other transforms

type Signs = Pick<OfKind<'number'>, 'decimal' | 'thousands'>;

/** The signs of the numbers; none when the cells leave the decimal sign open. */
function numberSigns(format: ColumnProfile['format']): Signs | null {
  const { decimal, thousands } = format ?? {};
  if (decimal !== '.' && decimal !== ',') return null;
  if (thousands === undefined) return { decimal };
  return thousands !== decimal && THOUSANDS.has(thousands) ? { decimal, thousands } : null;
}

/**
 * Whether the cells the sample passed over allow its signs. Whole numbers alone are read with a
 * decimal point: a later `1.234` may then be 1234, unless more cells prove the point than the dot
 * between groups. It is what `detectColumns` asks of the cells it looks at.
 */
function signsHold({ decimal, thousands }: Signs, table: SourceTable, position: number): boolean {
  if (decimal !== '.' || thousands !== undefined) return true;
  let points = 0;
  let groups = 0;
  let differ = false;
  for (const text of textsOf(table, position)) {
    if (!/[.,]/.test(text)) continue; // both read it alike
    const { amount } = splitMark(text);
    const point = readDecimal(amount, { decimal: '.' });
    const group = readDecimal(amount, { decimal: ',', thousands: '.' });
    if (point !== null) points += 1;
    if (group !== null) groups += 1;
    if (point !== null && group !== null && point !== group) differ = true;
  }
  return !differ || points > groups;
}

/** Whether half or more of the numbers say nothing of their country: each would be dropped. */
function lackCountry(table: SourceTable, position: number): boolean {
  let filled = 0;
  let local = 0;
  for (const text of textsOf(table, position)) {
    filled += 1;
    if (!/^(?:\+|00)/.test(text)) local += 1;
  }
  return local * 2 >= filled;
}

/** What the transforms of one table need to know beside the column. */
interface Context {
  table: SourceTable;
  cells: (position: number) => Cells;
  hints: Hints;
  currency: TableCurrency;
}

/** The column that holds the currency of a table's amounts, if any. */
interface TableCurrency {
  column: Column | undefined;
  /** The table says currencies in a way nobody can use: the default would overrule them. */
  isUnclear: boolean;
  /** Every ISO code of the columns that say a currency, also of those that cannot be used. */
  codes: ReadonlySet<string>;
}

type MoneyCurrency = OfKind<'money'>['currency'];

/** O3: the currency column, the mark of the cells, the header, the workspace's currency. */
function currencyOf(
  position: number,
  profile: ColumnProfile,
  signs: Signs,
  context: Context,
): MoneyCurrency | null {
  const { currency, hints } = context;
  const { kind, name, format } = profile;
  const named = headerCurrency(name, hints.currency);
  if (named === null) return null;
  if (named !== undefined && isHeaderDenied(named, position, signs, context)) return null;
  if (currency.column !== undefined) return { column: currency.column.name };
  const mark = format?.currency;
  if (mark !== undefined && isCurrency(mark)) return { fixed: mark };
  if (currency.isUnclear) return null;
  if (named !== undefined) return { fixed: named };
  if (hints.currency === undefined) return null;
  if (mark === undefined) return kind === 'money' ? null : { fixed: hints.currency }; // mixed marks
  return currenciesOf(mark).includes(hints.currency) ? { fixed: hints.currency } : null;
}

/**
 * Whether the table says another currency than the header of its amounts: a code of a currency
 * column, a mark of any cell, or an amount without a code, which `applyPlan` reads in the
 * workspace's currency. Which of them is right is for a person to say.
 */
function isHeaderDenied(
  named: string,
  position: number,
  signs: Signs,
  { table, cells, hints, currency: { column, codes } }: Context,
): boolean {
  for (const code of codes) if (code !== named) return true;
  for (const text of cells(position).values) {
    const { mark } = splitMark(text);
    if (mark !== null && !currenciesOf(mark).includes(named)) return true;
  }
  if (column === undefined || named === hints.currency) return false;
  return table.rows.some(
    (row) =>
      textAt(row, column.position) === '' &&
      readDecimal(splitMark(textAt(row, position)).amount, signs) !== null,
  );
}

/** The transform that fills a field of this type from the column; null when something is missing. */
function transformFor(
  type: FieldType,
  options: Options | undefined,
  position: number,
  profile: ColumnProfile,
  context: Context,
): Transform | null {
  const { format } = profile;
  const { hints, table } = context;
  const cells = () => context.cells(position);
  switch (type) {
    case 'text':
    case 'longText':
      return { kind: 'text' };
    case 'email':
    case 'url':
      return { kind: type };
    case 'phone':
      if (hints.country !== undefined) return { kind: 'phone', defaultCountry: hints.country };
      return lackCountry(table, position) ? null : { kind: 'phone' };
    case 'number': {
      const signs = numberSigns(format);
      if (signs === null || !signsHold(signs, table, position)) return null;
      return { kind: 'number', ...signs };
    }
    case 'money': {
      const signs = numberSigns(format);
      const currency = signs && currencyOf(position, profile, signs, context);
      if (signs === null || currency === null) return null;
      return signsHold(signs, table, position) ? { kind: 'money', ...signs, currency } : null;
    }
    case 'date':
    case 'dateTime': {
      const date = format?.date;
      if (date === undefined || !isDateFormat(date)) return null;
      if (type === 'date') return { kind: 'date', format: date };
      return hints.zone === undefined ? null : { kind: 'dateTime', format: date, zone: hints.zone };
    }
    case 'boolean': {
      const { trueValues, falseValues } = format ?? {};
      if (trueValues === undefined || falseValues === undefined) return null;
      return { kind: 'boolean', trueValues: [...trueValues], falseValues: [...falseValues] };
    }
    case 'choice':
      return choiceTransform(cells(), options);
    case 'multiChoice':
      return multiChoiceTransform(cells(), format, options);
    case 'user':
      return { kind: 'user', by: 'email' };
    default:
      return null;
  }
}

/**
 * The column whose cells are all ISO codes (O3), read as `applyPlan` does, in any case. One with a
 * header that is too long is never it, but still says that the workspace's currency may be wrong.
 */
function tableCurrency(columns: readonly Column[], cells: Context['cells']): TableCurrency {
  const named = columns.filter(({ concepts }) => concepts.has('money.currency'));
  const coded = named.filter(({ name, position }) => {
    if (isTooLong(name)) return false;
    const codes = [...cells(position).values];
    return codes.length > 0 && codes.every((code) => isCurrency(code.toUpperCase()));
  });
  const texts = named.flatMap(({ position }) => [...cells(position).values]);
  const codes = new Set(texts.map((text) => text.toUpperCase()).filter(isCurrency));
  const [only] = coded;
  return only !== undefined && coded.length === 1
    ? { column: only, isUnclear: false, codes }
    : { column: undefined, isUnclear: named.length > 0, codes };
}

// ---- one table: what each column could fill

const NEW_TYPES: Partial<Record<ColumnKind, FieldType>> = { identifier: 'text' };

/** O5: the one column that holds an id of its own for every row that has one. */
function findSourceId(columns: readonly Column[], cells: Context['cells']): Column | undefined {
  const [first, second] = columns.filter(
    ({ profile, concepts, position }) =>
      profile.kind === 'identifier' && concepts.has('record.id') && cells(position).allDistinct,
  );
  return second === undefined ? first : undefined;
}

/** O6: the first column of addresses that names the owner and that no field took or contests. */
function findOwner(columns: readonly Column[]): Column | undefined {
  return columns.find(
    ({ profile, concepts, resolution }) =>
      profile.kind === 'email' &&
      (concepts.has('record.owner') || concepts.has('record.owner_email')) &&
      resolution.match.fieldKey === null &&
      !isContested(resolution),
  );
}

const BIRTHDAY = 'person.birthday';
/** Two digits are a year from 1950 to 2049: right for a due date, wrong for who was born in 1931. */
const hasShortYear = (transform: Transform | null) =>
  (transform?.kind === 'date' || transform?.kind === 'dateTime') &&
  /(?<!y)yy(?!y)/.test(transform.format);

function draftOf(
  { profile, position, name, resolution, concepts }: Column,
  fields: ReadonlyMap<string, TargetField>,
  context: Context,
): Draft | null {
  const { fieldKey } = resolution.match;
  if (fieldKey !== null) {
    const field = fields.get(fieldKey);
    if (field === undefined) return null;
    if (field.type === 'reference') return { to: 'reference', field };
    const transform = transformFor(field.type, field.options, position, profile, context);
    const isBirthday = concepts.has(BIRTHDAY) || field.concepts?.includes(BIRTHDAY);
    if (isBirthday && hasShortYear(transform)) return null;
    return transform && { to: 'field', field, transform };
  }
  const hasHeader = name.trim() !== '' && !isPlaceholder(name);
  if (!context.hints.allowNewFields || !hasHeader || isContested(resolution)) return null;
  const type = NEW_TYPES[profile.kind] ?? (profile.kind as FieldType); // `empty` never comes here
  const transform = transformFor(type, undefined, position, profile, context);
  if (concepts.has(BIRTHDAY) && hasShortYear(transform)) return null;
  return transform && { to: 'new', type, transform };
}

/**
 * A header of over `MAX_NAME` signs as it is written, blanks included, is no name: a plan repeats it
 * as the table has it, and a few of them would fill the plan.
 */
const isTooLong = (name: string) => name.length > MAX_NAME;

/**
 * The columns with data and a header; a repeated one means its first column. Those with a header
 * that is too long are matched as columns without one, so that they take no field from another.
 */
function readColumns(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
  known: Known,
): Column[] {
  const positions = new Map<string, number>();
  table.columns.forEach((name, at) => {
    if (name !== '' && !positions.has(name)) positions.set(name, at);
  });
  const named = profiles.map((profile) =>
    isTooLong(profile.name) ? { ...profile, name: '' } : profile,
  );
  const resolutions = resolveHeaders(named, target, dictionary, known);
  return profiles.flatMap((profile, p) => {
    const { name, kind, index } = profile;
    const resolution = resolutions[p];
    if (kind === 'empty' || resolution === undefined || positions.get(name) !== index) return [];
    const concepts = conceptsOf(name, dictionary, known);
    const column: Column = {
      position: index,
      name,
      profile,
      resolution,
      concepts,
      draft: null,
      question: 'column_unmatched',
    };
    return [column];
  });
}

function proposeTable(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
  hints: Hints,
  known: Known,
): Proposed {
  const cells = cellReader(table);
  const withHeader = readColumns(table, profiles, target, dictionary, known);
  const context: Context = { table, cells, hints, currency: tableCurrency(withHeader, cells) };
  const columns = withHeader.filter(({ name }) => !isTooLong(name));
  const fields = new Map(target.fields.map((field) => [field.key, field]));
  const sourceId = findSourceId(columns, cells);
  // `ownerId` and a field of that key would be one value of a row.
  const owner = fields.has('ownerId') ? undefined : findOwner(columns);
  for (const column of columns) {
    column.draft =
      column === owner
        ? { to: 'owner', transform: { kind: 'user', by: 'email' } }
        : draftOf(column, fields, context);
  }
  // A column that serves as the id or the currency becomes no field of its own beside that.
  const currencies = new Set(columns.flatMap(({ draft }) => currencyColumn(draft) ?? []));
  for (const column of columns) {
    const serves = column === sourceId || currencies.has(column.name);
    if (serves && column.draft?.to === 'new') column.draft = null;
  }
  return { table, target, columns, cells, sourceId, placed: [] };
}

/** The column from which the amounts of a draft or a field take their currency. */
function currencyColumn(from: Draft | PlanField | null): string | undefined {
  if (from === null || !('transform' in from)) return undefined;
  const { transform } = from;
  if (transform.kind !== 'money' || 'fixed' in transform.currency) return undefined;
  return transform.currency.column;
}

// ---- O7: references

/** How a reference finds a row of `there`: by its id, or by the one column that has every value. */
function waysTo(there: Proposed, from: Proposed, column: Column): OfKind<'reference'>['by'][] {
  const { values } = from.cells(column.position);
  const holdsAll = (position: number) => {
    const cells = there.cells(position);
    if (!cells.allDistinct || cells.values.size < values.size) return false;
    for (const value of values) if (!cells.values.has(value)) return false;
    return true;
  };
  const id = there.sourceId;
  if (id !== undefined && id !== column && holdsAll(id.position)) return ['sourceId'];
  return there.columns
    .filter((other) => other !== column && holdsAll(other.position))
    .map(({ name }) => ({ column: name }));
}

/** The references placed so far: by source, the sources it needs before it. */
type Edges = Map<string, Set<string>>;

function leadsTo(edges: Edges, from: string, to: string): boolean {
  const seen = new Set([from]);
  // A Set visits what is added while it is walked, each entry once.
  for (const source of seen) {
    if (source === to) return true;
    for (const next of edges.get(source) ?? []) seen.add(next);
  }
  return false;
}

function referenceFor(
  from: Proposed,
  column: Column,
  { referenceTo }: TargetField,
  all: readonly Proposed[],
  edges: Edges,
): Transform | null {
  const found = all
    .filter(({ target }) => target.key === referenceTo)
    .flatMap((there) => waysTo(there, from, column).map((by) => ({ there, by })));
  const [only] = found;
  if (only === undefined || found.length > 1) return null;
  const source = from.table.name;
  const object = only.there.table.name;
  if (object !== source) {
    if (leadsTo(edges, object, source)) return null;
    edges.set(source, (edges.get(source) ?? new Set()).add(object));
  }
  return { kind: 'reference', object, by: only.by };
}

// ---- O8: new fields

const MAX_KEY = 40;

/** At most `max` units, and never half of a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const splits = (text.codePointAt(max - 1) ?? 0) > 0xffff;
  return text.slice(0, splits ? max - 1 : max);
}

/** `Shoe size` is `shoe_size`; a header without a Latin letter is named after its column. */
function keyFromLabel(label: string, position: number): string {
  const key = normalizeHeader(label)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .slice(0, MAX_KEY)
    .replace(/_$/, '');
  return key === '' ? `field_${position + 1}` : key;
}

/** The new fields of one type by key: tables of the same type share one when it is the same. */
type NewFields = Map<string, { type: FieldType; label: string }>;

/** The first free key; `inObject` holds the new keys the object has already. */
function newKey(
  base: string,
  field: { type: FieldType; label: string },
  target: TargetType,
  added: NewFields,
  inObject: Set<string>,
): string {
  const taken = new Set(target.fields.map(({ key }) => key));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `_${n}`;
    const key = base.slice(0, MAX_KEY - suffix.length).replace(/_$/, '') + suffix;
    if (taken.has(key) || inObject.has(key)) continue;
    const other = added.get(key);
    if (other !== undefined && (other.type !== field.type || other.label !== field.label)) continue;
    added.set(key, field);
    inObject.add(key);
    return key;
  }
}

// ---- the fields of all objects, in table order and column order

function placeFields(all: readonly Proposed[]): void {
  const edges: Edges = new Map();
  const newFields = new Map<string, NewFields>(); // by type
  for (const proposed of all) {
    const { target, columns, placed } = proposed;
    const added = newFields.get(target.key) ?? new Map();
    newFields.set(target.key, added);
    const inObject = new Set<string>();
    for (const column of columns) {
      const { draft } = column;
      if (draft === null || placed.length === LIMITS.fields) continue;
      let to: PlanField['to'];
      let transform: Transform | null;
      if (draft.to === 'reference') {
        to = { fieldKey: draft.field.key };
        transform = referenceFor(proposed, column, draft.field, all, edges);
        if (transform === null) {
          column.question = 'reference_unresolved';
          continue;
        }
      } else {
        transform = draft.transform;
        if (draft.to === 'field') {
          to = { fieldKey: draft.field.key };
        } else if (draft.to === 'owner') {
          to = { system: 'ownerId' };
        } else {
          const label = cut(column.name.trim(), LIMITS.label);
          const base = keyFromLabel(label, column.position);
          const key = newKey(base, { type: draft.type, label }, target, added, inObject);
          to = { newField: { key, type: draft.type, label } };
        }
      }
      const field: PlanField = {
        to,
        from: { column: column.name },
        transform,
        onError: 'skip_value',
      };
      placed.push({ column, field });
    }
  }
}

// ---- O10: the size

const toObject = ({ table, target, sourceId, placed }: Proposed): PlanObject => ({
  source: table.name,
  target: { typeKey: target.key },
  ...(sourceId !== undefined && { sourceId: sourceId.name }),
  match: { by: 'link' },
  fields: placed.map(({ field }) => field),
});
const toPlan = (all: readonly Proposed[]): IntakePlan => ({
  version: 1,
  objects: all.map(toObject),
});

/** What the objects of a plan take in its JSON, kept while fields and objects go. */
interface Sizes {
  /** The bytes of the whole plan. */
  total: () => number;
  /** The object that takes the most; of equal ones the last. */
  largest: () => Proposed | undefined;
  /** Takes a field out of its object. */
  drop: (from: Proposed, entry: Placed) => void;
}

/**
 * Each field and each name is measured once, never the plan. The names a reference repeats are
 * those of the table it refers to and count there: a table with a long name pays for it wherever
 * it stands.
 */
function measure(all: readonly Proposed[]): Sizes {
  const lengths = new Map<string, number>();
  const nameBytes = (name: string) => {
    const bytes = lengths.get(name) ?? jsonBytes(name) - 2; // the quotes
    lengths.set(name, bytes);
    return bytes;
  };
  const bySource = new Map(all.map((one) => [one.table.name, one]));
  /** The bytes of a field and its comma, and those of them that another object pays. */
  const sharesOf = ({ column, field }: Placed) => {
    const { transform } = field;
    // The tables of a file often repeat their headers: each is measured once.
    const own = nameBytes(column.name) + 1;
    const rest = { ...field, from: { column: '' } };
    if (transform.kind !== 'reference') return { own: own + jsonBytes(rest), names: 0 };
    const { object, by } = transform;
    const unnamed = { ...transform, object: '', by: by === 'sourceId' ? by : { column: '' } };
    return {
      own: own + jsonBytes({ ...rest, transform: unnamed }),
      names: nameBytes(object) + (by === 'sourceId' ? 0 : nameBytes(by.column)),
      there: bySource.get(object),
    };
  };

  const shares = new Map(all.flatMap(({ placed }) => placed.map((one) => [one, sharesOf(one)])));
  const sizes = new Map(all.map((one) => [one, jsonBytes(toObject({ ...one, placed: [] }))]));
  const add = (to: Proposed, bytes: number) => sizes.set(to, (sizes.get(to) ?? 0) + bytes);
  const count = (from: Proposed, entry: Placed, sign: 1 | -1) => {
    const share = shares.get(entry);
    if (share === undefined) return;
    add(from, sign * share.own);
    if (share.there !== undefined) add(share.there, sign * share.names);
  };
  for (const one of all) for (const entry of one.placed) count(one, entry, 1);

  // The last field has no comma after it, nor has the last object.
  const sizeOf = (one: Proposed) => (sizes.get(one) ?? 0) - (one.placed.length > 0 ? 1 : 0);
  const empty = jsonBytes(toPlan([]));
  return {
    total: () => all.reduce((sum, one) => sum + sizeOf(one) + 1, empty) - (all.length > 0 ? 1 : 0),
    largest: () => {
      let largest: Proposed | undefined;
      for (const one of all) {
        if (largest === undefined || sizeOf(one) >= sizeOf(largest)) largest = one;
      }
      return largest;
    },
    drop: (from, entry) => {
      from.placed.splice(from.placed.indexOf(entry), 1);
      count(from, entry, -1);
    },
  };
}

/**
 * Takes fields away until the plan fits its limit of bytes, each from the object that takes the
 * most at that moment: the one with its largest map first, then its last one. An object without
 * fields that is still the largest is too large by its names and goes whole, and with it every
 * reference to it.
 */
function fitBytes(all: Proposed[]): void {
  const sizes = measure(all);
  const maps = new Map(all.map((one) => [one, byMapSize(one.placed)]));
  while (sizes.total() > LIMITS.bytes) {
    const largest = sizes.largest();
    if (largest === undefined) return;
    const entry = maps.get(largest)?.shift() ?? largest.placed.at(-1);
    if (entry !== undefined) {
      sizes.drop(largest, entry);
      continue;
    }
    all.splice(all.indexOf(largest), 1);
    for (const from of all) {
      for (const other of [...from.placed]) {
        const { transform } = other.field;
        if (transform.kind !== 'reference' || transform.object !== largest.table.name) continue;
        other.column.question = 'reference_unresolved';
        sizes.drop(from, other);
      }
    }
  }
}

/** The fields with a map, the largest map first. */
function byMapSize(placed: readonly Placed[]): Placed[] {
  return placed
    .flatMap((entry) => {
      const { transform } = entry.field;
      return 'map' in transform ? [{ entry, size: jsonBytes(transform.map) }] : [];
    })
    .sort((a, b) => b.size - a.size)
    .map(({ entry }) => entry);
}

// ---- O9: what is open

function openColumns(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  { columns, sourceId, placed }: Proposed,
): OpenItem[] {
  const fieldOf = new Map(placed.map(({ column, field }) => [column.profile, field]));
  const columnOf = new Map(columns.map((column) => [column.profile, column]));
  const currencies = new Set(placed.flatMap(({ field }) => currencyColumn(field) ?? []));
  return profiles.flatMap((profile): OpenItem[] => {
    if (profile.kind === 'empty') return [];
    const item = (kind: Exclude<OpenItem['kind'], 'type_unknown'>): OpenItem[] => [
      { kind, table: table.name, column: profile.name },
    ];
    const field = fieldOf.get(profile);
    if (field !== undefined) {
      const isDate = field.transform.kind === 'date' || field.transform.kind === 'dateTime';
      const isOpen = isDate && (profile.format?.dateAlternatives?.length ?? 0) > 1;
      return isOpen ? item('date_order') : [];
    }
    const column = columnOf.get(profile);
    if (column === undefined) return item('column_unmatched');
    if (column === sourceId || currencies.has(column.name)) return [];
    return item(column.question);
  });
}

/**
 * The plan the rules can make of some tables, and what they leave open for the AI and the person,
 * in the order of the tables and their columns. The plan passes `planSchema` and has no error in
 * `planIssues`. `profiles` are those of `detectColumns` for the same table.
 *
 * `types` gives tables their type, by table name: such a table is not ranked, and everything else
 * goes on as if the rules had found that type. A `typeKey` that is no target is never replaced by
 * a ranked type: the table is open, with what was given.
 */
export function proposePlan(input: {
  tables: { table: SourceTable; profiles: ColumnProfile[] }[];
  targets: TargetType[];
  dictionary: Dictionary;
  hints?: ProposeHints;
  types?: GivenTypes;
}): { plan: IntakePlan; open: OpenItem[] } {
  const { tables, dictionary } = input;
  const hints = readHints(input.hints);
  const targets = firstOfEachKey(input.targets).map((target) => ({
    ...target,
    fields: firstOfEachKey(target.fields),
  }));
  const byKey = new Map(targets.map((target) => [target.key, target]));
  const names = new Set(['']); // a plan names no table without a name, and each name once
  const all: Proposed[] = [];
  const known = newKnown();
  const results = tables.map(({ table, profiles }) => {
    const isNew = !names.has(table.name);
    names.add(table.name);
    const said = givenType(input.types, table.name, byKey);
    if (said !== null && 'given' in said) return { table, profiles, given: said.given };
    if (!isNew || all.length === LIMITS.objects) return { table, profiles };
    const target = said?.target ?? byKey.get(typeOf(profiles, targets, dictionary, known) ?? '');
    if (target === undefined) return { table, profiles };
    const proposed = proposeTable(table, profiles, target, dictionary, hints, known);
    all.push(proposed);
    return { table, profiles, proposed };
  });
  placeFields(all);
  fitBytes(all);
  const kept = new Set(all);
  const open = results.flatMap(({ table, profiles, proposed, given }): OpenItem[] =>
    proposed !== undefined && kept.has(proposed)
      ? openColumns(table, profiles, proposed)
      : [{ kind: 'type_unknown', table: table.name, ...(given !== undefined && { given }) }],
  );
  return { plan: toPlan(all), open };
}
