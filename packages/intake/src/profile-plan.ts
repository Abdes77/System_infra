// From a profile and an export it recognised to a plan that can be applied as it is, and to the
// list of what a person still has to settle (design part 40, 14.3 and M15). The profile says what
// each column it knows becomes; what only the file or the workspace knows is filled in here; the
// rules of `proposePlan` see only what no profile table or alias group names. No column with data
// and no table is dropped unseen. Nothing of the input is changed, and names are looked up in Maps.
import { isCurrency, isTimeZone } from '@erp/money';
import { type CountryCode, isSupportedCountry } from 'libphonenumber-js';
import { isDateFormat } from './date-format.ts';
import { MAX_NAME, normalizeHeader } from './headers.ts';
import { jsonBytes, LIMITS, planIssues, THOUSANDS } from './plan.ts';
import type { Profile, ProfileTable } from './profile.ts';
import { groupHeaders, type ProfileMatch } from './profile-match.ts';
import { proposePlan, UNSENT } from './propose.ts';
import { readDecimal, splitMark } from './shapes.ts';
import type { SourceTable } from './table.ts';
import { findOption } from './transforms.ts';
import type {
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

type RecordTable = Extract<ProfileTable, { object: PlanObject }>;
type OfKind<K extends Transform['kind']> = Extract<Transform, { kind: K }>;
type Override = NonNullable<RecordTable['override']>[number];

/** The most combinations of an overriding choice. */
const MAX_COMBINATIONS = 500;
const COMBINED = ' | ';
/** How many words of a column are looked at for the spelling of the words of a map. */
const MAX_WORDS = 200;
const MAX_KEY = 40;

interface Entry {
  table: SourceTable;
  profiles: ColumnProfile[];
}

/** An entry whose columns are looked up by their header; of a header that repeats, the first. */
interface Indexed extends Entry {
  positions: Map<string, number>;
  byColumn: Map<string, ColumnProfile>;
}

/** A table that becomes an object of the plan. */
interface Draft extends Indexed {
  type: TargetType;
  object: PlanObject;
  /** Columns that would have filled a reference nothing can resolve. */
  unresolved: Set<string>;
}

/** A table of the export that a profile table with an object recognised. */
interface Recognised extends Draft {
  profileTable: RecordTable;
  /** The real header of each alias group that the table has. */
  headers: Map<string, string>;
}

interface Hints {
  country: string | undefined;
  currency: string | undefined;
  zone: string | undefined;
  allowNewFields: boolean;
}

/** What the placing of every field looks up. */
interface Context {
  targets: TargetType[];
  hints: Hints;
  /** The recognised objects by the id of their profile table. */
  byTable: Map<string, Recognised[]>;
  /** How many tables of the export each profile table recognised, those without an object too. */
  parts: Map<string, number>;
  /** By source, the sources its references lead to. */
  edges: Map<string, Set<string>>;
  /** By type and key, what the first use of a new field said of it. */
  newFields: Map<string, string>;
}

/** The hints that can be used; an invalid one counts as absent. */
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

/** The first of each key. */
function byKey<T extends { key: string }>(items: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) if (item.key !== '' && !out.has(item.key)) out.set(item.key, item);
  return out;
}

// ---- names of a plan's parts

/** The key of a field in `AppliedRow.values`. */
function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

function sourceColumns(from: PlanField['from']): string[] {
  if ('column' in from) return [from.column];
  return 'columns' in from ? from.columns : [];
}

/** The column of the field's own table that holds the currency of its amounts. */
function currencyColumn({ transform }: PlanField): string[] {
  if (transform.kind !== 'money' || 'fixed' in transform.currency) return [];
  return [transform.currency.column];
}

// ---- the columns of a table

function indexed({ table, profiles }: Entry): Indexed {
  const positions = new Map<string, number>();
  table.columns.forEach((header, at) => {
    if (!positions.has(header)) positions.set(header, at);
  });
  const byColumn = new Map<string, ColumnProfile>();
  for (const profile of profiles) {
    const header = table.columns[profile.index];
    if (header === undefined || positions.get(header) !== profile.index) continue;
    if (!byColumn.has(header)) byColumn.set(header, profile);
  }
  return { table, profiles, positions, byColumn };
}

const positionOf = ({ positions }: Indexed, header: string) => positions.get(header) ?? -1;

const isEmptyColumn = ({ byColumn }: Indexed, header: string) =>
  byColumn.get(header)?.kind === 'empty';

/** What is no text is empty, as for `detectColumns`. */
function cellText(row: SourceTable['rows'][number], at: number): string {
  const cell: unknown = row[at];
  return typeof cell === 'string' ? cell.trim() : '';
}

// ---- rule 4: what only the file or the workspace knows

interface Signs {
  decimal: '.' | ',';
  thousands?: string | undefined;
}

/** How many cells of a column hold a number written with these signs. */
function readsWith({ table }: Entry, at: number, { decimal, thousands }: Signs): number {
  const format = { decimal, ...(thousands !== undefined && { thousands }) };
  return table.rows.filter((row) => readDecimal(splitMark(cellText(row, at)).amount, format))
    .length;
}

/**
 * The signs the file writes, where it leaves no doubt; else the profile's. Whole numbers read with
 * either decimal sign and `detectColumns` calls them `.`: the other sign must read more cells of
 * the whole column than the profile's, or a later `1.200` would be 1.2 instead of 1200.
 */
function signs<T extends Signs>(entry: Entry, transform: T, profile: ColumnProfile | undefined): T {
  if (profile?.kind !== 'number' && profile?.kind !== 'money') return transform;
  const { decimal, thousands } = profile.format ?? {};
  if (decimal === undefined) return transform;
  const usable = thousands !== undefined && thousands !== decimal && THOUSANDS.has(thousands);
  if (decimal === transform.decimal) return usable ? { ...transform, thousands } : transform;
  const { thousands: _, ...rest } = transform;
  const found = { ...rest, decimal, ...(usable && { thousands }) } as T;
  const at = profile.index;
  return readsWith(entry, at, found) > readsWith(entry, at, transform) ? found : transform;
}

/**
 * The pattern of a date column: the profile's, unless the cells say another. Where they allow
 * several, the profile's if it is one of them, else the first of them.
 */
function dateFormat(format: string, profile: ColumnProfile | undefined): string {
  const { date, dateAlternatives = [] } = profile?.format ?? {};
  if (dateAlternatives.length > 1 && dateAlternatives.includes(format)) return format;
  return date !== undefined && isDateFormat(date) ? date : format;
}

/** The transform of a field with its open values filled; null when one of them cannot be. */
function fill(entry: Recognised, field: PlanField, hints: Hints): Transform | null {
  const { transform, from } = field;
  const [first] = sourceColumns(from).flatMap((group) => entry.headers.get(group) ?? []);
  const profile = first === undefined ? undefined : entry.byColumn.get(first);
  switch (transform.kind) {
    case 'phone':
      if (transform.defaultCountry !== undefined || hints.country === undefined) return transform;
      return { ...transform, defaultCountry: hints.country };
    case 'number':
      return signs(entry, transform, profile);
    case 'money': {
      const { currency } = transform;
      const header = 'column' in currency ? entry.headers.get(currency.column) : undefined;
      if (header !== undefined)
        return signs(entry, { ...transform, currency: { column: header } }, profile);
      const fixed = ('fixed' in currency && currency.fixed) || hints.currency;
      if (fixed === undefined) return null;
      return signs(entry, { ...transform, currency: { fixed } }, profile);
    }
    case 'date':
      return { ...transform, format: dateFormat(transform.format, profile) };
    case 'dateTime': {
      const zone = transform.zone || hints.zone;
      const format = dateFormat(transform.format, profile);
      return zone === undefined ? null : { ...transform, format, zone };
    }
    default:
      return transform;
  }
}

// ---- rule 5: options the workspace no longer has

/**
 * The words of a column that may be one of `wanted`, each once and in the order of the rows, by their
 * normalized form: the first `MAX_WORDS`. A column of a thousand other texts costs next to nothing,
 * since a form begins with the letter or digit its text begins with.
 */
function writtenWords(
  entry: Indexed,
  columns: readonly string[],
  wanted: readonly string[],
  separator: string | undefined,
): Map<string, string[]> {
  const words = new Map<string, string[]>();
  const [column] = columns;
  if (columns.length !== 1 || column === undefined) return words;
  const at = positionOf(entry, column);
  const beginnings = new Set(wanted.map((word) => normalizeHeader(word).charAt(0)));
  const seen = new Set(['']);
  let looked = 0;
  for (const row of entry.table.rows) {
    const cell = cellText(row, at);
    for (const piece of separator === undefined ? [cell] : cell.split(separator)) {
      const text = piece.trim();
      // What is too long for the label of an option is no spelling of one.
      if (text.length > LIMITS.label || seen.has(text)) continue;
      seen.add(text);
      const first = text.charAt(0).toLowerCase();
      if (/^[a-z0-9]$/.test(first) && !beginnings.has(first)) continue;
      if (looked === MAX_WORDS) return words;
      looked += 1;
      const form = normalizeHeader(text);
      const same = words.get(form);
      if (same) same.push(text);
      else words.set(form, [text]);
    }
  }
  return words;
}

/** The word of the column as it is written there, for a word of a profile's map. */
function asWritten(written: ReadonlyMap<string, readonly string[]>, word: string): string {
  const probe: Record<string, OptionRef> = Object.fromEntries([[word, { newOption: word }]]);
  // What `findOption` takes for one word has one normalized form.
  const same = written.get(normalizeHeader(word)) ?? [];
  return same.find((text) => findOption(probe, text) !== null) ?? word;
}

/** A map whose options all exist; a missing one becomes a new option with the source's word. */
function existingOptions(
  entry: Indexed,
  columns: readonly string[],
  transform: OfKind<'choice' | 'multiChoice'>,
  field: TargetField | undefined,
): OfKind<'choice' | 'multiChoice'> {
  const options = new Set(field?.options?.map(({ id }) => id));
  const separator = transform.kind === 'multiChoice' ? transform.separator : undefined;
  const isGone = (ref: OptionRef) => 'optionId' in ref && !options.has(ref.optionId);
  const entries = Object.entries(transform.map);
  const gone = entries.flatMap(([word, ref]) => (isGone(ref) ? [word] : []));
  if (gone.length === 0) return transform;
  const written = writtenWords(entry, columns, gone, separator);
  const map = entries.flatMap(([word, ref]): [string, OptionRef][] => {
    if (!isGone(ref)) return [[word, ref]];
    const newOption = asWritten(written, word);
    const isOption = newOption !== '' && newOption.length <= LIMITS.label;
    return isOption ? [[word, { newOption }]] : [];
  });
  return { ...transform, map: Object.fromEntries(map) };
}

// ---- rule 3: a further column that decides a choice

/** The words of an override as a map; words that are equal and mean two options decide nothing. */
function overrideWords({ map }: Override): Record<string, OptionRef> {
  const meant = new Map<string, Set<string>>();
  for (const [word, id] of Object.entries(map)) {
    const form = normalizeHeader(word);
    meant.set(form, (meant.get(form) ?? new Set()).add(id));
  }
  return Object.fromEntries(
    Object.entries(map)
      .filter(([word]) => meant.get(normalizeHeader(word))?.size === 1)
      .map(([word, optionId]) => [word, { optionId }]),
  );
}

interface Deciding {
  at: number;
  words: Record<string, OptionRef>;
}

/**
 * The option of one combination of cells: the first is the field's own, the rest decide it. `'none'`:
 * no option is meant, the own cell is blank and no other decides. `null`: one is meant and is lost.
 */
function answer(
  cells: readonly string[],
  deciding: readonly Deciding[],
  own: Record<string, OptionRef>,
  options: ReadonlySet<string>,
): OptionRef | 'none' | null {
  const word = cells[0] ?? '';
  const ownWord = word !== '' && word.length <= LIMITS.label ? { newOption: word } : null;
  for (const { at, words } of deciding) {
    const cell = cells[at] ?? '';
    const ref = cell === '' ? null : findOption(words, cell);
    if (ref !== null) return 'optionId' in ref && options.has(ref.optionId) ? ref : ownWord;
  }
  return word === '' ? 'none' : (findOption(own, word) ?? ownWord);
}

/**
 * One choice over the field's column and those that override it; null with too many combinations or
 * with more text in them than a plan holds, signs that stand for several written out.
 */
function combined(
  entry: Recognised,
  column: string,
  transform: OfKind<'choice'>,
  overrides: readonly Override[],
  field: TargetField | undefined,
): Pick<PlanField, 'from' | 'transform'> | null {
  const columns = [column];
  const deciding = overrides.flatMap((override): Deciding[] => {
    const header = entry.headers.get(override.by);
    if (header === undefined) return [];
    let at = columns.indexOf(header);
    if (at < 0) at = columns.push(header) - 1;
    return [{ at, words: overrideWords(override) }];
  });
  if (deciding.length === 0) return { from: { column }, transform };

  const positions = columns.map((header) => positionOf(entry, header));
  const options = new Set(field?.options?.map(({ id }) => id));
  const seen = new Set<string>();
  const answers = new Map<string, OptionRef | 'none'>();
  const doubtful = new Set<string>();
  let length = 0;
  for (const row of entry.table.rows) {
    const cells = positions.map((at) => cellText(row, at));
    const key = cells.filter((cell) => cell !== '').join(COMBINED);
    const combination = JSON.stringify(cells);
    if (key === '' || seen.has(combination)) continue;
    if (seen.size === MAX_COMBINATIONS) return null;
    seen.add(combination);
    // First as it is: written out, the longest texts are longer than a text can be.
    if (length + key.length > LIMITS.bytes) return null;
    length += key.normalize('NFKD').length;
    if (length > LIMITS.bytes) return null;
    // No plan is proposed with the key `__proto__` (`UNSENT` in `propose.ts`): its rows get an issue.
    const ref = key === UNSENT ? null : answer(cells, deciding, transform.map, options);
    const first = answers.get(key);
    if (ref === null || (first && JSON.stringify(first) !== JSON.stringify(ref))) doubtful.add(key);
    else answers.set(key, ref);
  }
  // `findOption` also finds a key by its normalized form, so no key of a doubtful form may stay.
  const forms = new Set([...doubtful].map(normalizeHeader));
  const blank = new Set(
    [...answers].flatMap(([key, ref]) => (ref === 'none' ? [normalizeHeader(key)] : [])),
  );
  const map = [...answers].flatMap(([key, ref]): [string, OptionRef][] => {
    if (ref === 'none') return [];
    const form = normalizeHeader(key);
    if (blank.has(form)) doubtful.add(key);
    const isLost = doubtful.has(key) || forms.has(form);
    return isLost ? [] : [[key, ref]];
  });
  // A row without a word is no fault, but the plan can say so only of every key without an entry:
  // beside a lost combination an issue too many is better than one too few.
  const other = blank.size > 0 && doubtful.size === 0 ? 'empty' : 'error';
  return {
    from: { columns, join: COMBINED },
    transform: { kind: 'choice', map: Object.fromEntries(map), other },
  };
}

// ---- new keys

const suffixed = (base: string, n: number) =>
  n === 1 ? base : `${base.slice(0, MAX_KEY - `_${n}`.length).replace(/_$/, '')}_${n}`;

type NewField = Extract<PlanField['to'], { newField: unknown }>['newField'];

/** What two uses of one new key of a type must agree on. */
const saidOf = ({ type, label }: NewField, referenceTo: string | undefined) =>
  JSON.stringify([type, label, referenceTo ?? null]);

/**
 * Where a new field goes: into the field of the workspace that has its key and type, else into the
 * first key that no field of the workspace, no other field of the object and no other use has.
 */
function placeNew(
  context: Context,
  type: TargetType,
  wanted: NewField,
  referenceTo: string | undefined,
  reserved: ReadonlySet<string>,
): PlanField['to'] {
  const fields = byKey(type.fields);
  for (let n = 1; ; n++) {
    const key = suffixed(wanted.key, n);
    if (n > 1 && reserved.has(key)) continue;
    const existing = fields.get(key);
    if (existing) {
      if (existing.type === wanted.type) return { fieldKey: key };
      continue;
    }
    const said = context.newFields.get(JSON.stringify([type.key, key]));
    if (said === undefined || said === saidOf(wanted, referenceTo)) {
      return { newField: { ...wanted, key } };
    }
  }
}

function remember(context: Context, type: TargetType, to: PlanField['to'], referenceTo?: string) {
  if (!('newField' in to)) return;
  const key = JSON.stringify([type.key, to.newField.key]);
  context.newFields.set(key, saidOf(to.newField, referenceTo));
}

// ---- rule 2: whether a field of the profile is usable in this file

function leadsTo(edges: Context['edges'], from: string, to: string): boolean {
  const seen = new Set([from]);
  // A Set visits what is added while it is walked, each entry once.
  for (const source of seen) {
    if (source === to) return true;
    for (const next of edges.get(source) ?? []) seen.add(next);
  }
  return false;
}

/** The one object a reference of the profile can point at, with the column it is found by. */
function referenced(
  context: Context,
  from: Recognised,
  transform: OfKind<'reference'>,
): { there: Recognised; transform: Transform } | null {
  const found = context.byTable.get(transform.object) ?? [];
  const [there] = found;
  if (there === undefined || context.parts.get(transform.object) !== 1) return null;
  const object = there.table.name;
  if (object !== from.table.name && leadsTo(context.edges, object, from.table.name)) return null;
  if (transform.by === 'sourceId') {
    if (there.object.sourceId === undefined) return null;
    return { there, transform: { ...transform, object } };
  }
  const column = there.headers.get(transform.by.column);
  return column === undefined
    ? null
    : { there, transform: { ...transform, object, by: { column } } };
}

/**
 * Whether `planIssues` accepts a field of an object by itself. It is given only the columns and the
 * field of the workspace that this one field names: it is asked for every field of every table.
 */
function isAccepted(draft: Recognised, field: PlanField, there: Recognised | undefined): boolean {
  const alone = (of: Draft, fields: PlanField[]): PlanObject => ({
    ...of.object,
    match: { by: 'link' },
    fields,
  });
  const others = there && there !== draft ? [there] : [];
  const objects = [alone(draft, [field]), ...others.map((other) => alone(other, []))];
  const { transform } = field;
  const by = transform.kind === 'reference' && transform.by !== 'sourceId' ? transform.by : null;
  const named = [
    ...sourceColumns(field.from),
    ...currencyColumn(field),
    ...(by ? [by.column] : []),
  ];
  const tables = [draft, ...others].map(({ table, object, positions }) => ({
    name: table.name,
    columns: [...named, object.sourceId].filter(
      (column): column is string => column !== undefined && positions.has(column),
    ),
  }));
  const key = valueKey(field.to);
  const targets = [
    { ...draft.type, fields: draft.type.fields.filter((known) => known.key === key) },
    ...others.map(({ type }) => ({ ...type, fields: [] })),
  ];
  const issues = planIssues({ version: 1, objects }, { tables, targets });
  return issues.every(({ level }) => level !== 'error');
}

/** The field of the plan that a field of the profile becomes here; null when it is not usable. */
function usable(
  context: Context,
  draft: Recognised,
  wanted: PlanField,
  overrides: readonly Override[],
  reserved: ReadonlySet<string>,
): PlanField | null {
  const columns = sourceColumns(wanted.from).flatMap((group) => draft.headers.get(group) ?? []);
  const [column] = columns;
  if (!('constant' in wanted.from) && column === undefined) return null;
  const from: PlanField['from'] =
    'constant' in wanted.from
      ? wanted.from
      : 'column' in wanted.from
        ? { column: column as string }
        : { columns, join: wanted.from.join };

  let transform = fill(draft, wanted, context.hints);
  if (transform === null) return null;
  let there: Recognised | undefined;
  if (transform.kind === 'reference') {
    const found = referenced(context, draft, transform);
    if (found === null) return null;
    ({ there, transform } = found);
  }
  if (transform.kind === 'user' && transform.by === 'email') {
    if (column !== undefined && draft.byColumn.get(column)?.kind !== 'email') return null;
  }

  const referenceTo = there?.type.key;
  const to =
    'newField' in wanted.to
      ? placeNew(context, draft.type, wanted.to.newField, referenceTo, reserved)
      : wanted.to;
  const fields = byKey(draft.type.fields);
  const existing = 'fieldKey' in to ? fields.get(to.fieldKey) : undefined;

  let source = { from, transform };
  const own = transform.kind === 'choice' && 'column' in from ? from.column : undefined;
  if (transform.kind === 'choice' || transform.kind === 'multiChoice') {
    source = { from, transform: existingOptions(draft, columns, transform, existing) };
  }
  if (own !== undefined && source.transform.kind === 'choice') {
    const over = combined(draft, own, source.transform, overrides, existing);
    if (over === null) return null;
    source = over;
  }

  if ('newField' in to) {
    const read = sourceColumns(source.from);
    if (read.length > 0 && read.every((header) => isEmptyColumn(draft, header))) return null;
    if (!context.hints.allowNewFields) return null;
  }
  const field: PlanField = { to, ...source, onError: wanted.onError };
  if (!isAccepted(draft, field, there)) return null;
  if (there && there !== draft) {
    const { name } = draft.table;
    context.edges.set(name, (context.edges.get(name) ?? new Set()).add(there.table.name));
  }
  remember(context, draft.type, to, referenceTo);
  return field;
}

/** Whether the workspace has the place a field of the profile fills, or may get it. */
function hasPlace({ hints }: Context, { type }: Draft, { to }: PlanField): boolean {
  if ('system' in to) return true;
  const existing = byKey(type.fields).get(valueKey(to));
  if (existing && ('fieldKey' in to || existing.type === to.newField.type))
    return existing.writable;
  return 'newField' in to && hints.allowNewFields;
}

/** The fields of a profile's object: of each `to` the first alternative that is usable. */
function placeProfileFields(context: Context, draft: Recognised): void {
  const { object, override = [] } = draft.profileTable;
  const alternatives = new Map<string, PlanField[]>();
  for (const field of object.fields) {
    const key = valueKey(field.to);
    alternatives.set(key, [...(alternatives.get(key) ?? []), field]);
  }
  // The keys the profile names and those its new fields got instead: `a…a_2` may be the second key
  // of two keys of 40 signs.
  const reserved = new Set(alternatives.keys());
  for (const [key, fields] of alternatives) {
    const overrides = override.filter(({ to }) => to === key);
    for (const wanted of fields) {
      if (draft.object.fields.length === LIMITS.fields) break;
      const field = usable(context, draft, wanted, overrides, reserved);
      if (field !== null) {
        draft.object.fields.push(field);
        reserved.add(valueKey(field.to));
        break;
      }
      if (wanted.transform.kind === 'reference' && hasPlace(context, draft, wanted)) {
        for (const group of sourceColumns(wanted.from)) {
          const header = draft.headers.get(group);
          if (header !== undefined) draft.unresolved.add(header);
        }
      }
    }
  }
}

// ---- rules 6 and 7: what no profile names

/** Adds a field the rules made, its new key held against everything already in the plan. */
function adopt(context: Context, draft: Draft, field: PlanField, taken: Set<string>): void {
  const { fields } = draft.object;
  if (fields.length === LIMITS.fields) return;
  let { to } = field;
  if ('newField' in to) {
    to = placeNew(context, draft.type, to.newField, undefined, taken);
    // The rules made a field the workspace does not have; an existing one is left to a person.
    if (!('newField' in to)) return;
  }
  const key = valueKey(to);
  if (taken.has(key)) return;
  taken.add(key);
  remember(context, draft.type, to);
  fields.push({ ...field, to });
}

/**
 * The columns no alias group names, through the rules: this table and only its type. The fields
 * the profile fills are held by columns of their own, so that the rules can take none of them.
 */
function proposeUnknown(
  context: Context,
  draft: Recognised,
  dictionary: Dictionary,
  hints: ProposeHints,
): void {
  const { table, profiles, type, headers } = draft;
  const known = new Set(headers.values());
  const unknown = profiles.filter(
    ({ name, kind }) =>
      kind !== 'empty' && !known.has(name) && name !== '' && name.length <= MAX_NAME,
  );
  if (unknown.length === 0) return;

  // Also when no amount of the profile is there: an unknown one would get the workspace's currency.
  const currencies = new Set(
    draft.profileTable.object.fields
      .flatMap(currencyColumn)
      .flatMap((group) => headers.get(group) ?? []),
  );
  const handed = profiles.filter(
    ({ name }) => currencies.has(name) || unknown.some((column) => column.name === name),
  );
  const taken = new Set(draft.object.fields.map(({ to }) => valueKey(to)));
  const fields = byKey(type.fields);
  const anchors = [...taken].map((key, n) => ({ key, header: `~profile anchor ${n + 1}` }));
  for (const { key, header } of anchors) {
    const field = fields.get(key);
    fields.set(key, {
      key,
      labels: [header, ...(field?.labels ?? [])],
      type: 'text',
      required: false,
      writable: true,
      indexed: false,
      ...(field?.concepts && { concepts: field.concepts }),
    });
  }

  const zone = draft.profileTable.object.fields.flatMap(({ transform }) =>
    transform.kind === 'dateTime' && transform.zone !== '' ? [transform.zone] : [],
  )[0];
  const { plan, open } = proposePlan({
    tables: [
      {
        table: { ...table, columns: [...table.columns, ...anchors.map(({ header }) => header)] },
        profiles: [
          ...handed,
          ...anchors.map(
            ({ header }, n): ColumnProfile => ({
              index: table.columns.length + n,
              name: header,
              filled: 1,
              distinct: 1,
              kind: 'text',
              confidence: 1,
              examples: [],
            }),
          ),
        ],
      },
    ],
    targets: [{ ...type, fields: [...fields.values()] }],
    dictionary,
    hints: { ...hints, ...(zone !== undefined && { zone }) },
    types: Object.fromEntries([[table.name, type.key]]),
  });

  const names = new Set(unknown.map(({ name }) => name));
  for (const item of open) {
    if (item.kind === 'reference_unresolved') draft.unresolved.add(item.column);
  }
  for (const field of plan.objects[0]?.fields ?? []) {
    const [column] = sourceColumns(field.from);
    if (column === undefined || !names.has(column)) continue;
    // By its own id the rules mean a column they chose, not the one the profile names.
    if (field.transform.kind === 'reference' && field.transform.by === 'sourceId') {
      draft.unresolved.add(column);
      continue;
    }
    adopt(context, draft, field, taken);
  }
}

/** Takes away every reference to an object that is not in the plan. */
function dropDangling(drafts: readonly Draft[]): void {
  const sources = new Set(drafts.map(({ object }) => object.source));
  for (const draft of drafts) {
    draft.object.fields = draft.object.fields.filter((field) => {
      const { transform, from } = field;
      if (transform.kind !== 'reference' || sources.has(transform.object)) return true;
      for (const column of sourceColumns(from)) draft.unresolved.add(column);
      return false;
    });
  }
}

/** The tables no profile table recognised, through the rules together, as far as there is room. */
function proposeOthers(
  context: Context,
  drafts: Draft[],
  others: readonly Entry[],
  dictionary: Dictionary,
  hints: ProposeHints,
): void {
  if (others.length === 0) return;
  const { plan, open } = proposePlan({
    // A header too long for a name stays open here too: the plan would hold it as it is written.
    tables: others.map(({ table, profiles }) => ({
      table,
      profiles: profiles.filter(({ name }) => name.length <= MAX_NAME),
    })),
    targets: context.targets,
    dictionary,
    hints,
  });
  const types = byKey(context.targets);
  const added: Draft[] = [];
  for (const object of plan.objects.slice(0, LIMITS.objects - drafts.length)) {
    const entry = others.find(({ table }) => table.name === object.source);
    const type = 'typeKey' in object.target ? types.get(object.target.typeKey) : undefined;
    if (!entry || !type) continue;
    const draft: Draft = {
      ...indexed(entry),
      type,
      object: { ...object, fields: [] },
      unresolved: new Set(),
    };
    for (const item of open) {
      if (item.kind === 'reference_unresolved' && item.table === object.source) {
        draft.unresolved.add(item.column);
      }
    }
    const taken = new Set<string>();
    for (const field of object.fields) adopt(context, draft, field, taken);
    added.push(draft);
  }
  drafts.push(...added);
}

// ---- rule 8: size and match

const toPlan = (drafts: readonly Draft[]): IntakePlan => ({
  version: 1,
  objects: drafts.map(({ object }) => object),
});

/**
 * Takes away what keeps the plan over its size: the fields with the largest maps first, then the
 * last fields, then the last objects.
 */
function fitBytes(drafts: Draft[]): void {
  let bytes = jsonBytes(toPlan(drafts));
  if (bytes <= LIMITS.bytes) return;
  const drop = ({ object }: Draft, field: PlanField) => {
    const at = object.fields.indexOf(field);
    if (at < 0) return;
    object.fields.splice(at, 1);
    bytes -= jsonBytes(field) + (object.fields.length > 0 ? 1 : 0); // and its comma
  };
  const maps = drafts
    .flatMap((draft) =>
      draft.object.fields.flatMap((field) =>
        'map' in field.transform ? [{ draft, field, size: jsonBytes(field.transform.map) }] : [],
      ),
    )
    .sort((a, b) => b.size - a.size);
  for (const { draft, field } of maps) {
    if (bytes <= LIMITS.bytes) return;
    drop(draft, field);
  }
  for (const draft of drafts.toReversed()) {
    for (const field of draft.object.fields.toReversed()) {
      if (bytes <= LIMITS.bytes) return;
      drop(draft, field);
    }
  }
  while (bytes > LIMITS.bytes && drafts.length > 0) {
    drafts.pop();
    dropDangling(drafts);
    bytes = jsonBytes(toPlan(drafts));
  }
}

/** A match by a field holds only while the object fills it and the workspace indexes it. */
function settleMatch({ type, object }: Draft): void {
  const { match } = object;
  if (match.by !== 'field') return;
  // `ownerId` is no field, though a field of the workspace may have that key.
  const filled = object.fields.some(({ to }) => 'fieldKey' in to && to.fieldKey === match.fieldKey);
  if (!filled || !byKey(type.fields).get(match.fieldKey)?.indexed) object.match = { by: 'link' };
}

// ---- what is open

/** The columns the plan reads, by the source that holds them. */
function usedColumns(drafts: readonly Draft[]): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  const of = (source: string) => {
    const columns = used.get(source) ?? new Set<string>();
    used.set(source, columns);
    return columns;
  };
  for (const { object } of drafts) {
    const own = of(object.source);
    if (object.sourceId !== undefined) own.add(object.sourceId);
    for (const field of object.fields) {
      for (const column of [...sourceColumns(field.from), ...currencyColumn(field)]) {
        own.add(column);
      }
      const { transform } = field;
      if (transform.kind === 'reference' && transform.by !== 'sourceId') {
        of(transform.object).add(transform.by.column);
      }
    }
  }
  return used;
}

/** The items of one table with an object, in column order, each column once. */
function openColumns(draft: Draft, used: ReadonlySet<string>): OpenItem[] {
  const { table, object, unresolved } = draft;
  const dates = new Set(
    object.fields.flatMap(({ from, transform }) =>
      transform.kind === 'date' || transform.kind === 'dateTime' ? sourceColumns(from) : [],
    ),
  );
  return [...new Set(table.columns)].flatMap((column): OpenItem[] => {
    const profile = draft.byColumn.get(column);
    if (profile?.kind === 'empty') return [];
    const item = (kind: Exclude<OpenItem['kind'], 'type_unknown'>): OpenItem[] => [
      { kind, table: table.name, column },
    ];
    if (!used.has(column)) {
      return item(unresolved.has(column) ? 'reference_unresolved' : 'column_unmatched');
    }
    const isOpen = dates.has(column) && (profile?.format?.dateAlternatives?.length ?? 0) > 1;
    return isOpen ? item('date_order') : [];
  });
}

/**
 * The plan of a recognised export and what it leaves open, in the order of the tables and their
 * columns. The plan passes `planSchema` and has no error in `planIssues`, whatever the targets.
 * `tables` carry the profiles of `detectColumns`; `match` is that of `matchProfile`.
 */
export function planFromProfile(
  profile: Profile,
  match: ProfileMatch,
  tables: Entry[],
  targets: TargetType[],
  options: { dictionary: Dictionary; hints?: ProposeHints },
): { plan: IntakePlan; open: OpenItem[] } {
  const { dictionary, hints: raw = {} } = options;
  const types = byKey(
    [...byKey(targets).values()].map((type) => ({
      ...type,
      fields: [...byKey(type.fields).values()],
    })),
  );
  const context: Context = {
    targets: [...types.values()],
    hints: readHints(raw),
    byTable: new Map(),
    parts: new Map(),
    edges: new Map(),
    newFields: new Map(),
  };
  const profileTables = new Map(profile.tables.map((table) => [table.id, table]));
  const recognised = new Map(match.tables.map((found) => [found.table, found.profileTable]));
  for (const id of recognised.values()) context.parts.set(id, (context.parts.get(id) ?? 0) + 1);

  const names = new Set(['']); // a plan names no table without a name, and each name once
  const known: Recognised[] = [];
  const others: Entry[] = [];
  for (const entry of tables) {
    const { name, columns } = entry.table;
    if (names.has(name)) continue;
    names.add(name);
    // Such a text in the wrong place would alone take the room of every other table.
    if (name.length > MAX_NAME) continue;
    const profileTable = profileTables.get(recognised.get(name) ?? '');
    if (profileTable === undefined) {
      others.push(entry);
      continue;
    }
    if (!('object' in profileTable)) continue;
    const { target, sourceId, match: by } = profileTable.object;
    const type = 'typeKey' in target ? types.get(target.typeKey) : undefined;
    if (type === undefined || known.length === LIMITS.objects) continue;
    const headers = groupHeaders(columns, profileTable.recognise);
    const id = sourceId === undefined ? undefined : headers.get(sourceId);
    const draft: Recognised = {
      ...indexed(entry),
      type,
      profileTable,
      headers,
      unresolved: new Set(),
      object: {
        source: name,
        target: { typeKey: type.key },
        ...(id !== undefined && { sourceId: id }),
        match: { ...by },
        fields: [],
      },
    };
    known.push(draft);
    context.byTable.set(profileTable.id, [...(context.byTable.get(profileTable.id) ?? []), draft]);
  }

  // All profile fields first: a new key of the rules gives way to one of the profile.
  for (const draft of known) placeProfileFields(context, draft);
  for (const draft of known) proposeUnknown(context, draft, dictionary, raw);
  const drafts: Draft[] = [...known];
  proposeOthers(context, drafts, others, dictionary, raw);
  dropDangling(drafts);
  fitBytes(drafts);
  for (const draft of drafts) settleMatch(draft);

  const used = usedColumns(drafts);
  const planned = new Map(drafts.map((draft) => [draft.table, draft]));
  const open = tables.flatMap(({ table }): OpenItem[] => {
    const draft = planned.get(table);
    return draft
      ? openColumns(draft, used.get(table.name) ?? new Set())
      : [{ kind: 'type_unknown', table: table.name }];
  });
  // A plan of its own: `applyPlan` reads what it is given as fixed, so a part shared with the
  // profile or with another field would carry one caller's change into another plan.
  const plan = JSON.parse(JSON.stringify(toPlan(drafts))) as IntakePlan;
  return { plan, open };
}
