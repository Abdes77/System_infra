// What the schema of a section may be made of (design D11). A test asks this for every section, so
// that an amount, a rate or a free text about one cannot come into a pack beside the helpers.
import { z } from 'zod';
import { memberPath } from '../path.ts';
import type { PackRefs, Section } from '../types.ts';
import { helperKind } from './helpers.ts';

/** After so many places the schema counts as one without an end. */
const MOST_PLACES = 10_000;

const plural = (words: readonly string[]) => new Set(words.flatMap((w) => [w, `${w}s`, `${w}es`]));
const MONEY = plural([
  'rate',
  'price',
  'amount',
  'fee',
  'cost',
  'percent',
  'percentage',
  'interest',
]);
const TAX = plural(['tax', 'vat']);

/** The words of a name in lower case: `unitPrice`, `unit_price` and `UNIT_PRICE` have two. */
const wordsIn = (name: string) =>
  (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []).map((word) => word.toLowerCase());
const says = (words: ReadonlySet<string>, name: string) => wordsIn(name).some((w) => words.has(w));

/** A text that is only a number: `5.95`, `125 000`, `5,95 %`. */
const NUMBER_TEXT = /^[+-]?\s*[.,]?[0-9][0-9\s.,]*%?$/;

/** A number that is written into an enum or a literal, as a text too. */
function isFigure(value: unknown): boolean {
  if (typeof value !== 'string') return typeof value === 'number' || typeof value === 'bigint';
  const text = value.trim();
  return NUMBER_TEXT.test(text) || (text !== '' && Number.isFinite(Number(text)));
}

interface Place {
  readonly schema: z.core.$ZodType;
  readonly path: string;
  /** The nearest member it is or is a part of, else the key of the section. */
  readonly name: string;
  /** The last name on the way here that says money or tax; it counts for a number. */
  readonly figureName: string | null;
  /** Whether a name on the way here says tax; it counts for a starting value. */
  readonly tax: boolean;
  /** The nearest record around it whose keys are free, or null. */
  readonly freeRecord: string | null;
  /** The default that would stand here unchecked: only wrappers are between; or null. */
  readonly defaultAt: string | null;
  readonly above: Place | null;
}

const at = (path: string) => (path === '' ? '(section)' : path);

/** The place of a member called `name`, with what the names on the way to it say. */
function named(name: string, way: Pick<Place, 'figureName' | 'tax'>) {
  const tax = says(TAX, name);
  return {
    name,
    figureName: tax || says(MONEY, name) ? name : way.figureName,
    tax: tax || way.tax,
  };
}

/** Whether the schema stands inside itself and nothing new was said on the way: all is seen. */
function isAgain(place: Place): boolean {
  for (let above = place.above; above !== null; above = above.above) {
    if (
      above.schema === place.schema &&
      above.name === place.name &&
      (above.figureName === null) === (place.figureName === null) &&
      above.tax === place.tax &&
      (above.freeRecord === null) === (place.freeRecord === null)
    ) {
      return true;
    }
  }
  return false;
}

/** The texts of an enum or a literal as the key of a record: each is a member with its name. */
function keyTexts(schema: z.core.$ZodType): string[] {
  return [...(schema._zod.values ?? [])].filter((value) => typeof value === 'string');
}

/** Whether every key such a record can have is written in the schema or defined by the pack. */
function isClosedKey(schema: z.core.$ZodType): boolean {
  if (helperKind(schema) === 'reference' || (schema._zod.values?.size ?? 0) > 0) return true;
  const { def } = (schema as z.core.$ZodTypes)._zod;
  return def.type === 'union' && def.options.length > 0 && def.options.every(isClosedKey);
}

/** Whether a default would be accepted by the schema it stands before; zod never asks that. */
function isGoodDefault(schema: z.core.$ZodType, value: unknown): boolean {
  try {
    return z.core.safeParse(schema, value).success;
  } catch {
    return false;
  }
}

/** What is wrong at this place alone, and the places inside it. */
function look(place: Place, found: string[]): Place[] {
  const { path, name, figureName } = place;
  const say = (text: string, where = path) => found.push(`${at(where)}: ${text}`);
  /** The same value in another schema: an optional one, a branch of a union. */
  const same = (schema: z.core.$ZodType): Place => ({ ...place, schema, above: place });
  /** A part of the value; without a name of its own it has that of the whole. */
  const inside = (schema: z.core.$ZodType, innerPath: string, member?: string): Place => ({
    ...same(schema),
    path: innerPath,
    ...(member === undefined ? {} : named(member, place)),
    defaultAt: null,
  });
  const figure = () => {
    if (figureName !== null) say(`a number with the name ${figureName}`);
    if (place.freeRecord !== null) say('a number under a free key', place.freeRecord);
  };

  const kind = helperKind(place.schema);
  if (kind !== undefined) {
    if ((kind === 'amount' || kind === 'percent') && place.tax) {
      say('a tax rate is never a starting value');
    }
    if (place.defaultAt !== null) say('a default its helper never checks', place.defaultAt);
    return [];
  }

  const { def } = (place.schema as z.core.$ZodTypes)._zod;
  switch (def.type) {
    case 'object':
      if (def.catchall?._zod.def.type !== 'never') say('the object is not strict');
      return Object.entries(def.shape).map(([key, member]) =>
        inside(member, memberPath(path, key), key),
      );
    case 'array':
      return [inside(def.element, `${path}[]`)];
    case 'tuple': {
      const items = def.items.map((item, index) => inside(item, memberPath(path, index)));
      return def.rest === null ? items : [...items, inside(def.rest, `${path}[]`)];
    }
    case 'record': {
      const members = keyTexts(def.keyType).map((key) =>
        inside(def.valueType, memberPath(path, key), key),
      );
      const values = inside(def.valueType, `${path}{}`);
      return [
        inside(def.keyType, `${path}{key}`),
        isClosedKey(def.keyType) ? values : { ...values, freeRecord: values.path },
        ...members,
      ];
    }
    case 'union':
      return def.options.map(same);
    case 'optional':
    case 'nullable':
    case 'readonly':
      return [same(def.innerType)];
    case 'default':
      if (!isGoodDefault(def.innerType, def.defaultValue)) {
        say('a default its own schema refuses');
      }
      return [{ ...same(def.innerType), defaultAt: path }];
    case 'pipe':
      return [same(def.in), same(def.out)];
    case 'lazy':
      return [same(def.getter())];
    case 'number':
      figure();
      return [];
    case 'string':
      if (says(MONEY, name) || says(TAX, name)) say(`a text with the name ${name}`);
      return [];
    case 'enum':
    case 'literal':
      if ([...(place.schema._zod.values ?? [])].some(isFigure)) figure();
      return [];
    case 'boolean':
    case 'null':
      return [];
    default:
      say(`the kind ${def.type} is not allowed`);
      return [];
  }
}

/**
 * One line for each place of the section's schema that breaks a rule; `[]` is good:
 *
 * - an object that is not strict, and a kind of schema that is not in the list of `look`;
 * - a number, also one written into an enum or a literal, when a name on the way to it says rate,
 *   price, amount, fee, cost, percent, interest, tax or vat;
 * - a free text whose own name says one of these: that of the nearest member, else the section's key;
 * - a number anywhere in a record whose keys are free, because a pack could write such a name there;
 * - a starting value when a name on the way to it says tax or vat;
 * - a default that its own schema refuses, or one of a helper: zod takes a default unchecked.
 */
export function schemaRules(section: Section, refs: PackRefs): string[] {
  const found: string[] = [];
  const root: Place = {
    schema: section.schema(refs),
    path: '',
    ...named(section.key, { figureName: null, tax: false }),
    freeRecord: null,
    defaultAt: null,
    above: null,
  };
  const open = [root];
  for (let next = 0; next < open.length; next++) {
    if (next === MOST_PLACES) return [...found, '(section): the schema has no end'];
    const place = open[next] as Place;
    if (!isAgain(place)) open.push(...look(place, found));
  }
  return [...new Set(found)];
}
