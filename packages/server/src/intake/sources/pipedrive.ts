// The source `pipedrive` (docs/design/part-40-sources.md sections 4 and 7; Q40.207): what a Pipedrive
// account holds, as tables of text cells. The connector (connectors/types/pipedrive.ts) makes the
// requests and finds where a list goes on; here is what the rows mean and the order lists are read
// in. One call a page, always. A row nobody reads is noticed by nobody, so what cannot be read whole
// ends with a code, and what this file itself leaves out is counted in a notice.
//
// How an object is read. Its parts are lists of the vendor, one after the other: archived deals and
// leads stand only in lists of their own. The cursor is this file's own JSON text: the part, and in it
// the vendor's cursor, or the next `start` with the id of the last row. A list read by `start` moves
// when a row goes, so each page asks for the last row once more and compares its id (V9). A row taken
// back from the archive after its own list was read is missed by this read; its update time moves, so
// the next read of changes has it. The other way round it comes twice, which staging keeps by id.
//
// Not confirmed (the facts with their sources are in the report of TIMPV1S01; none was seen in a live
// answer), and what is done about it:
// - Custom fields of leads stand at the top level, their parts under `<key>_currency` and so on. An
//   object under the key, or in `custom_fields`, is read too.
// - A 403 in the middle of a list is the vendor's answer to overuse, not a missing right.
// - The zone of `YYYY-MM-DD HH:MM:SS` in notes and files. Read as UTC.
// - A changed line moves the update time of its deal. Not relied on: `deal_products` is `full`.
// - `/deals/products` gives the lines of archived deals too.
// - The fields of persons call the lists `emails`, `phones` and `ims`, as the rows do, and labels are
//   `label_ids` everywhere. The names of version 1 (`email`, `phone`, `im`, `label`) are taken for the
//   same, in fields and in rows: the npm package calls the third one `ims` in its text and `im` in
//   its type of a person.
// - The fields of activities come from version 1 and the rows from version 2. The names the npm package
//   shows to differ are translated (`RENAMED`); a field version 2 does not send is an empty column.
// - Which lists name deleted rows. `/deals` is documented to leave them out unless asked by status,
//   which the connector does not do: a read of changes does not say that one was deleted.
// - `next_start` counts rows the token may not see. If so, the id compared differs and the read ends
//   with `cursor_expired`: it is never shorter without a word.
import type { Json, JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { z } from 'zod';
import { cellOf, choiceCell, hasOption, isoTime } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type Paged,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourceFile,
  type SourceNotice,
  type SourcePage,
  type SourcePipeline,
} from './define.ts';

// ---------- the objects ----------

interface Shape {
  /** How its lists are read: by the vendor's cursor, by `start`, or the lines of the deals. */
  by: 'cursor' | 'start' | 'lines';
  /** The connector's names of its lists, in the order they are read. */
  parts: readonly string[];
  changes: 'since' | 'full';
}

const firstOf = ({ parts }: Shape) => ({ part: parts[0] ?? '' });

const OBJECTS: ReadonlyMap<string, Shape> = new Map<string, Shape>([
  ['organizations', { by: 'cursor', parts: ['organizations'], changes: 'since' }],
  ['persons', { by: 'cursor', parts: ['persons'], changes: 'since' }],
  ['deals', { by: 'cursor', parts: ['deals', 'archived_deals'], changes: 'since' }],
  ['leads', { by: 'start', parts: ['leads', 'archived_leads'], changes: 'since' }],
  ['activities', { by: 'cursor', parts: ['activities'], changes: 'since' }],
  ['notes', { by: 'start', parts: ['notes'], changes: 'since' }],
  ['products', { by: 'cursor', parts: ['products'], changes: 'since' }],
  ['deal_products', { by: 'lines', parts: ['deals', 'archived_deals'], changes: 'full' }],
]);

/** The one list of rows that takes no `updated_since`: older rows are left out here. */
const NO_SINCE = 'archived_leads';

/** The column that says which of its two lists a row came from. */
const ARCHIVED = 'is_archived';
const hasArchive = ({ by, parts }: Shape): boolean => by !== 'lines' && parts.length > 1;

const PAGE = 500;
const FILES_PAGE = 100;
const DEALS_PAGE = 100;
/**
 * The most descriptions of fields, or labels of leads, in one answer. A vendor's list may be longer
 * than a page and is then cut and counted; 4 MB of empty ones would take 400 MB as fields.
 */
const DESCRIBED = 20_000;
/**
 * The most characters the cells of a page may have together. An answer holds 4 MB, but a choice of
 * two letters may stand for a label of 100,000 characters, in every row.
 */
const PAGE_CHARS = 64_000_000;

// ---------- the cursor ----------

const START = z.int().min(1).max(1_000_000_000);
const ID = z.string().regex(/^[1-9]\d{0,18}$/);
const TEXT = z.string().min(1);
/** The vendor's own cursor; the connector checks it once more before it is sent. */
const AT = z.string().regex(/^[A-Za-z0-9+/=_.:~|,-]{1,2048}$/);

const cursorPlace = z.strictObject({ part: TEXT, at: AT.optional() });
const startPlace = z
  .strictObject({ part: TEXT, start: START.optional(), last: TEXT.optional() })
  .refine(({ start, last }) => (start === undefined) === (last === undefined));
const linesPlace = z
  .strictObject({
    part: TEXT,
    /** Where the deals go on; without it at the first one of the part, or after `ids` nowhere. */
    at: AT.optional(),
    /** Lines were read before. */
    gave: z.boolean().optional(),
    /** The deals whose lines are read next, from `line`; without them deals are read next. */
    ids: z.array(ID).min(1).max(DEALS_PAGE).optional(),
    line: AT.optional(),
  })
  .refine(({ ids, line }) => ids !== undefined || line === undefined);
const fieldPlace = z.union([
  z.strictObject({ part: z.literal('standard'), at: AT }),
  z.strictObject({ part: z.literal('custom'), at: AT.optional() }),
]);
const leadFieldPlace = z.union([
  z.strictObject({
    part: z.literal('standard'),
    start: START,
    last: TEXT,
    label: z.string().optional(),
  }),
  z.strictObject({ part: z.literal('labels'), label: z.string().optional() }),
  z.strictObject({ part: z.literal('custom'), at: AT.optional() }),
]);
const pipelinePlace = z.union([
  z.strictObject({ at: AT, gave: z.boolean() }),
  z.strictObject({
    at: AT.optional(),
    gave: z.boolean(),
    left: z.array(z.tuple([ID, z.string()])).min(1),
  }),
]);
const userPlace = z.strictObject({ after: z.int() });
const filePlace = z.strictObject({ start: START, last: TEXT });

type Failure = Extract<Outcome<never>, { ok: false }>;
const failed = (code: Failure['code']): Failure => ({ ok: false, code });
const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

/** A cursor as it was written here; anything else is `cursor_expired`, and is read anew. */
function placeIn<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

const partAfter = ({ parts }: Shape, part: string): string | undefined =>
  parts[parts.indexOf(part) + 1];

/** The place in an object; without a cursor it is `first`, the start of its first part. */
function partIn<T extends { part: string }>(
  schema: z.ZodType<T>,
  { parts }: Shape,
  cursor: string | null,
  first: NoInfer<T>,
): Outcome<T> {
  if (cursor === null) return good(first);
  const place = placeIn(schema, cursor);
  return place.ok && !parts.includes(place.value.part) ? failed('cursor_expired') : place;
}

const cursorOf = (place: object | null): string | null =>
  place === null ? null : JSON.stringify(place);

// ---------- one call ----------

type Row = JsonObject;

interface Page<Next> {
  rows: Row[];
  /** Where the list goes on; `null` at the end. */
  next: Next | null;
  waitMs?: number;
}

/**
 * A failure as the caller must read it. A used cursor the vendor refuses with 400 is
 * `cursor_expired` (V1). A 403 from a list that already gave a page is `rate_limited`: the right was
 * there a moment ago, and Pipedrive answers overuse with 403 in the end.
 */
function failureOf(
  answer: Extract<CallOutcome, { ok: false }>,
  at: string | undefined,
  gave: boolean,
): Failure {
  if (at !== undefined && answer.status === 400) return failed('cursor_expired');
  return failed(gave && answer.status === 403 ? 'rate_limited' : answer.code);
}

/** One page of a list, from the vendor's cursor `at`; `gave`: the list gave a page before. */
async function ask(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  at?: string,
  gave = at !== undefined,
): Promise<Outcome<Page<string | number>>> {
  const answer = await ctx.call(operation, at === undefined ? input : { ...input, cursor: at });
  if (!answer.ok) return failureOf(answer, at, gave);
  const { rows, next = null, waitMs } = answer.value as unknown as Partial<Page<string | number>>;
  // The place just used would be read without end.
  if (rows === undefined || (next !== null && next === at)) return failed('bad_answer');
  return good({ rows, next, ...(waitMs !== undefined && { waitMs }) });
}

/** The same for a list in one answer or by cursor, whose next place is a text. */
async function askByCursor(...args: Parameters<typeof ask>): Promise<Outcome<Page<string>>> {
  const page = await ask(...args);
  if (!page.ok) return page;
  const { next } = page.value;
  return typeof next === 'number' ? failed('bad_answer') : good({ ...page.value, next });
}

/**
 * The page, unless it has more rows than any page may hold (`most`). It is looked at before its rows
 * are: an answer of 4 MB can hold a million empty ones, and as cells they would fill the memory
 * before the runner could refuse them.
 */
const notTooMany = <T>(
  page: Outcome<Page<T>>,
  most: number = SOURCE_LIMITS.pageRows,
): Outcome<Page<T>> => (page.ok && page.value.rows.length > most ? failed('bad_answer') : page);

interface StartPlace {
  start: number;
  last: string;
}

/**
 * One page of a list by `start` (V9). After the first page it starts one row early: that row must be
 * the last one of the page before, or rows have moved and one would be missed without a word:
 * `cursor_expired`. The early row is not handed on, so one row more than `size` is asked for, as far
 * as the vendor's largest page goes; at size 1 the read still moves on.
 */
async function askByStart(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  place: StartPlace | null,
  limit: { size: number; most: number } | null,
  idIn: (row: Row) => string = idOf,
): Promise<Outcome<Page<StartPlace>>> {
  const early = place === null ? 0 : 1;
  const start = (place?.start ?? 0) - early;
  const page = await ask(
    ctx,
    operation,
    {
      ...input,
      start,
      ...(limit !== null && { limit: Math.min(limit.size + early, limit.most) }),
    },
    undefined,
    place !== null,
  );
  if (!page.ok) return page;
  const { rows, next, waitMs } = page.value;
  const [first] = rows;
  if (place !== null && (first === undefined || idIn(first) !== place.last)) {
    return failed('cursor_expired');
  }
  const fresh = rows.slice(early);
  const wait = waitMs !== undefined && { waitMs };
  if (next === null) return good({ rows: fresh, next: null, ...wait });
  const end = fresh.at(-1);
  const last = end === undefined ? '' : idIn(end);
  // More is said to follow, but the read would not move on or could not check where it is.
  if (typeof next !== 'number' || next <= start + early || last === '') return failed('bad_answer');
  return good({ rows: fresh, next: { start: next, last }, ...wait });
}

// ---------- values ----------

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isPlain = (value: Json | undefined): value is string | number =>
  typeof value === 'string' || typeof value === 'number';

const own = (of: JsonObject, name: string): Json | undefined =>
  Object.hasOwn(of, name) ? of[name] : undefined;

/** Text of a text or a number; everything else is empty, which the runner refuses in an id. */
const plainText = (value: Json | undefined): string =>
  isPlain(value) ? (cellOf(value) ?? '') : '';
/** A number JSON cannot hold exactly is no id: two rows would have the same one. */
const idOf = ({ id }: Row): string =>
  typeof id === 'number' && !Number.isSafeInteger(id) ? '' : plainText(id);

/** A list without items is an empty cell. */
const wholeCell = (value: Json | undefined): Cell =>
  Array.isArray(value) && value.length === 0 ? null : cellOf(value);

/** The value of a list of e-mails or phones that is marked as primary, else the first one. */
function primaryCell(value: Json | undefined): Cell {
  if (!Array.isArray(value)) return wholeCell(value);
  const known = value
    .filter(isObject)
    .map((item) => ({ text: cellOf(item.value), primary: item.primary === true }))
    .filter(({ text }) => text !== null);
  return (known.find(({ primary }) => primary) ?? known[0])?.text ?? null;
}

/** Version 1 gives several choices as `41,42`, and a yes or no may be described as 1 or 0. */
function chosen(value: Json | undefined, { type, options }: SourceField): Json | undefined {
  if (type === 'multiChoice' && typeof value === 'string') return value.split(',');
  if (typeof value !== 'boolean' || hasOption(options, String(value))) return value;
  const digit = value ? '1' : '0';
  return hasOption(options, digit) ? digit : value;
}

/** A plain value as the cell of its field. */
function typedCell(field: SourceField, value: Json | undefined): Cell {
  switch (field.type) {
    case 'choice':
    case 'multiChoice':
      return choiceCell(chosen(value, field), field.options);
    case 'date':
    case 'dateTime':
      // A form nobody described is kept as it came.
      return isoTime(value) ?? wholeCell(value);
    case 'reference':
    case 'user': {
      const id = isObject(value) ? (own(value, 'value') ?? own(value, 'id')) : value;
      return isPlain(id) ? cellOf(id) : wholeCell(value);
    }
    default:
      return wholeCell(value);
  }
}

// ---------- fields ----------

type Type = SourceField['type'];

/** The vendor's types. One that is not here is `other`, as JSON text when it is more than a value. */
const TYPES: ReadonlyMap<string, Type> = new Map<string, Type>([
  ['varchar', 'text'],
  ['varchar_auto', 'text'],
  ['varchar_options', 'text'],
  ['text', 'longText'],
  ['int', 'number'],
  ['double', 'number'],
  ['monetary', 'money'],
  ['boolean', 'boolean'],
  ['date', 'date'],
  ['daterange', 'date'],
  ['time', 'text'],
  ['timerange', 'text'],
  ['address', 'text'],
  ['phone', 'phone'],
  ['enum', 'choice'],
  ['status', 'choice'],
  ['visible_to', 'choice'],
  ['set', 'multiChoice'],
  ['user', 'user'],
  ['org', 'reference'],
  ['people', 'reference'],
  ['lead', 'reference'],
  ['activity', 'reference'],
  ['product', 'reference'],
  ['project', 'reference'],
  ['pipeline', 'reference'],
  ['stage', 'reference'],
]);
/** What a field of these types refers to. */
const REFERS: ReadonlyMap<string, string> = new Map([
  ['org', 'organizations'],
  ['people', 'persons'],
  ['lead', 'leads'],
  ['activity', 'activities'],
  ['product', 'products'],
]);
/** Standard fields that refer to a row whatever their type says (often a number). */
const LINKS: ReadonlyMap<string, string | undefined> = new Map([
  ['org_id', 'organizations'],
  ['organization_id', 'organizations'],
  ['person_id', 'persons'],
  ['deal_id', 'deals'],
  ['source_deal_id', 'deals'],
  ['lead_id', 'leads'],
  ['product_id', 'products'],
  ['activity_id', 'activities'],
  ['next_activity_id', 'activities'],
  ['last_activity_id', 'activities'],
  // Neither is an object: `pipelines` has them both.
  ['pipeline_id', undefined],
  ['stage_id', undefined],
]);
/** Standard fields that hold a list of values, each with a label. */
const VALUE_LISTS: ReadonlyMap<string, Type> = new Map<string, Type>([
  ['emails', 'email'],
  ['phones', 'phone'],
  ['ims', 'text'],
]);
/** The column with a whole such list. */
const ALL = 'all';

interface Part {
  name: string;
  type: Type;
  /** Documented for custom fields only. */
  custom?: true;
}
const text = (...names: string[]): Part[] => names.map((name) => ({ name, type: 'text' }));
const ZONE: Part = { name: 'timezone_name', type: 'text', custom: true };
/** What a value of these types has besides its main one: each part gets a column of its own. */
const PARTS: ReadonlyMap<string, readonly Part[]> = new Map<string, readonly Part[]>([
  ['monetary', [{ name: 'currency', type: 'currency' }]],
  [
    'address',
    [
      ...text('country', 'admin_area_level_1', 'admin_area_level_2', 'locality', 'sublocality'),
      ...text('route', 'street_number', 'subpremise', 'postal_code'),
      { name: 'formatted_address', type: 'text', custom: true },
    ],
  ],
  ['daterange', [{ name: 'until', type: 'date' }]],
  ['time', [ZONE]],
  ['timerange', [{ name: 'until', type: 'text' }, ZONE]],
]);
const PART_NAMES = [...new Set([ALL, ...[...PARTS.values()].flat().map((part) => part.name)])];

/**
 * Names in a list of fields that the rows spell otherwise, by object. A row that has the name of the
 * list after all is read by that one (`readerOf`), so a wrong guess here empties no column.
 */
const RENAMED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  activities: {
    user_id: 'owner_id',
    assigned_to_user_id: 'owner_id',
    created_by_user_id: 'creator_user_id',
    busy_flag: 'busy',
  },
  organizations: { label: 'label_ids' },
  persons: { email: 'emails', phone: 'phones', im: 'ims', label: 'label_ids' },
  deals: { label: 'label_ids' },
  leads: { label: 'label_ids' },
};
/** What a row hangs on is given also when the list of fields does not name it. */
const ALWAYS: Readonly<Record<string, readonly string[]>> = {
  activities: ['deal_id', 'lead_id', 'person_id', 'org_id'],
  notes: ['deal_id', 'lead_id', 'person_id', 'org_id'],
};

/** A field as both versions describe it. */
interface Definition {
  key: string;
  name: string;
  custom: boolean;
  type: string;
  options: { value: string; label: string }[] | undefined;
  /** The vendor does not send it unless asked by name. */
  unsent: boolean;
}

/** `|` parts the labels in a cell, so it is written `/` inside one. */
const optionOf = (id: Json | undefined, label: Json | undefined) => ({
  value: plainText(id),
  label: plainText(label).replaceAll('|', '/'),
});

function definitionOf(object: string, row: Row): Definition {
  const key = plainText(row.field_code ?? row.key);
  const renamed = own(RENAMED[object] ?? {}, key);
  const custom = row.is_custom_field === true || row.edit_flag === true;
  return {
    key: !custom && typeof renamed === 'string' ? renamed : key,
    name: plainText(row.field_name ?? row.name),
    custom,
    type: plainText(row.field_type),
    options: Array.isArray(row.options)
      ? row.options.filter(isObject).map((option) => optionOf(option.id, option.label))
      : undefined,
    unsent: row.is_optional_response_field === true,
  };
}

const TIME_KEY = /_time$/;

/** The type of a field, and what it refers to. */
function kindOf({ key, custom, type }: Definition): Pick<SourceField, 'type' | 'refersTo'> {
  if (!custom && LINKS.has(key)) {
    const refersTo = LINKS.get(key);
    return { type: 'reference', ...(refersTo !== undefined && { refersTo }) };
  }
  if (!custom && key === 'currency') return { type: 'currency' };
  // `add_time` and the like are called dates and hold a time.
  if (!custom && type === 'date' && TIME_KEY.test(key)) return { type: 'dateTime' };
  const refersTo = REFERS.get(type);
  return { type: TYPES.get(type) ?? 'other', ...(refersTo !== undefined && { refersTo }) };
}

/** The columns of a field: its own, then one for each part of its value. */
function columnsOf(def: Definition): SourceField[] {
  const { key, name, custom, options } = def;
  // S10: the vendor's key, or the label of a custom field, whose key says nothing.
  const column = custom ? name || key : key;
  const base = { key, column, label: name || key, custom };
  const part = (suffix: string, type: Type): SourceField => ({
    key: `${key}_${suffix}`,
    column: `${column}_${suffix}`,
    label: `${base.label} (${suffix})`,
    custom,
    type,
  });
  const list = custom ? undefined : VALUE_LISTS.get(key);
  if (list !== undefined) return [{ ...base, type: list }, part(ALL, 'other')];
  const kind = kindOf(def);
  const chooses = kind.type === 'choice' || kind.type === 'multiChoice';
  return [
    { ...base, ...kind, ...(chooses && options !== undefined && { options }) },
    ...(PARTS.get(def.type) ?? [])
      .filter((one) => custom || one.custom !== true)
      .map((one) => part(one.name, one.type)),
  ];
}

/** A standard field the list of fields may not name, called as the rows call it. */
const plainField = (key: string, type = 'varchar'): SourceField[] =>
  columnsOf({ key, name: key, custom: false, type, options: undefined, unsent: false });

/** A page of fields: each key once, and what is over the most a page may hold is counted. */
function fieldPage(
  object: string,
  fields: readonly SourceField[],
  place: object | null,
  unsent = 0,
): Outcome<Paged<SourceField>> {
  const seen = new Set<string>();
  const once = fields.filter(({ key }) => !seen.has(key) && seen.add(key));
  const items = once.slice(0, SOURCE_LIMITS.pageRows);
  const over = once.length - items.length;
  const notices: SourceNotice[] = [];
  if (unsent > 0) notices.push({ code: 'fields_not_sent', object, count: unsent });
  if (over > 0) notices.push({ code: 'too_many_fields', object, count: over });
  return good({ items, cursor: cursorOf(place), ...(notices.length > 0 && { notices }) });
}

/** The columns of the standard or the custom ones, without those the vendor does not send. */
const columnsIn = (defs: readonly Definition[], custom: boolean): SourceField[] =>
  defs.filter((def) => def.custom === custom && !def.unsent).flatMap(columnsOf);
const unsentIn = (defs: readonly Definition[], custom?: boolean): number =>
  defs.filter((def) => def.unsent && (custom === undefined || def.custom === custom)).length;

/** The standard fields of one page of the list: the id first, on the first page, and never twice. */
function standardIn(defs: readonly Definition[], first: boolean, not: readonly string[]) {
  const all = columnsIn(defs, false).filter((field) => !not.includes(field.key));
  const others = all.filter((field) => field.key !== 'id');
  if (!first) return others;
  return [
    ...(all.length > others.length ? all.filter((f) => f.key === 'id') : plainField('id')),
    ...others,
  ];
}

/**
 * The fields of every object but leads. Standard ones come before custom ones over all pages, so that
 * a label never takes the name of a vendor's key: a list of more than one page is read twice, first
 * for the standard fields and then for the custom ones.
 */
async function fieldsOf(
  ctx: SourceContext,
  object: string,
  shape: Shape,
  cursor: string | null,
): Promise<Outcome<Paged<SourceField>>> {
  const place = cursor === null ? null : placeIn(fieldPlace, cursor);
  if (place !== null && !place.ok) return place;
  const { part, at } = place?.value ?? { part: 'standard' as const, at: undefined };
  const answer = await askByCursor(ctx, 'import_fields', { object }, at, place !== null);
  const page = notTooMany(answer, DESCRIBED);
  if (!page.ok) return page;
  const { rows, next } = page.value;
  const defs = rows.map((row) => definitionOf(object, row));
  if (part === 'custom') {
    const after = next === null ? null : { part, at: next };
    return fieldPage(object, columnsIn(defs, true), after, unsentIn(defs, true));
  }
  const archived = hasArchive(shape);
  const fields = standardIn(defs, place === null, archived ? [ARCHIVED] : []);
  if (next !== null) return fieldPage(object, fields, { part, at: next }, unsentIn(defs, false));
  for (const key of ALWAYS[object] ?? []) {
    if (!fields.some((field) => field.key === key)) fields.push(...plainField(key));
  }
  if (archived) fields.push(...plainField(ARCHIVED, 'boolean'));
  if (place !== null) return fieldPage(object, fields, { part: 'custom' }, unsentIn(defs, false));
  return fieldPage(object, [...fields, ...columnsIn(defs, true)], null, unsentIn(defs));
}

/** Leads: their own fields, then their labels as options of one, then the custom fields of deals. */
async function leadFields(
  ctx: SourceContext,
  cursor: string | null,
): Promise<Outcome<Paged<SourceField>>> {
  const object = 'leads';
  const place = cursor === null ? null : placeIn(leadFieldPlace, cursor);
  if (place !== null && !place.ok) return place;
  const at = place?.value ?? null;

  if (at?.part === 'custom') {
    const answer = await askByCursor(ctx, 'import_fields', { object: 'deals' }, at.at);
    const page = notTooMany(answer, DESCRIBED);
    if (!page.ok) return page;
    const defs = page.value.rows.map((row) => definitionOf('deals', row));
    const { next } = page.value;
    const after = next === null ? null : { part: 'custom', at: next };
    return fieldPage(object, columnsIn(defs, true), after, unsentIn(defs, true));
  }
  if (at?.part === 'labels') {
    const answer = await askByCursor(ctx, 'import_fields', { object: 'lead_labels' });
    const page = notTooMany(answer, DESCRIBED);
    if (!page.ok) return page;
    const labels = columnsOf({
      key: 'label_ids',
      name: at.label ?? '',
      custom: false,
      type: 'set',
      options: page.value.rows.map((row) => optionOf(row.id, row.name)),
      unsent: false,
    });
    return fieldPage(object, [...labels, ...plainField(ARCHIVED, 'boolean')], { part: 'custom' });
  }
  const answer = await askByStart(ctx, 'import_fields', { object }, at, null, (row) =>
    plainText(row.key),
  );
  const page = notTooMany(answer, DESCRIBED);
  if (!page.ok) return page;
  const { rows, next } = page.value;
  const defs = rows.map((row) => definitionOf(object, row));
  const label = defs.find((def) => def.key === 'label_ids')?.name ?? at?.label;
  const named = label !== undefined && { label };
  return fieldPage(
    object,
    standardIn(defs, at === null, ['label_ids', ARCHIVED]),
    next === null ? { part: 'labels', ...named } : { part: 'standard', ...next, ...named },
  );
}

// ---------- rows ----------

/** The cell of each saved field, as a function of the row: the list is looked at once a page. */
function cellsOf(object: string, fields: readonly SourceField[]): ((row: Row) => Cell)[] {
  const keys = new Set(fields.map((field) => field.key));
  const renamed = Object.entries(RENAMED[object] ?? {});
  /**
   * The value of a field. Version 2 keeps custom fields together; version 1 has them beside the
   * others. A standard one is looked for under every spelling of its name.
   */
  const readerOf = (key: string, custom: boolean): ((row: Row) => Json | undefined) => {
    if (custom) {
      return (row) =>
        (isObject(row.custom_fields) ? own(row.custom_fields, key) : undefined) ?? own(row, key);
    }
    const names = [key, ...renamed.filter(([, name]) => name === key).map(([old]) => old)];
    return (row) => {
      const name = names.find((one) => Object.hasOwn(row, one));
      return name === undefined ? undefined : row[name];
    };
  };
  return fields.map((field) => {
    const { key, custom } = field;
    const valueIn = readerOf(key, custom);
    const partName = PART_NAMES.find(
      (name) => key.endsWith(`_${name}`) && keys.has(key.slice(0, -name.length - 1)),
    );
    if (partName !== undefined) {
      const wholeIn = readerOf(key.slice(0, -partName.length - 1), custom);
      return (row) => {
        const flat = valueIn(row);
        if (flat !== undefined) return typedCell(field, flat);
        const whole = wholeIn(row);
        if (partName === ALL) return wholeCell(whole);
        if (isObject(whole)) return typedCell(field, own(whole, partName));
        // The money of standard fields is in the currency of the row.
        const amount = partName === 'currency' && !custom && isPlain(whole);
        return amount ? typedCell(field, own(row, 'currency')) : null;
      };
    }
    if (keys.has(`${key}_${ALL}`)) return (row) => primaryCell(valueIn(row));
    const inParts = PART_NAMES.some((name) => keys.has(`${key}_${name}`));
    return (row) => {
      const value = valueIn(row);
      if (!inParts || !isObject(value)) return typedCell(field, value);
      const main = ['value', 'amount'].find((name) => Object.hasOwn(value, name));
      return typedCell(field, main === undefined ? value : value[main]);
    };
  });
}

const changedAt = (row: Row): string | null => isoTime(row.update_time) ?? isoTime(row.add_time);

/** Deleted rows are named, not handed on. A note says so by not being active. */
const isGone = (object: string, row: Row): boolean =>
  row.is_deleted === true || (object === 'notes' && row.active_flag === false);

function pageOf(
  q: ReadQuery,
  rows: readonly Row[],
  place: object | null,
  waitMs: number | undefined,
): Outcome<SourcePage> {
  const here = rows.filter((row) => !isGone(q.object, row));
  const gone = rows.filter((row) => isGone(q.object, row));
  const cells = cellsOf(q.object, q.fields);
  const table: Cell[][] = [];
  let chars = 0;
  for (const row of here) {
    const made: Cell[] = [];
    for (const cell of cells) {
      const text = cell(row);
      made.push(text);
      chars += text?.length ?? 0;
      // Fewer rows are asked for then; counted as they are made, before they fill the memory.
      if (chars > PAGE_CHARS) return failed('too_large');
    }
    table.push(made);
  }
  return good({
    table: {
      name: q.object,
      columns: q.fields.map((field) => field.column),
      rows: table,
    },
    ids: here.map(idOf),
    changedAt: here.map(changedAt),
    ...(gone.length > 0 && { deleted: gone.map(idOf) }),
    cursor: cursorOf(place),
    ...(waitMs !== undefined && { waitMs }),
  });
}

/** A time as the vendor takes it: cut to the second, so earlier and never later. */
function secondOf(at: string): string | null {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return null;
  return new Date(Math.floor(time / 1_000) * 1_000).toISOString().replace('.000Z', 'Z');
}

/** A page of one of an object's lists; `next` is the rest of the place in that list. */
type ListPage = Page<object> & { list: string };

async function readByCursor(
  ctx: SourceContext,
  q: ReadQuery,
  shape: Shape,
  asked: (list: string) => JsonObject,
): Promise<Outcome<ListPage>> {
  const place = partIn(cursorPlace, shape, q.cursor, firstOf(shape));
  if (!place.ok) return place;
  const { part, at } = place.value;
  const input = { ...asked(part), limit: Math.min(q.size, PAGE) };
  const page = notTooMany(await askByCursor(ctx, 'import_page', input, at));
  if (!page.ok) return page;
  const { next } = page.value;
  return good({ ...page.value, list: part, next: next === null ? null : { at: next } });
}

async function readByStart(
  ctx: SourceContext,
  q: ReadQuery,
  shape: Shape,
  asked: (list: string) => JsonObject,
): Promise<Outcome<ListPage>> {
  const place = partIn(startPlace, shape, q.cursor, firstOf(shape));
  if (!place.ok) return place;
  const { part, start, last } = place.value;
  const from = start === undefined || last === undefined ? null : { start, last };
  const limit = { size: q.size, most: PAGE };
  const page = notTooMany(await askByStart(ctx, 'import_page_v1', asked(part), from, limit));
  return page.ok ? good({ ...page.value, list: part }) : page;
}

/** The rows of the object's lists, one after the other. */
async function readLists(
  ctx: SourceContext,
  q: ReadQuery,
  shape: Shape,
): Promise<Outcome<SourcePage>> {
  const since = q.since === null ? undefined : secondOf(q.since.at);
  if (since === null) return failed('refused');
  const asked = (list: string): JsonObject => ({
    list,
    ...(since !== undefined && list !== NO_SINCE && { updated_since: since }),
  });

  const read = shape.by === 'cursor' ? readByCursor : readByStart;
  const got = await read(ctx, q, shape, asked);
  if (!got.ok) return got;
  const { list, next, waitMs } = got.value;
  let { rows } = got.value;
  if (since !== undefined && list === NO_SINCE) {
    const from = Date.parse(since);
    // One without a readable time may have changed.
    rows = rows.filter((row) => !(Date.parse(changedAt(row) ?? '') < from));
  }
  if (hasArchive(shape)) {
    const archived = list !== firstOf(shape).part;
    rows = rows.map((row) => ({ ...row, [ARCHIVED]: archived }));
  }
  const after = partAfter(shape, list);
  const onwards = after === undefined ? null : { part: after };
  return pageOf(q, rows, next === null ? onwards : { part: list, ...next }, waitMs);
}

/**
 * The lines of deals: the vendor gives them only for deals that are named, at most 100 a call. So two
 * kinds of page take turns. One reads deals, puts their ids into the cursor and has no rows; the next
 * ones read the lines of those deals to their end.
 */
async function readLines(
  ctx: SourceContext,
  q: ReadQuery,
  shape: Shape,
): Promise<Outcome<SourcePage>> {
  const place = partIn(linesPlace, shape, q.cursor, firstOf(shape));
  if (!place.ok) return place;
  const { part, at, gave = false, ids: named, line } = place.value;
  /** Where the deals go on when those of `at` are done with; `null` at the end. */
  const onwards = (next: string | undefined, lines: boolean): object | null => {
    if (next !== undefined) return { part, at: next, gave: lines };
    const after = partAfter(shape, part);
    return after === undefined ? null : { part: after, gave: lines };
  };

  if (named !== undefined) {
    const input = { list: 'deal_products', limit: Math.min(q.size, PAGE), deal_ids: named };
    const page = notTooMany(await askByCursor(ctx, 'import_page', input, line, gave));
    if (!page.ok) return page;
    const { rows, next, waitMs } = page.value;
    const more = { part, ...(at !== undefined && { at }), gave: true, ids: named, line: next };
    return pageOf(q, rows, next === null ? onwards(at, true) : more, waitMs);
  }
  const input = { list: part, limit: Math.min(q.size, DEALS_PAGE) };
  // The ids go into the cursor and then into one request, which takes no more of them.
  const page = notTooMany(await askByCursor(ctx, 'import_page', input, at), DEALS_PAGE);
  if (!page.ok) return page;
  const { rows, waitMs } = page.value;
  const next = page.value.next ?? undefined;
  const ids = rows.filter((row) => row.is_deleted !== true).map(idOf);
  if (!ids.every((id) => ID.safeParse(id).success)) return failed('bad_answer');
  const lines = { part, ...(next !== undefined && { at: next }), gave, ids };
  return pageOf(q, [], ids.length === 0 ? onwards(next, gave) : lines, waitMs);
}

// ---------- pipelines, users and files ----------

/**
 * The first page lists the pipelines, keeps their ids and names in the cursor and is empty; each page
 * after it reads the stages of one. Won and lost are the status of a deal here, not stages, so every
 * stage is `open`.
 */
async function pipelines(
  ctx: SourceContext,
  { cursor }: { cursor: string | null },
): Promise<Outcome<Paged<SourcePipeline>>> {
  const place = cursor === null ? null : placeIn(pipelinePlace, cursor);
  if (place !== null && !place.ok) return place;
  const { at, gave } = place?.value ?? { at: undefined, gave: false };
  const live = (rows: readonly Row[]) => rows.filter((row) => row.is_deleted !== true);
  const without = (code: string, count: number) => count > 0 && { notices: [{ code, count }] };

  if (place === null || !('left' in place.value)) {
    const page = await askByCursor(ctx, 'import_pipelines', { list: 'pipelines' }, at);
    if (!page.ok) return page;
    const { rows, next } = page.value;
    const left = live(rows).map((row) => [idOf(row), plainText(row.name)] as const);
    if (!left.every(([id]) => ID.safeParse(id).success)) return failed('bad_answer');
    const more = next !== null && { at: next };
    const goesOn = left.length > 0 || next !== null;
    return good({
      items: [],
      cursor: cursorOf(goesOn ? { ...more, gave, ...(left.length > 0 && { left }) } : null),
      ...without('deleted_pipelines', rows.length - left.length),
    });
  }

  const [[id, label] = ['', ''], ...left] = place.value.left;
  const input = { list: 'stages', pipeline_id: id };
  const page = await askByCursor(ctx, 'import_pipelines', input, undefined, gave);
  if (!page.ok) return page;
  const { rows, next } = page.value;
  // More stages than one answer holds: never a pipeline with only some of them.
  if (next !== null) return failed('too_large');
  const stages = live(rows)
    .map((row) => ({
      id: idOf(row),
      label: plainText(row.name),
      // Not a number is `bad_answer` by the runner: the order would be a guess.
      order: typeof row.order_nr === 'number' ? row.order_nr : Number.NaN,
      outcome: 'open' as const,
    }))
    .sort((a, b) => a.order - b.order);
  const goesOn = left.length > 0 || at !== undefined;
  const after = { ...(at !== undefined && { at }), gave: true, ...(left.length > 0 && { left }) };
  return good({
    items: [{ id, label, object: 'deals', field: 'pipeline_id', stages }],
    cursor: cursorOf(goesOn ? after : null),
    ...without('deleted_stages', rows.length - stages.length),
  });
}

/** What a file hangs on: the piece of work before the person, the person before the organization. */
const FILE_LINKS = ['deal_id', 'lead_id', 'product_id', 'activity_id', 'person_id', 'org_id'];

function fileOf(row: Row): SourceFile | null {
  for (const link of FILE_LINKS) {
    const object = LINKS.get(link);
    if (object === undefined || plainText(row[link]) === '') continue;
    const size = row.file_size;
    return {
      id: idOf(row),
      name: plainText(row.name) || plainText(row.file_name),
      size: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : null,
      object,
      // Empty, so `bad_answer`, when it is a number JSON cannot hold: it would name another record.
      recordId: idOf({ id: row[link] ?? null }),
    };
  }
  return null;
}

// ---------- the source ----------

export const pipedrive = defineIntakeSource({
  key: 'pipedrive',
  feature: 'intake.pipedrive',
  connectors: ['pipedrive'],
  kind: 'crm',
  operations: [
    'import_account',
    'import_fields',
    'import_page',
    'import_page_v1',
    'import_pipelines',
    'import_users',
    'import_files',
  ],
  params: [],
  // The smallest plan allows 20 requests in 2 seconds for everything that uses the token. A quarter
  // of a second between ours leaves more than half of them to the customer's other tools.
  pace: { minIntervalMs: 250, pageSize: PAGE, maxCalls: 1, timeoutMs: 10_000 },

  async account(ctx) {
    const answer = await ctx.call('import_account', {});
    if (!answer.ok) return failed(answer.code);
    const { company_id, company_name } = answer.value;
    return good({ id: cellOf(company_id), label: cellOf(company_name) });
  },

  /** The vendor lists no objects and names none, so the key is the label too. */
  async objects(_ctx, { cursor }) {
    if (cursor !== null) return failed('cursor_expired');
    const items = [...OBJECTS].map(([key, { changes }]) => ({
      key,
      label: key,
      idField: 'id',
      count: null,
      changes,
    }));
    return good({ items, cursor: null });
  },

  async fields(ctx, { object, cursor }) {
    const shape = OBJECTS.get(object);
    if (shape === undefined) return failed('not_found');
    return object === 'leads' ? leadFields(ctx, cursor) : fieldsOf(ctx, object, shape, cursor);
  },

  async read(ctx, q) {
    const shape = OBJECTS.get(q.object);
    if (shape === undefined) return failed('not_found');
    return shape.by === 'lines' ? readLines(ctx, q, shape) : readLists(ctx, q, shape);
  },

  pipelines,

  /** All users come in one answer, also those who left; it is cut here to what a page may hold. */
  async users(ctx, { cursor }) {
    const place = cursor === null ? null : placeIn(userPlace, cursor);
    if (place !== null && !place.ok) return place;
    const page = await askByCursor(ctx, 'import_users', {}, undefined, place !== null);
    if (!page.ok) return page;
    const { rows } = page.value;
    if (!rows.every((row) => Number.isSafeInteger(row.id))) return failed('bad_answer');
    const idIn = (row: Row): number => row.id as number;
    const left = rows
      .filter((row) => place === null || idIn(row) > place.value.after)
      .sort((a, b) => idIn(a) - idIn(b));
    const here = left.slice(0, SOURCE_LIMITS.pageRows);
    const end = here.at(-1);
    return good({
      items: here.map((row) => ({
        id: idOf(row),
        name: plainText(row.name),
        email: cellOf(row.email),
        active: row.active_flag === true && row.is_deleted !== true,
        role: plainText(row.role_id) || null,
      })),
      cursor: cursorOf(
        left.length > here.length && end !== undefined ? { after: idIn(end) } : null,
      ),
    });
  },

  async files(ctx, { cursor }) {
    const place = cursor === null ? null : placeIn(filePlace, cursor);
    if (place !== null && !place.ok) return place;
    const limit = { size: FILES_PAGE, most: FILES_PAGE };
    const page = notTooMany(await askByStart(ctx, 'import_files', {}, place?.value ?? null, limit));
    if (!page.ok) return page;
    const { rows, next } = page.value;
    const items = rows.map(fileOf).filter((file) => file !== null);
    const count = rows.length - items.length;
    return good({
      items,
      cursor: cursorOf(next),
      ...(count > 0 && { notices: [{ code: 'files_without_record', count }] }),
    });
  },
});
