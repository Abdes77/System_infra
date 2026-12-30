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
const MAX_NAME = 40;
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

function cut(name: string | number): string | number {
  if (typeof name === 'number') return name;
  return [...name.slice(0, 2 * MAX_NAME)].slice(0, MAX_NAME).join('');
}

const issue = (path: readonly (string | number)[], code: IssueCode): Issue => ({
  path: path.map(cut),
  code,
});

/** An object or a list of the copy. */
type Members = Record<string | number, unknown>;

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
  // No copy has a prototype, so a name that every object inherits is a name like any other.
  const root: Members = Object.create(null);
  type Job = { source: object; into: Members; name: string | number; trail: Trail };
  const jobs: Job[] = [];
  // Where the reading is: at the object of `trail`, or at its member `reading`.
  let trail: Trail = null;
  let reading: string | number | undefined;
  /** Puts what is no object in its place now and leaves the rest for its turn. */
  const take = (source: unknown, into: Members, name: string | number, inner: Job[]) => {
    if (typeof source === 'string') units += source.length;
    if (typeof source === 'object' && source !== null) {
      // The member is defined now, in its own order, and filled when its turn comes.
      into[name] = undefined;
      inner.push({ source, into, name, trail: into === root ? null : step(trail, name) });
    } else into[name] = typeof source === 'function' ? OTHER : source;
  };
  take(input, root, 'value', jobs);
  try {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const { source, into, name } = job;
      trail = job.trail;
      reading = undefined;
      const inner: Job[] = [];
      if (Array.isArray(source)) {
        const length: unknown = source.length;
        if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) {
          return stop('not_readable', pathOf(trail));
        }
        entries += length;
        if (entries > MAX_ENTRIES) return stop('too_large');
        const copy = new Array<unknown>(length);
        into[name] = copy;
        // A list holds its entries and its length; any other own member is unknown.
        for (const key of Reflect.ownKeys(source)) {
          if (key === 'length') continue;
          if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < length) {
            continue;
          }
          entries += 1;
          units += String(key).length;
          if (entries > MAX_ENTRIES || units > MAX_UNITS) return stop('too_large');
          unknown(step(trail, String(key)));
        }
        for (let i = 0; i < length; i += 1) {
          reading = i;
          take(source[i], copy as unknown as Members, i, inner);
        }
      } else {
        const proto: object | null = Object.getPrototypeOf(source);
        // Plain is what has no prototype or the `Object.prototype` of any realm; an object made from
        // another one would hide the members it inherits.
        const plain =
          proto === null ||
          (Object.getPrototypeOf(proto) === null && Object.hasOwn(proto, 'isPrototypeOf'));
        if (!plain) {
          into[name] = OTHER;
          continue;
        }
        const keys = Reflect.ownKeys(source);
        entries += keys.length;
        if (entries > MAX_ENTRIES) return stop('too_large');
        const copy: Members = Object.create(null);
        into[name] = copy;
        for (const [i, key] of keys.entries()) {
          if (i >= MAX_READ && !MEMBER_NAMES.has(key as string)) continue;
          const text = String(key);
          units += text.length;
          // `__proto__` is refused here: a schema would drop it without a word.
          if (typeof key !== 'string' || key === '__proto__') {
            unknown(step(trail, text));
            continue;
          }
          reading = key;
          take((source as Record<string, unknown>)[key], copy, key, inner);
        }
      }
      if (units > MAX_UNITS) return stop('too_large');
      // Pushed from the end, so that they are read in their order.
      while (inner.length > 0) jobs.push(inner.pop() as Job);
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
