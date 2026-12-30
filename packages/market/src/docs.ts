// The four documents (Q56.1803 to Q56.1807, Q56.1815) and their schemas. The schemas read the plain
// copy that `parse.ts` makes, never the input itself. The message of a `custom` issue is its code.
// No document has a member for an identifier, a cost, a margin, a purchase, a buyer's history, a
// record or file id or a note; a new member name needs an independently reviewed change.
import { isCurrency } from '@erp/money';
import { z } from 'zod';
import { cleanText, compose, measure, normName, scan, type Text } from './form.ts';

export type PriceTax = 'without' | 'with' | 'on_margin';

export type Usage = Readonly<{
  amount: string;
  measure: 'distance' | 'hours' | 'count';
  unit: string;
}>;

export type ListingDoc = Readonly<{
  format: 1;
  words: Text;
  classWord: Text;
  maker: string | null;
  model: string | null;
  variant: string | null;
  year: number | null;
  usage: Usage | null;
  colour: string | null;
  facts: readonly Readonly<{ label: Text; value: Text }>[];
  equipment: readonly string[];
  condition: string | null;
  price: Readonly<{ amount: number; currency: string; tax: PriceTax }> | null;
  place: Readonly<{ country: string; region: string }>;
  availableFrom: string | null;
  pictures: number;
}>;

export type WantedDoc = Readonly<{
  format: 1;
  words: Text;
  text: string | null;
  classKeys: readonly string[];
  maker: string | null;
  models: readonly string[];
  yearFrom: number | null;
  yearTo: number | null;
  usageMax: Usage | null;
  priceMax: Readonly<{ amount: number; currency: string }> | null;
  countries: readonly string[];
}>;

export type MarketProfile = Readonly<{
  format: 1;
  name: string;
  legalName: string;
  registrationNumber: string;
  taxNumber: string | null;
  address: Readonly<{
    lines: readonly string[];
    postalCode: string;
    city: string;
    country: string;
  }>;
  region: string;
  email: string;
  phone: string | null;
}>;

/** What of a profile others may see before an agreement. */
export type ShownProfile = Readonly<{ name: string; country: string; region: string }>;

export type DealTerms = Readonly<{
  format: 1;
  how: 'offer' | 'auction';
  listingSha256: string;
  words: Text;
  amount: number;
  currency: string;
  tax: PriceTax;
  seller: MarketProfile;
  buyer: MarketProfile;
  termsVersion: number;
  agreedAt: number;
  fee: Readonly<{ amount: number; currency: string }>;
}>;

const MAX_AMOUNT = 1_000_000_000_000;
/** The last millisecond a time can name. */
const MAX_TIME = 8_640_000_000_000_000;

/** The most code points that NFC can make one of; a longer text is too long whatever it holds. */
const MAX_COMPOSED = 4;

/**
 * The longest row of marks behind a letter: that of Unicode's stream-safe form, more than any
 * language writes. NFC costs the square of a row, so a text with a longer one is refused before.
 */
const MAX_MARKS = 30;

/** The most bytes a document has. */
export const MAX_BYTES = 65_536;
/** The most issues that are told of one document. */
export const MAX_ISSUES = 100;

/**
 * Of the document being read: the bytes of its texts as given and the issues so far. Over either limit it is
 * refused whatever follows, so no more of its texts is read. `readWith` sets both back; a schema calls
 * no foreign code, so two reads never mix.
 */
let bytesRead = 0;
let issuesFound = 0;

export function readWith<T>(schema: z.ZodType<T>, copy: unknown) {
  bytesRead = 0;
  issuesFound = 0;
  return schema.safeParse(copy);
}

type Ctx = z.core.$RefinementCtx;

function fail(ctx: Ctx, code: string, path: (string | number)[] = []): never {
  issuesFound += 1;
  if (issuesFound <= MAX_ISSUES) ctx.addIssue({ code: 'custom', message: code, path });
  return z.NEVER;
}

/** A string as it came, or `undefined` after the refusal of an empty one or of anything else. */
function asString(v: unknown, ctx: Ctx): string | undefined {
  if (typeof v === 'string' && v !== '') return v;
  fail(ctx, v === '' ? 'empty' : v === undefined ? 'missing' : 'wrong_type');
  return undefined;
}

/** Free text: cleaned, then counted in code points. */
function freeText(
  v: unknown,
  ctx: Ctx,
  max: number,
  min: number,
  lines: boolean,
  path: (string | number)[] = [],
): string | undefined {
  const refuse = (code: string) => {
    fail(ctx, code, path);
    return undefined;
  };
  if (issuesFound >= MAX_ISSUES) return undefined;
  if (typeof v !== 'string') return refuse(v === undefined ? 'missing' : 'wrong_type');
  if (bytesRead > MAX_BYTES) return refuse('too_large');
  if (v.length > 10 * max) return refuse('too_long');
  const before = scan(v, lines);
  if (before.broken) return refuse('not_text');
  if (before.length > MAX_COMPOSED * max) return refuse('too_long');
  if (before.marks > MAX_MARKS) return refuse('not_text');
  const clean = compose(before.seen);
  const { length, marks, bytes } = clean === before.seen ? before : measure(clean);
  // What is taken out or composed was read too: a text costs what it was, not what is left of it.
  bytesRead += Math.max(v.length, before.bytes, bytes);
  // NFC takes a few marks apart, and what is given back must be read again as it is.
  if (marks > MAX_MARKS) return refuse('not_text');
  if (length === 0) return refuse('empty');
  if (length < min) return refuse('too_short');
  if (length > max) return refuse('too_long');
  return clean;
}

const line = (max: number) => z.transform((v, ctx) => freeText(v, ctx, max, 1, false) ?? z.NEVER);
const block = (max: number) => z.transform((v, ctx) => freeText(v, ctx, max, 1, true) ?? z.NEVER);

/** A name that is searched for: something must be left of it in the form of `normName`. */
const searchName = (max: number) =>
  z.transform((v, ctx) => {
    const s = freeText(v, ctx, max, 1, false);
    if (s === undefined) return z.NEVER;
    return normName(s) === '' ? fail(ctx, 'empty') : s;
  });

/**
 * A string that must be written exactly: nothing of it is cleaned away. `max` is for a string whose
 * pattern does not bound its length.
 */
const exact = (pattern: RegExp, max = Number.POSITIVE_INFINITY) =>
  z.transform((v, ctx) => {
    const s = asString(v, ctx);
    if (s === undefined) return z.NEVER;
    if (s.length > 10 * max) return fail(ctx, 'too_long');
    if (/\p{Surrogate}/u.test(s)) return fail(ctx, 'not_text');
    if (measure(s).length > max) return fail(ctx, 'too_long');
    // The pattern first: it bounds the length of what is then cleaned.
    return pattern.test(s) && cleanText(s, false) === s ? s : fail(ctx, 'bad_form');
  });

const oneOf = <const T extends string>(values: readonly T[]) =>
  z.transform((v, ctx): T => {
    const s = asString(v, ctx);
    if (s === undefined) return z.NEVER;
    return values.find((value) => value === s) ?? fail(ctx, 'bad_form');
  });

const whole = (min: number, max: number) =>
  z.transform((v, ctx) => {
    if (typeof v !== 'number') return fail(ctx, v === undefined ? 'missing' : 'wrong_type');
    if (!Number.isInteger(v)) return fail(ctx, 'not_whole');
    // Adding 0 reads -0 as 0.
    return v < min || v > max ? fail(ctx, 'out_of_range') : v + 0;
  });

const format = z.transform((v, ctx): 1 => {
  if (v === 1) return 1;
  if (v === undefined) return fail(ctx, 'missing');
  return fail(ctx, typeof v === 'number' ? 'bad_format' : 'wrong_type');
});

const currency = z.transform((v, ctx) => {
  const s = asString(v, ctx);
  if (s === undefined) return z.NEVER;
  return isCurrency(s) ? s : fail(ctx, 'unknown_currency');
});

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const day = z.transform((v, ctx) => {
  const s = asString(v, ctx);
  if (s === undefined) return z.NEVER;
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!found) return fail(ctx, 'bad_form');
  const [year = 0, month = 0, date = 0] = found.slice(1).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const last = month === 2 && leap ? 29 : (DAYS[month - 1] ?? 0);
  return year >= 1 && date >= 1 && date <= last ? s : fail(ctx, 'bad_day');
});

/** A language map of 1 to 10 languages. The languages are counted before any of them is read. */
const texts = (max: number, min = 1) =>
  z.transform((v, ctx): Text => {
    if (v === undefined) return fail(ctx, 'missing');
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(ctx, 'wrong_type');
    const entries = Object.entries(v);
    if (entries.length === 0) return fail(ctx, 'too_few');
    if (entries.length > 10) return fail(ctx, 'too_many');
    const out: [string, string][] = [];
    for (const [language, value] of entries) {
      if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) {
        fail(ctx, 'bad_language', [language]);
        continue;
      }
      const clean = freeText(value, ctx, max, min, false, [language]);
      if (clean !== undefined) out.push([language, clean]);
    }
    return out.length === entries.length ? Object.fromEntries(out) : z.NEVER;
  });

/** A list; the number of its entries is checked before its entries. */
const list = <T extends z.ZodType>(item: T, max: number, min = 0) =>
  z.array(z.unknown()).min(min).max(max).pipe(z.array(item));

const countryCode = exact(/^[A-Z]{2}$/);
const year = whole(1850, 2100);
const tax = oneOf(['without', 'with', 'on_margin']);

/** The name of every member of the documents, at any depth. */
export const MEMBER_NAMES = new Set<string>();

function members<S extends z.ZodRawShape>(shape: S) {
  for (const name of Object.keys(shape)) MEMBER_NAMES.add(name);
  return z.strictObject(shape);
}

const usage = members({
  amount: exact(/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/),
  measure: oneOf(['distance', 'hours', 'count']),
  unit: line(10),
});

export const listingSchema = members({
  format,
  words: texts(120, 3),
  classWord: texts(60),
  maker: line(80).nullable(),
  model: line(80).nullable(),
  variant: line(80).nullable(),
  year: year.nullable(),
  usage: usage.nullable(),
  colour: line(80).nullable(),
  facts: list(members({ label: texts(60), value: texts(200) }), 40),
  equipment: list(line(120), 200),
  condition: block(4000).nullable(),
  price: members({ amount: whole(1, MAX_AMOUNT), currency, tax }).nullable(),
  place: members({ country: countryCode, region: line(80) }),
  availableFrom: day.nullable(),
  pictures: whole(0, 20),
}) satisfies z.ZodType<ListingDoc>;

export const wantedSchema = members({
  format,
  words: texts(120, 3),
  text: block(1000).nullable(),
  classKeys: list(exact(/^[\s\S]+$/, 60), 10),
  maker: searchName(80).nullable(),
  models: list(searchName(80), 10),
  yearFrom: year.nullable(),
  yearTo: year.nullable(),
  usageMax: usage.nullable(),
  priceMax: members({ amount: whole(1, MAX_AMOUNT), currency }).nullable(),
  countries: list(countryCode, 30),
}).superRefine((doc, ctx) => {
  if (doc.classKeys.length === 0 && doc.maker === null && doc.models.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'names_nothing', path: [] });
  }
  if (doc.yearFrom !== null && doc.yearTo !== null && doc.yearFrom > doc.yearTo) {
    ctx.addIssue({ code: 'custom', message: 'years_reversed', path: ['yearTo'] });
  }
}) satisfies z.ZodType<WantedDoc>;

export const profileSchema = members({
  format,
  name: line(120),
  legalName: line(120),
  registrationNumber: line(120),
  taxNumber: line(120).nullable(),
  address: members({
    lines: list(line(120), 3, 1),
    postalCode: line(120),
    city: line(120),
    country: countryCode,
  }),
  region: line(120),
  email: exact(/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/, 120),
  phone: line(120).nullable(),
}) satisfies z.ZodType<MarketProfile>;

export const dealTermsSchema = members({
  format,
  how: oneOf(['offer', 'auction']),
  listingSha256: exact(/^[0-9a-f]{64}$/),
  words: texts(120, 3),
  amount: whole(1, MAX_AMOUNT),
  currency,
  tax,
  seller: profileSchema,
  buyer: profileSchema,
  termsVersion: whole(1, Number.MAX_SAFE_INTEGER),
  agreedAt: whole(0, MAX_TIME),
  fee: members({ amount: whole(0, MAX_AMOUNT), currency }),
}) satisfies z.ZodType<DealTerms>;

export function shownProfile(p: MarketProfile): ShownProfile {
  return { name: p.name, country: p.address.country, region: p.region };
}
