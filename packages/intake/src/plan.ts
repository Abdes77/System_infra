// The import plan (design part 40, M2 and 14.3): profiles, the AI and a person all produce this
// one format. `planSchema` checks its shape, `planIssues` holds it against the tables and the
// workspace, `loadOrder` says in which order its objects load. Every name of a plan or a table is
// looked up in a Map or a Set: `constructor` and `__proto__` are names like any other.
import { isCurrency, isTimeZone } from '@erp/money';
import { z } from 'zod';
import { isDateFormat } from './date-format.ts';
import type { SourceTable } from './table.ts';
import type {
  IntakePlan,
  PlanField,
  PlanIssue,
  PlanObject,
  TargetField,
  TargetType,
  Transform,
} from './types.ts';

/** The largest size of each part of a plan; `bytes` is the whole plan as JSON in UTF-8. */
export const LIMITS = {
  objects: 50,
  fields: 200,
  columns: 20,
  map: 2000,
  label: 200,
  join: 20,
  separator: 10,
  maxLength: 100_000,
  bytes: 524_288,
} as const;

export const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

// ---- the shape

/** A name of a table, a column, a field or a type. */
const name = z.string().min(1);
/** The key of a new type or field. */
const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const label = z.string().min(1).max(LIMITS.label);

const fieldType = z.enum([
  'text',
  'longText',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'choice',
  'multiChoice',
  'reference',
  'user',
  'email',
  'phone',
  'url',
  'multiReference',
  'attachment',
  'orgUnit',
  'legalEntity',
]);

const optionRef = z.union([
  z.strictObject({ optionId: z.string() }),
  z.strictObject({ newOption: label }),
]);
type OptionMap = Record<string, z.infer<typeof optionRef>>;
/**
 * Read as a `Map`: the keys are texts of cells, and `z.record` leaves `__proto__` out without a word.
 * `fromEntries` defines own members, so nothing is assigned to a prototype. What is no plain object is
 * no map.
 */
const optionMap: z.ZodType<OptionMap, OptionMap> = z
  .custom<OptionMap>()
  .transform((map) => (z.core.util.isPlainObject(map) ? new Map(Object.entries(map)) : null))
  .pipe(
    z
      .map(z.string(), optionRef)
      .refine((map) => map.size <= LIMITS.map, `more than ${LIMITS.map} entries`),
  )
  .transform((map): OptionMap => Object.fromEntries(map));
const other = z.enum(['new', 'empty', 'error']);

const decimal = z.enum(['.', ',']);
const thousands = z.string().optional();
const trueOrFalse = z.array(z.string());

const transform = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('text'),
    maxLength: z.number().int().min(1).max(LIMITS.maxLength).optional(),
  }),
  z.strictObject({ kind: z.literal('name_part'), part: z.enum(['first', 'last']) }),
  z.strictObject({ kind: z.literal('email') }),
  z.strictObject({ kind: z.literal('url') }),
  z.strictObject({
    kind: z.literal('phone'),
    defaultCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
  }),
  z.strictObject({ kind: z.literal('number'), decimal, thousands }),
  z.strictObject({
    kind: z.literal('money'),
    decimal,
    thousands,
    currency: z.union([z.strictObject({ fixed: z.string() }), z.strictObject({ column: name })]),
  }),
  z.strictObject({ kind: z.literal('date'), format: z.string() }),
  z.strictObject({ kind: z.literal('dateTime'), format: z.string(), zone: z.string() }),
  z.strictObject({ kind: z.literal('boolean'), trueValues: trueOrFalse, falseValues: trueOrFalse }),
  z.strictObject({ kind: z.literal('choice'), map: optionMap, other }),
  z.strictObject({
    kind: z.literal('multiChoice'),
    separator: z.string().min(1).max(LIMITS.separator),
    map: optionMap,
    other,
  }),
  z.strictObject({
    kind: z.literal('reference'),
    object: name,
    by: z.union([z.literal('sourceId'), z.strictObject({ column: name })]),
  }),
  z.strictObject({ kind: z.literal('user'), by: z.enum(['email', 'sourceId']) }),
]);

const planField = z.strictObject({
  to: z.union([
    z.strictObject({ fieldKey: name }),
    z.strictObject({ newField: z.strictObject({ key, type: fieldType, label }) }),
    z.strictObject({ system: z.literal('ownerId') }),
  ]),
  from: z.union([
    z.strictObject({ column: name }),
    z.strictObject({
      columns: z.array(name).min(1).max(LIMITS.columns),
      join: z.string().max(LIMITS.join),
    }),
    z.strictObject({ constant: z.string() }),
  ]),
  transform,
  onError: z.enum(['skip_value', 'skip_row']),
});

const planObject = z.strictObject({
  source: name,
  target: z.union([
    z.strictObject({ typeKey: name }),
    z.strictObject({ newType: z.strictObject({ key, label }) }),
  ]),
  sourceId: name.optional(),
  match: z.discriminatedUnion('by', [
    z.strictObject({ by: z.literal('link') }),
    z.strictObject({ by: z.literal('field'), fieldKey: name }),
  ]),
  fields: z.array(planField).max(LIMITS.fields),
});

/**
 * The shape of `IntakePlan`: an unknown member is refused at every depth. The `path` of its errors
 * holds the keys of option maps, which are texts of cells: whoever logs an error leaves `path` out.
 * The paths of `planIssues` hold none.
 */
export const planSchema = z
  .strictObject({ version: z.literal(1), objects: z.array(planObject).max(LIMITS.objects) })
  .refine((plan) => jsonBytes(plan) <= LIMITS.bytes, `the plan is over ${LIMITS.bytes} bytes`);

// ---- the order

/** The key of a field in `AppliedRow.values`. */
function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

interface ReferenceGraph {
  /** By source, in the plan's order: the other sources its references name. */
  edges: Map<string, Set<string>>;
  /** The references of an object to itself. */
  later: { object: string; field: string }[];
}

function referenceGraph(plan: IntakePlan): ReferenceGraph {
  const edges = new Map<string, Set<string>>();
  for (const { source } of plan.objects) edges.set(source, new Set());
  const selves = new Map<string, Set<string>>();
  const later: ReferenceGraph['later'] = [];
  for (const { source, fields } of plan.objects) {
    const self = selves.get(source) ?? new Set<string>();
    selves.set(source, self);
    for (const { to, transform } of fields) {
      if (transform.kind !== 'reference' || !edges.has(transform.object)) continue;
      if (transform.object !== source) {
        edges.get(source)?.add(transform.object);
        continue;
      }
      const field = valueKey(to);
      if (!self.has(field)) later.push({ object: source, field });
      self.add(field);
    }
  }
  return { edges, later };
}

/** The levels of the sources that can be ordered, and the sources that cannot, in plan order. */
function orderSources(edges: ReferenceGraph['edges']): { levels: string[][]; rest: string[] } {
  const levels: string[][] = [];
  const placed = new Set<string>();
  let rest = [...edges.keys()];
  while (rest.length > 0) {
    const ready = rest.filter((source) => {
      for (const target of edges.get(source) ?? []) if (!placed.has(target)) return false;
      return true;
    });
    if (ready.length === 0) break;
    levels.push(ready);
    for (const source of ready) placed.add(source);
    rest = rest.filter((source) => !placed.has(source));
  }
  return { levels, rest };
}

/**
 * Objects by source in levels: every reference points to an earlier level, references of an object
 * to itself are filled `later`. What a cycle keeps from being ordered is one last level.
 */
export function loadOrder(plan: IntakePlan): {
  levels: string[][];
  later: { object: string; field: string }[];
} {
  const { edges, later } = referenceGraph(plan);
  const { levels, rest } = orderSources(edges);
  if (rest.length > 0) levels.push(rest);
  return { levels, later };
}

/** For every source that could not be ordered: the sources its references lead to. */
function reachable(edges: ReferenceGraph['edges']): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const source of orderSources(edges).rest) {
    const seen = new Set(edges.get(source));
    // A Set visits what is added while it is walked, each entry once.
    for (const next of seen) for (const target of edges.get(next) ?? []) seen.add(target);
    out.set(source, seen);
  }
  return out;
}

// ---- against the tables and the workspace

type FieldType = TargetField['type'];

/** Which transform may fill which field type; `ownerId` takes `user` alone. */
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

export const THOUSANDS: ReadonlySet<string> = new Set([' ', '.', ',', "'"]);

const targetKey = ({ target }: PlanObject) =>
  'typeKey' in target ? target.typeKey : target.newType.key;

/** The columns any member of the plan names, by the source whose table holds them. */
function namedColumns(plan: IntakePlan): Map<string, Set<string>> {
  const named = new Map<string, Set<string>>();
  const add = (source: string, column: string) => {
    const columns = named.get(source) ?? new Set<string>();
    named.set(source, columns.add(column));
  };
  for (const { source, sourceId, fields } of plan.objects) {
    if (sourceId !== undefined) add(source, sourceId);
    for (const { from, transform } of fields) {
      if ('column' in from) add(source, from.column);
      if ('columns' in from) for (const column of from.columns) add(source, column);
      if (transform.kind === 'money' && 'column' in transform.currency) {
        add(source, transform.currency.column);
      }
      if (transform.kind === 'reference' && transform.by !== 'sourceId') {
        add(transform.object, transform.by.column);
      }
    }
  }
  return named;
}

interface Table {
  columns: readonly string[];
  has: ReadonlySet<string>;
}
/** A field of the workspace by its key, by the key of its type. */
type Types = Map<string, Map<string, TargetField>>;
/** What the first use of a new field's key said of it. */
interface NewField {
  type: FieldType;
  label: string;
  referenceTo: string | undefined;
}

/** What every check of one plan looks up. */
interface Context {
  tables: Map<string, Table>;
  types: Types;
  /** The first object of each source. */
  objects: Map<string, PlanObject>;
  named: Map<string, Set<string>>;
  reach: Map<string, Set<string>>;
  /** The sources of the objects checked so far. */
  seenSources: Set<string>;
  /** The sources whose cycle is already reported. */
  cycles: Set<string>;
  newTypes: Map<string, string>; // label by key
  newFields: Map<string, Map<string, NewField>>; // by the type they are added to, then key
  error: (path: string, code: PlanIssue['code']) => void;
  warning: (path: string, code: PlanIssue['code']) => void;
}

/** The first entry of each name wins. */
function byName<T, V>(items: readonly T[], nameOf: (item: T) => string, value: (item: T) => V) {
  const out = new Map<string, V>();
  for (const item of items) if (!out.has(nameOf(item))) out.set(nameOf(item), value(item));
  return out;
}

/** Whether a new key is used with another type, label or referenced type than at its first use. */
function contradicts(context: Context, object: PlanObject, field: PlanField): boolean {
  const { to, transform } = field;
  if (!('newField' in to)) return false;
  const { key, type, label } = to.newField;
  const referenced =
    transform.kind === 'reference' ? context.objects.get(transform.object) : undefined;
  const referenceTo = referenced && targetKey(referenced);
  const scope = `${'typeKey' in object.target ? 'type' : 'new'} ${targetKey(object)}`;
  const fields = context.newFields.get(scope) ?? new Map<string, NewField>();
  context.newFields.set(scope, fields);
  const first = fields.get(key);
  if (!first) {
    fields.set(key, { type, label, referenceTo });
    return false;
  }
  first.referenceTo ??= referenceTo;
  if (first.type !== type || first.label !== label) return true;
  return referenceTo !== undefined && referenceTo !== first.referenceTo;
}

function checkReference(
  context: Context,
  source: string,
  transform: Extract<Transform, { kind: 'reference' }>,
  field: TargetField | undefined,
  path: string,
): void {
  const { object, by } = transform;
  const referenced = context.objects.get(object);
  if (!referenced) {
    context.error(`${path}.object`, 'unknown_reference_object');
    return;
  }
  // A referenced object of an unknown type is reported where it names the type.
  const known = !('typeKey' in referenced.target) || context.types.has(referenced.target.typeKey);
  if (field && known && targetKey(referenced) !== field.referenceTo) {
    context.error(`${path}.object`, 'unknown_reference_object');
  }
  const inCycle = object !== source && context.reach.get(object)?.has(source) === true;
  if (inCycle && !context.cycles.has(source)) {
    context.cycles.add(source);
    context.error(`${path}.object`, 'reference_cycle');
  }
  if (by === 'sourceId') {
    if (referenced.sourceId === undefined) context.error(`${path}.by`, 'unknown_column');
  } else if (context.tables.get(object)?.has.has(by.column) === false) {
    context.error(`${path}.by.column`, 'unknown_column');
  }
}

/**
 * The checks of one transform, in the order of its members. `fits` says that the field is known
 * and takes the transform; `field` is that field when the workspace has it already.
 */
function checkTransform(
  context: Context,
  source: string,
  transform: Transform,
  fits: boolean,
  field: TargetField | undefined,
  path: string,
): void {
  const { error } = context;
  const table = context.tables.get(source);
  switch (transform.kind) {
    case 'text':
      if ((transform.maxLength ?? 0) > LIMITS.maxLength) error(`${path}.maxLength`, 'too_large');
      break;
    case 'number':
    case 'money': {
      const { decimal, thousands } = transform;
      if (thousands !== undefined && (thousands === decimal || !THOUSANDS.has(thousands))) {
        error(`${path}.thousands`, 'bad_format');
      }
      if (transform.kind === 'number') break;
      const { currency } = transform;
      if ('fixed' in currency) {
        if (!isCurrency(currency.fixed)) error(`${path}.currency.fixed`, 'unknown_currency');
      } else if (table && !table.has.has(currency.column)) {
        error(`${path}.currency.column`, 'unknown_column');
      }
      break;
    }
    case 'date':
    case 'dateTime':
      if (!isDateFormat(transform.format)) error(`${path}.format`, 'bad_format');
      if (transform.kind === 'dateTime' && !isTimeZone(transform.zone)) {
        error(`${path}.zone`, 'bad_zone');
      }
      break;
    case 'choice':
    case 'multiChoice': {
      if (transform.kind === 'multiChoice' && transform.separator.length > LIMITS.separator) {
        error(`${path}.separator`, 'too_large');
      }
      const entries = Object.entries(transform.map);
      if (entries.length > LIMITS.map) error(`${path}.map`, 'too_large');
      const options = new Set(field?.options?.map((option) => option.id));
      // An entry is named by its number: its key is the text of a cell, and issues are logged.
      for (const [n, [, ref]] of entries.entries()) {
        if ('newOption' in ref) {
          if (ref.newOption.length > LIMITS.label) {
            error(`${path}.map.${n}.newOption`, 'too_large');
          }
        } else if (fits && !options.has(ref.optionId)) {
          error(`${path}.map.${n}.optionId`, 'unknown_option');
        }
      }
      break;
    }
    case 'reference':
      // Without a fitting field there is no type the referenced object could contradict.
      checkReference(context, source, transform, fits ? field : undefined, path);
      break;
  }
}

/** The checks of one field of an object; `seen` holds the value keys of the fields before it. */
function checkField(
  context: Context,
  object: PlanObject,
  planned: PlanField,
  seen: Set<string>,
  path: string,
): void {
  const { error } = context;
  const { to, from, transform } = planned;
  const existing = 'typeKey' in object.target;
  const fields = 'typeKey' in object.target ? context.types.get(object.target.typeKey) : undefined;
  const value = valueKey(to);
  const repeated = seen.has(value);
  seen.add(value);

  let field: TargetField | undefined; // the field of the workspace
  let fits: boolean | undefined; // left open when the field is not known
  if ('fieldKey' in to) {
    field = fields?.get(to.fieldKey);
    // Under a new type no field exists; under an unknown type nobody can say.
    if (!field && (!existing || fields)) error(`${path}.to.fieldKey`, 'unknown_field');
    if (field && !field.writable) error(`${path}.to.fieldKey`, 'field_not_writable');
    if (repeated) error(`${path}.to.fieldKey`, 'duplicate_target');
    if (field) fits = FILLS[transform.kind].includes(field.type);
  } else if ('newField' in to) {
    const contradicted = contradicts(context, object, planned);
    if (repeated || fields?.has(to.newField.key) || contradicted) {
      error(`${path}.to.newField.key`, 'duplicate_target');
    }
    if (to.newField.label.length > LIMITS.label) error(`${path}.to.newField.label`, 'too_large');
    fits = FILLS[transform.kind].includes(to.newField.type);
  } else {
    if (repeated) error(`${path}.to.system`, 'duplicate_target');
    fits = transform.kind === 'user';
  }

  const table = context.tables.get(object.source);
  const checkColumn = (column: string, at: string) => {
    if (table && !table.has.has(column)) error(at, 'unknown_column');
  };
  if ('column' in from) checkColumn(from.column, `${path}.from.column`);
  if ('columns' in from) {
    if (from.columns.length > LIMITS.columns) error(`${path}.from.columns`, 'too_large');
    from.columns.forEach((column, n) => {
      checkColumn(column, `${path}.from.columns.${n}`);
    });
    if (from.join.length > LIMITS.join) error(`${path}.from.join`, 'too_large');
  }

  if (fits === false) error(`${path}.transform.kind`, 'transform_not_for_type');
  checkTransform(context, object.source, transform, fits === true, field, `${path}.transform`);
}

/** The match field must be a field of the type that a field of the object fills, and indexed. */
function checkMatch(context: Context, object: PlanObject, path: string): void {
  const { match, target } = object;
  if (match.by !== 'field') return;
  const fields = 'typeKey' in target ? context.types.get(target.typeKey) : undefined;
  if ('typeKey' in target && !fields) return;
  const field = fields?.get(match.fieldKey);
  const fills = object.fields.filter(({ to }) => valueKey(to) === match.fieldKey);
  const added = fills.some(({ to }) => 'newField' in to);
  const filled = added || (field !== undefined && fills.some(({ to }) => 'fieldKey' in to));
  if (!filled) context.error(`${path}.fieldKey`, 'match_field_unknown');
  else if (!field?.indexed) context.error(`${path}.fieldKey`, 'match_field_not_indexed');
}

function checkObject(context: Context, object: PlanObject, path: string): void {
  const { error, warning } = context;
  const { source, target, sourceId } = object;
  const table = context.tables.get(source);
  const first = !context.seenSources.has(source);
  context.seenSources.add(source);
  if (!first) error(`${path}.source`, 'duplicate_source');
  else if (!table) error(`${path}.source`, 'unknown_source');

  if ('typeKey' in target) {
    const fields = context.types.get(target.typeKey);
    if (!fields) error(`${path}.target.typeKey`, 'unknown_type');
    const filled = new Set(object.fields.map(({ to }) => valueKey(to)));
    for (const field of fields?.values() ?? []) {
      if (field.required && field.writable && !filled.has(field.key)) {
        warning(`${path}.target.${field.key}`, 'required_not_mapped');
      }
    }
  } else {
    const { key, label } = target.newType;
    const earlier = context.newTypes.get(key);
    if (earlier === undefined) context.newTypes.set(key, label);
    if (context.types.has(key) || (earlier !== undefined && earlier !== label)) {
      error(`${path}.target.newType.key`, 'duplicate_target');
    }
    if (label.length > LIMITS.label) error(`${path}.target.newType.label`, 'too_large');
  }

  if (sourceId !== undefined && table && !table.has.has(sourceId)) {
    error(`${path}.sourceId`, 'unknown_column');
  }
  checkMatch(context, object, `${path}.match`);

  if (object.fields.length > LIMITS.fields) error(`${path}.fields`, 'too_large');
  const seen = new Set<string>();
  object.fields.forEach((field, f) => {
    checkField(context, object, field, seen, `${path}.fields.${f}`);
  });

  if (!first) return;
  const named = context.named.get(source);
  table?.columns.forEach((column, n) => {
    if (!named?.has(column)) warning(`${path}.columns.${n}`, 'column_not_used');
  });
}

/**
 * What is wrong with a plan that passed `planSchema`, held against the tables it reads and the
 * types of the workspace; in the order of the plan. A plan built in code is also held against the
 * sizes of the schema.
 */
export function planIssues(
  plan: IntakePlan,
  {
    tables,
    targets,
  }: {
    tables: readonly Pick<SourceTable, 'name' | 'columns'>[];
    targets: readonly TargetType[];
  },
): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const context: Context = {
    tables: byName(
      tables,
      (table) => table.name,
      ({ columns }) => ({ columns, has: new Set(columns) }),
    ),
    types: byName(
      targets,
      (type) => type.key,
      (type) =>
        byName(
          type.fields,
          (field) => field.key,
          (field) => field,
        ),
    ),
    objects: byName(
      plan.objects,
      (object) => object.source,
      (object) => object,
    ),
    named: namedColumns(plan),
    reach: reachable(referenceGraph(plan).edges),
    seenSources: new Set(),
    cycles: new Set(),
    newTypes: new Map(),
    newFields: new Map(),
    error: (path, code) => issues.push({ path, code, level: 'error' }),
    warning: (path, code) => issues.push({ path, code, level: 'warning' }),
  };
  if (jsonBytes(plan) > LIMITS.bytes) context.error('', 'too_large');
  if (plan.objects.length > LIMITS.objects) context.error('objects', 'too_large');
  plan.objects.forEach((object, o) => {
    checkObject(context, object, `objects.${o}`);
  });
  return issues;
}
