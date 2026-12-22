// Field builders: the vocabulary every setting is declared in (design part 37, M6;
// autobuild/SPEC.md Q37.120). Ported from the owner's repository (THIRD_PARTY.md), adapted:
// labels are catalog keys, the text formats are fewer, and `money`, `duration` and `time` are new.
//
// A field is two things from one builder call: the zod schema that checks a value, and a
// JSON-only description of that value (kind, limits, unit, options with label keys, nested
// item, properties and inner fields) that a form can be drawn from without knowing the setting.
//
// Rules the builders keep:
// - Values are plain JSON (stored in `jsonb` and hashed).
// - A schema may tidy a value (trim text, lower-case a color, sort a multiple choice) but never
//   change its type, and tidying twice gives the same result as tidying once.
// - Objects are strict: an unknown property is an error, not something dropped silently.
// - Problems carry a zod issue code; custom rules use the code `custom` with a short token as
//   the issue message (never text for a person: the screen words problems from the catalog).
import { isCurrency } from '@erp/money';
import { z } from 'zod';
import { assertLabelKey, SettingDeclarationError } from './names.ts';

// ---------- descriptions (JSON only) ----------

export const TEXT_FORMATS = ['plain', 'email', 'url', 'color', 'slug', 'domain'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

export interface BooleanDescription {
  readonly kind: 'boolean';
}
export interface TextDescription {
  readonly kind: 'text';
  readonly format: TextFormat;
  readonly multiline: boolean;
  readonly minLength: number;
  readonly maxLength: number;
}
export interface NumberDescription {
  readonly kind: 'number';
  readonly integer: boolean;
  readonly min: number;
  readonly max: number;
  /** Suggested increment for a stepper. Not enforced. */
  readonly step: number | null;
  /** Catalog key of the unit shown after the input ("minutes", "%"). */
  readonly unitKey: string | null;
}
export interface ChoiceOption<V extends string = string> {
  readonly value: V;
  readonly labelKey: string;
}
export interface ChoiceDescription {
  readonly kind: 'choice';
  /** False: one value. True: a list of values in the order of the options. */
  readonly multiple: boolean;
  readonly options: readonly ChoiceOption[];
  /** For one value both are 1. */
  readonly minItems: number;
  readonly maxItems: number;
}
export interface ListDescription {
  readonly kind: 'list';
  readonly item: FieldDescription;
  /** Catalog key naming one entry, for "Add ..." buttons. */
  readonly itemLabelKey: string | null;
  readonly minItems: number;
  readonly maxItems: number;
  /** Entries must differ: `true` whole values, a string the named property of an object item. */
  readonly unique: boolean | string;
}
export interface ObjectPropertyDescription {
  readonly name: string;
  readonly labelKey: string;
  readonly helpKey: string | null;
  readonly field: FieldDescription;
}
export interface ObjectDescription {
  readonly kind: 'object';
  readonly properties: readonly ObjectPropertyDescription[];
}
export interface NullableDescription {
  readonly kind: 'nullable';
  readonly inner: FieldDescription;
  /** Catalog key of what "no value" means ("No limit"). */
  readonly nullLabelKey: string;
}
export interface MoneyDescription {
  readonly kind: 'money';
  /** The allowed ISO 4217 codes; null: any code `isCurrency` knows. */
  readonly currencies: readonly string[] | null;
  /** Limits of `amount`, in minor units. */
  readonly min: number | null;
  readonly max: number | null;
}
export interface DurationDescription {
  readonly kind: 'duration';
  readonly unit: 'second';
  readonly min: number;
  readonly max: number;
}
export interface TimeDescription {
  readonly kind: 'time';
  /** A time of day without a zone, 24-hour. */
  readonly format: 'HH:MM';
}

export type FieldDescription =
  | BooleanDescription
  | TextDescription
  | NumberDescription
  | ChoiceDescription
  | ListDescription
  | ObjectDescription
  | NullableDescription
  | MoneyDescription
  | DurationDescription
  | TimeDescription;

export type FieldKind = FieldDescription['kind'];

/** A field: the schema of its value and the description of it, from one builder call. */
export interface Field<T, D extends FieldDescription = FieldDescription> {
  readonly kind: D['kind'];
  readonly schema: z.ZodType<T>;
  readonly description: D;
}

export type AnyField = Field<unknown>;

/** The TypeScript type of a field's value. */
export type FieldValue<F> = F extends { readonly schema: z.ZodType<infer T> } ? T : never;

/** One thing wrong with a value, addressed by its path inside the value. */
export interface FieldProblem {
  readonly path: readonly (string | number)[];
  readonly code: string;
}

/** A money value: whole minor units and an ISO 4217 code (`moneySchema` of @erp/api-contract). */
export interface Money {
  amount: number;
  currency: string;
}

function make<T, D extends FieldDescription>(schema: z.ZodType<T>, description: D): Field<T, D> {
  return { kind: description.kind, schema, description };
}

function refuse(message: string): never {
  throw new SettingDeclarationError(message);
}

function wholeNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    refuse(`${what} must be a whole number.`);
  }
  return value;
}

function limits(min: number, max: number, what: string): void {
  if (min > max) refuse(`${what}: min must not be above max.`);
}

// ---------- text ----------

function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

interface FormatRule {
  readonly normalize?: (value: string) => string;
  readonly test: (value: string) => boolean;
  /** Short description for the generated documentation. */
  readonly describe: string;
}

const FORMAT_RULES: Readonly<Record<Exclude<TextFormat, 'plain'>, FormatRule>> = {
  email: {
    normalize: (value) => value.toLowerCase(),
    test: (value) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(value),
    describe: 'email address',
  },
  url: {
    test: (value) => parseHttpUrl(value) !== null && !/\s/.test(value),
    describe: 'web address',
  },
  color: {
    normalize: (value) => value.toLowerCase(),
    test: (value) => /^#[0-9a-f]{6}$/.test(value),
    describe: 'color (#rrggbb)',
  },
  slug: {
    test: (value) => /^[a-z][a-z0-9_]*$/.test(value),
    describe: 'identifier (lower-case letters, digits, underscores)',
  },
  domain: {
    normalize: (value) => value.toLowerCase(),
    test: (value) =>
      value.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value),
    describe: 'domain name',
  },
};

export interface TextOptions {
  readonly format?: TextFormat;
  readonly multiline?: boolean;
  /** Default 0: the empty string is a valid value and means "not set". */
  readonly minLength?: number;
  /** Default 200 (single line) or 2000 (several lines). */
  readonly maxLength?: number;
}

/** Half a surrogate pair: a high half without its low half after it, or a low half on its own. */
const HALF_PAIR = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function text(options: TextOptions = {}): Field<string, TextDescription> {
  const format = options.format ?? 'plain';
  if (!TEXT_FORMATS.includes(format)) refuse(`Unknown text format "${String(format)}".`);
  const multiline = options.multiline ?? false;
  const minLength = wholeNumber(options.minLength ?? 0, 'minLength');
  const maxLength = wholeNumber(options.maxLength ?? (multiline ? 2000 : 200), 'maxLength');
  if (minLength < 0) refuse('minLength must not be negative.');
  limits(minLength, maxLength, 'text');
  const rule = format === 'plain' ? null : FORMAT_RULES[format];

  const schema = z
    .string()
    .trim()
    .overwrite((value) => (rule?.normalize === undefined ? value : rule.normalize(value)))
    .superRefine((value, ctx) => {
      if (value.length < minLength) {
        ctx.addIssue({
          code: 'too_small',
          origin: 'string',
          minimum: minLength,
          inclusive: true,
          input: value,
        });
        return;
      }
      if (value.length > maxLength) {
        ctx.addIssue({
          code: 'too_big',
          origin: 'string',
          maximum: maxLength,
          inclusive: true,
          input: value,
        });
        return;
      }
      if (!multiline && /[\r\n]/.test(value)) {
        ctx.addIssue({ code: 'custom', message: 'single_line', input: value });
        return;
      }
      // PostgreSQL cannot store U+0000 or half a surrogate pair in jsonb; refuse them here
      // instead of failing the write with a database error (TSETS09).
      if (value.includes('\u0000') || HALF_PAIR.test(value)) {
        ctx.addIssue({ code: 'custom', message: 'unsavable_character', input: value });
        return;
      }
      // An empty value means "not set" when the field allows it; formats apply to the rest.
      if (rule !== null && value !== '' && !rule.test(value)) {
        ctx.addIssue({ code: 'invalid_format', format, input: value });
      }
    });

  return make(schema, { kind: 'text', format, multiline, minLength, maxLength });
}

// ---------- boolean, number ----------

function boolean(): Field<boolean, BooleanDescription> {
  return make(z.boolean(), { kind: 'boolean' });
}

export interface NumberOptions {
  readonly min: number;
  readonly max: number;
  /** A whole number. Default false. */
  readonly integer?: boolean;
  readonly step?: number;
  /** Catalog key of the unit shown after the input. */
  readonly unitKey?: string;
}

function number(options: NumberOptions): Field<number, NumberDescription> {
  const { min, max } = options;
  const integer = options.integer ?? false;
  if (!Number.isFinite(min) || !Number.isFinite(max)) refuse('number: min and max must be finite.');
  limits(min, max, 'number');
  if (options.unitKey !== undefined) assertLabelKey(options.unitKey, 'number unitKey');
  const base = integer ? z.number().int() : z.number();
  return make(base.min(min).max(max), {
    kind: 'number',
    integer,
    min,
    max,
    step: options.step ?? (integer ? 1 : null),
    unitKey: options.unitKey ?? null,
  });
}

// ---------- choice ----------

function toOptions<V extends string>(inputs: readonly ChoiceOption<V>[]): ChoiceOption<V>[] {
  if (inputs.length === 0) refuse('A choice needs at least one option.');
  const values = new Set<string>();
  return inputs.map((input) => {
    if (typeof input.value !== 'string' || input.value === '') {
      refuse('A choice option needs a non-empty value.');
    }
    if (values.has(input.value)) refuse(`The choice option "${input.value}" is listed twice.`);
    values.add(input.value);
    assertLabelKey(input.labelKey, `labelKey of option "${input.value}"`);
    return { value: input.value, labelKey: input.labelKey };
  });
}

export interface ChoiceOptions {
  /** A list of values (the source's multi-select). Default false. */
  readonly multiple?: boolean;
  /** For `multiple`: default 0 and the number of options. */
  readonly minItems?: number;
  readonly maxItems?: number;
}

/** One value out of a fixed list. */
function choice<const V extends string>(
  inputs: readonly ChoiceOption<V>[],
  options?: ChoiceOptions & { readonly multiple?: false },
): Field<V, ChoiceDescription>;
/** Any number of values out of a fixed list, kept in the order of the options. */
function choice<const V extends string>(
  inputs: readonly ChoiceOption<V>[],
  options: ChoiceOptions & { readonly multiple: true },
): Field<V[], ChoiceDescription>;
function choice<const V extends string>(
  inputs: readonly ChoiceOption<V>[],
  options: ChoiceOptions = {},
): Field<V, ChoiceDescription> | Field<V[], ChoiceDescription> {
  const list = toOptions(inputs);
  const values = list.map((option) => option.value) as [V, ...V[]];
  const one = z.enum(values);
  if (options.multiple !== true) {
    if (options.minItems !== undefined || options.maxItems !== undefined) {
      refuse('minItems and maxItems apply to a multiple choice only.');
    }
    return make(one as z.ZodType<V>, {
      kind: 'choice',
      multiple: false,
      options: list,
      minItems: 1,
      maxItems: 1,
    });
  }
  const order = new Map<string, number>(values.map((value, index) => [value, index]));
  const minItems = wholeNumber(options.minItems ?? 0, 'minItems');
  const maxItems = wholeNumber(options.maxItems ?? list.length, 'maxItems');
  limits(minItems, maxItems, 'choice');
  const schema = z
    .array(one)
    .superRefine((chosen, ctx) => {
      if (new Set(chosen).size !== chosen.length) {
        ctx.addIssue({ code: 'custom', message: 'duplicate', input: chosen });
      }
      if (chosen.length < minItems) {
        ctx.addIssue({
          code: 'too_small',
          origin: 'array',
          minimum: minItems,
          inclusive: true,
          input: chosen,
        });
      }
      if (chosen.length > maxItems) {
        ctx.addIssue({
          code: 'too_big',
          origin: 'array',
          maximum: maxItems,
          inclusive: true,
          input: chosen,
        });
      }
    })
    .overwrite((chosen) =>
      [...chosen].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    ) as unknown as z.ZodType<V[]>;
  return make(schema, { kind: 'choice', multiple: true, options: list, minItems, maxItems });
}

// ---------- list, object, nullable ----------

export interface ListOptions {
  /** Catalog key naming one entry. */
  readonly itemLabelKey?: string;
  readonly minItems?: number;
  /** Default 100. Every list has a limit. */
  readonly maxItems?: number;
  readonly unique?: boolean | string;
}

function comparable(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : JSON.stringify(value);
}

function list<F extends AnyField>(
  item: F,
  options: ListOptions = {},
): Field<FieldValue<F>[], ListDescription> {
  const minItems = wholeNumber(options.minItems ?? 0, 'minItems');
  const maxItems = wholeNumber(options.maxItems ?? 100, 'maxItems');
  if (minItems < 0) refuse('minItems must not be negative.');
  limits(minItems, maxItems, 'list');
  const unique = options.unique ?? false;
  if (typeof unique === 'string') {
    const isProperty =
      item.description.kind === 'object' &&
      item.description.properties.some((property) => property.name === unique);
    if (!isProperty) refuse(`unique names "${unique}", which is not a property of the item.`);
  }
  if (options.itemLabelKey !== undefined) assertLabelKey(options.itemLabelKey, 'itemLabelKey');
  const schema = z.array(item.schema).superRefine((values, ctx) => {
    if (values.length < minItems) {
      ctx.addIssue({
        code: 'too_small',
        origin: 'array',
        minimum: minItems,
        inclusive: true,
        input: values,
      });
    }
    if (values.length > maxItems) {
      ctx.addIssue({
        code: 'too_big',
        origin: 'array',
        maximum: maxItems,
        inclusive: true,
        input: values,
      });
    }
    if (unique === false) return;
    const seen = new Set<string>();
    values.forEach((value, index) => {
      const key = comparable(
        typeof unique === 'string' ? (value as Record<string, unknown>)[unique] : value,
      );
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: typeof unique === 'string' ? [index, unique] : [index],
          message: 'duplicate',
          input: value,
        });
      }
      seen.add(key);
    });
  }) as unknown as z.ZodType<FieldValue<F>[]>;
  return make(schema, {
    kind: 'list',
    item: item.description,
    itemLabelKey: options.itemLabelKey ?? null,
    minItems,
    maxItems,
    unique,
  });
}

/** A property of an object field: a field plus the label and help keys its control shows. */
export interface PropertySpec<F extends AnyField = AnyField> {
  readonly labelKey: string;
  readonly helpKey?: string;
  readonly field: F;
}

export interface ObjectOptions<T> {
  /** Rules that involve several properties. Runs only on a value that is otherwise valid. */
  readonly check?: (value: T) => readonly FieldProblem[];
}

type ObjectValue<P extends Record<string, PropertySpec>> = {
  [K in keyof P]: FieldValue<P[K]['field']>;
};

const PROPERTY_PATTERN = /^[a-z][A-Za-z0-9_]{0,63}$/;

function object<const P extends Record<string, PropertySpec>>(
  properties: P,
  options: ObjectOptions<ObjectValue<P>> = {},
): Field<ObjectValue<P>, ObjectDescription> {
  const entries = Object.entries(properties);
  if (entries.length === 0) refuse('An object needs at least one property.');
  const shape: Record<string, z.ZodType> = {};
  const described: ObjectPropertyDescription[] = [];
  for (const [name, property] of entries) {
    if (!PROPERTY_PATTERN.test(name)) refuse(`"${name}" is not a property name.`);
    assertLabelKey(property.labelKey, `labelKey of property "${name}"`);
    if (property.helpKey !== undefined) {
      assertLabelKey(property.helpKey, `helpKey of property "${name}"`);
    }
    shape[name] = property.field.schema;
    described.push({
      name,
      labelKey: property.labelKey,
      helpKey: property.helpKey ?? null,
      field: property.field.description,
    });
  }
  const { check } = options;
  const strict = z.strictObject(shape);
  const schema = (check === undefined
    ? strict
    : strict.superRefine((value, ctx) => {
        for (const problem of check(value as ObjectValue<P>)) {
          ctx.addIssue({
            code: 'custom',
            path: [...problem.path],
            message: problem.code,
            input: value,
          });
        }
      })) as unknown as z.ZodType<ObjectValue<P>>;
  return make(schema, { kind: 'object', properties: described });
}

function nullable<F extends AnyField>(
  inner: F,
  nullLabelKey: string,
): Field<FieldValue<F> | null, NullableDescription> {
  assertLabelKey(nullLabelKey, 'nullLabelKey');
  if (inner.description.kind === 'nullable') refuse('A nullable field cannot wrap another.');
  return make(inner.schema.nullable() as z.ZodType<FieldValue<F> | null>, {
    kind: 'nullable',
    inner: inner.description,
    nullLabelKey,
  });
}

// ---------- money, duration, time ----------

export interface MoneyOptions {
  /** The allowed ISO 4217 codes. Default: any code `isCurrency` of @erp/money knows. */
  readonly currencies?: readonly string[];
  /** Limits of `amount`, in minor units. */
  readonly min?: number;
  readonly max?: number;
}

function money(options: MoneyOptions = {}): Field<Money, MoneyDescription> {
  const currencies = options.currencies === undefined ? null : [...options.currencies];
  if (currencies !== null) {
    if (currencies.length === 0) refuse('money: currencies must not be empty.');
    if (new Set(currencies).size !== currencies.length)
      refuse('money: a currency is listed twice.');
    for (const code of currencies) {
      if (!isCurrency(code)) refuse(`money: "${code}" is not an ISO 4217 currency code.`);
    }
  }
  const min = options.min === undefined ? null : wholeNumber(options.min, 'money min');
  const max = options.max === undefined ? null : wholeNumber(options.max, 'money max');
  if (min !== null && max !== null) limits(min, max, 'money');
  // zod 4's int() accepts safe integers only.
  let amount = z.number().int();
  if (min !== null) amount = amount.min(min);
  if (max !== null) amount = amount.max(max);
  const allowed = currencies === null ? null : new Set(currencies);
  const currency = z
    .string()
    .refine((code) => isCurrency(code) && (allowed === null || allowed.has(code)), {
      message: 'currency',
    });
  const schema = z.strictObject({ amount, currency }) as unknown as z.ZodType<Money>;
  return make(schema, { kind: 'money', currencies, min, max });
}

export interface DurationOptions {
  /** Whole seconds. */
  readonly min: number;
  readonly max: number;
}

/** A length of time in whole seconds. */
function duration(options: DurationOptions): Field<number, DurationDescription> {
  const min = wholeNumber(options.min, 'duration min');
  const max = wholeNumber(options.max, 'duration max');
  if (min < 0) refuse('duration: min must not be negative.');
  limits(min, max, 'duration');
  return make(z.number().int().min(min).max(max), { kind: 'duration', unit: 'second', min, max });
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A time of day without a zone, `HH:MM` on the 24-hour clock. "24:00" is not a time. */
function time(): Field<string, TimeDescription> {
  return make(z.string().regex(TIME_PATTERN), { kind: 'time', format: 'HH:MM' });
}

/**
 * The field builders. `f.text()`, `f.number({ min, max, integer: true })`,
 * `f.choice([{ value, labelKey }])`, `f.list(item)`, `f.object({ name: { labelKey, field } })`,
 * `f.nullable(field, 'ns:none')`, `f.money()`, `f.duration({ min, max })`, `f.time()`.
 */
export const f = {
  text,
  number,
  boolean,
  choice,
  list,
  object,
  money,
  duration,
  time,
  nullable,
} as const;

// ---------- reading a field ----------

/** The problems zod found, in the shape the rest of the package uses. */
export function problemsOf(error: z.ZodError): FieldProblem[] {
  return error.issues.map((issue) => ({
    path: issue.path.filter(
      (part): part is string | number => typeof part === 'string' || typeof part === 'number',
    ),
    code: issue.code,
  }));
}

/** The description of a field, or the description itself. */
function descriptionOf(field: AnyField | FieldDescription): FieldDescription {
  return 'schema' in field ? field.description : field;
}

/** Calls `visit` for the description and every description nested in it. */
export function walkField(
  field: AnyField | FieldDescription,
  visit: (description: FieldDescription, path: readonly string[]) => void,
  path: readonly string[] = [],
): void {
  const description = descriptionOf(field);
  visit(description, path);
  switch (description.kind) {
    case 'list':
      walkField(description.item, visit, [...path, '[]']);
      break;
    case 'object':
      for (const property of description.properties) {
        walkField(property.field, visit, [...path, property.name]);
      }
      break;
    case 'nullable':
      walkField(description.inner, visit, path);
      break;
    default:
      break;
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * A starting value for a field: what a form shows when an entry is added to a list or a
 * nullable field is switched on. It has the right shape but is not necessarily valid.
 */
export function blankValue(field: AnyField | FieldDescription): unknown {
  const description = descriptionOf(field);
  switch (description.kind) {
    case 'boolean':
      return false;
    case 'text':
      return '';
    case 'number':
    case 'duration':
      return clamp(0, description.min, description.max);
    case 'choice':
      return description.multiple ? [] : (description.options[0]?.value ?? '');
    case 'list':
      return [];
    case 'object':
      return Object.fromEntries(
        description.properties.map((property) => [property.name, blankValue(property.field)]),
      );
    case 'nullable':
      return null;
    case 'money':
      return {
        amount: clamp(0, description.min ?? 0, description.max ?? Number.MAX_SAFE_INTEGER),
        currency: description.currencies?.[0] ?? '',
      };
    case 'time':
      return '00:00';
  }
}

function range(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return `${min} to ${max}`;
  if (min !== null) return `at least ${min}`;
  if (max !== null) return `at most ${max}`;
  return 'any';
}

/** One line that says what a field accepts, for the generated documentation. */
export function describeField(field: AnyField | FieldDescription): string {
  const d = descriptionOf(field);
  switch (d.kind) {
    case 'boolean':
      return 'yes / no';
    case 'text': {
      if (d.format !== 'plain') return FORMAT_RULES[d.format].describe;
      return `${d.multiline ? 'text (several lines)' : 'text'}, up to ${d.maxLength} characters`;
    }
    case 'number': {
      const unit = d.unitKey === null ? '' : ` (unit \`${d.unitKey}\`)`;
      return `${d.integer ? 'whole number' : 'number'}, ${d.min} to ${d.max}${unit}`;
    }
    case 'choice': {
      const values = d.options.map((option) => `\`${option.value}\``).join(', ');
      return d.multiple ? `any of: ${values}` : `one of: ${values}`;
    }
    case 'list':
      return `list (up to ${d.maxItems}) of: ${describeField(d.item)}`;
    case 'object':
      return `{ ${d.properties
        .map((property) => `${property.name}: ${describeField(property.field)}`)
        .join('; ')} }`;
    case 'nullable':
      return `${describeField(d.inner)}, or empty`;
    case 'money': {
      const currencies = d.currencies === null ? 'any ISO 4217 currency' : d.currencies.join(', ');
      return `money in minor units, ${range(d.min, d.max)} (${currencies})`;
    }
    case 'duration':
      return `duration in whole seconds, ${d.min} to ${d.max}`;
    case 'time':
      return 'time of day (HH:MM, 24-hour)';
  }
}
