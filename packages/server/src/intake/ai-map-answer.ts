// What the model may answer about a file nobody knows, and what of it reaches the plan (SPEC Q40.62
// and Q40.63, design part 40 M3).
//
// - The answer only points: at tables and columns of the file, at fields and options of the
//   workspace. Every string of the plan is taken from those, from the profile or from the hints;
//   what the answer spells itself (a sign, a currency, a date pattern) is one of a closed set. No
//   text the model wrote reaches the plan, `open`, `taken` or `dropped`.
// - An item may only fill what is open. What the rules settled stays, and so does what they made
//   when an item is dropped; one bad item never takes a good one with it.
// - What the cells do not prove stays a question: the signs of a number, the century of a birthday,
//   the order of day and month.
// - It is pure: no input is changed, and an object that changed is a new object.
import {
  applyPlan,
  type ColumnProfile,
  type Dictionary,
  type IntakePlan,
  type IntakeValue,
  normalizeHeader,
  type OpenItem,
  type OptionRef,
  type PlanField,
  type PlanIssueCode,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '@erp/intake';
import { isCurrency, isTimeZone } from '@erp/money';
import { z } from 'zod';
import {
  type AskedTable,
  askableColumns,
  canMean,
  headerCurrency,
  MAX_VALUE_CHARS,
  type MapTable,
  readHeader,
  signMeans,
} from './ai-map-request.ts';
import { columnsOf, cut, entryOf, firstBy } from './ai-map-util.ts';

// ---- the answer's schema

/** One column of the file, or several that are joined, and what it fills. */
const fieldItem = z.strictObject({
  columns: z.array(z.string()),
  join: z.string().nullable(),
  to: z.enum(['field', 'newField', 'owner']),
  fieldKey: z.string().nullable(),
  newFieldType: z
    .enum([
      'text',
      'longText',
      'number',
      'money',
      'date',
      'dateTime',
      'boolean',
      'choice',
      'multiChoice',
      'email',
      'phone',
      'url',
    ])
    .nullable(),
  values: z.array(z.strictObject({ value: z.string(), option: z.string() })),
  format: z.string().nullable(),
  decimal: z.enum(['.', ',']).nullable(),
  thousands: z.string().nullable(),
  currency: z.string().nullable(),
  currencyColumn: z.string().nullable(),
  part: z.enum(['first', 'last']).nullable(),
  separator: z.string().nullable(),
  reference: z.strictObject({ object: z.string(), column: z.string().nullable() }).nullable(),
  transform: z.enum([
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
  ]),
});

/**
 * The model's one structured answer, the same for every file and workspace. The provider takes a
 * schema with every member required, closed objects, no limits of size and at most 16 members that
 * may be null; the last member of each list's item is short, so that a cut answer shows.
 */
export const mapAnswerSchema = z.strictObject({
  tables: z.array(
    z.strictObject({
      source: z.string(),
      typeKey: z.string().nullable(),
      newType: z.literal(true).nullable(),
      fields: z.array(fieldItem),
    }),
  ),
  unsure: z.array(z.strictObject({ table: z.string(), why: z.string(), column: z.string() })),
});
export type MapAnswer = z.infer<typeof mapAnswerSchema>;
type FieldItem = z.infer<typeof fieldItem>;

/** The answer when it has the schema's shape; null, an empty answer, for everything else. */
export function readMapAnswer(object: unknown): MapAnswer | null {
  const read = mapAnswerSchema.safeParse(object);
  return read.success ? read.data : null;
}

// ---- what came of it

/**
 * Why an item was not taken. `value_not_shown` and `unknown_option` are of single pairs of a
 * choice: those pairs were passed over, once each a column, and the item itself may stand.
 */
export type DropCode =
  /** As many items as columns were asked, or as many that ask about nothing of it, came before. */
  | 'too_many'
  | 'unknown_table'
  | 'unknown_column'
  /** The table or column is in the file, and this request did not ask about it. */
  | 'not_asked'
  /** The rules, a person or an earlier answer decided on the column. */
  | 'settled'
  /** The table has no type that the caller offers. */
  | 'no_type'
  /** An earlier item of this answer has the column. */
  | 'reused_column'
  /** One part of a full name without the other. */
  | 'half_name'
  /** What the item fills is read from one column, not from several. */
  | 'one_column'
  /** No field of the type, whether it exists and is hidden or not. */
  | 'unknown_field'
  | 'read_only'
  /** Another column fills the field, or the owner. */
  | 'target_filled'
  | 'owner_not_email'
  | 'new_field_not_allowed'
  /** The rules' new field is there already, and the item changes nothing of it. */
  | 'new_field_stands'
  /** A new field cannot be named after a column without a header. */
  | 'no_header'
  /** The transform does not fill a field of that type. */
  | 'wrong_transform'
  /** A pattern, sign, separator or joiner that is not allowed or that the cells rule out. */
  | 'bad_format'
  /** No currency, one that the cells or the header contradict, or amounts in thousands or millions. */
  | 'bad_currency'
  /** Neither the answer nor the profile nor the hints say what the transform needs. */
  | 'missing_part'
  /** The column has data and its rows are not here. */
  | 'no_rows'
  | 'signs_unproven'
  /** The cells read as well with day, month and year in another order. */
  | 'order_unproven'
  /** A birthday with a year of two digits. */
  | 'short_year'
  | 'value_not_shown'
  | 'unknown_option'
  /** A type that is no target, whether it is nonsense or hidden. */
  | 'unknown_type'
  /** Neither a type nor a new one, or both. */
  | 'type_unclear'
  | 'new_type_not_allowed'
  /** The table has a type already. */
  | 'type_settled'
  /** No such table with records of the field's type, or no column there that has every value. */
  | 'bad_reference'
  | 'reference_cycle'
  /** A limit of the plan, its maps or its texts. */
  | 'too_large'
  /** The plan would have an error it did not have before. */
  | 'invalid_plan';

/** A column whose question is answered; `column` null: the table's type. */
export interface Taken {
  table: string;
  column: string | null;
  /**
   * What a person should look at. `signs`: the signs of the number are the model's word, for no cell
   * proves or contradicts them, or none is read. `unread`: none of the first `MAX_TRIED` filled cells
   * gives a value as it is read now.
   */
  check?: 'signs' | 'unread';
}
/** The names are the file's own, null for a name the file does not have. */
export interface Dropped {
  table: string | null;
  column: string | null;
  code: DropCode;
}

interface MergeOptions {
  asked: readonly AskedTable[];
  dictionary: Dictionary;
  hints?: ProposeHints;
}
export interface MergeResult {
  plan: IntakePlan;
  open: OpenItem[];
  taken: Taken[];
  dropped: Dropped[];
}

type FieldType = TargetField['type'];
type OfKind<K extends Transform['kind']> = Extract<Transform, { kind: K }>;

// ---- rules of `@erp/intake` that the package does not export

/** Which transform may fill which field type (plan.ts); `planIssues` has the last word. */
const FILLS: Record<Transform['kind'], readonly FieldType[]> = {
  text: ['text', 'longText'],
  name_part: ['text', 'longText'],
  email: ['email', 'text'],
  url: ['url', 'text'],
  phone: ['phone', 'text'],
  number: ['number'],
  money: ['money'],
  date: ['date'],
  dateTime: ['dateTime'],
  boolean: ['boolean'],
  choice: ['choice'],
  multiChoice: ['multiChoice'],
  reference: ['reference'],
  user: ['user'],
};
/** The sizes of a plan's parts (plan.ts) that must hold before a part is made. */
const MAX_MAP = 2000;
const MAX_LABEL = 200;
const MAX_KEY = 40;
const THOUSANDS: ReadonlySet<string> = new Set([' ', '.', ',', "'"]);

/** The key of a field in a row's values (plan.ts). */
function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

/** The name a reader gives to a column without one (headers.ts). */
const isPlaceholder = (name: string) => /^column_\d+$/.test(name);

const BIRTHDAY = 'person.birthday';
const CURRENCY = 'money.currency';

/** Which concept the dictionary gives a header (`conceptsOf` of headers.ts). */
class Words {
  readonly #dictionary: Dictionary;
  readonly #forms = new Map<string, ReadonlySet<string>>();

  constructor(dictionary: Dictionary) {
    this.#dictionary = dictionary;
  }

  says(header: string, concept: string): boolean {
    // No word of the dictionary is nearly as long as this, and a text in the wrong place may be.
    if (header.length > MAX_LABEL || isPlaceholder(header)) return false;
    const formOf = (text: string) => normalizeHeader(text).replaceAll(' ', '');
    const forms = entryOf(this.#forms, concept, () => {
      const known = Object.hasOwn(this.#dictionary, concept) ? this.#dictionary[concept] : [];
      return new Set(known?.map(formOf).filter((form) => form !== ''));
    });
    return forms.has(formOf(header));
  }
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

/** Two digits are a year from 1950 to 2049: right for a due date, wrong for who was born in 1931. */
const hasShortYear = (transform: Transform) =>
  (transform.kind === 'date' || transform.kind === 'dateTime') &&
  /(?<!y)yy(?!y)/.test(transform.format);

// ---- the file as the merge reads it

/** The cells of a whole column, trimmed, blank ones left out. */
interface Cells {
  values: ReadonlySet<string>;
  /** Whether no text occurs twice. */
  allDistinct: boolean;
}

interface Column {
  name: string;
  position: number;
  profile: ColumnProfile | undefined;
}

interface Source {
  table: SourceTable;
  /** By name; a repeated name means its first column, as for `applyPlan`. */
  columns: ReadonlyMap<string, Column>;
  cells: (column: Column) => Cells;
}

const textAt = (row: SourceTable['rows'][number] | undefined, position: number): string => {
  const cell = row?.[position];
  return typeof cell === 'string' ? cell.trim() : '';
};

function sourceOf({ table, profiles }: MapTable): Source {
  const profileAt = new Map(profiles.map((profile) => [profile.index, profile]));
  const columns = new Map<string, Column>();
  table.columns.forEach((name, position) => {
    if (!columns.has(name)) {
      columns.set(name, { name, position, profile: profileAt.get(position) });
    }
  });
  const known = new Map<number, Cells>();
  const cells = ({ position }: Column) => {
    let read = known.get(position);
    if (read === undefined) {
      const values = new Set<string>();
      let filled = 0;
      for (const row of table.rows) {
        const text = textAt(row, position);
        if (text === '') continue;
        filled += 1;
        values.add(text);
      }
      read = { values, allDistinct: values.size === filled };
      known.set(position, read);
    }
    return read;
  };
  return { table, columns, cells };
}

/** Whether a column has data that is not here: nothing can be made of or proved by its cells. */
const lacksRows = ({ cells }: Source, column: Column) =>
  (column.profile?.filled ?? 0) > 0 && cells(column).values.size === 0;

// ---- the plan in the making

/** What a new error of the plan says of the item that brought it. */
const CODE_OF: ReadonlyMap<PlanIssueCode, DropCode> = new Map([
  ['bad_format', 'bad_format'],
  ['reference_cycle', 'reference_cycle'],
  ['too_large', 'too_large'],
]);

/** The plan with what was taken so far; every step of it passed both checks. */
class Draft {
  plan: IntakePlan;
  readonly #check: Parameters<typeof planIssues>[1];
  /** The number of each field: it keeps its number when another one before it goes away. */
  readonly #ids = new Map<PlanField, number>();
  #errors: ReadonlyMap<string, PlanIssueCode>;

  constructor(plan: IntakePlan, tables: readonly MapTable[], targets: readonly TargetType[]) {
    this.plan = plan;
    this.#check = { tables: tables.map(({ table }) => table), targets };
    this.#errors = this.#errorsOf(plan);
  }

  objectOf(source: string): PlanObject | undefined {
    return this.plan.objects.find((object) => object.source === source);
  }

  /** The errors by where they are, a field named by its number and not by its place. */
  #errorsOf(plan: IntakePlan): Map<string, PlanIssueCode> {
    const errors = new Map<string, PlanIssueCode>();
    for (const { path, code, level } of planIssues(plan, this.#check)) {
      if (level !== 'error') continue;
      const place = path.replace(/^objects\.(\d+)\.fields\.(\d+)/, (all, o: string, f: string) => {
        const field = plan.objects[Number(o)]?.fields[Number(f)];
        if (field === undefined) return all;
        return `objects.${o}.field ${entryOf(this.#ids, field, () => this.#ids.size)}`;
      });
      errors.set(`${place} ${code}`, code);
    }
    return errors;
  }

  /** Gives an object other fields when the plan stays valid; else says why it does not. */
  setFields(source: string, fields: PlanField[]): DropCode | null {
    const at = this.plan.objects.findIndex((object) => object.source === source);
    const objects = this.plan.objects.map((object, o) =>
      o === at ? { ...object, fields } : object,
    );
    const next: IntakePlan = { ...this.plan, objects };
    // Of a failure nothing but the fact is read: the error's `path` holds texts of cells. The parts
    // of an item have the right shape, so what can fail is a size.
    if (!planSchema.safeParse(next).success) return 'too_large';
    const errors = this.#errorsOf(next);
    for (const [place, code] of errors) {
      if (!this.#errors.has(place)) return CODE_OF.get(code) ?? 'invalid_plan';
    }
    this.plan = next;
    this.#errors = errors;
    return null;
  }

  /** `field` with another transform is still the same field: what was wrong with it is not new. */
  retransform(field: PlanField, transform: Transform): PlanField {
    const changed = { ...field, transform };
    this.#ids.set(
      changed,
      entryOf(this.#ids, field, () => this.#ids.size),
    );
    return changed;
  }
}

// ---- one item

/** What the merge may do with a column that is not settled. */
type Role =
  /** Nothing reads it. */
  | 'free'
  /** The rules made a new field of it. */
  | 'rulesNew'
  /** The same, of dates whose day and month could be swapped. */
  | 'rulesNewDate'
  /** A date whose day and month could be swapped: only its pattern is open. */
  | 'dateOrder';

/** An item, or the two parts of one full name, whose columns are asked and not settled. */
interface Job {
  source: Source;
  columns: [Column, ...Column[]];
  items: [FieldItem] | [FieldItem, FieldItem];
}

/** What the transforms need to know beside the item. */
interface Context {
  source: Source;
  columns: Job['columns'];
  item: FieldItem;
  /** The rules' new field that the item replaces. */
  replaced: PlanField | undefined;
  /** The values of the column this request showed. */
  shown: ReadonlySet<string>;
  words: Words;
  hints: ProposeHints;
  /** Reports pairs of a choice that were passed over. */
  pass: (code: DropCode) => void;
}

/** A transform with what must be said about it, or why there is none. */
type Made = { transform: Transform; check?: Taken['check'] } | DropCode;

/** What a field reads: the one column of the item, or several with its joiner. */
function fromOf({ columns, item }: Pick<Context, 'columns' | 'item'>): PlanField['from'] {
  const names = columns.map(({ name }) => name);
  const [column = ''] = names;
  return names.length === 1 ? { column } : { columns: names, join: item.join ?? ' ' };
}

/**
 * The transforms whose cells nothing has read before the item is taken. Of the others text reads
 * every cell, and dates, numbers and references are held against the cells as they are made.
 */
const MAY_READ_NOTHING: ReadonlySet<Transform['kind']> = new Set([
  ...(['email', 'url', 'phone', 'user', 'choice', 'multiChoice'] as const),
]);
/** So many filled cells tell whether a column can be read at all. */
const MAX_TRIED = 1000;
/** Whether the transform gives a value for a cell, or no cell is here that could say. */
function readsAny(context: Context, transform: Transform): boolean {
  const { source, columns, hints } = context;
  const { defaultCurrency } = hints;
  const object: PlanObject = {
    source: 'cells',
    target: { typeKey: 'cells' },
    match: { by: 'link' },
    fields: [
      { to: { fieldKey: 'value' }, from: fromOf(context), transform, onError: 'skip_value' },
    ],
  };
  const options = defaultCurrency === undefined ? {} : { defaultCurrency };
  let tried = 0;
  for (const row of source.table.rows) {
    if (columns.every(({ position }) => textAt(row, position) === '')) continue;
    const { values } = applyPlan(object, source.table.columns, row, options);
    if (values.value !== undefined) return true;
    tried += 1;
    if (tried === MAX_TRIED) break;
  }
  return tried === 0;
}

// ---- numbers and amounts

type Signs = Pick<OfKind<'number'>, 'decimal' | 'thousands'>;

function signsOf({ decimal, thousands }: FieldItem, format: ColumnProfile['format']) {
  const sign = decimal ?? format?.decimal;
  if (sign === undefined) return 'signs_unproven';
  // The profile's grouping belongs to its own decimal sign.
  const own = sign === format?.decimal ? format.thousands : undefined;
  const group = thousands || own;
  if (group === undefined) return { decimal: sign };
  if (group === sign || !THOUSANDS.has(group)) return 'bad_format';
  return { decimal: sign, thousands: group };
}

/** The same cells read the other way round: the decimal sign between groups, the other as decimal. */
function swappedSigns({ decimal, thousands }: Signs): Signs[] {
  const other = decimal === '.' ? ',' : '.';
  const swapped: Signs[] = [{ decimal: other, thousands: decimal }];
  // Groups kept apart by a third sign stay so whichever sign the decimals have.
  if (thousands !== undefined && thousands !== other) swapped.push({ decimal: other, thousands });
  return swapped;
}

const amountOf = (value: IntakeValue | undefined): unknown =>
  typeof value === 'object' && 'amount' in value ? value.amount : value;

/** The items, or `max` of them taken evenly spread. */
const spread = <T>(items: readonly T[], max: number): readonly T[] =>
  items.length <= max
    ? items
    : Array.from({ length: max }, (_, n) => items[Math.floor((n * items.length) / max)] as T);

/** So many different cells are read with both signs and with the two swapped: no more, or the time grows with the rows. */
const MAX_SIGNED = 10_000;

/** Whether a cell reads differently with other signs. */
const hasSign = (text: string) => /[.,]/.test(text);
type SignedCell = [text: string, code: string];

/**
 * Of the different cells that hold a sign, how many there are and `MAX_SIGNED` of them, evenly
 * spread, each with its row's currency cell. Without a currency column they are among the column's
 * own different texts, which are known by now: no second index of every row is made.
 */
function signedCells(
  source: Source,
  column: Column,
  currencyAt: number | undefined,
): { count: number; read: readonly SignedCell[] } {
  if (currencyAt === undefined) {
    const texts: string[] = [];
    for (const text of source.cells(column).values) if (hasSign(text)) texts.push(text);
    return { count: texts.length, read: spread(texts, MAX_SIGNED).map((text) => [text, '']) };
  }
  const cells = new Map<string, SignedCell>();
  for (const row of source.table.rows) {
    const text = textAt(row, column.position);
    if (!hasSign(text)) continue;
    const code = textAt(row, currencyAt);
    cells.set(`${code}\n${text}`, [text, code]);
  }
  return { count: cells.size, read: spread([...cells.values()], MAX_SIGNED) };
}

/**
 * What the cells say of the signs of a number: they prove them, contradict them or leave them open.
 * It asks `applyPlan` itself, with the chosen signs and with the two swapped, for the different
 * cells that hold one of them; all others read alike.
 */
function provenSigns(
  { source, columns: [column], hints }: Context,
  transform: OfKind<'number' | 'money'>,
): 'proven' | 'contradicted' | 'open' {
  const { decimal, thousands: _, ...rest } = transform;
  const field = (fieldKey: string, tried: Transform): PlanField => ({
    to: { fieldKey },
    from: { column: 'number' },
    transform: tried,
    onError: 'skip_value',
  });
  const currency = transform.kind === 'money' ? transform.currency : undefined;
  const currencyAt =
    currency && 'column' in currency ? source.columns.get(currency.column)?.position : undefined;
  const withSigns = (signs: Signs) =>
    ({
      ...rest,
      ...(currencyAt !== undefined && { currency: { column: 'currency' } }),
      ...signs,
    }) as Transform;
  const { thousands } = transform;
  const chosen: Signs = thousands === undefined ? { decimal } : { decimal, thousands };
  const object: PlanObject = {
    source: 'cells',
    target: { typeKey: 'cells' },
    match: { by: 'link' },
    fields: [
      field('chosen', withSigns(chosen)),
      // Of two fields with one key the first value stands: read by either is read.
      ...swappedSigns(chosen).map((signs) => field('swapped', withSigns(signs))),
    ],
  };
  const names = ['number', 'currency'];
  const { defaultCurrency } = hints;
  const options = defaultCurrency === undefined ? {} : { defaultCurrency };
  const { count, read } = signedCells(source, column, currencyAt);
  let chosenReads = 0;
  let swappedReads = 0;
  let differ = false;
  for (const [text, code] of read) {
    const { values } = applyPlan(object, names, [text, code], options);
    const [one, two] = [amountOf(values.chosen), amountOf(values.swapped)];
    if (one !== undefined) chosenReads += 1;
    if (two !== undefined) swappedReads += 1;
    if (one !== undefined && two !== undefined && one !== two) differ = true;
  }
  if (swappedReads > chosenReads) return 'contradicted';
  // That no cell read differs proves nothing about those that were not read.
  const isSame = !differ && count <= MAX_SIGNED;
  return isSame || chosenReads > swappedReads ? 'proven' : 'open';
}

/**
 * Whether the header names a currency, by its code or sign, and not this one: `Price (EUR)`. A code
 * that may be a word denies nothing here: whoever names a currency has read the header.
 */
function headerDenies(header: string, code: string): boolean {
  const { codes, signs } = readHeader(header);
  if (codes.size > 0) return !codes.has(code);
  return signs.length > 0 && !signs.some((sign) => signMeans(sign, code));
}

/** Where the currency of the amounts comes from: the answer, the cells or the caller's default. */
function currencyOf(context: Context): OfKind<'money'>['currency'] | DropCode {
  const { source, columns, item, words, hints } = context;
  const [column] = columns;
  const codesOf = (one: Column) => [...source.cells(one).values].map((code) => code.toUpperCase());
  const isCoded = (one: Column) => {
    const codes = codesOf(one);
    return one !== column && codes.length > 0 && codes.every(isCurrency);
  };
  const { defaultCurrency } = hints;
  const usual =
    defaultCurrency !== undefined && isCurrency(defaultCurrency) ? defaultCurrency : undefined;
  const said = headerCurrency(column.name, usual);
  // `applyPlan` reads an amount without a code in the workspace's currency, or not at all.
  const isUsualDenied =
    usual === undefined ? typeof said === 'string' : headerDenies(column.name, usual);
  const lacksCode = (one: Column) =>
    source.table.rows.some(
      (row) => textAt(row, one.position) === '' && /\d/.test(textAt(row, column.position)),
    );
  // Beside `Amount (SEK)` a column of `USD` says the currency of another amount.
  const isDenied = (one: Column) =>
    codesOf(one).some((code) => headerDenies(column.name, code)) ||
    (isUsualDenied && lacksCode(one));
  if (item.currencyColumn !== null) {
    const named = source.columns.get(item.currencyColumn);
    if (named === undefined) return 'unknown_column';
    return isCoded(named) && !isDenied(named) ? { column: named.name } : 'bad_currency';
  }
  // A column that says the currency of each row outdoes one currency for all, as for the rules.
  const named = [...source.columns.values()].filter(({ name }) => words.says(name, CURRENCY));
  const coded = named.filter(isCoded);
  const [only] = coded;
  const mark = column.profile?.format?.currency;
  if (item.currency !== null) {
    if (!isCurrency(item.currency)) return 'bad_currency';
    const others = coded.some((one) => codesOf(one).some((code) => code !== item.currency));
    if (others || (mark !== undefined && !canMean(mark, item.currency))) return 'bad_currency';
    if (headerDenies(column.name, item.currency)) return 'bad_currency';
    return { fixed: item.currency };
  }
  // From here on nobody chose: what the rules leave open for its header stays open.
  if (said === null) return 'missing_part';
  if (only !== undefined && coded.length === 1) {
    return isDenied(only) ? 'bad_currency' : { column: only.name };
  }
  if (mark !== undefined && isCurrency(mark)) {
    return said === undefined || said === mark ? { fixed: mark } : 'bad_currency';
  }
  if (named.length > 0 || usual === undefined) return 'missing_part';
  if (said !== undefined && said !== usual) return 'missing_part';
  // Amounts with several marks and no common one have no currency that is right for all.
  if (mark === undefined && column.profile?.kind === 'money') return 'missing_part';
  return mark === undefined || canMean(mark, usual) ? { fixed: usual } : 'missing_part';
}

function numberTransform(context: Context, kind: 'number' | 'money'): Made {
  const { source, columns, item, shown } = context;
  const [column] = columns;
  // `kEUR`, `Tkr`: no answer can say a scale, so each amount would be too small.
  if (kind === 'money' && readHeader(column.name).hasScale) return 'bad_currency';
  if (lacksRows(source, column)) return 'no_rows';
  const signs = signsOf(item, column.profile?.format);
  if (typeof signs === 'string') return signs;
  let transform: OfKind<'number' | 'money'>;
  if (kind === 'number') transform = { kind, ...signs };
  else {
    const currency = currencyOf(context);
    if (typeof currency === 'string') return currency;
    transform = { kind, ...signs, currency };
  }
  const proof = provenSigns(context, transform);
  // Signs that read no cell are proven by none: `10-20` and `12,5 mkr` give no value.
  if (proof === 'proven' && readsAny(context, transform)) return { transform };
  // The model's word counts only when it gave one and had seen how the cells are written.
  const isSaid = item.decimal !== null && shown.size > 0;
  return proof !== 'contradicted' && isSaid ? { transform, check: 'signs' } : 'signs_unproven';
}

// ---- dates

/** The order of year, month and day in a pattern. */
const orderOf = (pattern: string) =>
  [...new Set(pattern.replace(/'[^']*'/g, '').match(/[yMd]/g) ?? [])].join('');

/** The same pattern with day, month and year in the other orders that people write. */
function otherOrders(format: string): string[] {
  const run = /d+|M+|y+/g;
  const parts = new Map((format.match(run) ?? []).map((part) => [part[0], part]));
  return ['dMy', 'Mdy', 'yMd']
    .filter((order) => order !== orderOf(format))
    .map((order) => {
      let at = 0;
      return format.replace(run, () => parts.get(order[at++]) ?? '');
    });
}

/** So many different cells are read in every order. */
const MAX_ORDERED = 1000;

/**
 * What the cells say of the order of day, month and year in a pattern no profile has, as
 * `provenSigns` does of the signs: `25/04/2024` contradicts `MM/dd/yyyy`, `03/04/2024` leaves it open.
 */
function provenOrder(
  { source, columns }: Context,
  from: PlanField['from'],
  format: string,
): 'proven' | 'contradicted' | 'open' {
  const names = source.table.columns;
  const objects = [format, ...otherOrders(format)].map(
    (tried): PlanObject => ({
      source: 'cells',
      target: { typeKey: 'cells' },
      match: { by: 'link' },
      fields: [
        {
          to: { fieldKey: 'date' },
          from,
          transform: { kind: 'date', format: tried },
          onError: 'skip_value',
        },
      ],
    }),
  );
  const rows = [
    ...firstBy(source.table.rows, (row) =>
      JSON.stringify(columns.map(({ position }) => textAt(row, position))),
    ).values(),
  ];
  const reads = objects.map(() => 0);
  let differ = false;
  for (const row of spread(rows, MAX_ORDERED)) {
    const values = objects.map((object, n) => {
      const value = applyPlan(object, names, row).values.date;
      // `20111231` is no day of the year 1231.
      return n > 0 && typeof value === 'string' && value < '1800' ? undefined : value;
    });
    values.forEach((value, n) => {
      if (value !== undefined) reads[n] = (reads[n] ?? 0) + 1;
      if (value !== undefined && values[0] !== undefined && value !== values[0]) differ = true;
    });
  }
  const [chosen = 0, ...others] = reads;
  const most = Math.max(0, ...others);
  if (most > chosen) return 'contradicted';
  const isSame = !differ && rows.length <= MAX_ORDERED;
  return isSame || chosen > most ? 'proven' : 'open';
}

/**
 * The pattern of a date. The answer's own is one the profile has, or one without a word in it that
 * reads the cells and orders day, month and year as some reading of the profile does, if it has any,
 * and as the cells do; without one, that of the field the item replaces or the profile's first.
 */
function patternOf(context: Context): { format: string } | DropCode {
  const { columns, item, replaced } = context;
  const { format } = item;
  if (format === null) {
    const old = replaced?.transform;
    if (columns.length > 1) return 'missing_part'; // a profile knows one column
    if (old?.kind === 'date' || old?.kind === 'dateTime') return { format: old.format };
    const date = columns[0].profile?.format?.date;
    return date === undefined ? 'missing_part' : { format: date };
  }
  const read = columns.flatMap(({ profile }) => {
    const { date, dateAlternatives } = profile?.format ?? {};
    return [...(date === undefined ? [] : [date]), ...(dateAlternatives ?? [])];
  });
  const known = read.find((pattern) => pattern === format);
  if (known !== undefined) return { format: known };
  if (!/^[yMdHhmsa .,:/-]+$/.test(format)) return 'bad_format';
  const fits = read.length === 0 || read.some((one) => orderOf(one) === orderOf(format));
  if (!fits) return 'bad_format';
  const proof = provenOrder(context, fromOf(context), format);
  if (proof === 'contradicted') return 'bad_format';
  // Joined columns are no exception: a `Date` beside a `Time` holds day and month in one cell.
  return proof === 'open' ? 'order_unproven' : { format };
}

function dateTransform(context: Context, kind: 'date' | 'dateTime'): Made {
  const pattern = patternOf(context);
  if (typeof pattern === 'string') return pattern;
  // The pattern of one column's profile may read nothing of several that are joined.
  if (!readsAny(context, { kind: 'date', ...pattern })) return 'bad_format';
  if (kind === 'date') return { transform: { kind, ...pattern } };
  const { zone } = context.hints;
  if (zone === undefined || !isTimeZone(zone)) return 'missing_part';
  return { transform: { kind, ...pattern, zone } };
}

// ---- choices

const SEPARATORS: ReadonlySet<string> = new Set([';', ',', '|', '/', '\n']);

/** The option of each label in lower case; null for a label that two options share. */
function optionsByLabel(options: NonNullable<TargetField['options']>): Map<string, string | null> {
  const byLabel = new Map<string, string | null>();
  for (const { id, labels } of options) {
    for (const label of labels) {
      const form = label.trim().toLowerCase();
      if (form === '') continue;
      const other = byLabel.get(form);
      byLabel.set(form, other === undefined || other === id ? id : null);
    }
  }
  return byLabel;
}

/**
 * Which value of the column a value of the request stands for, both in the form they are compared
 * in; null when two cells look the same there because they were cut. Of a list cell every whole
 * piece that was shown counts.
 */
function shownValues(
  { source, columns: [{ position }], shown }: Context,
  separator: string | undefined,
): Map<string, string | null> {
  const forms = new Set([...shown].map((value) => value.trim()));
  const meant = new Map<string, string | null>();
  for (const row of source.table.rows) {
    const text = textAt(row, position);
    if (text === '') continue;
    // An example was trimmed before it was cut, a cell of a row was not.
    const trimmed = cut(text, MAX_VALUE_CHARS);
    const plain = cut(row[position] ?? '', MAX_VALUE_CHARS).trim();
    for (const form of trimmed === plain ? [trimmed] : [trimmed, plain]) {
      if (!forms.has(form)) continue;
      if (separator === undefined) {
        const value = text.toLowerCase();
        const other = meant.get(form);
        meant.set(form, other === undefined || other === value ? value : null);
        continue;
      }
      const pieces = form.split(separator);
      if (form.length < text.length) pieces.pop();
      for (const piece of pieces) meant.set(piece.trim(), piece.trim().toLowerCase());
    }
  }
  return meant;
}

/** Gives the option `applyPlan` gives a text by a map without an entry for its spelling, if any. */
function finderOf(
  map: Record<string, OptionRef>,
  other: 'new' | 'error',
): (text: string) => OptionRef | undefined {
  // Made once: a column may write one value in 100,000 ways.
  const names = ['option'];
  const object: PlanObject = {
    source: 'cells',
    target: { typeKey: 'cells' },
    match: { by: 'link' },
    fields: [
      {
        to: { fieldKey: 'option' },
        from: { column: 'option' },
        transform: { kind: 'choice', map, other },
        onError: 'skip_value',
      },
    ],
  };
  return (text) => {
    const found = applyPlan(object, names, [text]).values.option;
    return typeof found === 'object' && 'option' in found ? found.option : undefined;
  };
}
const isSame = (a: OptionRef, b: OptionRef | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The one text no plan keeps as a key of a map (`textIssues` of `plan.ts`). */
const UNSENT = '__proto__';

/**
 * Yes and no. The words are the profile's; for cells it knows no words of, such as `x`, those the
 * answer pairs with `true` and `false`, each as the file writes it.
 */
function booleanTransform(context: Context): Made {
  const { source, columns, item, pass } = context;
  const { trueValues, falseValues } = columns[0].profile?.format ?? {};
  if (trueValues !== undefined && falseValues !== undefined) {
    return {
      transform: { kind: 'boolean', trueValues: [...trueValues], falseValues: [...falseValues] },
    };
  }
  if (item.values.length === 0) return 'missing_part';
  if (lacksRows(source, columns[0])) return 'no_rows';
  const spelled = firstBy([...source.cells(columns[0]).values], (text) => text.toLowerCase());
  const meant = shownValues(context, undefined);
  const said = new Map<string, boolean>(); // by the file's text
  for (const { value, option } of item.values) {
    const text = spelled.get(meant.get(value.trim()) ?? '');
    if (text === undefined) pass('value_not_shown');
    else if (option !== 'true' && option !== 'false') pass('unknown_option');
    else if (!said.has(text)) said.set(text, option === 'true');
  }
  if (said.size === 0) return 'missing_part';
  if (said.size > MAX_MAP || [...said.keys()].some((text) => text.length > MAX_LABEL)) {
    return 'too_large';
  }
  const wordsFor = (is: boolean) => [...said].flatMap(([text, yes]) => (yes === is ? [text] : []));
  return {
    transform: { kind: 'boolean', trueValues: wordsFor(true), falseValues: wordsFor(false) },
  };
}

/** The option of every different value of the whole column. */
function optionMap(
  context: Context,
  field: TargetField | undefined,
  separator?: string,
): Record<string, OptionRef> | DropCode {
  const { source, columns, item, hints, pass } = context;
  const values = new Map<string, string>(); // the first spelling by the text in lower case
  const spellings = new Set<string>(); // the others
  for (const cell of source.cells(columns[0]).values) {
    for (const piece of separator === undefined ? [cell] : cell.split(separator)) {
      const text = piece.trim();
      if (text.length > MAX_LABEL) return 'too_large';
      if (text === '') continue;
      const first = values.get(text.toLowerCase());
      if (first !== undefined) {
        if (text !== first) spellings.add(text);
        continue;
      }
      if (values.size === MAX_MAP) return 'too_large';
      values.set(text.toLowerCase(), text);
    }
  }

  const options = field?.options ?? [];
  const byLabel = optionsByLabel(options);
  const said = new Map<string, string>();
  if (field !== undefined && item.values.length > 0) {
    const ids = new Map(options.map(({ id }) => [id, id]));
    const meant = shownValues(context, separator);
    for (const { value, option } of item.values) {
      const text = meant.get(value.trim());
      const id = ids.get(option);
      if (text === undefined || text === null) pass('value_not_shown');
      else if (id === undefined) pass('unknown_option');
      else if (!said.has(text)) said.set(text, id);
    }
  }

  const map = new Map<string, OptionRef>();
  for (const [form, text] of values) {
    const optionId = byLabel.get(form) ?? said.get(form);
    if (optionId !== undefined) map.set(text, { optionId });
    else if (hints.allowNewFields === true) map.set(text, { newOption: text });
  }
  // An issue of its rows may say that `UNSENT` has no option; another option than it means may not.
  const meant = map.get(values.get(UNSENT) ?? '');
  map.delete(UNSENT);
  if (meant !== undefined) {
    const other = hints.allowNewFields === true ? 'new' : 'error';
    const given = finderOf(Object.fromEntries(map), other)(UNSENT);
    if (given !== undefined && !isSame(meant, given)) return 'too_large';
  }
  // `applyPlan` finds another spelling by a form that `Won` and `Won!` share. Where these two mean
  // different options the form means neither, and `won` needs an entry of its own.
  const found = finderOf(Object.fromEntries(map), 'error');
  for (const text of spellings) {
    if (text === UNSENT) continue;
    const ref = map.get(values.get(text.toLowerCase()) ?? '');
    if (ref === undefined || isSame(ref, found(text))) continue;
    if (map.size === MAX_MAP) return 'too_large';
    map.set(text, ref);
  }
  return Object.fromEntries(map);
}

function choiceTransform(
  context: Context,
  kind: 'choice' | 'multiChoice',
  field: TargetField | undefined,
): Made {
  const { source, columns, item, hints } = context;
  if (lacksRows(source, columns[0])) return 'no_rows';
  const other = hints.allowNewFields === true ? 'new' : 'error';
  if (kind === 'choice') {
    const map = optionMap(context, field);
    return typeof map === 'string' ? map : { transform: { kind, map, other } };
  }
  const said = item.separator && (item.separator.trim() || item.separator);
  if (said && !SEPARATORS.has(said)) return 'bad_format';
  const separator = said || columns[0].profile?.format?.separator || ';';
  const map = optionMap(context, field, separator);
  return typeof map === 'string' ? map : { transform: { kind, separator, map, other } };
}

// ---- the other transforms

/** The columns whose cells a transform may read joined; every other one reads a single column. */
const JOINABLE: ReadonlySet<Transform['kind']> = new Set(['text', 'date', 'dateTime', 'phone']);
const JOINS: ReadonlySet<string> = new Set(['', ' ', ', ', ',', '; ', ' - ', '-', '/', '\n']);

/** Whether half or more of the numbers say nothing of their country: each would be an issue. */
function lackCountry({ source, columns }: Context): boolean {
  const values = [...source.cells(columns[0]).values];
  const local = values.filter((text) => !/^(?:\+|00)/.test(text)).length;
  return values.length > 0 && local * 2 >= values.length;
}

/** The transform the item names, made of our own parts; a reference is made by `referenceTo`. */
function transformFor(context: Context, field: TargetField | undefined): Made {
  const { item, hints } = context;
  const kind = item.transform;
  switch (kind) {
    case 'text':
    case 'email':
    case 'url':
      return { transform: { kind } };
    case 'name_part':
      return item.part === null ? 'missing_part' : { transform: { kind, part: item.part } };
    case 'user':
      return { transform: { kind, by: 'email' } };
    case 'phone': {
      const country = hints.defaultCountry;
      if (country !== undefined && /^[A-Z]{2}$/.test(country)) {
        return { transform: { kind, defaultCountry: country } };
      }
      return lackCountry(context) ? 'missing_part' : { transform: { kind } };
    }
    case 'number':
    case 'money':
      return numberTransform(context, kind);
    case 'date':
    case 'dateTime':
      return dateTransform(context, kind);
    case 'boolean':
      return booleanTransform(context);
    case 'choice':
    case 'multiChoice':
      return choiceTransform(context, kind, field);
    case 'reference':
      return 'bad_reference';
  }
}

// ---- references

/** Whether the references of the plan lead from one object to another. */
function leadsTo({ objects }: IntakePlan, from: string, to: string): boolean {
  const bySource = firstBy(objects, ({ source }) => source);
  const seen = new Set([from]);
  // A Set visits what is added while it is walked, each entry once.
  for (const source of seen) {
    if (source === to) return true;
    for (const { transform } of bySource.get(source)?.fields ?? []) {
      if (transform.kind === 'reference') seen.add(transform.object);
    }
  }
  return false;
}

/** Rule O7 of the package for the table the answer names, on the whole tables. */
function referenceTo(
  { source, columns: [column], item }: Context,
  field: TargetField,
  plan: IntakePlan,
  sources: ReadonlyMap<string, Source>,
): Made {
  if (item.reference === null) return 'missing_part';
  if (lacksRows(source, column)) return 'no_rows';
  const there = sources.get(item.reference.object);
  const object = plan.objects.find((one) => one.source === there?.table.name);
  if (there === undefined || object === undefined) return 'bad_reference';
  if (!('typeKey' in object.target) || object.target.typeKey !== field.referenceTo) {
    return 'bad_reference';
  }
  const { values } = source.cells(column);
  const holdsAll = (name: string | null | undefined): Column | undefined => {
    const other = typeof name === 'string' ? there.columns.get(name) : undefined;
    if (other === undefined || other === column) return undefined;
    const cells = there.cells(other);
    if (!cells.allDistinct) return undefined;
    for (const value of values) if (!cells.values.has(value)) return undefined;
    return other;
  };
  const named = holdsAll(object.sourceId) ? null : holdsAll(item.reference.column);
  if (named === undefined) return 'bad_reference';
  const here = source.table.name;
  if (object.source !== here && leadsTo(plan, object.source, here)) return 'reference_cycle';
  const by = named === null ? ('sourceId' as const) : { column: named.name };
  return { transform: { kind: 'reference', object: there.table.name, by } };
}

// ---- new fields

/**
 * A new field named after its column. Its key is free in the type and the object; an object of the
 * same type shares it only when type and label are equal too.
 */
export function newFieldFor(
  type: FieldType,
  { name, position }: Column,
  object: PlanObject,
  plan: IntakePlan,
  fields: ReadonlyMap<string, TargetField>,
): PlanField['to'] {
  const label = cut(name.trim(), MAX_LABEL);
  const base = keyFromLabel(label, position);
  const newFieldsOf = (one: PlanObject) =>
    one.fields.flatMap(({ to }) => ('newField' in to ? [to.newField] : []));
  const scope = JSON.stringify(object.target);
  const others = plan.objects
    .filter((one) => JSON.stringify(one.target) === scope)
    .flatMap(newFieldsOf);
  // A field the plan fills may be hidden from this caller by now, and its key is no free one.
  const filled = new Set(
    [object, ...plan.objects.filter((one) => JSON.stringify(one.target) === scope)].flatMap((one) =>
      one.fields.flatMap(({ to }) => ('fieldKey' in to ? [to.fieldKey] : [])),
    ),
  );
  const here = new Set(newFieldsOf(object).map(({ key }) => key));
  const isTaken = (key: string) =>
    fields.has(key) ||
    filled.has(key) ||
    here.has(key) ||
    others.some((other) => other.key === key && (other.type !== type || other.label !== label));
  let key = base;
  for (let n = 2; isTaken(key); n++) {
    const suffix = `_${n}`;
    key = base.slice(0, MAX_KEY - suffix.length).replace(/_$/, '') + suffix;
  }
  return { newField: { key, type, label } };
}

// ---- one merge

/** What is left of a column's question. */
type Answered =
  /** Nothing. */
  | 'all'
  /** It fills a field, with a pattern nobody chose among several. */
  | 'all_but_order'
  /** Its date order alone was asked and answered. */
  | 'order';

/** What the items of one answer share. */
interface Run {
  draft: Draft;
  sources: ReadonlyMap<string, Source>;
  /** The fields by key, by the key of their type. */
  types: ReadonlyMap<string, ReadonlyMap<string, TargetField>>;
  /** The values the request showed, by table and column asked. */
  asked: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
  roles: ReadonlyMap<string, ReadonlyMap<string, Role>>;
  words: Words;
  hints: ProposeHints;
  taken: Taken[];
  dropped: Dropped[];
  /** By table, then column. */
  answered: Map<string, Map<string, Answered>>;
}

function drop({ dropped }: Run, code: DropCode, table?: string, column?: string): void {
  dropped.push({ table: table ?? null, column: column ?? null, code });
}

function settle({ answered }: Run, table: string, column: string, how: Answered): void {
  entryOf(answered, table, () => new Map<string, Answered>()).set(column, how);
}

const fieldsOf = ({ types }: Run, { target }: PlanObject) =>
  types.get('typeKey' in target ? target.typeKey : '') ?? new Map<string, TargetField>();

/** What may be done with each column that is not settled, by table. */
function rolesOf(
  plan: IntakePlan,
  open: readonly OpenItem[],
  tables: readonly MapTable[],
  hints: ProposeHints,
): Map<string, Map<string, Role>> {
  const askable = askableColumns({ tables, plan, open, hints });
  // Without an open item only the rules' own new fields are left to ask.
  const rulesNew = askableColumns({ tables, plan, open: [], hints });
  const objects = firstBy(plan.objects, ({ source }) => source);
  const orders = new Set(
    open.flatMap((item) =>
      item.kind === 'date_order' ? [JSON.stringify([item.table, item.column])] : [],
    ),
  );
  const roles = new Map<string, Map<string, Role>>();
  for (const [table, columns] of askable) {
    const made = new Set(rulesNew.get(table));
    const read = new Set(objects.get(table)?.fields.flatMap(({ from }) => columnsOf(from)));
    const roleOf = (column: string): Role => {
      if (!made.has(column)) return read.has(column) ? 'dateOrder' : 'free';
      return orders.has(JSON.stringify([table, column])) ? 'rulesNewDate' : 'rulesNew';
    };
    roles.set(table, new Map(columns.map((column) => [column, roleOf(column)])));
  }
  return roles;
}

// ---- which items there are

/**
 * The items whose columns were asked and are not settled, in the order of the answer. No more are
 * read than columns were asked; the second part of a full name goes with its first and counts for
 * nothing. An item about something nobody asked takes no place from one that answers, and of those
 * no more are told either. A column belongs to the first item that names it, whatever becomes of that item: of two
 * answers for one column the second is no better.
 */
function jobsOf(run: Run, answer: MapAnswer): Job[] {
  const { asked } = run;
  const ordered: Job[] = [];
  const jobs = new Map<string, Map<string, Job>>(); // by table, then column
  const isOtherHalf = (table: string, item: FieldItem): boolean => {
    if (item.transform !== 'name_part' || item.columns.length !== 1) return false;
    const job = jobs.get(table)?.get(item.columns[0] ?? '');
    const [first, second] = job?.items ?? [];
    if (job === undefined || first?.transform !== 'name_part' || second !== undefined) return false;
    if (first.part === null || item.part === null || first.part === item.part) return false;
    job.items = [first, item];
    return true;
  };

  const isAnswer = (table: string, { columns }: FieldItem) =>
    columns.length > 0 && columns.every((name) => asked.get(table)?.has(name));
  let left = [...asked.values()].reduce((sum, columns) => sum + columns.size, 0);
  let strays = left;
  for (const { source: table, fields } of answer.tables) {
    for (const item of fields) {
      if (isOtherHalf(table, item)) continue;
      const isStray = !isAnswer(table, item);
      if (left === 0 || (isStray && strays === 0)) {
        drop(run, 'too_many');
        continue;
      }
      if (isStray) strays -= 1;
      else left -= 1;
      const used = entryOf(jobs, table, () => new Map<string, Job>());
      const job = jobOf(run, table, item, used);
      if (job === null) continue;
      for (const { name } of job.columns) used.set(name, job);
      ordered.push(job);
    }
  }
  return ordered;
}

/** The item with its columns, or null when it was dropped. */
function jobOf(
  run: Run,
  table: string,
  item: FieldItem,
  used: ReadonlyMap<string, Job>,
): Job | null {
  const refuse = (code: DropCode, ...names: string[]) => {
    drop(run, code, ...names);
    return null;
  };
  const source = run.sources.get(table);
  if (source === undefined) return refuse('unknown_table');
  const columns = item.columns.flatMap((name) => source.columns.get(name) ?? []);
  const [first, ...others] = columns;
  const firstName = first === undefined ? [] : [first.name];
  const askedHere = run.asked.get(table);
  if (askedHere === undefined) return refuse('not_asked', table, ...firstName);
  const target = run.draft.objectOf(table)?.target;
  if (target === undefined || ('typeKey' in target && !run.types.has(target.typeKey))) {
    return refuse('no_type', table, ...firstName);
  }
  if (first === undefined || columns.length < item.columns.length) {
    return refuse('unknown_column', table);
  }
  for (const { name } of columns) {
    if (!askedHere.has(name)) return refuse('not_asked', table, name);
    if (!run.roles.get(table)?.has(name)) return refuse('settled', table, name);
    if (used.has(name)) return refuse('reused_column', table, name);
  }
  if (new Set(columns).size < columns.length) return refuse('reused_column', table, first.name);
  const known = mayOrder(run, table, columns) ? item : { ...item, format: null };
  return { source, columns: [first, ...others], items: [known] };
}

/**
 * Whether the answer may say how the dates of the columns are read. Not when the request showed no
 * cell of one: which of two numbers is the day is a guess then. And not when somebody chose another
 * pattern for a rules' new field than the first of several: that question is settled.
 */
function mayOrder(run: Run, table: string, columns: readonly Column[]): boolean {
  const fields = run.draft.objectOf(table)?.fields ?? [];
  return columns.every(({ name, profile }) => {
    if ((run.asked.get(table)?.get(name)?.size ?? 0) === 0) return false;
    const alternatives = profile?.format?.dateAlternatives ?? [];
    const isAsked = run.roles.get(table)?.get(name) === 'dateOrder';
    if (isAsked || alternatives.length < 2) return true;
    return !fields.some(
      ({ from, transform }) =>
        columnsOf(from).includes(name) &&
        (transform.kind === 'date' || transform.kind === 'dateTime') &&
        transform.format !== alternatives[0],
    );
  });
}

const rolesIn = (run: Run, { source, columns }: Job) =>
  columns.map(({ name }) => run.roles.get(source.table.name)?.get(name));

// ---- from an item to a field of the plan

/** The rules' new fields that go when their columns fill something else. */
function replacedBy(run: Run, job: Job, object: PlanObject): PlanField[] {
  const roles = rolesIn(run, job);
  const names = new Set(
    job.columns.flatMap(({ name }, n) =>
      roles[n] === 'rulesNew' || roles[n] === 'rulesNewDate' ? [name] : [],
    ),
  );
  return object.fields.filter(({ from }) => 'column' in from && names.has(from.column));
}

const isBirthday = ({ words }: Run, columns: readonly Column[], field: TargetField | undefined) =>
  field?.concepts?.includes(BIRTHDAY) === true ||
  [field?.key, ...(field?.labels ?? [])].some((name) => name && words.says(name, BIRTHDAY)) ||
  columns.some(({ name }) => words.says(name, BIRTHDAY));

/** What the item fills and that field when the workspace has it, or why it cannot be filled. */
function targetOf(
  run: Run,
  { columns }: Job,
  item: FieldItem,
  object: PlanObject,
  replaced: readonly PlanField[],
): { to: PlanField['to']; field?: TargetField } | DropCode {
  const [column] = columns;
  const fields = fieldsOf(run, object);
  const filled = new Set(
    object.fields.filter((field) => !replaced.includes(field)).map(({ to }) => valueKey(to)),
  );
  if (item.to === 'owner') {
    if (item.transform !== 'user') return 'wrong_transform';
    if (columns.length > 1) return 'one_column';
    if (column.profile?.kind !== 'email') return 'owner_not_email';
    // A field of that key and the owner would be one value of a row.
    if (filled.has('ownerId') || fields.has('ownerId')) return 'target_filled';
    return { to: { system: 'ownerId' } };
  }
  if (item.to === 'field') {
    const field = fields.get(item.fieldKey ?? '');
    if (field === undefined) return 'unknown_field';
    if (!field.writable) return 'read_only';
    if (filled.has(field.key)) return 'target_filled';
    if (!FILLS[item.transform].includes(field.type)) return 'wrong_transform';
    return { to: { fieldKey: field.key }, field };
  }
  const type = item.newFieldType;
  if (run.hints.allowNewFields !== true) return 'new_field_not_allowed';
  if (type === null) return 'missing_part';
  if (columns.length > 1) return 'one_column';
  if (column.name.trim() === '' || isPlaceholder(column.name)) return 'no_header';
  if (!FILLS[item.transform].includes(type)) return 'wrong_transform';
  return { to: newFieldFor(type, column, object, run.draft.plan, fields) };
}

/** The field an item describes, made of our own parts, or why it cannot be. */
function fieldFor(
  run: Run,
  job: Job,
  item: FieldItem,
  object: PlanObject,
): { field: PlanField; check: Taken['check'] } | DropCode {
  const { source, columns } = job;
  const [{ name }, second] = columns;
  const table = source.table.name;
  const replaced = replacedBy(run, job, object);
  const target = targetOf(run, job, item, object, replaced);
  if (typeof target === 'string') return target;
  const { to, field } = target;
  const join = item.join ?? ' ';
  if (second !== undefined && !JOINABLE.has(item.transform)) return 'one_column';
  if (second !== undefined && !JOINS.has(join)) return 'bad_format';

  const passed = new Set<DropCode>();
  const context: Context = {
    source,
    columns,
    item,
    replaced: replaced[0],
    shown: run.asked.get(table)?.get(name) ?? new Set(),
    words: run.words,
    hints: run.hints,
    pass: (code) => {
      if (!passed.has(code)) drop(run, code, table, name);
      passed.add(code);
    },
  };
  const made =
    item.transform === 'reference' && field !== undefined
      ? referenceTo(context, field, run.draft.plan, run.sources)
      : transformFor(context, field);
  if (typeof made === 'string') return made;
  const { transform } = made;
  if (hasShortYear(transform) && isBirthday(run, columns, field)) return 'short_year';
  const from = fromOf(context);
  // Words taken for addresses, or numbers of another country: the field is right, its values never come.
  const isUnread = MAY_READ_NOTHING.has(transform.kind) && !readsAny(context, transform);
  const check = made.check ?? (isUnread ? 'unread' : undefined);
  return { field: { to, from, transform, onError: 'skip_value' }, check };
}

// ---- into the plan

/**
 * The first field takes the place of the rules' new field, so that the paths of the plan keep
 * their meaning; without one, and for every other field, it is the end.
 */
function place(
  run: Run,
  job: Job,
  object: PlanObject,
  [first, ...others]: readonly [PlanField, ...PlanField[]],
): DropCode | null {
  const replaced = replacedBy(run, job, object);
  const fields = object.fields.flatMap((field) => {
    if (!replaced.includes(field)) return [field];
    return field === replaced[0] ? [first] : [];
  });
  if (replaced.length === 0) fields.push(first);
  return run.draft.setFields(object.source, [...fields, ...others]);
}

/** Settles day and month of a date that stays what it is. */
function setOrder(run: Run, job: Job, item: FieldItem, object: PlanObject): DropCode | null {
  const { columns } = job;
  const [{ name, profile }] = columns;
  const alternatives = profile?.format?.dateAlternatives ?? [];
  if (item.transform !== 'date' && item.transform !== 'dateTime') return 'wrong_transform';
  if (item.format === null) return 'missing_part';
  const format = alternatives.find((pattern) => pattern === item.format);
  if (format === undefined) return 'bad_format';
  const known = fieldsOf(run, object);
  let isShort = false;
  const fields = object.fields.map((field) => {
    const { from, to, transform } = field;
    const isDate = transform.kind === 'date' || transform.kind === 'dateTime';
    if (!isDate || !columnsOf(from).includes(name)) return field;
    if (transform.format !== alternatives[0]) return field;
    const next = { ...transform, format };
    const target = 'fieldKey' in to ? known.get(to.fieldKey) : undefined;
    if (hasShortYear(next) && isBirthday(run, columns, target)) isShort = true;
    return run.draft.retransform(field, next);
  });
  if (isShort) return 'short_year';
  const code = run.draft.setFields(object.source, fields);
  if (code !== null) return code;
  run.taken.push({ table: object.source, column: name });
  settle(run, object.source, name, 'order');
  return null;
}

/** Both parts of a full name, each in a text field of its own, or neither. */
function splitName(run: Run, job: Job, object: PlanObject): DropCode | null {
  const made = job.items.map((item) =>
    item.to === 'field' ? fieldFor(run, job, item, object) : null,
  );
  const [first, last] = made.flatMap((one) =>
    one !== null && typeof one !== 'string' ? [one.field] : [],
  );
  if (first === undefined || last === undefined) return 'half_name';
  if (valueKey(first.to) === valueKey(last.to)) return 'half_name';
  if (place(run, job, object, [first, last]) !== null) return 'half_name';
  const [{ name }] = job.columns;
  run.taken.push({ table: object.source, column: name });
  settle(run, object.source, name, 'all');
  return null;
}

/** One item that fills something with its columns. */
function fill(run: Run, job: Job, item: FieldItem, object: PlanObject): DropCode | null {
  const { columns } = job;
  const table = object.source;
  const made = fieldFor(run, job, item, object);
  if (typeof made === 'string') return made;
  const { field, check } = made;
  const code = place(run, job, object, [field]);
  if (code !== null) return code;
  const { transform } = field;
  const [{ profile }] = columns;
  const alternatives = profile?.format?.dateAlternatives ?? [];
  const isDate = transform.kind === 'date' || transform.kind === 'dateTime';
  const isOrderOpen =
    isDate &&
    item.format === null &&
    alternatives.length > 1 &&
    transform.format === alternatives[0];
  for (const { name } of columns) {
    run.taken.push({ table, column: name, ...(check !== undefined && { check }) });
    settle(run, table, name, isOrderOpen ? 'all_but_order' : 'all');
  }
  // The column that gives the currency has its use now.
  if (transform.kind === 'money' && 'column' in transform.currency) {
    settle(run, table, transform.currency.column, 'all');
  }
  return null;
}

/** Takes one item, or both parts of a name, or drops it with its code. */
function mergeJob(run: Run, job: Job): void {
  const { source, columns, items } = job;
  const table = source.table.name;
  const [item] = items;
  const [{ name }] = columns;
  const object = run.draft.objectOf(table);
  if (object === undefined) return; // `jobOf` saw it, and no object ever goes away
  const roles = rolesIn(run, job);
  const [role] = roles;

  let code: DropCode | null;
  if (roles.includes('dateOrder')) {
    code = columns.length > 1 ? 'settled' : setOrder(run, job, item, object);
  } else if (item.to === 'newField' && roles.some((one) => one !== 'free')) {
    // The rules' own new field stands; the answer may say how its dates are read.
    const [made] = replacedBy(run, job, object);
    const type = made && 'newField' in made.to ? made.to.newField.type : null;
    const isSame = item.newFieldType === null || item.newFieldType === type;
    const isOrder = role === 'rulesNewDate' && columns.length === 1 && isSame;
    code = isOrder ? setOrder(run, job, item, object) : 'new_field_stands';
  } else if (item.transform === 'name_part') {
    code = splitName(run, job, object);
  } else {
    code = fill(run, job, item, object);
  }
  if (code !== null) for (const _ of items) drop(run, code, table, name);
}

/**
 * The open items without what was answered. A column that fills a date now and whose pattern nobody
 * chose among several has another question than before: its date order.
 */
function stillOpen(open: readonly OpenItem[], answered: Run['answered']): OpenItem[] {
  const orders = new Set<string>();
  return open.flatMap((item): OpenItem[] => {
    if (item.kind === 'type_unknown') return [item];
    const { table, column } = item;
    const how = answered.get(table)?.get(column);
    if (how === undefined) return [item];
    if (how === 'all') return [];
    if (how === 'order') return item.kind === 'date_order' ? [] : [item];
    const key = JSON.stringify([table, column]);
    if (orders.has(key)) return [];
    orders.add(key);
    return [item.kind === 'date_order' ? item : { kind: 'date_order', table, column }];
  });
}

/**
 * Takes from the model's answer what fills an open item of the plan and leaves a valid plan. A
 * table without an object gets nothing here: its type is settled before. `typeKey`, `newType` and
 * `unsure` of the answer are not read.
 */
export function mergeProposal(
  rulesPlan: IntakePlan,
  open: readonly OpenItem[],
  answer: MapAnswer,
  targets: readonly TargetType[],
  tables: readonly MapTable[],
  options: MergeOptions,
): MergeResult {
  const sources = new Map<string, Source>();
  for (const table of tables) entryOf(sources, table.table.name, () => sourceOf(table));
  const asked = new Map<string, Map<string, ReadonlySet<string>>>();
  for (const { source, columns, values } of options.asked) {
    const byColumn = entryOf(asked, source, () => new Map<string, ReadonlySet<string>>());
    for (const column of columns) byColumn.set(column, values.get(column) ?? new Set());
  }
  const hints = options.hints ?? {};
  const run: Run = {
    draft: new Draft(rulesPlan, tables, targets),
    sources,
    types: new Map(
      [...firstBy(targets, ({ key }) => key)].map(([key, { fields }]) => [
        key,
        firstBy(fields, (field) => field.key),
      ]),
    ),
    asked,
    roles: rolesOf(rulesPlan, open, tables, hints),
    words: new Words(options.dictionary),
    hints,
    taken: [],
    dropped: [],
    answered: new Map(),
  };
  const jobs = jobsOf(run, answer);
  const isReference = ({ items: [item] }: Job) => item.transform === 'reference';
  for (const job of jobs) if (!isReference(job)) mergeJob(run, job);
  for (const job of jobs) if (isReference(job)) mergeJob(run, job);
  const { draft, answered, taken, dropped } = run;
  return { plan: draft.plan, open: stillOpen(open, answered), taken, dropped };
}
