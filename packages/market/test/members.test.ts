// @vitest-environment node
// The member names of the four documents, read from the schemas at every depth, against a list
// written by hand. A new name here, in any document, needs an independently reviewed change: a
// document leaves the business, so a member for something secret must not slip in (Q56.1807).
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { dealTermsSchema, listingSchema, profileSchema, wantedSchema } from '../src/docs.ts';

type Def = {
  type: string;
  shape?: Record<string, z.ZodType>;
  catchall?: z.ZodType;
  element?: z.ZodType;
  innerType?: z.ZodType;
  in?: z.ZodType;
  out?: z.ZodType;
};

/** The paths of the members under `schema`; a schema of an unexpected kind fails. */
function members(schema: z.ZodType, at = ''): string[] {
  const def = schema.def as unknown as Def;
  switch (def.type) {
    case 'object':
      // Strict: nothing but the members of the shape.
      expect((def.catchall?.def as Def | undefined)?.type).toBe('never');
      return Object.entries(def.shape ?? {}).flatMap(([name, inner]) => [
        `${at}${name}`,
        ...members(inner, `${at}${name}.`),
      ]);
    case 'nullable':
      return members(def.innerType as z.ZodType, at);
    case 'array':
      return members(def.element as z.ZodType, at);
    case 'pipe':
      return [...members(def.in as z.ZodType, at), ...members(def.out as z.ZodType, at)];
    case 'transform':
    case 'unknown':
      return [];
    default:
      throw new Error(`a schema of kind ${def.type} at ${at}`);
  }
}

const USAGE = ['amount', 'measure', 'unit'];
const under = (name: string, inner: string[]) => [name, ...inner.map((n) => `${name}.${n}`)];

const PROFILE = [
  'format',
  'name',
  'legalName',
  'registrationNumber',
  'taxNumber',
  ...under('address', ['lines', 'postalCode', 'city', 'country']),
  'region',
  'email',
  'phone',
];

const EXPECTED: [string, z.ZodType, string[]][] = [
  [
    'listing',
    listingSchema,
    [
      'format',
      'words',
      'classWord',
      'maker',
      'model',
      'variant',
      'year',
      ...under('usage', USAGE),
      'colour',
      ...under('facts', ['label', 'value']),
      'equipment',
      'condition',
      ...under('price', ['amount', 'currency', 'tax']),
      ...under('place', ['country', 'region']),
      'availableFrom',
      'pictures',
    ],
  ],
  [
    'wanted',
    wantedSchema,
    [
      'format',
      'words',
      'text',
      'classKeys',
      'maker',
      'models',
      'yearFrom',
      'yearTo',
      ...under('usageMax', USAGE),
      ...under('priceMax', ['amount', 'currency']),
      'countries',
    ],
  ],
  ['profile', profileSchema, PROFILE],
  [
    'terms',
    dealTermsSchema,
    [
      'format',
      'how',
      'listingSha256',
      'words',
      'amount',
      'currency',
      'tax',
      ...under('seller', PROFILE),
      ...under('buyer', PROFILE),
      'termsVersion',
      'agreedAt',
      ...under('fee', ['amount', 'currency']),
    ],
  ],
];

describe('the member names', () => {
  it.each(EXPECTED)('of the %s are these', (_name, schema, names) => {
    expect(members(schema)).toEqual(names);
  });
});
