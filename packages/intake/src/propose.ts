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
import {
  currenciesOf,
  dateReadings,
  dateTimeReadings,
  headerCurrency,
  NUMBER_FORMATS,
  readDecimal,
  saysScale,
  splitMark,
} from './shapes.ts';
import type { SourceTable } from './table.ts';
import { applyTransform, findOption } from './transforms.ts';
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

/** What the header and the cells say of a column, before it is held against a type. */
type NamedColumn = Pick<Column, 'position' | 'name' | 'profile' | 'concepts'>;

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

/** The entry of every different text, null when there are too many or one is too long. */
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
  // `planSchema` drops a key `__proto__`; `other: 'new'` gives that text the same option.
  return Object.fromEntries([...entries.values()].filter(([text]) => text !== '__proto__'));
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
  /** The cells were held against the signs of the numbers before, maybe as a person said them. */
  isSignsJudged?: boolean;
}

/** The column that holds the currency of a table's amounts, if any. */
interface TableCurrency {
  column: NamedColumn | undefined;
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
  const hold = (signs: Signs) => context.isSignsJudged || signsHold(signs, table, position);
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
      if (signs === null || !hold(signs)) return null;
      return { kind: 'number', ...signs };
    }
    case 'money': {
      const signs = numberSigns(format);
      const currency = signs && currencyOf(position, profile, signs, context);
      if (signs === null || currency === null) return null;
      return hold(signs) ? { kind: 'money', ...signs, currency } : null;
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
function tableCurrency(columns: readonly NamedColumn[], cells: Context['cells']): TableCurrency {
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
function findSourceId<C extends NamedColumn>(
  columns: readonly C[],
  cells: Context['cells'],
): C | undefined {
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

/** The columns with data and a header; a repeated one means its first column. */
function namedColumns(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  dictionary: Dictionary,
  known: Known,
): NamedColumn[] {
  const positions = new Map<string, number>();
  table.columns.forEach((name, at) => {
    if (name !== '' && !positions.has(name)) positions.set(name, at);
  });
  return profiles.flatMap((profile) => {
    const { name, kind, index } = profile;
    if (kind === 'empty' || positions.get(name) !== index) return [];
    return [{ position: index, name, profile, concepts: conceptsOf(name, dictionary, known) }];
  });
}

/**
 * The same, held against a type. Those with a header that is too long are matched as columns without
 * one, so that they take no field from another.
 */
function readColumns(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
  known: Known,
): Column[] {
  const named = profiles.map((profile) =>
    isTooLong(profile.name) ? { ...profile, name: '' } : profile,
  );
  const resolutions = resolveHeaders(named, target, dictionary, known);
  const resolutionOf = new Map(profiles.map((profile, p) => [profile, resolutions[p]]));
  return namedColumns(table, profiles, dictionary, known).flatMap((column): Column[] => {
    const resolution = resolutionOf.get(column.profile);
    if (resolution === undefined) return [];
    return [{ ...column, resolution, draft: null, question: 'column_unmatched' }];
  });
}

function proposeTable(
  table: SourceTable,
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
  hints: Hints,
  known: Known,
  ownId: string | null | undefined,
): Proposed {
  const cells = cellReader(table);
  const withHeader = readColumns(table, profiles, target, dictionary, known);
  const context: Context = { table, cells, hints, currency: tableCurrency(withHeader, cells) };
  const columns = withHeader.filter(({ name }) => !isTooLong(name));
  const fields = new Map(target.fields.map((field) => [field.key, field]));
  const sourceId =
    ownId === undefined ? findSourceId(columns, cells) : columns.find(({ name }) => name === ownId);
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

/** A table as a reference finds rows in it. */
interface Findable {
  columns: readonly NamedColumn[];
  cells: Context['cells'];
  sourceId: NamedColumn | undefined;
}

/** How a reference finds a row of `there`: by its id, or by the one column that has every value. */
function waysTo(
  there: Findable,
  from: Pick<Findable, 'cells'>,
  column: Pick<NamedColumn, 'position'>,
): OfKind<'reference'>['by'][] {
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
/** A reference of a plan, by the names of its two tables. */
type Reference = Readonly<{ from: string; to: string }>;

function edgesOf(references: readonly Reference[]): Edges {
  const edges: Edges = new Map();
  for (const { from, to } of references) edges.set(from, (edges.get(from) ?? new Set()).add(to));
  return edges;
}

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

function placeFields(all: readonly Proposed[], references: readonly Reference[]): void {
  const edges = edgesOf(references);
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
 *
 * `sourceIds` says of tables, by name, which column is the source's own id, null: none; of a table
 * that is not in it the rules find it. For who knows better, or knows that not all rows are here.
 * `references` are those that stand already, also between tables that are not here: one that would
 * close a circle with them stays open.
 */
export function proposePlan(input: {
  tables: { table: SourceTable; profiles: ColumnProfile[] }[];
  targets: TargetType[];
  dictionary: Dictionary;
  hints?: ProposeHints;
  types?: GivenTypes;
  sourceIds?: Readonly<Record<string, string | null>>;
  references?: readonly Reference[];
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
    const { sourceIds = {} } = input;
    const ownId = Object.hasOwn(sourceIds, table.name) ? sourceIds[table.name] : undefined;
    const proposed = proposeTable(table, profiles, target, dictionary, hints, known, ownId);
    all.push(proposed);
    return { table, profiles, proposed };
  });
  placeFields(all, input.references ?? []);
  fitBytes(all);
  const kept = new Set(all);
  const open = results.flatMap(({ table, profiles, proposed, given }): OpenItem[] =>
    proposed !== undefined && kept.has(proposed)
      ? openColumns(table, profiles, proposed)
      : [{ kind: 'type_unknown', table: table.name, ...(given !== undefined && { given }) }],
  );
  return { plan: toPlan(all), open };
}

// ---- the key of a new field, for who makes one outside a proposal

/**
 * The key a proposal gives a new field for the column at `position`: by its label, not one the type
 * has already; the one another table of the same type has when it is the same new field there, of the
 * same type and label; else the next free one. `target` may be a type that is new itself.
 *
 * With `table`, the table the field is for, no key that table has already is given a second time: leave
 * the field that goes out of the plan first. Without it the plan is taken as that of other tables.
 */
export function newFieldKey(input: {
  label: string;
  type: TargetField['type'];
  position: number;
  target: TargetType;
  plan: IntakePlan | null;
  table?: string;
}): string {
  const { type, position, target, plan, table } = input;
  const label = cut(input.label.trim(), LIMITS.label);
  const added: NewFields = new Map();
  const inObject = new Set<string>();
  for (const { source, target: to, fields } of plan?.objects ?? []) {
    if (('typeKey' in to ? to.typeKey : to.newType.key) !== target.key) continue;
    for (const field of fields) {
      if (!('newField' in field.to)) continue;
      const { key, ...own } = field.to.newField;
      if (source === table) inObject.add(key);
      else if (!added.has(key)) added.set(key, own);
    }
  }
  return newKey(keyFromLabel(label, position), { type, label }, target, added, inObject);
}

// ---- one field, as a person chose it

/** What a person says of how the values of a column are read; a member left out was not said. */
export interface FieldAnswers {
  dateFormat?: string | undefined;
  decimal?: '.' | ',' | undefined;
  thousands?: string | undefined;
  currency?: { fixed: string } | { column: string } | undefined;
  country?: string | undefined;
  zone?: string | undefined;
  trueValues?: readonly string[] | undefined;
  falseValues?: readonly string[] | undefined;
  /** What stands between the choices of a cell. */
  separator?: string | undefined;
  reference?: { table: string; by: 'sourceId' | { column: string } } | undefined;
}
/** What has to be said first; `options`: what stands between the choices of a cell. */
export type FieldAsk =
  | 'date_order'
  | 'signs'
  | 'currency'
  | 'country'
  | 'words'
  | 'options'
  | 'reference';
/** Why the column cannot fill the field, whatever is said. */
export type FieldCannot = 'type_not_supported' | 'too_many_values' | 'not_readable';
type NoField = { ask: FieldAsk } | { cannot: FieldCannot };
export type FieldProposal = { field: PlanField } | NoField;

const ask = (what: FieldAsk): NoField => ({ ask: what });
const cannot = (why: FieldCannot): NoField => ({ cannot: why });
const isNoField = (one: object): one is NoField => 'ask' in one || 'cannot' in one;

/** The texts of a column, each with how many cells hold it. */
type Texts = ReadonlyMap<string, number>;
function countTexts(texts: Iterable<string>): Texts {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  return counts;
}
/** How many cells hold a text that `reads`. */
function cellsThat(texts: Texts, reads: (text: string) => boolean): number {
  let cells = 0;
  for (const [text, count] of texts) if (reads(text)) cells += count;
  return cells;
}

/**
 * Whether the cells allow a reading that reads `reads` of them: when no other one reads more, and it
 * reads 95 % of those that any reading reads, the share by which `detectColumns` goes too.
 */
const isAllowed = (reads: number, most: number, any: number): boolean =>
  reads >= most && reads * 100 >= any * 95;

/** The column a person gives a field, and what they and the workspace say of it. */
interface AskedColumn {
  position: number;
  profile: ColumnProfile;
  texts: Texts;
  context: Context;
  answers: FieldAnswers;
}

const isValue = (transform: Transform, text: string): boolean => {
  const result = applyTransform(transform, text, {});
  return result !== null && 'value' in result;
};

/** The pattern of the dates: the one said, that of the profile, or the only one the cells allow. */
function dateFormatOf({ profile, texts, answers }: AskedColumn): string | NoField {
  const { dateFormat: said } = answers;
  const { date, dateAlternatives = [] } = profile.format ?? {};
  if (said === undefined) {
    if (dateAlternatives.length > 1) return ask('date_order');
    if (date !== undefined) return date;
  } else if (!isDateFormat(said)) {
    return ask('date_order');
  }

  const counts = new Map<string, number>();
  let any = 0;
  let reads = 0;
  const bySaid: Transform = { kind: 'date', format: said ?? '' };
  for (const [text, count] of texts) {
    const readings = [...dateReadings(text), ...dateTimeReadings(text)];
    const patterns = new Set(readings.map(({ pattern }) => pattern));
    for (const pattern of patterns) counts.set(pattern, (counts.get(pattern) ?? 0) + count);
    const isRead = said !== undefined && (patterns.has(said) || isValue(bySaid, text));
    if (isRead) reads += count;
    if (isRead || patterns.size > 0) any += count;
  }
  if (any === 0 && texts.size > 0) return cannot('not_readable');
  const most = Math.max(0, ...counts.values());
  if (said !== undefined) return isAllowed(reads, most, any) ? said : ask('date_order');
  const [best, second] = [...counts].flatMap(([pattern, n]) => (n === most ? [pattern] : []));
  const isProven = best !== undefined && second === undefined && isAllowed(most, most, any);
  return isProven ? best : ask('date_order');
}

/** The signs of the numbers: those said, those of the profile, or those the cells leave no doubt of. */
function signsOf(
  { profile, position, context, answers }: AskedColumn,
  amounts: Texts,
): Signs | NoField {
  const shown = numberSigns(profile.format);
  const isSaid = answers.decimal !== undefined || answers.thousands !== undefined;
  if (!isSaid && shown !== null) {
    return signsHold(shown, context.table, position) ? shown : ask('signs');
  }

  const readsWith = (signs: Signs) =>
    cellsThat(amounts, (text) => readDecimal(text, signs) !== null);
  const tries = NUMBER_FORMATS.map((signs) => ({ signs, reads: readsWith(signs) }));
  const most = Math.max(...tries.map(({ reads }) => reads));
  const any = cellsThat(amounts, (text) =>
    NUMBER_FORMATS.some((signs) => readDecimal(text, signs) !== null),
  );
  if (any === 0 && amounts.size > 0) return cannot('not_readable');
  if (isSaid) {
    const decimal = answers.decimal ?? shown?.decimal;
    // Who says the decimal sign the cells show does not have to say the other one too.
    const thousands =
      answers.thousands ?? (decimal === shown?.decimal ? shown?.thousands : undefined);
    const signs = numberSigns({ ...(decimal && { decimal }), ...(thousands && { thousands }) });
    return signs !== null && isAllowed(readsWith(signs), most, any) ? signs : ask('signs');
  }

  const best = tries.filter(({ reads }) => reads === most).map(({ signs }) => signs);
  const isAlike = [...amounts.keys()].every(
    (text) => new Set(best.map((signs) => readDecimal(text, signs))).size === 1,
  );
  // Of a column of numbers the profile would name the signs, if all of its cells agreed.
  const isNumber = profile.kind === 'number' || profile.kind === 'money';
  const isProven = !isNumber && amounts.size > 0 && isAlike && isAllowed(most, most, any);
  const [first] = best;
  return isProven && first !== undefined ? first : ask('signs');
}

/** Whether the amounts of the column can be in the currency a person says, by the marks beside them. */
function isCurrencyAllowed(
  transform: OfKind<'money'>,
  { position, texts, context: { table, hints } }: AskedColumn,
): boolean {
  const { currency } = transform;
  if ('fixed' in currency) {
    if (!isCurrency(currency.fixed)) return false;
    let amounts = 0;
    let unmarked = 0;
    const marked = new Map<string, number>(); // by each currency a mark can mean
    for (const [text, count] of texts) {
      const { amount, mark } = splitMark(text);
      if (readDecimal(amount, transform) === null) continue;
      amounts += count;
      if (mark === null) unmarked += count;
      else for (const code of currenciesOf(mark)) marked.set(code, (marked.get(code) ?? 0) + count);
    }
    const reads = unmarked + (marked.get(currency.fixed) ?? 0);
    return isAllowed(reads, unmarked + Math.max(0, ...marked.values()), amounts);
  }
  const at = currency.column === '' ? -1 : table.columns.indexOf(currency.column);
  if (at < 0 || at === position) return false;
  let amounts = 0;
  let reads = 0;
  for (const row of table.rows) {
    const text = textAt(row, position);
    if (text === '' || readDecimal(splitMark(text).amount, transform) === null) continue;
    amounts += 1;
    const result = applyTransform(transform, text, {
      currencyCell: textAt(row, at),
      ...(hints.currency !== undefined && { defaultCurrency: hints.currency }),
    });
    if (result !== null && !('issue' in result && result.issue === 'unknown_currency')) reads += 1;
  }
  return isAllowed(reads, reads, amounts);
}

function moneyOf(asked: AskedColumn): Transform | NoField {
  const { profile, position, texts, context, answers } = asked;
  // No plan can say that amounts are in thousands: read as they stand they are 1,000 times too small.
  if (saysScale(profile.name)) return cannot('not_readable');
  const amounts = new Map<string, number>();
  for (const [text, count] of texts) {
    const { amount } = splitMark(text);
    amounts.set(amount, (amounts.get(amount) ?? 0) + count);
  }
  const signs = signsOf(asked, amounts);
  if (isNoField(signs)) return signs;
  if (answers.currency !== undefined) {
    const said = answers.currency;
    const currency = 'fixed' in said ? { fixed: said.fixed } : { column: said.column };
    const transform = { kind: 'money' as const, ...signs, currency };
    return isCurrencyAllowed(transform, asked) ? transform : ask('currency');
  }
  const read = withSigns(profile, signs);
  const own = { ...context, isSignsJudged: true };
  return transformFor('money', undefined, position, read, own) ?? ask('currency');
}

/** The profile as if the cells had shown this pattern, these words or this separator. */
const withFormat = (
  profile: ColumnProfile,
  said: NonNullable<ColumnProfile['format']>,
): ColumnProfile => ({ ...profile, format: { ...profile.format, ...said } });
/** The same with these signs and no other one. */
function withSigns(profile: ColumnProfile, signs: Signs): ColumnProfile {
  const { decimal: _, thousands: __, ...others } = profile.format ?? {};
  return { ...profile, format: { ...others, ...signs } };
}

function phoneOf({ profile, position, texts, context, answers }: AskedColumn): Transform | NoField {
  const isNumber = (text: string) => text.replace(/\D/g, '').length >= 5;
  if (texts.size > 0 && ![...texts.keys()].some(isNumber)) return cannot('not_readable');
  const { country } = answers;
  const said = country === undefined ? undefined : readHints({ defaultCountry: country }).country;
  if (country !== undefined && said === undefined) return ask('country');
  const hints = { ...context.hints, ...(said !== undefined && { country: said }) };
  // A number that is none in this country is an issue of its row, as it is to the rules.
  return (
    transformFor('phone', undefined, position, profile, { ...context, hints }) ?? ask('country')
  );
}

function booleanOf({ profile, position, texts, context, answers }: AskedColumn) {
  if (answers.trueValues === undefined && answers.falseValues === undefined) {
    return transformFor('boolean', undefined, position, profile, context) ?? ask('words');
  }
  const trueValues = answers.trueValues ?? profile.format?.trueValues;
  const falseValues = answers.falseValues ?? profile.format?.falseValues;
  if (trueValues === undefined || falseValues === undefined) return ask('words');
  const wordsOf = (list: readonly string[]) =>
    new Set(list.map((word) => word.trim().toLowerCase()).filter((word) => word !== ''));
  const [yes, no] = [wordsOf(trueValues), wordsOf(falseValues)];
  const isWord = (text: string) => yes.has(text.toLowerCase()) || no.has(text.toLowerCase());
  const isBoth = [...yes].some((word) => no.has(word));
  if (isBoth || (texts.size > 0 && cellsThat(texts, isWord) === 0)) return ask('words');
  if (yes.size + no.size === 0) return ask('words');
  const words = withFormat(profile, { trueValues: [...trueValues], falseValues: [...falseValues] });
  return transformFor('boolean', undefined, position, words, context) ?? ask('words');
}

function choicesOf(
  type: 'choice' | 'multiChoice',
  options: Options | undefined,
  { profile, position, texts, context, answers }: AskedColumn,
): Transform | NoField {
  const isMany = type === 'multiChoice';
  const separator = isMany ? (answers.separator ?? profile.format?.separator) : undefined;
  if (separator !== undefined && (separator === '' || separator.length > LIMITS.separator)) {
    return ask('options');
  }
  const read = separator === undefined ? profile : withFormat(profile, { separator });
  const transform = transformFor(type, options, position, read, context);
  // `;` was only tried: with another sign between them there may be few.
  const none = (why: FieldCannot) =>
    isMany && separator === undefined ? ask('options') : cannot(why);
  if (transform === null) {
    const isLong = (text: string) =>
      (separator === undefined ? [text] : text.split(separator)).some(
        (piece) => piece.trim().length > LIMITS.label,
      );
    return none([...texts.keys()].some(isLong) ? 'not_readable' : 'too_many_values');
  }
  // One that alone is larger than a plan may be.
  return jsonBytes(transform) > LIMITS.bytes ? none('too_many_values') : transform;
}

/** The transform that fills a field of `type` from the column, or what is missing for it. */
function readAs(
  type: FieldType,
  options: Options | undefined,
  asked: AskedColumn,
): Transform | NoField {
  const { profile, position, texts, context, answers } = asked;
  const plain = (read = profile, own = context) => transformFor(type, options, position, read, own);
  switch (type) {
    case 'text':
    case 'longText':
      return plain() ?? cannot('not_readable');
    case 'email':
    case 'url':
    case 'user': {
      const transform = plain();
      const isRead =
        transform !== null &&
        (texts.size === 0 || [...texts.keys()].some((text) => isValue(transform, text)));
      return isRead ? transform : cannot('not_readable');
    }
    case 'phone':
      return phoneOf(asked);
    case 'number': {
      const signs = signsOf(asked, texts);
      if (isNoField(signs)) return signs;
      const own = { ...context, isSignsJudged: true };
      return plain(withSigns(profile, signs), own) ?? ask('signs');
    }
    case 'money':
      return moneyOf(asked);
    case 'date':
    case 'dateTime': {
      const date = dateFormatOf(asked);
      if (typeof date !== 'string') return date;
      const zone = readHints({ ...(answers.zone !== undefined && { zone: answers.zone }) }).zone;
      const hints = { ...context.hints, ...(zone !== undefined && { zone }) };
      return plain(withFormat(profile, { date }), { ...context, hints }) ?? cannot('not_readable');
    }
    case 'boolean':
      return booleanOf(asked);
    case 'choice':
    case 'multiChoice':
      return choicesOf(type, options, asked);
    default:
      return cannot('type_not_supported');
  }
}

/** A table a person's choice is held against. */
interface AskedTable {
  table: SourceTable;
  /** Of all its columns. */
  profiles: ColumnProfile[];
  /**
   * The column the plan has as the source's own id, null: none; left out: as the rules find it. A
   * reference finds a record by the own id only where the plan has one.
   */
  sourceId?: string | null | undefined;
}

function findableOf(
  { table, profiles, sourceId }: AskedTable,
  dictionary: Dictionary,
  known: Known,
): Findable {
  const cells = cellReader(table);
  const columns = namedColumns(table, profiles, dictionary, known).filter(
    ({ name }) => !isTooLong(name),
  );
  const ownId =
    sourceId === undefined
      ? findSourceId(columns, cells)
      : columns.find(({ name }) => name === sourceId);
  return { columns, cells, sourceId: ownId };
}

/**
 * The reference a person said, or the one the rules find; asked for in every other case, without a
 * word of why: the name they gave may be that of a table they are not to know of.
 */
function referenceOf(
  input: Pick<Parameters<typeof proposeField>[0], 'tables' | 'types' | 'references' | 'isWhole'>,
  source: string,
  { position, answers }: Pick<AskedColumn, 'position' | 'answers'>,
  { referenceTo }: Pick<TargetField, 'referenceTo'>,
  findable: (one: AskedTable) => Findable,
): Transform | NoField {
  const { tables, types, isWhole } = input;
  const isOfType = ({ table: { name } }: AskedTable) =>
    referenceTo !== undefined && Object.hasOwn(types, name) && types[name] === referenceTo;
  const candidates = tables.filter(isOfType);
  const own = tables.find(({ table }) => table.name === source);
  if (own === undefined) return ask('reference');
  const from = findable(own);
  /** Whether these ids each mean one record, and one of the values is among them. */
  const tellsApart = (ids: Cells): boolean => {
    const { values } = from.cells(position);
    return ids.allDistinct && (values.size === 0 || [...values].some((id) => ids.values.has(id)));
  };

  let found: Pick<OfKind<'reference'>, 'object' | 'by'>[] = [];
  const said = answers.reference;
  if (said !== undefined) {
    const there = candidates.find(({ table }) => table.name === said.table);
    const { cells, sourceId } = there === undefined ? from : findable(there);
    const at =
      said.by === 'sourceId'
        ? (sourceId?.position ?? -1)
        : (there?.table.columns.indexOf(said.by.column) ?? -1);
    const isThere = at >= 0 && !(there === own && at === position);
    if (there !== undefined && isThere && (!isWhole || tellsApart(cells(at)))) {
      const by = said.by === 'sourceId' ? said.by : { column: said.by.column };
      found = [{ object: there.table.name, by }];
    }
  } else if (isWhole) {
    const column = from.columns.find((one) => one.position === position) ?? { position };
    found = candidates.flatMap((there) =>
      waysTo(findable(there), from, column).map((by) => ({ object: there.table.name, by })),
    );
  }

  const [only] = found;
  if (only === undefined || found.length > 1) return ask('reference');
  const edges = edgesOf(input.references);
  const isCircle = only.object !== source && leadsTo(edges, only.object, source);
  return isCircle ? ask('reference') : { kind: 'reference', ...only };
}

/**
 * How the values of one column are read for the field a person gives it: as `proposePlan` reads them
 * for the same field, or what has to be said first (`ask`), or why it cannot be (`cannot`). What was
 * said (`answers`) goes before what the profile shows, but the cells judge it: an order of day and
 * month, a sign or a currency they rule out is asked again.
 *
 * - `tables`: the table of the column, with the profiles of all its columns, for amounts take their
 *   currency from others; for a reference the tables it may lead to as well. `types`: their types.
 * - `references`: from which table to which the plan refers already, without this field.
 * - `isWhole`: every row of the tables is here. If not no reference is found by itself, and one that
 *   was said is not judged by the rows.
 * - A header with two readings of its dates is always a question, where `proposePlan` takes the first
 *   and leaves it open. `to` stands in the field as it was given, the key of a new field too.
 */
export function proposeField(input: {
  tables: readonly AskedTable[];
  table: string;
  column: string;
  target: TargetType;
  to: PlanField['to'];
  types: GivenTypes;
  dictionary: Dictionary;
  hints?: ProposeHints;
  references: readonly Reference[];
  isWhole: boolean;
  answers?: FieldAnswers | undefined;
}): FieldProposal {
  const { tables, column: name, target, to, dictionary, answers = {} } = input;
  const own = tables.find(({ table }) => table.name === input.table);
  const position = own === undefined || name === '' ? -1 : own.table.columns.indexOf(name);
  const profile = own?.profiles.find(({ index }) => index === position);
  if (own === undefined || profile === undefined) return cannot('not_readable');
  let wanted: Pick<TargetField, 'type' | 'options' | 'referenceTo' | 'concepts'> | undefined;
  if ('fieldKey' in to) {
    wanted = target.fields.find(({ key, writable }) => key === to.fieldKey && writable);
  } else {
    wanted = { type: 'newField' in to ? to.newField.type : 'user' };
  }
  if (wanted === undefined) return cannot('type_not_supported');

  const known = newKnown();
  const { table } = own;
  let transform: Transform | NoField;
  if (wanted.type === 'reference' && 'fieldKey' in to) {
    const read = new Map<AskedTable, Findable>();
    const findable = (one: AskedTable) => {
      const seen = read.get(one) ?? findableOf(one, dictionary, known);
      read.set(one, seen);
      return seen;
    };
    transform = referenceOf(input, table.name, { position, answers }, wanted, findable);
  } else {
    const cells = cellReader(table);
    const withHeader = namedColumns(table, own.profiles, dictionary, known);
    const context: Context = {
      table,
      cells,
      hints: readHints(input.hints),
      currency: tableCurrency(withHeader, cells),
    };
    const texts = countTexts(textsOf(table, position));
    const asked: AskedColumn = { position, profile, texts, context, answers };
    transform = readAs(wanted.type, wanted.options, asked);
  }
  if (isNoField(transform)) return transform;
  const isBirthday =
    wanted.concepts?.includes(BIRTHDAY) || conceptsOf(name, dictionary, known).has(BIRTHDAY);
  if (isBirthday && hasShortYear(transform)) return cannot('not_readable');
  return { field: { to, from: { column: name }, transform, onError: 'skip_value' } };
}
