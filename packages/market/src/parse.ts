// What takes `unknown` answers with a value or with issues and never throws (Q56.1801). The input is
// first copied, once, into plain data under a running total; the schemas of `docs.ts` read only the
// copy, so a getter or proxy is read one time and no input is slow.
import type { z } from 'zod';
import { bytesOf } from './bytes.ts';
import {
  type DealTerms,
  dealTermsSchema,
  type ListingDoc,
  listingSchema,
  MAX_BYTES,
  MAX_ISSUES,
  type MarketProfile,
  MEMBER_NAMES,
  profileSchema,
  readWith,
  type WantedDoc,
  wantedSchema,
} from './docs.ts';
import { cut, isPlainList, isPlainObject } from './plain.ts';

export type IssueCode =
  | 'unknown_member'
  | 'missing'
  | 'wrong_type'
  | 'bad_format'
  | 'empty'
  | 'too_short'
  | 'too_long'
  | 'too_few'
  | 'too_many'
  | 'out_of_range'
  | 'not_whole'
  | 'bad_form'
  | 'bad_day'
  | 'bad_language'
  | 'unknown_currency'
  | 'not_text'
  | 'names_nothing'
  | 'years_reversed'
  | 'not_rising'
  | 'too_large'
  | 'not_readable';

/** Where and what, never the value. */
export type Issue = Readonly<{ path: readonly (string | number)[]; code: IssueCode }>;

export type Parsed<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; issues: readonly Issue[] }>;

const MAX_UNITS = 131_072;
const MAX_ENTRIES = 5_000;
/**
 * Of an object with more members than this only those with a name of a document are read on. Of the
 * others more than `MAX_ISSUES` are unknown already, so it is refused whatever the rest holds.
 */
const MAX_READ = 200;
/** No document is this deep, so what a longer path would add lies within something unknown. */
const MAX_DEPTH = 20;

/** Stands in the copy for what is neither plain data nor a primitive. */
const OTHER = Symbol('other');

/** A path as a chain to its parent, written out only when an issue needs it. */
type Trail = { readonly up: Trail; readonly name: string | number; readonly depth: number } | null;

const step = (up: Trail, name: string | number): Trail =>
  up?.depth === MAX_DEPTH ? up : { up, name, depth: (up?.depth ?? 0) + 1 };

function pathOf(trail: Trail): (string | number)[] {
  const path: (string | number)[] = [];
  for (let at = trail; at; at = at.up) path.push(at.name);
  return path.reverse();
}

const issue = (path: readonly (string | number)[], code: IssueCode): Issue => ({
  path: path.map(cut),
  code,
});

/** An object or a list of the copy. */
type Members = Record<string | number, unknown>;

// An object of the copy inherits nothing, so a name that every object has is a name like any other.
// (An object without a prototype would do the same and is slower to make.)
class Bare {}
Object.setPrototypeOf(Bare.prototype, null);
Reflect.deleteProperty(Bare.prototype, 'constructor');
const bare = () => new Bare() as Members;

/** One of the places of a list of `length` entries, read by its digits: a list has many of them. */
function isPlace(key: string | symbol, length: number): boolean {
  if (typeof key !== 'string' || key === '' || key.length > 10) return false;
  if (key.length > 1 && key.charCodeAt(0) === 48) return false;
  let place = 0;
  for (let i = 0; i < key.length; i += 1) {
    const digit = key.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    place = 10 * place + digit;
  }
  return place < length;
}

type Copy = { value: unknown; issues: Issue[] } | { value?: never; stop: Issue };

function copyOf(input: unknown): Copy {
  let units = 0;
  let entries = 0;
  const issues: Issue[] = [];
  const stop = (code: IssueCode, path: (string | number)[] = []): Copy => ({
    stop: issue(path, code),
  });
  const unknown = (trail: Trail) => {
    if (issues.length < MAX_ISSUES) issues.push(issue(pathOf(trail), 'unknown_member'));
  };
  const root = bare();
  /** `into` is null for what is too deep to be in a document: it is read and counted, not copied. */
  type Job = { source: object; into: Members | null; name: string | number; trail: Trail };
  const jobs: Job[] = [];
  /** What was read so deep that it is in no document. Met there again, it goes round, or as good as. */
  const deep = new Set<object>();
  // Where the reading is: at the object of `trail`, or at its member `reading`.
  let trail: Trail = null;
  let reading: string | number | undefined;
  /** Puts what is no object in its place now and leaves the rest for its turn. */
  const take = (source: unknown, into: Members | null, name: string | number) => {
    if (typeof source === 'string') units += source.length;
    if (typeof source === 'object' && source !== null) {
      // The member is defined now, in its own order, and filled when its turn comes.
      if (into) into[name] = undefined;
      jobs.push({ source, into, name, trail: into === root ? null : step(trail, name) });
    } else if (into) into[name] = typeof source === 'function' ? OTHER : source;
  };
  take(input, root, 'value');
  try {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const { source, into, name } = job;
      trail = job.trail;
      reading = undefined;
      const copied = into !== null && trail?.depth !== MAX_DEPTH;
      if (trail?.depth === MAX_DEPTH) {
        if (deep.has(source)) return stop('too_large');
        deep.add(source);
      }
      const first = jobs.length;
      if (Array.isArray(source)) {
        const length: unknown = source.length;
        if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) {
          return stop('not_readable', pathOf(trail));
        }
        entries += length;
        if (entries > MAX_ENTRIES) return stop('too_large');
        if (!isPlainList(source)) {
          if (into) into[name] = OTHER;
          continue;
        }
        const copy = copied ? new Array<unknown>(length) : null;
        if (into) into[name] = copy ?? OTHER;
        // A list holds its entries and its length; any other own member is unknown.
        for (const key of Reflect.ownKeys(source)) {
          if (key === 'length' || isPlace(key, length)) continue;
          entries += 1;
          units += String(key).length;
          if (entries > MAX_ENTRIES || units > MAX_UNITS) return stop('too_large');
          unknown(step(trail, String(key)));
        }
        for (let i = 0; i < length; i += 1) {
          reading = i;
          take(source[i], copy as Members | null, i);
        }
      } else {
        if (!isPlainObject(source)) {
          if (into) into[name] = OTHER;
          continue;
        }
        const keys = Reflect.ownKeys(source);
        entries += keys.length;
        if (entries > MAX_ENTRIES) return stop('too_large');
        const copy = copied ? bare() : null;
        if (into) into[name] = copy ?? OTHER;
        for (let i = 0; i < keys.length; i += 1) {
          const key = keys[i] as string | symbol;
          // A symbol is no name of a document; not asking for it saves a look at each of thousands.
          if (i >= MAX_READ && (typeof key !== 'string' || !MEMBER_NAMES.has(key))) continue;
          const text = String(key);
          units += text.length;
          // `__proto__` is refused here: a schema would drop it without a word.
          if (typeof key !== 'string' || key === '__proto__') {
            unknown(step(trail, text));
            continue;
          }
          reading = key;
          take((source as Record<string, unknown>)[key], copy, key);
        }
      }
      if (units > MAX_UNITS) return stop('too_large');
      // The last is taken first, so what was found here is turned round to be read in its order.
      for (let a = first, b = jobs.length - 1; a < b; a += 1, b -= 1) {
        const found = jobs[a] as Job;
        jobs[a] = jobs[b] as Job;
        jobs[b] = found;
      }
    }
  } catch {
    return stop('not_readable', pathOf(reading === undefined ? trail : step(trail, reading)));
  }
  if (units > MAX_UNITS) return stop('too_large');
  return { value: root.value, issues };
}

/** The value of the copy at `path`, to tell a member that is not there from one of another type. */
function at(value: unknown, path: readonly PropertyKey[]): unknown {
  let here = value;
  for (const name of path) here = (here as Record<PropertyKey, unknown> | undefined)?.[name];
  return here;
}

function issuesOf(error: z.ZodError, copy: unknown): Issue[] {
  // Each gives one issue at least, and no more are told than `MAX_ISSUES`.
  return error.issues.slice(0, MAX_ISSUES).flatMap((found): Issue[] => {
    const path = found.path as (string | number)[];
    switch (found.code) {
      case 'unrecognized_keys':
        return found.keys
          .slice(0, MAX_ISSUES)
          .map((key) => issue([...path, key], 'unknown_member'));
      case 'invalid_type':
        return [issue(path, at(copy, path) === undefined ? 'missing' : 'wrong_type')];
      case 'too_big':
        return [issue(path, 'too_many')];
      case 'too_small':
        return [issue(path, 'too_few')];
      default:
        return [issue(path, found.message as IssueCode)];
    }
  });
}

function parse<T extends object>(schema: z.ZodType<T>, input: unknown): Parsed<T> {
  const copy = copyOf(input);
  if ('stop' in copy) return { ok: false, issues: [copy.stop] };
  const read = readWith(schema, copy.value);
  const issues = read.success ? copy.issues : [...copy.issues, ...issuesOf(read.error, copy.value)];
  // A document that was not read to its end is told as such, not by what was read of it.
  if (issues.some(({ code }) => code === 'too_large')) {
    return { ok: false, issues: [issue([], 'too_large')] };
  }
  if (issues.length > 0 || !read.success) {
    return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
  }
  if (new TextEncoder().encode(bytesOf(read.data)).length > MAX_BYTES) {
    return { ok: false, issues: [issue([], 'too_large')] };
  }
  return { ok: true, value: read.data };
}

export const parseListing = (input: unknown): Parsed<ListingDoc> => parse(listingSchema, input);
export const parseWanted = (input: unknown): Parsed<WantedDoc> => parse(wantedSchema, input);
export const parseProfile = (input: unknown): Parsed<MarketProfile> => parse(profileSchema, input);
export const parseDealTerms = (input: unknown): Parsed<DealTerms> => parse(dealTermsSchema, input);
