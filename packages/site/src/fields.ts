// The only strings the schema of a part may hold. Each builder registers its schema in
// `siteFields`, so that the check, the texts of a part and the tests find every field of any part.
import { z } from 'zod';
import { cleanString, patternString, type Text, textSchema } from './doc.ts';
import { ID_PATTERN, PHONE_PATTERN, SITE_LIMITS, TIME_PATTERN } from './limits.ts';

export type SiteFieldKind =
  | 'text'
  | 'markdown'
  | 'plain'
  | 'address'
  | 'time'
  | 'email'
  | 'phone'
  | 'key'
  | 'image';
/** `max`: the longest value in UTF-16 units; of a `Text`, in one language. */
export type SiteFieldMeta = { kind: SiteFieldKind; max: number };

/** Which schemas are fields. A refined field (`.refine`) stays one. */
export const siteFields = z.registry<SiteFieldMeta>();

function field<T>(schema: z.ZodType<T>, kind: SiteFieldKind, max: number): z.ZodType<T> {
  siteFields.add(schema, { kind, max });
  return schema;
}

// A wrong maximum is a mistake of ours, not of a document: it throws when the part is loaded.
function limit(max: number, highest = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isSafeInteger(max) || max < 1 || max > highest) {
    throw new RangeError(`the longest length of a field is 1 to ${highest}, not ${max}`);
  }
  return max;
}

/** A text in every language of the site. */
export function textField(max: number): z.ZodType<Text> {
  return field(textSchema(limit(max)), 'text', max);
}

function tooManyBrackets(value: string): string | null {
  let count = 0;
  for (let at = value.indexOf('['); at !== -1; at = value.indexOf('[', at + 1)) {
    if (++count > SITE_LIMITS.markdownBrackets) return 'too_many';
  }
  return null;
}

/** A Markdown text in every language; `max` is at most 5,000. */
export function markdownField(max: number): z.ZodType<Text> {
  return field(textSchema(limit(max, SITE_LIMITS.markdown), tooManyBrackets), 'markdown', max);
}

/** One string for all languages: a name, a street address. */
export function plainField(max: number): z.ZodType<string> {
  return field(cleanString(limit(max)), 'plain', max);
}

/** A page key or a link. What it leads to is judged by the check, not here. */
export function addressField(): z.ZodType<string> {
  return field(cleanString(SITE_LIMITS.address), 'address', SITE_LIMITS.address);
}

/** `HH:MM`, 00:00 to 24:00. */
export function timeField(): z.ZodType<string> {
  return field(patternString(TIME_PATTERN), 'time', 5);
}

export function emailField(): z.ZodType<string> {
  return field(
    cleanString(SITE_LIMITS.email, (v) => (z.regexes.email.test(v) ? null : 'bad_value')),
    'email',
    SITE_LIMITS.email,
  );
}

export function phoneField(): z.ZodType<string> {
  return field(patternString(PHONE_PATTERN), 'phone', 31);
}

/** An id or a stable name (a plan, a question, what can be booked). Never shown as text. */
export function keyField(): z.ZodType<string> {
  return field(patternString(ID_PATTERN), 'key', 64);
}

/** `width` and `height` are the size of the original: a claim of the document, checked by nobody. */
export type SiteImage = { image: string; alt: Text; width: number; height: number };

export function imageField(): z.ZodType<SiteImage> {
  const side = z.number().int().min(1).max(SITE_LIMITS.imageSide);
  return z.strictObject({
    image: field(patternString(ID_PATTERN), 'image', 64),
    alt: textField(300),
    width: side,
    height: side,
  });
}

export type SiteAction = { label: Text; to: string };

export function actionField(): z.ZodType<SiteAction> {
  return z.strictObject({ label: textField(60), to: addressField() });
}

/** One field found in a content. `path` is joined with dots: `items.0.title`. */
export interface FoundField {
  kind: SiteFieldKind;
  path: string;
  value: unknown;
  max: number;
}

type Def = z.core.$ZodTypes['_zod']['def'];
const defOf = (schema: z.core.$ZodType): Def => (schema as z.core.$ZodTypes)._zod.def;
const join = (path: string, member: string | number) =>
  path === '' ? String(member) : `${path}.${member}`;

const proven = new WeakSet<z.core.$ZodType>();

/** Throws unless a schema is made only of what a part may use, whatever the content holds. */
function prove(schema: z.core.$ZodType, path: string, seen: Set<z.core.$ZodType>): void {
  if (seen.has(schema) || siteFields.get(schema)) return;
  seen.add(schema);
  const where = path === '' ? 'the content' : path;
  const def = defOf(schema);
  switch (def.type) {
    case 'object':
      if (!def.catchall || defOf(def.catchall).type !== 'never') {
        throw new TypeError(`${where}: an object of a part is strict`);
      }
      for (const [name, member] of Object.entries(def.shape)) prove(member, join(path, name), seen);
      return;
    case 'array':
      prove(def.element, join(path, '*'), seen);
      return;
    case 'union':
      for (const option of def.options) prove(option, path, seen);
      return;
    case 'optional':
    case 'nullable':
      prove(def.innerType, path, seen);
      return;
    case 'enum':
    case 'literal':
    case 'number':
    case 'boolean':
    case 'null':
      return;
    case 'string':
      throw new TypeError(`${where}: a string without a builder of fields.ts`);
    default:
      throw new TypeError(`${where}: a part may not use the schema type "${def.type}"`);
  }
}

function collect(schema: z.core.$ZodType, content: unknown, path: string, out: FoundField[]): void {
  if (content === undefined || content === null) return;
  const meta = siteFields.get(schema);
  if (meta) {
    out.push({ kind: meta.kind, path, value: content, max: meta.max });
    return;
  }
  const def = defOf(schema);
  switch (def.type) {
    case 'object':
      if (typeof content !== 'object') return;
      for (const [name, member] of Object.entries(def.shape)) {
        if (!Object.hasOwn(content, name)) continue;
        collect(member, (content as Record<string, unknown>)[name], join(path, name), out);
      }
      return;
    case 'array':
      if (!Array.isArray(content)) return;
      for (const [i, item] of content.entries()) collect(def.element, item, join(path, i), out);
      return;
    case 'union': {
      const match = def.options.find((option) => z.safeParse(option, content).success);
      if (match) collect(match, content, path, out);
      return;
    }
    case 'optional':
    case 'nullable':
      collect(def.innerType, content, path, out);
  }
}

/**
 * Every field of a content, in the order of the schema. Meant for a content its schema accepted;
 * in any other, what does not fit the schema is left out. Throws on a schema with a string without
 * a builder, or with anything else a part may not use: a mistake of ours, found by a test.
 */
export function fieldsOf(schema: z.ZodType, content: unknown): FoundField[] {
  if (!proven.has(schema)) {
    prove(schema, '', new Set());
    proven.add(schema);
  }
  const out: FoundField[] = [];
  collect(schema, content, '', out);
  return out;
}
